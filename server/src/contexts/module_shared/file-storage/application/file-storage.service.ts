import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

import {
  FILE_STORAGE_GATEWAY,
  FileStorageActor,
  FileStorageGatewayInterface,
  FileStorageServiceInterface,
  UploadedFileResult,
  UploadSessionRequest,
  UploadSessionResult,
} from '../domain/file-storage.interface';
import {
  buildFirebaseUrl,
  buildObjectPath,
  isFirebaseKey,
  parseObjectPath,
  stripVideoSuffix,
} from '../domain/file-key';
import { UploadPurpose } from '../domain/upload-purpose.enum';
import { checkUploadRule } from './upload-rules';
import {
  getFileStorageAllowedOrigins,
  getFileStorageBucketName,
  getFileStorageProvider,
} from './file-storage.config';

/** Cuántos archivos se pueden pedir en una sola llamada. */
export const MAX_FILES_PER_REQUEST = 20;
const MONGO_ID_REGEX = /^[a-f0-9]{24}$/;

/** Mensajes que muestra el cliente (los mismos que mostraba con UploadThing). */
export const UPLOAD_ERRORS = {
  TOO_LARGE: 'El archivo supera el tamaño máximo permitido',
  BAD_TYPE: 'Tipo de archivo no soportado',
  EMPTY: 'El archivo está vacío',
  FORBIDDEN: 'No tenés permiso para subir este archivo',
  NOT_FOUND: 'No se encontró el archivo subido',
  UPLOAD_PROVIDER_DISABLED:
    'Las subidas están desactivadas en este momento. Probá de nuevo en unos minutos.',
  FILE_STORAGE_NOT_CONFIGURED:
    'No se pudo subir el archivo: el almacenamiento no está configurado.',
  ORIGIN_NOT_ALLOWED: 'No se pudo subir el archivo desde este sitio.',
  UPLOAD_FAILED: 'No se pudo subir el archivo',
} as const;

type UploadErrorCode = keyof typeof UPLOAD_ERRORS;

const badRequest = (code: UploadErrorCode) =>
  new BadRequestException({ code, message: UPLOAD_ERRORS[code] });
const forbidden = (code: UploadErrorCode) =>
  new ForbiddenException({ code, message: UPLOAD_ERRORS[code] });
const unavailable = (code: UploadErrorCode) =>
  new ServiceUnavailableException({ code, message: UPLOAD_ERRORS[code] });

/**
 * Subidas a Firebase Storage (plan-migracion-uploadthing-a-firebase-storage.md §3).
 *
 * El server abre una sesión de subida reanudable de GCS para UN archivo en UN
 * path, el navegador sube los bytes directo a GCS y después confirma: ahí se
 * lee el peso real. Los permisos, los tipos y los topes los decide el server
 * (`upload-rules.ts`), no el navegador.
 */
@Injectable()
export class FileStorageService implements FileStorageServiceInterface {
  private readonly logger = new Logger(FileStorageService.name);

  constructor(
    @Inject(FILE_STORAGE_GATEWAY)
    private readonly gateway: FileStorageGatewayInterface,
  ) {}

  private assertActor(actor: FileStorageActor): void {
    if (!actor?.userId || !MONGO_ID_REGEX.test(actor.userId)) {
      throw forbidden('FORBIDDEN');
    }
  }

  private assertBatch(length: number): void {
    if (length === 0) throw badRequest('BAD_TYPE');
    if (length > MAX_FILES_PER_REQUEST) {
      throw new BadRequestException({
        code: 'TOO_MANY_FILES',
        message: `Se pueden subir hasta ${MAX_FILES_PER_REQUEST} archivos a la vez`,
      });
    }
  }

  private requireBucket(): string {
    const bucket = getFileStorageBucketName();
    if (!bucket) {
      this.logger.error('FILE_STORAGE_BUCKET no está configurado');
      throw unavailable('FILE_STORAGE_NOT_CONFIGURED');
    }
    return bucket;
  }

  private resolveOrigin(origin: string | null): string {
    const allowed = getFileStorageAllowedOrigins();
    if (allowed.length === 0) {
      this.logger.error('FILE_STORAGE_ALLOWED_ORIGINS no está configurado');
      throw unavailable('FILE_STORAGE_NOT_CONFIGURED');
    }
    const normalized = origin?.trim().replace(/\/+$/, '');
    if (!normalized || !allowed.includes(normalized)) {
      this.logger.warn(`Origen no permitido para subir: ${origin ?? '(vacío)'}`);
      throw forbidden('ORIGIN_NOT_ALLOWED');
    }
    return normalized;
  }

