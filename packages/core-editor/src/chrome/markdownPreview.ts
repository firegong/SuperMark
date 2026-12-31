import { createElement } from './utils';
import { renderedPreviewCopy, type PreviewCopySource } from './previewClipboard';
import {
  applyMarkdownInlineFormat,
  extractPreviewSelectionQuery,
  findMarkdownRangeForPreviewSelection,
  type PreviewFormatKind,
} from './previewFormatting';
import {
  getBookmarkTagMeta,
  getBookmarksForDocument,
  onBookmarksChange,
} from './bookmarks';
import { openBookmarkTagPicker } from './bookmarksPanel';
import { createSlideDeckOverlay, type SlideDeckController } from './slidePreview';
import {
  blobToBase64,
  buildStandalonePreviewHtml,
  capturePreviewImage,
} from './pngExport';
import {
  createImageExportModal,
  type ImageExportFormat,
  type ImageExportModalController,
  type ImagePrepareResult,
} from './imageExportModal';
import { isEditorLivePreview, reconfigureLivePreviewForDocument } from './liveEditorPreview';
import { attachOverlayScrollIndicator } from './scrollIndicator';
import {
  buildAnchors,
  lineToOffset,
  matchHeadings,
  offsetToLine,
  sourceHeadings,
  type ScrollAnchor,
} from './scrollSync';
import { globalState } from '../common/store';
import { bumpPreviewAssetVersion, getDocumentPath, onDocumentPathChange, resolvePreviewImages } from '../common/documentPath';
import { previewCodeLanguageForPath } from '../common/documentKind';
import { registerBuiltinPreviewSearch } from '../modules/search/previewSearch';
import {
  createPdfExportModal,
  type PaginatedExportFormat,
  type PdfExportDecorations,
  type PdfExportModalController,
  type PdfOrientation,
  type PdfPaperSize,
  type PdfPrepareResult,
} from './pdfExportModal';
import {
  renderMarkdownAsync,
  getActiveMarkdownRenderer,
  setActiveMarkdownRenderer,
  getMarkdownSyntaxStandard,
  setMarkdownSyntaxStandard,
  registerMarkdownRenderer,
  listMarkdownRenderers,
  hydrateDiagrams,
  clearSuperSetIncludes,
  previewFor,
  previewFrame,
  removePreviewFrame,
  patchPreviewHtml,
  resetPreviewDomCache,
  renderCodeDocumentHtml,
  superMarkdownEngine,
  type MarkdownRendererEngine,
  type MarkdownSyntaxStandard,
  type PreviewHost,
} from '../modules/markdown-renderer';
import {
  clearChunkOutputCache,
  setCachedChunkOutput,
} from '../modules/markdown-renderer/formats/markdownSuperSet/preview';

export type MarkdownPreviewMode = 'editor' | 'preview' | 'split';

function hasPreviewPane(mode: MarkdownPreviewMode): boolean {
  return mode === 'split' || mode === 'preview';
}

const previewState: {
  mode: MarkdownPreviewMode;
  pane: HTMLElement | null;
  body: HTMLElement | null;
  syncScroll: boolean;
  splitRatio: number;
  isDragging: boolean;
  updateTimeout: ReturnType<typeof setTimeout> | null;
  lastContent: string;
} = {
  mode: 'editor',
  pane: null,
  body: null,
  syncScroll: true,
  splitRatio: 0.5,
  isDragging: false,
  updateTimeout: null,
  lastContent: '',
};

let editorContainer: HTMLElement | null = null;
let mutationObserver: MutationObserver | null = null;
let liveSyncRaf: number | null = null;
const contextMenuAttachedFrames = new WeakSet<Document>();

let previewContextMenu: HTMLElement | null = null;
let previewContextMenuCleanup: (() => void) | null = null;

function hidePreviewContextMenu(): void {
  if (previewContextMenuCleanup !== null) {
    previewContextMenuCleanup();
    previewContextMenuCleanup = null;
  }
  if (previewContextMenu !== null) {
    previewContextMenu.remove();
    previewContextMenu = null;
  }
}

function selectedPreviewCopySource(doc: Document): PreviewCopySource | null {
  const body = previewState.body;
  if (body === null || !hasPreviewPane(previewState.mode)) {
    return null;
  }
  const frame = previewFrame(body);
  const frameDoc = frame?.contentDocument ?? null;
  if (frameDoc !== null && doc === frameDoc) {
    const selection = frameDoc.getSelection();
    if (selection === null || selection.isCollapsed || selection.rangeCount === 0) {
      return null;
    }
    return { root: frameDoc.body, doc: frameDoc, range: selection.getRangeAt(0).cloneRange() };
  }
  if (doc === document) {
    const selection = document.getSelection();
    if (selection === null || selection.isCollapsed || selection.rangeCount === 0) {
      return null;
    }
    const range = selection.getRangeAt(0);
    // Do not intercept selections belonging to CodeMirror or other chrome outside the preview.
    if (!body.contains(range.commonAncestorContainer)) {
      return null;
    }
    return { root: body, doc: document, range: range.cloneRange() };
  }
  return null;
}

function currentPreviewCopySource(): PreviewCopySource | null {
  const body = previewState.body;
  if (body === null) {
    return null;
  }
  const frame = previewFrame(body);
  const frameDoc = frame?.contentDocument ?? null;
  if (frameDoc !== null) {
    const selected = selectedPreviewCopySource(frameDoc);
    return selected ?? { root: frameDoc.body, doc: frameDoc, range: null };
  }
  const selected = selectedPreviewCopySource(document);
  return selected ?? { root: body, doc: document, range: null };
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  const comma = dataUrl.indexOf(',');
  if (comma === -1) {
    return null;
  }
  const header = dataUrl.slice(0, comma);
  const payload = dataUrl.slice(comma + 1);
  const mimeMatch = /^data:([^;]+)/i.exec(header);
  const mime = mimeMatch?.[1] ?? 'image/png';
  try {
    if (header.toLowerCase().includes(';base64')) {
      const binary = atob(payload);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new Blob([bytes], { type: mime });
    }
    return new Blob([decodeURIComponent(payload)], { type: mime });
  } catch {
    return null;
  }
}

async function pngDataUrlToRgba(dataUrl: string): Promise<{ rgbaBase64: string; width: number; height: number } | null> {
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('png decode failed'));
      image.src = dataUrl;
    });
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    if (width <= 0 || height <= 0) {
      return null;
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx === null) {
      return null;
    }
    ctx.drawImage(image, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, width, height);
    let binary = '';
    for (let i = 0; i < data.length; i += 0x8000) {
      binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
    }
    return { rgbaBase64: btoa(binary), width, height };
  } catch {
    return null;
  }
}

async function writePreviewClipboard(
  html: string,
  text: string,
  pngDataUrl?: string,
): Promise<void> {
  const htmlBlob = new Blob([html], { type: 'text/html' });
  const textBlob = new Blob([text], { type: 'text/plain' });

  const clipboard = navigator.clipboard as Clipboard | undefined;
  if (typeof ClipboardItem === 'function' && typeof clipboard?.write === 'function') {
    if (pngDataUrl !== undefined) {
      const pngBlob = dataUrlToBlob(pngDataUrl);
      if (pngBlob !== null) {
        try {
          // Write binary PNG alone when copying a single diagram so Google Docs inserts the
          // image directly instead of choosing text/html and stripping its data: URI.
          await navigator.clipboard.write([
            new ClipboardItem({
              'image/png': pngBlob,
            }),
          ]);
          return;
        } catch {
          // Fall back to mixed or native clipboard paths below.
        }
      }
    }
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': htmlBlob,
          'text/plain': textBlob,
        }),
      ]);
      return;
    } catch {
      // Async rasterization can outlive WebKit user activation; fall back to native clipboard.
    }
  }

  const invoke = window.__TAURI_INTERNALS__?.invoke;
  if (typeof invoke === 'function') {
    const rgba = pngDataUrl === undefined ? null : await pngDataUrlToRgba(pngDataUrl);
    try {
      await invoke('copy_preview_clipboard', {
        html,
        text,
        imageRgbaBase64: rgba?.rgbaBase64 ?? null,
        imageWidth: rgba?.width ?? null,
        imageHeight: rgba?.height ?? null,
      });
      return;
    } catch {
      // Fall back to plain text below if native clipboard failed.
    }
  }

  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Clipboard may be unavailable; ignore.
  }
}

async function copyPreviewContent(sourceOverride?: PreviewCopySource | null): Promise<void> {
  const source = sourceOverride ?? currentPreviewCopySource();
  if (source === null) {
    return;
  }

  const { html, text, pngDataUrl } = await renderedPreviewCopy(source);
  await writePreviewClipboard(html, text, pngDataUrl);
}

function diagramOrPictureTarget(target: EventTarget | null): { element: Element; isDiagram: boolean } | null {
  if (!(target instanceof Element)) {
    return null;
  }
  const diagramWrapper = target.closest(
    '.markedit-preview-mermaid:not(.is-source-visible), .markedit-preview-diagram:not(.is-source-visible), .markedit-diagram.is-rendered',
  );
  if (diagramWrapper !== null) {
    const media = diagramWrapper.querySelector('img.markedit-diagram-image, svg');
    if (media !== null) {
      return { element: media, isDiagram: true };
    }
  }
  const directImg = target.closest('img');
  if (directImg !== null) {
    return {
      element: directImg,
      isDiagram: directImg.classList.contains('markedit-diagram-image'),
    };
  }
  const directSvg = target.closest('svg');
  if (directSvg !== null) {
    const rootSvg = directSvg.parentElement?.closest('svg') ?? directSvg;
    return { element: rootSvg, isDiagram: true };
  }
  return null;
}

async function copySinglePictureElement(element: Element): Promise<void> {
  const ownerDoc = element.ownerDocument;
  const range = ownerDoc.createRange();
  range.selectNode(element);
  const frameDoc = previewState.body === null ? null : previewFrame(previewState.body)?.contentDocument ?? null;
  const root = frameDoc !== null && ownerDoc === frameDoc
    ? frameDoc.body
    : previewState.body ?? ownerDoc.body;
  await copyPreviewContent({ root, doc: ownerDoc, range });
}

let lastPreviewSelection: { range: Range; root: HTMLElement; capturedAt: number } | null = null;
let lastReportedPreviewHasSelection: boolean | null = null;
const selectionListenerFrames = new WeakSet<Document>();

function resolveActivePreviewSelection(): { range: Range; root: HTMLElement } | null {
  const pane = previewState.pane;
  const body = previewState.body;
  if (pane === null || body === null || !hasPreviewPane(previewState.mode)) {
    return null;
  }

  const frame = pane.querySelector<HTMLIFrameElement>('iframe.markedit-preview-frame');
  const candidates: Array<{ doc: Document; root: HTMLElement }> = [];
  const frameDoc = frame?.contentDocument ?? null;
  if (frameDoc !== null) {
    candidates.push({ doc: frameDoc, root: frameDoc.body });
  }
  candidates.push({ doc: document, root: body });

  for (const { doc, root } of candidates) {
    const selection = doc.getSelection();
    if (selection === null || selection.isCollapsed || selection.rangeCount === 0) {
      continue;
    }
    const range = selection.getRangeAt(0);
    if (extractPreviewSelectionQuery(range, root) === null) {
      continue;
    }
    try {
      return { range: range.cloneRange(), root };
    } catch {
      return null;
    }
  }

  return null;
}

function reportPreviewSelectionState(hasSelection: boolean): void {
  if (lastReportedPreviewHasSelection === hasSelection) {
    return;
  }
  lastReportedPreviewHasSelection = hasSelection;
  const invoke = window.__TAURI_INTERNALS__?.invoke;
  if (typeof invoke === 'function') {
    void (async () => {
      try {
        await invoke('preview_selection_changed', { hasSelection });
      } catch {
        // ignore hosts that do not handle preview selection notifications
      }
    })();
  }
}

function syncPreviewSelectionState(): void {
  const live = resolveActivePreviewSelection();
  if (live !== null) {
    lastPreviewSelection = { range: live.range, root: live.root, capturedAt: Date.now() };
    reportPreviewSelectionState(true);
    return;
  }
  reportPreviewSelectionState(false);
}

function renderPreviewBookmarkBadges(): void {
  const body = previewState.body;
  if (body === null) {
    return;
  }
  const frameDoc = previewFrame(body)?.contentDocument ?? null;
  const root = frameDoc?.body ?? body;
  root.querySelectorAll('[data-supermark-bookmark-badge]').forEach(el => el.remove());

  const activeDoc = getDocumentPath();
  const rawFolder = (window as unknown as { __markeditCurrentFolderPath?: unknown }).__markeditCurrentFolderPath;
  const folderPath = typeof rawFolder === 'string' && rawFolder.trim().length > 0 ? rawFolder : null;
  const docBookmarks = getBookmarksForDocument(activeDoc, folderPath);
  if (docBookmarks.length === 0) {
    return;
  }

  const byLine = new Map<number, typeof docBookmarks>();
  for (const bm of docBookmarks) {
    const bucket = byLine.get(bm.line);
    if (bucket !== undefined) {
      bucket.push(bm);
    } else {
      byLine.set(bm.line, [bm]);
    }
  }

  const ownerDoc = root.ownerDocument;
  for (const [line, items] of byLine.entries()) {
    const block = root.querySelector<HTMLElement>(`[data-line="${line}"]`);
    if (block === null) {
      continue;
    }
    const strip = ownerDoc.createElement('span');
    strip.className = 'markedit-preview-bookmark-badge';
    strip.setAttribute('data-supermark-bookmark-badge', 'true');
    strip.setAttribute('contenteditable', 'false');
    for (const bm of items) {
      const meta = getBookmarkTagMeta(bm.tag);
      const pill = ownerDoc.createElement('span');
      pill.className = 'markedit-preview-bookmark-pill';
      pill.style.setProperty('--bm-color', meta.color);
      pill.textContent = `${meta.icon} ${meta.label}`;
      if (bm.note !== undefined && bm.note.length > 0) {
        pill.title = bm.note;
      }
      pill.addEventListener('click', event => {
        event.stopPropagation();
        window.chromeUI?.openBookmarksPanel?.();
      });
      strip.appendChild(pill);
    }
    block.appendChild(strip);
  }
}

