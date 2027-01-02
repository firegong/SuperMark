import { EditorSelection, EditorState } from '@codemirror/state';
import { getDocumentPath, onDocumentPathChange, setDocumentPath } from '../common/documentPath';
import { tryGetEditor } from '../common/utils';
import { resetEditor } from '../core';
import { extensions } from '../extensions';
import { history } from '../@vendor/commands/history';
import {
  HistoryCleanSnapshot,
  isContentDirty,
  markContentClean,
  restoreHistoryCleanState,
  snapshotHistoryCleanState,
} from '../modules/history';
import { getLineBreak, normalizeLineBreaks } from '../modules/lineEndings';
import { isImageFilePath, isMarkdownFilePath, isPdfFilePath } from '../common/documentKind';
import { hasActiveDocumentFrontmatter } from './frontmatterCard';
import { hideImageViewer, releaseImageViewerPath, showImageViewerForPath } from './imageViewerPane';
import {
  getLivePreviewElements,
  isEditorLivePreview,
  type LivePreviewElements,
  reconfigureLivePreviewForDocument,
} from './liveEditorPreview';
import { getMarkdownPreviewMode } from './markdownPreview';
import { hidePdfViewer, releasePdfViewerPath, showPdfViewerForPath } from './pdfViewerPane';
import { getStatusBarDocumentMeta, setStatusBarDocumentMeta } from './statusBar';
import { createElement } from './utils';
import { t, tf } from './i18n';

export interface DocumentTab {
  id: string;
  title: string;
  filePath: string | null;
  kind?: 'text' | 'pdf' | 'image';
  isDirty: boolean;
  pinned: boolean;
  scrollTop: number;
  scrollLeft: number;
  encoding: string;
  lineEndings: string;
  editorState: EditorState | null;
  historySnapshot: HistoryCleanSnapshot | null;
  lineBreak: string;
  pendingText?: string;
  lastAccessedAt: number;
}

export interface TabOpenPayload {
  filePath: string | null;
  text: string;
  kind?: 'text' | 'pdf' | 'image';
  encoding?: string;
  lineEndings?: string;
  pinned?: boolean;
  id?: string;
  activate?: boolean;
}

interface ClosedTabEntry {
  title: string;
  filePath: string | null;
  kind?: 'text' | 'pdf' | 'image';
  pinned: boolean;
  text: string;
  encoding: string;
  lineEndings: string;
}

interface RestoredTabDto {
  tabId: string;
  path: string | null;
  pinned: boolean;
}

const TAB_STRIP_ID = 'markedit-tab-strip';
const MAX_CLOSED_TABS = 15;

let tabListEl: HTMLElement | null = null;
let propertiesBtnEl: HTMLButtonElement | null = null;
let hybridBtnEl: HTMLButtonElement | null = null;
let toolsBtnEl: HTMLButtonElement | null = null;
let toolsMenuAnchorEl: HTMLButtonElement | null = null;
let toolsMenuEl: HTMLElement | null = null;
let toolsMenuCleanup: (() => void) | null = null;
let viewStateListener: ((event: Event) => void) | null = null;
let frontmatterChangeListener: (() => void) | null = null;
let tabs: DocumentTab[] = [];
let activeTabId: string | null = null;
let closedTabs: ClosedTabEntry[] = [];
let nextTabSeq = 1;
let listenersAttached = false;
let suppressStateSync = false;

interface ToolsChromeUI {
  toggleEditorLivePreview?: () => void;
  setLivePreviewElements?: (elements: Partial<LivePreviewElements>) => void;
  openDocumentProperties?: () => void;
  markReadingPosition?: () => Promise<boolean> | void;
  openBookmarkPicker?: () => void;
  openBookmarksPanel?: () => void;
  openGraphModal?: (initialMode?: string) => void;
  toggleReferencePane?: () => void;
  openCommandPalette?: () => void;
  openGitCloneModal?: () => void;
  openExtensionsManager?: (initialTab?: string) => void;
  exportPdf?: () => void;
  openSettings?: () => void;
}

function getToolsChromeUI(): ToolsChromeUI | undefined {
  return (window as unknown as { chromeUI?: ToolsChromeUI }).chromeUI;
}

function isNativeAppleSwiftHost(): boolean {
  const w = window as unknown as {
    __SUPERMARK_IPAD__?: boolean;
    __SUPERMARK_MACOS_NATIVE__?: boolean;
  };
  return w.__SUPERMARK_IPAD__ === true || w.__SUPERMARK_MACOS_NATIVE__ === true;
}

function createSvgElement(tag: string, attrs: Record<string, string>, parent?: Element): SVGElement {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, value);
  }
  if (parent !== undefined) {
    parent.appendChild(el);
  }
  return el;
}

function buildHybridToggleIcon(): SVGElement {
  const svg = createSvgElement('svg', {
    width: '14',
    height: '14',
    viewBox: '0 0 14 14',
    fill: 'none',
    'aria-hidden': 'true',
  });
  createSvgElement('path', {
    d: 'M4.2 2.2h5.6',
    stroke: 'currentColor',
    'stroke-width': '1.2',
    'stroke-linecap': 'round',
  }, svg);
  createSvgElement('path', {
    d: 'M2.8 4h8.4',
    stroke: 'currentColor',
    'stroke-width': '1.2',
    'stroke-linecap': 'round',
  }, svg);
  createSvgElement('rect', {
    x: '1.8',
    y: '5.8',
    width: '10.4',
    height: '6.4',
    rx: '1.4',
    stroke: 'currentColor',
    'stroke-width': '1.2',
  }, svg);
  createSvgElement('path', {
    d: 'M7 7.1l.48 1.42L8.9 9l-1.42.48L7 10.9l-.48-1.42L5.1 9l1.42-.48Z',
    fill: 'currentColor',
  }, svg);
  return svg;
}

function buildEllipsisCircleIcon(): SVGElement {
  const svg = createSvgElement('svg', {
    width: '14',
    height: '14',
    viewBox: '0 0 14 14',
    fill: 'none',
    'aria-hidden': 'true',
  });
  createSvgElement('circle', {
    cx: '7',
    cy: '7',
    r: '5.4',
    stroke: 'currentColor',
    'stroke-width': '1.2',
  }, svg);
  for (const cx of ['4.5', '7', '9.5']) {
    createSvgElement('circle', {
      cx,
      cy: '7',
      r: '0.8',
      fill: 'currentColor',
    }, svg);
  }
  return svg;
}

function buildPropertiesIcon(): SVGElement {
  const svg = createSvgElement('svg', {
    width: '14',
    height: '14',
    viewBox: '0 0 14 14',
    fill: 'none',
    'aria-hidden': 'true',
  });
  createSvgElement('rect', {
    x: '1.8',
    y: '2.2',
    width: '10.4',
    height: '9.6',
    rx: '1.6',
    stroke: 'currentColor',
    'stroke-width': '1.2',
  }, svg);
  for (const y of ['5', '7', '9']) {
    createSvgElement('circle', { cx: '4.1', cy: y, r: '0.65', fill: 'currentColor' }, svg);
    createSvgElement('line', {
      x1: '5.8',
      y1: y,
      x2: '10',
      y2: y,
      stroke: 'currentColor',
      'stroke-width': '1.1',
      'stroke-linecap': 'round',
    }, svg);
  }
  return svg;
}

