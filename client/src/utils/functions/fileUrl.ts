/**
 * URLs de archivos a partir de su key (ver plan-migracion-uploadthing-a-firebase-storage.md).
 *
 * - Firebase Storage (archivos nuevos): la key es el path del objeto y empieza
 *   con `fb/` (`fb/<uso>/<mongoId>/<uuid>.<ext>`).
 * - UploadThing (archivos anteriores): un id sin `/`.
 *
 * A los videos se les concatena "video" al final de la key guardada; el objeto
 * real no lo tiene. Espejo del server: `module_shared/file-storage/domain/file-key.ts`.
 */
const FIREBASE_BUCKET = process.env.NEXT_PUBLIC_FILE_STORAGE_BUCKET as string;
const UPLOADTHING_URL = process.env.NEXT_PUBLIC_UPLOADTHING_URL as string;
const VIDEO_SUFFIX = "video";

export const isFirebaseKey = (key?: string | null): key is string =>
  typeof key === "string" && key.startsWith("fb/");

/** Quita el sufijo "video" sólo si está al final. */
export const stripVideoSuffix = (key: string) =>
  key.endsWith(VIDEO_SUFFIX) ? key.slice(0, -VIDEO_SUFFIX.length) : key;

/** URL de un archivo a partir de su key (Firebase o UploadThing). */
export const getFileUrl = (
  key?: string | null,
  { video = false }: { video?: boolean } = {}
) => {
  if (!key) return "";
  const clean = video ? stripVideoSuffix(key) : key;
  return isFirebaseKey(clean)
    ? `https://firebasestorage.googleapis.com/v0/b/${FIREBASE_BUCKET}/o/${encodeURIComponent(clean)}?alt=media`
    : `${UPLOADTHING_URL}${clean}`;
};

/**
 * Key de un archivo a partir de su URL pública.
 * - Firebase: el segmento después de `/o/`, decodificado y sin la query.
 * - UploadThing (`https://utfs.io/f/KEY`): el último segmento.
 */
export const urlToFileKey = (url: string) => {
  if (!url) return "";
  const firebaseBase = "https://firebasestorage.googleapis.com/v0/b/";
  const marker = "/o/";
  if (url.startsWith(firebaseBase) && url.includes(marker)) {
    const encoded = url.slice(url.indexOf(marker) + marker.length).split(/[?#]/)[0];
    try {
      return decodeURIComponent(encoded);
    } catch {
      return encoded;
    }
  }
  return url.split(/[?#]/)[0].split("/").pop() ?? "";
};