onBookmarksChange(() => {
  if (hasPreviewPane(previewState.mode)) {
    renderPreviewBookmarkBadges();
  }
});

/**
 * Returns the source line and normalized snippet for the active (or recently captured)
 * selection in the Preview pane.
 */
export function getPreviewSelectionAnchor(): { line: number; anchorText: string } | null {
  let snapshot = resolveActivePreviewSelection();
  if (snapshot === null && lastPreviewSelection !== null && Date.now() - lastPreviewSelection.capturedAt < 1500) {
    snapshot = { range: lastPreviewSelection.range, root: lastPreviewSelection.root };
  }
  if (snapshot === null) {
    return null;
  }
  const query = extractPreviewSelectionQuery(snapshot.range, snapshot.root);
  if (query === null) {
    return null;
  }
  return {
    line: query.startLine ?? captureViewportCenterLine(),
    anchorText: query.selectedText,
  };
}

/**
 * Applies Markdown inline formatting (`==...==`, `**...**`, or `*...*`) directly to the
 * source text matching the current (or recently captured) selection inside the Preview pane.
 */
export function formatPreviewSelection(
  kind: PreviewFormatKind,
  explicitRange?: Range | null,
  explicitRoot?: HTMLElement | null,
): boolean {
  let snapshot: { range: Range; root: HTMLElement } | null = null;
  if (explicitRange !== undefined && explicitRange !== null && explicitRoot !== undefined && explicitRoot !== null) {
    snapshot = { range: explicitRange, root: explicitRoot };
  } else {
    snapshot = resolveActivePreviewSelection();
    if (snapshot === null && lastPreviewSelection !== null && Date.now() - lastPreviewSelection.capturedAt < 1500) {
      snapshot = { range: lastPreviewSelection.range, root: lastPreviewSelection.root };
    }
  }

  if (snapshot === null) {
    return false;
  }

  const query = extractPreviewSelectionQuery(snapshot.range, snapshot.root);
  if (query === null) {
    return false;
  }

  const editor = getEditorView();
  if (editor === undefined) {
    return false;
  }

  const docText = editor.state.doc.toString();
  const sourceRange = findMarkdownRangeForPreviewSelection(docText, query);
  if (sourceRange === null) {
    return false;
  }

  const edit = applyMarkdownInlineFormat(docText, sourceRange.from, sourceRange.to, kind);
  if (edit === null) {
    return false;
  }

  editor.dispatch({ changes: edit });
  lastPreviewSelection = null;
  reportPreviewSelectionState(false);
  try {
    snapshot.root.ownerDocument.getSelection()?.removeAllRanges();
  } catch {
    // ignore
  }
  updateContent(true);
  return true;
}

function showPreviewContextMenu(x: number, y: number, target: EventTarget | null = null): void {
  try {
    hidePreviewContextMenu();
    const menu = document.createElement('div');
    menu.className = 'markedit-chrome-panel markedit-chrome-context-menu markedit-preview-context-menu';
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;

    const formattableSelection = resolveActivePreviewSelection();

    // Determine whether the preview currently has a text selection.
    let hasSelection = formattableSelection !== null;
    if (!hasSelection) {
      try {
        const pane = previewState.pane;
        const frame = pane === null ? null : pane.querySelector<HTMLIFrameElement>('iframe.markedit-preview-frame');
        const docs = [frame?.contentDocument ?? null, document].filter((d): d is Document => d !== null);
        for (const doc of docs) {
          const selection = doc.getSelection();
          if (selection !== null && selection.isCollapsed === false && selection.rangeCount > 0) {
            hasSelection = true;
            break;
          }
        }
      } catch {
        hasSelection = false;
      }
    }

    const makeItem = (label: string, action: () => void): HTMLElement => {
      const item = document.createElement('div');
      item.className = 'markedit-chrome-context-item';
      const span = document.createElement('span');
      span.className = 'markedit-chrome-context-label';
      span.textContent = label;
      item.appendChild(span);
      item.addEventListener('mousedown', (e) => {
        e.preventDefault();
      });
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        hidePreviewContextMenu();
        action();
      });
      return item;
    };

    const makeDivider = (): HTMLElement => {
      const sep = document.createElement('div');
      sep.className = 'markedit-chrome-context-separator markedit-preview-context-divider';
      return sep;
    };

    if (formattableSelection !== null) {
      const { range: capturedRange, root: capturedRoot } = formattableSelection;
      const anchorQuery = extractPreviewSelectionQuery(capturedRange, capturedRoot);
      menu.appendChild(makeItem('Highlight', () => {
        formatPreviewSelection('highlight', capturedRange, capturedRoot);
      }));
      menu.appendChild(makeItem('Bold', () => {
        formatPreviewSelection('bold', capturedRange, capturedRoot);
      }));
      menu.appendChild(makeItem('Italic', () => {
        formatPreviewSelection('italic', capturedRange, capturedRoot);
      }));
      menu.appendChild(makeItem('Bookmark / Tag…', () => {
        openBookmarkTagPicker({
          line: anchorQuery?.startLine ?? captureViewportCenterLine(),
          anchorText: anchorQuery?.selectedText ?? '',
        });
      }));
      menu.appendChild(makeDivider());
    } else {
      const clickedEl = target instanceof Element ? target : null;
      const blockEl = clickedEl?.closest<HTMLElement>('[data-line]') ?? null;
      const rawLine = blockEl?.getAttribute('data-line') ?? null;
      const parsedLine = rawLine === null ? NaN : Number.parseInt(rawLine, 10);
      const targetLine = Number.isFinite(parsedLine) && parsedLine >= 0 ? parsedLine : captureViewportCenterLine();
      menu.appendChild(makeItem('Bookmark Here…', () => {
        openBookmarkTagPicker({ line: targetLine });
      }));
      menu.appendChild(makeDivider());
    }

    const pictureTarget = diagramOrPictureTarget(target);
    if (pictureTarget !== null) {
      menu.appendChild(makeItem(pictureTarget.isDiagram ? 'Copy Diagram Image' : 'Copy Image', () => {
        void copySinglePictureElement(pictureTarget.element);
      }));
    }
    menu.appendChild(makeItem(hasSelection ? 'Copy' : 'Copy All', () => {
      void copyPreviewContent();
    }));
    menu.appendChild(makeItem('Reload', () => {
      // Rendered images point at the asset protocol, which caches by URL. Bump the version so
      // the new render fetches the current bytes from disk instead of the cached copy.
      bumpPreviewAssetVersion();
      resetPreviewDomCache(previewState.body);
      updateContent(true);
    }));
    menu.appendChild(makeDivider());
    menu.appendChild(makeItem('Export as PDF', () => {
      void exportMarkdownPdf();
    }));
    menu.appendChild(makeItem('Export as PNG', () => {
      void exportMarkdownPng();
    }));
    menu.appendChild(makeItem('Export as JPG', () => {
      void exportMarkdownJpg();
    }));
    menu.appendChild(makeItem('Export as HTML', () => {
      void exportMarkdownHtml();
    }));

    document.body.appendChild(menu);
    previewContextMenu = menu;

    // Keep the menu on screen.
    const rect = menu.getBoundingClientRect();
    if (rect.right > window.innerWidth) {
      menu.style.left = `${Math.max(4, window.innerWidth - rect.width - 4)}px`;
    }
    if (rect.bottom > window.innerHeight) {
      menu.style.top = `${Math.max(4, window.innerHeight - rect.height - 4)}px`;
    }

    const onDocumentClick = (event: MouseEvent): void => {
      if (event.target instanceof Node && menu.contains(event.target)) {
        return;
      }
      hidePreviewContextMenu();
    };
    const onEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        hidePreviewContextMenu();
      }
    };
    const frameDoc = previewState.pane
      ?.querySelector<HTMLIFrameElement>('iframe.markedit-preview-frame')
      ?.contentDocument ?? null;

    const timer = setTimeout(() => {
      document.addEventListener('click', onDocumentClick, true);
      document.addEventListener('keydown', onEscape, true);
      frameDoc?.addEventListener('click', hidePreviewContextMenu, true);
    }, 0);

    previewContextMenuCleanup = () => {
      clearTimeout(timer);
      document.removeEventListener('click', onDocumentClick, true);
      document.removeEventListener('keydown', onEscape, true);
      frameDoc?.removeEventListener('click', hidePreviewContextMenu, true);
    };
  } catch (error) {
    console.error('preview context menu failed', error);
  }
}

function attachPreviewFrameContextMenu(): void {
  const pane = previewState.pane;
  if (pane === null) {
    return;
  }
  const frame = pane.querySelector<HTMLIFrameElement>('iframe.markedit-preview-frame');
  const doc = frame?.contentDocument ?? null;
  if (frame === null || doc === null || contextMenuAttachedFrames.has(doc)) {
    return;
  }
  contextMenuAttachedFrames.add(doc);
  const handler = (event: MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    const rect = frame.getBoundingClientRect();
    showPreviewContextMenu(rect.left + event.clientX, rect.top + event.clientY, event.target);
  };
  doc.addEventListener('contextmenu', handler, true);
  doc.body.addEventListener('contextmenu', handler, true);
  if (doc.defaultView !== null) {
    doc.defaultView.addEventListener('contextmenu', handler, true);
  }
  if (!selectionListenerFrames.has(doc)) {
    selectionListenerFrames.add(doc);
    doc.addEventListener('selectionchange', syncPreviewSelectionState);
  }
}

document.addEventListener('selectionchange', syncPreviewSelectionState);

document.addEventListener('copy', (event: ClipboardEvent) => {
  const source = selectedPreviewCopySource(document);
  if (source === null) {
    return;
  }
  event.preventDefault();
  void copyPreviewContent(source);
}, true);

document.addEventListener('contextmenu', (event: MouseEvent) => {
  const pane = previewState.pane;
  if (pane === null) {
    return;
  }
  const path = event.composedPath();
  const inPreview = path.some((node) => node === pane || (node instanceof Node && pane.contains(node)));
  if (!inPreview) {
    return;
  }
  event.preventDefault();
  showPreviewContextMenu(event.clientX, event.clientY, event.target);
}, true);

function getEditorView(): typeof window.editor | undefined {
  return window.editor as typeof window.editor | undefined;
}

function getEditorText(): string {
  const core = window.webModules.core as unknown as { getEditorText?: () => string } | undefined;
  if (core?.getEditorText !== undefined) {
    return core.getEditorText();
  }

  return getEditorView()?.state.doc.toString() ?? '';
}

function getEditorLineStart(line: number): number {
  const doc = getEditorView()?.state.doc;
  if (doc === undefined) {
    return 0;
  }

  const lineObj = doc.line(Math.min(line + 1, doc.lines));
  return lineObj.from;
}

function getEditorLineRange(line: number): { from: number; to: number } {
  const doc = getEditorView()?.state.doc;
  if (doc === undefined) {
    return { from: 0, to: 0 };
  }

  const lineObj = doc.line(Math.min(line + 1, doc.lines));
  return { from: lineObj.from, to: lineObj.to };
}

function renderPreviewContent(
  body: HTMLElement,
  text: string,
  engine: MarkdownRendererEngine,
  host: PreviewHost,
): string | null {
  const codeLang = previewCodeLanguageForPath(getDocumentPath());
  if (codeLang !== null) {
    removePreviewFrame(body);
    patchPreviewHtml(body, renderCodeDocumentHtml(text, codeLang));
    host.didRenderHtml(body);
    return null;
  }
  const preview = previewFor(engine);
  preview.render(body, text, engine, host);
  return preview.id;
}

onDocumentPathChange(() => {
  previewState.lastContent = '';
  resetPreviewDomCache(previewState.body);
  if (hasPreviewPane(previewState.mode)) {
    updateContent(true);
  }
});

let lastUpdateWasForced = true;
let diagramHydrateTimer: ReturnType<typeof setTimeout> | null = null;
let previewIdleHandle: number | null = null;

function cancelPendingPreviewSchedule(): void {
  if (previewState.updateTimeout !== null) {
    clearTimeout(previewState.updateTimeout);
    previewState.updateTimeout = null;
  }
  if (previewIdleHandle !== null && typeof window.cancelIdleCallback === 'function') {
    window.cancelIdleCallback(previewIdleHandle);
    previewIdleHandle = null;
  }
}

function previewDebounceDelayMs(textLength: number): number {
  if (textLength >= 150_000) {
    return 200;
  }
  if (textLength >= 40_000) {
    return 110;
  }
  return 50;
}

