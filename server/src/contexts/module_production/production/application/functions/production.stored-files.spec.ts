import { describe, expect, it } from '@jest/globals';

import { collectStoredFileKeys } from './production.stored-files';
import { ProductionItemKind } from '../../domain/entity/enum/production.enums';

describe('collectStoredFileKeys', () => {
  it('junta la key de los archivos y las embebidas en los artículos', () => {
    const keys = collectStoredFileKeys([
      { kind: ProductionItemKind.folder },
      { kind: ProductionItemKind.file, key: 'fb/productions/u/a.mp4video' },
      { kind: ProductionItemKind.file, key: 'utkey' },
      {
        kind: ProductionItemKind.article,
        blocks: [
          { type: 'paragraph', data: JSON.stringify({ text: 'hola' }) },
          { type: 'image', data: JSON.stringify({ file: { key: 'fb/editor/u/b.png', url: 'x' } }) },
          {
            type: 'photoGrid',
            data: JSON.stringify({ images: [{ key: 'fb/editor/u/c.png' }, { key: 'old' }, {}] }),
          },
          { type: 'roto', data: '{no es json' },
        ],
      },
    ]);
    expect(keys).toEqual([
      'fb/productions/u/a.mp4video',
      'utkey',
      'fb/editor/u/b.png',
      'fb/editor/u/c.png',
      'old',
    ]);
  });
});
