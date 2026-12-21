import { describe, expect, it } from '@jest/globals';

import { BadRequestException } from '@nestjs/common';

import {
  assertStoredKeysAllowed,
  collectBlockFileKeys,
  collectStoredFileKeys,
} from './production.stored-files';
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

describe('assertStoredKeysAllowed', () => {
  const USER = 'a'.repeat(24);
  const OTHER = 'b'.repeat(24);
  const ID = 'c'.repeat(32);

  it('acepta las propias de producciones, las de UploadThing y las vacías', () => {
    expect(() =>
      assertStoredKeysAllowed(
        [
          `fb/productions/${USER}/${ID}.mp4video`,
          `fb/productionHeaders/${USER}/${ID}.jpg`,
          `fb/editor/${USER}/${ID}.png`,
          'utkey',
          null,
          undefined,
          '',
        ],
        USER,
      ),
    ).not.toThrow();
  });

  it.each([
    [`fb/productions/${OTHER}/${ID}.jpg`],
    [`fb/posts/${USER}/${ID}.jpg`],
    [`fb/credentials/${USER}/${ID}.jpg`],
    [`fb/receipts/${USER}/${ID}.pdf`],
    ['fb/productions/no-es-una-key'],
  ])('rechaza %s', (key) => {
    expect(() => assertStoredKeysAllowed([key], USER)).toThrow(BadRequestException);
  });

  it('deja pasar una key ajena si ya estaba guardada', () => {
    const key = `fb/editor/${OTHER}/${ID}.png`;
    expect(() => assertStoredKeysAllowed([key], USER, [key])).not.toThrow();
  });

  it('collectBlockFileKeys saca las keys de los bloques', () => {
    expect(
      collectBlockFileKeys([
        { type: 'image', data: JSON.stringify({ file: { key: 'k1' } }) },
        { type: 'photoGrid', data: JSON.stringify({ images: [{ key: 'k2' }] }) },
      ]).sort(),
    ).toEqual(['k1', 'k2']);
    expect(collectBlockFileKeys(undefined)).toEqual([]);
  });
});
