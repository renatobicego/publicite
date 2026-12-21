import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { BadRequestException, ForbiddenException } from '@nestjs/common';

import { FileStorageService } from './file-storage.service';
import {
  FileStorageGatewayInterface,
  StoredObjectMetadata,
} from '../domain/file-storage.interface';
import { UploadPurpose } from '../domain/upload-purpose.enum';

const USER = '0123456789abcdef01234567';
const OTHER = 'fedcba9876543210fedcba98';
const UUID = '0123456789abcdef0123456789abcdef';
const MB = 1024 * 1024;
const ORIGIN = 'http://localhost:3000';

const makeGateway = () => {
  const objects = new Map<string, StoredObjectMetadata>();
  const gateway = {
    objects,
    createResumableUpload: jest.fn(
      async (path: string) => `https://storage.googleapis.com/upload?name=${path}`,
    ),
    getMetadata: jest.fn(async (path: string) => objects.get(path) ?? null),
    delete: jest.fn(async (path: string) => {
      objects.delete(path);
    }),
  };
  return gateway as typeof gateway & FileStorageGatewayInterface;
};

const errorCode = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error: any) {
    return error.getResponse?.().code ?? error.message;
  }
  return 'NO_ERROR';
};

describe('FileStorageService', () => {
  const env = { ...process.env };
  let gateway: ReturnType<typeof makeGateway>;
  let service: FileStorageService;
  const actor = { userId: USER, isAdmin: false };

  beforeEach(() => {
    process.env.FILE_STORAGE_BUCKET = 'bucket.firebasestorage.app';
    process.env.FILE_STORAGE_ALLOWED_ORIGINS = `https://soonpublicite.com, ${ORIGIN}/`;
    delete process.env.FILE_STORAGE_PROVIDER;
    gateway = makeGateway();
    service = new FileStorageService(gateway);
  });

  afterEach(() => {
    process.env = { ...env };
  });

  describe('createUploadSessions', () => {
    it('abre una sesión por archivo con el path fb/ del usuario', async () => {
      const [session] = await service.createUploadSessions(
        [
          {
            purpose: UploadPurpose.posts,
            fileName: 'foto.JPG',
            contentType: 'image/jpeg',
            size: MB,
          },
        ],
        actor,
        ORIGIN,
      );
      expect(session.key).toMatch(new RegExp(`^fb/posts/${USER}/[a-f0-9]{32}\\.jpg$`));
      expect(session.publicUrl).toContain(encodeURIComponent(session.key));
      expect(gateway.createResumableUpload).toHaveBeenCalledWith(
        session.key,
        expect.objectContaining({
          origin: ORIGIN,
          contentType: 'image/jpeg',
          size: MB,
          metadata: expect.objectContaining({ uploadedBy: USER, purpose: 'posts' }),
        }),
      );
    });

    it('rechaza tipo, tamaño, vacío, admin y origen antes de abrir nada', async () => {
      const req = (over: object) => [
        {
          purpose: UploadPurpose.posts,
          fileName: 'a.bin',
          contentType: 'image/png',
          size: MB,
          ...over,
        },
      ];
      expect(
        await errorCode(service.createUploadSessions(req({ contentType: 'application/x-msdownload' }), actor, ORIGIN)),
      ).toBe('BAD_TYPE');
      expect(
        await errorCode(
          service.createUploadSessions(
            req({ purpose: UploadPurpose.productions, contentType: 'video/mp4', size: 9 * 1024 * MB }),
            actor,
            ORIGIN,
          ),
        ),
      ).toBe('TOO_LARGE');
      expect(await errorCode(service.createUploadSessions(req({ size: 0 }), actor, ORIGIN))).toBe('EMPTY');
      expect(
        await errorCode(service.createUploadSessions(req({ purpose: UploadPurpose.novelties }), actor, ORIGIN)),
      ).toBe('FORBIDDEN');
      expect(await errorCode(service.createUploadSessions(req({}), actor, 'https://evil.com'))).toBe(
        'ORIGIN_NOT_ALLOWED',
      );
      expect(await errorCode(service.createUploadSessions(req({}), actor, null))).toBe('ORIGIN_NOT_ALLOWED');
      expect(gateway.createResumableUpload).not.toHaveBeenCalled();
    });

    it('sin bucket responde un error claro', async () => {
      delete process.env.FILE_STORAGE_BUCKET;
      expect(
        await errorCode(
          service.createUploadSessions(
            [{ purpose: UploadPurpose.posts, fileName: 'a.png', contentType: 'image/png', size: 1 }],
            actor,
            ORIGIN,
          ),
        ),
      ).toBe('FILE_STORAGE_NOT_CONFIGURED');
    });

    it('con FILE_STORAGE_PROVIDER=uploadthing no abre sesiones', async () => {
      process.env.FILE_STORAGE_PROVIDER = 'uploadthing';
      expect(
        await errorCode(
          service.createUploadSessions(
            [{ purpose: UploadPurpose.posts, fileName: 'a.png', contentType: 'image/png', size: 1 }],
            actor,
            ORIGIN,
          ),
        ),
      ).toBe('UPLOAD_PROVIDER_DISABLED');
    });

    it('rechaza a quien no tiene usuario (token de no registrado)', async () => {
      await expect(
        service.createUploadSessions(
          [{ purpose: UploadPurpose.posts, fileName: 'a.png', contentType: 'image/png', size: 1 }],
          { userId: '', isAdmin: false },
          ORIGIN,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('confirmUploads', () => {
    const key = `fb/posts/${USER}/${UUID}.png`;

    it('devuelve el peso real del bucket', async () => {
      gateway.objects.set(key, { size: 1234, contentType: 'image/png' });
      const [file] = await service.confirmUploads([key], actor);
      expect(file).toEqual({
        key,
        url: expect.stringContaining(encodeURIComponent(key)),
        sizeBytes: 1234,
        contentType: 'image/png',
      });
    });

    it('acepta la key con el sufijo "video" y devuelve la del objeto', async () => {
      const videoKey = `fb/posts/${USER}/${UUID}.mp4`;
      gateway.objects.set(videoKey, { size: 10, contentType: 'video/mp4' });
      const [file] = await service.confirmUploads([`${videoKey}video`], actor);
      expect(file.key).toBe(videoKey);
    });

    it('si el peso real supera el tope, borra el objeto y rechaza', async () => {
      gateway.objects.set(key, { size: 50 * MB, contentType: 'image/png' });
      expect(await errorCode(service.confirmUploads([key], actor))).toBe('TOO_LARGE');
      expect(gateway.delete).toHaveBeenCalledWith(key);
      expect(gateway.objects.has(key)).toBe(false);
    });

    it('no confirma keys de otro usuario ni objetos que no existen', async () => {
      const foreign = `fb/posts/${OTHER}/${UUID}.png`;
      gateway.objects.set(foreign, { size: 1, contentType: 'image/png' });
      await expect(service.confirmUploads([foreign], actor)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      await expect(service.confirmUploads([key], actor)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      await expect(service.confirmUploads(['abc123'], actor)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });
  });

  describe('deleteStoredFiles', () => {
    it('borra las propias, ignora las ajenas y las de UploadThing', async () => {
      const own = `fb/posts/${USER}/${UUID}.mp4`;
      const foreign = `fb/posts/${OTHER}/${UUID}.png`;
      await expect(
        service.deleteStoredFiles([`${own}video`, foreign, 'utkey123'], actor),
      ).resolves.toBe(true);
      expect(gateway.delete).toHaveBeenCalledTimes(1);
      expect(gateway.delete).toHaveBeenCalledWith(own);
    });

    it('un admin puede borrar las de otros', async () => {
      const foreign = `fb/novelties/${OTHER}/${UUID}.png`;
      await service.deleteStoredFiles([foreign], { userId: USER, isAdmin: true });
      expect(gateway.delete).toHaveBeenCalledWith(foreign);
    });

    it('si falla el borrado no rompe', async () => {
      gateway.delete.mockRejectedValueOnce(new Error('boom') as never);
      await expect(
        service.deleteStoredFiles([`fb/posts/${USER}/${UUID}.png`], actor),
      ).resolves.toBe(true);
    });
  });

  describe('sistema', () => {
    it('deleteStoredFilesAsSystem borra fb/ sin mirar quién subió', async () => {
      await service.deleteStoredFilesAsSystem(
        [`fb/productions/${OTHER}/${UUID}.mp4video`, 'utkey'],
        [UploadPurpose.productions],
      );
      expect(gateway.delete).toHaveBeenCalledTimes(1);
      expect(gateway.delete).toHaveBeenCalledWith(`fb/productions/${OTHER}/${UUID}.mp4`);
    });

    it('deleteStoredFilesAsSystem sólo borra los usos pedidos y keys válidas', async () => {
      await service.deleteStoredFilesAsSystem(
        [
          `fb/posts/${OTHER}/${UUID}.png`,
          `fb/receipts/${OTHER}/${UUID}.pdf`,
          `fb/credentials/${OTHER}/${UUID}.jpg`,
          `fb/productions/${OTHER}/../../posts/x.png`,
          'fb/cualquier-cosa',
        ],
        [UploadPurpose.productions, UploadPurpose.productionHeaders, UploadPurpose.editor],
      );
      expect(gateway.delete).not.toHaveBeenCalled();
    });

    it('getStoredFileSize lee la metadata y devuelve null si no es fb/', async () => {
      const key = `fb/productions/${USER}/${UUID}.mp4`;
      gateway.objects.set(key, { size: 8 * 1024 * MB, contentType: 'video/mp4' });
      await expect(service.getStoredFileSize(`${key}video`)).resolves.toBe(8 * 1024 * MB);
      await expect(service.getStoredFileSize('utkey')).resolves.toBeNull();
      delete process.env.FILE_STORAGE_BUCKET;
      await expect(service.getStoredFileSize(key)).resolves.toBeNull();
    });
  });
});