function isMediaTab(tab: DocumentTab | undefined): boolean {
  return tab?.kind === 'pdf' || tab?.kind === 'image';
}

function syncPropertiesBtnState(): void {
  if (propertiesBtnEl === null) {
    return;
  }
  const active = tabs.find(t => t.id === activeTabId);
  const isMd = !isMediaTab(active) && isMarkdownFilePath(getDocumentPath());
  propertiesBtnEl.hidden = !isMd;
  const hasFm = isMd && hasActiveDocumentFrontmatter();
  propertiesBtnEl.classList.toggle('is-active', hasFm);
  propertiesBtnEl.setAttribute('aria-pressed', String(hasFm));
  propertiesBtnEl.title = hasFm
    ? t('Document Properties (YAML Present)')
    : t('Document Properties (YAML)');
  propertiesBtnEl.setAttribute('aria-label', propertiesBtnEl.title);
}

function syncHybridBtnState(forcedValue?: boolean): void {
  if (hybridBtnEl === null) {
    return;
  }
  const active = forcedValue ?? isEditorLivePreview();
  hybridBtnEl.classList.toggle('is-active', active);
  hybridBtnEl.setAttribute('aria-pressed', String(active));
  const baseTitle = active
    ? t('Hybrid View (Live Preview in Editor: On)')
    : t('Hybrid View (Live Preview in Editor: Off)');
  hybridBtnEl.title = `${baseTitle} (${t('Long press for options')})`;
  hybridBtnEl.setAttribute('aria-label', baseTitle);
}

function closeToolsMenu(): void {
  if (toolsMenuCleanup !== null) {
    toolsMenuCleanup();
    toolsMenuCleanup = null;
  }
  if (toolsMenuEl !== null) {
    toolsMenuEl.remove();
    toolsMenuEl = null;
  }
  if (toolsMenuAnchorEl !== null) {
    toolsMenuAnchorEl.setAttribute('aria-expanded', 'false');
    toolsMenuAnchorEl = null;
  }
  if (toolsBtnEl !== null) {
    toolsBtnEl.setAttribute('aria-expanded', 'false');
  }
}

interface ToolsMenuEntry {
  type: 'item';
  label: string;
  checked?: boolean;
  run: () => void;
}

interface ToolsMenuSeparator {
  type: 'separator';
}

const HYBRID_ELEMENT_ITEMS: ReadonlyArray<{ key: keyof LivePreviewElements; label: string }> = [
  { key: 'tables', label: 'Tables' },
  { key: 'images', label: 'Images' },
  { key: 'diagrams', label: 'Diagrams (Mermaid / PlantUML / D2 / Dot)' },
  { key: 'math', label: 'Math (LaTeX)' },
  { key: 'embeds', label: 'Note Embeds (![[note]])' },
  { key: 'callouts', label: 'Callouts, Blockquotes & Rules' },
  { key: 'tasks', label: 'Task Checkboxes' },
  { key: 'inlineSyntax', label: 'Hide Inactive Markdown Syntax' },
];

function positionDropdownMenu(menu: HTMLElement, anchor: HTMLButtonElement): void {
  const anchorRect = anchor.getBoundingClientRect();
  const top = Math.max(4, anchorRect.bottom + 4);
  const right = Math.max(8, window.innerWidth - anchorRect.right);
  menu.style.top = `${top}px`;
  menu.style.right = `${right}px`;

  const menuRect = menu.getBoundingClientRect();
  if (menuRect.bottom > window.innerHeight - 8) {
    const clampedTop = Math.max(4, window.innerHeight - menuRect.height - 8);
    menu.style.top = `${clampedTop}px`;
  }
  if (menuRect.left < 8) {
    menu.style.right = 'auto';
    menu.style.left = '8px';
  }
}

function attachDropdownDismissListeners(menu: HTMLElement, anchor: HTMLButtonElement): void {
  const onPointerDown = (event: Event) => {
    const target = event.target;
    if (target instanceof Node && (menu.contains(target) || anchor.contains(target))) {
      return;
    }
    closeToolsMenu();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeToolsMenu();
      anchor.focus();
    }
  };
  const onResize = () => {
    closeToolsMenu();
  };

  document.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('resize', onResize);

  toolsMenuCleanup = () => {
    document.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('resize', onResize);
  };
}

export function openHybridElementsMenu(anchor: HTMLButtonElement): void {
  if (toolsMenuEl !== null && toolsMenuAnchorEl === anchor) {
    closeToolsMenu();
    return;
  }
  if (toolsMenuEl !== null) {
    closeToolsMenu();
  }
  toolsMenuAnchorEl = anchor;

  const menu = createElement(
    'div',
    'markedit-chrome-panel markedit-tools-dropdown markedit-hybrid-elements-dropdown',
  );
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', t('Hybrid View Elements'));

  createElement('div', 'markedit-tools-dropdown-header', menu, t('Hybrid View Elements'));

  let current = getLivePreviewElements();
  for (const spec of HYBRID_ELEMENT_ITEMS) {
    const item = createElement('button', 'markedit-tools-dropdown-item', menu);
    item.type = 'button';
    item.dataset.elementKey = spec.key;
    item.setAttribute('role', 'menuitemcheckbox');
    item.setAttribute('aria-checked', String(current[spec.key]));

    const check = createElement(
      'span',
      'markedit-tools-dropdown-check',
      item,
      current[spec.key] ? '✓' : '',
    );
    check.setAttribute('aria-hidden', 'true');
    createElement('span', 'markedit-tools-dropdown-label', item, t(spec.label));

    item.addEventListener('click', event => {
      event.stopPropagation();
      const nextValue = !current[spec.key];
      const nextElements: LivePreviewElements = {
        ...current,
        [spec.key]: nextValue,
      };
      current = nextElements;
      item.setAttribute('aria-checked', String(nextValue));
      check.textContent = nextValue ? '✓' : '';

      const chrome = getToolsChromeUI();
      if (typeof chrome?.setLivePreviewElements === 'function') {
        chrome.setLivePreviewElements(nextElements);
      }
      const markEdit = (window as unknown as {
        MarkEdit?: { userSettings?: Record<string, unknown> };
      }).MarkEdit;
      if (markEdit?.userSettings !== undefined) {
        markEdit.userSettings.livePreviewElements = nextElements;
      }
      const invoke = invokeHost();
      if (typeof invoke === 'function') {
        void invoke('settings_update', { patch: { livePreviewElements: nextElements } });
      }
    });
  }

  const hostRoot = document.querySelector('.markedit-chrome-root') ?? document.body;
  hostRoot.appendChild(menu);
  toolsMenuEl = menu;
  anchor.setAttribute('aria-expanded', 'true');

  positionDropdownMenu(menu, anchor);
  attachDropdownDismissListeners(menu, anchor);
}