function updateContent(force = false): void {
  const body = previewState.body;
  if (body === null || !hasPreviewPane(previewState.mode)) {
    return;
  }

  const render = (forced: boolean) => {
    const text = getEditorText();
    if (!forced && text === previewState.lastContent) {
      return;
    }

    lastUpdateWasForced = forced;
    previewState.lastContent = text;
    // Each format shows its parser's output with its own preview (modules/markdown-renderer/formats/).
    const engine = getActiveMarkdownRenderer();
    renderPreviewContent(body, text, engine, previewHost);
  };

  cancelPendingPreviewSchedule();

  if (force) {
    render(true);
    return;
  }

  const textLength = getEditorText().length;
  const delayMs = previewDebounceDelayMs(textLength);
  previewState.updateTimeout = setTimeout(() => {
    previewState.updateTimeout = null;
    if (textLength >= 40_000 && typeof window.requestIdleCallback === 'function') {
      previewIdleHandle = window.requestIdleCallback(() => {
        previewIdleHandle = null;
        render(false);
      }, { timeout: 140 });
      return;
    }
    render(false);
  }, delayMs);
}

/** What the format previews (modules/markdown-renderer/formats/, preview/) call back into. */
const previewHost: PreviewHost = {
  rerender() {
    updateContent(true);
  },
  didRenderHtml(body) {
    attachPreviewInteractions();
    realignAfterRender();
    // Async diagram plugins (PlantUML, D2, compressed draw.io, …) finish rendering here; their
    // final size moves everything below them. When actively typing inside an uncached diagram,
    // coalesce rapid keystrokes briefly instead of spawning intermediate renders on every character.
    if (diagramHydrateTimer !== null) {
      clearTimeout(diagramHydrateTimer);
      diagramHydrateTimer = null;
    }
    const hasPending = body.querySelector('.markedit-diagram.is-pending') !== null;
    if (!lastUpdateWasForced && hasPending) {
      diagramHydrateTimer = setTimeout(() => {
        diagramHydrateTimer = null;
        void hydrateAndRealign(body);
      }, 180);
    } else {
      void hydrateAndRealign(body);
    }
    syncSlideDeck(body);
  },
  didLoadFrame(frameDocument) {
    // Links: same-document anchors scroll, others open outside the preview (open_link).
    frameDocument.addEventListener('click', event => handlePreviewLinkClick(event, frameDocument));
    frameDocument.addEventListener('copy', (event: ClipboardEvent) => {
      const source = selectedPreviewCopySource(frameDocument);
      if (source === null) {
        return;
      }
      event.preventDefault();
      void copyPreviewContent(source);
    }, true);
    attachFrameScrollSync(frameDocument);
    // Right-click inside the preview frame opens our custom menu (Copy/Copy All + Reload).
    attachPreviewFrameContextMenu();
    realignAfterRender();
  },
  didChangeLayout() {
    invalidateScrollAnchors();
    attachPreviewFrameContextMenu();
    realignAfterRender();
  },
};

/**
 * Clicking a link must never navigate the app's own page (or the preview frame) away from the
 * editor: in-page anchors scroll, everything else goes to the host, which opens web links in the
 * browser, documents in the app and nothing unsafe (src-tauri/src/links.rs).
 */
export function handlePreviewLinkClick(event: MouseEvent, owner: Document): void {
  const anchor = (event.target as Element | null)?.closest('a');
  if (anchor === null || anchor === undefined) {
    return;
  }
  const href = anchor.getAttribute('href') ?? '';
  // Links made by the preview itself (tabs, copy buttons, footnote back-links handle their own).
  if (event.defaultPrevented) {
    return;
  }
  event.preventDefault();

  if (href.startsWith('#')) {
    const id = decodeURIComponent(href.slice(1));
    const target = owner.getElementById(id) ?? Array.from(owner.querySelectorAll('[name]')).find(element => element.getAttribute('name') === id);
    target?.scrollIntoView({ block: 'start' });
    return;
  }
  if (href.trim() === '') {
    return;
  }

  const invoke = window.__TAURI_INTERNALS__?.invoke;
  if (invoke === undefined) {
    console.warn('[MarkEdit] Links open from the desktop app only:', href);
    return;
  }
  void openLink(invoke, href);
}

async function openLink(invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>, href: string): Promise<void> {
  try {
    await invoke('open_link', { href });
  } catch (error) {
    console.error('[MarkEdit] Failed to open link:', error);
  }
}

const delegatedPreviewBodies = new WeakSet<HTMLElement>();

function ensurePreviewDelegation(body: HTMLElement): void {
  if (delegatedPreviewBodies.has(body)) {
    return;
  }
  delegatedPreviewBodies.add(body);

  body.addEventListener('click', async event => {
    const target = event.target as Element | null;
    if (target === null) {
      return;
    }

    const checkbox = target.closest<HTMLInputElement>('.markedit-preview-task-checkbox');
    if (checkbox !== null && body.contains(checkbox)) {
      event.preventDefault();
      const lineAttr = checkbox.dataset.line;
      if (lineAttr === undefined) {
        return;
      }
      const line = parseInt(lineAttr, 10);
      const { from, to } = getEditorLineRange(line);
      const lineText = getEditorView()?.state.doc.sliceString(from, to) ?? '';
      const updated = toggleTaskMarker(lineText);
      if (updated !== null && updated !== lineText) {
        getEditorView()?.dispatch({ changes: { from, to, insert: updated } });
      }
      return;
    }

    const codeCopy = target.closest<HTMLButtonElement>('.markedit-preview-code-copy');
    if (codeCopy !== null && body.contains(codeCopy)) {
      const code = codeCopy.parentElement?.querySelector('code')?.textContent ?? '';
      await copyToClipboard(code, codeCopy, 'Copied!');
      return;
    }

    const toggleBtn = target.closest<HTMLButtonElement>('.markedit-mermaid-toggle');
    if (toggleBtn !== null && body.contains(toggleBtn)) {
      const container = toggleBtn.closest('.markedit-preview-mermaid');
      if (container !== null) {
        container.classList.toggle('is-source-visible');
        invalidateScrollAnchors();
      }
      return;
    }

    const diagramCopy = target.closest<HTMLButtonElement>('.markedit-diagram-copy');
    if (diagramCopy !== null && body.contains(diagramCopy)) {
      event.preventDefault();
      event.stopPropagation();
      const container = diagramCopy.closest('.markedit-preview-mermaid');
      const media = container?.querySelector('.markedit-mermaid-diagram img.markedit-diagram-image, .markedit-mermaid-diagram svg');
      if (media !== null && media !== undefined) {
        await copySinglePictureElement(media);
        flashButtonFeedback(diagramCopy, 'Copied!');
      }
      return;
    }

    const imageCopy = target.closest<HTMLButtonElement>('.markedit-preview-image-copy');
    if (imageCopy !== null && body.contains(imageCopy)) {
      event.preventDefault();
      event.stopPropagation();
      const frame = imageCopy.closest('.markedit-preview-image-frame');
      const media = frame?.querySelector('img.markedit-preview-image')
        ?? imageCopy.closest('.msm-diagram')?.querySelector('img.markedit-diagram-image, svg');
      if (media !== null && media !== undefined) {
        await copySinglePictureElement(media);
        flashButtonFeedback(imageCopy, 'Copied!');
      }
    }
  });

  body.addEventListener('dblclick', event => {
    const block = (event.target as Element | null)?.closest<HTMLElement>('.markedit-preview-block');
    if (block === null || block === undefined || !body.contains(block)) {
      return;
    }
    const lineAttr = block.dataset.line;
    if (lineAttr === undefined) {
      return;
    }
    const line = parseInt(lineAttr, 10);
    const pos = getEditorLineStart(line);
    getEditorView()?.dispatch({ selection: { anchor: pos } });
    getEditorView()?.focus();
  });
}

function attachPreviewInteractions(): void {
  const body = previewState.body;
  if (body === null) {
    return;
  }

  ensurePreviewDelegation(body);
  renderPreviewBookmarkBadges();

  // Hover Copy button on newly inserted images and standalone render-chunk diagrams.
  body.querySelectorAll<HTMLImageElement>('img.markedit-preview-image').forEach(image => {
    if (image.closest('.markedit-preview-diagram, .markedit-preview-image-frame') !== null) {
      return;
    }
    const frame = document.createElement('span');
    frame.className = 'markedit-preview-image-frame';
    image.replaceWith(frame);
    frame.appendChild(image);

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'markedit-preview-image-copy';
    button.textContent = 'Copy';
    button.title = 'Copy Image';
    frame.appendChild(button);
  });

  body.querySelectorAll<HTMLElement>('.msm-diagram').forEach(diagram => {
    if (diagram.querySelector('.markedit-preview-image-copy') !== null) {
      return;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'markedit-preview-image-copy';
    button.textContent = 'Copy';
    button.title = 'Copy Diagram Image';
    diagram.appendChild(button);
  });
}

/**
 * Toggles the task marker of a list item line. The click handler runs after the browser has
 * already flipped `checkbox.checked`, so the source text (not the DOM state) decides the result:
 * an open task (`[ ]`) becomes done, any other state (`[x]`, `[X]`, `[/]`, `[-]`) becomes open.
 */
export function toggleTaskMarker(lineText: string): string | null {
  const match = /^(\s*(?:>\s*)*(?:[-*+]|\d{1,9}[.)]|\(@[\w-]*\))[ \t]+)\[([ xX/-])\]/.exec(lineText);
  if (match === null) {
    return null;
  }

  const next = match[2] === ' ' ? 'x' : ' ';
  return `${match[1]}[${next}]${lineText.slice(match[0].length)}`;
}

function flashButtonFeedback(button: HTMLButtonElement, feedback: string): void {
  const original = button.dataset.originalLabel ?? button.textContent;
  if (button.dataset.originalLabel === undefined) {
    button.dataset.originalLabel = original;
  }
  button.textContent = feedback;
  button.classList.add('is-copied');
  setTimeout(() => {
    button.textContent = original;
    button.classList.remove('is-copied');
  }, 1200);
}

async function copyToClipboard(text: string, button: HTMLButtonElement, feedback: string): Promise<void> {
  await navigator.clipboard.writeText(text);
  flashButtonFeedback(button, feedback);
}

// ---------------------------------------------------------------------------------------------
// Scroll sync (split view), in both directions. See scrollSync.ts for the geometry.
// ---------------------------------------------------------------------------------------------

type ScrollSide = 'editor' | 'preview';

interface PreviewSurface {
  scroller: HTMLElement;
  root: HTMLElement;
  framed: boolean;
  /** Offset of an element from the top of the scrollable content. */
  offsetOf: (element: Element) => number;
}

const scrollSyncState: {
  anchors: ScrollAnchor[] | null;
  anchorsKey: string;
  anchorsTime: number;
  contentVersion: number;
  /** Last user input (wheel, click, key, touch) in each pane: the more recent one drives. */
  lastInput: Record<ScrollSide, number>;
  /** Positions this code set: the scroll events they cause are not user scrolling. */
  echo: Record<ScrollSide, { top: number; until: number } | null>;
} = {
  anchors: null,
  anchorsKey: '',
  anchorsTime: 0,
  contentVersion: 0,
  lastInput: { editor: 0, preview: 0 },
  echo: { editor: null, preview: null },
};

const ANCHOR_CACHE_MS = 1500;
const ECHO_MS = 1000;
/** After input in the preview, editor scroll adjustments (re-measuring) do not move it back. */

function now(): number {
  return Date.now();
}

let lastWheelEventTime = 0;

function isRecentWheelScroll(): boolean {
  return lastWheelEventTime > 0 && now() >= lastWheelEventTime && (now() - lastWheelEventTime < 500);
}

function isScrollSyncActive(): boolean {
  return previewState.syncScroll && previewState.mode === 'split' && previewState.body !== null && !isSyncPaused();
}

// ---------------------------------------------------------------------------------------------
// Sync pauses while the user edits or has a selection (in either pane), so the panes do not
// jump under the cursor or a drag selection. It resumes once there has been no edit and no
// selection for SYNC_RESUME_MS, and then re-aligns the panes.
// ---------------------------------------------------------------------------------------------

const SYNC_RESUME_MS = 1000;
/** While a selection exists, how often to check whether it was cleared. */
const SELECTION_POLL_MS = 250;

const syncPause: {
  until: number;
  selection: boolean;
  doc: unknown;
  timer: ReturnType<typeof setTimeout> | null;
} = {
  until: 0,
  selection: false,
  doc: null,
  timer: null,
};

/** Starts tracking edits from the current document without pausing (new document, mode change). */
function resetSyncPause(): void {
  lastWheelEventTime = 0;
  syncPause.until = 0;
  syncPause.selection = false;
  syncPause.doc = getEditorView()?.state.doc ?? null;
  scrollSyncState.lastInput = { editor: 0, preview: 0 };
  scrollSyncState.echo = { editor: null, preview: null };
  if (syncPause.timer !== null) {
    clearTimeout(syncPause.timer);
    syncPause.timer = null;
  }
}

function hasActiveSelection(): boolean {
  if (getEditorView()?.state.selection.ranges.some(range => !range.empty) === true) {
    return true;
  }

  const pane = previewState.pane;
  const selection = document.getSelection();
  if (pane !== null && selection !== null && !selection.isCollapsed && selection.anchorNode !== null && pane.contains(selection.anchorNode)) {
    return true;
  }

  const body = previewState.body;
  const frameSelection = body === null ? null : previewFrame(body)?.contentWindow?.getSelection() ?? null;
  return frameSelection !== null && !frameSelection.isCollapsed;
}

