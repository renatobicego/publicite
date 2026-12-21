import { buildGeoAreas } from 'src/contexts/module_shared/geo-reach/geo-reach';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection, Types } from 'mongoose';

import { fetchUploadedFileSize } from 'src/contexts/module_shared/storage/uploaded-file-size';
import {
  FILE_STORAGE_SERVICE,
  FileStorageServiceInterface,
} from 'src/contexts/module_shared/file-storage/domain/file-storage.interface';
import {
  isFirebaseKey,
  parseObjectPath,
} from 'src/contexts/module_shared/file-storage/domain/file-key';
import { UploadPurpose } from 'src/contexts/module_shared/file-storage/domain/upload-purpose.enum';

import { MyLoggerService } from 'src/contexts/module_shared/logger/logger.service';
import { formatBytes } from 'src/contexts/module_shared/production-limits/production.limits.config';
import { UserServiceInterface } from 'src/contexts/module_user/user/domain/service/user.service.interface';
import { buildBlogLimitMessage } from 'src/contexts/module_user/user/application/functions/limitMessages';
import { Production } from '../../domain/entity/production.entity';
import {
  ProductionArticle,
  ProductionFile,
  ProductionFolder,
  ProductionItem,
} from '../../domain/entity/production-item.entity';
import {
  ProductionBehaviourType,
  ProductionCollectionType,
  ProductionFileType,
  ProductionItemKind,
  ProductionLockReason,
  ProductionOwnerType,
  ProductionRole,
  ProductionVisibility,
} from '../../domain/entity/enum/production.enums';
import {
  ProductionCreateRequest,
  ProductionGeoLocationInput,
  ProductionUpdateRequest,
} from '../../domain/entity/models_graphql/HTTP-REQUEST/production.request';
import {
  ProductionArticleRequest,
  ProductionArticleUpdateRequest,
  ProductionFileRequest,
  ProductionFileUpdateRequest,
  ProductionFolderRequest,
  ProductionFolderUpdateRequest,
} from '../../domain/entity/models_graphql/HTTP-REQUEST/production-item.request';
import {
  ProductionFolderPreviewResponse,
  ProductionIdResponse,
  ProductionItemResponse,
  ProductionItemsResponse,
  ProductionLimitsResponse,
  ProductionMapNodeResponse,
  ProductionListResponse,
  ProductionResponse,
} from '../../domain/entity/models_graphql/HTTP-RESPONSE/production.response';
import {
  ProductionListFilter,
  ProductionRepositoryInterface,
} from '../../domain/repository/production.repository.interface';
import { ProductionItemRepositoryInterface } from '../../domain/repository/production-item.repository.interface';
import {
  ProductionExploreOptions,
  ProductionServiceInterface,
} from '../../domain/service/production.service.interface';
import { ProductionFactory } from '../production-factory/production.factory';
import { ProductionAccessService } from './production.access.service';
import {
  AccessDecision,
  resolveEffectiveVisibility,
  ProductionViewerContext,
  TicketRef,
} from '../functions/production.access';
import { toItemResponse, toProductionResponse } from '../functions/production.view';
import {
  buildProductionSearchRegex,
  normalizeFileName,
  requireNonEmpty,
  toSearchText,
} from '../functions/production.text';
import { sanitizeArticleBlocks } from '../functions/production.article-sanitize';
import {
  assertStoredKeysAllowed,
  collectBlockFileKeys,
} from '../functions/production.stored-files';
import { ProductionCascadeService } from './production.cascade.service';
import { ProductionViewerScope } from './production.access.service';
import { hashAccessKey } from '../functions/production.access-key';
import { normalizeSchedule } from '../functions/production.schedule';
import {
  assertVisibilityMatchesBehaviour,
  defaultVisibilityFor,
  normalizeGeoLocation,
} from '../functions/production.behaviour';

const DUPLICATE_KEY = 11000;
const MAX_URL_ATTEMPTS = 3;
const MAX_OWNER_PRODUCTIONS = 100;
const MAX_PAGE_SIZE = 50;
// Vista previa de carpetas: se muestran hasta 9 elementos. Se traen algunos de
// más por carpeta porque los que el usuario no puede listar se descartan.
const FOLDER_PREVIEW_SIZE = 9;
const FOLDER_PREVIEW_FETCH = 30;
const DEFAULT_PAGE_SIZE = 10;

const normalizePagination = (page: number, limit: number) => ({
  safePage: Math.max(1, Math.floor(page) || 1),
  safeLimit: Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Math.floor(limit) || DEFAULT_PAGE_SIZE),
  ),
});

const isDuplicateKeyError = (error: any, field?: string) =>
  error?.code === DUPLICATE_KEY &&
  (!field || JSON.stringify(error?.keyPattern ?? {}).includes(field));

/**
 * Mensaje al quedarse sin cupo de blogs (por tipo de dueño y comportamiento),
 * con cuántos tiene y cuál es su límite: si el plan bajó, los blogs que ya
 * tenía siguen y se le dice cuántos sobran.
 */
const blogLimitMessage = (
  ownerType: ProductionOwnerType,
  behaviourType: ProductionBehaviourType | null,
  limits?: {
    libreBlogCount: number;
    agendaBlogCount: number;
    groupBlogCount: number;
    totalLibreBlogLimit: number;
    totalAgendaBlogLimit: number;
    totalGroupBlogLimit: number;
  } | null,
) => {
  if (ownerType === ProductionOwnerType.Group) {
    return buildBlogLimitMessage(
      'group',
      limits?.groupBlogCount ?? 0,
      limits?.totalGroupBlogLimit ?? 0,
    );
  }
  return behaviourType === ProductionBehaviourType.agenda
    ? buildBlogLimitMessage(
        'agenda',
        limits?.agendaBlogCount ?? 0,
        limits?.totalAgendaBlogLimit ?? 0,
      )
    : buildBlogLimitMessage(
        'libre',
        limits?.libreBlogCount ?? 0,
        limits?.totalLibreBlogLimit ?? 0,
      );
};

@Injectable()
export class ProductionService implements ProductionServiceInterface {
  private readonly factory = ProductionFactory.getInstance();

  constructor(
    private readonly logger: MyLoggerService,
    @InjectConnection() private readonly connection: Connection,
    @Inject('ProductionRepositoryInterface')
    private readonly productionRepository: ProductionRepositoryInterface,
    @Inject('ProductionItemRepositoryInterface')
    private readonly itemRepository: ProductionItemRepositoryInterface,
    @Inject('UserServiceInterface')
    private readonly userService: UserServiceInterface,
    private readonly accessService: ProductionAccessService,
    private readonly cascadeService: ProductionCascadeService,
    @Inject(FILE_STORAGE_SERVICE)
    private readonly fileStorage: FileStorageServiceInterface,
  ) {}

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private async inTransaction<T>(
    work: (session: ClientSession) => Promise<T>,
  ): Promise<T> {
    const session = await this.connection.startSession();
    try {
      let result: T;
      await session.withTransaction(async () => {
        result = await work(session);
      });
      return result!;
    } finally {
      await session.endSession();
    }
  }

