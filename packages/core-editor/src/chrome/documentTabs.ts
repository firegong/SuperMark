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
import { getStatusBarDocumentMeta, setStatusBarDocumentMeta } from './statusBar';
import { createElement } from './utils';

export interface DocumentTab {
  id: string;
  title: string;
  filePath: string | null;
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
  encoding?: string;
  lineEndings?: string;
  pinned?: boolean;
  id?: string;
  activate?: boolean;
}

interface ClosedTabEntry {
  title: string;
  filePath: string | null;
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
let tabs: DocumentTab[] = [];
let activeTabId: string | null = null;
let closedTabs: ClosedTabEntry[] = [];
let nextTabSeq = 1;
let listenersAttached = false;
let suppressStateSync = false;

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
  if (active === undefined) {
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
  const editorText = active?.editorState?.doc.toString() ?? tryGetEditor()?.state.doc.toString();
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
        activeIsDirty: active?.isDirty ?? false,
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

export function renderDocumentTabs(): void {
  if (tabListEl === null || tabListEl.isConnected === false) {
    return;
  }
  ensureInitialTabFromEditor();
  tabListEl.innerHTML = '';

  for (const tab of tabs) {
    const isActive = tab.id === activeTabId;
    const item = createElement(
      'div',
      `markedit-doc-tab${isActive ? ' is-active' : ''}${tab.pinned ? ' is-pinned' : ''}${tab.isDirty ? ' is-dirty' : ''}`,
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

    const label = createElement('span', 'markedit-doc-tab-title', item, tab.title);
    if (tab.isDirty) {
      createElement('span', 'markedit-doc-tab-dirty', item, '●');
    }

    if (!tab.pinned) {
      const closeBtn = createElement('button', 'markedit-doc-tab-close', item, '×');
      closeBtn.type = 'button';
      closeBtn.title = 'Close Tab';
      closeBtn.setAttribute('aria-label', `Close ${tab.title}`);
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

      const menuActions: { label: string; enabled: boolean; run: () => void }[] = [
        { label: tab.pinned ? 'Unpin Tab' : 'Pin Tab', enabled: true, run: () => togglePinTab(tab.id) },
        { label: 'Close Tab', enabled: !tab.pinned, run: () => { void closeTab(tab.id); } },
        { label: 'Close Other Tabs', enabled: tabs.length > 1, run: () => { void closeOtherTabs(tab.id); } },
        { label: 'Reopen Closed Tab', enabled: closedTabs.length > 0, run: () => { void reopenLastClosedTab(); } },
      ];

      for (const entry of menuActions) {
        const row = createElement(
          'div',
          `markedit-chrome-context-item${entry.enabled ? '' : ' is-disabled'}`,
          menu,
          entry.label,
        );
        if (entry.enabled) {
          row.addEventListener('click', () => {
            backdrop.remove();
            entry.run();
          });
        }
      }

      backdrop.addEventListener('mousedown', e => {
        if (e.target === backdrop) {
          backdrop.remove();
        }
      });
      (document.querySelector('.markedit-chrome-root') ?? document.body).appendChild(backdrop);
    });

    if (isActive && typeof label.scrollIntoView === 'function') {
      item.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    }
  }
}

async function applyTabToEditor(tab: DocumentTab): Promise<void> {
  suppressStateSync = true;
  try {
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
      const choice = await ui.showAlert({
        title: 'Unsaved Changes',
        message: `"${target.title}" has unsaved changes. Do you want to save them before closing?`,
        buttons: ['Save', "Don't Save", 'Cancel'],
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

  const closedText = target.editorState?.doc.toString() ?? target.pendingText ?? '';
  closedTabs.unshift({
    title: target.title,
    filePath: target.filePath,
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

export async function reopenLastClosedTab(): Promise<boolean> {
  const entry = closedTabs.shift();
  if (entry === undefined) {
    return false;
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
  if (active === undefined) {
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
  tabs = [];
  closedTabs = [];
  activeTabId = null;
  nextTabSeq = 1;
  tabListEl = null;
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
    renderDocumentTabs();
    return existing;
  }

  const strip = createElement('div', 'markedit-doc-tab-strip');
  strip.id = TAB_STRIP_ID;
  strip.setAttribute('role', 'tablist');
  strip.setAttribute('aria-label', 'Open Documents');

  const list = createElement('div', 'markedit-doc-tab-list', strip);
  list.addEventListener('dblclick', event => {
    if (event.target === list) {
      createNewTab();
    }
  });

  const addBtn = createElement('button', 'markedit-doc-tab-new-btn', strip, '+');
  addBtn.type = 'button';
  addBtn.title = 'New Tab';
  addBtn.setAttribute('aria-label', 'New Tab');
  addBtn.addEventListener('click', () => {
    createNewTab();
  });

  if (firstChild !== null && workspaceCol !== null) {
    workspaceCol.insertBefore(strip, firstChild);
  } else {
    host.appendChild(strip);
  }

  tabListEl = list;

  if (!listenersAttached) {
    listenersAttached = true;

    window.addEventListener('markedit-selection-change', () => {
      refreshActiveTabStateFromEditor();
    });
    window.addEventListener('markedit-editor-reset', () => {
      refreshActiveTabStateFromEditor();
    });
    onDocumentPathChange(() => {
      refreshActiveTabStateFromEditor();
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
        void openDocumentInTab(payload);
      },
    });
  }

  renderDocumentTabs();
  return strip;
}
