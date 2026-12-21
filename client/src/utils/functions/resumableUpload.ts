/**
 * Subida de un archivo a una sesión reanudable de Google Cloud Storage (la URL
 * la abre el server con `createUploadSessions`). Archivos de hasta 8 MiB van en
 * un solo PUT; los más grandes, en partes de 8 MiB (múltiplo de 256 KiB), así un
 * video de varios GB se puede retomar si se corta la red.
 *
 * GCS responde 308 mientras faltan partes (con `Range: bytes=0-N`, lo que ya
 * recibió) y 200/201 al terminar.
 */
const CHUNK_SIZE = 8 * 1024 * 1024;
const MAX_RETRIES = 3;

export class ResumableUploadError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ResumableUploadError";
  }
}

type PutResult = { status: number; range: string | null };

const put = (
  url: string,
  headers: Record<string, string>,
  body: Blob | null,
  onProgress?: (loaded: number) => void
) =>
  new Promise<PutResult>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    Object.entries(headers).forEach(([name, value]) =>
      xhr.setRequestHeader(name, value)
    );
    if (onProgress) {
      xhr.upload.onprogress = (event) => onProgress(event.loaded);
    }
    xhr.onload = () =>
      resolve({ status: xhr.status, range: xhr.getResponseHeader("Range") });
    // Error de red (o CORS): status 0, se puede reintentar.
    xhr.onerror = () => reject(new ResumableUploadError("Error de red", 0));
    xhr.onabort = () => reject(new ResumableUploadError("Subida cancelada", 0));
    xhr.send(body);
  });

const isDone = (status: number) => status === 200 || status === 201;
const isRetryable = (status: number) =>
  status === 0 || status === 408 || status === 429 || status >= 500;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Bytes que GCS ya recibió según el header `Range` de un 308. */
const receivedBytes = (range: string | null) => {
  const match = range?.match(/bytes=0-(\d+)/);
  return match ? Number(match[1]) + 1 : 0;
};

/** Pregunta a GCS hasta dónde llegó la subida (o si ya terminó). */
const queryOffset = async (url: string, total: number) => {
  const result = await put(url, { "Content-Range": `bytes */${total}` }, null);
  if (isDone(result.status)) return total;
  if (result.status === 308) return receivedBytes(result.range);
  throw new ResumableUploadError(
    `No se pudo retomar la subida (${result.status})`,
    result.status
  );
};

/**
 * Sube `file` a la sesión. `onProgress` recibe los bytes subidos del archivo.
 * Lanza `ResumableUploadError` si no se pudo completar.
 */
export const uploadToSession = async (
  url: string,
  file: Blob,
  onProgress?: (loadedBytes: number) => void
) => {
  const total = file.size;
  let offset = 0;
  let retries = 0;

  while (offset < total) {
    const end = Math.min(offset + CHUNK_SIZE, total);
    const whole = offset === 0 && end === total;
    const start = offset;
    try {
      const result = await put(
        url,
        whole ? {} : { "Content-Range": `bytes ${start}-${end - 1}/${total}` },
        whole ? file : file.slice(start, end),
        (loaded) => onProgress?.(start + loaded)
      );
      if (isDone(result.status)) {
        onProgress?.(total);
        return;
      }
      if (result.status === 308) {
        // Si GCS no expone el Range, se asume que recibió la parte entera.
        offset = result.range ? receivedBytes(result.range) : end;
        retries = 0;
        continue;
      }
      if (!isRetryable(result.status)) {
        throw new ResumableUploadError(
          `GCS rechazó la subida (${result.status})`,
          result.status
        );
      }
      throw new ResumableUploadError(`Error ${result.status}`, result.status);
    } catch (error) {
      const status = error instanceof ResumableUploadError ? error.status : 0;
      if (!isRetryable(status) || retries >= MAX_RETRIES) throw error;
      retries++;
      await wait(1000 * 2 ** (retries - 1));
      try {
        offset = await queryOffset(url, total);
      } catch {
        // Si tampoco responde, se reintenta desde donde estaba.
      }
      onProgress?.(offset);
    }
  }
  // Archivo vacío o ya completo según la consulta de estado.
  onProgress?.(total);
};
