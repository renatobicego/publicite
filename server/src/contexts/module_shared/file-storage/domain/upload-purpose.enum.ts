import { registerEnumType } from '@nestjs/graphql';

/**
 * Para qué se sube un archivo. Decide los tipos y topes aceptados
 * (`application/upload-rules.ts`) y la carpeta del bucket (`fb/<uso>/...`).
 *
 * Ningún valor puede contener el texto "video": el cliente reconoce los
 * videos de Anuncios con `key.includes("video")` (ver `file-key.ts`).
 */
export enum UploadPurpose {
  posts = 'posts',
  groups = 'groups',
  credentials = 'credentials',
  curriculums = 'curriculums',
  productions = 'productions',
  productionHeaders = 'productionHeaders',
  editor = 'editor',
  novelties = 'novelties',
  workspace = 'workspace',
  receipts = 'receipts',
  invoices = 'invoices',
}

registerEnumType(UploadPurpose, {
  name: 'UploadPurpose',
  description: 'Uso del archivo que se sube (decide tipos, topes y carpeta).',
});
