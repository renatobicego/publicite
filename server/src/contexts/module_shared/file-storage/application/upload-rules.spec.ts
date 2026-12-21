import { describe, expect, it } from '@jest/globals';

import { categoryOf, checkUploadRule } from './upload-rules';
import { UploadPurpose } from '../domain/upload-purpose.enum';

const MB = 1024 * 1024;
const GB = 1024 * MB;

describe('upload-rules', () => {
  it('categoryOf reconoce los tipos aceptados', () => {
    expect(categoryOf('image/jpeg')).toBe('image');
    expect(categoryOf('VIDEO/mp4')).toBe('video');
    expect(categoryOf('audio/mpeg')).toBe('audio');
    expect(categoryOf('application/pdf')).toBe('pdf');
    expect(
      categoryOf(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ),
    ).toBe('office');
    expect(categoryOf('application/x-msdownload')).toBeNull();
    expect(categoryOf('')).toBeNull();
  });

  it('Anuncios: mismos topes que el fileUploader de UploadThing', () => {
    expect(checkUploadRule(UploadPurpose.posts, 'image/png', 8 * MB, false).ok).toBe(true);
    expect(checkUploadRule(UploadPurpose.posts, 'image/png', 8 * MB + 1, false)).toEqual({
      ok: false,
      code: 'TOO_LARGE',
    });
    expect(checkUploadRule(UploadPurpose.posts, 'video/mp4', 32 * MB, false).ok).toBe(true);
    expect(checkUploadRule(UploadPurpose.posts, 'video/mp4', 33 * MB, false).ok).toBe(false);
    expect(
      checkUploadRule(UploadPurpose.posts, 'application/msword', 1, false),
    ).toEqual({ ok: false, code: 'BAD_TYPE' });
  });

  it('Producciones: video de 8 GB sí, de 9 GB no; Office sí', () => {
    expect(checkUploadRule(UploadPurpose.productions, 'video/mp4', 8 * GB, false).ok).toBe(true);
    expect(checkUploadRule(UploadPurpose.productions, 'video/mp4', 9 * GB, false)).toEqual({
      ok: false,
      code: 'TOO_LARGE',
    });
    expect(
      checkUploadRule(
        UploadPurpose.productions,
        'application/vnd.ms-excel',
        256 * MB,
        false,
      ).ok,
    ).toBe(true);
    expect(
      checkUploadRule(UploadPurpose.productions, 'application/x-msdownload', 1, false),
    ).toEqual({ ok: false, code: 'BAD_TYPE' });
  });

  it('sólo imágenes donde corresponde', () => {
    for (const purpose of [
      UploadPurpose.groups,
      UploadPurpose.credentials,
      UploadPurpose.productionHeaders,
      UploadPurpose.workspace,
    ]) {
      expect(checkUploadRule(purpose, 'image/webp', MB, false).ok).toBe(true);
      expect(checkUploadRule(purpose, 'application/pdf', MB, false).ok).toBe(false);
    }
  });

  it('novedades y facturas exigen admin', () => {
    expect(checkUploadRule(UploadPurpose.novelties, 'image/png', MB, false)).toEqual({
      ok: false,
      code: 'FORBIDDEN',
    });
    expect(checkUploadRule(UploadPurpose.novelties, 'image/png', MB, true).ok).toBe(true);
    expect(checkUploadRule(UploadPurpose.invoices, 'application/pdf', MB, false)).toEqual({
      ok: false,
      code: 'FORBIDDEN',
    });
    expect(checkUploadRule(UploadPurpose.invoices, 'application/pdf', MB, true).ok).toBe(true);
    expect(checkUploadRule(UploadPurpose.receipts, 'application/pdf', MB, false).ok).toBe(true);
  });
});
