import { useRef, useState } from "react";
import { useFileUpload } from "./useFileUpload";
import { toastifyError } from "../functions/toastify";
import { AttachedFileValues } from "@/types/postTypes";
import { FormikHelpers } from "formik";
import { deleteFilesService } from "@/app/server/fileStorageActions";
import imageCompression from "browser-image-compression";
import { getProductionLimits } from "@/app/server/productionActions";
import { isProductionActionError } from "../functions/productionErrorHandler";
import { formatBytes } from "../functions/formatBytes";

const useUploadFiles = (
  files: File[],
  attachedFiles: AttachedFileValues[],
  isPetition?: boolean,
  isEditing?: boolean
) => {
  const [progress, setProgress] = useState(0);
  // Keys subidas en el último envío: si el server rechaza el anuncio (ej. sin
  // espacio), se borran del almacenamiento con `discardUploaded`.
  const lastUploadedKeys = useRef<string[]>([]);
  const uploadOptions = {
    onUploadError: (e: { message: string }) => {
      toastifyError(`Error al subir el archivo/imagen: ${e.message}`);
    },
    onClientUploadComplete: () => {
      setProgress(0);
    },
    onUploadProgress: (value: number) => {
      setProgress(value);
    },
  };
  const { startUpload } = useFileUpload("posts", uploadOptions);
  const { startUpload: startCurriculumUpload } = useFileUpload(
    "curriculums",
    uploadOptions
  );

  const submitFiles = async (values: any, actions: FormikHelpers<any>) => {
    if (isPetition && !attachedFiles.length) {
      return values;
    }
    if (!files.length && !isPetition && !isEditing) {
      if (!values.imagesUrls || values.imagesUrls.length === 0) {
        actions.setFieldError(
          "imagesUrls",
          "Por favor agregue al menos una imagen"
        );
        return;
      }
    }
    let isVideoBeingUploaded = false;
    // Combine both files and attachedFiles into a single array for upload
    const compressedFiles = await Promise.all(
      files.map(async (file) => {
        // Video and audio are not compressed (browser-image-compression only handles images).
        if (file.type.startsWith("video/")) {
          isVideoBeingUploaded = true;
          return file;
        }
        if (file.type.startsWith("audio/")) {
          return file;
        }
        const options = {
          maxSizeMB: 1,
          maxWidthOrHeight: 600,
          useWebWorker: true,
        };
        return await imageCompression(file, options);
      })
    );

    // Separate images from non-images (video/audio) so the latter go at the end.
    const images = compressedFiles.filter(
      (file) =>
        !file.type.startsWith("video/") && !file.type.startsWith("audio/")
    );
    const videos = compressedFiles.filter(
      (file) =>
        file.type.startsWith("video/") || file.type.startsWith("audio/")
    );

    // Ensure non-image files (video/audio) are at the end
    const orderedCompressedFiles = [...images, ...videos];

    // Las fotos y videos suman al almacenamiento del plan (con los blogs). Al
    // crear se avisa antes de subir; al editar decide el server, porque las
    // fotos que se quitan liberan espacio.
    const mediaBytes = orderedCompressedFiles.reduce(
      (total, file) => total + file.size,
      0
    );
    if (!isEditing && !isPetition && mediaBytes > 0) {
      const limits = await getProductionLimits();
      if (
        !isProductionActionError(limits) &&
        limits.storageLimitEnabled &&
        mediaBytes > limits.storageAvailableBytes
      ) {
        const message = `No tenés espacio suficiente: las fotos y videos pesan ${formatBytes(
          mediaBytes
        )} y te quedan ${formatBytes(
          limits.storageAvailableBytes
        )} (el espacio se comparte con tus blogs). Liberá espacio o mejorá tu plan.`;
        toastifyError(message);
        actions.setFieldError("imagesUrls", message);
        return;
      }
    }

    // Combine with attached files
    const combinedFiles = [
      ...orderedCompressedFiles,
      ...attachedFiles.map((file) => file.file),
    ];
    // Start the upload
    let res;
    lastUploadedKeys.current = [];
    if (combinedFiles.length > 0) {
      res = await startUpload(combinedFiles as File[]);
      lastUploadedKeys.current = (res ?? []).map((upload) => upload.key);
    }
    if ((!res || !res.length) && !isEditing) {
      // If no new files were uploaded but we already have imagesUrls (e.g. from valuación prefill), proceed
      if (values.imagesUrls && values.imagesUrls.length > 0) {
        return values;
      }
      return;
    }
    // Separate URLs based on the origin of files
    const uploadedFileUrls = res
      ? res.slice(0, files.length).map((upload) => upload.key)
      : [];
    const uploadedAttachedFileUrls = res
      ? res.slice(files.length).map((upload, index) => ({
        url: upload.key,
        label: attachedFiles[index].label,
      }))
      : [];

    // Append "video" to the last uploaded file if a video was uploaded
    if (isVideoBeingUploaded && uploadedFileUrls.length > 0) {
      uploadedFileUrls[uploadedFileUrls.length - 1] += "video";
    }

    // Peso real de cada foto/video subido (por key, con el sufijo "video").
    const mediaSizes = res
      ? res.slice(0, files.length).map((upload, index) => ({
          key: uploadedFileUrls[index],
          sizeBytes: upload.size,
        }))
      : [];
    if (!isPetition) values.mediaSizes = mediaSizes;

    // Assign URLs to their respective fields in the form values
    if (isEditing) {
      if (!isPetition) {
        values.imagesUrls = [...values.imagesUrls, ...uploadedFileUrls];
        values.attachedFiles = [
          ...values.attachedFiles,
          ...uploadedAttachedFileUrls,
        ];
      } else {
        values.attachedFiles = uploadedAttachedFileUrls;
      }
    } else {
      if (!isPetition) {
        values.imagesUrls = [...(values.imagesUrls || []), ...uploadedFileUrls];
      }
      values.attachedFiles = uploadedAttachedFileUrls;
    }
    return values;
  };

  /** Borra lo subido en el último envío (anuncio rechazado). */
  const discardUploaded = async () => {
    const keys = lastUploadedKeys.current;
    lastUploadedKeys.current = [];
    if (keys.length > 0) await deleteFilesService(keys).catch(() => undefined);
  };

  const deleteFiles = async (urls: string[]) => {
    try {
      await deleteFilesService(urls);
    } catch (error) {
      toastifyError(
        "Error al eliminar los archivos anteriores. Por favor intenta de nuevo."
      );
    }
  };

  const uploadCurriculum = async (file: File): Promise<string | undefined> => {
    try {
      const res = await startCurriculumUpload([file]);
      if (!res || !res.length) {
        toastifyError("Error al subir el curriculum. Por favor intenta de nuevo.");
        return undefined;
      }
      return res[0].key;
    } catch (error) {
      toastifyError("Error al subir el curriculum. Por favor intenta de nuevo.");
      return undefined;
    }
  };

  return {
    submitFiles,
    discardUploaded,
    progress,
    deleteFiles,
    uploadCurriculum,
  };
};

export default useUploadFiles;