  async createUploadSessions(
    requests: UploadSessionRequest[],
    actor: FileStorageActor,
    origin: string | null,
  ): Promise<UploadSessionResult[]> {
    if (getFileStorageProvider() !== 'firebase') {
      throw unavailable('UPLOAD_PROVIDER_DISABLED');
    }
    this.assertActor(actor);
    this.assertBatch(requests?.length ?? 0);
    const bucket = this.requireBucket();
    const allowedOrigin = this.resolveOrigin(origin);

    // Se valida todo antes de abrir la primera sesión.
    for (const request of requests) {
      const size = Number(request.size);
      if (Number.isFinite(size) && size <= 0) throw badRequest('EMPTY');
      const check = checkUploadRule(
        request.purpose,
        request.contentType,
        size,
        actor.isAdmin,
      );
      if (!check.ok) {
        throw check.code === 'FORBIDDEN'
          ? forbidden('FORBIDDEN')
          : badRequest(check.code);
      }
    }

    const sessions: UploadSessionResult[] = [];
    for (const request of requests) {
      const path = buildObjectPath(
        request.purpose,
        actor.userId,
        request.fileName ?? '',
      );
      let uploadUrl: string;
      try {
        uploadUrl = await this.gateway.createResumableUpload(path, {
          origin: allowedOrigin,
          contentType: request.contentType,
          size: Math.floor(Number(request.size)),
          metadata: {
            uploadedBy: actor.userId,
            purpose: request.purpose,
            // Sólo informativo; se recorta para no guardar nombres enormes.
            originalName: (request.fileName ?? '').slice(0, 200),
          },
        });
      } catch (error: any) {
        this.logger.error(
          `No se pudo abrir la sesión de subida de ${path}: ${error?.message}`,
        );
        throw unavailable('UPLOAD_FAILED');
      }
      sessions.push({
        key: path,
        uploadUrl,
        publicUrl: buildFirebaseUrl(bucket, path),
      });
    }
    return sessions;
  }

  async confirmUploads(
    keys: string[],
    actor: FileStorageActor,
  ): Promise<UploadedFileResult[]> {
    this.assertActor(actor);
    this.assertBatch(keys?.length ?? 0);
    const bucket = this.requireBucket();

    const results: UploadedFileResult[] = [];
    for (const key of keys) {
      const parsed = parseObjectPath(key);
      if (!parsed || parsed.ownerId !== actor.userId) {
        throw forbidden('FORBIDDEN');
      }
      let metadata;
      try {
        metadata = await this.gateway.getMetadata(parsed.path);
      } catch (error: any) {
        this.logger.error(
          `No se pudo leer ${parsed.path}: ${error?.message}`,
        );
        throw unavailable('UPLOAD_FAILED');
      }
      if (!metadata) throw badRequest('NOT_FOUND');

      // El tope se vuelve a mirar con el peso y el tipo reales: la sesión no
      // alcanza para frenar a quien declara un archivo y sube otro.
      const check = checkUploadRule(
        parsed.purpose,
        metadata.contentType,
        metadata.size,
        actor.isAdmin,
      );
      if (!check.ok) {
        await this.safeDelete(parsed.path);
        throw check.code === 'FORBIDDEN'
          ? forbidden('FORBIDDEN')
          : badRequest(check.code);
      }
      results.push({
        key: parsed.path,
        url: buildFirebaseUrl(bucket, parsed.path),
        sizeBytes: metadata.size,
        contentType: metadata.contentType,
      });
    }
    return results;
  }

  async deleteStoredFiles(
    keys: string[],
    actor: FileStorageActor,
  ): Promise<boolean> {
    this.assertActor(actor);
    if (!getFileStorageBucketName()) return true;
    const paths = new Set<string>();
    for (const key of keys ?? []) {
      // Las keys de UploadThing las sigue borrando el cliente.
      if (!isFirebaseKey(key)) continue;
      const parsed = parseObjectPath(key);
      if (!parsed) continue;
      if (parsed.ownerId !== actor.userId && !actor.isAdmin) {
        this.logger.warn(
          `deleteStoredFiles: ${actor.userId} pidió borrar un archivo ajeno (${parsed.path}); se ignora`,
        );
        continue;
      }
      paths.add(parsed.path);
    }
    for (const path of paths) await this.safeDelete(path);
    return true;
  }

  async deleteStoredFilesAsSystem(
    keys: string[],
    purposes: readonly UploadPurpose[],
  ): Promise<void> {
    if (!getFileStorageBucketName()) return;
    const paths = new Set<string>();
    for (const key of keys ?? []) {
      const parsed = parseObjectPath(key);
      if (!parsed) continue;
      if (!purposes.includes(parsed.purpose)) {
        this.logger.warn(
          `deleteStoredFilesAsSystem: se pidió borrar un archivo de otro uso (${parsed.path}); se ignora`,
        );
        continue;
      }
      paths.add(parsed.path);
    }
    for (const path of paths) await this.safeDelete(path);
  }

  async getStoredFileSize(key: string): Promise<number | null> {
    if (!isFirebaseKey(key) || !getFileStorageBucketName()) return null;
    try {
      const metadata = await this.gateway.getMetadata(stripVideoSuffix(key));
      return metadata ? metadata.size : null;
    } catch (error: any) {
      this.logger.error(`No se pudo leer el peso de ${key}: ${error?.message}`);
      return null;
    }
  }

  private async safeDelete(path: string): Promise<void> {
    try {
      await this.gateway.delete(path);
    } catch (error: any) {
      this.logger.error(`No se pudo borrar ${path}: ${error?.message}`);
    }
  }
}
