import { imageMimeTypeForPath } from '../common/documentKind';
import { createButton, createElement } from './utils';
import { t, tf } from './i18n';

const blobUrlCache = new Map<string, string>();
const ZOOM_STEPS = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

let paneEl: HTMLElement | null = null;
let titleEl: HTMLElement | null = null;
let metaEl: HTMLElement | null = null;
let zoomLabelEl: HTMLElement | null = null;
let stageEl: HTMLElement | null = null;
let imgEl: HTMLImageElement | null = null;
let statusEl: HTMLElement | null = null;
let activePath: string | null = null;
let zoomMode: 'fit' | 'custom' = 'fit';
let activeZoom = 1;
let loadToken = 0;

function invokeHost(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  return (window as unknown as {
    __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
  }).__TAURI_INTERNALS__?.invoke;
}

function fileNameForPath(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

function extensionBadgeForPath(filePath: string): string {
  const name = fileNameForPath(filePath);
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot >= name.length - 1) {
    return 'IMG';
  }
  return name.slice(dot + 1).toUpperCase();
}

function normalizeCacheKey(filePath: string): string {
  return filePath.replace(/\\/g, '/').toLowerCase();
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function applyZoomLayout(): void {
  if (zoomLabelEl !== null) {
    zoomLabelEl.textContent = zoomMode === 'fit' ? t('Fit') : `${Math.round(activeZoom * 100)}%`;
  }
  if (stageEl !== null) {
    stageEl.classList.toggle('is-fit', zoomMode === 'fit');
  }
  if (imgEl === null) {
    return;
  }
  if (zoomMode === 'fit') {
    imgEl.style.width = '';
    imgEl.style.height = '';
    return;
  }
  const natW = imgEl.naturalWidth;
  if (natW > 0) {
    imgEl.style.width = `${Math.max(16, Math.round(natW * activeZoom))}px`;
    imgEl.style.height = 'auto';
  } else {
    imgEl.style.width = `${Math.round(activeZoom * 100)}%`;
    imgEl.style.height = 'auto';
  }
}

function stepZoom(direction: 1 | -1): void {
  const baseZoom = zoomMode === 'fit' ? 1 : activeZoom;
  if (direction > 0) {
    const next = ZOOM_STEPS.find(step => step > baseZoom + 0.001);
    activeZoom = next ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
  } else {
    const prev = [...ZOOM_STEPS].reverse().find(step => step < baseZoom - 0.001);
    activeZoom = prev ?? ZOOM_STEPS[0];
  }
  zoomMode = 'custom';
  applyZoomLayout();
}

function updateImageMetadata(filePath: string): void {
  if (metaEl === null) {
    return;
  }
  const ext = extensionBadgeForPath(filePath);
  if (imgEl !== null && imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
    metaEl.textContent = `${imgEl.naturalWidth} × ${imgEl.naturalHeight} · ${ext}`;
  } else {
    metaEl.textContent = ext;
  }
}

function setStatusMessage(message: string | null): void {
  if (statusEl === null || imgEl === null) {
    return;
  }
  if (message === null) {
    statusEl.hidden = true;
    statusEl.textContent = '';
    imgEl.hidden = false;
  } else {
    statusEl.hidden = false;
    statusEl.textContent = message;
    imgEl.hidden = true;
  }
}

function ensurePaneMounted(): HTMLElement {
  if (paneEl?.isConnected === true) {
    return paneEl;
  }

  const host = document.getElementById('markedit-main-area') ?? document.body;
  paneEl = createElement('section', 'markedit-image-viewer-pane', host);
  paneEl.setAttribute('aria-label', t('Image Viewer'));

  const toolbar = createElement('div', 'markedit-image-viewer-toolbar', paneEl);
  const left = createElement('div', 'markedit-image-viewer-toolbar-left', toolbar);
  createElement('span', 'markedit-image-viewer-badge', left, 'IMG');
  titleEl = createElement('span', 'markedit-image-viewer-title', left, t('Image'));
  metaEl = createElement('span', 'markedit-image-viewer-meta', left, '');

  const addToolbarBtn = (
    parent: HTMLElement,
    label: string,
    title: string,
    action: string,
    onClick: () => void,
  ): HTMLButtonElement => {
    const btn = createButton(label, onClick, 'markedit-image-viewer-btn');
    btn.title = title;
    btn.dataset.action = action;
    parent.appendChild(btn);
    return btn;
  };

  const center = createElement('div', 'markedit-image-viewer-toolbar-center', toolbar);
  const zoomOutBtn = addToolbarBtn(center, '−', t('Zoom out'), 'zoom-out', () => stepZoom(-1));
  zoomLabelEl = createElement('span', 'markedit-image-viewer-zoom-label', center, t('Fit'));
  const zoomInBtn = addToolbarBtn(center, '+', t('Zoom in'), 'zoom-in', () => stepZoom(1));
  const fitBtn = addToolbarBtn(center, t('Fit'), t('Fit image to window'), 'zoom-fit', () => {
    zoomMode = 'fit';
    activeZoom = 1;
    applyZoomLayout();
  });
  const actualBtn = addToolbarBtn(center, '100%', t('Actual size (100%)'), 'zoom-100', () => {
    zoomMode = 'custom';
    activeZoom = 1;
    applyZoomLayout();
  });

  const right = createElement('div', 'markedit-image-viewer-toolbar-right', toolbar);
  const reloadBtn = addToolbarBtn(right, t('Reload'), t('Reload image from disk'), 'reload', () => {
    if (activePath !== null) {
      const target = activePath;
      releaseImageViewerPath(target);
      void showImageViewerForPath(target);
    }
  });
  const openExtBtn = addToolbarBtn(right, t('Open Externally'), t('Open in default image viewer'), 'open-external', () => {
    const path = activePath;
    if (path !== null) {
      void invokeHost()?.('compile_open_output', { path, action: 'open' });
    }
  });

  const body = createElement('div', 'markedit-image-viewer-body', paneEl);
  stageEl = createElement('div', 'markedit-image-viewer-stage is-fit', body);
  statusEl = createElement('div', 'markedit-image-viewer-status', stageEl, t('Loading image...'));
  imgEl = document.createElement('img');
  imgEl.className = 'markedit-image-viewer-img';
  imgEl.draggable = false;
  imgEl.hidden = true;
  imgEl.addEventListener('load', () => {
    if (activePath !== null) {
      updateImageMetadata(activePath);
    }
    setStatusMessage(null);
    applyZoomLayout();
  });
  imgEl.addEventListener('error', () => {
    const src = imgEl?.getAttribute('src');
    if (src !== null && src !== undefined && src !== '') {
      setStatusMessage(t('Failed to display image. Try Open Externally.'));
    }
  });

  const onLangChange = () => {
    if (paneEl?.isConnected !== true) {
      window.removeEventListener('markedit-language-changed', onLangChange);
      return;
    }
    paneEl.setAttribute('aria-label', t('Image Viewer'));
    zoomOutBtn.title = t('Zoom out');
    zoomInBtn.title = t('Zoom in');
    fitBtn.textContent = t('Fit');
    fitBtn.title = t('Fit image to window');
    actualBtn.title = t('Actual size (100%)');
    reloadBtn.textContent = t('Reload');
    reloadBtn.title = t('Reload image from disk');
    openExtBtn.textContent = t('Open Externally');
    openExtBtn.title = t('Open in default image viewer');
    applyZoomLayout();
  };
  window.addEventListener('markedit-language-changed', onLangChange);
  imgEl.addEventListener('dblclick', () => {
    zoomMode = zoomMode === 'fit' ? 'custom' : 'fit';
    activeZoom = 1;
    applyZoomLayout();
  });
  stageEl.appendChild(imgEl);

  return paneEl;
}

async function resolveImageUrl(filePath: string): Promise<string> {
  const key = normalizeCacheKey(filePath);
  const cached = blobUrlCache.get(key);
  if (cached !== undefined) {
    return cached;
  }

  const inv = invokeHost();
  if (inv === undefined) {
    throw new Error('Host file bridge unavailable');
  }

  const base64 = await inv('read_file_base64', { path: filePath });
  if (typeof base64 !== 'string' || base64.length === 0) {
    throw new Error('Empty image response');
  }

  const mime = imageMimeTypeForPath(filePath);
  let url: string;
  if (typeof URL.createObjectURL === 'function') {
    const bytes = base64ToUint8Array(base64);
    const blobBytes = new Uint8Array(bytes.byteLength);
    blobBytes.set(bytes);
    const blob = new Blob([blobBytes.buffer], { type: mime });
    url = URL.createObjectURL(blob);
  } else {
    url = `data:${mime};base64,${base64}`;
  }
  blobUrlCache.set(key, url);
  return url;
}

export async function showImageViewerForPath(filePath: string): Promise<void> {
  const pane = ensurePaneMounted();
  pane.style.display = '';
  activePath = filePath;
  zoomMode = 'fit';
  activeZoom = 1;
  const myToken = ++loadToken;

  if (titleEl !== null) {
    titleEl.textContent = fileNameForPath(filePath);
    titleEl.title = filePath;
  }
  updateImageMetadata(filePath);
  applyZoomLayout();
  setStatusMessage(t('Loading image...'));
  if (imgEl !== null) {
    imgEl.removeAttribute('src');
    imgEl.alt = fileNameForPath(filePath);
  }

  try {
    const url = await resolveImageUrl(filePath);
    if (myToken !== loadToken || activePath !== filePath || imgEl === null) {
      return;
    }
    imgEl.src = url;
    imgEl.hidden = false;
    setStatusMessage(null);
    updateImageMetadata(filePath);
  } catch (error) {
    if (myToken !== loadToken) {
      return;
    }
    const reason = error instanceof Error ? error.message : String(error);
    setStatusMessage(tf('Unable to load image ({reason}). Try Open Externally.', { reason }));
  }
}

export function hideImageViewer(): void {
  if (paneEl !== null) {
    paneEl.style.display = 'none';
  }
}

export function releaseImageViewerPath(filePath: string | null): void {
  if (filePath === null) {
    return;
  }
  const key = normalizeCacheKey(filePath);
  const url = blobUrlCache.get(key);
  if (url !== undefined) {
    if (url.startsWith('blob:') && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
    blobUrlCache.delete(key);
  }
  if (activePath !== null && normalizeCacheKey(activePath) === key) {
    activePath = null;
  }
}