/** Wires a Hybrid View toggle button so a short click toggles Hybrid View while a 450 ms long press or context menu opens the granular element toggles. */
export function wireHybridToggleButton(
  button: HTMLButtonElement,
  onShortClick: () => void,
): void {
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');

  let longPressTimer: ReturnType<typeof setTimeout> | null = null;
  let didLongPress = false;
  const clearLongPress = (): void => {
    if (longPressTimer !== null) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  };

  button.addEventListener('pointerdown', event => {
    if (event.button !== 0) {
      return;
    }
    didLongPress = false;
    clearLongPress();
    longPressTimer = setTimeout(() => {
      longPressTimer = null;
      didLongPress = true;
      openHybridElementsMenu(button);
    }, 450);
  });
  button.addEventListener('pointerup', clearLongPress);
  button.addEventListener('pointerleave', clearLongPress);
  button.addEventListener('pointercancel', clearLongPress);
  button.addEventListener('contextmenu', event => {
    event.preventDefault();
    event.stopPropagation();
    clearLongPress();
    openHybridElementsMenu(button);
  });
  button.addEventListener('click', event => {
    if (didLongPress) {
      didLongPress = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (toolsMenuEl !== null) {
      closeToolsMenu();
    }
    onShortClick();
  });
}

export function openToolsMenu(anchor: HTMLButtonElement): void {
  if (toolsMenuEl !== null) {
    const sameAnchor = toolsMenuAnchorEl === anchor;
    closeToolsMenu();
    if (sameAnchor) {
      return;
    }
  }
  toolsMenuAnchorEl = anchor;

  const liveActive = isEditorLivePreview();
  const entries: (ToolsMenuEntry | ToolsMenuSeparator)[] = [
    {
      type: 'item',
      label: t('Save'),
      run: () => {
        const invoke = invokeHost();
        if (typeof invoke === 'function') {
          void invoke('save_document_content', {
            text: tryGetEditor()?.state.doc.toString() ?? '',
            saveAs: false,
          });
        }
      },
    },
    {
      type: 'item',
      label: t('Live Preview in Editor (Hybrid)'),
      checked: liveActive,
      run: () => {
        getToolsChromeUI()?.toggleEditorLivePreview?.();
      },
    },
    {
      type: 'item',
      label: t('Document Properties (YAML)…'),
      run: () => {
        getToolsChromeUI()?.openDocumentProperties?.();
      },
    },
    {
      type: 'item',
      label: t('Mark as Next Read'),
      run: () => {
        void getToolsChromeUI()?.markReadingPosition?.();
      },
    },
    {
      type: 'item',
      label: t('Bookmark / Tag Position…'),
      run: () => {
        getToolsChromeUI()?.openBookmarkPicker?.();
      },
    },
    {
      type: 'item',
      label: t('Show Bookmarks'),
      run: () => {
        getToolsChromeUI()?.openBookmarksPanel?.();
      },
    },
    { type: 'separator' },
    {
      type: 'item',
      label: t('Knowledge Graph'),
      run: () => {
        getToolsChromeUI()?.openGraphModal?.('workspace');
      },
    },
    {
      type: 'item',
      label: t('Reference Note Pane'),
      run: () => {
        getToolsChromeUI()?.toggleReferencePane?.();
      },
    },
    {
      type: 'item',
      label: t('Command Palette'),
      run: () => {
        getToolsChromeUI()?.openCommandPalette?.();
      },
    },
    {
      type: 'item',
      label: t('Open from Git Server…'),
      run: () => {
        getToolsChromeUI()?.openGitCloneModal?.();
      },
    },
    {
      type: 'item',
      label: t('Manage Theme…'),
      run: () => {
        getToolsChromeUI()?.openExtensionsManager?.('installed');
      },
    },
    { type: 'separator' },
    {
      type: 'item',
      label: t('Export PDF…'),
      run: () => {
        getToolsChromeUI()?.exportPdf?.();
      },
    },
    {
      type: 'item',
      label: t('Print…'),
      run: () => {
        if (typeof window.print === 'function') {
          window.print();
        }
      },
    },
    { type: 'separator' },
    {
      type: 'item',
      label: t('Settings…'),
      run: () => {
        getToolsChromeUI()?.openSettings?.();
      },
    },
  ];

  const menu = createElement('div', 'markedit-chrome-panel markedit-tools-dropdown');
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', t('Tools'));

  for (const entry of entries) {
    if (entry.type === 'separator') {
      const sep = createElement('div', 'markedit-tools-dropdown-sep', menu);
      sep.setAttribute('role', 'separator');
      continue;
    }

    const item = createElement('button', 'markedit-tools-dropdown-item', menu);
    item.type = 'button';
    if (entry.checked !== undefined) {
      item.setAttribute('role', 'menuitemcheckbox');
      item.setAttribute('aria-checked', String(entry.checked));
    } else {
      item.setAttribute('role', 'menuitem');
    }

    const check = createElement('span', 'markedit-tools-dropdown-check', item, entry.checked === true ? '✓' : '');
    check.setAttribute('aria-hidden', 'true');
    createElement('span', 'markedit-tools-dropdown-label', item, entry.label);

    item.addEventListener('click', event => {
      event.stopPropagation();
      closeToolsMenu();
      entry.run();
    });
  }

  const hostRoot = document.querySelector('.markedit-chrome-root') ?? document.body;
  hostRoot.appendChild(menu);
  toolsMenuEl = menu;
  anchor.setAttribute('aria-expanded', 'true');

  positionDropdownMenu(menu, anchor);
  attachDropdownDismissListeners(menu, anchor);
}

function invokeHost(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  return (window as unknown as {
    __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
  }).__TAURI_INTERNALS__?.invoke;
}

function normalizePathKey(path: string | null): string | null {
  if (path === null || path.trim().length === 0) {
    return null;
  }
  return path.replace(/\\/g, '/').toLowerCase();
}

function titleForPath(filePath: string | null): string {
  if (filePath === null || filePath.trim().length === 0) {
    return 'Untitled';
  }
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || 'Untitled';
}

function defaultLineBreak(): string {
  return (window as unknown as { config?: { defaultLineBreak?: string } }).config?.defaultLineBreak ?? '\n';
}

function makeTabId(): string {
  const id = `tab-${nextTabSeq}`;
  nextTabSeq += 1;
  return id;
}

function createTabEditorState(doc: string, lineBreak: string): EditorState {
  const canUseFullExtensions = typeof (window.config as { theme?: unknown } | undefined)?.theme === 'string'
    && (window as unknown as { webModules?: unknown }).webModules !== undefined;
  return EditorState.create({
    doc,
    selection: EditorSelection.cursor(0),
    extensions: canUseFullExtensions ? extensions({ lineBreak }) : [history()],
  });
}

function sortTabsWithPinnedFirst(): void {
  const pinned = tabs.filter(t => t.pinned);
  const unpinned = tabs.filter(t => !t.pinned);
  tabs = [...pinned, ...unpinned];
}

function captureActiveTabSnapshot(): void {
  const active = tabs.find(t => t.id === activeTabId);
  if (active === undefined || isMediaTab(active)) {
    return;
  }
  const editor = tryGetEditor();
  if (editor !== null) {
    active.editorState = editor.state;
    active.scrollTop = editor.scrollDOM.scrollTop;
    active.scrollLeft = editor.scrollDOM.scrollLeft;
    active.isDirty = isContentDirty();
    active.historySnapshot = snapshotHistoryCleanState();
  }
  const meta = getStatusBarDocumentMeta();
  active.encoding = meta.encoding;
  active.lineEndings = meta.lineEndings;
  const docPath = getDocumentPath();
  if (docPath !== null && docPath !== active.filePath) {
    active.filePath = docPath;
    active.title = titleForPath(docPath);
  }
}

function syncTabsToHost(): void {
  const invoke = invokeHost();
  if (typeof invoke !== 'function') {
    return;
  }
  const active = tabs.find(t => t.id === activeTabId);
  const isMediaActive = isMediaTab(active);
  const editorText = isMediaActive
    ? ''
    : (active?.editorState?.doc.toString() ?? tryGetEditor()?.state.doc.toString());
  void (async () => {
    try {
      await invoke('sync_window_tabs', {
        tabs: tabs.map(t => ({
          tabId: t.id,
          path: t.filePath,
          pinned: t.pinned,
        })),
        activeTabId,
        activeFilePath: active?.filePath ?? null,
        activeIsDirty: isMediaActive ? false : (active?.isDirty ?? false),
        activeEncoding: active?.encoding ?? 'UTF-8',
        activeLineEndings: active?.lineEndings ?? 'CRLF',
        activeContent: editorText ?? '',
      });
    } catch {
      // Ignore when backend isn't attached (tests/standalone web).
    }
  })();
}

function ensureInitialTabFromEditor(): void {
  if (tabs.length > 0) {
    return;
  }
  const editor = tryGetEditor();
  const docPath = getDocumentPath();
  const meta = getStatusBarDocumentMeta();
  const tab: DocumentTab = {
    id: makeTabId(),
    title: titleForPath(docPath),
    filePath: docPath,
    isDirty: editor !== null ? isContentDirty() : false,
    pinned: false,
    scrollTop: editor?.scrollDOM.scrollTop ?? 0,
    scrollLeft: editor?.scrollDOM.scrollLeft ?? 0,
    encoding: meta.encoding,
    lineEndings: meta.lineEndings,
    editorState: editor?.state ?? null,
    historySnapshot: editor !== null ? snapshotHistoryCleanState() : null,
    lineBreak: defaultLineBreak(),
    lastAccessedAt: nextAccessedAt(),
  };
  tabs.push(tab);
  activeTabId = tab.id;
}

export function getOpenTabs(): DocumentTab[] {
  return [...tabs];
}

export function getActiveTab(): DocumentTab | null {
  return tabs.find(t => t.id === activeTabId) ?? null;
}

/** Returns workspace/absolute file paths mapped to their latest live in-memory editor text. */
export function getOpenTabTextMap(): Map<string, string> {
  const result = new Map<string, string>();
  const editor = tryGetEditor();
  for (const tab of tabs) {
    if (isMediaTab(tab)) {
      continue;
    }
    const rawPath = tab.filePath ?? (tab.id === activeTabId ? getDocumentPath() : null);
    if (rawPath === null || rawPath.trim().length === 0) {
      continue;
    }
    const normalized = rawPath.replace(/\\/g, '/');
    let text: string | null = null;
    if (tab.id === activeTabId && editor !== null) {
      text = editor.state.doc.toString();
    } else if (tab.editorState !== null) {
      text = tab.editorState.doc.toString();
    } else if (typeof tab.pendingText === 'string') {
      text = tab.pendingText;
    }
    if (text !== null) {
      result.set(normalized, text);
    }
  }
  return result;
}

export function renderDocumentTabs(): void {
  if (tabListEl === null || tabListEl.isConnected === false) {
    return;
  }
  ensureInitialTabFromEditor();
  tabListEl.innerHTML = '';

  for (const tab of tabs) {
    const isActive = tab.id === activeTabId;
    const kindClass = tab.kind === 'pdf'
      ? ' is-pdf-tab'
      : (tab.kind === 'image' ? ' is-image-tab' : '');
    const item = createElement(
      'div',
      `markedit-doc-tab${isActive ? ' is-active' : ''}${tab.pinned ? ' is-pinned' : ''}${tab.isDirty ? ' is-dirty' : ''}${kindClass}`,
      tabListEl,
    );
    item.setAttribute('role', 'tab');
    item.setAttribute('aria-selected', String(isActive));
    item.dataset.tabId = tab.id;
    item.title = tab.filePath ?? tab.title;

    if (tab.pinned) {
      const pinBadge = createElement('span', 'markedit-doc-tab-pin', item, '📌');
      pinBadge.setAttribute('aria-hidden', 'true');
    }

    if (tab.kind === 'pdf') {
      const pdfBadge = createElement('span', 'markedit-doc-tab-pdf-badge', item, 'PDF');
      pdfBadge.setAttribute('aria-hidden', 'true');
    } else if (tab.kind === 'image') {
      const imgBadge = createElement('span', 'markedit-doc-tab-image-badge', item, 'IMG');
      imgBadge.setAttribute('aria-hidden', 'true');
    }

    const label = createElement('span', 'markedit-doc-tab-title', item, tab.title);
    if (tab.isDirty) {
      createElement('span', 'markedit-doc-tab-dirty', item, '●');
    }

    if (!tab.pinned) {
      const closeBtn = createElement('button', 'markedit-doc-tab-close', item, '×');
      closeBtn.type = 'button';
      closeBtn.title = t('Close Tab');
      const displayTitle = tab.filePath === null && tab.title === 'Untitled' ? t('Untitled') : tab.title;
      closeBtn.setAttribute('aria-label', tf('Close {title}', { title: displayTitle }));
      closeBtn.addEventListener('click', event => {
        event.stopPropagation();
        void closeTab(tab.id);
      });
    }

    item.addEventListener('click', () => {
      switchTab(tab.id);
    });

    item.addEventListener('auxclick', event => {
      if (event.button === 1 && !tab.pinned) {
        event.preventDefault();
        void closeTab(tab.id);
      }
    });

    item.addEventListener('contextmenu', event => {
      event.preventDefault();
      event.stopPropagation();

      document.querySelectorAll('.markedit-doc-tab-context-backdrop').forEach(el => el.remove());
      const backdrop = createElement('div', 'markedit-chrome-context-backdrop markedit-doc-tab-context-backdrop');
      const menu = createElement('div', 'markedit-chrome-panel markedit-chrome-context-menu', backdrop);
      menu.style.left = `${event.clientX}px`;
      menu.style.top = `${event.clientY}px`;

      const closeMenu = () => {
        backdrop.remove();
        document.removeEventListener('keydown', onEscape, true);
      };
      const onEscape = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key === 'Escape') {
          closeMenu();
        }
      };
      document.addEventListener('keydown', onEscape, true);

      const menuActions: { label: string; enabled: boolean; run: () => void }[] = [
        { label: tab.pinned ? t('Unpin Tab') : t('Pin Tab'), enabled: true, run: () => togglePinTab(tab.id) },
        { label: t('Close Tab'), enabled: !tab.pinned, run: () => { void closeTab(tab.id); } },
        { label: t('Close Other Tabs'), enabled: tabs.length > 1, run: () => { void closeOtherTabs(tab.id); } },
        { label: t('Reopen Closed Tab'), enabled: closedTabs.length > 0, run: () => { void reopenLastClosedTab(); } },
      ];

      for (const entry of menuActions) {
        const row = createElement(
          'div',
          `markedit-chrome-context-item${entry.enabled ? '' : ' markedit-chrome-disabled'}`,
          menu,
          entry.label,
        );
        if (entry.enabled) {
          row.addEventListener('click', () => {
            closeMenu();
            entry.run();
          });
        }
      }

      backdrop.addEventListener('mousedown', e => {
        if (e.target === backdrop) {
          closeMenu();
        }
      });
      backdrop.addEventListener('contextmenu', e => {
        e.preventDefault();
        closeMenu();
      });
      (document.querySelector('.markedit-chrome-root') ?? document.body).appendChild(backdrop);

      const rect = menu.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const pad = 8;
        menu.style.left = `${Math.max(pad, Math.min(event.clientX, window.innerWidth - rect.width - pad))}px`;
        menu.style.top = `${Math.max(pad, Math.min(event.clientY, window.innerHeight - rect.height - pad))}px`;
      }
    });

    if (isActive && typeof label.scrollIntoView === 'function') {
      item.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    }
  }
}