  private async getProductionOrFail(
    productionId: string,
    session?: ClientSession,
  ): Promise<Production> {
    const production = await this.productionRepository.findById(
      productionId,
      session,
    );
    if (!production) throw new NotFoundException('Producción no encontrada');
    return production;
  }

  private async getItemOrFail(
    itemId: string,
    kind?: ProductionItemKind,
    session?: ClientSession,
  ): Promise<ProductionItem> {
    const item = await this.itemRepository.findById(itemId, session);
    if (!item || (kind && item.getKind !== kind)) {
      throw new NotFoundException('Elemento no encontrado');
    }
    return item;
  }

  /** La carpeta padre tiene que existir, ser carpeta y ser del mismo blog. */
  private async assertValidParent(
    productionId: string,
    parentId: string | undefined | null,
    session?: ClientSession,
  ): Promise<void> {
    if (!parentId) return;
    const parent = await this.itemRepository.findById(parentId, session);
    if (
      !parent ||
      parent.getKind !== ProductionItemKind.folder ||
      parent.getProduction !== productionId
    ) {
      throw new BadRequestException('La carpeta de destino no es válida');
    }
  }

  /** ID `fileName` único en el contenedor; si no viene, se genera (BLG-13). */
  private async resolveFileName(
    productionId: string,
    parentId: string | null,
    requested: string | undefined,
    prefix: string,
    session: ClientSession,
    excludeId?: string,
  ): Promise<string> {
    if (requested !== undefined && requested !== null) {
      const fileName = normalizeFileName(requested);
      const exists = await this.itemRepository.existsFileName(
        productionId,
        parentId,
        fileName,
        excludeId,
        session,
      );
      if (exists) {
        throw new BadRequestException(
          `Ya existe un elemento con el ID "${fileName}" en esta carpeta`,
        );
      }
      return fileName;
    }

    let next =
      (await this.itemRepository.countByContainer(
        productionId,
        parentId,
        session,
      )) + 1;
    for (;;) {
      const candidate = `${prefix}-${next}`;
      const exists = await this.itemRepository.existsFileName(
        productionId,
        parentId,
        candidate,
        excludeId,
        session,
      );
      if (!exists) return candidate;
      next++;
    }
  }

  /**
   * Reserva un lugar en el cupo de archivos del blog (PLN-05, SB-04). El límite
   * es el del plan del creator (GRP-08). Se valida ANTES de persistir. Con el
   * flag PRODUCTION_FILES_PER_BLOG_LIMIT_ENABLED apagado se cuenta igual (el
   * contador lo usan el consumo y los tickets) pero sin tope.
   */
  private async reserveFileSlot(
    production: Production,
    session: ClientSession,
  ): Promise<void> {
    const { filesPerBlogLimit, filesPerBlogLimitEnabled } =
      await this.accessService.getCreatorLimits(production, session);
    const reserved = await this.productionRepository.tryIncrementFilesCount(
      production.getId!,
      filesPerBlogLimitEnabled ? filesPerBlogLimit : Number.MAX_SAFE_INTEGER,
      session,
    );
    if (!reserved) {
      throw new BadRequestException(
        `Alcanzaste el límite de ${filesPerBlogLimit} archivos de este blog según tu plan. Mejorá tu plan o comprá un pack para subir más.`,
      );
    }
  }

  /**
   * Reserva el cupo de ALMACENAMIENTO del usuario (feature flag
   * PRODUCTION_STORAGE_LIMIT_ENABLED). El límite es POR USUARIO: se suma el peso
   * de los archivos de TODOS los blogs del `creator` del blog y se compara con el
   * límite de su plan. A diferencia del cupo por cantidad (un `$inc` atómico sobre
   * un único doc), acá el total vive en varios blogs, así que se calcula dentro de
   * la transacción (lectura + chequeo) y el peso del nuevo archivo se persiste en
   * el propio ítem (`sizeBytes`), que es lo que suma `sumStorageBytesByProductions`.
   */
  private async reserveStorage(
    production: Production,
    sizeBytes: number,
    session: ClientSession,
  ): Promise<void> {
    const limits = await this.accessService.getCreatorLimits(
      production,
      session,
    );
    if (!limits.storageLimitEnabled) return;
    if (sizeBytes <= 0) return;

    // El cupo es del usuario: blogs + fotos y videos de sus anuncios.
    const usedBytes = await this.accessService.getUserStorageUsedBytes(
      production.getCreator,
      session,
    );
    if (usedBytes + sizeBytes > limits.storageBytesLimit) {
      const available = Math.max(0, limits.storageBytesLimit - usedBytes);
      throw new BadRequestException(
        `No tenés espacio suficiente. Tu plan permite ${formatBytes(
          limits.storageBytesLimit,
        )} de almacenamiento (blogs y fotos y videos de anuncios) y te quedan ${formatBytes(available)}. ` +
          `Este archivo pesa ${formatBytes(sizeBytes)}. Liberá espacio o mejorá tu plan.`,
      );
    }
  }

  private async buildItemView(
    production: Production,
    item: ProductionItem,
    role: ProductionRole,
  ): Promise<ProductionItemResponse> {
    const ancestors = await this.itemRepository.findAncestors(item.getId!);
    const chain = [item, ...ancestors];
    return toItemResponse(item, {
      role,
      decision: { listed: true, canViewContent: true },
      effectiveVisibility: resolveEffectiveVisibility(
        chain.map((node) => node.getVisibility),
        production.getVisibility,
      ),
    });
  }

  private mapShelf(request: { shelf?: any[] }) {
    return request.shelf?.map(
      ({ category, title, subtitle, link, imageKey }) => ({
        category,
        title: title.trim(),
        subtitle: subtitle?.trim() || undefined,
        link: link?.trim() || undefined,
        imageKey: imageKey || undefined,
      }),
    );
  }

  // ---------------------------------------------------------------------------
  // Blog
  // ---------------------------------------------------------------------------

  async createProduction(
    request: ProductionCreateRequest,
    userId: string,
  ): Promise<ProductionIdResponse> {
    this.logger.log('Creating production for user: ' + userId);

    let ownerId = userId;
    let ownerType = ProductionOwnerType.User;

    if (request.groupId) {
      const group = await this.productionRepository.findGroupRoster(
        request.groupId,
      );
      if (!group) throw new NotFoundException('Grupo no encontrado');
      // GRP-02/03: sólo el creator del grupo crea su blog.
      if (group.creator?.toString() !== userId) {
        throw new BadRequestException(
          'Sólo el creador del grupo puede crear el blog del grupo',
        );
      }
      ownerId = request.groupId;
      ownerType = ProductionOwnerType.Group;
    }
    assertStoredKeysAllowed(
      [
        request.headerPhotoKey,
        request.welcomeVideoKey,
        ...(request.shelf ?? []).map((entry) => entry?.imageKey),
      ],
      userId,
    );

    for (let attempt = 1; ; attempt++) {
      try {
        const productionId = await this.inTransaction(async (session) => {
          const production = this.factory.createProduction(request, {
            ownerId,
            ownerType,
            creatorId: userId,
          });
          const behaviourType = production.getBehaviourType;

          // PLN-04: se valida el cupo del plan antes de persistir. El blog de
          // grupo se descuenta del plan del creator (RNF-14); el personal, del
          // cupo de su comportamiento (libre o agenda), como los anuncios.
          const allowed = await this.userService.isThisUserAllowedToCreateBlog(
            userId,
            ownerType,
            session,
            behaviourType ?? undefined,
          );
          if (!allowed) {
            throw new BadRequestException(
              blogLimitMessage(
                ownerType,
                behaviourType,
                await this.userService
                  .getProductionLimitsFromUserByUserId(userId, session)
                  .catch(() => null),
              ),
            );
          }

          const id = await this.productionRepository.create(production, session);
          await this.userService.saveNewProductionInUser(id, userId, {
            session,
          });
          if (ownerType === ProductionOwnerType.Group) {
            await this.productionRepository.setGroupBlog(ownerId, id, session);
          }
          return id;
        });
        return { _id: productionId };
      } catch (error: any) {
        if (isDuplicateKeyError(error, 'url') && attempt < MAX_URL_ATTEMPTS) {
          this.logger.warn('URL de producción repetida, reintentando');
          continue;
        }
        if (isDuplicateKeyError(error, 'owner')) {
          throw new BadRequestException('Este grupo ya tiene un blog');
        }
        throw error;
      }
    }
  }

