import { useCallback, useEffect, useRef, useState } from "react";

import { useUploadThing } from "@/utils/uploadThing";
import {
  confirmUploadsAction,
  createUploadSessionsAction,
  deleteFilesService,
} from "@/app/server/fileStorageActions";
import {
  checkUploadFile,
  contentTypeOf,
  UploadPurpose,
} from "@/utils/data/uploadRules";
import { uploadToSession } from "@/utils/functions/resumableUpload";

export type UploadResult = {
  /** Key a guardar (Firebase: `fb/...`; con el respaldo de UploadThing, su key). */
  key: string;
  url: string;
  /** Peso real en bytes. */
  size: number;
  name: string;
  type: string;
};

export type UploadErrorCode =
  | "TOO_LARGE"
  | "BAD_TYPE"
  | "NETWORK"
  | "UNKNOWN";

export type UploadError = {
  code: UploadErrorCode;
  message: string;
  /** Igual a `message`; está para los llamadores que mostraban `e.name`. */
  name: string;
};

type Options = {
  /** 0–100, del total de bytes de la llamada. */
  onUploadProgress?: (percent: number) => void;
  onUploadError?: (error: UploadError) => void;
  onClientUploadComplete?: (res: UploadResult[]) => void;
};

/**
 * Interruptor para volver atrás (plan §8): `NEXT_PUBLIC_FILE_STORAGE_PROVIDER`
 * = `firebase` (default) | `uploadthing`. Con `uploadthing` las subidas nuevas
 * vuelven al FileRouter de UploadThing.
 */
const USE_UPLOADTHING =
  process.env.NEXT_PUBLIC_FILE_STORAGE_PROVIDER === "uploadthing";

/** Ruta del FileRouter de UploadThing que corresponde a cada uso (respaldo). */
const uploadThingRoute = (purpose: UploadPurpose) =>
  purpose === "productions"
    ? "productionFileUploader"
    : purpose === "receipts" || purpose === "invoices"
      ? "uploadSingleFile"
      : "fileUploader";

const MESSAGES: Record<UploadErrorCode, string> = {
  TOO_LARGE: "El archivo supera el tamaño máximo permitido",
  BAD_TYPE: "Tipo de archivo no soportado",
  NETWORK: "No se pudo subir el archivo: revisá tu conexión",
  UNKNOWN: "No se pudo subir el archivo",
};

const makeError = (code: UploadErrorCode, message = MESSAGES[code]) => ({
  code,
  message,
  name: message,
});

/** Código del server → código del hook. */
const fromServerCode = (code?: string): UploadErrorCode =>
  code === "TOO_LARGE" || code === "BAD_TYPE" ? code : "UNKNOWN";

/**
 * Sube archivos a Firebase Storage. Misma forma que `useUploadThing`:
 * `startUpload(files)` resuelve los resultados o `undefined` si falló (no
 * lanza) y avisa por `onUploadError`.
 *
 * Flujo: el server abre una sesión reanudable por archivo → el navegador sube
 * los bytes directo a GCS → el server confirma y devuelve el peso real. Si algo
 * falla, se borra lo ya subido en esa llamada.
 */
export const useFileUpload = (purpose: UploadPurpose, options: Options = {}) => {
  const [isUploading, setIsUploading] = useState(false);
  // Los callbacks se leen de un ref para que `startUpload` sea estable.
  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
  });

  // Respaldo: el hook de UploadThing se crea siempre (las reglas de hooks no
  // dejan crearlo condicionalmente), pero sólo se usa con el interruptor.
  const uploadThing = useUploadThing(uploadThingRoute(purpose), {
    uploadProgressGranularity: purpose === "productions" ? "fine" : "coarse",
    onUploadProgress: (percent) =>
      optionsRef.current.onUploadProgress?.(percent),
    onUploadError: (e) =>
      optionsRef.current.onUploadError?.(
        makeError(
          e.code === "TOO_LARGE" || e.message.includes("FileSizeMismatch")
            ? "TOO_LARGE"
            : "UNKNOWN"
        )
      ),
  });

  const startWithUploadThing = useCallback(
    async (files: File[]): Promise<UploadResult[] | undefined> => {
      const res = await uploadThing.startUpload(files);
      if (!res) return undefined;
      const results = res.map((file) => ({
        key: file.key,
        url: file.ufsUrl ?? file.url,
        size: file.size,
        name: file.name,
        type: file.type,
      }));
      optionsRef.current.onClientUploadComplete?.(results);
      return results;
    },
    [uploadThing]
  );

  const startWithFirebase = useCallback(
    async (files: File[]): Promise<UploadResult[] | undefined> => {
      const fail = (error: UploadError) => {
        optionsRef.current.onUploadError?.(error);
        return undefined;
      };
      if (files.length === 0) return [];

      for (const file of files) {
        const problem = checkUploadFile(purpose, file);
        if (problem) return fail(makeError(problem));
      }

      const sessions = await createUploadSessionsAction(
        files.map((file) => ({
          purpose,
          fileName: file.name,
          contentType: contentTypeOf(file),
          size: file.size,
        }))
      );
      if ("error" in sessions) {
        return fail(
          makeError(fromServerCode(sessions.code), sessions.error)
        );
      }

      const total = files.reduce((sum, file) => sum + file.size, 0) || 1;
      let done = 0;
      const uploaded: string[] = [];
      const cleanup = () => {
        if (uploaded.length > 0) {
          deleteFilesService(uploaded).catch(() => undefined);
        }
      };

      try {
        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          const before = done;
          await uploadToSession(sessions[i].uploadUrl, file, (loaded) =>
            optionsRef.current.onUploadProgress?.(
              Math.min(100, Math.round(((before + loaded) / total) * 100))
            )
          );
          uploaded.push(sessions[i].key);
          done += file.size;
        }
      } catch {
        // Lo que quedó a medias también se intenta borrar.
        uploaded.push(...sessions.slice(uploaded.length).map((s) => s.key));
        cleanup();
        return fail(makeError("NETWORK"));
      }

      const confirmed = await confirmUploadsAction(
        sessions.map((session) => session.key)
      );
      if ("error" in confirmed) {
        cleanup();
        return fail(makeError(fromServerCode(confirmed.code), confirmed.error));
      }

      const results = confirmed.map((file, index) => ({
        key: file.key,
        url: file.url,
        size: file.sizeBytes,
        name: files[index].name,
        type: file.contentType,
      }));
      optionsRef.current.onClientUploadComplete?.(results);
      return results;
    },
    [purpose]
  );

  const startUpload = useCallback(
    async (files: File[]): Promise<UploadResult[] | undefined> => {
      setIsUploading(true);
      try {
        return USE_UPLOADTHING
          ? await startWithUploadThing(files)
          : await startWithFirebase(files);
      } catch {
        optionsRef.current.onUploadError?.(makeError("UNKNOWN"));
        return undefined;
      } finally {
        setIsUploading(false);
      }
    },
    [startWithFirebase, startWithUploadThing]
  );

  return { startUpload, isUploading };
};
