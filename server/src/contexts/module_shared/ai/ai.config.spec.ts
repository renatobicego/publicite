import { afterEach, describe, expect, it } from '@jest/globals';

import { isAllowedImageUrl } from './ai.config';

describe('isAllowedImageUrl', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });

  it('acepta UploadThing (archivos anteriores)', () => {
    delete process.env.UPLOAD_ALLOWED_IMAGE_HOSTS;
    delete process.env.UPLOADTHING_ALLOWED_HOSTS;
    expect(isAllowedImageUrl('https://utfs.io/f/abc')).toBe(true);
    expect(isAllowedImageUrl('https://app1.ufs.sh/f/abc')).toBe(true);
    expect(isAllowedImageUrl('http://utfs.io/f/abc')).toBe(false);
    expect(isAllowedImageUrl('https://evil.com/f/abc')).toBe(false);
  });

  it('acepta Firebase Storage sólo para fb/ del bucket propio', () => {
    process.env.FILE_STORAGE_BUCKET = 'mi-bucket.firebasestorage.app';
    // Aunque se pise la lista de hosts, el bucket propio sigue aceptado.
    process.env.UPLOADTHING_ALLOWED_HOSTS = 'utfs.io';
    const key = encodeURIComponent(`fb/workspace/${'a'.repeat(24)}/${'b'.repeat(32)}.png`);
    const base = 'https://firebasestorage.googleapis.com/v0/b/';
    expect(isAllowedImageUrl(`${base}mi-bucket.firebasestorage.app/o/${key}?alt=media`)).toBe(true);
    expect(isAllowedImageUrl(`${base}otro-bucket.appspot.com/o/${key}?alt=media`)).toBe(false);
    expect(
      isAllowedImageUrl(`${base}mi-bucket.firebasestorage.app/o/${encodeURIComponent('privado/x.png')}?alt=media`),
    ).toBe(false);
    delete process.env.FILE_STORAGE_BUCKET;
    expect(isAllowedImageUrl(`${base}mi-bucket.firebasestorage.app/o/${key}?alt=media`)).toBe(false);
  });
});
