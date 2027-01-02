import { getDocumentPath, onDocumentPathChange } from '../common/documentPath';
import {
  addOrUpdateBookmark,
  areSameBookmarkPaths,
  deleteBookmarkById,
  ensureBookmarksLoaded,
  extractAnchorTextForLine,
  getBookmarkTagMeta,
  getBookmarksForDocument,
  getCachedBookmarks,
  getConfiguredBookmarkTags,
  getCustomBookmarkTags,
  loadBookmarks,
  onBookmarksChange,
  resolveBookmarkFullPath,
  resolveBookmarkLine,
  saveBookmarks,
  toStoredBookmarkPath,
  updateBookmarkLineIfChanged,
  type BookmarkEntry,
} from './bookmarks';
import { createButton, createElement, setupModalTitleBar } from './utils';
import { t, tf } from './i18n';

export interface BookmarkHostHooks {
  getFolderPath: () => string | null;
  getPreviewMode: () => 'editor' | 'preview' | 'split';
  getPreviewCenterLine: () => number;
  getPreviewSelectionAnchor: () => { line: number; anchorText: string } | null;
  scrollEditorToLine: (line: number, align?: 'start' | 'center', options?: { select?: boolean; focus?: boolean }) => boolean;
  scrollPreviewToLine: (line: number, align?: 'start' | 'center') => boolean;
  closeMobileSidebar: () => void;
  openBookmarksSidebarTab: () => void;
}

export interface OpenBookmarkPickerOptions {
  line?: number;
  anchorText?: string;
  fromPreviewSelection?: boolean;
}

const defaultHooks: BookmarkHostHooks = {
  getFolderPath: () => {
    const folder = (window as unknown as { __markeditCurrentFolderPath?: unknown }).__markeditCurrentFolderPath;
    return typeof folder === 'string' && folder.trim().length > 0 ? folder : null;
  },
  getPreviewMode: () => window.chromeUI?.getMarkdownPreviewMode() ?? 'editor',
  getPreviewCenterLine: () => 0,
  getPreviewSelectionAnchor: () => null,
  scrollEditorToLine: () => false,
  scrollPreviewToLine: () => false,
  closeMobileSidebar: () => {
    if ((window as unknown as { __SUPERMARK_IPHONE__?: boolean }).__SUPERMARK_IPHONE__ === true) {
      window.chromeUI?.toggleSidebar(false);
    }
  },
  openBookmarksSidebarTab: () => {
    window.chromeUI?.openBookmarksPanel?.();
  },
};

let hooks: BookmarkHostHooks = defaultHooks;
let activePickerClose: (() => void) | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

export function configureBookmarkPanelHooks(nextHooks: Partial<BookmarkHostHooks>): void {
  hooks = { ...hooks, ...nextHooks };
}

function tauriInvoke(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  return (window as unknown as {
    __TAURI_INTERNALS__?: {
      invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
    };
  }).__TAURI_INTERNALS__?.invoke;
}

function getEditorText(): string {
  const core = window.webModules.core as unknown as { getEditorText?: () => string } | undefined;
  if (core?.getEditorText !== undefined) {
    return core.getEditorText();
  }
  const editor = window.editor as typeof window.editor | undefined;
  return editor?.state.doc.toString() ?? '';
}

function getCursorLocation(): { line: number; anchorText: string } {
  const editor = window.editor as typeof window.editor | undefined;
  const docText = getEditorText();
  if (editor === undefined) {
    return { line: 0, anchorText: extractAnchorTextForLine(docText, 0) };
  }
  const main = editor.state.selection.main;
  const lineObj = editor.state.doc.lineAt(main.head);
  const line = Math.max(0, lineObj.number - 1);
  if (!main.empty) {
    const selected = editor.state.doc.sliceString(main.from, main.to).replace(/\s+/g, ' ').trim();
    if (selected.length > 0) {
      return { line, anchorText: selected.slice(0, 100) };
    }
  }
  return { line, anchorText: extractAnchorTextForLine(docText, line) };
}

