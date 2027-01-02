import { createButton, createElement } from './utils';
import { t } from './i18n';

interface PdfPageSize {
  width: number;
  height: number;
}

interface PdfViewerInfoResponse {
  version?: string;
  pageCount: number;
  pages: PdfPageSize[];
}

interface PdfRenderPageResponse {
  mime: string;
  base64: string;
  width: number;
  height: number;
  lines?: PdfTextLine[];
}

interface PdfTextLine {
  t: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

const blobUrlCache = new Map<string, string>();
const renderedPageCache = new Map<string, string>();
const textLayerCache = new Map<string, PdfTextLine[]>();

function attachTextLayer(card: HTMLElement, lines: PdfTextLine[]): void {
  card.querySelector('.markedit-pdf-viewer-text-layer')?.remove();
  if (lines.length === 0) {
    return;
  }
  const layer = createElement('div', 'markedit-pdf-viewer-text-layer', card);
  const pageW = card.clientWidth || card.getBoundingClientRect().width;
  for (const line of lines) {
    const span = createElement('span', undefined, layer, line.t);
    span.style.left = `${line.x * 100}%`;
    span.style.top = `${line.y * 100}%`;
    span.style.fontSize = `${Math.max(4, line.h * (card.clientHeight || pageW * 1.414) * 0.9)}px`;
    span.style.height = `${line.h * 100}%`;
    span.dataset.targetW = String(line.w);
  }
  // Stretch each line to the exact PDF line width so selection boxes align with the glyphs.
  requestAnimationFrame(() => {
    const cardW = card.clientWidth;
    layer.querySelectorAll<HTMLElement>('span').forEach(span => {
      const target = Number(span.dataset.targetW ?? '0') * cardW;
      const actual = span.getBoundingClientRect().width;
      if (target > 0 && actual > 0) {
        span.style.transform = `scaleX(${target / actual})`;
      }
    });
  });
}

let paneEl: HTMLElement | null = null;
let titleEl: HTMLElement | null = null;
let controlsEl: HTMLElement | null = null;
let pageInputEl: HTMLInputElement | null = null;
let pageTotalEl: HTMLElement | null = null;
let zoomLabelEl: HTMLElement | null = null;
let bodyEl: HTMLElement | null = null;
let pageObserver: IntersectionObserver | null = null;
let activePath: string | null = null;
let activePageCount = 0;
let activeCurrentPage = 1;
let activeZoom = 1.0;
let activePagesMeta: PdfPageSize[] = [];
let activeRenderToken = 0;
let activeVersion = '';
let versionPollTimer: ReturnType<typeof setInterval> | null = null;

function stopVersionPoll(): void {
  if (versionPollTimer !== null) {
    clearInterval(versionPollTimer);
    versionPollTimer = null;
  }
}

function startVersionPoll(): void {
  stopVersionPoll();
  if (!isNativeAppleHost()) {
    return;
  }
  const check = async (): Promise<void> => {
    const inv = invokeHost();
    const path = activePath;
    if (inv === undefined || path === null || paneEl?.style.display === 'none') {
      return;
    }
    try {
      const res = await inv('pdf_viewer_info', { path }) as PdfViewerInfoResponse;
      const version = res.version ?? '';
      if (path === activePath && version !== activeVersion && activeVersion !== '') {
        const keepPage = activeCurrentPage;
        releasePdfViewerPath(path);
        await showPdfViewerForPath(path);
        requestAnimationFrame(() => scrollToPage(keepPage));
      }
    } catch {
      // File may be mid-write; retry on next tick.
    }
  };
  versionPollTimer = setInterval(() => {
    void check();
  }, 2000);
}

function invokeHost(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  return (window as unknown as {
    __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
  }).__TAURI_INTERNALS__?.invoke;
}

function isNativeAppleHost(): boolean {
  const w = window as unknown as {
    __SUPERMARK_IPAD__?: boolean;
    __SUPERMARK_IPHONE__?: boolean;
    __SUPERMARK_MACOS_NATIVE__?: boolean;
  };
  return w.__SUPERMARK_IPAD__ === true
    || w.__SUPERMARK_IPHONE__ === true
    || w.__SUPERMARK_MACOS_NATIVE__ === true;
}

function fileNameForPath(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

function normalizeCacheKey(filePath: string): string {
  return filePath.replace(/\\/g, '/').toLowerCase();
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function openExternally(filePath: string): void {
  const nativeFile = (window as unknown as {
    nativeModules?: { file?: { openFile?: (args: { path: string }) => Promise<unknown> } };
  }).nativeModules?.file;
  if (nativeFile?.openFile !== undefined) {
    void nativeFile.openFile({ path: filePath });
    return;
  }
  const inv = invokeHost();
  if (inv !== undefined) {
    void inv('compile_open_output', { path: filePath, action: 'open' });
  }
}

function clearObserver(): void {
  pageObserver?.disconnect();
  pageObserver = null;
}

function updateToolbarState(): void {
  if (pageInputEl !== null) {
    pageInputEl.value = activePageCount > 0 ? String(activeCurrentPage) : '';
  }
  if (pageTotalEl !== null) {
    pageTotalEl.textContent = activePageCount > 0 ? `/ ${activePageCount}` : '/ —';
  }
  if (zoomLabelEl !== null) {
    zoomLabelEl.textContent = `${Math.round(activeZoom * 100)}%`;
  }
}

function scrollToPage(pageNumber: number): void {
  if (bodyEl === null || activePageCount === 0) {
    return;
  }
  const clamped = Math.max(1, Math.min(activePageCount, Math.floor(pageNumber)));
  activeCurrentPage = clamped;
  updateToolbarState();
  const target = bodyEl.querySelector<HTMLElement>(`[data-pdf-page="${clamped}"]`);
  if (target !== null && typeof target.scrollIntoView === 'function') {
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function ensurePaneMounted(): HTMLElement {
  if (paneEl?.isConnected === true) {
    return paneEl;
  }

  const pane = createElement('section', 'markedit-pdf-viewer-pane');
  pane.setAttribute('aria-label', 'PDF Viewer');
  pane.style.display = 'none';

  const toolbar = createElement('div', 'markedit-pdf-viewer-toolbar', pane);
  const left = createElement('div', 'markedit-pdf-viewer-toolbar-left', toolbar);
  createElement('span', 'markedit-pdf-viewer-badge', left, 'PDF');
  titleEl = createElement('span', 'markedit-pdf-viewer-title', left, '');

  controlsEl = createElement('div', 'markedit-pdf-viewer-toolbar-center', toolbar);
  const prevBtn = createButton('‹', () => scrollToPage(activeCurrentPage - 1), 'markedit-pdf-viewer-btn');
  prevBtn.title = 'Previous Page';
  const input = createElement('input', 'markedit-pdf-viewer-page-input');
  input.type = 'number';
  input.min = '1';
  input.setAttribute('aria-label', 'Page Number');
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      const parsed = Number(input.value);
      if (Number.isFinite(parsed)) {
        scrollToPage(parsed);
      }
    }
  });
  pageInputEl = input;
  pageTotalEl = createElement('span', 'markedit-pdf-viewer-page-total');
  const nextBtn = createButton('›', () => scrollToPage(activeCurrentPage + 1), 'markedit-pdf-viewer-btn');
  nextBtn.title = 'Next Page';

  const sep = createElement('span', 'markedit-pdf-viewer-sep');
  const zoomOutBtn = createButton('−', () => setZoom(activeZoom - 0.25), 'markedit-pdf-viewer-btn');
  zoomOutBtn.title = 'Zoom Out';
  zoomLabelEl = createElement('span', 'markedit-pdf-viewer-zoom-label', undefined, '100%');
  const zoomInBtn = createButton('+', () => setZoom(activeZoom + 0.25), 'markedit-pdf-viewer-btn');
  zoomInBtn.title = 'Zoom In';
  const fitBtn = createButton(t('Fit'), () => setZoom(1.0), 'markedit-pdf-viewer-btn');
  fitBtn.title = t('Fit Width');

  controlsEl.append(prevBtn, input, pageTotalEl, nextBtn, sep, zoomOutBtn, zoomLabelEl, zoomInBtn, fitBtn);

  const right = createElement('div', 'markedit-pdf-viewer-toolbar-right', toolbar);
  let citeBtn: HTMLButtonElement | null = null;
  if (__ENABLE_MANUSCRIPT_COMPILE__) {
    const createdCiteBtn = createButton(t('Cite Selection'), () => {
      const selected = window.getSelection()?.toString().trim() ?? '';
      if (selected.length === 0) {
        return;
      }
      const fileName = (activePath ?? 'document.pdf').split(/[\\/]/).pop() ?? 'document.pdf';
      const citation = `> "${selected}"\n> — *${fileName}*, p.${activeCurrentPage}`;
      void (async () => {
        try {
          await navigator.clipboard.writeText(citation);
        } catch {
          // ignore clipboard failures in headless environments
        }
      })();
      window.dispatchEvent(new CustomEvent('markedit-pdf-citation', { detail: { citation, fileName, page: activeCurrentPage } }));
      createdCiteBtn.textContent = t('Copied!');
      setTimeout(() => {
        createdCiteBtn.textContent = t('Cite Selection');
      }, 1200);
    }, 'markedit-pdf-viewer-btn');
    createdCiteBtn.title = t('Copy selected PDF text as Markdown citation and add to Project Notes');
    citeBtn = createdCiteBtn;
    right.appendChild(createdCiteBtn);
  }
  const reloadBtn = createButton(t('Reload'), () => {
    if (activePath !== null) {
      releasePdfViewerPath(activePath);
      void showPdfViewerForPath(activePath);
    }
  }, 'markedit-pdf-viewer-btn');
  const openBtn = createButton(t('Open Externally'), () => {
    if (activePath !== null) {
      openExternally(activePath);
    }
  }, 'markedit-pdf-viewer-btn');
  window.addEventListener('markedit-language-changed', () => {
    fitBtn.textContent = t('Fit');
    fitBtn.title = t('Fit Width');
    if (citeBtn !== null) {
      citeBtn.textContent = t('Cite Selection');
      citeBtn.title = t('Copy selected PDF text as Markdown citation and add to Project Notes');
    }
    reloadBtn.textContent = t('Reload');
    openBtn.textContent = t('Open Externally');
  });
  right.append(reloadBtn, openBtn);

  bodyEl = createElement('div', 'markedit-pdf-viewer-body', pane);

  const host = document.getElementById('markedit-main-area') ?? document.body;
  host.appendChild(pane);
  paneEl = pane;
  return pane;
}

function showMessage(message: string, filePath: string, isError = false): void {
  if (bodyEl === null) {
    return;
  }
  bodyEl.innerHTML = '';
  const state = createElement('div', `markedit-pdf-viewer-state${isError ? ' is-error' : ''}`, bodyEl);
  createElement('div', 'markedit-pdf-viewer-state-text', state, message);
  if (isError) {
    const btn = createButton('Open Externally', () => openExternally(filePath), 'markedit-pdf-viewer-btn');
    state.appendChild(btn);
  }
}

function setZoom(nextZoom: number): void {
  activeZoom = Math.max(0.5, Math.min(2.5, Math.round(nextZoom * 4) / 4));
  updateToolbarState();
  if (activePath !== null && activePagesMeta.length > 0 && isNativeAppleHost()) {
    const targetPage = activeCurrentPage;
    renderApplePageStack(activePath, activePagesMeta, activeRenderToken);
    requestAnimationFrame(() => scrollToPage(targetPage));
  }
}

function renderApplePageStack(filePath: string, pages: PdfPageSize[], token: number): void {
  if (bodyEl === null) {
    return;
  }
  clearObserver();
  bodyEl.innerHTML = '';
  const stack = createElement('div', 'markedit-pdf-viewer-pages', bodyEl);
  const availWidth = Math.max(240, (bodyEl.clientWidth || window.innerWidth) - 40);
  const baseWidth = Math.min(960, availWidth) * activeZoom;
  const zoomBucket = Math.round(activeZoom * 100);
  const dpr = Math.min(window.devicePixelRatio || 2, 2);
  const renderScale = Math.max(0.75, Math.min(3.0, dpr * activeZoom));
  const pathKey = normalizeCacheKey(filePath);
  const inv = invokeHost();

  const loadPageImage = async (card: HTMLElement, pageNumber: number) => {
    if (inv === undefined || token !== activeRenderToken) {
      return;
    }
    const cacheKey = `${pathKey}|${activeVersion}|${zoomBucket}|${pageNumber}`;
    let dataUrl = renderedPageCache.get(cacheKey);
    if (dataUrl === undefined) {
      try {
        const res = await inv('pdf_viewer_render_page', {
          path: filePath,
          page: pageNumber,
          scale: renderScale,
        }) as PdfRenderPageResponse;
        if (token !== activeRenderToken) {
          return;
        }
        const mime = res.mime.length > 0 ? res.mime : 'image/jpeg';
        dataUrl = `data:${mime};base64,${res.base64}`;
        renderedPageCache.set(cacheKey, dataUrl);
        textLayerCache.set(`${pathKey}|${activeVersion}|${pageNumber}`, res.lines ?? []);
      } catch {
        card.textContent = `Failed to render page ${pageNumber}`;
        return;
      }
    }
    const lines = textLayerCache.get(`${pathKey}|${activeVersion}|${pageNumber}`) ?? [];
    const existing = card.querySelector('img');
    if (existing !== null) {
      existing.src = dataUrl;
      attachTextLayer(card, lines);
      return;
    }
    card.innerHTML = '';
    const img = createElement('img', 'markedit-pdf-viewer-page-img', card);
    img.src = dataUrl;
    img.alt = `Page ${pageNumber}`;
    img.draggable = false;
    attachTextLayer(card, lines);
  };

  pages.forEach((meta, idx) => {
    const pageNumber = idx + 1;
    const ratio = meta.width > 0 && meta.height > 0 ? meta.height / meta.width : 1.414;
    const cardWidth = Math.round(baseWidth);
    const cardHeight = Math.round(cardWidth * ratio);
    const card = createElement('div', 'markedit-pdf-viewer-page-card', stack);
    card.dataset.pdfPage = String(pageNumber);
    card.style.width = `${cardWidth}px`;
    card.style.minHeight = `${cardHeight}px`;
    createElement('div', 'markedit-pdf-viewer-page-placeholder', card, `Page ${pageNumber}`);
  });

  if (typeof IntersectionObserver !== 'undefined') {
    pageObserver = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) {
            continue;
          }
          const card = entry.target as HTMLElement;
          const pageNum = Number(card.dataset.pdfPage ?? '0');
          if (pageNum > 0) {
            if (entry.intersectionRatio >= 0.3) {
              activeCurrentPage = pageNum;
              updateToolbarState();
            }
            if (card.querySelector('img') === null) {
              void loadPageImage(card, pageNum);
            }
          }
        }
      },
      {
        root: bodyEl,
        rootMargin: '400px 0px',
        threshold: [0.01, 0.3],
      },
    );
    stack.querySelectorAll<HTMLElement>('.markedit-pdf-viewer-page-card').forEach(card => {
      pageObserver?.observe(card);
    });
  } else {
    const first = stack.querySelector<HTMLElement>('.markedit-pdf-viewer-page-card');
    if (first !== null) {
      void loadPageImage(first, 1);
    }
  }
}

