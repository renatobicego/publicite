import { UploadPurpose } from './upload-purpose.enum';

export const FILE_STORAGE_SERVICE = 'FileStorageServiceInterface';
export const FILE_STORAGE_GATEWAY = 'FileStorageGatewayInterface';
export const FILE_STORAGE_ADAPTER = 'FileStorageAdapterInterface';

export interface UploadSessionRequest {
  purpose: UploadPurpose;
  fileName: string;
  contentType: string;
  size: number;
}

export interface UploadSessionResult {
  key: string;
  uploadUrl: string;
  publicUrl: string;
}

export interface UploadedFileResult {
  key: string;
  url: string;
  sizeBytes: number;
  contentType: string;
}

/** Quién pide la operación. `isAdmin` sale del rol de Clerk, no de `User.isAdmin`. */
export interface FileStorageActor {
  userId: string;
  isAdmin: boolean;
}

export interface FileStorageServiceInterface {
  createUploadSessions(
    requests: UploadSessionRequest[],
    actor: FileStorageActor,
    origin: string | null,
  ): Promise<UploadSessionResult[]>;
  confirmUploads(
    keys: string[],
    actor: FileStorageActor,
  ): Promise<UploadedFileResult[]>;
  /** Borra keys `fb/` del usuario (o cualquiera si es admin). Ignora el resto. */
  deleteStoredFiles(keys: string[], actor: FileStorageActor): Promise<boolean>;
  /**
   * Borrado del sistema (sin chequeo de quién subió): lo usan los servicios
   * que ya validaron el permiso, p. ej. al borrar un blog o un ítem. Sólo
   * borra keys `fb/` válidas de los usos de `purposes` (así un servicio no
   * puede borrar archivos de otra parte de la app aunque le llegue una key
   * ajena), ignora el resto y nunca lanza: si falla, loguea.
   */
  deleteStoredFilesAsSystem(
    keys: string[],
    purposes: readonly UploadPurpose[],
  ): Promise<void>;
  /** Peso real de una key `fb/` (null si no es `fb/` o no se puede leer). */
  getStoredFileSize(key: string): Promise<number | null>;
}

export interface StoredObjectMetadata {
  size: number;
  contentType: string;
}

/** Acceso al bucket (firebase-admin). Se reemplaza por un mock en los tests. */
export interface FileStorageGatewayInterface {
  createResumableUpload(
    path: string,
    options: {
      origin: string;
      contentType: string;
      size: number;
      metadata: Record<string, string>;
    },
  ): Promise<string>;
  /** null si el objeto no existe. */
  getMetadata(path: string): Promise<StoredObjectMetadata | null>;
  delete(path: string): Promise<void>;
}