  async updateProduction(
    productionId: string,
    request: ProductionUpdateRequest,
    userId: string,
  ): Promise<ProductionResponse> {
    const production = await this.getProductionOrFail(productionId);
    const role = await this.accessService.assertPermission(
      production,
      userId,
      'canEditContent',
    );

    const fields: Record<string, any> = {};
    if (request.title !== undefined) {
      fields.title = requireNonEmpty(request.title, 'El nombre del blog');
      fields.searchTitle = toSearchText(fields.title);
    }
    if (request.description !== undefined) {
      fields.description = request.description.trim();
      fields.searchDescription = toSearchText(fields.description);
    }
    if (request.headerPhotoKey !== undefined) {
      fields.headerPhotoKey = request.headerPhotoKey || null;
    }
    if (request.welcomeText !== undefined) {
      fields.welcomeText = request.welcomeText || null;
    }
    if (request.welcomeVideoKey !== undefined) {
      fields.welcomeVideoKey = request.welcomeVideoKey || null;
    }
    if (request.shelf !== undefined) {
      fields.shelf = this.mapShelf(request);
    }
    if (request.activeFrom !== undefined || request.activeUntil !== undefined) {
      // La fecha de inicio es obligatoria: si no viene se conserva la actual
      // (o la de creación en blogs anteriores a la vigencia).
      const schedule = normalizeSchedule(
        request.activeFrom ??
          production.getActiveFrom ??
          production.getCreatedAt ??
          new Date(),
        request.activeUntil !== undefined
          ? request.activeUntil
          : production.getActiveUntil,
      );
      fields.activeFrom = schedule.activeFrom;
      fields.activeUntil = schedule.activeUntil;
    }
    if (request.geoLocation !== undefined && request.geoLocation !== null) {
      if (production.getBehaviourType !== ProductionBehaviourType.libre) {
        throw new BadRequestException(
          'Sólo los blogs geolocalizados tienen ubicación y radio de alcance',
        );
      }
      fields.geoLocation = normalizeGeoLocation(request.geoLocation);
    }
    if (request.showcase !== undefined) {
      const uniqueIds = Array.from(new Set(request.showcase));
      const items = await this.itemRepository.findByIds(productionId, uniqueIds);
      const valid = items.filter((item) => item.countsForQuota);
      if (valid.length !== uniqueIds.length) {
        throw new BadRequestException(
          'El muestrario sólo puede incluir archivos o artículos de este blog',
        );
      }
      fields.showcase = uniqueIds;
    }

    const headerKeys = (p: Production) => [
      p.getHeaderPhotoKey,
      p.getWelcomeVideoKey,
      ...(p.getShelf ?? []).map((entry: any) => entry?.imageKey),
    ];
    // Las keys nuevas tienen que ser de quien guarda; las que ya estaban en el
    // blog se conservan aunque las haya subido otro miembro del staff.
    assertStoredKeysAllowed(
      [
        fields.headerPhotoKey,
        fields.welcomeVideoKey,
        ...(fields.shelf ?? []).map((entry: any) => entry?.imageKey),
      ],
      userId,
      headerKeys(production),
    );

    const updated =
      Object.keys(fields).length > 0
        ? await this.productionRepository.updateById(productionId, fields)
        : production;
    if (!updated) throw new NotFoundException('Producción no encontrada');

    // Las fotos del encabezado y de la estantería que se reemplazaron o
    // quitaron se borran de Firebase Storage acá: en un blog de grupo pudo
    // subirlas otro miembro del staff y el cliente no podría borrarlas.
    const kept = new Set(headerKeys(updated));
    await this.cascadeService.releaseStoredFiles(
      headerKeys(production).filter(
        (key): key is string => !!key && !kept.has(key),
      ),
    );

    const limits = await this.accessService.getCreatorLimits(updated);
    return toProductionResponse(
      updated,
      role,
      { listed: true, canViewContent: true },
      { filesPerBlogLimit: limits.filesPerBlogLimit },
    );
  }

  async deleteProduction(productionId: string, userId: string): Promise<void> {
    const production = await this.getProductionOrFail(productionId);
    await this.accessService.assertPermission(
      production,
      userId,
      'canDeleteBlog',
    );
    const storedKeys = await this.inTransaction((session) =>
      this.cascadeService.deleteProduction(production, session),
    );
    await this.cascadeService.releaseStoredFiles(storedKeys);
    this.logger.log('Production deleted: ' + productionId);
  }

  // ---------------------------------------------------------------------------
  // Árbol: carpetas, archivos y artículos
  // ---------------------------------------------------------------------------

  async createFolder(
    request: ProductionFolderRequest,
    userId: string,
  ): Promise<ProductionItemResponse> {
    const production = await this.getProductionOrFail(request.productionId);
    const role = await this.accessService.assertPermission(
      production,
      userId,
      'canEditContent',
    );
    await this.assertValidParent(production.getId!, request.parentId);

    const folder = this.factory.createFolder(request, userId);
    const id = await this.itemRepository.create(folder);
    const created = await this.getItemOrFail(id);
    return this.buildItemView(production, created, role);
  }

  async updateFolder(
    itemId: string,
    request: ProductionFolderUpdateRequest,
    userId: string,
  ): Promise<ProductionItemResponse> {
    const item = await this.getItemOrFail(itemId, ProductionItemKind.folder);
    const production = await this.getProductionOrFail(item.getProduction);
    const role = await this.accessService.assertPermission(
      production,
      userId,
      'canEditContent',
    );
    const folder = item as ProductionFolder;
    const fields: Record<string, any> = {
      name: requireNonEmpty(request.name, 'El nombre de la carpeta'),
    };
    if (request.collectionType !== undefined) {
      fields.collectionType = request.collectionType ?? null;
    }
    if (request.description !== undefined) {
      fields.description = (request.description ?? '').trim();
    }
    // Love It existe sólo en los álbumes: si la carpeta deja de ser álbum se
    // apaga (los votos quedan guardados en cada foto).
    const nextCollection =
      request.collectionType !== undefined
        ? request.collectionType ?? null
        : folder.getCollectionType;
    const wantsLoveIt = request.loveItEnabled ?? folder.isLoveItEnabled;
    if (request.loveItEnabled && nextCollection !== ProductionCollectionType.album) {
      throw new BadRequestException('Love It sólo se puede activar en un álbum');
    }
    fields.loveItEnabled =
      nextCollection === ProductionCollectionType.album && wantsLoveIt;
    if (request.coverItemId !== undefined) {
      fields.coverItem = request.coverItemId
        ? await this.resolveCoverItem(itemId, request.coverItemId)
        : null;
    }

    const updated = await this.itemRepository.updateById(itemId, fields);
    return this.buildItemView(production, updated!, role);
  }