/** Notices edits: every change to the editor gives it a new document. */
function noteEditorEdits(): void {
  const doc = getEditorView()?.state.doc;
  if (doc === undefined || doc === syncPause.doc) {
    return;
  }
  const edited = syncPause.doc !== null;
  syncPause.doc = doc;
  if (edited) {
    pauseSync();
  }
}

function pauseSync(): void {
  syncPause.until = now() + SYNC_RESUME_MS;
  scheduleSyncResume();
}

function isSyncPaused(): boolean {
  if (isRecentWheelScroll()) {
    return false;
  }
  noteEditorEdits();
  if (hasActiveSelection()) {
    if (!syncPause.selection) {
      syncPause.selection = true;
      scheduleSyncResume();
    }
    return true;
  }
  if (syncPause.selection) {
    // The selection was just cleared: wait the full quiet period from now.
    syncPause.selection = false;
    pauseSync();
    return true;
  }
  return now() < syncPause.until;
}

function scheduleSyncResume(): void {
  if (syncPause.timer !== null) {
    clearTimeout(syncPause.timer);
  }
  const delay = syncPause.selection ? SELECTION_POLL_MS : Math.max(0, syncPause.until - now()) + 20;
  syncPause.timer = setTimeout(() => {
    syncPause.timer = null;
    if (previewState.mode !== 'split') {
      return;
    }
    if (isSyncPaused()) {
      // Still selecting, or edited again: keep checking (replaces any check scheduled meanwhile).
      scheduleSyncResume();
      return;
    }
    realignAfterRender();
  }, delay);
}

/** Selection changes in the page or the preview frame update the pause right away. */
function handleSelectionChange(): void {
  if (previewState.mode === 'split') {
    isSyncPaused();
  }
}

function previewSurface(): PreviewSurface | null {
  const body = previewState.body;
  if (body === null) {
    return null;
  }

  const frame = previewFrame(body);
  if (frame !== null) {
    const frameDocument = frame.contentDocument;
    const scroller = frameDocument?.scrollingElement as HTMLElement | null | undefined;
    if (frameDocument === null || scroller === null || scroller === undefined) {
      return null;
    }
    return {
      scroller,
      root: frameDocument.body,
      framed: true,
      offsetOf: element => element.getBoundingClientRect().top + scroller.scrollTop,
    };
  }

  return {
    scroller: body,
    root: body,
    framed: false,
    offsetOf: element => element.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop,
  };
}

function isRendered(element: Element): boolean {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}

/** Forget measured preview positions (content re-rendered). */
function invalidateScrollAnchors(): void {
  scrollSyncState.contentVersion += 1;
  scrollSyncState.anchors = null;
}

/**
 * Anchors of the preview, cached while its size and content stay the same. Late layout changes
 * (images, diagrams, tabs, details) change the content height or width, which rebuilds them.
 */
function previewAnchors(surface: PreviewSurface, totalLines: number): ScrollAnchor[] {
  const { scroller, root } = surface;
  const key = `${scrollSyncState.contentVersion}:${totalLines}:${scroller.scrollHeight}:${scroller.clientWidth}:${surface.framed ? 1 : 0}`;
  if (scrollSyncState.anchors !== null && scrollSyncState.anchorsKey === key && now() - scrollSyncState.anchorsTime < ANCHOR_CACHE_MS) {
    return scrollSyncState.anchors;
  }

  const allRaw: ScrollAnchor[] = [];
  const headingRaw: ScrollAnchor[] = [];
  root.querySelectorAll<HTMLElement>('[data-line]').forEach(element => {
    const line = parseInt(element.dataset.line ?? '', 10);
    if (Number.isNaN(line) || !isRendered(element)) {
      return;
    }
    const isHeading = /^H[1-6]$/.test(element.tagName) || element.querySelector('h1, h2, h3, h4, h5, h6') !== null;
    const anchor = { line, top: surface.offsetOf(element) };
    allRaw.push(anchor);
    if (isHeading) {
      headingRaw.push(anchor);
    }
  });

  // Retain all block anchors (headings, paragraphs, lists, code) for continuous,
  // smooth, and accurate scrolling; fall back to headings or text matching if needed.
  const raw: ScrollAnchor[] = allRaw.length > 0 ? allRaw : headingRaw;

  // No line attributes (e.g. markdown-it in a frame): match headings by text instead.
  if (raw.length === 0) {
    const headings = Array.from(root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')).filter(isRendered);
    const lines = matchHeadings(headings.map(heading => heading.textContent), sourceHeadings(getEditorText()));
    headings.forEach((heading, index) => {
      const line = lines.at(index);
      if (line !== null && line !== undefined) {
        raw.push({ line, top: surface.offsetOf(heading) });
      }
    });
  }

  scrollSyncState.anchors = buildAnchors(raw, totalLines, scroller.scrollHeight);
  scrollSyncState.anchorsKey = key;
  scrollSyncState.anchorsTime = now();
  return scrollSyncState.anchors;
}

/** Offset of the editor's document inside its scroller (content padding, top panels). */
function editorDocumentOffset(editor: typeof window.editor): number {
  const scroller = editor.scrollDOM;
  const scrollerRect = scroller.getBoundingClientRect();
  if (scrollerRect.height <= 0 && scrollerRect.width <= 0) {
    return 0;
  }
  const offset = editor.documentTop - scrollerRect.top + scroller.scrollTop;
  return Number.isFinite(offset) ? Math.max(0, offset) : 0;
}

/** Fractional 0-based source line at a content offset of the editor scroller. */
function editorLineAtOffset(editor: typeof window.editor, offset: number): number {
  const doc = editor.state.doc;
  const height = offset - editorDocumentOffset(editor);
  if (height <= 0) {
    return 0;
  }

  const block = editor.lineBlockAtHeight(height);
  if (block.height <= 0) {
    // No layout (e.g. hidden): fall back to the share of the content height.
    const scroller = editor.scrollDOM;
    return doc.lines * Math.min(1, offset / Math.max(1, scroller.scrollHeight));
  }
  if (height >= block.top + block.height && block.to >= doc.length) {
    return doc.lines;
  }

  const first = doc.lineAt(block.from).number - 1;
  const last = doc.lineAt(block.to).number - 1;
  const fraction = Math.max(0, Math.min(1, (height - block.top) / block.height));
  return first + fraction * (last - first + 1);
}

/** Content offset of the editor scroller at a fractional 0-based source line. */
function editorOffsetAtLine(editor: typeof window.editor, line: number): number {
  const doc = editor.state.doc;
  const base = editorDocumentOffset(editor);
  if (line >= doc.lines) {
    const lastBlock = editor.lineBlockAt(doc.length);
    return base + lastBlock.top + lastBlock.height;
  }

  const index = Math.max(0, Math.floor(line));
  const docLine = doc.line(index + 1);
  const block = editor.lineBlockAt(docLine.from);
  if (block.height <= 0) {
    // No layout: the same share of the content height as editorLineAtOffset.
    return editor.scrollDOM.scrollHeight * Math.max(0, line) / Math.max(1, doc.lines);
  }
  const first = doc.lineAt(block.from).number - 1;
  const span = doc.lineAt(block.to).number - first;
  const fraction = (line - first) / Math.max(1, span);
  return base + block.top + Math.max(0, Math.min(1, fraction)) * block.height;
}

/** Scrolls `element` and remembers the position, so its scroll event is not taken as user input. */
function setSyncedScrollTop(side: ScrollSide, element: HTMLElement, top: number): void {
  const before = element.scrollTop;
  if (Math.abs(before - top) < 0.5) {
    return;
  }
  element.scrollTop = top;
  const after = element.scrollTop;
  if (Math.abs(after - before) >= 0.5) {
    scrollSyncState.echo[side] = { top: after, until: now() + ECHO_MS };
  }
}

/** Whether a scroll event is the result of `setSyncedScrollTop`. */
function isScrollEcho(side: ScrollSide, top: number): boolean {
  const echo = scrollSyncState.echo[side];
  if (echo === null) {
    return false;
  }
  if (now() > echo.until) {
    scrollSyncState.echo[side] = null;
    return false;
  }
  if (Math.abs(top - echo.top) <= 2) {
    scrollSyncState.echo[side] = null;
    return true;
  }
  return false;
}

const PREVIEW_FIND_HIGHLIGHT = 'markedit-preview-find';

type HighlightConstructor = new (...ranges: AbstractRange[]) => unknown;
type CssWithHighlights = { highlights?: { set: (name: string, h: unknown) => void; delete: (name: string) => void } };

function previewHighlightsFor(doc: Document): CssWithHighlights['highlights'] | undefined {
  const win = doc.defaultView as ({ CSS?: CssWithHighlights } | null);
  return win?.CSS?.highlights;
}

function clearPreviewSearchHighlight(): void {
  const doc = previewState.body === null ? document : previewFrame(previewState.body)?.contentDocument ?? document;
  previewHighlightsFor(doc)?.delete(PREVIEW_FIND_HIGHLIGHT);
}

function findBlockForLine(root: HTMLElement, line: number): { block: HTMLElement; startLine: number; endLine: number } {
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('[data-line]'));
  let bestIndex = -1;
  let bestLine = -1;
  for (let i = 0; i < blocks.length; i += 1) {
    const raw = blocks[i].getAttribute('data-line');
    if (raw === null) {
      continue;
    }
    const blockLine = Number(raw);
    if (Number.isFinite(blockLine) && blockLine <= line && blockLine >= bestLine) {
      bestLine = blockLine;
      bestIndex = i;
    }
  }
  if (bestIndex === -1) {
    return { block: root, startLine: 0, endLine: Number.MAX_SAFE_INTEGER };
  }
  const nextLine = bestIndex + 1 < blocks.length
    ? Number(blocks[bestIndex + 1].getAttribute('data-line') ?? Number.MAX_SAFE_INTEGER)
    : Number.MAX_SAFE_INTEGER;
  return {
    block: blocks[bestIndex],
    startLine: bestLine,
    endLine: Number.isFinite(nextLine) ? nextLine : Number.MAX_SAFE_INTEGER,
  };
}

function createTextMatchRange(block: HTMLElement, queryText: string, ratio: number): Range | null {
  if (queryText.length === 0) {
    return null;
  }
  const doc = block.ownerDocument;
  const walker = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (parent === null) {
        return NodeFilter.FILTER_REJECT;
      }
      if (parent.closest('.markedit-preview-code-copy, .markedit-preview-code-lang, .markedit-diagram-actions') !== null) {
        return NodeFilter.FILTER_REJECT;
      }
      const mermaidSource = parent.closest('.markedit-mermaid-source');
      if (mermaidSource !== null && mermaidSource.closest('.is-source-visible') === null) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const segments: { node: Text; start: number; end: number }[] = [];
  let joined = '';
  let current = walker.nextNode();
  while (current !== null) {
    const textNode = current as Text;
    const len = textNode.data.length;
    if (len > 0) {
      segments.push({ node: textNode, start: joined.length, end: joined.length + len });
      joined += textNode.data;
    }
    current = walker.nextNode();
  }
  if (joined.length === 0) {
    return null;
  }

  const hits: number[] = [];
  let searchFrom = 0;
  while (searchFrom <= joined.length - queryText.length) {
    const idx = joined.indexOf(queryText, searchFrom);
    if (idx === -1) {
      break;
    }
    hits.push(idx);
    searchFrom = idx + Math.max(1, queryText.length);
  }
  if (hits.length === 0) {
    const lowerJoined = joined.toLowerCase();
    const lowerQuery = queryText.toLowerCase();
    searchFrom = 0;
    while (searchFrom <= lowerJoined.length - lowerQuery.length) {
      const idx = lowerJoined.indexOf(lowerQuery, searchFrom);
      if (idx === -1) {
        break;
      }
      hits.push(idx);
      searchFrom = idx + Math.max(1, lowerQuery.length);
    }
  }
  if (hits.length === 0) {
    return null;
  }

  const targetOffset = Math.max(0, Math.min(1, ratio)) * joined.length;
  let bestStart = hits[0];
  let bestDist = Math.abs(bestStart - targetOffset);
  for (let i = 1; i < hits.length; i += 1) {
    const dist = Math.abs(hits[i] - targetOffset);
    if (dist < bestDist) {
      bestDist = dist;
      bestStart = hits[i];
    }
  }
  const bestEnd = bestStart + queryText.length;

  const startSeg = segments.find(seg => bestStart >= seg.start && bestStart < seg.end);
  const endSeg = segments.find(seg => bestEnd > seg.start && bestEnd <= seg.end);
  if (startSeg === undefined || endSeg === undefined) {
    return null;
  }

  const range = doc.createRange();
  range.setStart(startSeg.node, bestStart - startSeg.start);
  range.setEnd(endSeg.node, bestEnd - endSeg.start);
  return range;
}

/**
 * Scrolls (and highlights when supported) the rendered preview pane so the active Find match at
 * `[from, to]` is brought into view in both Split Preview and Markdown View modes.
 */
