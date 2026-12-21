"use server";
import { auth } from "@clerk/nextjs/server";
import { headers } from "next/headers";
import { UTApi } from "uploadthing/server";

import {
  confirmUploadsService,
  createUploadSessionsService,
  deleteStoredFilesService,
} from "@/services/fileStorageServices";
import {
  FileStorageActionError,
  UploadedFile,
  UploadSession,
  UploadSessionInput,
} from "@/types/fileStorageTypes";
import { getProductionErrorMessage } from "@/utils/functions/productionErrorHandler";
import { isFirebaseKey, stripVideoSuffix } from "@/utils/functions/fileUrl";
import { ApolloError } from "@apollo/client";

const utapi = new UTApi();

/** Código del error de negocio (`UPLOAD_PROVIDER_DISABLED`, `TOO_LARGE`...). */
const errorCodeOf = (error: unknown): string | undefined => {
  if (!(error instanceof ApolloError)) return undefined;
  const original = error.graphQLErrors?.[0]?.extensions?.originalError as any;
  return original?.message?.code ?? original?.code;
};

const toActionError = (error: unknown): FileStorageActionError => ({
  error: getProductionErrorMessage(error) ?? "No se pudo subir el archivo",
  code: errorCodeOf(error),
});

/** Origen del navegador que llama: la sesión de subida devuelve CORS sólo a ése. */
const browserOrigin = async (): Promise<string | null> => {
  const requestHeaders = await headers();
  const origin = requestHeaders.get("origin");
  if (origin) return origin;
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  if (!host) return null;
  const protocol =
    requestHeaders.get("x-forwarded-proto") ??
    (host.startsWith("localhost") ? "http" : "https");
  return `${protocol}://${host}`;
};

/** Abre sesiones de subida a Firebase Storage (una por archivo). */
export const createUploadSessionsAction = async (
  inputs: UploadSessionInput[]
): Promise<UploadSession[] | FileStorageActionError> => {
  try {
    return await createUploadSessionsService(inputs, await browserOrigin());
  } catch (error) {
    return toActionError(error);
  }
};

/** Confirma subidas: el server lee el peso real y rechaza lo que se pasa del tope. */
export const confirmUploadsAction = async (
  keys: string[]
): Promise<UploadedFile[] | FileStorageActionError> => {
  try {
    return await confirmUploadsService(keys);
  } catch (error) {
    return toActionError(error);
  }
};

/**
 * Borra archivos por su key. Las keys `fb/` (Firebase Storage) las borra el
 * server, que sólo deja borrar las propias (o cualquiera a un admin); las
 * anteriores, de UploadThing, se siguen borrando con `UTApi`. A todas se les
 * quita el sufijo "video". Exige sesión.
 */
export const deleteFilesService = async (files: string[]) => {
  const { userId } = await auth();
  if (!userId) throw new Error("Tenés que iniciar sesión");
  const keys = Array.from(
    new Set(files.filter(Boolean).map((key) => stripVideoSuffix(key)))
  );
  const storedKeys = keys.filter((key) => isFirebaseKey(key));
  const uploadThingKeys = keys.filter((key) => !isFirebaseKey(key));
  if (storedKeys.length > 0) await deleteStoredFilesService(storedKeys);
  if (uploadThingKeys.length > 0) await utapi.deleteFiles(uploadThingKeys);
};
