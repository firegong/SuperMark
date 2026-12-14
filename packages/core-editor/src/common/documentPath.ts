/**
 * Tracks the file path of the document currently loaded in this window, and resolves
 * relative image references in the preview against that document's folder.
 *
 * The desktop host (Tauri) passes the path through `notifyWindowDidLoad` /
 * `document_content` replies and through `__markeditSetDocumentPath__`.
 */

type DocumentPathListener = (path: string | null) => void;
const documentPathListeners = new Set<DocumentPathListener>();

export function onDocumentPathChange(listener: DocumentPathListener): () => void {
  documentPathListeners.add(listener);
  return () => {
    documentPathListeners.delete(listener);
  };
}

export function getDocumentPath(): string | null {
  const value = (window as unknown as { __markeditDocumentPath?: unknown }).__markeditDocumentPath;
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function setDocumentPath(path: string | null): void {
  const previous = getDocumentPath();
  (window as unknown as { __markeditDocumentPath?: string | null }).__markeditDocumentPath = path;
  if (previous !== path) {
    documentPathListeners.forEach(listener => {
      try {
        listener(path);
      } catch (error) {
        console.error('[MarkEdit] Document path listener failed:', error);
      }
    });
  }
  const invoke = (window as unknown as { __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> } }).__TAURI_INTERNALS__?.invoke;
  if (typeof invoke === 'function' && typeof path === 'string' && path.length > 0) {
    void (async () => {
      try {
        await invoke('watch_document', { path });
      } catch {
        // ignore
      }
    })();
  }
  // Re-resolve images now that the document path is known (covers late renders).
  try {
    resolvePreviewImages(document);
  } catch {
    // ignore
  }
}

/** Parent directory of a file path (handles both / and \). */
function parentDir(filePath: string): string {
  const idx = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  return idx >= 0 ? filePath.slice(0, idx + 1) : '';
}

/** The file a possibly-relative image src points at, normalized for the asset protocol. */
function resolveImagePath(src: string): string | null {
  const path = getDocumentPath();
  if (path === null) {
    return null;
  }
  const trimmed = src.trim();
  if (trimmed === '') {
    return null;
  }
  // Already absolute / special schemes: leave them alone.
  if (/^(https?:|data:|asset:|file:|blob:|tauri:|#)/i.test(trimmed)) {
    return null;
  }
  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    decoded = trimmed;
  }
  const base = parentDir(path);
  const absolute = decoded.startsWith('/') || decoded.startsWith('\\')
    ? decoded
    : base + decoded;
  // Normalize separators to forward slashes for Tauri's asset protocol (Windows).
  return absolute.replace(/\\/g, '/');
}

/** Resolves a possibly-relative image src and converts it to a loadable asset URL. */
export function resolveImageUrl(src: string): string | null {
  const normalized = resolveImagePath(src);
  if (normalized === null) {
    return null;
  }
  const conv = (window as unknown as { __TAURI_INTERNALS__?: { convertFileSrc?: (p: string, protocol?: string) => string } }).__TAURI_INTERNALS__?.convertFileSrc;
  if (typeof conv !== 'function') {
    return null;
  }
  try {
    return conv(normalized, 'asset');
  } catch {
    return null;
  }
}

/** Bumped when an asset changed on disk: appended to asset URLs so the webview drops its cache. */
let previewAssetVersion = 0;

export function bumpPreviewAssetVersion(): number {
  previewAssetVersion += 1;
  return previewAssetVersion;
}

export function previewAssetQuery(): string {
  return previewAssetVersion === 0 ? '' : `?smv=${previewAssetVersion}`;
}

/** Image files already registered with the host watcher (per document). */
const watchedPreviewAssets = new Set<string>();

/** Asks the host to watch image folders so edits to those files refresh the preview. */
function watchPreviewAssets(paths: string[]): void {
  const fresh = paths.filter(path => {
    if (watchedPreviewAssets.has(path)) {
      return false;
    }
    watchedPreviewAssets.add(path);
    return true;
  });
  if (fresh.length === 0) {
    return;
  }
  const invoke = (window as unknown as { __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> } }).__TAURI_INTERNALS__?.invoke;
  if (typeof invoke !== 'function') {
    return;
  }
  void (async () => {
    try {
      await invoke('watch_preview_assets', { paths: fresh });
    } catch {
      // ignore
    }
  })();
}

/** Walks `container` and rewrites relative `<img src>` to asset URLs. */
export function resolvePreviewImages(container: ParentNode): void {
  const images = container.querySelectorAll('img');
  const assetPaths: string[] = [];
  images.forEach(img => {
    const src = img.getAttribute('src');
    if (src === null) {
      return;
    }
    const assetPath = resolveImagePath(src);
    const resolved = resolveImageUrl(src);
    if (resolved === null) {
      return;
    }
    if (assetPath !== null) {
      assetPaths.push(assetPath);
      // Remembered so copying the preview can read the original bytes without the webview's
      // custom-protocol fetch rules.
      img.setAttribute('data-sm-asset-path', assetPath);
    }
    img.setAttribute('src', resolved + previewAssetQuery());
  });
  watchPreviewAssets(assetPaths);
}

// Register the global setter used by the desktop host.
if (typeof window !== 'undefined') {
  (window as unknown as { __markeditSetDocumentPath?: (p: string | null) => void }).__markeditSetDocumentPath = (p: string | null) => {
    setDocumentPath(p);
  };
}