  /** El afiche o la tapa tiene que ser una foto que esté dentro de la carpeta. */
  private async resolveCoverItem(
    folderId: string,
    coverItemId: string,
  ): Promise<Types.ObjectId> {
    const cover = await this.itemRepository.findById(coverItemId);
    if (
      !(cover instanceof ProductionFile) ||
      cover.getParent !== folderId ||
      cover.getFileType !== ProductionFileType.photo
    ) {
      throw new BadRequestException(
        'El afiche tiene que ser una foto de esta carpeta',
      );
    }
    return new Types.ObjectId(coverItemId);
  }

  async uploadFile(
    request: ProductionFileRequest,
    userId: string,
  ): Promise<ProductionItemResponse> {
    const production = await this.getProductionOrFail(request.productionId);
    const role = await this.accessService.assertPermission(
      production,
      userId,
      'canEditContent',
    );
    await this.assertValidParent(production.getId!, request.parentId);

    const declaredBytes =
      typeof request.sizeBytes === 'number' && request.sizeBytes > 0
        ? Math.floor(request.sizeBytes)
        : 0;
    // El peso que cuenta para el cupo es el real: el del bucket (Firebase
    // Storage) o el del CDN (UploadThing, archivos subidos antes). Con
    // UploadThing el del cliente queda de respaldo si no se puede consultar.
    const realBytes = isFirebaseKey(request.key)
      ? await this.storedFileSizeOrFail(request.key, userId)
      : await fetchUploadedFileSize(request.key);
    if (realBytes !== null && realBytes !== declaredBytes) {
      this.logger.warn(
        `Upload size mismatch for key ${request.key}: declared ${declaredBytes}, real ${realBytes}`,
      );
    }
    const sizeBytes = realBytes ?? declaredBytes;

    const id = await this.createCountedItem(
      production,
      (session) =>
        this.resolveFileName(
          production.getId!,
          request.parentId ?? null,
          request.fileName,
          'archivo',
          session,
        ).then((fileName) =>
          this.factory.createFile({ ...request, sizeBytes }, fileName, userId),
        ),
      // Sólo los archivos consumen almacenamiento (los artículos no, RNF).
      (session) => this.reserveStorage(production, sizeBytes, session),
    );
    const created = await this.getItemOrFail(id);
    return this.buildItemView(production, created, role);
  }

  /**
   * Peso real de un archivo de Firebase Storage que se registra en un blog.
   * Sólo se acepta lo que subió el mismo usuario para Mis Producciones: no se
   * puede registrar un archivo ajeno ni uno subido para otro uso.
   */
  private async storedFileSizeOrFail(
    key: string,
    userId: string,
  ): Promise<number> {
    const parsed = parseObjectPath(key);
    if (
      !parsed ||
      parsed.ownerId !== userId ||
      parsed.purpose !== UploadPurpose.productions
    ) {
      throw new BadRequestException('El archivo no es válido');
    }
    const size = await this.fileStorage.getStoredFileSize(key);
    if (size === null) {
      throw new BadRequestException('No se encontró el archivo subido');
    }
    return size;
  }

  async createArticle(
    request: ProductionArticleRequest,
    userId: string,
  ): Promise<ProductionItemResponse> {
    const production = await this.getProductionOrFail(request.productionId);
    const role = await this.accessService.assertPermission(
      production,
      userId,
      'canEditContent',
    );
    await this.assertValidParent(production.getId!, request.parentId);
    assertStoredKeysAllowed(collectBlockFileKeys(request.blocks), userId);

    const id = await this.createCountedItem(production, (session) =>
      this.resolveFileName(
        production.getId!,
        request.parentId ?? null,
        request.fileName,
        'articulo',
        session,
      ).then((fileName) =>
        this.factory.createArticle(request, fileName, userId),
      ),
    );
    const created = await this.getItemOrFail(id);
    return this.buildItemView(production, created, role);
  }

  /** Crea un archivo o artículo reservando antes el cupo, en una transacción. */
  private async createCountedItem(
    production: Production,
    build: (session: ClientSession) => Promise<ProductionFile | ProductionArticle>,
    reserveExtra?: (session: ClientSession) => Promise<void>,
  ): Promise<string> {
    try {
      return await this.inTransaction(async (session) => {
        await this.reserveFileSlot(production, session);
        // Reserva adicional (ej. almacenamiento de archivos), dentro de la
        // misma transacción para que un rechazo revierta también el cupo.
        if (reserveExtra) await reserveExtra(session);
        const item = await build(session);
        return this.itemRepository.create(item, session);
      });
    } catch (error: any) {
      if (isDuplicateKeyError(error, 'fileName')) {
        throw new BadRequestException(
          'Ya existe un elemento con ese ID en esta carpeta',
        );
      }
      throw error;
    }
  }

  async updateFile(
    itemId: string,
    request: ProductionFileUpdateRequest,
    userId: string,
  ): Promise<ProductionItemResponse> {
    const item = await this.getItemOrFail(itemId, ProductionItemKind.file);
    const production = await this.getProductionOrFail(item.getProduction);
    const role = await this.accessService.assertPermission(
      production,
      userId,
      'canEditContent',
    );

    const updated = await this.updateContentItem(item, async (session) => {
      const fields: Record<string, any> = {};
      if (request.fileName !== undefined) {
        fields.fileName = await this.resolveFileName(
          item.getProduction,
          item.getParent,
          request.fileName,
          'archivo',
          session,
          itemId,
        );
      }
      if (request.name !== undefined) {
        fields.name = requireNonEmpty(request.name, 'El título del archivo');
      }
      if (request.postcard !== undefined) {
        fields.postcard = request.postcard ? { ...request.postcard } : null;
      }
      return fields;
    });
    return this.buildItemView(production, updated, role);
  }

  async updateArticle(
    itemId: string,
    request: ProductionArticleUpdateRequest,
    userId: string,
  ): Promise<ProductionItemResponse> {
    const item = await this.getItemOrFail(itemId, ProductionItemKind.article);
    const production = await this.getProductionOrFail(item.getProduction);
    const role = await this.accessService.assertPermission(
      production,
      userId,
      'canEditContent',
    );

    const updated = await this.updateContentItem(item, async (session) => {
      const fields: Record<string, any> = {};
      if (request.fileName !== undefined) {
        fields.fileName = await this.resolveFileName(
          item.getProduction,
          item.getParent,
          request.fileName,
          'articulo',
          session,
          itemId,
        );
      }
      if (request.title !== undefined) {
        fields.name = requireNonEmpty(request.title, 'El título del artículo');
      }
      if (request.blocks !== undefined) {
        assertStoredKeysAllowed(
          collectBlockFileKeys(request.blocks),
          userId,
          collectBlockFileKeys(
            item instanceof ProductionArticle ? item.getBlocks : [],
          ),
        );
        fields.blocks = sanitizeArticleBlocks(request.blocks);
      }
      return fields;
    });
    return this.buildItemView(production, updated, role);
  }