export function revealSearchMatchInPreview(from: number, _to: number, matchedText: string): void {
  if (previewState.body === null || !hasPreviewPane(previewState.mode)) {
    return;
  }
  const editor = getEditorView();
  const surface = previewSurface();
  if (editor === undefined || surface === null) {
    return;
  }

  const doc = editor.state.doc;
  const clampedFrom = Math.max(0, Math.min(from, doc.length));
  const line = doc.lineAt(clampedFrom).number - 1;
  scrollSyncState.lastInput.editor = now();

  const { block, startLine, endLine } = findBlockForLine(surface.root, line);
  const startOffset = doc.line(Math.min(Math.max(1, startLine + 1), doc.lines)).from;
  const endOffset = endLine >= doc.lines
    ? doc.length
    : doc.line(Math.min(Math.max(1, endLine + 1), doc.lines)).from;
  const ratio = (clampedFrom - startOffset) / Math.max(1, endOffset - startOffset);

  const matchRange = createTextMatchRange(block, matchedText, ratio);
  const highlights = previewHighlightsFor(surface.root.ownerDocument);
  const HighlightCtor = (surface.root.ownerDocument.defaultView as ({ Highlight?: HighlightConstructor } | null))?.Highlight;
  if (highlights !== undefined && HighlightCtor !== undefined) {
    if (matchRange !== null) {
      highlights.set(PREVIEW_FIND_HIGHLIGHT, new HighlightCtor(matchRange));
    } else {
      highlights.delete(PREVIEW_FIND_HIGHLIGHT);
    }
  }

  const scroller = surface.scroller;
  let targetY: number | null = null;
  if (matchRange !== null && typeof matchRange.getBoundingClientRect === 'function') {
    const rect = matchRange.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) {
      const baseTop = surface.framed ? 0 : scroller.getBoundingClientRect().top;
      targetY = scroller.scrollTop + (rect.top - baseTop) - Math.max(0, (scroller.clientHeight - rect.height) / 2);
    }
  }
  if (targetY === null) {
    const lineOffset = lineToOffset(previewAnchors(surface, doc.lines), line);
    targetY = lineOffset - Math.max(0, (scroller.clientHeight - 24) / 2);
  }
  setSyncedScrollTop('preview', scroller, Math.max(0, targetY));
}

registerBuiltinPreviewSearch({
  revealMatch: revealSearchMatchInPreview,
  clearMatches: clearPreviewSearchHighlight,
});

/** Editor → preview: shows the part of the preview that matches the editor's viewport. */
export function syncScroll(): void {
  if (!isScrollSyncActive()) {
    return;
  }

  const editor = getEditorView();
  const surface = previewSurface();
  if (editor === undefined || surface === null) {
    return;
  }

  // Top alignment
  if (editor.scrollDOM.scrollTop <= 0) {
    setSyncedScrollTop('preview', surface.scroller, 0);
    return;
  }

  // Bottom alignment: snap both panes to their end together.
  const editorRange = editor.scrollDOM.scrollHeight - editor.scrollDOM.clientHeight;
  if (editorRange > 0 && editor.scrollDOM.scrollTop >= editorRange - 1) {
    setSyncedScrollTop('preview', surface.scroller, surface.scroller.scrollHeight);
    return;
  }

  const line = editorLineAtOffset(editor, editor.scrollDOM.scrollTop + editorDocumentOffset(editor));
  const offset = lineToOffset(previewAnchors(surface, editor.state.doc.lines), line);
  setSyncedScrollTop('preview', surface.scroller, offset);
}

/** Preview → editor: scrolls the editor to the source of what the preview shows. */
export function syncEditorScroll(): void {
  if (!isScrollSyncActive()) {
    return;
  }

  const editor = getEditorView();
  const surface = previewSurface();
  if (editor === undefined || surface === null) {
    return;
  }

  // Top alignment
  if (surface.scroller.scrollTop <= 0) {
    setSyncedScrollTop('editor', editor.scrollDOM, 0);
    return;
  }

  const previewRange = surface.scroller.scrollHeight - surface.scroller.clientHeight;
  if (previewRange > 0 && surface.scroller.scrollTop >= previewRange - 1) {
    setSyncedScrollTop('editor', editor.scrollDOM, editor.scrollDOM.scrollHeight);
    return;
  }

  const line = offsetToLine(previewAnchors(surface, editor.state.doc.lines), surface.scroller.scrollTop);
  const offset = editorOffsetAtLine(editor, line);
  setSyncedScrollTop('editor', editor.scrollDOM, Math.max(0, offset - editorDocumentOffset(editor)));
}

let lastKnownCenterLine: number | null = null;

function rememberCenterLine(line: number): void {
  if (Number.isFinite(line) && line >= 0) {
    lastKnownCenterLine = line;
  }
}

/** Captures the fractional 0-based source line currently at the vertical center of the active viewport. */
export function captureViewportCenterLine(): number {
  const editor = getEditorView();
  const totalLines = editor?.state.doc.lines ?? 1;

  if (previewState.mode === 'preview') {
    const surface = previewSurface();
    if (surface !== null && surface.scroller.clientHeight > 0 && surface.scroller.scrollHeight > 0) {
      const centerY = surface.scroller.scrollTop + surface.scroller.clientHeight / 2;
      const line = offsetToLine(previewAnchors(surface, totalLines), centerY);
      rememberCenterLine(line);
      return line;
    }
  } else if (editor !== undefined && editor.scrollDOM.clientHeight > 0 && editor.scrollDOM.scrollHeight > 0) {
    const centerY = editor.scrollDOM.scrollTop + editor.scrollDOM.clientHeight / 2;
    const line = editorLineAtOffset(editor, centerY);
    rememberCenterLine(line);
    return line;
  }

  return lastKnownCenterLine ?? 0;
}

/**
 * Scrolls the editor viewport to `line` (0-based), aligning it to the top (`'start'`) or
 * vertical center (`'center'`). Runs a 2-frame correction pass so Hybrid View widgets and
 * newly measured off-screen blocks settle dead-on the target line.
 */
export function scrollEditorToLine(
  line: number,
  align: 'start' | 'center' = 'start',
  options: { select?: boolean; focus?: boolean } = {},
): boolean {
  const editor = getEditorView();
  if (editor === undefined) {
    return false;
  }

  const doc = editor.state.doc;
  const clampedLine = Math.max(0, Math.min(line, Math.max(0, doc.lines - 1)));
  const lineNumber = Math.max(1, Math.min(Math.floor(clampedLine) + 1, doc.lines));
  const pos = doc.line(lineNumber).from;

  if (options.select === true) {
    editor.dispatch({ selection: { anchor: pos } });
  }

  const applyScroll = () => {
    const currentEditor = getEditorView();
    if (currentEditor === undefined) return;
    const scroller = currentEditor.scrollDOM;
    const offset = editorOffsetAtLine(currentEditor, clampedLine);
    const targetTop = align === 'center'
      ? Math.max(0, offset - scroller.clientHeight / 2)
      : Math.max(0, offset - 12);
    setSyncedScrollTop('editor', scroller, targetTop);
  };

  applyScroll();
  if (typeof editor.requestMeasure === 'function') {
    editor.requestMeasure();
  }
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      applyScroll();
      requestAnimationFrame(() => {
        applyScroll();
      });
    });
  }

  if (options.focus === true) {
    editor.contentDOM.focus({ preventScroll: true });
  }

  rememberCenterLine(clampedLine);
  return true;
}

/**
 * Scrolls the preview viewport directly to `line` (0-based) without using `element.scrollIntoView()`
 * (avoiding outer WKWebView scroll bleed and Split View scroll-sync fights).
 */
export function scrollPreviewToLine(
  line: number,
  align: 'start' | 'center' = 'start',
): boolean {
  const surface = previewSurface();
  const editor = getEditorView();
  if (surface === null) {
    return false;
  }

  const totalLines = editor?.state.doc.lines ?? 1;
  const clampedLine = Math.max(0, Math.min(line, Math.max(0, totalLines - 1)));
  let elementTop: number | null = null;

  if (align === 'start' && Number.isInteger(clampedLine)) {
    const headingSelector = [1, 2, 3, 4, 5, 6]
      .map(level => `h${level}[data-line="${clampedLine}"]`)
      .join(', ');
    const exactEl = surface.root.querySelector<HTMLElement>(headingSelector)
      ?? surface.root.querySelector<HTMLElement>(`[data-line="${clampedLine}"]`);
    if (exactEl !== null && isRendered(exactEl)) {
      elementTop = surface.offsetOf(exactEl);
    }
  }

  if (elementTop === null) {
    elementTop = lineToOffset(previewAnchors(surface, totalLines), clampedLine);
  }

  const targetTop = align === 'center'
    ? Math.max(0, elementTop - surface.scroller.clientHeight / 2)
    : Math.max(0, elementTop - 12);
  setSyncedScrollTop('preview', surface.scroller, targetTop);
  rememberCenterLine(clampedLine);
  return true;
}

function handleEditorScroll(): void {
  const editor = getEditorView();
  const scroller = editor?.scrollDOM;
  if (editor === undefined || scroller === undefined || isScrollEcho('editor', scroller.scrollTop)) {
    return;
  }

  if (scroller.clientHeight > 0 && scroller.scrollHeight > 0) {
    rememberCenterLine(editorLineAtOffset(editor, scroller.scrollTop + scroller.clientHeight / 2));
  }

  // If the user recently scrolled in the preview pane, don't let editor scroll events fight back
  const { editor: editorInput, preview: previewInput } = scrollSyncState.lastInput;
  if (previewInput > editorInput && (now() - previewInput) < 400) {
    return;
  }

  syncScroll();
}

function previewHasFocus(): boolean {
  const pane = previewState.pane;
  const active = document.activeElement;
  if (pane !== null && active !== null && pane.contains(active)) {
    return true;
  }
  const body = previewState.body;
  const frame = body === null ? null : previewFrame(body);
  try {
    return frame?.contentDocument?.hasFocus() === true;
  } catch {
    return false;
  }
}

function handlePreviewScroll(): void {
  const surface = previewSurface();
  if (surface === null || isScrollEcho('preview', surface.scroller.scrollTop)) {
    return;
  }

  const editor = getEditorView();
  if (editor !== undefined && surface.scroller.clientHeight > 0 && surface.scroller.scrollHeight > 0) {
    const centerY = surface.scroller.scrollTop + surface.scroller.clientHeight / 2;
    rememberCenterLine(offsetToLine(previewAnchors(surface, editor.state.doc.lines), centerY));
  }

  // Keyboard scrolling (PageDown/PageUp/Space) does not always emit a key event we see,
  // especially inside the preview frame on Windows. The focused preview owning the scroll is
  // enough evidence that the user, not a re-render, moved it.
  if (previewHasFocus()) {
    scrollSyncState.lastInput.preview = now();
  }

  // Only scrolling the user started in the preview moves the editor (not re-rendering).
  const { editor: editorInput, preview: previewInput } = scrollSyncState.lastInput;
  if (previewInput <= editorInput) {
    return;
  }

  syncEditorScroll();
}

function isPreviewScrollKey(event: Event): boolean {
  if (event.type !== 'keydown') {
    return false;
  }
  const key = (event as KeyboardEvent).key;
  return key === 'PageUp' || key === 'PageDown' || key === 'Home' || key === 'End'
    || key === 'ArrowUp' || key === 'ArrowDown' || key === ' ';
}

function notePreviewInput(event?: Event): void {
  scrollSyncState.lastInput.preview = now();
  if (event?.type === 'wheel' || (event !== undefined && isPreviewScrollKey(event))) {
    lastWheelEventTime = now();
    syncPause.until = 0;
  }
}

function noteInput(event: Event): void {
  const target = event.target;
  const pane = previewState.pane;
  if (pane !== null && target instanceof Node && pane.contains(target)) {
    notePreviewInput(event);
  } else if (event.type === 'keydown' && previewHasFocus()) {
    notePreviewInput(event);
  } else {
    const editorDom = getEditorView()?.dom;
    if (editorDom !== undefined && target instanceof Node && editorDom.contains(target)) {
      scrollSyncState.lastInput.editor = now();
    } else if (event.type === 'wheel') {
      scrollSyncState.lastInput.editor = now();
    }
  }

  if (event.type === 'wheel') {
    lastWheelEventTime = now();
    syncPause.until = 0;
  }
}

const inputEvents = ['wheel', 'mousedown', 'touchstart', 'keydown'] as const;

/** Tracks input in the frame of a self-styled document (its events do not reach the page). */
function attachFrameScrollSync(frameDocument: Document): void {
  frameDocument.addEventListener('scroll', handlePreviewScroll, { passive: true });
  frameDocument.addEventListener('selectionchange', handleSelectionChange);
  for (const name of inputEvents) {
    frameDocument.addEventListener(name, event => notePreviewInput(event), { capture: true, passive: true });
  }
}

