import {
  UploadedFileResult,
  UploadSessionRequest,
  UploadSessionResult,
} from './file-storage.interface';

/** Datos del request que el resolver le pasa al adapter. */
export interface FileStorageRequestContext {
  userId: string;
  /** Token de Clerk (para resolver el rol de admin sólo cuando hace falta). */
  token: string | null;
  origin: string | null;
}

export interface FileStorageAdapterInterface {
  createUploadSessions(
    requests: UploadSessionRequest[],
    context: FileStorageRequestContext,
  ): Promise<UploadSessionResult[]>;
  confirmUploads(
    keys: string[],
    context: FileStorageRequestContext,
  ): Promise<UploadedFileResult[]>;
  deleteStoredFiles(
    keys: string[],
    context: FileStorageRequestContext,
  ): Promise<boolean>;
}
