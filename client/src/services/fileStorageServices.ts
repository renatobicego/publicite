"use server";
import { getClient } from "@/lib/client";
import { getApiContext } from "./apiContext";
import {
  confirmUploadsMutation,
  createUploadSessionsMutation,
  deleteStoredFilesMutation,
} from "@/graphql/fileStorageQueries";
import {
  UploadedFile,
  UploadSession,
  UploadSessionInput,
} from "@/types/fileStorageTypes";

export const createUploadSessionsService = async (
  inputs: UploadSessionInput[],
  origin: string | null
): Promise<UploadSession[]> => {
  const { context } = await getApiContext();
  const { data } = await getClient().mutate({
    mutation: createUploadSessionsMutation,
    variables: { inputs, origin },
    context,
  });
  return data.createUploadSessions;
};

export const confirmUploadsService = async (
  keys: string[]
): Promise<UploadedFile[]> => {
  const { context } = await getApiContext();
  const { data } = await getClient().mutate({
    mutation: confirmUploadsMutation,
    variables: { keys },
    context,
  });
  return data.confirmUploads;
};

export const deleteStoredFilesService = async (
  keys: string[]
): Promise<boolean> => {
  const { context } = await getApiContext();
  const { data } = await getClient().mutate({
    mutation: deleteStoredFilesMutation,
    variables: { keys },
    context,
  });
  return data.deleteStoredFiles;
};
