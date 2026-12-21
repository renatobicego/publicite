import { BadRequestException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { Types } from 'mongoose';

import mapModuleTesting from './production.test.module';
import {
  blogRequest,
  cleanProductionTestData,
  createTestUser,
  findDoc,
  getProductionTestModels,
  ProductionTestModels,
} from './production.test.helpers';
import { ProductionService } from '../production/application/service/production.service';
import {
  ProductionFileType,
  ProductionItemKind,
} from '../production/domain/entity/enum/production.enums';
import {
  FILE_STORAGE_SERVICE,
  StoredObjectMetadata,
} from 'src/contexts/module_shared/file-storage/domain/file-storage.interface';

// Base remota de QA: cada test hace varias idas y vueltas.
jest.setTimeout(60_000);

/**
 * Archivos de Firebase Storage en Mis Producciones: el peso sale de la
 * metadata del bucket (acá, un gateway en memoria) y al borrar un ítem o un
 * blog el server borra sus objetos `fb/`.
 */
describe('Mis Producciones - archivos en Firebase Storage', () => {
  let moduleRef: TestingModule;
  let service: ProductionService;
  let models: ProductionTestModels;
  const objects = new Map<string, StoredObjectMetadata>();
  const deleted: string[] = [];
  const previousBucket = process.env.FILE_STORAGE_BUCKET;

  const uuid = () =>
    Array.from({ length: 32 }, () =>
      Math.floor(Math.random() * 16).toString(16),
    ).join('');
  const storedKey = (userId: string, ext = 'jpg', purpose = 'productions') =>
    `fb/${purpose}/${userId}/${uuid()}.${ext}`;

  beforeAll(async () => {
    process.env.FILE_STORAGE_BUCKET = 'test-bucket.firebasestorage.app';
    moduleRef = await mapModuleTesting.get('production')!();
    service = moduleRef.get<ProductionService>('ProductionServiceInterface');
    models = getProductionTestModels(moduleRef);
    // El servicio de archivos es uno solo para Producciones: se le cambia el
    // acceso al bucket por uno en memoria.
    const fileStorage = moduleRef.get(FILE_STORAGE_SERVICE) as any;
    fileStorage.gateway = {
      createResumableUpload: async () => 'https://upload.test',
      getMetadata: async (path: string) => objects.get(path) ?? null,
      delete: async (path: string) => {
        deleted.push(path);
        objects.delete(path);
      },
    };
  });

  afterAll(async () => {
    if (previousBucket === undefined) delete process.env.FILE_STORAGE_BUCKET;
    else process.env.FILE_STORAGE_BUCKET = previousBucket;
    await cleanProductionTestData(models);
    await moduleRef.close();
  });

  afterEach(async () => {
    objects.clear();
    deleted.length = 0;
    await cleanProductionTestData(models);
  });

  const createBlog = async (userId: string) =>
    (await service.createProduction(blogRequest({ title: 'Blog fb' }), userId))
      ._id;

  it('el peso que cuenta es el del bucket, no el que declara el cliente', async () => {
    const userId = await createTestUser(models);
    const productionId = await createBlog(userId);
    const key = storedKey(userId, 'mp4');
    objects.set(key, { size: 5000, contentType: 'video/mp4' });

    const file = await service.uploadFile(
      {
        productionId,
        fileType: ProductionFileType.video,
        key: `${key}video`,
        sizeBytes: 1,
      },
      userId,
    );
    expect((await findDoc(models.item, file._id)).sizeBytes).toBe(5000);
  });

  it('no registra un archivo ajeno, de otro uso o que no se subió', async () => {
    const userId = await createTestUser(models);
    const otherId = await createTestUser(models);
    const productionId = await createBlog(userId);
    const foreign = storedKey(otherId);
    const otherPurpose = storedKey(userId, 'jpg', 'posts');
    objects.set(foreign, { size: 10, contentType: 'image/jpeg' });
    objects.set(otherPurpose, { size: 10, contentType: 'image/jpeg' });

    for (const key of [foreign, otherPurpose, storedKey(userId)]) {
      await expect(
        service.uploadFile(
          { productionId, fileType: ProductionFileType.photo, key },
          userId,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
  });

  it('al borrar un archivo, una carpeta o el blog borra sus objetos fb/', async () => {
    const userId = await createTestUser(models);
    const productionId = await createBlog(userId);

    const loose = storedKey(userId);
    objects.set(loose, { size: 10, contentType: 'image/jpeg' });
    const photo = await service.uploadFile(
      { productionId, fileType: ProductionFileType.photo, key: loose },
      userId,
    );
    await service.deleteItem(photo._id, ProductionItemKind.file, userId);
    expect(deleted).toEqual([loose]);

    deleted.length = 0;
    const folder = await service.createFolder(
      { productionId, name: 'Carpeta' },
      userId,
    );
    const inFolder = storedKey(userId, 'mp4');
    objects.set(inFolder, { size: 10, contentType: 'video/mp4' });
    await service.uploadFile(
      {
        productionId,
        parentId: folder._id,
        fileType: ProductionFileType.video,
        key: `${inFolder}video`,
      },
      userId,
    );
    const embedded = storedKey(userId, 'png', 'editor');
    await service.createArticle(
      {
        productionId,
        parentId: folder._id,
        title: 'Con foto',
        blocks: [
          {
            type: 'image',
            data: JSON.stringify({ file: { key: embedded, url: 'https://x.test/a.png' } }),
          },
          // Las keys de UploadThing las sigue borrando el cliente.
          { type: 'image', data: JSON.stringify({ file: { key: 'utkey', url: 'https://utfs.io/f/utkey' } }) },
        ],
      },
      userId,
    );
    await service.deleteItem(folder._id, ProductionItemKind.folder, userId);
    expect(deleted.sort()).toEqual([inFolder, embedded].sort());

    deleted.length = 0;
    const header = storedKey(userId, 'jpg', 'productionHeaders');
    await service.updateProduction(productionId, { headerPhotoKey: header }, userId);
    const last = storedKey(userId);
    objects.set(last, { size: 10, contentType: 'image/jpeg' });
    await service.uploadFile(
      { productionId, fileType: ProductionFileType.photo, key: last },
      userId,
    );
    await service.deleteProduction(productionId, userId);
    expect(deleted.sort()).toEqual([header, last].sort());
  });

  it('al cambiar la foto del encabezado borra la anterior de Firebase', async () => {
    const userId = await createTestUser(models);
    const productionId = await createBlog(userId);
    const first = storedKey(userId, 'jpg', 'productionHeaders');
    const second = storedKey(userId, 'jpg', 'productionHeaders');
    await service.updateProduction(productionId, { headerPhotoKey: first }, userId);
    expect(deleted).toEqual([]);
    await service.updateProduction(productionId, { headerPhotoKey: second }, userId);
    expect(deleted).toEqual([first]);
    // Cambiar otra cosa no toca la foto.
    await service.updateProduction(productionId, { description: 'otra' }, userId);
    expect(deleted).toEqual([first]);
  });

  it('no deja guardar en el blog una key ajena ni de otro uso', async () => {
    const userId = await createTestUser(models);
    const otherId = await createTestUser(models);
    const productionId = await createBlog(userId);
    const foreign = storedKey(otherId, 'jpg', 'productionHeaders');
    const ownPost = storedKey(userId, 'jpg', 'posts');
    const shelf = (imageKey: string) => [
      { category: 'books', title: 'Libro', imageKey },
    ];

    for (const key of [foreign, ownPost]) {
      await expect(
        service.createProduction(
          blogRequest({ title: 'Otro', headerPhotoKey: key }),
          userId,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.updateProduction(productionId, { headerPhotoKey: key }, userId),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.updateProduction(productionId, { welcomeVideoKey: `${key}video` }, userId),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.updateProduction(productionId, { shelf: shelf(key) as any }, userId),
      ).rejects.toBeInstanceOf(BadRequestException);
    }

    const imageBlock = (key: string) => ({
      type: 'image',
      data: JSON.stringify({ file: { key, url: 'https://x.test/a.png' } }),
    });
    const foreignEditor = storedKey(otherId, 'png', 'editor');
    await expect(
      service.createArticle(
        { productionId, title: 'Ajeno', blocks: [imageBlock(foreignEditor)] },
        userId,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    const article = await service.createArticle(
      { productionId, title: 'Propio', blocks: [imageBlock(storedKey(userId, 'png', 'editor'))] },
      userId,
    );
    await expect(
      service.updateArticle(article._id, { blocks: [imageBlock(foreignEditor)] }, userId),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(deleted).toEqual([]);
  });

  it('conserva las keys que ya estaban guardadas aunque las haya subido otro', async () => {
    const userId = await createTestUser(models);
    const otherId = await createTestUser(models);
    const productionId = await createBlog(userId);
    // Lo que subió otro miembro del staff (o un dato anterior).
    const staffPhoto = storedKey(otherId, 'png', 'editor');
    const article = await service.createArticle(
      { productionId, title: 'Del staff', blocks: [] },
      userId,
    );
    const block = {
      type: 'image',
      data: JSON.stringify({ file: { key: staffPhoto, url: 'https://x.test/a.png' } }),
    };
    // Directo en la colección: el modelo base no tiene `blocks` (es del discriminator).
    await models.item.collection.updateOne(
      { _id: new Types.ObjectId(article._id) },
      { $set: { blocks: [block] } },
    );
    await service.updateArticle(
      article._id,
      { blocks: [block, { type: 'paragraph', data: JSON.stringify({ text: 'hola' }) }] },
      userId,
    );
    await service.deleteItem(article._id, ProductionItemKind.article, userId);
    expect(deleted).toEqual([staffPhoto]);
  });

  it('al liberar, nunca borra archivos de otros usos (anuncios, comprobantes, credenciales)', async () => {
    const userId = await createTestUser(models);
    const otherId = await createTestUser(models);
    const productionId = await createBlog(userId);
    // Un dato guardado antes del arreglo: la key de un anuncio ajeno.
    const postPhoto = storedKey(otherId, 'jpg', 'posts');
    await models.production.updateOne(
      { _id: productionId },
      { $set: { headerPhotoKey: postPhoto, welcomeVideoKey: `${storedKey(otherId, 'pdf', 'receipts')}` } },
    );
    await service.updateProduction(
      productionId,
      { headerPhotoKey: storedKey(userId, 'jpg', 'productionHeaders'), welcomeVideoKey: '' },
      userId,
    );
    expect(deleted).toEqual([]);
  });
});