function baseName(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

function resolveTargetLocation(options: OpenBookmarkPickerOptions = {}): {
  filePath: string;
  folderPath: string | null;
  line: number;
  anchorText: string;
} | null {
  const filePath = getDocumentPath();
  if (filePath === null || filePath.trim() === '') {
    showBookmarkToast(t('Save or open a document first.'));
    return null;
  }
  const folderPath = hooks.getFolderPath();
  const docText = getEditorText();

  if (options.line !== undefined) {
    const line = Math.max(0, Math.floor(options.line));
    const anchorText = options.anchorText !== undefined && options.anchorText.trim().length > 0
      ? options.anchorText.trim().slice(0, 100)
      : extractAnchorTextForLine(docText, line);
    return { filePath, folderPath, line, anchorText };
  }

  if (options.fromPreviewSelection === true) {
    const previewSel = hooks.getPreviewSelectionAnchor();
    if (previewSel !== null) {
      return {
        filePath,
        folderPath,
        line: previewSel.line,
        anchorText: previewSel.anchorText.slice(0, 100),
      };
    }
  }

  const mode = hooks.getPreviewMode();
  if (mode === 'preview') {
    const previewSel = hooks.getPreviewSelectionAnchor();
    if (previewSel !== null) {
      return {
        filePath,
        folderPath,
        line: previewSel.line,
        anchorText: previewSel.anchorText.slice(0, 100),
      };
    }
    const line = Math.max(0, Math.floor(hooks.getPreviewCenterLine()));
    return {
      filePath,
      folderPath,
      line,
      anchorText: extractAnchorTextForLine(docText, line),
    };
  }

  const cursor = getCursorLocation();
  return { filePath, folderPath, line: cursor.line, anchorText: cursor.anchorText };
}

export function showBookmarkToast(message: string): void {
  const existing = document.querySelector<HTMLElement>('.markedit-bookmark-toast');
  if (existing !== null) {
    existing.remove();
  }
  if (toastTimer !== null) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  const toast = createElement('div', 'markedit-bookmark-toast', document.body, message);
  requestAnimationFrame(() => {
    toast.classList.add('is-visible');
  });
  toastTimer = setTimeout(() => {
    toast.classList.remove('is-visible');
    setTimeout(() => {
      toast.remove();
    }, 220);
  }, 1800);
}

export async function markCurrentAsNextRead(options: OpenBookmarkPickerOptions = {}): Promise<boolean> {
  const target = resolveTargetLocation(options);
  if (target === null) {
    return false;
  }
  await addOrUpdateBookmark({
    filePath: target.filePath,
    folderPath: target.folderPath,
    line: target.line,
    anchorText: target.anchorText,
    tag: 'reading',
  });
  showBookmarkToast(tf('Saved Next Read (L{line})', { line: target.line + 1 }));
  return true;
}

export async function jumpToBookmark(entry: BookmarkEntry): Promise<void> {
  const folderPath = hooks.getFolderPath();
  const fullPath = resolveBookmarkFullPath(entry.path, folderPath);
  const activeDoc = getDocumentPath();
  const invoke = tauriInvoke();

  if (!areSameBookmarkPaths(activeDoc, fullPath) && invoke !== undefined) {
    try {
      await invoke('open_document', { path: fullPath });
      await new Promise(resolve => setTimeout(resolve, 220));
    } catch (error) {
      console.error('[MarkEdit] Failed to open bookmarked document:', error);
      showBookmarkToast(tf('File not found: {name}', { name: baseName(entry.path) }));
      return;
    }
  }

  const docText = getEditorText();
  const resolvedLine = resolveBookmarkLine(docText, entry);
  if (resolvedLine !== entry.line) {
    void updateBookmarkLineIfChanged(entry.id, resolvedLine, folderPath);
  }

  const mode = hooks.getPreviewMode();
  if (mode === 'preview') {
    hooks.scrollPreviewToLine(resolvedLine, 'center');
  } else {
    hooks.scrollEditorToLine(resolvedLine, 'center', { select: true, focus: true });
    if (mode === 'split') {
      hooks.scrollPreviewToLine(resolvedLine, 'center');
    }
  }

  hooks.closeMobileSidebar();
}

export async function jumpToNextReadPosition(): Promise<boolean> {
  const folderPath = hooks.getFolderPath();
  const entries = await ensureBookmarksLoaded(folderPath);
  const activeDoc = getDocumentPath();
  const storedDoc = activeDoc === null ? null : toStoredBookmarkPath(activeDoc, folderPath);

  const readingForDoc = storedDoc === null
    ? undefined
    : entries.find(entry => entry.tag === 'reading' && entry.path === storedDoc);
  const fallbackReading = entries.find(entry => entry.tag === 'reading');
  const target = readingForDoc ?? fallbackReading;
  if (target === undefined) {
    showBookmarkToast(t('No saved Next Read position.'));
    return false;
  }
  await jumpToBookmark(target);
  return true;
}

export function openBookmarkTagPicker(options: OpenBookmarkPickerOptions = {}): void {
  const target = resolveTargetLocation(options);
  if (target === null) {
    return;
  }

  activePickerClose?.();

  const modalHost = document.querySelector<HTMLElement>('.markedit-chrome-root') ?? document.body;
  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop markedit-bookmark-modal-backdrop', modalHost);
  const dialog = createElement('div', 'markedit-chrome-panel markedit-chrome-modal markedit-bookmark-modal', backdrop);

  const close = () => {
    document.removeEventListener('keydown', onKeyDown, true);
    backdrop.remove();
    if (activePickerClose === close) {
      activePickerClose = null;
    }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  };
  document.addEventListener('keydown', onKeyDown, true);
  backdrop.addEventListener('click', event => {
    if (event.target === backdrop) {
      close();
    }
  });
  activePickerClose = close;

  const titleRow = createElement('div', 'markedit-chrome-settings-title-row markedit-bookmark-modal-title-row', dialog);
  const titleEl = createElement('div', 'markedit-chrome-settings-title', titleRow, t('Bookmark / Tag'));
  setupModalTitleBar(titleRow, titleEl, close, { centeredTitle: false });

  const body = createElement('div', 'markedit-bookmark-modal-body', dialog);

  const summary = createElement('div', 'markedit-bookmark-modal-summary', body);
  createElement('span', 'markedit-bookmark-modal-loc', summary, `${baseName(target.filePath)} · L${target.line + 1}`);
  if (target.anchorText.length > 0) {
    createElement('div', 'markedit-bookmark-modal-excerpt', summary, target.anchorText);
  }

  const noteInput = createElement('input', 'markedit-chrome-input markedit-bookmark-modal-input') as HTMLInputElement;
  noteInput.type = 'text';
  noteInput.placeholder = t('Note (optional)');

  const saveWithTag = async (tag: string) => {
    const cleaned = tag.trim().replace(/^#+/, '');
    if (cleaned.length === 0) {
      return;
    }
    const meta = getBookmarkTagMeta(cleaned);
    await addOrUpdateBookmark({
      filePath: target.filePath,
      folderPath: target.folderPath,
      line: target.line,
      anchorText: target.anchorText,
      tag: cleaned,
      note: noteInput.value.trim(),
    });
    close();
    showBookmarkToast(tf('Saved {label} (L{line})', { label: `${meta.icon} ${meta.label}`, line: target.line + 1 }));
  };

  createElement('div', 'markedit-bookmark-modal-label', body, t('Preset tags (tap to save immediately)'));
  const presetGrid = createElement('div', 'markedit-bookmark-preset-grid', body);
  for (const preset of getConfiguredBookmarkTags()) {
    const btn = createElement('button', 'markedit-bookmark-preset-btn', presetGrid) as HTMLButtonElement;
    btn.type = 'button';
    btn.style.setProperty('--bm-color', preset.color);
    createElement('span', 'markedit-bookmark-preset-icon', btn, preset.icon);
    const info = createElement('span', 'markedit-bookmark-preset-info', btn);
    createElement('span', 'markedit-bookmark-preset-label', info, preset.label);
    createElement(
      'span',
      'markedit-bookmark-preset-hint',
      info,
      preset.mode === 'single' ? t('One per document') : t('Multiple locations'),
    );
    btn.addEventListener('click', () => {
      void saveWithTag(preset.id);
    });
  }

  const customTags = getCustomBookmarkTags(getCachedBookmarks());
  if (customTags.length > 0) {
    createElement('div', 'markedit-bookmark-modal-label', body, t('Recent custom tags'));
    const chips = createElement('div', 'markedit-bookmark-chip-row', body);
    for (const tag of customTags) {
      const chip = createElement('button', 'markedit-bookmark-chip', chips, `🏷️ ${tag}`) as HTMLButtonElement;
      chip.type = 'button';
      chip.addEventListener('click', () => {
        void saveWithTag(tag);
      });
    }
  }

  createElement('div', 'markedit-bookmark-modal-label', body, t('Custom tag & note'));
  const tagInput = createElement('input', 'markedit-chrome-input markedit-bookmark-modal-input') as HTMLInputElement;
  tagInput.type = 'text';
  tagInput.placeholder = t('Custom tag (e.g. reference, ch2-summary)');
  body.appendChild(tagInput);
  body.appendChild(noteInput);

  const footer = createElement('div', 'markedit-bookmark-modal-footer', dialog);
  const cancelBtn = createButton(t('Cancel'), close);
  const saveBtn = createButton(t('Save'), () => {
    const customTag = tagInput.value.trim();
    void saveWithTag(customTag.length > 0 ? customTag : 'revisit');
  });
  saveBtn.classList.add('is-primary');
  footer.append(cancelBtn, saveBtn);

  tagInput.addEventListener('keydown', event => {
    if (event.key === 'Enter' && tagInput.value.trim().length > 0) {
      event.preventDefault();
      void saveWithTag(tagInput.value);
    }
  });
}

export async function openBookmarkConfigJson(): Promise<void> {
  const folderPath = hooks.getFolderPath();
  const inv = tauriInvoke();
  if (folderPath === null || folderPath.trim() === '' || inv === undefined) {
    showBookmarkToast(t('Open a folder first to edit .supermark/bookmark.json.'));
    return;
  }
  const existing = await ensureBookmarksLoaded(folderPath);
  await saveBookmarks(folderPath, existing);
  const separator = folderPath.includes('\\') && !folderPath.includes('/') ? '\\' : '/';
  const cleanRoot = folderPath.replace(/[\\/]+$/, '');
  const jsonPath = `${cleanRoot}${separator}.supermark${separator}bookmark.json`;
  await inv('open_document', { path: jsonPath });
}

export function renderBookmarksPanel(container: HTMLElement): void {
  container.innerHTML = '';

  const root = createElement('div', 'markedit-bookmarks-panel', container);
  const quickBar = createElement('div', 'markedit-bookmarks-quickbar', root);
  const nextReadBtn = createElement('button', 'markedit-chrome-button markedit-bookmarks-quick-btn', quickBar, `📍 ${t('Mark Read Here')}`) as HTMLButtonElement;
  nextReadBtn.type = 'button';
  nextReadBtn.addEventListener('click', () => {
    void markCurrentAsNextRead();
  });

  const addBtn = createElement('button', 'markedit-chrome-button markedit-bookmarks-quick-btn', quickBar, t('+ Add Tag')) as HTMLButtonElement;
  addBtn.type = 'button';
  addBtn.addEventListener('click', () => {
    openBookmarkTagPicker();
  });

  const scopeRow = createElement('div', 'markedit-bookmarks-scope', root);
  const docScopeBtn = createElement('button', 'markedit-bookmarks-scope-btn', scopeRow, t('Current Document')) as HTMLButtonElement;
  docScopeBtn.type = 'button';
  const allScopeBtn = createElement('button', 'markedit-bookmarks-scope-btn', scopeRow, t('All Folders')) as HTMLButtonElement;
  allScopeBtn.type = 'button';

  const filterInput = createElement('input', 'markedit-chrome-input markedit-bookmarks-filter') as HTMLInputElement;
  filterInput.type = 'search';
  filterInput.placeholder = t('Search tags, notes, files…');
  root.appendChild(filterInput);

  const chipRow = createElement('div', 'markedit-bookmarks-chips', root);
  const listEl = createElement('div', 'markedit-bookmarks-list', root);

  let scope: 'doc' | 'all' = 'all';
  let activeTagFilter: string | null = null;
  let cachedList: BookmarkEntry[] = getCachedBookmarks();

  const renderContent = () => {
    docScopeBtn.classList.toggle('is-active', scope === 'doc');
    allScopeBtn.classList.toggle('is-active', scope === 'all');

    const folderPath = hooks.getFolderPath();
    const activeDoc = getDocumentPath();
    const storedActiveDoc = activeDoc === null ? null : toStoredBookmarkPath(activeDoc, folderPath);

    const scoped = scope === 'doc' && storedActiveDoc !== null
      ? cachedList.filter(entry =>
        entry.path === storedActiveDoc
        || areSameBookmarkPaths(resolveBookmarkFullPath(entry.path, folderPath), activeDoc),
      )
      : scope === 'doc'
        ? []
        : cachedList;

    // Tag filter chips with counts
    chipRow.innerHTML = '';
    const counts = new Map<string, number>();
    for (const entry of scoped) {
      counts.set(entry.tag, (counts.get(entry.tag) ?? 0) + 1);
    }

    const makeChip = (id: string | null, label: string, count: number) => {
      const chip = createElement('button', 'markedit-bookmark-chip', chipRow, `${label} ${count}`) as HTMLButtonElement;
      chip.type = 'button';
      chip.classList.toggle('is-active', activeTagFilter === id);
      chip.addEventListener('click', () => {
        activeTagFilter = id;
        renderContent();
      });
    };

    makeChip(null, t('All'), scoped.length);
    for (const preset of getConfiguredBookmarkTags()) {
      const count = counts.get(preset.id) ?? 0;
      if (count > 0 || activeTagFilter === preset.id) {
        makeChip(preset.id, `${preset.icon} ${preset.label}`, count);
      }
    }
    for (const customTag of getCustomBookmarkTags(scoped)) {
      const count = counts.get(customTag) ?? 0;
      makeChip(customTag, `🏷️ ${customTag}`, count);
    }

    const query = filterInput.value.trim().toLowerCase();
    const filtered = scoped.filter(entry => {
      if (activeTagFilter !== null && entry.tag !== activeTagFilter) {
        return false;
      }
      if (query.length === 0) {
        return true;
      }
      const meta = getBookmarkTagMeta(entry.tag);
      return meta.label.toLowerCase().includes(query)
        || entry.tag.toLowerCase().includes(query)
        || entry.path.toLowerCase().includes(query)
        || entry.anchorText.toLowerCase().includes(query)
        || (entry.note?.toLowerCase().includes(query) ?? false);
    });

    listEl.innerHTML = '';
    if (filtered.length === 0) {
      createElement(
        'div',
        'markedit-bookmarks-empty',
        listEl,
        scope === 'doc' && activeDoc === null
          ? t('Open a document to view its bookmarks.')
          : t('No bookmarks saved yet. Use the toolbar button or selection menu to add one.'),
      );
      return;
    }

    for (const entry of filtered) {
      const meta = getBookmarkTagMeta(entry.tag);
      const item = createElement('div', 'markedit-bookmarks-item', listEl);
      item.style.setProperty('--bm-color', meta.color);

      const header = createElement('div', 'markedit-bookmarks-item-head', item);
      createElement('span', 'markedit-bookmarks-badge', header, `${meta.icon} ${meta.label}`);
      createElement('span', 'markedit-bookmarks-loc', header, `${baseName(entry.path)} · L${entry.line + 1}`);

      const removeBtn = createElement('button', 'markedit-bookmarks-delete', header, '×') as HTMLButtonElement;
      removeBtn.type = 'button';
      removeBtn.title = t('Remove bookmark');
      removeBtn.setAttribute('aria-label', t('Remove bookmark'));
      removeBtn.addEventListener('click', event => {
        event.stopPropagation();
        void deleteBookmarkById(entry.id, hooks.getFolderPath());
      });

      if (entry.anchorText.length > 0) {
        createElement('div', 'markedit-bookmarks-excerpt', item, entry.anchorText);
      }
      if (entry.note !== undefined && entry.note.length > 0) {
        createElement('div', 'markedit-bookmarks-note', item, entry.note);
      }

      item.addEventListener('click', () => {
        void jumpToBookmark(entry);
      });
    }
  };

  let inFlightRefresh: Promise<void> | null = null;
  const refresh = async () => {
    if (inFlightRefresh !== null) {
      return inFlightRefresh;
    }
    inFlightRefresh = (async () => {
      try {
        cachedList = await ensureBookmarksLoaded(hooks.getFolderPath());
        renderContent();
      } finally {
        inFlightRefresh = null;
      }
    })();
    return inFlightRefresh;
  };

  docScopeBtn.addEventListener('click', () => {
    scope = 'doc';
    renderContent();
  });
  allScopeBtn.addEventListener('click', () => {
    scope = 'all';
    renderContent();
  });
  filterInput.addEventListener('input', renderContent);

  const unsubscribeBookmarks = onBookmarksChange(entries => {
    if (!container.isConnected) {
      unsubscribeBookmarks();
      return;
    }
    cachedList = entries;
    renderContent();
  });

  const unsubscribeDoc = onDocumentPathChange(() => {
    if (!container.isConnected) {
      unsubscribeDoc();
      return;
    }
    renderContent();
  });

  const onFolderChanged = () => {
    if (!container.isConnected) {
      window.removeEventListener('markedit-folder-changed', onFolderChanged);
      return;
    }
    void refresh();
  };
  window.addEventListener('markedit-folder-changed', onFolderChanged);

  const onReloadBookmarks = () => {
    if (!container.isConnected) {
      window.removeEventListener('markedit-reload-bookmarks', onReloadBookmarks);
      return;
    }
    void (async () => {
      await loadBookmarks(hooks.getFolderPath());
    })();
  };
  window.addEventListener('markedit-reload-bookmarks', onReloadBookmarks);

  (container as unknown as { __refreshBookmarks?: () => void }).__refreshBookmarks = () => {
    void refresh();
  };

  const onLangChange = () => {
    if (!container.isConnected) {
      window.removeEventListener('markedit-language-changed', onLangChange);
      return;
    }
    nextReadBtn.textContent = `📍 ${t('Mark Read Here')}`;
    addBtn.textContent = t('+ Add Tag');
    docScopeBtn.textContent = t('Current Document');
    allScopeBtn.textContent = t('All Folders');
    filterInput.placeholder = t('Search tags, notes, files…');
    renderContent();
  };
  window.addEventListener('markedit-language-changed', onLangChange);

  renderContent();
  void refresh();
}

export interface ActiveDocumentBookmarkSummary {
  id: string;
  path: string;
  line: number;
  anchorText: string;
  tag: string;
  tagLabel: string;
  tagIcon: string;
  tagColor: string;
  note?: string;
}

export function getActiveDocumentBookmarkSummaries(): ActiveDocumentBookmarkSummary[] {
  const activeDoc = getDocumentPath();
  const folderPath = hooks.getFolderPath();
  const entries = getBookmarksForDocument(activeDoc, folderPath);
  return entries.map(entry => {
    const meta = getBookmarkTagMeta(entry.tag);
    return {
      id: entry.id,
      path: entry.path,
      line: entry.line,
      anchorText: entry.anchorText,
      tag: entry.tag,
      tagLabel: meta.label,
      tagIcon: meta.icon,
      tagColor: meta.color,
      ...(entry.note !== undefined && entry.note.length > 0 ? { note: entry.note } : {}),
    };
  });
}

export function publishActiveDocumentBookmarks(): void {
  const bookmarks = getActiveDocumentBookmarkSummaries();
  window.dispatchEvent(new CustomEvent('markedit-bookmarks-changed', {
    detail: { count: bookmarks.length },
  }));
  const invoke = tauriInvoke();
  if (invoke === undefined) {
    return;
  }
  void (async () => {
    try {
      await invoke('bookmarks_state_changed', { bookmarks });
    } catch {
      // ignore hosts that do not listen to bookmarks_state_changed
    }
  })();
}

export async function refreshActiveDocumentBookmarks(): Promise<ActiveDocumentBookmarkSummary[]> {
  await ensureBookmarksLoaded(hooks.getFolderPath());
  publishActiveDocumentBookmarks();
  return getActiveDocumentBookmarkSummaries();
}

export async function addBookmarkAtCurrentPosition(
  tag: string,
  options: OpenBookmarkPickerOptions = {},
): Promise<boolean> {
  const target = resolveTargetLocation(options);
  if (target === null) {
    return false;
  }
  const cleaned = tag.trim().replace(/^#+/, '');
  if (cleaned.length === 0) {
    return false;
  }
  const meta = getBookmarkTagMeta(cleaned);
  await addOrUpdateBookmark({
    filePath: target.filePath,
    folderPath: target.folderPath,
    line: target.line,
    anchorText: target.anchorText,
    tag: cleaned,
  });
  showBookmarkToast(tf('Saved {label} (L{line})', { label: `${meta.icon} ${meta.label}`, line: target.line + 1 }));
  return true;
}

export async function jumpToBookmarkById(id: string): Promise<boolean> {
  const folderPath = hooks.getFolderPath();
  let entry = getCachedBookmarks().find(item => item.id === id);
  if (entry === undefined) {
    const loaded = await ensureBookmarksLoaded(folderPath);
    entry = loaded.find(item => item.id === id);
  }
  if (entry === undefined) {
    return false;
  }
  await jumpToBookmark(entry);
  return true;
}

export async function deleteBookmarkEntryById(id: string): Promise<boolean> {
  await deleteBookmarkById(id, hooks.getFolderPath());
  return true;
}

onBookmarksChange(() => {
  publishActiveDocumentBookmarks();
});

onDocumentPathChange(() => {
  publishActiveDocumentBookmarks();
});
