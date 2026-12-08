import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { EditorSelection } from '@codemirror/state';
import { handleImagePaste, shouldInterceptImagePaste } from '../src/modules/input/pasteImage';
import { setDocumentPath } from '../src/common/documentPath';
import * as editor from './utils/editor';

describe('Image paste handler', () => {
  afterEach(() => {
    const maybeEditor = window.editor as { destroy?: () => void } | undefined;
    maybeEditor?.destroy?.();
    setDocumentPath(null);
  });

  test('intercepts image files when plain text is empty or matches filename', () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'shot.png', { type: 'image/png' });
    const clipboardEmptyText = {
      items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }],
      files: [file],
      getData: () => '',
    } as unknown as DataTransfer;

    expect(shouldInterceptImagePaste(clipboardEmptyText, true)).toEqual({
      mode: 'files',
      files: [file],
    });

    const clipboardFilenameText = {
      items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }],
      files: [file],
      getData: () => 'shot.png',
    } as unknown as DataTransfer;

    expect(shouldInterceptImagePaste(clipboardFilenameText, true)).toEqual({
      mode: 'files',
      files: [file],
    });

    const clipboardNormalText = {
      items: [],
      files: [],
      getData: () => 'hello world',
    } as unknown as DataTransfer;

    expect(shouldInterceptImagePaste(clipboardNormalText, true)).toBeNull();
  });

  test('saves pasted image file via native backend and inserts markdown link', async () => {
    editor.setUp('Before  After');
    window.editor.dispatch({ selection: EditorSelection.cursor(7) });
    window.config.imagePasteFolder = 'assets/${documentBaseName}';
    setDocumentPath('/docs/guide.md');

    const file = new File([new Uint8Array([137, 80, 78, 71])], 'diagram.png', { type: 'image/png' });
    const invoke = jest.fn(async (_cmd: string, _args?: Record<string, unknown>) => ({
      saved: true,
      markdownPath: 'assets/guide/diagram.png',
      fullPath: '/docs/assets/guide/diagram.png',
      reason: null,
    }));

    await handleImagePaste(
      window.editor,
      { mode: 'files', files: [file] },
      { from: 7, to: 7 },
      invoke,
    );

    expect(invoke).toHaveBeenCalledWith('save_pasted_image', expect.objectContaining({
      documentPath: '/docs/guide.md',
      destination: 'assets/${documentBaseName}',
      extension: 'png',
      fileNameHint: 'diagram.png',
    }));
    expect(editor.getText()).toBe('Before ![diagram](assets/guide/diagram.png) After');
  });

  test('uses native clipboard fallback when text/plain is empty', async () => {
    editor.setUp('Text\n');
    window.editor.dispatch({ selection: EditorSelection.cursor(5) });
    window.config.imagePasteFolder = 'images';
    setDocumentPath('/docs/note.md');

    const invoke = jest.fn(async (_cmd: string, _args?: Record<string, unknown>) => ({
      saved: true,
      markdownPath: 'images/image.png',
      fullPath: '/docs/images/image.png',
      reason: null,
    }));

    await handleImagePaste(
      window.editor,
      { mode: 'native' },
      { from: 5, to: 5 },
      invoke,
    );

    expect(invoke).toHaveBeenCalledWith('save_pasted_image', {
      documentPath: '/docs/note.md',
      destination: 'images',
      imageBase64: null,
      extension: null,
      fileNameHint: null,
    });
    expect(editor.getText()).toBe('Text\n![image](images/image.png)');
  });
});