async function hydrateExecutableChunks(root: ParentNode): Promise<void> {
  const pending = Array.from(root.querySelectorAll<HTMLElement>('.msm-chunk-output.is-pending:not([data-hydrating])'));
  if (pending.length === 0) {
    return;
  }

  const invoke = (window as unknown as { __TAURI_INTERNALS__?: { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> } }).__TAURI_INTERNALS__?.invoke;
  const docPath = getDocumentPath();

  await Promise.all(pending.map(async element => {
    element.dataset.hydrating = 'true';
    const lang = element.dataset.chunkLang ?? '';
    const label = element.dataset.chunkLabel;
    const useCache = element.dataset.chunkCache !== 'false';
    const code = element.querySelector('.msm-chunk-source')?.textContent ?? '';
    const status = element.querySelector('.msm-chunk-status');

    if (!codeExecutionEnabled) {
      if (status !== null) {
        status.textContent = 'Code execution is disabled. Enable "Execute Code Chunks" in Settings → Preview.';
      }
      return;
    }

    if (invoke === undefined) {
      if (status !== null) {
        status.textContent = `Running "${lang}" chunks requires the desktop app.`;
      }
      return;
    }

    try {
      const result = String(await invoke('execute_code_chunk', {
        lang,
        code,
        label: label ?? null,
        useCache,
        documentPath: docPath,
      }));
      if (useCache) {
        setCachedChunkOutput(lang, code, result, label, docPath);
      }
      const pre = document.createElement('pre');
      pre.className = 'msm-output';
      const codeEl = document.createElement('code');
      codeEl.textContent = result;
      pre.appendChild(codeEl);
      element.replaceChildren(pre);
      element.classList.remove('is-pending');
      element.classList.add('is-executed');
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (status !== null) {
        status.textContent = msg.replace(/^disabled:\s*/, '');
        status.classList.add('is-error');
      }
      element.classList.remove('is-pending');
      element.classList.add('is-error');
    }
  }));
}

async function hydrateAndRealign(body: HTMLElement): Promise<void> {
  await Promise.all([
    hydrateDiagrams(body, {
      viewportRoot: previewState.pane,
      rootMargin: '600px 0px',
      onHydrated: () => {
        realignAfterRender();
        syncSlideDeck(body);
      },
    }),
    hydrateExecutableChunks(body),
  ]);
  realignAfterRender();
  syncSlideDeck(body);
}

let slidePreviewEnabled = false;
let slideDeckController: SlideDeckController | null = null;

function syncSlideDeck(body: HTMLElement | null): void {
  if (!slidePreviewEnabled || body === null) {
    return;
  }
  const pane = previewState.pane;
  if (pane === null) {
    return;
  }
  if (slideDeckController?.element.isConnected !== true) {
    slideDeckController = createSlideDeckOverlay(pane, () => {
      setSlidePreviewActive(false);
    });
  }
  slideDeckController.updateFromPreviewBody(body);
}

export function isSlidePreviewActive(): boolean {
  return slidePreviewEnabled;
}

export function setSlidePreviewActive(enabled: boolean): void {
  slidePreviewEnabled = enabled;
  if (enabled) {
    if (!hasPreviewPane(previewState.mode)) {
      setMarkdownPreviewMode('preview');
    } else {
      syncSlideDeck(previewState.body);
    }
    if (previewState.body !== null) {
      const body = previewState.body;
      void (async () => {
        await hydrateDiagrams(body);
        syncSlideDeck(body);
      })();
    }
    slideDeckController?.element.focus();
  } else {
    slideDeckController?.dispose();
    slideDeckController = null;
  }
  void (async () => {
    try {
      await window.__TAURI_INTERNALS__?.invoke('slide_preview_state_changed', { enabled });
    } catch {
      // Ignore outside Tauri desktop runtime.
    }
  })();
}

export function toggleSlidePreview(): void {
  setSlidePreviewActive(!slidePreviewEnabled);
}

/** Re-aligns the preview after it was re-rendered, unless the user is scrolling it. */
function realignAfterRender(): void {
  invalidateScrollAnchors();
  if (!isScrollSyncActive()) {
    return;
  }
  const { editor: editorInput, preview: previewInput } = scrollSyncState.lastInput;
  if (previewInput > editorInput) {
    syncEditorScroll();
  } else {
    syncScroll();
  }
}

function createPreviewPane(): HTMLElement {
  const existingPane = previewState.pane;
  if (existingPane?.isConnected === true) {
    return existingPane;
  }

  previewState.pane = null;
  previewState.body = null;

  const pane = createElement('div', 'markedit-markdown-preview-pane');
  pane.tabIndex = -1;
  const mainArea = document.getElementById('markedit-main-area');
  if (mainArea !== null) {
    mainArea.appendChild(pane);
  } else {
    document.body.appendChild(pane);
  }

  const body = createElement('div', 'markedit-preview-body', pane);
  body.tabIndex = -1;
  body.addEventListener('scroll', handlePreviewScroll, { passive: true });
  body.addEventListener('click', event => handlePreviewLinkClick(event, document));
  attachOverlayScrollIndicator(body);
  previewState.body = body;

  previewState.pane = pane;
  return pane;
}

function ensureResizer(): HTMLElement | null {
  const existing = document.querySelector('.markedit-preview-resizer') as HTMLElement | null;
  if (existing !== null) {
    return existing;
  }

  const editor = getEditorContainer();
  if (editor === null) {
    return null;
  }

  const resizer = createElement('div', 'markedit-preview-resizer');
  const mainArea = document.getElementById('markedit-main-area');
  if (mainArea !== null) {
    mainArea.appendChild(resizer);
  } else {
    document.body.appendChild(resizer);
  }

  resizer.addEventListener('mousedown', event => {
    previewState.isDragging = true;
    event.preventDefault();
  });

  resizer.addEventListener('touchstart', event => {
    if (event.touches.length > 0) {
      previewState.isDragging = true;
      event.preventDefault();
    }
  }, { passive: false });

  return resizer;
}

function removeResizer(): void {
  document.querySelector('.markedit-preview-resizer')?.remove();
}

function getEditorContainer(): HTMLElement | null {
  if (editorContainer === null) {
    editorContainer = document.getElementById('editor');
  }

  return editorContainer;
}

function applyLayout(): void {
  const body = document.body;
  const editor = getEditorContainer();
  const wasSplit = body.classList.contains('markedit-mode-split');
  const wasPreviewOnly = body.classList.contains('markedit-mode-preview') || editor?.style.display === 'none';

  body.classList.remove('markedit-mode-hybrid', 'markedit-mode-split', 'markedit-mode-preview');
  removeResizer();

  const requestEditorMeasure = () => {
    const view = getEditorView();
    if (view !== undefined) {
      view.requestMeasure();
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
          getEditorView()?.requestMeasure();
        });
      }
    }
  };

  if (!hasPreviewPane(previewState.mode)) {
    if (isEditorLivePreview()) {
      body.classList.add('markedit-mode-hybrid');
    }
    if (editor !== null) {
      editor.style.width = '';
      editor.style.display = '';
    }

    if (previewState.pane !== null) {
      previewState.pane.style.display = 'none';
    }

    if (wasSplit) {
      reconfigureLivePreviewForDocument();
    }
    if (wasPreviewOnly) {
      requestEditorMeasure();
    }

    return;
  }

  createPreviewPane();
  if (previewState.pane !== null) {
    previewState.pane.style.display = '';
    if (previewState.mode === 'preview') {
      previewState.pane.style.left = '';
      previewState.pane.style.width = '';
    } else {
      previewState.pane.style.left = '';
      previewState.pane.style.width = `${(1 - previewState.splitRatio) * 100}%`;
    }
  }

  body.classList.add(previewState.mode === 'split' ? 'markedit-mode-split' : 'markedit-mode-preview');

  if (wasSplit !== (previewState.mode === 'split')) {
    reconfigureLivePreviewForDocument();
  }

  if (previewState.mode === 'split') {
    const resizer = ensureResizer();
    if (editor !== null) {
      editor.style.width = `${previewState.splitRatio * 100}%`;
      editor.style.display = '';
    }
    if (resizer !== null) {
      resizer.style.left = `${previewState.splitRatio * 100}%`;
    }
    if (wasPreviewOnly) {
      requestEditorMeasure();
    }
  } else if (editor !== null) {
    editor.style.width = '';
    editor.style.display = 'none';
  }

  syncEditorStyles();
  updateContent(true);
}

function handleEditorInputForPreview(): void {
  if (!hasPreviewPane(previewState.mode)) {
    return;
  }
  noteEditorEdits();
  updateContent();
}

function handleWindowFocusForPreview(): void {
  if (!hasPreviewPane(previewState.mode)) {
    return;
  }
  updateContent(true);
}

function startLiveSync(): void {
  const editor = getEditorView();
  if (editor === undefined) {
    return;
  }

  editor.scrollDOM.removeEventListener('scroll', handleEditorScroll);
  editor.scrollDOM.addEventListener('scroll', handleEditorScroll, { passive: true });
  resetSyncPause();

  const target = editor.dom;
  // Reliable update trigger: CodeMirror input/keyup events fire on every edit,
  // including IME composition commits, where MutationObserver can miss changes.
  target.removeEventListener('input', handleEditorInputForPreview);
  target.removeEventListener('keyup', handleEditorInputForPreview);
  target.addEventListener('input', handleEditorInputForPreview);
  target.addEventListener('keyup', handleEditorInputForPreview);
  window.removeEventListener('focus', handleWindowFocusForPreview);
  window.addEventListener('focus', handleWindowFocusForPreview);

  // Fallback: poll the editor document so preview updates even if DOM input
  // events are swallowed by CodeMirror or the IME.
  let lastDoc = getEditorView()?.state.doc ?? null;
  const tick = () => {
    if (!hasPreviewPane(previewState.mode)) {
      liveSyncRaf = null;
      return;
    }
    const doc = getEditorView()?.state.doc ?? null;
    if (doc !== null && doc !== lastDoc) {
      lastDoc = doc;
      handleEditorInputForPreview();
    }
    attachPreviewFrameContextMenu();
    liveSyncRaf = requestAnimationFrame(tick);
  };
  liveSyncRaf = requestAnimationFrame(tick);

  if (mutationObserver === null) {
    mutationObserver = new MutationObserver(() => {
      if (hasPreviewPane(previewState.mode)) {
        noteEditorEdits();
        updateContent();
      }
    });
    mutationObserver.observe(target, { childList: true, subtree: true, characterData: true });
  }
}

function stopLiveSync(): void {
  if (previewState.updateTimeout !== null) {
    clearTimeout(previewState.updateTimeout);
    previewState.updateTimeout = null;
  }
  if (diagramHydrateTimer !== null) {
    clearTimeout(diagramHydrateTimer);
    diagramHydrateTimer = null;
  }
  const editor = getEditorView();
  editor?.scrollDOM.removeEventListener('scroll', handleEditorScroll);
  editor?.dom.removeEventListener('input', handleEditorInputForPreview);
  editor?.dom.removeEventListener('keyup', handleEditorInputForPreview);
  window.removeEventListener('focus', handleWindowFocusForPreview);
  if (liveSyncRaf !== null) {
    cancelAnimationFrame(liveSyncRaf);
    liveSyncRaf = null;
  }
  mutationObserver?.disconnect();
  mutationObserver = null;
}

function assetFileName(value: string): string {
  try {
    const url = new URL(value, window.location.href);
    const name = url.pathname.split('/').pop() ?? '';
    return decodeURIComponent(name).toLowerCase();
  } catch {
    const name = value.split(/[\\/]/).pop() ?? '';
    try {
      return decodeURIComponent(name).toLowerCase();
    } catch {
      return name.toLowerCase();
    }
  }
}

/** Whether an image currently shown in the preview comes from `path`. */
function previewShowsAsset(path: string): boolean {
  const name = assetFileName(path);
  if (name === '') {
    return false;
  }
  const images = previewState.body?.querySelectorAll('img') ?? [];
  const frameDoc = previewState.body === null ? null : previewFrame(previewState.body)?.contentDocument ?? null;
  const frameImages = frameDoc?.querySelectorAll('img') ?? [];
  return [...images, ...frameImages].some(image => assetFileName(image.currentSrc || image.src) === name);
}

let externalAssetTimer: ReturnType<typeof setTimeout> | null = null;

function setupExternalAssetRefresh(): void {
  (window as unknown as { __markeditPreviewAssetChanged?: (path: string) => void }).__markeditPreviewAssetChanged = (path: string) => {
    if (typeof path !== 'string' || previewState.body === null) {
      return;
    }
    if (!previewShowsAsset(path)) {
      return;
    }
    if (!hasPreviewPane(previewState.mode)) {
      // Hidden preview: let the next switch render it with the new bytes.
      bumpPreviewAssetVersion();
      resetPreviewDomCache(previewState.body);
      previewState.lastContent = '';
      return;
    }
    // A save can produce several events; refresh once the writes settle.
    if (externalAssetTimer !== null) {
      clearTimeout(externalAssetTimer);
    }
    externalAssetTimer = setTimeout(() => {
      externalAssetTimer = null;
      bumpPreviewAssetVersion();
      resetPreviewDomCache(previewState.body);
      updateContent(true);
    }, 200);
  };
}

