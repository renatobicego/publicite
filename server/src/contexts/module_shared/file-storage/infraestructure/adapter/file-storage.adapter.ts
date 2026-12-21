import { Inject, Injectable } from '@nestjs/common';

import { isAdminToken } from 'src/contexts/module_shared/auth/clerk-auth/clerk.role';
import {
  FILE_STORAGE_SERVICE,
  FileStorageServiceInterface,
  UploadedFileResult,
  UploadSessionRequest,
  UploadSessionResult,
} from '../../domain/file-storage.interface';
import {
  FileStorageAdapterInterface,
  FileStorageRequestContext,
} from '../../domain/file-storage.adapter.interface';
import { parseObjectPath } from '../../domain/file-key';
import { UPLOAD_RULES } from '../../application/upload-rules';

/**
 * Entre el resolver y el servicio. Resuelve el rol de admin (rol de Clerk,
 * como `AdminGuard`) sólo cuando hace falta, porque puede costar una llamada a
 * la API de Clerk.
 */
@Injectable()
export class FileStorageAdapter implements FileStorageAdapterInterface {
  constructor(
    @Inject(FILE_STORAGE_SERVICE)
    private readonly fileStorageService: FileStorageServiceInterface,
  ) {}

  private async isAdmin(
    context: FileStorageRequestContext,
    needed: boolean,
  ): Promise<boolean> {
    if (!needed || !context.token) return false;
    return isAdminToken(context.token);
  }

  async createUploadSessions(
    requests: UploadSessionRequest[],
    context: FileStorageRequestContext,
  ): Promise<UploadSessionResult[]> {
    const isAdmin = await this.isAdmin(
      context,
      (requests ?? []).some((request) => UPLOAD_RULES[request.purpose]?.adminOnly),
    );
    return this.fileStorageService.createUploadSessions(
      requests,
      { userId: context.userId, isAdmin },
      context.origin,
    );
  }

  async confirmUploads(
    keys: string[],
    context: FileStorageRequestContext,
  ): Promise<UploadedFileResult[]> {
    const isAdmin = await this.isAdmin(
      context,
      (keys ?? []).some((key) => {
        const purpose = parseObjectPath(key)?.purpose;
        return !!purpose && !!UPLOAD_RULES[purpose].adminOnly;
      }),
    );
    return this.fileStorageService.confirmUploads(keys, {
      userId: context.userId,
      isAdmin,
    });
  }

  async deleteStoredFiles(
    keys: string[],
    context: FileStorageRequestContext,
  ): Promise<boolean> {
    const hasForeignKeys = (keys ?? []).some((key) => {
      const parsed = parseObjectPath(key);
      return parsed !== null && parsed.ownerId !== context.userId;
    });
    const isAdmin = await this.isAdmin(context, hasForeignKeys);
    return this.fileStorageService.deleteStoredFiles(keys, {
      userId: context.userId,
      isAdmin,
    });
  }
}