async function applyTabToEditor(tab: DocumentTab): Promise<void> {
  suppressStateSync = true;
  try {
    if (tab.kind === 'pdf' && tab.filePath !== null) {
      document.body.classList.remove('markedit-viewing-image');
      hideImageViewer();
      setDocumentPath(tab.filePath);
      setStatusBarDocumentMeta({ encoding: 'PDF', lineEndings: '' });
      document.body.classList.add('markedit-viewing-pdf');
      void showPdfViewerForPath(tab.filePath);
      return;
    }

    if (tab.kind === 'image' && tab.filePath !== null) {
      document.body.classList.remove('markedit-viewing-pdf');
      hidePdfViewer();
      setDocumentPath(tab.filePath);
      setStatusBarDocumentMeta({ encoding: 'IMG', lineEndings: '' });
      document.body.classList.add('markedit-viewing-image');
      void showImageViewerForPath(tab.filePath);
      return;
    }

    document.body.classList.remove('markedit-viewing-pdf', 'markedit-viewing-image');
    hidePdfViewer();
    hideImageViewer();
    setDocumentPath(tab.filePath);
    setStatusBarDocumentMeta({ encoding: tab.encoding, lineEndings: tab.lineEndings });

    const editor = tryGetEditor();
    if (editor !== null) {
      if (tab.editorState === null) {
        const rawText = tab.pendingText ?? '';
        const lineBreak = getLineBreak(rawText, defaultLineBreak()) ?? defaultLineBreak();
        const normalized = normalizeLineBreaks(rawText, lineBreak);
        tab.lineBreak = lineBreak;
        tab.editorState = createTabEditorState(normalized, lineBreak);
        delete tab.pendingText;
      }

      editor.setState(tab.editorState);
      reconfigureLivePreviewForDocument();
      document.body.classList.toggle('markedit-mode-hybrid', getMarkdownPreviewMode() === 'editor' && isEditorLivePreview());

      if (tab.historySnapshot !== null) {
        restoreHistoryCleanState(tab.historySnapshot);
      } else {
        markContentClean();
        tab.historySnapshot = snapshotHistoryCleanState();
      }

      editor.focus();
      requestAnimationFrame(() => {
        editor.scrollDOM.scrollTo({ top: tab.scrollTop, left: tab.scrollLeft });
      });

      const docText = editor.state.doc.toString();
      window.dispatchEvent(new CustomEvent('markedit-editor-reset', { detail: { text: docText } }));
    } else if (tab.pendingText !== undefined) {
      await resetEditor(tab.pendingText);
      delete tab.pendingText;
    }
  } finally {
    suppressStateSync = false;
  }
}

