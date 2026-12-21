import { randomUUID } from 'crypto';

import { UploadPurpose } from './upload-purpose.enum';

/**
 * Keys de archivos (ver plan-migracion-uploadthing-a-firebase-storage.md §2).
 *
 * - Firebase Storage (archivos nuevos): el path del objeto,
 *   `fb/<uso>/<mongoId>/<uuid>.<ext>`.
 * - UploadThing (archivos anteriores): un id sin `/`.
 *
 * A los videos (Anuncios, Producciones, bloques del editor) se les concatena
 * el texto "video" al final de la key guardada; el objeto real no lo tiene.
 * Por eso ninguna parte del path puede contener "video".
 */
export const FIREBASE_KEY_PREFIX = 'fb/';
export const VIDEO_KEY_SUFFIX = 'video';

const FIREBASE_URL_BASE = 'https://firebasestorage.googleapis.com/v0/b/';
const OBJECT_ID_REGEX = /^[a-f0-9]{32}$/;
const MONGO_ID_REGEX = /^[a-f0-9]{24}$/;
const EXTENSION_REGEX = /^[a-z0-9]{1,5}$/;

export function isFirebaseKey(key: string | null | undefined): boolean {
  return typeof key === 'string' && key.startsWith(FIREBASE_KEY_PREFIX);
}

/** Quita el sufijo "video" sólo si está al final (no la primera aparición). */
export function stripVideoSuffix(key: string): string {
  return key.endsWith(VIDEO_KEY_SUFFIX)
    ? key.slice(0, -VIDEO_KEY_SUFFIX.length)
    : key;
}

/** Extensión saneada del nombre original: minúsculas, `[a-z0-9]{1,5}`. */
export function sanitizeExtension(fileName: string): string | null {
  const dot = fileName.lastIndexOf('.');
  if (dot < 0 || dot === fileName.length - 1) return null;
  const ext = fileName.slice(dot + 1).toLowerCase();
  if (!EXTENSION_REGEX.test(ext)) return null;
  // Una extensión con "video" rompería la detección de videos del cliente.
  if (ext.includes(VIDEO_KEY_SUFFIX)) return null;
  return ext;
}

/** `fb/<uso>/<mongoId>/<uuid>.<ext>` (sin el sufijo "video"). */
export function buildObjectPath(
  purpose: UploadPurpose,
  userId: string,
  fileName: string,
  uuid: string = randomUUID().replace(/-/g, ''),
): string {
  const ext = sanitizeExtension(fileName);
  return `${FIREBASE_KEY_PREFIX}${purpose}/${userId}/${uuid}${ext ? `.${ext}` : ''}`;
}

export interface ParsedObjectPath {
  purpose: UploadPurpose;
  ownerId: string;
  /** Path del objeto, sin el sufijo "video". */
  path: string;
}

/**
 * Lee el uso y quién subió el archivo de una key `fb/`. Devuelve null si la key
 * no tiene exactamente el formato que arma `buildObjectPath`.
 */
export function parseObjectPath(key: string): ParsedObjectPath | null {
  if (!isFirebaseKey(key)) return null;
  const path = stripVideoSuffix(key);
  const parts = path.split('/');
  if (parts.length !== 4) return null;
  const [, purpose, ownerId, name] = parts;
  if (!Object.values(UploadPurpose).includes(purpose as UploadPurpose)) {
    return null;
  }
  if (!MONGO_ID_REGEX.test(ownerId)) return null;
  const dot = name.indexOf('.');
  const id = dot < 0 ? name : name.slice(0, dot);
  const ext = dot < 0 ? null : name.slice(dot + 1);
  if (!OBJECT_ID_REGEX.test(id)) return null;
  if (ext !== null && !EXTENSION_REGEX.test(ext)) return null;
  return { purpose: purpose as UploadPurpose, ownerId, path };
}

/** URL pública de un objeto de Firebase Storage (el path va entero codificado). */
export function buildFirebaseUrl(bucket: string, path: string): string {
  return `${FIREBASE_URL_BASE}${bucket}/o/${encodeURIComponent(path)}?alt=media`;
}

/**
 * URL de un archivo a partir de su key: Firebase si empieza con `fb/`, si no
 * la de UploadThing de siempre (`UPLOADTHING_FILE_URL` + key).
 */
export function resolveFileUrl(
  key: string | null | undefined,
  { video = false }: { video?: boolean } = {},
): string {
  if (!key) return '';
  const clean = video ? stripVideoSuffix(key) : key;
  if (isFirebaseKey(clean)) {
    return buildFirebaseUrl(process.env.FILE_STORAGE_BUCKET ?? '', clean);
  }
  return `${process.env.UPLOADTHING_FILE_URL ?? ''}${clean}`;
}

/**
 * Key de un archivo a partir de su URL pública.
 * - Firebase: el segmento después de `/o/`, decodificado y sin la query.
 * - UploadThing (`https://utfs.io/f/KEY`): el último segmento, como siempre.
 */
export function urlToFileKey(url: string): string {
  if (!url) return '';
  const firebaseMarker = '/o/';
  if (url.startsWith(FIREBASE_URL_BASE) && url.includes(firebaseMarker)) {
    const encoded = url
      .slice(url.indexOf(firebaseMarker) + firebaseMarker.length)
      .split(/[?#]/)[0];
    try {
      return decodeURIComponent(encoded);
    } catch {
      return encoded;
    }
  }
  const withoutQuery = url.split(/[?#]/)[0];
  const parts = withoutQuery.split('/');
  return parts[parts.length - 1];
}