  private async updateContentItem(
    item: ProductionItem,
    buildFields: (session: ClientSession) => Promise<Record<string, any>>,
  ): Promise<ProductionItem> {
    try {
      return await this.inTransaction(async (session) => {
        const fields = await buildFields(session);
        if (Object.keys(fields).length === 0) return item;
        const updated = await this.itemRepository.updateById(
          item.getId!,
          fields,
          session,
        );
        if (!updated) throw new NotFoundException('Elemento no encontrado');
        return updated;
      });
    } catch (error: any) {
      if (isDuplicateKeyError(error, 'fileName')) {
        throw new BadRequestException(
          'Ya existe un elemento con ese ID en esta carpeta',
        );
      }
      throw error;
    }
  }

  async deleteItem(
    itemId: string,
    kind: ProductionItemKind,
    userId: string,
  ): Promise<void> {
    const item = await this.getItemOrFail(itemId, kind);
    const production = await this.getProductionOrFail(item.getProduction);
    await this.accessService.assertPermission(
      production,
      userId,
      'canEditContent',
    );
    const { storedKeys } = await this.inTransaction((session) =>
      this.cascadeService.deleteItems(production, [itemId], session),
    );
    await this.cascadeService.releaseStoredFiles(storedKeys);
  }

  /**
   * Mueve carpetas, archivos y artículos a otra carpeta del mismo blog (o a la
   * raíz si `targetParentId` viene vacío). No toca cupos: el contenido sigue en
   * el blog. El alcance y los tickets heredados pasan a ser los del destino.
   */
  async moveItems(
    productionId: string,
    itemIds: string[],
    targetParentId: string | undefined | null,
    userId: string,
  ): Promise<number> {
    const production = await this.getProductionOrFail(productionId);
    await this.accessService.assertPermission(
      production,
      userId,
      'canEditContent',
    );
    const targetId = targetParentId || null;
    await this.assertValidParent(production.getId!, targetId);

    const uniqueIds = [...new Set(itemIds)];
    if (uniqueIds.length === 0) {
      throw new BadRequestException('Elegí al menos un elemento para mover');
    }
    const items = await this.itemRepository.findByIds(
      production.getId!,
      uniqueIds,
    );
    if (items.length !== uniqueIds.length) {
      throw new NotFoundException('Elemento no encontrado');
    }

    // Una carpeta no puede terminar dentro de sí misma ni de una subcarpeta.
    if (targetId) {
      const targetChain = new Set([
        targetId,
        ...(await this.itemRepository.findAncestors(targetId)).map(
          (ancestor) => ancestor.getId!,
        ),
      ]);
      if (items.some((item) => targetChain.has(item.getId!))) {
        throw new BadRequestException(
          'No se puede mover una carpeta dentro de sí misma',
        );
      }
    }

    const toMove = items.filter((item) => (item.getParent ?? null) !== targetId);
    if (toMove.length === 0) return 0;

    try {
      return await this.inTransaction(async (session) => {
        for (const item of toMove) {
          const fields: Record<string, any> = { parent: targetId };
          if (
            item instanceof ProductionFile ||
            item instanceof ProductionArticle
          ) {
            // El ID `fileName` es único por carpeta (BLG-13): si en el destino
            // ya existe, se le agrega un sufijo.
            fields.fileName = await this.freeFileNameIn(
              production.getId!,
              targetId,
              item.getFileName,
              session,
            );
          }
          const updated = await this.itemRepository.updateById(
            item.getId!,
            fields,
            session,
          );
          if (!updated) throw new NotFoundException('Elemento no encontrado');
        }
        return toMove.length;
      });
    } catch (error: any) {
      if (isDuplicateKeyError(error, 'fileName')) {
        throw new BadRequestException(
          'Ya existe un elemento con ese ID en la carpeta de destino',
        );
      }
      throw error;
    }
  }

  /** `fileName` libre en el contenedor: el pedido o el pedido con sufijo. */
  private async freeFileNameIn(
    productionId: string,
    parentId: string | null,
    fileName: string,
    session: ClientSession,
  ): Promise<string> {
    let candidate = fileName;
    for (let suffix = 2; ; suffix++) {
      const exists = await this.itemRepository.existsFileName(
        productionId,
        parentId,
        candidate,
        undefined,
        session,
      );
      if (!exists) return candidate;
      candidate = `${fileName}-${suffix}`;
    }
  }

  // ---------------------------------------------------------------------------
  // Lectura
  // ---------------------------------------------------------------------------

  private async buildProductionView(
    production: Production,
    viewer: ProductionViewerContext,
    decision: AccessDecision,
  ): Promise<ProductionResponse> {
    const [ownerInfo, limits, fanSet, foldersCount, rootFilesCount] =
      await Promise.all([
      this.productionRepository.findOwnerInfo(
        production.getOwner,
        production.getOwnerType,
      ),
      this.accessService.canSeeInsights(viewer.role)
        ? this.accessService.getCreatorLimits(production)
        : Promise.resolve(null),
      this.accessService.findFanSet(viewer.userId, [production.getId!]),
      this.itemRepository.countFolders(production.getId!),
      this.itemRepository.countRootFiles(production.getId!),
    ]);
    return toProductionResponse(production, viewer.role, decision, {
      ownerInfo,
      foldersCount,
      rootFilesCount,
      filesPerBlogLimit: limits?.filesPerBlogLimit ?? null,
      pendingReviewProductionId: viewer.pendingReviewProductionId,
      isFan: fanSet.has(production.getId!),
    });
  }

  private async openProduction(
    production: Production | null,
    userId?: string,
    accessKey?: string,
  ) {
    if (!production) throw new NotFoundException('Producción no encontrada');
    const viewer = await this.accessService.buildViewerContext(
      production,
      userId,
      accessKey,
    );
    const decision = this.accessService.evaluateProduction(production, viewer);
    if (!decision.listed) {
      // No se revela la existencia de lo que está fuera del alcance.
      throw new NotFoundException('Producción no encontrada');
    }
    return { production, viewer, decision };
  }

  async findProductionById(
    productionId: string,
    userId?: string,
    accessKey?: string,
  ): Promise<ProductionResponse> {
    const { production, viewer, decision } = await this.openProduction(
      await this.productionRepository.findById(productionId),
      userId,
      accessKey,
    );
    return this.buildProductionView(production, viewer, decision);
  }

  async findProductionByUrl(
    url: string,
    userId?: string,
    accessKey?: string,
  ): Promise<ProductionResponse> {
    const { production, viewer, decision } = await this.openProduction(
      await this.productionRepository.findByUrl(url),
      userId,
      accessKey,
    );
    return this.buildProductionView(production, viewer, decision);
  }

