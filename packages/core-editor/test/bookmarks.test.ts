import { afterEach, beforeEach, describe, expect, test } from '@jest/globals';
import {
  PRESET_BOOKMARK_TAGS,
  areSameBookmarkPaths,
  extractAnchorTextForLine,
  getBookmarkTagMeta,
  getBookmarksForDocument,
  getConfiguredBookmarkTags,
  loadBookmarks,
  parseBookmarkStoreJson,
  parseBookmarksJson,
  removeBookmarkEntry,
  resolveBookmarkFullPath,
  resolveBookmarkLine,
  saveBookmarks,
  serializeBookmarksJson,
  toStoredBookmarkPath,
  upsertBookmarkEntry,
  type BookmarkEntry,
} from '../src/chrome/bookmarks';
import {
  addBookmarkAtCurrentPosition,
  configureBookmarkPanelHooks,
  deleteBookmarkEntryById,
  getActiveDocumentBookmarkSummaries,
  jumpToBookmarkById,
  openBookmarkConfigJson,
  renderBookmarksPanel,
} from '../src/chrome/bookmarksPanel';
import { setDocumentPath } from '../src/common/documentPath';

beforeEach(() => {
  document.documentElement.dataset.uiLanguage = 'ko';
});

afterEach(() => {
  delete document.documentElement.dataset.uiLanguage;
});

describe('bookmarks store helpers', () => {
  test('provides preset tags and falls back for custom tags', () => {
    expect(PRESET_BOOKMARK_TAGS.map(t => t.id)).toEqual(['reading', 'revisit', 'important', 'todo']);
    expect(getBookmarkTagMeta('reading').label).toBe('다음 읽을 곳');
    expect(getBookmarkTagMeta('reading').mode).toBe('single');
    expect(getBookmarkTagMeta('다시 보기').id).toBe('revisit');
    expect(getBookmarkTagMeta('발표참고')).toMatchObject({
      id: '발표참고',
      label: '발표참고',
      mode: 'multi',
    });
  });

  test('replaces single-mode reading bookmark per document while accumulating multi-mode tags', () => {
    let entries: BookmarkEntry[] = [];
    const firstReading = upsertBookmarkEntry(entries, {
      path: 'docs/a.md',
      line: 10,
      anchorText: 'First position',
      tag: 'reading',
      id: 'bm_1',
    });
    entries = firstReading.entries;

    const secondReading = upsertBookmarkEntry(entries, {
      path: 'docs/a.md',
      line: 42,
      anchorText: 'Second position',
      tag: 'reading',
    });
    entries = secondReading.entries;
    expect(entries.filter(e => e.path === 'docs/a.md' && e.tag === 'reading')).toHaveLength(1);
    expect(entries[0].line).toBe(42);
    expect(entries[0].id).toBe('bm_1');

    // Different document keeps its own reading bookmark
    entries = upsertBookmarkEntry(entries, {
      path: 'docs/b.md',
      line: 5,
      anchorText: 'Other doc',
      tag: 'reading',
    }).entries;
    expect(entries.filter(e => e.tag === 'reading')).toHaveLength(2);

    // Multi-mode tags accumulate across lines and support removal
    entries = upsertBookmarkEntry(entries, {
      path: 'docs/a.md',
      line: 8,
      anchorText: 'Key note 1',
      tag: 'revisit',
      id: 'bm_r1',
    }).entries;
    entries = upsertBookmarkEntry(entries, {
      path: 'docs/a.md',
      line: 20,
      anchorText: 'Key note 2',
      tag: 'revisit',
      id: 'bm_r2',
    }).entries;
    entries = upsertBookmarkEntry(entries, {
      path: 'docs/a.md',
      line: 30,
      anchorText: 'Important formula',
      tag: 'important',
      note: 'Review before exam',
      id: 'bm_i1',
    }).entries;
    expect(entries.filter(e => e.path === 'docs/a.md' && e.tag === 'revisit')).toHaveLength(2);

    const afterDelete = removeBookmarkEntry(entries, 'bm_r1');
    expect(afterDelete.some(e => e.id === 'bm_r1')).toBe(false);
    expect(afterDelete.some(e => e.id === 'bm_r2')).toBe(true);
  });

  test('converts workspace-relative paths and round-trips JSON safely', () => {
    expect(toStoredBookmarkPath('/ws/docs/note.md', '/ws')).toBe('docs/note.md');
    expect(toStoredBookmarkPath('/other/note.md', '/ws')).toBe('/other/note.md');
    expect(resolveBookmarkFullPath('docs/note.md', '/ws')).toBe('/ws/docs/note.md');
    expect(resolveBookmarkFullPath('/abs/note.md', '/ws')).toBe('/abs/note.md');

    const original: BookmarkEntry[] = [
      {
        id: 'bm_1',
        path: 'docs/note.md',
        line: 12,
        anchorText: '핵심 내용',
        tag: 'important',
        note: '다시 확인',
        updatedAt: '2026-12-24T00:00:00.000Z',
      },
    ];
    const json = serializeBookmarksJson(original);
    expect(parseBookmarksJson(json)).toEqual(original);
    expect(parseBookmarksJson('not-json')).toEqual([]);
  });

  test('relocates bookmark line using anchorText when document lines shift', () => {
    const doc = [
      '# Title',
      'Inserted intro 1',
      'Inserted intro 2',
      'Inserted intro 3',
      '## Target Section',
      'This is the **exact paragraph** to revisit.',
      'Outro',
    ].join('\n');

    expect(extractAnchorTextForLine(doc, 5)).toBe('This is the exact paragraph to revisit.');
    expect(resolveBookmarkLine(doc, { line: 2, anchorText: 'exact paragraph' })).toBe(5);
    expect(resolveBookmarkLine(doc, { line: 99, anchorText: 'exact paragraph' })).toBe(5);
    expect(resolveBookmarkLine(doc, { line: 4, anchorText: '' })).toBe(4);
  });
});

