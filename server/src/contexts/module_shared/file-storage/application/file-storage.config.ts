/**
 * Configuración de Firebase Storage (env vars del server). Ver AGENTS.md §8.
 *
 * - `FILE_STORAGE_BUCKET`: nombre del bucket (p. ej. `publicite-2bf22.firebasestorage.app`).
 *   Sin él no se abren sesiones de subida (error FILE_STORAGE_NOT_CONFIGURED).
 * - `FILE_STORAGE_ALLOWED_ORIGINS`: orígenes del cliente, separados por coma. La
 *   sesión de subida se abre para uno de ellos (GCS devuelve CORS sólo a ése).
 * - `FILE_STORAGE_PROVIDER`: `firebase` (default) | `uploadthing`. Con
 *   `uploadthing` no se abren sesiones (UPLOAD_PROVIDER_DISABLED): es el
 *   interruptor para volver atrás. Mostrar y borrar keys `fb/` sigue andando.
 *
 * (Firebase Functions no acepta variables que empiecen con `FIREBASE_`.)
 */
export type FileStorageProvider = 'firebase' | 'uploadthing';

export function getFileStorageBucketName(): string | null {
  const bucket = process.env.FILE_STORAGE_BUCKET?.trim();
  return bucket ? bucket : null;
}

export function getFileStorageProvider(): FileStorageProvider {
  return process.env.FILE_STORAGE_PROVIDER?.trim().toLowerCase() ===
    'uploadthing'
    ? 'uploadthing'
    : 'firebase';
}

export function getFileStorageAllowedOrigins(): string[] {
  return (process.env.FILE_STORAGE_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}