export function prepareEditorPrintView(): boolean {
  if (hasPreviewPane(previewState.mode) || document.body.classList.contains('markedit-exporting-pdf')) {
    return false;
  }

  cleanupEditorPrintView();

  const editor = getEditorView();
  const text = editor?.state.doc.toString() ?? '';
  const container = document.createElement('div');
  container.className = 'markedit-editor-print-view';
  container.setAttribute('aria-hidden', 'true');

  const cfg = window.config as {
    fontFace?: { family?: string };
    fontSize?: number;
    lineHeight?: number;
    showLineNumbers?: boolean;
  } | undefined;
  if (cfg?.fontFace?.family !== undefined && cfg.fontFace.family.length > 0) {
    container.style.fontFamily = cfg.fontFace.family;
  }
  if (typeof cfg?.fontSize === 'number') {
    container.style.fontSize = `${cfg.fontSize}px`;
  }
  if (typeof cfg?.lineHeight === 'number') {
    container.style.lineHeight = String(cfg.lineHeight);
  }

  if (cfg?.showLineNumbers === true) {
    const lines = text.split(/\r\n|\r|\n/);
    lines.forEach((line, index) => {
      const row = document.createElement('div');
      row.className = 'markedit-editor-print-line';
      const num = document.createElement('span');
      num.className = 'markedit-editor-print-ln';
      num.textContent = String(index + 1);
      const body = document.createElement('span');
      body.className = 'markedit-editor-print-text';
      body.textContent = line.length > 0 ? line : '\u00a0';
      row.append(num, body);
      container.appendChild(row);
    });
  } else {
    const pre = document.createElement('pre');
    pre.className = 'markedit-editor-print-code';
    pre.textContent = text;
    container.appendChild(pre);
  }

  document.body.appendChild(container);
  document.documentElement.classList.add('markedit-editor-printing');
  document.body.classList.add('markedit-editor-printing');
  return true;
}

export function cleanupEditorPrintView(): void {
  document.documentElement.classList.remove('markedit-editor-printing');
  document.body.classList.remove('markedit-editor-printing');
  document.querySelectorAll('.markedit-editor-print-view').forEach(node => node.remove());
}

function setupGlobalListeners(): void {
  setupExternalAssetRefresh();
  window.addEventListener('beforeprint', prepareEditorPrintView);
  window.addEventListener('afterprint', cleanupEditorPrintView);

  // Which pane the user works in decides the direction of scroll sync.
  for (const name of inputEvents) {
    window.addEventListener(name, noteInput, { capture: true, passive: true });
  }

  const updateSplitFromClientX = (clientX: number) => {
    const mainArea = document.getElementById('markedit-main-area');
    const bounds = mainArea?.getBoundingClientRect() ?? { left: 0, width: window.innerWidth };
    const relativeX = clientX - bounds.left;
    const ratio = Math.max(0.15, Math.min(0.85, relativeX / Math.max(1, bounds.width)));
    previewState.splitRatio = ratio;
    applyLayout();
  };

  window.addEventListener('mousemove', event => {
    if (!previewState.isDragging) {
      return;
    }

    updateSplitFromClientX(event.clientX);
  });

  window.addEventListener('touchmove', event => {
    if (!previewState.isDragging || event.touches.length === 0) {
      return;
    }

    updateSplitFromClientX(event.touches[0].clientX);
    event.preventDefault();
  }, { passive: false });

  window.addEventListener('mouseup', () => {
    previewState.isDragging = false;
  });

  window.addEventListener('touchend', () => {
    previewState.isDragging = false;
  });

  window.addEventListener('touchcancel', () => {
    previewState.isDragging = false;
  });

  window.addEventListener('editor-colors-changed', () => {
    syncEditorStyles();
    // Code is highlighted with the theme's own classes: render it again for the new theme.
    updateContent(true);
  });

  // The View menu is shared by all windows; show this window's state when it is focused.
  window.addEventListener('focus', () => {
    // Included files may have been edited in another window or app.
    clearSuperSetIncludes();
    publishViewState();
  });

  document.addEventListener('selectionchange', handleSelectionChange);

  window.addEventListener('markedit-editor-reset', () => {
    if (hasPreviewPane(previewState.mode)) {
      stopLiveSync();
      startLiveSync();
    }
    resetSyncPause();
    clearSuperSetIncludes(true);
    previewState.lastContent = '';
    updateContent(true);
  });
}

function syncEditorStyles(): void {
  const pane = previewState.pane;
  if (pane === null) {
    return;
  }

  const colors = globalState.colors;
  const bodyStyle = getComputedStyle(document.body);
  const background = colors?.background ?? bodyStyle.backgroundColor;
  const foreground = colors?.text ?? bodyStyle.color;
  const accent = colors?.accent ?? bodyStyle.getPropertyValue('--chrome-accent');

  pane.style.setProperty('--preview-bg', background);
  pane.style.setProperty('--preview-fg', foreground);
  pane.style.setProperty('--preview-accent', accent);
}

export function getMarkdownPreviewMode(): MarkdownPreviewMode {
  return previewState.mode;
}

function restoreViewportCenterAfterModeSwitch(mode: MarkdownPreviewMode, centerLine: number): void {
  const apply = () => {
    if (previewState.mode !== mode) return;
    if (mode === 'editor') {
      scrollEditorToLine(centerLine, 'center', { select: false, focus: false });
      return;
    }
    invalidateScrollAnchors();
    if (mode === 'preview') {
      scrollPreviewToLine(centerLine, 'center');
      return;
    }
    scrollEditorToLine(centerLine, 'center', { select: false, focus: false });
    scrollPreviewToLine(centerLine, 'center');
  };

  apply();
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      apply();
      requestAnimationFrame(() => {
        apply();
      });
    });
  }
}

export function setMarkdownPreviewMode(mode: MarkdownPreviewMode): void {
  if (previewState.mode === mode) {
    return;
  }

  const centerLine = captureViewportCenterLine();
  previewState.mode = mode;

  if (!hasPreviewPane(mode)) {
    stopLiveSync();
    if (slidePreviewEnabled) {
      setSlidePreviewActive(false);
    }
    getEditorView()?.contentDOM.focus({ preventScroll: true });
  } else {
    stopLiveSync();
    startLiveSync();
  }

  applyLayout();
  restoreViewportCenterAfterModeSwitch(mode, centerLine);
  publishViewState();
}

export function toggleMarkdownPreview(preferredMode?: 'split' | 'preview'): void {
  const current = previewState.mode;

  if (current === 'editor') {
    setMarkdownPreviewMode(preferredMode ?? 'split');
    return;
  }

  if (preferredMode === undefined || current === preferredMode) {
    setMarkdownPreviewMode('editor');
    return;
  }

  setMarkdownPreviewMode(preferredMode);
}

export function setMarkdownStandard(standard: MarkdownSyntaxStandard): void {
  setMarkdownSyntaxStandard(standard);
  updateContent(true);
  publishViewState();
}

export function getMarkdownStandard(): MarkdownSyntaxStandard {
  return getMarkdownSyntaxStandard();
}

export { registerMarkdownRenderer };

export function setMarkdownRenderer(id: string): void {
  if (!listMarkdownRenderers().some(engine => engine.id === id)) {
    console.warn(`Unknown markdown renderer: ${id}`);
    return;
  }

  const changed = getActiveMarkdownRenderer().id !== id;
  setActiveMarkdownRenderer(id);
  if (changed) {
    updateContent(true);
    publishViewState();
  }
}

export function getSupermarkCaptionGuidelines(): boolean {
  return superMarkdownEngine.isSupermarkCaptionGuidelinesEnabled();
}

export function setSupermarkCaptionGuidelines(enabled: boolean): void {
  const changed = superMarkdownEngine.isSupermarkCaptionGuidelinesEnabled() !== enabled;
  superMarkdownEngine.setSupermarkCaptionGuidelines(enabled);
  if (changed) {
    updateContent(true);
  }
}

let codeExecutionEnabled = false;

export function setCodeExecutionEnabled(enabled: boolean): void {
  const changed = codeExecutionEnabled !== enabled;
  codeExecutionEnabled = enabled;
  if (!enabled) {
    clearChunkOutputCache();
  }
  if (changed) {
    updateContent(true);
  }
}

/** Re-renders the preview, e.g. after a renderer plugin or the diagram server changed. */
export function refreshMarkdownPreview(): void {
  updateContent(true);
}

export function isPreviewSyncScroll(): boolean {
  return previewState.syncScroll;
}

/** View → Sync Preview Scroll. */
export function togglePreviewSyncScroll(): void {
  previewState.syncScroll = !previewState.syncScroll;
  if (previewState.syncScroll) {
    syncScroll();
  }
  publishViewState();
}

/** View → Copy Preview HTML: the rendered HTML of the document, in any view mode. */
export async function copyPreviewHtml(): Promise<void> {
  const framed = previewState.body !== null && previewFrame(previewState.body) !== null;
  let html: string;
  if (hasPreviewPane(previewState.mode) && previewState.body !== null && !framed) {
    await hydrateDiagrams(previewState.body);
    html = previewState.body.innerHTML;
  } else {
    html = await renderMarkdownAsync(getEditorText());
  }
  try {
    await navigator.clipboard.writeText(html);
  } catch (error) {
    console.error('Failed to copy preview HTML:', error);
  }
}

/** Default export file name matching the current Markdown document with `extension`. */
export function exportFileNameFor(documentPath: string | null, extension: string): string {
  const ext = extension.replace(/^\./, '');
  if (documentPath === null) {
    return `Untitled.${ext}`;
  }
  const name = documentPath.split(/[\\/]/).pop() ?? '';
  const stem = name.replace(/\.[^.]+$/, '');
  return `${stem.length > 0 ? stem : 'Untitled'}.${ext}`;
}

export function pngFileNameFor(documentPath: string | null): string {
  return exportFileNameFor(documentPath, 'png');
}

export function jpgFileNameFor(documentPath: string | null): string {
  return exportFileNameFor(documentPath, 'jpg');
}

export function htmlFileNameFor(documentPath: string | null): string {
  return exportFileNameFor(documentPath, 'html');
}

export function pdfFileNameFor(documentPath: string | null): string {
  return exportFileNameFor(documentPath, 'pdf');
}

/** The folder export dialogs start in: the Markdown file's folder. */
export function pdfDirectoryFor(documentPath: string | null): string | null {
  if (documentPath === null) {
    return null;
  }
  const directory = documentPath.replace(/[\\/][^\\/]*$/, '');
  return directory === documentPath || directory.length === 0 ? null : directory;
}

const defaultImageExportWidth = 900;
const defaultImageExportPadding = '40px 48px';

let activePdfModal: PdfExportModalController | null = null;
let activeImageModal: ImageExportModalController | null = null;
let exportLayoutInFlight = false;

function isOpaqueCssColor(value: string | undefined): value is string {
  if (value === undefined) {
    return false;
  }
  const trimmed = value.trim().toLowerCase();
  return trimmed !== '' && trimmed !== 'transparent' && trimmed !== 'rgba(0, 0, 0, 0)';
}

function resolveExportColors(): { background: string; color: string } {
  const colors = globalState.colors;
  const bodyStyle = getComputedStyle(document.body);
  const rootStyle = getComputedStyle(document.documentElement);
  const darkPreferred = document.documentElement.dataset.appearance === 'dark'
    || (document.documentElement.dataset.appearance !== 'light'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-color-scheme: dark)').matches);

  const background = (isOpaqueCssColor(colors?.background) ? colors.background : null)
    ?? (isOpaqueCssColor(bodyStyle.backgroundColor) ? bodyStyle.backgroundColor : null)
    ?? (isOpaqueCssColor(rootStyle.getPropertyValue('--chrome-bg-solid')) ? rootStyle.getPropertyValue('--chrome-bg-solid').trim() : null)
    ?? (darkPreferred ? '#0d1117' : '#ffffff');

  const color = (isOpaqueCssColor(colors?.text) ? colors.text : null)
    ?? (isOpaqueCssColor(bodyStyle.color) ? bodyStyle.color : null)
    ?? (darkPreferred ? '#e6edf3' : '#1f2328');

  return { background, color };
}

function showExportError(title: string, message: string): void {
  const alert = (window as unknown as { MarkEdit?: { showAlert?: (spec: { title: string; message: string }) => Promise<number> } }).MarkEdit?.showAlert;
  if (alert !== undefined) {
    void alert({ title, message });
    return;
  }
  console.error(`[MarkEdit] ${title} failed: ${message}`);
}

interface ExportLayoutOptions {
  width?: number;
  padding?: string;
  outputFormat?: 'html' | 'pdf';
}

/**
 * Temporarily lays out the full preview document outside viewport clipping, runs `task`,
 * and guarantees restoration of normal editor/preview chrome even if an error is thrown.
 */
async function withExportLayout<T>(
  options: ExportLayoutOptions,
  task: (root: HTMLElement, body: HTMLElement, colors: { background: string; color: string }) => Promise<T>,
): Promise<T> {
  if (exportLayoutInFlight) {
    throw new Error('Another export operation is already in progress.');
  }
  exportLayoutInFlight = true;

  const { background, color } = resolveExportColors();
  const rootClass = options.width === undefined
    ? 'markedit-markdown-preview-pane markedit-pdf-export'
    : 'markedit-markdown-preview-pane markedit-pdf-export markedit-image-export';
  const root = createElement('div', rootClass);
  root.style.setProperty('--preview-bg', background);
  root.style.setProperty('--preview-fg', color);
  if (options.width !== undefined) {
    root.style.setProperty('--export-width', `${options.width}px`);
  }

  const body = createElement('div', 'markedit-preview-body', root);
  if (options.padding !== undefined) {
    body.style.padding = options.padding;
    body.style.boxSizing = 'border-box';
  }

  document.body.appendChild(root);
  document.documentElement.style.setProperty('--preview-bg', background);
  document.documentElement.classList.add('markedit-exporting-pdf');
  document.body.classList.add('markedit-exporting-pdf');
  const previousCursor = document.body.style.cursor;
  document.body.style.cursor = 'progress';

  try {
    await renderPdfBody(body, options.outputFormat);
    return await task(root, body, { background, color });
  } finally {
    document.documentElement.classList.remove('markedit-exporting-pdf');
    document.body.classList.remove('markedit-exporting-pdf');
    document.documentElement.style.removeProperty('--preview-bg');
    document.body.style.cursor = previousCursor;
    root.remove();
    exportLayoutInFlight = false;
  }
}

