
import { getFileUrl } from "@/utils/functions/fileUrl";

/**
 * Resuelve la URL de un archivo (Firebase Storage o UploadThing) a partir de
 * su `key`. Para videos, el `key` guardado tiene el sufijo literal "video" que
 * hay que quitar antes de armar la URL (misma convención que Anuncios).
 */
export const resolveProductionFileUrl = (
  key: string | null | undefined,
  isVideoFile = false
): string => {
  return getFileUrl(key, { video: isVideoFile });
};
