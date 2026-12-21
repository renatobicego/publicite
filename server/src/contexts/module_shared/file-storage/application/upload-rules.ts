import { UploadPurpose } from '../domain/upload-purpose.enum';

/**
 * Tipos y topes por uso. Reemplazan al FileRouter de UploadThing
 * (`client/src/app/api/uploadthing/core.ts`) con los mismos números.
 *
 * Espejo en el cliente: `client/src/utils/data/uploadRules.ts` (duplicado a
 * propósito, como los otros espejos del repo: se cambian juntos). El cliente
 * sólo lo usa para avisar antes de subir; quien decide es este archivo.
 */
const MB = 1024 * 1024;
const GB = 1024 * MB;

export type UploadFileCategory = 'image' | 'video' | 'audio' | 'pdf' | 'office';

/** Documentos de Office y OpenDocument (sólo en Mis Producciones). */
export const OFFICE_MIME_TYPES = [
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
];

export interface UploadRule {
  /** Tope en bytes por categoría aceptada. */
  maxBytes: Partial<Record<UploadFileCategory, number>>;
  /** Sólo administradores (rol de Clerk, como `AdminGuard`). */
  adminOnly?: boolean;
}

const IMAGE_ONLY: UploadRule = { maxBytes: { image: 8 * MB } };

export const UPLOAD_RULES: Record<UploadPurpose, UploadRule> = {
  [UploadPurpose.posts]: {
    maxBytes: { image: 8 * MB, video: 32 * MB, audio: 16 * MB, pdf: 8 * MB },
  },
  [UploadPurpose.groups]: IMAGE_ONLY,
  [UploadPurpose.credentials]: IMAGE_ONLY,
  [UploadPurpose.curriculums]: { maxBytes: { pdf: 8 * MB, image: 8 * MB } },
  // Topes sólo técnicos: lo que limita es el almacenamiento del plan (§6.1),
  // que se valida al registrar el archivo en el blog.
  [UploadPurpose.productions]: {
    maxBytes: {
      image: 64 * MB,
      video: 8 * GB,
      audio: 512 * MB,
      pdf: 256 * MB,
      office: 256 * MB,
    },
  },
  [UploadPurpose.productionHeaders]: IMAGE_ONLY,
  [UploadPurpose.editor]: {
    maxBytes: { image: 8 * MB, video: 32 * MB, audio: 16 * MB },
  },
  [UploadPurpose.novelties]: { ...IMAGE_ONLY, adminOnly: true },
  [UploadPurpose.workspace]: IMAGE_ONLY,
  [UploadPurpose.receipts]: { maxBytes: { image: 8 * MB, pdf: 8 * MB } },
  [UploadPurpose.invoices]: {
    maxBytes: { pdf: 8 * MB, image: 8 * MB },
    adminOnly: true,
  },
};

/** Categoría de un tipo MIME, o null si no es ninguno de los aceptados. */
export function categoryOf(contentType: string): UploadFileCategory | null {
  const type = (contentType ?? '').toLowerCase().split(';')[0].trim();
  if (!type) return null;
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('audio/')) return 'audio';
  if (type === 'application/pdf') return 'pdf';
  if (OFFICE_MIME_TYPES.includes(type)) return 'office';
  return null;
}

export type UploadRuleCheck =
  | { ok: true; category: UploadFileCategory; maxBytes: number }
  | { ok: false; code: 'BAD_TYPE' | 'TOO_LARGE' | 'FORBIDDEN' };

/** Valida tipo, tamaño y permiso de un archivo para un uso. */
export function checkUploadRule(
  purpose: UploadPurpose,
  contentType: string,
  size: number,
  isAdmin: boolean,
): UploadRuleCheck {
  const rule = UPLOAD_RULES[purpose];
  if (!rule) return { ok: false, code: 'BAD_TYPE' };
  if (rule.adminOnly && !isAdmin) return { ok: false, code: 'FORBIDDEN' };
  const category = categoryOf(contentType);
  const maxBytes = category ? rule.maxBytes[category] : undefined;
  if (!category || !maxBytes) return { ok: false, code: 'BAD_TYPE' };
  if (!Number.isFinite(size) || size < 0 || size > maxBytes) {
    return { ok: false, code: 'TOO_LARGE' };
  }
  return { ok: true, category, maxBytes };
}