describe('bookmarks persistence and sidebar panel', () => {
  const savedFiles = new Map<string, string>();
  let currentFolder: string | null = '/mock-workspace';

  beforeEach(() => {
    savedFiles.clear();
    localStorage.clear();
    currentFolder = '/mock-workspace';
    document.body.innerHTML = '';

    (window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
      };
    }).__TAURI_INTERNALS__ = {
      invoke: async (cmd, args) => {
        if (cmd === 'workspace_bookmarks_load') {
          const folder = String(args?.folder ?? '');
          return savedFiles.get(folder) ?? '';
        }
        if (cmd === 'workspace_bookmarks_save') {
          const folder = String(args?.folder ?? '');
          savedFiles.set(folder, String(args?.content ?? ''));
          return true;
        }
        return null;
      },
    };

    configureBookmarkPanelHooks({
      getFolderPath: () => currentFolder,
      getPreviewMode: () => 'editor',
    });
  });

  afterEach(() => {
    delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    localStorage.clear();
    document.body.innerHTML = '';
  });

  test('persists to workspace sidecar when folder is open and falls back to localStorage otherwise', async () => {
    const entries: BookmarkEntry[] = [
      {
        id: 'bm_ws',
        path: 'guide.md',
        line: 3,
        anchorText: 'Workspace bookmark',
        tag: 'reading',
        updatedAt: '2026-12-24T00:00:00.000Z',
      },
    ];
    await saveBookmarks('/mock-workspace', entries);
    expect(savedFiles.has('/mock-workspace')).toBe(true);
    expect(await loadBookmarks('/mock-workspace')).toEqual(entries);

    currentFolder = null;
    const localEntries: BookmarkEntry[] = [
      {
        id: 'bm_local',
        path: '/standalone/note.md',
        line: 1,
        anchorText: 'Local fallback',
        tag: 'todo',
        updatedAt: '2026-12-24T00:00:00.000Z',
      },
    ];
    await saveBookmarks(null, localEntries);
    expect(localStorage.getItem('supermark-local-bookmarks-v1')).not.toBeNull();
    expect(await loadBookmarks(null)).toEqual(localEntries);
  });

  test('renders bookmarks panel, filters by tag chip, and deletes entries', async () => {
    await saveBookmarks('/mock-workspace', [
      {
        id: 'bm_a',
        path: 'a.md',
        line: 2,
        anchorText: 'Next read snippet',
        tag: 'reading',
        updatedAt: '2026-12-24T00:00:00.000Z',
      },
      {
        id: 'bm_b',
        path: 'b.md',
        line: 9,
        anchorText: 'Important snippet',
        tag: 'important',
        note: 'Key detail',
        updatedAt: '2026-12-24T00:00:00.000Z',
      },
    ]);

    const container = document.createElement('div');
    document.body.appendChild(container);
    renderBookmarksPanel(container);
    await new Promise(resolve => setTimeout(resolve, 10));

    expect(container.querySelectorAll('.markedit-bookmarks-item')).toHaveLength(2);

    const importantChip = Array.from(container.querySelectorAll<HTMLButtonElement>('.markedit-bookmark-chip'))
      .find(btn => btn.textContent.includes('중요'));
    expect(importantChip).toBeDefined();
    importantChip?.click();
    expect(container.querySelectorAll('.markedit-bookmarks-item')).toHaveLength(1);
    expect(container.textContent).toContain('Important snippet');

    const deleteBtn = container.querySelector<HTMLButtonElement>('.markedit-bookmarks-delete');
    expect(deleteBtn).not.toBeNull();
    deleteBtn?.click();
    await new Promise(resolve => setTimeout(resolve, 10));

    expect(container.querySelectorAll('.markedit-bookmarks-item')).toHaveLength(0);
    expect(parseBookmarksJson(savedFiles.get('/mock-workspace') ?? '')).toHaveLength(1);
  });

  test('publishes active document bookmark summaries and supports add/jump/delete helpers', async () => {
    const published: Array<unknown[]> = [];
    const scrollCalls: number[] = [];
    (window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
      };
    }).__TAURI_INTERNALS__ = {
      invoke: async (cmd, args) => {
        if (cmd === 'workspace_bookmarks_load') {
          const folder = String(args?.folder ?? '');
          return savedFiles.get(folder) ?? '';
        }
        if (cmd === 'workspace_bookmarks_save') {
          const folder = String(args?.folder ?? '');
          savedFiles.set(folder, String(args?.content ?? ''));
          return true;
        }
        if (cmd === 'bookmarks_state_changed') {
          published.push(Array.isArray(args?.bookmarks) ? args.bookmarks : []);
          return true;
        }
        return null;
      },
    };
    (window as unknown as { webModules?: Record<string, unknown> }).webModules = {
      core: {
        getEditorText: () => 'Line 0\nLine 1\nTarget line text\nLine 3',
      },
    };

    configureBookmarkPanelHooks({
      getFolderPath: () => '/mock-workspace',
      getPreviewMode: () => 'editor',
      scrollEditorToLine: line => {
        scrollCalls.push(line);
        return true;
      },
    });
    setDocumentPath('/mock-workspace/guide.md');

    expect(await addBookmarkAtCurrentPosition('revisit', { line: 2, anchorText: 'Target line text' })).toBe(true);
    const summaries = getActiveDocumentBookmarkSummaries();
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({
      path: 'guide.md',
      line: 2,
      tag: 'revisit',
      tagLabel: '다시 보기',
    });
    expect(published.length).toBeGreaterThan(0);

    expect(await jumpToBookmarkById(summaries[0].id)).toBe(true);
    expect(scrollCalls).toContain(2);

    expect(await deleteBookmarkEntryById(summaries[0].id)).toBe(true);
    expect(getActiveDocumentBookmarkSummaries()).toHaveLength(0);

    setDocumentPath(null);
  });

  test('normalizes /private prefix variance for stored paths and same-doc matching', async () => {
    expect(areSameBookmarkPaths('/private/var/mobile/doc.md', '/var/mobile/doc.md')).toBe(true);
    expect(areSameBookmarkPaths('/private/tmp/ws/a.md', '/tmp/ws/a.md')).toBe(true);
    expect(areSameBookmarkPaths('/var/mobile/a.md', '/var/mobile/b.md')).toBe(false);
    expect(toStoredBookmarkPath('/private/var/mobile/ws/docs/note.md', '/var/mobile/ws')).toBe('docs/note.md');
    expect(toStoredBookmarkPath('/var/mobile/ws/docs/note.md', '/private/var/mobile/ws')).toBe('docs/note.md');

    await saveBookmarks('/var/mobile/ws', [
      {
        id: 'bm_priv',
        path: 'docs/note.md',
        line: 1,
        anchorText: 'Hello',
        tag: 'reading',
        updatedAt: '2026-12-24T00:00:00.000Z',
      },
    ]);
    expect(getBookmarksForDocument('/private/var/mobile/ws/docs/note.md', '/var/mobile/ws')).toHaveLength(1);
    expect(getBookmarksForDocument('/var/mobile/ws/docs/note.md', '/private/var/mobile/ws')).toHaveLength(1);
  });

  test('avoids open_document for active doc with /private variance and shows toast when missing file fails', async () => {
    const openCalls: string[] = [];
    const scrollCalls: number[] = [];
    (window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
      };
    }).__TAURI_INTERNALS__ = {
      invoke: async (cmd, args) => {
        if (cmd === 'workspace_bookmarks_load') {
          return savedFiles.get(String(args?.folder ?? '')) ?? '';
        }
        if (cmd === 'workspace_bookmarks_save') {
          savedFiles.set(String(args?.folder ?? ''), String(args?.content ?? ''));
          return true;
        }
        if (cmd === 'open_document') {
          const target = String(args?.path ?? '');
          openCalls.push(target);
          if (target.endsWith('missing.md')) {
            throw new Error('File not found: missing.md');
          }
          return null;
        }
        return null;
      },
    };
    (window as unknown as { webModules?: Record<string, unknown> }).webModules = {
      core: {
        getEditorText: () => 'Line 0\nLine 1\nTarget line text',
      },
    };
    configureBookmarkPanelHooks({
      getFolderPath: () => '/var/mobile/ws',
      getPreviewMode: () => 'editor',
      scrollEditorToLine: line => {
        scrollCalls.push(line);
        return true;
      },
    });
    await saveBookmarks('/var/mobile/ws', [
      {
        id: 'bm_same',
        path: 'docs/active.md',
        line: 2,
        anchorText: 'Target line text',
        tag: 'reading',
        updatedAt: '2026-12-24T00:00:00.000Z',
      },
      {
        id: 'bm_missing',
        path: 'docs/missing.md',
        line: 1,
        anchorText: 'Gone',
        tag: 'todo',
        updatedAt: '2026-12-24T00:00:00.000Z',
      },
    ]);

    setDocumentPath('/private/var/mobile/ws/docs/active.md');
    expect(await jumpToBookmarkById('bm_same')).toBe(true);
    expect(openCalls).toHaveLength(0);
    expect(scrollCalls).toContain(2);

    expect(await jumpToBookmarkById('bm_missing')).toBe(true);
    expect(openCalls).toHaveLength(1);
    expect(document.querySelector('.markedit-bookmark-toast')?.textContent).toContain('파일을 찾을 수 없습니다');

    setDocumentPath(null);
  });

  test('switches scopes and filters by search query in sidebar bookmarks panel', async () => {
    currentFolder = '/var/mobile/ws';
    setDocumentPath('/private/var/mobile/ws/a.md');
    await saveBookmarks('/var/mobile/ws', [
      {
        id: 'bm_a',
        path: 'a.md',
        line: 2,
        anchorText: 'Alpha snippet',
        tag: 'reading',
        updatedAt: '2026-12-24T00:00:00.000Z',
      },
      {
        id: 'bm_b',
        path: 'b.md',
        line: 5,
        anchorText: 'Beta snippet',
        tag: 'important',
        note: 'Exam focus',
        updatedAt: '2026-12-24T00:00:00.000Z',
      },
    ]);

    const container = document.createElement('div');
    document.body.appendChild(container);
    renderBookmarksPanel(container);
    await new Promise(resolve => setTimeout(resolve, 10));

    expect(container.querySelectorAll('.markedit-bookmarks-item')).toHaveLength(2);

    const scopeBtns = Array.from(container.querySelectorAll<HTMLButtonElement>('.markedit-bookmarks-scope-btn'));
    const docBtn = scopeBtns.find(b => b.textContent.includes('현재 문서'));
    const allBtn = scopeBtns.find(b => b.textContent.includes('전체 폴더'));
    docBtn?.click();
    expect(container.querySelectorAll('.markedit-bookmarks-item')).toHaveLength(1);
    expect(container.textContent).toContain('Alpha snippet');

    allBtn?.click();
    expect(container.querySelectorAll('.markedit-bookmarks-item')).toHaveLength(2);

    const filterInput = container.querySelector<HTMLInputElement>('.markedit-bookmarks-filter');
    expect(filterInput).not.toBeNull();
    if (filterInput !== null) {
      filterInput.value = 'Exam';
      filterInput.dispatchEvent(new Event('input'));
    }
    expect(container.querySelectorAll('.markedit-bookmarks-item')).toHaveLength(1);
    expect(container.textContent).toContain('Beta snippet');

    setDocumentPath(null);
  });

  test('loads and preserves custom tag definitions from .supermark/bookmark.json', async () => {
    const customJson = JSON.stringify({
      version: 1,
      tags: [
        { id: 'reading', label: '다음 읽을 곳', icon: '📍', mode: 'single', color: '#2563eb' },
        { id: 'citation', label: '인용 출처', icon: '📚', mode: 'multi', color: '#059669' },
      ],
      bookmarks: [
        {
          id: 'bm_cite',
          path: 'paper.md',
          line: 4,
          anchorText: 'Citation target',
          tag: 'citation',
          updatedAt: '2026-12-31T00:00:00.000Z',
        },
      ],
    });
    savedFiles.set('/mock-workspace', customJson);

    const parsed = parseBookmarkStoreJson(customJson);
    expect(parsed.tags.map(t => t.id)).toEqual(['reading', 'citation']);

    await loadBookmarks('/mock-workspace');
    expect(getConfiguredBookmarkTags().map(t => t.id)).toEqual(['reading', 'citation']);
    expect(getBookmarkTagMeta('citation').label).toBe('인용 출처');
    expect(getBookmarkTagMeta('citation').icon).toBe('📚');

    const serialized = serializeBookmarksJson(parsed.bookmarks);
    expect(JSON.parse(serialized).tags).toHaveLength(2);

    // Clicking bookmark.json quick button saves & opens .supermark/bookmark.json
    const opened: string[] = [];
    (window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
      };
    }).__TAURI_INTERNALS__ = {
      invoke: async (cmd, args) => {
        if (cmd === 'workspace_bookmarks_load') {
          return savedFiles.get(String(args?.folder ?? '')) ?? '';
        }
        if (cmd === 'workspace_bookmarks_save') {
          savedFiles.set(String(args?.folder ?? ''), String(args?.content ?? ''));
          return true;
        }
        if (cmd === 'open_document') {
          opened.push(String(args?.path ?? ''));
          return null;
        }
        return null;
      },
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    renderBookmarksPanel(container);
    await new Promise(resolve => setTimeout(resolve, 10));

    const duplicateJsonBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('.markedit-bookmarks-quick-btn'))
      .find(btn => btn.textContent.includes('bookmark.json'));
    expect(duplicateJsonBtn).toBeUndefined();

    await openBookmarkConfigJson();

    expect(opened).toEqual(['/mock-workspace/.supermark/bookmark.json']);
  });
});
