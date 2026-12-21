import { Inject, Injectable } from '@nestjs/common';
import { ClientSession } from 'mongoose';

import { MyLoggerService } from 'src/contexts/module_shared/logger/logger.service';
import { UserServiceInterface } from 'src/contexts/module_user/user/domain/service/user.service.interface';
import { Production } from '../../domain/entity/production.entity';
import { ProductionRepositoryInterface } from '../../domain/repository/production.repository.interface';
import { ProductionItemRepositoryInterface } from '../../domain/repository/production-item.repository.interface';
import { ProductionAccessGrantRepositoryInterface } from '../../domain/repository/production-access-grant.repository.interface';
import {
  ProductionTicketPurchaseRepositoryInterface,
  ProductionTicketRepositoryInterface,
} from '../../domain/repository/production-ticket.repository.interface';
import { ProductionAuditRepositoryInterface } from '../../domain/repository/production-audit.repository.interface';
import { ProductionCommunityRepositoryInterface } from '../../domain/repository/production-community.repository.interface';
import { ProductionReportRepositoryInterface } from '../../domain/repository/production-report.repository.interface';
import {
  FILE_STORAGE_SERVICE,
  FileStorageServiceInterface,
} from 'src/contexts/module_shared/file-storage/domain/file-storage.interface';
import { isFirebaseKey } from 'src/contexts/module_shared/file-storage/domain/file-key';
import { PRODUCTION_STORAGE_PURPOSES } from '../functions/production.stored-files';

export interface DeletedItemsResult {
  deletedIds: string[];
  freedQuota: number;
  /**
   * Keys de Firebase Storage (`fb/`) de lo borrado. Se borran del bucket con
   * `releaseStoredFiles` DESPUÉS de que confirma la transacción.
   */
  storedKeys: string[];
}

const BLOG_CLOSED_REASON = 'Se cerró el blog';
const CONTENT_DELETED_REASON = 'Se borró el contenido del ticket';

/**
 * Hard delete en cascada de MP (RNF-05, BLG-06): mismo criterio que Anuncios,
 * sin soft delete. Siempre corre dentro de la transacción de quien lo llama.
 *
 * Excepción deliberada: las compras de tickets no se borran porque son
 * registros contables (factura del 10%, liquidación del 90%). Se cierran:
 * las pendientes se cancelan y las activas vencen (TKT-08).
 */
@Injectable()
export class ProductionCascadeService {
  constructor(
    private readonly logger: MyLoggerService,
    @Inject('ProductionRepositoryInterface')
    private readonly productionRepository: ProductionRepositoryInterface,
    @Inject('ProductionItemRepositoryInterface')
    private readonly itemRepository: ProductionItemRepositoryInterface,
    @Inject('UserServiceInterface')
    private readonly userService: UserServiceInterface,
    @Inject('ProductionAccessGrantRepositoryInterface')
    private readonly grantRepository: ProductionAccessGrantRepositoryInterface,
    @Inject('ProductionTicketRepositoryInterface')
    private readonly ticketRepository: ProductionTicketRepositoryInterface,
    @Inject('ProductionTicketPurchaseRepositoryInterface')
    private readonly purchaseRepository: ProductionTicketPurchaseRepositoryInterface,
    @Inject('ProductionAuditRepositoryInterface')
    private readonly auditRepository: ProductionAuditRepositoryInterface,
    @Inject('ProductionCommunityRepositoryInterface')
    private readonly communityRepository: ProductionCommunityRepositoryInterface,
    @Inject('ProductionReportRepositoryInterface')
    private readonly reportRepository: ProductionReportRepositoryInterface,
    @Inject(FILE_STORAGE_SERVICE)
    private readonly fileStorage: FileStorageServiceInterface,
  ) {}

