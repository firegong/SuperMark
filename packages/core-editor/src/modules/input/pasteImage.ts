import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { getDocumentPath } from '../../common/documentPath';
import { scrollCaretToVisible } from '../selection';

export interface PastedImageSaveResult {
  saved: boolean;
  markdownPath: string;
  fullPath: string;
  reason?: string | null;
}

export type ImagePasteIntent =
  | { mode: 'files'; files: File[] }
  | { mode: 'native' };

const mimeExtensions = new Map<string, string>([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/gif', 'gif'],
  ['image/webp', 'webp'],
  ['image/bmp', 'bmp'],
  ['image/svg+xml', 'svg'],
]);

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  const maybeArrayBuffer = (blob as { arrayBuffer?: () => Promise<ArrayBuffer> }).arrayBuffer;
  if (typeof maybeArrayBuffer === 'function') {
    return new Uint8Array(await maybeArrayBuffer.call(blob));
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read clipboard image'));
    reader.readAsArrayBuffer(blob);
  });
}

function extensionForImageFile(file: File): string {
  const fromMime = mimeExtensions.get(file.type.toLowerCase());
  if (fromMime !== undefined) {
    return fromMime;
  }
  const dot = file.name.lastIndexOf('.');
  if (dot !== -1 && dot < file.name.length - 1) {
    return file.name.slice(dot + 1).toLowerCase();
  }
  return 'png';
}

function altTextForImage(fileNameHint?: string): string {
  if (fileNameHint === undefined) {
    return 'image';
  }
  const trimmed = fileNameHint.trim();
  const dot = trimmed.lastIndexOf('.');
  const stem = (dot > 0 ? trimmed.slice(0, dot) : trimmed).replace(/[[\]]/g, '').trim();
  return stem.length > 0 ? stem : 'image';
}

/** Collects image `File` objects carried on a DOM `ClipboardEvent` (deduplicated in order). */
export function collectClipboardImageFiles(clipboardData: DataTransfer | null): File[] {
  if (clipboardData === null) {
    return [];
  }

  const collected: File[] = [];
  for (const item of Array.from(clipboardData.items)) {
    if (item.kind === 'file' && item.type.toLowerCase().startsWith('image/')) {
      const file = item.getAsFile();
      if (file !== null) {
        collected.push(file);
      }
    }
  }
  if (collected.length > 0) {
    return collected;
  }

  return Array.from(clipboardData.files).filter(file => file.type.toLowerCase().startsWith('image/'));
}

/**
 * Determines whether a paste event should save an image to disk and insert a Markdown link
 * (VS Code Markdown `copyFiles.destination` behavior), or let normal text paste run.
 */
export function shouldInterceptImagePaste(
  clipboardData: DataTransfer | null,
  hasNativeInvoke: boolean,
): ImagePasteIntent | null {
  if (clipboardData === null) {
    return null;
  }

  const files = collectClipboardImageFiles(clipboardData);
  const plainText = clipboardData.getData('text/plain');

  if (files.length > 0) {
    // Finder / Explorer copies an image file alongside its filename as text/plain; prefer saving the image.
    const trimmed = plainText.trim();
    const isTextJustFileName = trimmed.length === 0 || files.some(file => file.name.length > 0 && trimmed === file.name);
    return isTextJustFileName ? { mode: 'files', files } : null;
  }

  // Screenshots / browser "Copy Image" can carry empty text/plain while the native OS clipboard holds a bitmap.
  if (plainText.length === 0 && hasNativeInvoke) {
    return { mode: 'native' };
  }

  return null;
}

async function saveSingleImage(
  invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>,
  payload: { imageBase64: string | null; extension: string | null; fileNameHint: string | null },
): Promise<PastedImageSaveResult> {
  return await invoke('save_pasted_image', {
    documentPath: getDocumentPath(),
    destination: window.config.imagePasteFolder ?? 'assets',
    imageBase64: payload.imageBase64,
    extension: payload.extension,
    fileNameHint: payload.fileNameHint,
  }) as PastedImageSaveResult;
}

function notifyUnsavedImagePaste(): void {
  const showAlert = (window as unknown as {
    MarkEdit?: { showAlert?: (spec: { title: string; message: string }) => Promise<number> };
  }).MarkEdit?.showAlert;
  const message = 'Save the document first to paste images into a folder.';
  if (showAlert !== undefined) {
    void showAlert({ title: 'SuperMark', message });
  } else {
    console.warn(`[SuperMark] ${message}`);
  }
}

export async function handleImagePaste(
  view: EditorView,
  intent: ImagePasteIntent,
  selection: { from: number; to: number },
  invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>,
): Promise<void> {
  const markdownLinks: string[] = [];

  if (intent.mode === 'files') {
    for (const file of intent.files) {
      const bytes = await readBlobBytes(file);
      const imageBase64 = uint8ToBase64(bytes);
      const extension = extensionForImageFile(file);
      const fileNameHint = file.name.trim().length > 0 ? file.name.trim() : null;
      const result = await saveSingleImage(invoke, { imageBase64, extension, fileNameHint });
      if (!result.saved) {
        if (result.reason === 'unsaved') {
          notifyUnsavedImagePaste();
          return;
        }
        continue;
      }
      const alt = altTextForImage(fileNameHint ?? undefined);
      markdownLinks.push(`![${alt}](${result.markdownPath})`);
    }
  } else {
    const result = await saveSingleImage(invoke, {
      imageBase64: null,
      extension: null,
      fileNameHint: null,
    });
    if (!result.saved) {
      if (result.reason === 'unsaved') {
        notifyUnsavedImagePaste();
      }
      return;
    }
    markdownLinks.push(`![image](${result.markdownPath})`);
  }

  if (markdownLinks.length === 0) {
    return;
  }

  const insert = markdownLinks.join('\n');
  const docLength = view.state.doc.length;
  const from = Math.min(selection.from, docLength);
  const to = Math.min(selection.to, docLength);

  view.dispatch({
    changes: { from, to, insert },
    selection: EditorSelection.cursor(from + insert.length),
    userEvent: 'input.paste',
  });
  scrollCaretToVisible();
}

/** Editor extension that intercepts image pastes, saves them to the configured folder, and inserts Markdown links. */
export const pasteImageHandler = EditorView.domEventHandlers({
  paste(event, view) {
    if (window.config.readOnlyMode) {
      return false;
    }

    const invoke = (window as unknown as {
      __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
    }).__TAURI_INTERNALS__?.invoke;

    const intent = shouldInterceptImagePaste(event.clipboardData, typeof invoke === 'function');
    if (intent === null || typeof invoke !== 'function') {
      return false;
    }

    event.preventDefault();
    const { from, to } = view.state.selection.main;
    void (async () => {
      try {
        await handleImagePaste(view, intent, { from, to }, invoke);
      } catch (error) {
        console.error('[SuperMark] Failed to paste image:', error);
      }
    })();
    return true;
  },
});