export async function showPdfViewerForPath(filePath: string): Promise<void> {
  const pane = ensurePaneMounted();
  pane.style.display = 'flex';
  activePath = filePath;
  activeRenderToken += 1;
  const token = activeRenderToken;

  if (titleEl !== null) {
    titleEl.textContent = fileNameForPath(filePath);
    titleEl.title = filePath;
  }

  const nativeApple = isNativeAppleHost();
  if (controlsEl !== null) {
    controlsEl.style.display = nativeApple ? 'flex' : 'none';
  }

  const inv = invokeHost();
  if (inv === undefined) {
    showMessage('PDF viewer requires host file access.', filePath, true);
    return;
  }

  showMessage('Loading PDF…', filePath, false);

  if (nativeApple) {
    try {
      const info = await inv('pdf_viewer_info', { path: filePath }) as PdfViewerInfoResponse;
      if (token !== activeRenderToken) {
        return;
      }
      activePagesMeta = Array.isArray(info.pages) ? info.pages : [];
      activeVersion = info.version ?? '';
      startVersionPoll();
      activePageCount = info.pageCount > 0 ? info.pageCount : activePagesMeta.length;
      activeCurrentPage = 1;
      updateToolbarState();
      if (activePageCount === 0) {
        showMessage('This PDF has no pages.', filePath, true);
        return;
      }
      renderApplePageStack(filePath, activePagesMeta, token);
    } catch (error) {
      if (token !== activeRenderToken) {
        return;
      }
      showMessage(`Failed to open PDF: ${error instanceof Error ? error.message : String(error)}`, filePath, true);
    }
    return;
  }

  // Desktop host: always re-read bytes so recompiled PDFs are never shown stale.
  releasePdfViewerPath(filePath);
  try {
    const cacheKey = normalizeCacheKey(filePath);
    let blobUrl = blobUrlCache.get(cacheKey);
    if (blobUrl === undefined) {
      const base64 = await inv('read_file_base64', { path: filePath }) as string;
      if (token !== activeRenderToken) {
        return;
      }
      const bytes = base64ToUint8Array(base64);
      const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
        type: 'application/pdf',
      });
      blobUrl = URL.createObjectURL(blob);
      blobUrlCache.set(cacheKey, blobUrl);
    }
    if (bodyEl === null) {
      return;
    }
    bodyEl.innerHTML = '';
    const frame = createElement('iframe', 'markedit-pdf-viewer-frame', bodyEl);
    frame.src = blobUrl;
    frame.title = fileNameForPath(filePath);
  } catch (error) {
    if (token !== activeRenderToken) {
      return;
    }
    showMessage(`Failed to open PDF: ${error instanceof Error ? error.message : String(error)}`, filePath, true);
  }
}

export function hidePdfViewer(): void {
  stopVersionPoll();
  activeRenderToken += 1;
  clearObserver();
  if (paneEl !== null) {
    paneEl.style.display = 'none';
  }
}

export function releasePdfViewerPath(filePath: string | null): void {
  if (filePath === null || filePath.trim().length === 0) {
    return;
  }
  const key = normalizeCacheKey(filePath);
  const blobUrl = blobUrlCache.get(key);
  if (blobUrl !== undefined) {
    URL.revokeObjectURL(blobUrl);
    blobUrlCache.delete(key);
  }
  const prefix = `${key}|`;
  for (const cacheKey of Array.from(renderedPageCache.keys())) {
    if (cacheKey.startsWith(prefix)) {
      renderedPageCache.delete(cacheKey);
    }
  }
  for (const cacheKey of Array.from(textLayerCache.keys())) {
    if (cacheKey.startsWith(prefix)) {
      textLayerCache.delete(cacheKey);
    }
  }
}
