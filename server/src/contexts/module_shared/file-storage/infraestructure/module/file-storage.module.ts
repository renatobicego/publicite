import { Module } from '@nestjs/common';

import { FILE_STORAGE_ADAPTER } from '../../domain/file-storage.interface';
import { FileStorageAdapter } from '../adapter/file-storage.adapter';
import { FileStorageResolver } from '../resolver/file-storage.resolver';
import { FILE_STORAGE_PROVIDERS } from './file-storage.providers';

/**
 * Subidas a Firebase Storage (plan-migracion-uploadthing-a-firebase-storage.md).
 * Mutations: createUploadSession(s), confirmUpload(s), deleteStoredFiles.
 */
@Module({
  providers: [
    ...FILE_STORAGE_PROVIDERS,
    { provide: FILE_STORAGE_ADAPTER, useClass: FileStorageAdapter },
    FileStorageResolver,
  ],
  exports: [...FILE_STORAGE_PROVIDERS],
})
export class FileStorageModule {}
