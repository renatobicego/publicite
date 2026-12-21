/**
 * Tipos y topes por uso de las subidas. Espejo de
 * `server/src/contexts/module_shared/file-storage/application/upload-rules.ts`
 * (duplicado a propósito, como los otros espejos del repo: se cambian juntos).
 * Acá sólo sirve para avisar antes de subir; quien decide es el server.
 */
export type UploadPurpose =
  | "posts"
  | "groups"
  | "credentials"
  | "curriculums"
  | "productions"
  | "productionHeaders"
  | "editor"
  | "novelties"
  | "workspace"
  | "receipts"
  | "invoices";

type UploadFileCategory = "image" | "video" | "audio" | "pdf" | "office";

const MB = 1024 * 1024;
const GB = 1024 * MB;

export const OFFICE_MIME_TYPES = [
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.oasis.opendocument.text",
  "application/vnd.oasis.opendocument.spreadsheet",
  "application/vnd.oasis.opendocument.presentation",
];

const IMAGE_ONLY = { image: 8 * MB };

export const UPLOAD_MAX_BYTES: Record<
  UploadPurpose,
  Partial<Record<UploadFileCategory, number>>
> = {
  posts: { image: 8 * MB, video: 32 * MB, audio: 16 * MB, pdf: 8 * MB },
  groups: IMAGE_ONLY,
  credentials: IMAGE_ONLY,
  curriculums: { pdf: 8 * MB, image: 8 * MB },
  productions: {
    image: 64 * MB,
    video: 8 * GB,
    audio: 512 * MB,
    pdf: 256 * MB,
    office: 256 * MB,
  },
  productionHeaders: IMAGE_ONLY,
  editor: { image: 8 * MB, video: 32 * MB, audio: 16 * MB },
  novelties: IMAGE_ONLY,
  workspace: IMAGE_ONLY,
  receipts: { image: 8 * MB, pdf: 8 * MB },
  invoices: { pdf: 8 * MB, image: 8 * MB },
};

const categoryOf = (contentType: string): UploadFileCategory | null => {
  const type = contentType.toLowerCase().split(";")[0].trim();
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("audio/")) return "audio";
  if (type === "application/pdf") return "pdf";
  if (OFFICE_MIME_TYPES.includes(type)) return "office";
  return null;
};

/** Tipo MIME por extensión, para archivos que el navegador no informa. */
const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: OFFICE_MIME_TYPES[1],
  xls: "application/vnd.ms-excel",
  xlsx: OFFICE_MIME_TYPES[3],
  ppt: "application/vnd.ms-powerpoint",
  pptx: OFFICE_MIME_TYPES[5],
  odt: OFFICE_MIME_TYPES[6],
  ods: OFFICE_MIME_TYPES[7],
  odp: OFFICE_MIME_TYPES[8],
};

/** Tipo MIME del archivo (el del navegador o, si no lo da, por extensión). */
export const contentTypeOf = (file: File) => {
  if (file.type) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXTENSION[ext] ?? "application/octet-stream";
};

export type UploadRuleError = "BAD_TYPE" | "TOO_LARGE";

/** null si el archivo entra en el uso; si no, el motivo. */
export const checkUploadFile = (
  purpose: UploadPurpose,
  file: File
): UploadRuleError | null => {
  const category = categoryOf(contentTypeOf(file));
  const maxBytes = category ? UPLOAD_MAX_BYTES[purpose][category] : undefined;
  if (!maxBytes) return "BAD_TYPE";
  if (file.size > maxBytes) return "TOO_LARGE";
  return null;
};
