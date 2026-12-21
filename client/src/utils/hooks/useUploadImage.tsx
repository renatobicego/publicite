import { useState } from "react";
import { useFileUpload } from "./useFileUpload";
import { toastifyError } from "../functions/toastify";
import { deleteFilesService } from "@/app/server/fileStorageActions";
import { UploadPurpose } from "../data/uploadRules";
import imageCompression from "browser-image-compression";
/**
 * Sube una imagen comprimida (foto de grupo o de credencial). `purpose` decide
 * los topes y la carpeta del almacenamiento.
 */
const useUploadImage = (purpose: UploadPurpose = "groups") => {
  const [progress, setProgress] = useState(0);
  const { startUpload } = useFileUpload(purpose, {
    onUploadError: (e) => {
      toastifyError(`Error al subir el archivo/imagen: ${e.message}`);
    },
    onClientUploadComplete: () => {
      setProgress(0);
    },

    onUploadProgress: (value) => {
      setProgress(value);
    },
  });

  const submitFiles = async (file: File) => {
    const options = {
      maxSizeMB: 1,
      maxWidthOrHeight: 600,
      useWebWorker: true,
    };
    const compressedFile = await imageCompression(file, options);
    const res = await startUpload([compressedFile]);
    if (!res || !res.length) {
      return;
    }
    // get the uploaded file key
    const uploadedFileUrl = res[0].key;

    return uploadedFileUrl;
  };

  const deleteFile = async (key: string) => {
    try {
      await deleteFilesService([key]);
    } catch (error) {
      toastifyError(
        "Error al eliminar el archivo anteriores. Por favor intenta de nuevo."
      );
    }
  };
  return {
    submitFiles,
    progress,
    deleteFile,
  };
};

export default useUploadImage;