export function switchTab(tabId: string): boolean {
  ensureInitialTabFromEditor();
  const target = tabs.find(t => t.id === tabId);
  if (target === undefined) {
    return false;
  }
  if (activeTabId === tabId) {
    renderDocumentTabs();
    return true;
  }

  captureActiveTabSnapshot();
  activeTabId = target.id;
  target.lastAccessedAt = nextAccessedAt();
  void applyTabToEditor(target);
  renderDocumentTabs();
  syncTabsToHost();
  return true;
}

async function openMediaInTab(
  kind: 'pdf' | 'image',
  options: {
    filePath: string;
    pinned?: boolean;
    id?: string;
    activate?: boolean;
  },
): Promise<DocumentTab> {
  ensureInitialTabFromEditor();
  const targetKey = normalizePathKey(options.filePath);
  if (targetKey !== null) {
    const existing = tabs.find(t => t.kind === kind && normalizePathKey(t.filePath) === targetKey);
    if (existing !== undefined) {
      if (options.activate !== false) {
        if (activeTabId === existing.id) {
          await applyTabToEditor(existing);
          renderDocumentTabs();
          syncTabsToHost();
        } else {
          switchTab(existing.id);
        }
      }
      return existing;
    }
  }

  captureActiveTabSnapshot();

  const currentOnly = tabs.length === 1 ? tabs[0] : undefined;
  const isCleanEmptyUntitled = currentOnly?.filePath === null
    && !isMediaTab(currentOnly)
    && !currentOnly.isDirty
    && !currentOnly.pinned
    && (currentOnly.editorState?.doc.length ?? 0) === 0;

  const newTab: DocumentTab = {
    id: options.id ?? makeTabId(),
    title: titleForPath(options.filePath),
    filePath: options.filePath,
    kind,
    isDirty: false,
    pinned: options.pinned ?? false,
    scrollTop: 0,
    scrollLeft: 0,
    encoding: kind === 'pdf' ? 'PDF' : 'IMG',
    lineEndings: '',
    editorState: null,
    historySnapshot: null,
    lineBreak: '\n',
    lastAccessedAt: nextAccessedAt(),
  };

  if (isCleanEmptyUntitled) {
    tabs = [newTab];
  } else {
    tabs.push(newTab);
  }
  sortTabsWithPinnedFirst();

  if (options.activate !== false) {
    activeTabId = newTab.id;
    await applyTabToEditor(newTab);
  }
  renderDocumentTabs();
  syncTabsToHost();
  return newTab;
}

export async function openPdfInTab(options: {
  filePath: string;
  pinned?: boolean;
  id?: string;
  activate?: boolean;
}): Promise<DocumentTab> {
  return openMediaInTab('pdf', options);
}

export async function openImageInTab(options: {
  filePath: string;
  pinned?: boolean;
  id?: string;
  activate?: boolean;
}): Promise<DocumentTab> {
  return openMediaInTab('image', options);
}

