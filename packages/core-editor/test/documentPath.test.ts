import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import {
  bumpPreviewAssetVersion,
  resolveImageUrl,
  resolvePreviewImages,
  setDocumentPath,
} from '../src/common/documentPath';

function supermarkConvertFileSrc(filePath: string): string {
  const clean = filePath.replace(/^\/+/, '');
  return `supermark-asset://workspace/${clean.split('/').map(encodeURIComponent).join('/')}`;
}

describe('documentPath resolvePreviewImages', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
      convertFileSrc: supermarkConvertFileSrc,
      invoke: jest.fn(async () => undefined),
    };
    setDocumentPath('/Users/me/notes/doc.md');
  });

  afterEach(() => {
    setDocumentPath(null);
    delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  test('is idempotent for supermark-asset:// and updates cleanly when asset version bumps', () => {
    const container = document.createElement('div');
    const img = document.createElement('img');
    img.setAttribute('src', 'images/diagram.png');
    container.appendChild(img);

    resolvePreviewImages(container);
    const firstSrc = img.getAttribute('src');
    expect(firstSrc).toBe('supermark-asset://workspace/Users/me/notes/images/diagram.png');
    expect(img.getAttribute('data-sm-asset-path')).toBe('/Users/me/notes/images/diagram.png');

    // Repeated passes (focus / app switch / Hybrid toggle / mode switch) must never double-prefix.
    resolvePreviewImages(container);
    resolvePreviewImages(container);
    expect(img.getAttribute('src')).toBe(firstSrc);

    const version = bumpPreviewAssetVersion();
    resolvePreviewImages(container);
    expect(img.getAttribute('src')).toBe(`${firstSrc}?smv=${version}`);
  });

  test('leaves absolute URI schemes untouched while still resolving Windows drive paths', () => {
    expect(resolveImageUrl('https://example.com/a.png')).toBeNull();
    expect(resolveImageUrl('http://example.com/a.png')).toBeNull();
    expect(resolveImageUrl('data:image/png;base64,abc')).toBeNull();
    expect(resolveImageUrl('supermark-asset://workspace/Users/me/notes/a.png')).toBeNull();
    expect(resolveImageUrl('//cdn.example.com/a.png')).toBeNull();

    setDocumentPath('C:\\Users\\me\\notes\\doc.md');
    expect(resolveImageUrl('C:\\docs\\pic.png')).toBe('supermark-asset://workspace/C%3A/docs/pic.png');
  });

  test('exposes __markeditRefreshPreviewImages global for native resume recovery', () => {
    const img = document.createElement('img');
    img.setAttribute('src', 'assets/shot.png');
    document.body.appendChild(img);

    const refresh = (window as unknown as { __markeditRefreshPreviewImages?: () => void }).__markeditRefreshPreviewImages;
    expect(typeof refresh).toBe('function');
    refresh?.();
    const expected = 'supermark-asset://workspace/Users/me/notes/assets/shot.png';
    expect(img.getAttribute('src')?.startsWith(expected)).toBe(true);
    refresh?.();
    expect(img.getAttribute('src')?.startsWith(expected)).toBe(true);
    expect(img.getAttribute('src')?.match(/supermark-asset:\/\//g)?.length).toBe(1);
  });
});