  /**
   * Borra del bucket los archivos de Firebase Storage de lo que se borró. Se
   * llama con la transacción ya confirmada: si falla, se loguea y no se
   * revierte nada (a lo sumo quedan objetos huérfanos). Las keys de UploadThing
   * las sigue borrando el cliente.
   */
  async releaseStoredFiles(keys: string[]): Promise<void> {
    const storedKeys = keys.filter((key) => isFirebaseKey(key));
    if (storedKeys.length === 0) return;
    try {
      await this.fileStorage.deleteStoredFilesAsSystem(
        storedKeys,
        PRODUCTION_STORAGE_PURPOSES,
      );
    } catch (error: any) {
      this.logger.error(
        `No se pudieron borrar ${storedKeys.length} archivos de Firebase Storage: ${error?.message}`,
      );
    }
  }

  /** Devuelve las keys `fb/` del blog borrado (ver `releaseStoredFiles`). */
  async deleteProduction(
    production: Production,
    session: ClientSession,
  ): Promise<string[]> {
    const productionId = production.getId!;

    const itemKeys = await this.itemRepository.findStoredFileKeys(
      { productionId },
      session,
    );
    const storedKeys = [
      ...itemKeys,
      production.getHeaderPhotoKey,
      production.getWelcomeVideoKey,
      ...(production.getShelf ?? []).map((entry: any) => entry?.imageKey),
    ].filter((key): key is string => isFirebaseKey(key));

    const deletedItems = await this.itemRepository.deleteByProduction(
      productionId,
      session,
    );
    this.logger.log(
      `Deleting production ${productionId}: ${deletedItems} items removed`,
    );
    await this.grantRepository.deleteByProduction(productionId, session);
    await this.auditRepository.deleteByProduction(productionId, session);
    await this.communityRepository.deleteByProduction(productionId, session);
    await this.reportRepository.deleteByProduction(productionId, session);
    await this.ticketRepository.deleteByProduction(productionId, session);
    await this.purchaseRepository.closeByFilter(
      { productionId },
      BLOG_CLOSED_REASON,
      new Date(),
      session,
    );

    // Libera el cupo de blogs del creator (User.productions[]).
    await this.userService.removeProductionFromUser(
      productionId,
      production.getCreator,
      { session },
    );
    if (production.isGroupBlog) {
      await this.productionRepository.setGroupBlog(
        production.getOwner,
        null,
        session,
      );
    }
    await this.productionRepository.deleteById(productionId, session);
    return storedKeys;
  }

  /**
   * Borra ítems con todo su subárbol (una carpeta arrastra su contenido) y
   * libera el cupo de archivos del blog (BLG-06, SB-03).
   */
  async deleteItems(
    production: Production,
    itemIds: string[],
    session: ClientSession,
  ): Promise<DeletedItemsResult> {
    const productionId = production.getId!;
    const ids = new Set<string>();
    const quotaIds = new Set<string>();

    for (const itemId of itemIds) {
      const subtree = await this.itemRepository.findSubtree(itemId, session);
      subtree.ids.forEach((id) => ids.add(id));
      subtree.quotaIds.forEach((id) => quotaIds.add(id));
    }

    const deletedIds = Array.from(ids);
    if (deletedIds.length === 0) {
      return { deletedIds, freedQuota: 0, storedKeys: [] };
    }

    const storedKeys = (
      await this.itemRepository.findStoredFileKeys(
        { productionId, itemIds: deletedIds },
        session,
      )
    ).filter((key) => isFirebaseKey(key));

    await this.itemRepository.deleteByIds(deletedIds, session);
    await this.productionRepository.decrementFilesCount(
      productionId,
      quotaIds.size,
      session,
    );
    await this.productionRepository.removeFromShowcase(
      productionId,
      deletedIds,
      session,
    );
    await this.communityRepository.deleteCommentsByItems(
      productionId,
      deletedIds,
      session,
    );
    await this.communityRepository.deletePhotoVotesByItems(
      productionId,
      deletedIds,
      session,
    );
    await this.reportRepository.deleteByItems(productionId, deletedIds, session);

    const ticketIds = await this.ticketRepository.deleteByTargets(
      productionId,
      deletedIds,
      session,
    );
    await this.purchaseRepository.closeByFilter(
      { productionId, ticketIds },
      CONTENT_DELETED_REASON,
      new Date(),
      session,
    );

    return { deletedIds, freedQuota: quotaIds.size, storedKeys };
  }
}