export async function openDocumentInTab(payload: TabOpenPayload): Promise<DocumentTab> {
  ensureInitialTabFromEditor();
  const targetKey = normalizePathKey(payload.filePath);
  if (targetKey !== null) {
    const existing = tabs.find(t => normalizePathKey(t.filePath) === targetKey);
    if (existing !== undefined) {
      // Update text cleanly if reloaded from disk while clean
      if (!existing.isDirty) {
        const lineBreak = getLineBreak(payload.text, defaultLineBreak()) ?? defaultLineBreak();
        const normalized = normalizeLineBreaks(payload.text, lineBreak);
        existing.lineBreak = lineBreak;
        existing.editorState = createTabEditorState(normalized, lineBreak);
        existing.historySnapshot = null;
        if (payload.encoding !== undefined) existing.encoding = payload.encoding;
        if (payload.lineEndings !== undefined) existing.lineEndings = payload.lineEndings;
      }
      if (payload.activate !== false) {
        if (activeTabId === existing.id) {
          if (!existing.isDirty) {
            await applyTabToEditor(existing);
          } else {
            tryGetEditor()?.focus();
          }
          renderDocumentTabs();
          syncTabsToHost();
        } else {
          switchTab(existing.id);
        }
      }
      return existing;
    }
  }

  captureActiveTabSnapshot();

  const currentOnly = tabs.length === 1 ? tabs[0] : undefined;
  const isCleanEmptyUntitled = currentOnly?.filePath === null
    && !currentOnly.isDirty
    && !currentOnly.pinned
    && (currentOnly.editorState?.doc.length ?? 0) === 0;

  const lineBreak = getLineBreak(payload.text, defaultLineBreak()) ?? defaultLineBreak();
  const normalized = normalizeLineBreaks(payload.text, lineBreak);
  const newTab: DocumentTab = {
    id: payload.id ?? makeTabId(),
    title: titleForPath(payload.filePath),
    filePath: payload.filePath,
    isDirty: false,
    pinned: payload.pinned ?? false,
    scrollTop: 0,
    scrollLeft: 0,
    encoding: payload.encoding ?? 'UTF-8',
    lineEndings: payload.lineEndings ?? 'CRLF',
    editorState: createTabEditorState(normalized, lineBreak),
    historySnapshot: null,
    lineBreak,
    lastAccessedAt: nextAccessedAt(),
  };

  if (isCleanEmptyUntitled) {
    tabs = [newTab];
  } else {
    tabs.push(newTab);
  }
  sortTabsWithPinnedFirst();

  if (payload.activate !== false) {
    activeTabId = newTab.id;
    await applyTabToEditor(newTab);
  }
  renderDocumentTabs();
  syncTabsToHost();
  return newTab;
}

function buildUntitledTab(options?: {
  content?: string;
  title?: string;
  cursorOffset?: number;
  dirty?: boolean;
}): DocumentTab {
  const meta = getStatusBarDocumentMeta();
  const lineBreak = defaultLineBreak();
  const initialContent = options?.content ?? '';
  let editorState = createTabEditorState(initialContent, lineBreak);
  if (options?.cursorOffset !== undefined) {
    const pos = Math.max(0, Math.min(options.cursorOffset, editorState.doc.length));
    editorState = editorState.update({ selection: { anchor: pos } }).state;
  }

  return {
    id: makeTabId(),
    title: options?.title ?? 'Untitled',
    filePath: null,
    isDirty: options?.dirty ?? false,
    pinned: false,
    scrollTop: 0,
    scrollLeft: 0,
    encoding: meta.encoding,
    lineEndings: meta.lineEndings,
    editorState,
    historySnapshot: null,
    lineBreak,
    lastAccessedAt: nextAccessedAt(),
  };
}

export function createNewTab(options?: {
  content?: string;
  title?: string;
  cursorOffset?: number;
  dirty?: boolean;
}): DocumentTab {
  ensureInitialTabFromEditor();
  captureActiveTabSnapshot();

  const tab = buildUntitledTab(options);
  tabs.push(tab);
  sortTabsWithPinnedFirst();
  activeTabId = tab.id;
  void applyTabToEditor(tab);
  renderDocumentTabs();
  syncTabsToHost();
  return tab;
}

export async function closeTab(tabId: string, options: { force?: boolean } = {}): Promise<boolean> {
  ensureInitialTabFromEditor();
  const index = tabs.findIndex(t => t.id === tabId);
  if (index === -1) {
    return false;
  }

  captureActiveTabSnapshot();
  const target = tabs[index];

  if (target.isDirty && options.force !== true) {
    const ui = window.chromeUI;
    if (ui !== undefined) {
      const displayTitle = target.filePath === null && target.title === 'Untitled' ? t('Untitled') : target.title;
      const choice = await ui.showAlert({
        title: t('Unsaved Changes'),
        message: tf('"{title}" has unsaved changes. Do you want to save them before closing?', { title: displayTitle }),
        buttons: [t('Save'), t("Don't Save"), t('Cancel')],
      });
      if (choice === 2) {
        return false;
      }
      if (choice === 0) {
        if (activeTabId !== target.id) {
          switchTab(target.id);
        }
        const invoke = invokeHost();
        if (typeof invoke === 'function') {
          const saved = await invoke('save_document_content', {
            text: tryGetEditor()?.state.doc.toString() ?? '',
            saveAs: false,
          });
          if (saved !== true) {
            return false;
          }
          target.isDirty = false;
        }
      }
    }
  }

  if (target.kind === 'pdf') {
    releasePdfViewerPath(target.filePath);
  } else if (target.kind === 'image') {
    releaseImageViewerPath(target.filePath);
  }
  const closedText = target.editorState?.doc.toString() ?? target.pendingText ?? '';
  closedTabs.unshift({
    title: target.title,
    filePath: target.filePath,
    kind: target.kind,
    pinned: target.pinned,
    text: closedText,
    encoding: target.encoding,
    lineEndings: target.lineEndings,
  });
  if (closedTabs.length > MAX_CLOSED_TABS) {
    closedTabs = closedTabs.slice(0, MAX_CLOSED_TABS);
  }

  tabs.splice(index, 1);

  if (tabs.length === 0) {
    // Build a clean Untitled tab directly without calling ensureInitialTabFromEditor(),
    // which would otherwise re-capture the just-closed editor text into a duplicate tab.
    const freshTab = buildUntitledTab();
    tabs = [freshTab];
    activeTabId = freshTab.id;
    await applyTabToEditor(freshTab);
    renderDocumentTabs();
    syncTabsToHost();
    return true;
  }

  if (activeTabId === target.id) {
    const chosen = [...tabs].sort((a, b) => b.lastAccessedAt - a.lastAccessedAt)[0];
    activeTabId = chosen.id;
    chosen.lastAccessedAt = nextAccessedAt();
    await applyTabToEditor(chosen);
  }

  renderDocumentTabs();
  syncTabsToHost();
  return true;
}

export async function closeOtherTabs(keepTabId: string): Promise<void> {
  const others = tabs.filter(t => t.id !== keepTabId && !t.pinned).map(t => t.id);
  for (const id of others) {
    const ok = await closeTab(id);
    if (!ok) {
      break;
    }
  }
}

function matchesTabTargetPath(filePath: string | null, targetPath: string, isDir: boolean): boolean {
  const key = normalizePathKey(filePath);
  const targetKey = normalizePathKey(targetPath)?.replace(/\/+$/, '') ?? null;
  if (key === null || targetKey === null) {
    return false;
  }
  return isDir ? key === targetKey || key.startsWith(`${targetKey}/`) : key === targetKey;
}

export function closeTabsForPath(targetPath: string, isDir: boolean): void {
  if (tabs.length === 0) {
    return;
  }
  const removed = tabs.filter(t => matchesTabTargetPath(t.filePath, targetPath, isDir));
  if (removed.length === 0) {
    return;
  }
  for (const tab of removed) {
    if (tab.kind === 'pdf') {
      releasePdfViewerPath(tab.filePath);
    } else if (tab.kind === 'image') {
      releaseImageViewerPath(tab.filePath);
    }
  }
  const activeWasRemoved = removed.some(t => t.id === activeTabId);
  tabs = tabs.filter(t => !matchesTabTargetPath(t.filePath, targetPath, isDir));
  if (tabs.length === 0) {
    const freshTab = buildUntitledTab();
    tabs = [freshTab];
    activeTabId = freshTab.id;
    void applyTabToEditor(freshTab);
  } else if (activeWasRemoved) {
    const chosen = [...tabs].sort((a, b) => b.lastAccessedAt - a.lastAccessedAt)[0];
    activeTabId = chosen.id;
    chosen.lastAccessedAt = nextAccessedAt();
    void applyTabToEditor(chosen);
  }
  renderDocumentTabs();
  syncTabsToHost();
}

