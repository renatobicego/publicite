import { ProductionItemKind } from '../../domain/entity/enum/production.enums';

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