  /**
   * Arma las tarjetas de un listado: el alcance del visitante se calcula una
   * sola vez y los dueños se traen en una sola consulta.
   */
  private async buildListViews(
    productions: Production[],
    scope: ProductionViewerScope,
  ): Promise<ProductionResponse[]> {
    const [ownersInfo, fanSet] = await Promise.all([
      this.productionRepository.findOwnersInfo(
        productions.map((production) => ({
          ownerId: production.getOwner,
          ownerType: production.getOwnerType,
        })),
      ),
      this.accessService.findFanSet(
        scope.userId,
        productions.map((production) => production.getId!),
      ),
    ]);

    const views: ProductionResponse[] = [];
    for (const production of productions) {
      const viewer = await this.accessService.contextFor(production, scope);
      const decision = this.accessService.evaluateProduction(production, viewer);
      // Fuera de vigencia no se lista (sí se abre por link, con el aviso).
      if (
        !decision.listed ||
        decision.lockReason === ProductionLockReason.schedule
      ) {
        continue;
      }
      const limits = this.accessService.canSeeInsights(viewer.role)
        ? await this.accessService.getCreatorLimits(production)
        : null;
      views.push(
        toProductionResponse(production, viewer.role, decision, {
          ownerInfo: ownersInfo.get(production.getOwner) ?? null,
          filesPerBlogLimit: limits?.filesPerBlogLimit ?? null,
          pendingReviewProductionId: viewer.pendingReviewProductionId,
          isFan: fanSet.has(production.getId!),
        }),
      );
    }
    return views;
  }

  async findProductionsByOwner(
    ownerId: string,
    ownerType: ProductionOwnerType | undefined,
    userId?: string,
  ): Promise<ProductionResponse[]> {
    const scope = await this.accessService.buildViewerScope(userId);
    // En el cartel se muestran también los blogs con clave (para poder
    // ingresarla) y los moderados sólo le llegan al staff (lo filtra el
    // evaluador).
    const { productions } = await this.productionRepository.findList(
      {
        ownerId,
        ownerType,
        visibilityConditions: this.accessService.buildListVisibilityConditions(
          scope,
        ),
        includeKeyProtected: true,
        includeModerated: true,
      },
      1,
      MAX_OWNER_PRODUCTIONS,
    );
    return this.buildListViews(productions, scope);
  }

  /**
   * Tarjetas de un conjunto de blogs en el orden recibido, filtrando lo que
   * el visitante no puede ver (ej. los blogs de los que es fan).
   */
  async findProductionsByIds(
    productionIds: string[],
    userId?: string,
  ): Promise<ProductionResponse[]> {
    const productions = await this.productionRepository.findByIds(productionIds);
    const byId = new Map(productions.map((p) => [p.getId!, p]));
    const ordered = productionIds
      .map((id) => byId.get(id))
      .filter((production): production is Production => !!production);
    return this.buildListViews(
      ordered,
      await this.accessService.buildViewerScope(userId),
    );
  }

  /**
   * Listado y buscador del explorar de Producciones (NAV-02, NAV-05), con las
   * mismas solapas que Anuncios:
   *
   * - Todas (sin `behaviourType`): todo lo que el visitante puede ver. Los
   *   blogs libres sólo aparecen si está dentro de su radio (salvo los propios
   *   y los de su agenda), como `findAllPostsGlobal`.
   * - Libres: blogs personales libres, públicos (o para registrados) y dentro
   *   del radio. No muestra los propios, como `findAllPosts`.
   * - Agenda: blogs personales de agenda de sus contactos, filtrables por tipo
   *   de relación (`relation`), como `findAllFriendsPosts`. Requiere sesión.
   *
   * `access` filtra por el ticket del blog completo (sin ticket, ticket
   * gratuito o pago): las sub-solapas de Libres y de Agenda.
   *
   * Los blogs con clave también se listan (se ve la tarjeta/header): el
   * evaluador los marca `listed` pero con el contenido bloqueado hasta que el
   * visitante ingrese la clave (VIS-05 / INV-02).
   */
  async findAllProductions(
    page: number,
    limit: number,
    userId?: string,
    searchTerm?: string,
    options: ProductionExploreOptions = {},
  ): Promise<ProductionListResponse> {
    const { safePage, safeLimit } = normalizePagination(page, limit);
    const searchRegex = buildProductionSearchRegex(searchTerm);
    if (searchTerm && !searchRegex) return { productions: [], hasMore: false };

    const { behaviourType, userLocation, relation, access } = options;
    const [scope, accessFilter] = await Promise.all([
      this.accessService.buildViewerScope(userId),
      this.accessService.buildAccessFilter(access),
    ]);
    const geo = userLocation
      ? {
          latitude: userLocation.latitude,
          longitude: userLocation.longitude,
          areas: buildGeoAreas(userLocation.areas),
          bypassOwnerIds: [
            ...(scope.userId ? [scope.userId] : []),
            ...Array.from(scope.relationMap.keys()),
          ],
        }
      : undefined;

    let filter: ProductionListFilter;
    if (behaviourType === ProductionBehaviourType.agenda) {
      if (!scope.userId) return { productions: [], hasMore: false };
      const relationMap = await this.accessService.buildRelationMap(
        scope.userId,
        relation,
      );
      if (relationMap.size === 0) return { productions: [], hasMore: false };
      filter = {
        behaviourType,
        ownerIds: Array.from(relationMap.keys()),
        visibilityConditions:
          this.accessService.buildRelationVisibilityConditions(relationMap),
        searchRegex,
        includeKeyProtected: true,
        includeModerated: false,
      };
    } else if (behaviourType === ProductionBehaviourType.libre) {
      filter = {
        behaviourType,
        excludeOwnerId: scope.userId,
        visibilityConditions: [
          {
            visibility: {
              $in: scope.userId
                ? [ProductionVisibility.public, ProductionVisibility.registered]
                : [ProductionVisibility.public],
            },
          },
        ],
        searchRegex,
        includeKeyProtected: true,
        includeModerated: false,
        // En Libres el radio se respeta siempre, también para la agenda.
        geo: geo && { ...geo, bypassOwnerIds: [] },
      };
    } else {
      filter = {
        visibilityConditions: this.accessService.buildListVisibilityConditions(
          scope,
        ),
        searchRegex,
        includeKeyProtected: true,
        includeModerated: false,
        geo,
      };
    }

    const { productions, hasMore } = await this.productionRepository.findList(
      { ...filter, ...accessFilter, activeAt: new Date() },
      safePage,
      safeLimit,
    );
    return {
      productions: await this.buildListViews(productions, scope),
      hasMore,
    };
  }

  /**
   * "Producciones destacadas" del home (NAV-03): primero las marcadas por un
   * admin y después las de más fans. Si no hay, la lista viene vacía y el front
   * no muestra la sección.
   */
  async findFeaturedProductions(
    limit: number,
    userId?: string,
  ): Promise<ProductionResponse[]> {
    const { safeLimit } = normalizePagination(1, limit);
    const scope = await this.accessService.buildViewerScope(userId);
    const productions = await this.productionRepository.findFeatured(
      {
        visibilityConditions: this.accessService.buildListVisibilityConditions(
          scope,
        ),
        includeKeyProtected: false,
        includeModerated: false,
        activeAt: new Date(),
      },
      safeLimit,
    );
    return this.buildListViews(productions, scope);
  }