export function updateTabsForRename(oldPath: string, newPath: string, isDir: boolean): void {
  if (tabs.length === 0) {
    return;
  }
  const oldNorm = oldPath.replace(/\\/g, '/').replace(/\/+$/, '');
  const newNorm = newPath.replace(/\\/g, '/').replace(/\/+$/, '');
  const oldKey = oldNorm.toLowerCase();
  let changed = false;
  let activeNewPath: string | null = null;

  for (const tab of tabs) {
    if (tab.filePath === null) {
      continue;
    }
    const tabNorm = tab.filePath.replace(/\\/g, '/');
    const tabKey = tabNorm.toLowerCase();
    if (!isDir && tabKey === oldKey) {
      tab.filePath = newPath;
      tab.title = titleForPath(newPath);
      changed = true;
      if (tab.id === activeTabId) {
        activeNewPath = newPath;
      }
    } else if (isDir && (tabKey === oldKey || tabKey.startsWith(`${oldKey}/`))) {
      const suffix = tabNorm.slice(oldNorm.length);
      const updatedPath = `${newNorm}${suffix}`;
      tab.filePath = updatedPath;
      tab.title = titleForPath(updatedPath);
      changed = true;
      if (tab.id === activeTabId) {
        activeNewPath = updatedPath;
      }
    }
  }

  if (!changed) {
    return;
  }
  if (activeNewPath !== null) {
    setDocumentPath(activeNewPath);
  }
  renderDocumentTabs();
  syncTabsToHost();
}

export async function reopenLastClosedTab(): Promise<boolean> {
  const entry = closedTabs.shift();
  if (entry === undefined) {
    return false;
  }

  if (entry.kind === 'pdf' && entry.filePath !== null) {
    await openPdfInTab({ filePath: entry.filePath, pinned: entry.pinned });
    return true;
  }
  if (entry.kind === 'image' && entry.filePath !== null) {
    await openImageInTab({ filePath: entry.filePath, pinned: entry.pinned });
    return true;
  }

  if (entry.filePath !== null) {
    const invoke = invokeHost();
    if (typeof invoke === 'function') {
      try {
        const reply = await invoke('read_tab_file', { path: entry.filePath }) as {
          text: string;
          filePath: string;
          encoding: string;
          lineEndings: string;
        };
        await openDocumentInTab({
          filePath: reply.filePath,
          text: reply.text,
          encoding: reply.encoding,
          lineEndings: reply.lineEndings,
          pinned: entry.pinned,
        });
        return true;
      } catch {
        // Fallback to closed snapshot text if disk read fails
      }
    }
  }

  await openDocumentInTab({
    filePath: entry.filePath,
    text: entry.text,
    encoding: entry.encoding,
    lineEndings: entry.lineEndings,
    pinned: entry.pinned,
  });
  return true;
}

export function togglePinTab(tabId: string): void {
  const tab = tabs.find(t => t.id === tabId);
  if (tab === undefined) {
    return;
  }
  tab.pinned = !tab.pinned;
  sortTabsWithPinnedFirst();
  renderDocumentTabs();
  syncTabsToHost();
}

let accessClock = 0;

/** Strictly increasing access time so rapid switches cannot tie and MRU order stays deterministic. */
function nextAccessedAt(): number {
  accessClock = Math.max(Date.now(), accessClock + 1);
  return accessClock;
}

export function cycleTabMru(direction: 1 | -1 = 1): boolean {
  if (tabs.length <= 1) {
    return false;
  }
  const mruSorted = [...tabs].sort((a, b) => b.lastAccessedAt - a.lastAccessedAt);
  const idx = mruSorted.findIndex(t => t.id === activeTabId);
  const target = mruSorted[(idx + (direction === 1 ? 1 : mruSorted.length - 1)) % mruSorted.length];
  return switchTab(target.id);
}

export function stepAdjacentTab(direction: 1 | -1): boolean {
  if (tabs.length <= 1) {
    return false;
  }
  const idx = tabs.findIndex(t => t.id === activeTabId);
  if (idx === -1) {
    return false;
  }
  const nextIdx = (idx + direction + tabs.length) % tabs.length;
  return switchTab(tabs[nextIdx].id);
}

export async function restoreSessionTabs(): Promise<void> {
  const invoke = invokeHost();
  if (typeof invoke !== 'function') {
    return;
  }
  try {
    const reply = await invoke('get_restored_window_tabs') as [RestoredTabDto[], string | null] | null;
    if (reply === null || !Array.isArray(reply)) {
      return;
    }
    const [restoredList, savedActiveId] = reply;
    if (!Array.isArray(restoredList) || restoredList.length === 0) {
      return;
    }

    let firstTabId: string | null = null;
    for (const dto of restoredList) {
      if (dto.path === null || dto.path.trim().length === 0) {
        continue;
      }
      if (isPdfFilePath(dto.path)) {
        const opened = await openPdfInTab({
          id: dto.tabId,
          filePath: dto.path,
          pinned: dto.pinned,
          activate: false,
        });
        if (firstTabId === null) {
          firstTabId = opened.id;
        }
        continue;
      }
      if (isImageFilePath(dto.path)) {
        const opened = await openImageInTab({
          id: dto.tabId,
          filePath: dto.path,
          pinned: dto.pinned,
          activate: false,
        });
        if (firstTabId === null) {
          firstTabId = opened.id;
        }
        continue;
      }
      try {
        const fileReply = await invoke('read_tab_file', { path: dto.path }) as {
          text: string;
          filePath: string;
          encoding: string;
          lineEndings: string;
        };
        const opened = await openDocumentInTab({
          id: dto.tabId,
          filePath: fileReply.filePath,
          text: fileReply.text,
          encoding: fileReply.encoding,
          lineEndings: fileReply.lineEndings,
          pinned: dto.pinned,
          activate: false,
        });
        if (firstTabId === null) {
          firstTabId = opened.id;
        }
      } catch {
        // Missing or unreadable file skipped cleanly.
      }
    }

    const activeTarget = restoredList.find(item => item.tabId === savedActiveId)?.tabId ?? firstTabId;
    if (activeTarget !== null) {
      switchTab(activeTarget);
    }
  } catch {
    // Ignore restore failure in standalone tests.
  }
}

export function refreshActiveTabStateFromEditor(): void {
  if (suppressStateSync) {
    return;
  }
  ensureInitialTabFromEditor();
  const active = tabs.find(t => t.id === activeTabId);
  if (active === undefined || isMediaTab(active)) {
    return;
  }
  const editor = tryGetEditor();
  const dirty = editor !== null ? isContentDirty() : false;
  const docPath = getDocumentPath();
  const pathChanged = docPath !== active.filePath;
  const dirtyChanged = dirty !== active.isDirty;

  active.isDirty = dirty;
  if (pathChanged) {
    active.filePath = docPath;
    active.title = titleForPath(docPath);
  }
  if (dirtyChanged || pathChanged) {
    renderDocumentTabs();
  }
}

