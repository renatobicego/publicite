import { describe, expect, it, afterEach } from '@jest/globals';

import {
  buildFirebaseUrl,
  buildObjectPath,
  isFirebaseKey,
  parseObjectPath,
  resolveFileUrl,
  sanitizeExtension,
  stripVideoSuffix,
  urlToFileKey,
} from './file-key';
import { UploadPurpose } from './upload-purpose.enum';

const USER = '0123456789abcdef01234567';
const UUID = '0123456789abcdef0123456789abcdef';

describe('file-key', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });

  it('isFirebaseKey distingue las keys fb/ de las de UploadThing', () => {
    expect(isFirebaseKey(`fb/posts/${USER}/${UUID}.jpg`)).toBe(true);
    expect(isFirebaseKey('abc123-XYZ_9')).toBe(false);
    expect(isFirebaseKey(null)).toBe(false);
    expect(isFirebaseKey(undefined)).toBe(false);
  });

  it('stripVideoSuffix sólo quita "video" del final', () => {
    expect(stripVideoSuffix('fb/posts/x/y.mp4video')).toBe('fb/posts/x/y.mp4');
    expect(stripVideoSuffix('videoabc')).toBe('videoabc');
    expect(stripVideoSuffix('abc')).toBe('abc');
  });

  it('sanitizeExtension pasa a minúsculas y descarta lo raro', () => {
    expect(sanitizeExtension('Foto.JPG')).toBe('jpg');
    expect(sanitizeExtension('archivo')).toBeNull();
    expect(sanitizeExtension('a.')).toBeNull();
    expect(sanitizeExtension('a.toolongext')).toBeNull();
    expect(sanitizeExtension('a.p/ng')).toBeNull();
    expect(sanitizeExtension('clip.VIDEO')).toBeNull();
  });

  it('buildObjectPath arma fb/<uso>/<mongoId>/<uuid>.<ext> sin "video"', () => {
    expect(buildObjectPath(UploadPurpose.posts, USER, 'Clip.MP4', UUID)).toBe(
      `fb/posts/${USER}/${UUID}.mp4`,
    );
    expect(buildObjectPath(UploadPurpose.editor, USER, 'sin-extension', UUID)).toBe(
      `fb/editor/${USER}/${UUID}`,
    );
    for (let i = 0; i < 50; i++) {
      const path = buildObjectPath(UploadPurpose.productions, USER, 'video.mp4');
      expect(path.toLowerCase().includes('video')).toBe(false);
      expect(parseObjectPath(path)).not.toBeNull();
    }
  });

  it('parseObjectPath lee uso y dueño, y rechaza formatos ajenos', () => {
    expect(parseObjectPath(`fb/posts/${USER}/${UUID}.mp4video`)).toEqual({
      purpose: UploadPurpose.posts,
      ownerId: USER,
      path: `fb/posts/${USER}/${UUID}.mp4`,
    });
    expect(parseObjectPath(`fb/otro/${USER}/${UUID}.jpg`)).toBeNull();
    expect(parseObjectPath(`fb/posts/nouser/${UUID}.jpg`)).toBeNull();
    expect(parseObjectPath(`fb/posts/${USER}/../${UUID}.jpg`)).toBeNull();
    expect(parseObjectPath(`fb/posts/${USER}/${UUID}/x.jpg`)).toBeNull();
    expect(parseObjectPath('abc123')).toBeNull();
  });

  it('resolveFileUrl arma la URL de Firebase o la de UploadThing', () => {
    process.env.FILE_STORAGE_BUCKET = 'bucket.firebasestorage.app';
    process.env.UPLOADTHING_FILE_URL = 'https://utfs.io/f/';
    const key = `fb/posts/${USER}/${UUID}.mp4`;
    expect(resolveFileUrl(key)).toBe(
      `https://firebasestorage.googleapis.com/v0/b/bucket.firebasestorage.app/o/${encodeURIComponent(key)}?alt=media`,
    );
    expect(resolveFileUrl(`${key}video`, { video: true })).toBe(
      resolveFileUrl(key),
    );
    expect(resolveFileUrl('abc')).toBe('https://utfs.io/f/abc');
    expect(resolveFileUrl(null)).toBe('');
  });

  it('urlToFileKey saca la key de una URL de Firebase o de UploadThing', () => {
    const key = `fb/workspace/${USER}/${UUID}.png`;
    expect(urlToFileKey(buildFirebaseUrl('bucket', key))).toBe(key);
    expect(urlToFileKey('https://utfs.io/f/abc123')).toBe('abc123');
    expect(urlToFileKey('https://app.ufs.sh/f/abc123?x=1')).toBe('abc123');
    expect(urlToFileKey('')).toBe('');
  });
});