  /** Sólo admins de la plataforma: fija o quita un blog de destacados. */
  async setProductionFeatured(
    productionId: string,
    isFeatured: boolean,
  ): Promise<ProductionResponse> {
    const production = await this.productionRepository.setFeatured(
      productionId,
      isFeatured,
    );
    if (!production) throw new NotFoundException('Producción no encontrada');
    const [view] = await this.buildListViews(
      [production],
      await this.accessService.buildViewerScope(null),
    );
    return (
      view ??
      toProductionResponse(
        production,
        ProductionRole.visitor,
        { listed: true, canViewContent: false },
        {},
      )
    );
  }

  async getProductionItems(
    productionId: string,
    parentId: string | undefined,
    userId?: string,
    accessKey?: string,
  ): Promise<ProductionItemsResponse> {
    const { production, viewer, decision } = await this.openProduction(
      await this.productionRepository.findById(productionId),
      userId,
      accessKey,
    );
    const productionView = await this.buildProductionView(
      production,
      viewer,
      decision,
    );

    // Sin acceso al blog (clave o reseña pendiente) se muestra sólo el header.
    if (!decision.canViewContent) {
      return {
        production: productionView,
        parent: null,
        breadcrumb: [],
        items: [],
      };
    }

    const tickets = await this.accessService.getTickets(production.getId!);
    let parent: ProductionItem | null = null;
    let ancestors: ProductionItem[] = [];
    if (parentId) {
      parent = await this.getItemOrFail(parentId, ProductionItemKind.folder);
      if (parent.getProduction !== production.getId) {
        throw new NotFoundException('Elemento no encontrado');
      }
      ancestors = await this.itemRepository.findAncestors(parentId);
    }
    const parentChain = parent ? [parent, ...ancestors] : [];

    let parentView: ProductionItemResponse | null = null;
    if (parent) {
      const parentDecision = this.evaluateItem(
        production,
        parentChain,
        tickets,
        viewer,
      );
      if (!parentDecision.listed) {
        throw new NotFoundException('Elemento no encontrado');
      }
      parentView = await this.toItemView(
        production,
        parent,
        parentChain,
        parentDecision,
        viewer,
        tickets,
      );
    }

    const children = await this.itemRepository.findChildren(
      production.getId!,
      parentId ?? null,
    );
    const previews = await this.itemRepository.findChildrenPreview(
      production.getId!,
      children
        .filter((child) => child.getKind === ProductionItemKind.folder)
        .map((child) => child.getId!),
      FOLDER_PREVIEW_FETCH,
    );
    const items: ProductionItemResponse[] = [];
    for (const child of children) {
      const chain = [child, ...parentChain];
      const childDecision = this.evaluateItem(production, chain, tickets, viewer);
      if (!childDecision.listed) continue;
      const view = await this.toItemView(
        production,
        child,
        chain,
        childDecision,
        viewer,
        tickets,
      );
      // La grilla no trae el contenido de los artículos (puede pesar varios
      // MB): se pide por ítem con `getProductionItemById`.
      if (child.getKind === ProductionItemKind.article) view.blocks = null;
      if (child.getKind === ProductionItemKind.folder) {
        view.folderPreview = this.buildFolderPreview(
          production,
          previews.get(child.getId!) ?? [],
          chain,
          tickets,
          viewer,
        );
      }
      items.push(view);
    }

    return {
      production: productionView,
      parent: parentView,
      breadcrumb: [...parentChain]
        .reverse()
        .map((node) => ({ _id: node.getId!, name: node.getName })),
      items,
    };
  }

  /**
   * Todo el árbol del blog en una lista plana, para el mapa donde el staff ve
   * qué es gratuito y qué va con ticket. Sin contenido: sólo estructura.
   */
  async getProductionMap(
    productionId: string,
    userId: string,
  ): Promise<ProductionMapNodeResponse[]> {
    const production = await this.getProductionOrFail(productionId);
    await this.accessService.assertPermission(
      production,
      userId,
      'canManageAccess',
    );
    const nodes = await this.itemRepository.findAllNodes(production.getId!);
    return nodes.map((node) => ({
      _id: node.getId!,
      parent: node.getParent ?? null,
      kind: node.getKind,
      name: node.getName,
      fileType: node instanceof ProductionFile ? node.getFileType : null,
      visibility: node.getVisibility ?? null,
    }));
  }

  async getProductionItemById(
    itemId: string,
    userId?: string,
    accessKey?: string,
  ): Promise<ProductionItemResponse> {
    const item = await this.getItemOrFail(itemId);
    const { production, viewer, decision } = await this.openProduction(
      await this.productionRepository.findById(item.getProduction),
      userId,
      accessKey,
    );
    if (!decision.canViewContent) {
      throw new NotFoundException('Elemento no encontrado');
    }
    const tickets = await this.accessService.getTickets(production.getId!);
    const chain = [item, ...(await this.itemRepository.findAncestors(itemId))];
    const itemDecision = this.evaluateItem(production, chain, tickets, viewer);
    if (!itemDecision.listed) {
      throw new NotFoundException('Elemento no encontrado');
    }
    const view = await this.toItemView(
      production,
      item,
      chain,
      itemDecision,
      viewer,
      tickets,
    );
    if (itemDecision.canViewContent) {
      await this.accessService.registerContentAccess(viewer, itemDecision);
    }
    return view;
  }

  /**
   * Vista previa de una carpeta: hasta FOLDER_PREVIEW_SIZE elementos de adentro.
   * Cada uno pasa por la misma evaluación de acceso que al abrir la carpeta: lo
   * que no se lista no aparece, y la key sólo viaja en fotos que el usuario
   * puede ver (el resto se muestra con el ícono de su tipo).
   */
  private buildFolderPreview(
    production: Production,
    candidates: ProductionItem[],
    folderChain: ProductionItem[],
    tickets: TicketRef[],
    viewer: ProductionViewerContext,
  ): ProductionFolderPreviewResponse[] {
    const preview: ProductionFolderPreviewResponse[] = [];
    for (const candidate of candidates) {
      if (preview.length >= FOLDER_PREVIEW_SIZE) break;
      const decision = this.evaluateItem(
        production,
        [candidate, ...folderChain],
        tickets,
        viewer,
      );
      if (!decision.listed) continue;
      const isFile = candidate instanceof ProductionFile;
      const showsPhoto =
        isFile &&
        decision.canViewContent &&
        candidate.getFileType === ProductionFileType.photo;
      preview.push({
        _id: candidate.getId!,
        kind: candidate.getKind,
        fileType: isFile ? candidate.getFileType : undefined,
        key: showsPhoto ? candidate.getKey : null,
      });
    }
    return preview;
  }

  private evaluateItem(
    production: Production,
    chain: ProductionItem[],
    tickets: TicketRef[],
    viewer: ProductionViewerContext,
  ): AccessDecision {
    return this.accessService.evaluateChain(production, chain, tickets, viewer);
  }

