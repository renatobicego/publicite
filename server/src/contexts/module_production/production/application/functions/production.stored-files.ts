import { BadRequestException } from '@nestjs/common';
import {
  isFirebaseKey,
  parseObjectPath,
} from 'src/contexts/module_shared/file-storage/domain/file-key';
import { UploadPurpose } from 'src/contexts/module_shared/file-storage/domain/upload-purpose.enum';
import { ProductionItemKind } from '../../domain/entity/enum/production.enums';

/**
 * Usos de Firebase Storage que pueden aparecer en un blog: archivos, fotos de
 * encabezado y estantería, y media embebida en artículos. Son los únicos que
 * el server borra al liberar lo de un blog: una key de un anuncio, una
 * credencial, un comprobante o una factura nunca se borra desde acá.
 */
export const PRODUCTION_STORAGE_PURPOSES: readonly UploadPurpose[] = [
  UploadPurpose.productions,
  UploadPurpose.productionHeaders,
  UploadPurpose.editor,
];

/**
 * Las keys `fb/` que se guardan en un blog (encabezado, video de bienvenida,
 * estantería, bloques de artículo) tienen que ser de quien guarda y de un uso
 * de producciones. Las keys son públicas (salen en las URLs), así que sin esto
 * alguien podría guardar la key de un archivo ajeno y, al reemplazarla o
 * borrar el artículo, hacer que el server la borre del bucket.
 *
 * Se aceptan las que ya estaban guardadas en el mismo documento (un miembro
 * del staff edita un artículo con fotos que subió otro) y las de UploadThing.
 */
export function assertStoredKeysAllowed(
  keys: (string | null | undefined)[],
  userId: string,
  alreadySaved: (string | null | undefined)[] = [],
): void {
  const saved = new Set(alreadySaved.filter(Boolean));
  for (const key of keys) {
    if (!key || !isFirebaseKey(key) || saved.has(key)) continue;
    const parsed = parseObjectPath(key);
    if (
      !parsed ||
      parsed.ownerId !== userId ||
      !PRODUCTION_STORAGE_PURPOSES.includes(parsed.purpose)
    ) {
      throw new BadRequestException(
        'Hay un archivo que no es válido: subilo de nuevo',
      );
    }
  }
}

/** Keys de los archivos embebidos en los bloques de un artículo. */
export function collectBlockFileKeys(
  blocks: { type?: string; data?: string }[] | null | undefined,
): string[] {
  return collectStoredFileKeys([
    { kind: ProductionItemKind.article, blocks: blocks ?? [] },
  ]);
}

/** Lo mínimo de un ítem que hace falta para saber qué archivos usa. */
export interface StoredFilesSource {
  kind: string;
  key?: string | null;
  blocks?: { type?: string; data?: string }[] | null;
}

/**
 * Keys de los archivos que usa un ítem: la de un archivo y las embebidas en
 * los bloques de un artículo (imagen, audio y video en `data.file.key`; grilla
 * de fotos en `data.images[].key`). Se devuelven tal cual se guardaron (con el
 * sufijo "video" si lo tienen); quien borra decide cuáles son de Firebase.
 */
export function collectStoredFileKeys(items: StoredFilesSource[]): string[] {
  const keys = new Set<string>();
  for (const item of items) {
    if (item.kind === ProductionItemKind.file && item.key) {
      keys.add(item.key);
    }
    if (item.kind === ProductionItemKind.article) {
      for (const block of item.blocks ?? []) {
        try {
          const data = JSON.parse(block?.data ?? 'null') as {
            file?: { key?: unknown };
            images?: { key?: unknown }[];
          } | null;
          if (typeof data?.file?.key === 'string' && data.file.key) {
            keys.add(data.file.key);
          }
          for (const image of Array.isArray(data?.images) ? data!.images : []) {
            if (typeof image?.key === 'string' && image.key) keys.add(image.key);
          }
        } catch {
          // Bloque con `data` inválido: no tiene archivos que limpiar.
        }
      }
    }
  }
  return Array.from(keys);
}
