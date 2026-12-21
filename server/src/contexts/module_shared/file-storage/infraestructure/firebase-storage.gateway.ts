import { Injectable } from '@nestjs/common';
import { App, getApps, initializeApp } from 'firebase-admin/app';
import { getStorage } from 'firebase-admin/storage';

import {
  FileStorageGatewayInterface,
  StoredObjectMetadata,
} from '../domain/file-storage.interface';
import { getFileStorageBucketName } from '../application/file-storage.config';

/** Nombre propio de la app de firebase-admin, para no chocar con otra inicialización. */
const FIREBASE_APP_NAME = 'file-storage';

/**
 * Acceso al bucket con firebase-admin. Desplegado en Functions usa las
 * credenciales por defecto de la cuenta de servicio; en local,
 * `GOOGLE_APPLICATION_CREDENTIALS` (en `.env.qa`, nunca en los `.env` que se
 * despliegan). La app se inicializa recién en el primer uso: sin
 * `FILE_STORAGE_BUCKET` el server arranca igual y el servicio responde un error
 * claro antes de llegar acá.
 */
@Injectable()
export class FirebaseStorageGateway implements FileStorageGatewayInterface {
  private app: App | null = null;

  private bucket() {
    const bucketName = getFileStorageBucketName();
    if (!bucketName) {
      throw new Error('FILE_STORAGE_BUCKET no está configurado');
    }
    if (!this.app) {
      this.app =
        getApps().find((app) => app.name === FIREBASE_APP_NAME) ??
        initializeApp({ storageBucket: bucketName }, FIREBASE_APP_NAME);
    }
    return getStorage(this.app).bucket(bucketName);
  }

  async createResumableUpload(
    path: string,
    options: {
      origin: string;
      contentType: string;
      size: number;
      metadata: Record<string, string>;
    },
  ): Promise<string> {
    const [uploadUrl] = await this.bucket()
      .file(path)
      .createResumableUpload({
        origin: options.origin,
        metadata: {
          contentType: options.contentType,
          // GCS rechaza la subida si el total no coincide con este tamaño
          // (X-Upload-Content-Length): el navegador no puede subir más de lo
          // que declaró. `confirmUpload` igual vuelve a mirar el peso real.
          contentLength: options.size,
          metadata: options.metadata,
        },
      });
    return uploadUrl;
  }

  async getMetadata(path: string): Promise<StoredObjectMetadata | null> {
    try {
      const [metadata] = await this.bucket().file(path).getMetadata();
      return {
        size: Number(metadata.size) || 0,
        contentType: metadata.contentType ?? '',
      };
    } catch (error: any) {
      if (error?.code === 404) return null;
      throw error;
    }
  }

  async delete(path: string): Promise<void> {
    await this.bucket().file(path).delete({ ignoreNotFound: true });
  }
}