/**
 * File → Export → PDF... (and preview context menu): paginates the full document into a PDF
 * preview where the user can choose pages and export as PDF, PNG pages, or JPG pages.
 */
export async function exportMarkdownPdf(initialFormat: PaginatedExportFormat = 'pdf'): Promise<void> {
  hidePreviewContextMenu();

  const invoke = window.__TAURI_INTERNALS__?.invoke;
  if (invoke === undefined) {
    console.warn('[MarkEdit] PDF export is available in the desktop app only.');
    return;
  }
  const w = window as unknown as {
    __SUPERMARK_IPAD__?: boolean;
    __SUPERMARK_MACOS_NATIVE__?: boolean;
  };
  if (w.__SUPERMARK_IPAD__ === true || w.__SUPERMARK_MACOS_NATIVE__ === true) {
    await invoke('open_native_pdf_export');
    return;
  }
  if (exportLayoutInFlight) {
    return;
  }
  if (activeImageModal !== null) {
    activeImageModal.close();
  }
  if (activePdfModal !== null) {
    activePdfModal.focus();
    return;
  }

  const documentPath = getDocumentPath();
  const defaultDirectory = pdfDirectoryFor(documentPath);
  const defaultFileName = pdfFileNameFor(documentPath);

  const capturePaginatedPdf = async (
    paperSize: PdfPaperSize,
    orientation: PdfOrientation,
  ): Promise<PdfPrepareResult> => withExportLayout({ outputFormat: 'pdf' }, async () => (
    await invoke('prepare_pdf_export', { paperSize, orientation }) as PdfPrepareResult
  ));

  const hasWindowsDecorations = (decorations: PdfExportDecorations): boolean => {
    const slotHas = (s: { text: string; imageDataUrl: string | null }) =>
      s.text.trim().length > 0 || (s.imageDataUrl !== null && s.imageDataUrl.trim().length > 0);
    const bandHas = (b: { left: { text: string; imageDataUrl: string | null }; center: { text: string; imageDataUrl: string | null }; right: { text: string; imageDataUrl: string | null } }) =>
      slotHas(b.left) || slotHas(b.center) || slotHas(b.right);
    return bandHas(decorations.headerSlots)
      || bandHas(decorations.footerSlots)
      || decorations.watermarkText.trim().length > 0;
  };

  const printWithDecorations = async (
    decorations: PdfExportDecorations,
    runPrint: () => Promise<void>,
  ): Promise<void> => {
    if (document.documentElement.dataset.platform !== 'windows' || !hasWindowsDecorations(decorations)) {
      await runPrint();
      return;
    }
    const injection = await invoke('build_pdf_decoration_injection_cmd', { decorations }) as {
      styleCss: string;
      watermarkHtml: string;
    } | undefined;
    await withExportLayout({ outputFormat: 'pdf' }, async root => {
      let styleEl: HTMLStyleElement | null = null;
      let wmEl: HTMLElement | null = null;
      if (injection !== undefined) {
        if (injection.styleCss.length > 0) {
          styleEl = document.createElement('style');
          styleEl.id = 'sm-pdf-deco-style';
          styleEl.textContent = injection.styleCss;
          document.head.appendChild(styleEl);
        }
        if (injection.watermarkHtml.length > 0 && decorations.watermarkText.trim().length > 0) {
          wmEl = document.createElement('div');
          wmEl.className = 'sm-pdf-watermark';
          wmEl.setAttribute('aria-hidden', 'true');
          wmEl.textContent = decorations.watermarkText.trim();
          root.insertBefore(wmEl, root.firstChild);
        }
      }
      try {
        await runPrint();
      } finally {
        styleEl?.remove();
        wmEl?.remove();
      }
    });
  };

  try {
    const initialPrepare = await capturePaginatedPdf('a4', 'portrait');
    const modal = createPdfExportModal({
      initialFormat,
      defaultDirectory,
      defaultFileName,
      initialPrepare,
      prepareCapture: capturePaginatedPdf,
      printWithDecorations,
      onClose: () => {
        activePdfModal = null;
      },
    });
    activePdfModal = modal;
    const hostRoot = document.querySelector('.markedit-chrome-root') ?? document.body;
    hostRoot.appendChild(modal.element);
    modal.focus();
  } catch (error) {
    showExportError('Export as PDF', error instanceof Error ? error.message : String(error));
  }
}

async function exportMarkdownImage(initialFormat: ImageExportFormat): Promise<void> {
  hidePreviewContextMenu();

  const invoke = window.__TAURI_INTERNALS__?.invoke;
  if (invoke === undefined) {
    console.warn(`[MarkEdit] ${initialFormat.toUpperCase()} export is available in the desktop app only.`);
    return;
  }
  if (exportLayoutInFlight) {
    return;
  }
  if (activePdfModal !== null) {
    activePdfModal.close();
  }
  if (activeImageModal !== null) {
    activeImageModal.focus();
    return;
  }

  const documentPath = getDocumentPath();
  const defaultDirectory = pdfDirectoryFor(documentPath);
  const baseFileName = exportFileNameFor(documentPath, initialFormat);

  const prepareImageCapture = async (targetWidth: number, targetScale: number): Promise<ImagePrepareResult> => (
    withExportLayout({ width: targetWidth, padding: defaultImageExportPadding, outputFormat: 'html' }, async (_root, body, colors) => {
      const width = Math.max(targetWidth, Math.ceil(body.scrollWidth));
      const height = Math.max(1, Math.ceil(body.scrollHeight));
      try {
        const result = await invoke('prepare_image_export', {
          width,
          height,
          scale: targetScale,
          background: colors.background,
        }) as ImagePrepareResult | undefined;
        if (result !== undefined) {
          return result;
        }
      } catch {
        // Fall through to cross-platform canvas capture when native capture is unavailable.
      }
      return {
        supported: false,
        exportId: '',
        width,
        height,
        pixelWidth: Math.round(width * targetScale),
        pixelHeight: Math.round(height * targetScale),
        effectiveScale: targetScale,
        previewDataUrl: null,
      };
    })
  );

  const saveFallbackImage = async (
    targetPath: string,
    targetWidth: number,
    format: ImageExportFormat,
    scale: number,
    quality: number,
  ): Promise<void> => withExportLayout(
    { width: targetWidth, padding: defaultImageExportPadding, outputFormat: 'html' },
    async (_root, body, colors) => {
      const width = Math.max(targetWidth, Math.ceil(body.scrollWidth));
      const height = Math.max(1, Math.ceil(body.scrollHeight));
      const blob = await capturePreviewImage(body, {
        width,
        height,
        padding: defaultImageExportPadding,
        background: colors.background,
        format,
        scale,
        quality,
      });
      await invoke('write_file_base64', { path: targetPath, data: await blobToBase64(blob) });
    },
  );

  try {
    const initialPrepare = await prepareImageCapture(defaultImageExportWidth, 2);
    const modal = createImageExportModal({
      initialFormat,
      defaultDirectory,
      baseFileName,
      initialPrepare,
      prepareCapture: prepareImageCapture,
      saveFallback: saveFallbackImage,
      onSwitchToPaginated: selectedFormat => {
        void exportMarkdownPdf(selectedFormat);
      },
      onClose: () => {
        activeImageModal = null;
      },
    });
    activeImageModal = modal;
    const hostRoot = document.querySelector('.markedit-chrome-root') ?? document.body;
    hostRoot.appendChild(modal.element);
    modal.focus();
  } catch (error) {
    showExportError(
      `Export as ${initialFormat.toUpperCase()}`,
      error instanceof Error ? error.message : String(error),
    );
  }
}

/** File → Export → PNG... (and preview context menu). */
export async function exportMarkdownPng(): Promise<void> {
  await exportMarkdownImage('png');
}

/** File → Export → JPG... (and preview context menu). */
export async function exportMarkdownJpg(): Promise<void> {
  await exportMarkdownImage('jpg');
}

/** File → Export → HTML... (and preview context menu): writes a self-contained HTML file. */
export async function exportMarkdownHtml(): Promise<void> {
  hidePreviewContextMenu();

  const invoke = window.__TAURI_INTERNALS__?.invoke;
  if (invoke === undefined) {
    console.warn('[MarkEdit] HTML export is available in the desktop app only.');
    return;
  }
  if (exportLayoutInFlight) {
    return;
  }

  const documentPath = getDocumentPath();
  const defaultDirectory = pdfDirectoryFor(documentPath);
  const defaultFileName = htmlFileNameFor(documentPath);

  try {
    const html = await withExportLayout(
      { width: defaultImageExportWidth, padding: defaultImageExportPadding },
      async (_root, body, colors) => buildStandalonePreviewHtml(body, {
        title: defaultFileName,
        background: colors.background,
        color: colors.color,
      }),
    );

    const target = await invoke('choose_export_path', {
      filterName: 'HTML Document',
      extensions: ['html', 'htm'],
      defaultDirectory,
      fileName: defaultFileName,
    }) as string | null;
    if (typeof target === 'string' && target.length > 0) {
      await invoke('write_file_text', { path: target, content: html });
    }
  } catch (error) {
    showExportError('Export as HTML', error instanceof Error ? error.message : String(error));
  }
}

/** Renders the active format into the export page and waits until it can be captured. */
async function renderPdfBody(body: HTMLElement, outputFormat: 'html' | 'pdf' = 'pdf'): Promise<void> {
  let hydration: Promise<void> = Promise.resolve();
  const host: PreviewHost = {
    outputFormat,
    // Includes that arrive late are already in the cache; a re-render would restart the export.
    rerender() {},
    didRenderHtml(target) {
      hydration = hydrateDiagrams(target);
    },
    didLoadFrame() {},
    didChangeLayout() {},
  };

  const engine = getActiveMarkdownRenderer();
  const previewId = renderPreviewContent(body, getEditorText(), engine, host);

  if (previewId === 'frame') {
    // An extension parser renders a complete document into a frame asynchronously; folding its
    // styles and body into the page makes the capture span the whole document.
    const adoptedFrame = await adoptPreviewFrame(body);
    if (adoptedFrame) {
      resolvePreviewImages(body);
      await hydrateDiagrams(body);
    }
  }
  await hydration;
  await settleExportResources(body);
}

async function adoptPreviewFrame(body: HTMLElement): Promise<boolean> {
  const deadline = Date.now() + 5000;
  let frame = previewFrame(body);
  while (frame === null && body.childElementCount === 0 && Date.now() < deadline) {
    await new Promise<void>(resolve => setTimeout(resolve, 50));
    frame = previewFrame(body);
  }
  if (frame === null) {
    return false;
  }

  if (frame.contentDocument?.readyState !== 'complete') {
    await new Promise<void>(resolve => {
      const timer = setTimeout(resolve, 5000);
      frame.addEventListener('load', () => {
        clearTimeout(timer);
        resolve();
      }, { once: true });
    });
  }
  const frameDocument = frame.contentDocument;
  if (frameDocument === null) {
    return false;
  }
  const styles = Array.from(frameDocument.head.querySelectorAll('style, link[rel="stylesheet"]'))
    .map(node => node.outerHTML)
    .join('\n');
  const content = frameDocument.body.innerHTML;
  if (content.trim().length > 0) {
    body.innerHTML = `${styles}${content}`;
    return true;
  }
  return false;
}

async function settleExportResources(root: HTMLElement): Promise<void> {
  const images = Array.from(root.querySelectorAll('img'));
  await Promise.race([
    Promise.all(images.map(image => image.complete ? Promise.resolve() : new Promise<void>(resolve => {
      image.addEventListener('load', () => resolve(), { once: true });
      image.addEventListener('error', () => resolve(), { once: true });
    }))),
    new Promise<void>(resolve => setTimeout(resolve, 3000)),
  ]);
  try {
    await document.fonts.ready;
  } catch {
    // Font loading is best effort; the capture still shows the document.
  }
  // Two frames let new fonts and diagram sizes settle before the host captures the page. A
  // hidden or occluded window may never run animation frames, so do not wait forever.
  await Promise.race([
    new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    new Promise<void>(resolve => setTimeout(resolve, 1000)),
  ]);
}

/**
 * Reports the view mode, Markdown parser and scroll sync to the desktop host, which shows them
 * as checkmarks in the native View menu (the page has no view buttons of its own).
 */
export function publishViewState(): void {
  window.dispatchEvent(new CustomEvent('markedit-view-state-changed', {
    detail: {
      mode: previewState.mode,
      livePreview: isEditorLivePreview(),
    },
  }));
  void reportViewState();
}

async function reportViewState(): Promise<void> {
  const invoke = window.__TAURI_INTERNALS__?.invoke;
  if (invoke === undefined) {
    return;
  }

  try {
    await invoke('view_state_changed', {
      mode: previewState.mode,
      renderer: getActiveMarkdownRenderer().id,
      syncScroll: previewState.syncScroll,
      livePreview: isEditorLivePreview(),
    });
  } catch (error) {
    console.error('Failed to report view state:', error);
  }
}

setupGlobalListeners();