  private async toItemView(
    production: Production,
    item: ProductionItem,
    chain: ProductionItem[],
    decision: AccessDecision,
    viewer: ProductionViewerContext,
    tickets: TicketRef[],
  ): Promise<ProductionItemResponse> {
    return toItemResponse(item, {
      role: viewer.role,
      decision,
      effectiveVisibility: resolveEffectiveVisibility(
        chain.map((node) => node.getVisibility),
        production.getVisibility,
      ),
      ticket: this.accessService.toTicketSummary(decision.ticketId, tickets),
    });
  }

  async getProductionLimits(userId: string): Promise<ProductionLimitsResponse> {
    return this.accessService.buildUserLimitsResponse(userId);
  }

  // ---------------------------------------------------------------------------
  // Blogs de grupo: eventos del módulo de grupos (Fase 6)
  // ---------------------------------------------------------------------------

  /** Al borrarse un grupo se borra su blog (RNF-05). Acción del sistema. */
  async deleteGroupBlog(groupId: string): Promise<void> {
    const production = await this.productionRepository.findGroupBlog(groupId);
    if (!production) return;
    const storedKeys = await this.inTransaction((session) =>
      this.cascadeService.deleteProduction(production, session),
    );
    await this.cascadeService.releaseStoredFiles(storedKeys);
    this.logger.log(
      `Group blog ${production.getId} deleted with group ${groupId}`,
    );
  }

  /**
   * Cuando el creator del grupo cede el grupo, el blog pasa al nuevo creator:
   * cuenta para su límite de blogs de grupo, usa su plan (GRP-08) y es quien
   * cobra (GRP-05). El alias/CBU del creator anterior se borra para no
   * liquidarle ventas de un blog que ya no administra.
   */
  async transferGroupBlog(
    groupId: string,
    previousCreator: string,
    newCreator: string,
  ): Promise<void> {
    const production = await this.productionRepository.findGroupBlog(groupId);
    if (!production || production.getCreator === newCreator) return;

    await this.inTransaction(async (session) => {
      await this.productionRepository.updateById(
        production.getId!,
        { creator: new Types.ObjectId(newCreator), aliasCbu: null },
        session,
      );
      await this.userService.removeProductionFromUser(
        production.getId!,
        previousCreator,
        { session },
      );
      await this.userService.saveNewProductionInUser(
        production.getId!,
        newCreator,
        { session },
      );
    });
    this.logger.log(
      `Group blog ${production.getId} transferred from ${previousCreator} to ${newCreator}`,
    );
  }

  // ---------------------------------------------------------------------------
  // Alcance y clave (Fase 3)
  // ---------------------------------------------------------------------------

  /** Alcance por defecto del blog (VIS-01). */
  async setProductionVisibility(
    productionId: string,
    visibility: ProductionVisibility,
    userId: string,
  ): Promise<ProductionResponse> {
    const production = await this.getProductionOrFail(productionId);
    await this.accessService.assertPermission(
      production,
      userId,
      'canManageAccess',
    );
    // Un blog libre es público o para registrados; uno de agenda, para la
    // agenda de contactos (en los dos se puede dejar "Sólo yo").
    assertVisibilityMatchesBehaviour(production.getBehaviourType, visibility);
    await this.productionRepository.updateById(productionId, { visibility });
    return this.findProductionById(productionId, userId);
  }

  /**
   * Cambia el comportamiento de un blog personal (libre ↔ agenda), como
   * `updateBehaviourType` de Anuncios: valida el cupo del comportamiento nuevo
   * y ajusta el alcance. Pasar a libre exige ubicación y radio.
   */
  async updateProductionBehaviour(
    productionId: string,
    behaviourType: ProductionBehaviourType,
    visibility: ProductionVisibility | undefined,
    geoLocation: ProductionGeoLocationInput | undefined,
    userId: string,
  ): Promise<ProductionResponse> {
    const production = await this.getProductionOrFail(productionId);
    await this.accessService.assertPermission(
      production,
      userId,
      'canManageAccess',
    );
    if (production.isGroupBlog) {
      throw new BadRequestException(
        'Los blogs de grupo no son geolocalizados ni de agenda',
      );
    }

    const nextVisibility = visibility ?? defaultVisibilityFor(behaviourType);
    assertVisibilityMatchesBehaviour(behaviourType, nextVisibility);
    const fields: Record<string, any> = {
      behaviourType,
      visibility: nextVisibility,
    };
    if (behaviourType === ProductionBehaviourType.libre) {
      fields.geoLocation =
        geoLocation || !production.getGeoLocation
          ? normalizeGeoLocation(geoLocation)
          : production.getGeoLocation;
    }

    await this.inTransaction(async (session) => {
      if (production.getBehaviourType !== behaviourType) {
        // El blog todavía cuenta en su comportamiento actual, así que el cupo
        // del nuevo tiene que tener lugar para uno más.
        const allowed = await this.userService.isThisUserAllowedToCreateBlog(
          production.getCreator,
          ProductionOwnerType.User,
          session,
          behaviourType,
        );
        if (!allowed) {
          throw new BadRequestException(
            blogLimitMessage(
              ProductionOwnerType.User,
              behaviourType,
              await this.userService
                .getProductionLimitsFromUserByUserId(production.getCreator, session)
                .catch(() => null),
            ),
          );
        }
      }
      await this.productionRepository.updateById(productionId, fields, session);
    });
    return this.findProductionById(productionId, userId);
  }

  /**
   * Alcance propio de una carpeta o archivo (VIS-04). null = vuelve a heredar
   * del padre (VIS-03).
   */
  async setProductionItemVisibility(
    itemId: string,
    visibility: ProductionVisibility | null,
    userId: string,
  ): Promise<ProductionItemResponse> {
    const item = await this.getItemOrFail(itemId);
    const production = await this.getProductionOrFail(item.getProduction);
    const role = await this.accessService.assertPermission(
      production,
      userId,
      'canManageAccess',
    );
    const updated = await this.itemRepository.updateById(itemId, {
      visibility: visibility ?? null,
    });
    return this.buildItemView(production, updated!, role);
  }

  /**
   * Configura o quita la clave del blog (INV-01, RNF-13). Cambiarla invalida
   * los accesos otorgados con la clave anterior.
   */
  async setProductionAccessKey(
    productionId: string,
    accessKey: string | null,
    userId: string,
  ): Promise<ProductionResponse> {
    const production = await this.getProductionOrFail(productionId);
    await this.accessService.assertPermission(
      production,
      userId,
      'canManageAccess',
    );
    const hash = accessKey ? await hashAccessKey(accessKey) : null;
    await this.productionRepository.setAccessKeyHash(productionId, hash);
    this.logger.log(
      `Access key ${hash ? 'set' : 'removed'} for production ${productionId}`,
    );
    return this.findProductionById(productionId, userId);
  }

  /** El visitante ingresa la clave del blog (tipo Zoom). */
  async unlockProductionWithKey(
    productionId: string,
    accessKey: string,
    userId: string | undefined,
  ): Promise<ProductionResponse> {
    const production = await this.getProductionOrFail(productionId);
    if (!production.hasAccessKey) {
      return this.findProductionById(productionId, userId);
    }
    await this.accessService.unlockWithKey(production, userId, accessKey);
    return this.findProductionById(productionId, userId);
  }
}