export function resetTabsForTesting(): void {
  closeToolsMenu();
  if (viewStateListener !== null) {
    window.removeEventListener('markedit-view-state-changed', viewStateListener);
    viewStateListener = null;
  }
  if (frontmatterChangeListener !== null) {
    window.removeEventListener('markedit-frontmatter-changed', frontmatterChangeListener);
    frontmatterChangeListener = null;
  }
  tabs = [];
  closedTabs = [];
  activeTabId = null;
  nextTabSeq = 1;
  tabListEl = null;
  propertiesBtnEl = null;
  hybridBtnEl = null;
  toolsBtnEl = null;
  listenersAttached = false;
  suppressStateSync = false;
}

export function initDocumentTabs(container?: HTMLElement | null): HTMLElement {
  const workspaceCol = container ?? document.getElementById('markedit-workspace-column');
  const firstChild = workspaceCol?.firstElementChild ?? null;
  const host = workspaceCol ?? document.body;

  const existing = document.getElementById(TAB_STRIP_ID);
  if (existing !== null) {
    tabListEl = existing.querySelector('.markedit-doc-tab-list');
    propertiesBtnEl = existing.querySelector('.markedit-properties-btn');
    hybridBtnEl = existing.querySelector('.markedit-hybrid-toggle-btn');
    toolsBtnEl = existing.querySelector('.markedit-tools-menu-btn');
    syncPropertiesBtnState();
    syncHybridBtnState();
    renderDocumentTabs();
    return existing;
  }

  const strip = createElement('div', 'markedit-doc-tab-strip');
  strip.id = TAB_STRIP_ID;
  strip.setAttribute('role', 'tablist');
  strip.setAttribute('aria-label', t('Open Documents'));

  const list = createElement('div', 'markedit-doc-tab-list', strip);
  list.addEventListener('dblclick', event => {
    if (event.target === list) {
      createNewTab();
    }
  });

  const addBtn = createElement('button', 'markedit-doc-tab-new-btn', strip, '+');
  addBtn.type = 'button';
  addBtn.title = t('New Tab');
  addBtn.setAttribute('aria-label', t('New Tab'));
  addBtn.addEventListener('click', () => {
    createNewTab();
  });

  if (!isNativeAppleSwiftHost()) {
    const actions = createElement('div', 'markedit-doc-tab-actions', strip);
    const sep = createElement('span', 'markedit-doc-tab-actions-sep', actions);
    sep.setAttribute('aria-hidden', 'true');

    const propsBtn = createElement(
      'button',
      'markedit-doc-tab-action-btn markedit-properties-btn',
      actions,
    );
    propsBtn.type = 'button';
    propsBtn.setAttribute('aria-label', t('Document Properties (YAML)'));
    propsBtn.appendChild(buildPropertiesIcon());
    propsBtn.addEventListener('click', () => {
      getToolsChromeUI()?.openDocumentProperties?.();
    });
    propertiesBtnEl = propsBtn;
    syncPropertiesBtnState();

    const hybridBtn = createElement(
      'button',
      'markedit-doc-tab-action-btn markedit-hybrid-toggle-btn',
      actions,
    );
    hybridBtn.type = 'button';
    hybridBtn.setAttribute('aria-label', t('Hybrid View (Live Preview in Editor)'));
    hybridBtn.appendChild(buildHybridToggleIcon());
    wireHybridToggleButton(hybridBtn, () => {
      getToolsChromeUI()?.toggleEditorLivePreview?.();
    });
    hybridBtnEl = hybridBtn;
    syncHybridBtnState();

    const toolsBtn = createElement(
      'button',
      'markedit-doc-tab-action-btn markedit-tools-menu-btn',
      actions,
    );
    toolsBtn.type = 'button';
    toolsBtn.title = t('Tools');
    toolsBtn.setAttribute('aria-label', t('Tools'));
    toolsBtn.setAttribute('aria-haspopup', 'menu');
    toolsBtn.setAttribute('aria-expanded', 'false');
    toolsBtn.appendChild(buildEllipsisCircleIcon());
    toolsBtn.addEventListener('click', event => {
      event.stopPropagation();
      openToolsMenu(toolsBtn);
    });
    toolsBtnEl = toolsBtn;
  } else {
    propertiesBtnEl = null;
    hybridBtnEl = null;
    toolsBtnEl = null;
  }

  if (firstChild !== null && workspaceCol !== null) {
    workspaceCol.insertBefore(strip, firstChild);
  } else {
    host.appendChild(strip);
  }

  tabListEl = list;

  if (!listenersAttached) {
    listenersAttached = true;

    viewStateListener = (event: Event) => {
      const detail = (event as CustomEvent<{ livePreview?: boolean }>).detail;
      if (typeof detail.livePreview === 'boolean') {
        syncHybridBtnState(detail.livePreview);
      } else {
        syncHybridBtnState();
      }
    };
    window.addEventListener('markedit-view-state-changed', viewStateListener);

    frontmatterChangeListener = () => {
      syncPropertiesBtnState();
    };
    window.addEventListener('markedit-frontmatter-changed', frontmatterChangeListener);

    window.addEventListener('markedit-selection-change', () => {
      refreshActiveTabStateFromEditor();
      syncPropertiesBtnState();
    });
    window.addEventListener('markedit-editor-reset', () => {
      refreshActiveTabStateFromEditor();
      syncPropertiesBtnState();
    });
    onDocumentPathChange(() => {
      refreshActiveTabStateFromEditor();
      syncPropertiesBtnState();
    });

    window.addEventListener('markedit-language-changed', () => {
      strip.setAttribute('aria-label', t('Open Documents'));
      addBtn.title = t('New Tab');
      addBtn.setAttribute('aria-label', t('New Tab'));
      if (toolsBtnEl !== null) {
        toolsBtnEl.title = t('Tools');
        toolsBtnEl.setAttribute('aria-label', t('Tools'));
      }
      syncPropertiesBtnState();
      syncHybridBtnState();
      renderDocumentTabs();
    });

    window.addEventListener('keydown', event => {
      if (event.ctrlKey && event.key === 'Tab' && !event.metaKey && !event.altKey) {
        if (cycleTabMru(event.shiftKey ? -1 : 1)) {
          event.preventDefault();
          event.stopPropagation();
        }
      }
    }, true);

    Object.defineProperty(window, '__markeditOpenDocumentTab__', {
      configurable: true,
      value: (payload: TabOpenPayload) => {
        if (payload.filePath !== null && (payload.kind === 'image' || isImageFilePath(payload.filePath))) {
          void openImageInTab({
            filePath: payload.filePath,
            pinned: payload.pinned,
            id: payload.id,
            activate: payload.activate,
          });
          return;
        }
        if (payload.filePath !== null && (payload.kind === 'pdf' || isPdfFilePath(payload.filePath))) {
          void openPdfInTab({
            filePath: payload.filePath,
            pinned: payload.pinned,
            id: payload.id,
            activate: payload.activate,
          });
          return;
        }
        void openDocumentInTab(payload);
      },
    });
  }

  renderDocumentTabs();
  return strip;
}
