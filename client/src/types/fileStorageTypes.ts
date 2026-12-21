import { UploadPurpose } from "@/utils/data/uploadRules";

export interface UploadSessionInput {
  purpose: UploadPurpose;
  fileName: string;
  contentType: string;
  size: number;
}

export interface UploadSession {
  /** Key del archivo: `fb/<uso>/<mongoId>/<uuid>.<ext>` (sin sufijo "video"). */
  key: string;
  uploadUrl: string;
  publicUrl: string;
}

export interface UploadedFile {
  key: string;
  url: string;
  /** Peso real en bytes, leído del bucket. */
  sizeBytes: number;
  contentType: string;
}

export type FileStorageActionError = { error: string; code?: string };
