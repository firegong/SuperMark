import { describe, expect, test, beforeEach, jest } from '@jest/globals';
import * as editor from './utils/editor';
import { initChromeUI } from '../src/chrome';
import { initDocumentTabs, resetTabsForTesting } from '../src/chrome/documentTabs';
import { initStatusBar } from '../src/chrome/statusBar';
import { installSuperbookSidebar } from '../src/chrome/superbookSidebar';
import { setMarkdownPreviewMode } from '../src/chrome/markdownPreview';
import { initSidebar, isSidebarPinned, isSidebarVisible, setSidebarPinned, setSidebarVisible } from '../src/chrome/sidebar';
import { setDocumentPath } from '../src/common/documentPath';

interface HostWindow {
  __TAURI_INTERNALS__?: { invoke: jest.Mock<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>> };
  __SUPERMARK_MACOS_NATIVE__?: boolean;
  __SUPERMARK_IPAD__?: boolean;
  __SUPERMARK_IPHONE__?: boolean;
  chromeUI?: {
    openQuickOpen?: () => void;
    openSettings?: () => void;
    openGitCloneModal?: () => void;
    setMarkdownPreviewMode?: (mode: 'editor' | 'preview' | 'split') => void;
    openDocumentProperties?: () => void;
    markReadingPosition?: () => Promise<boolean> | void;
    openBookmarkPicker?: () => void;
    openBookmarksPanel?: () => void;
    toggleEditorLivePreview?: () => void;
    setLivePreviewElements?: (elements: Record<string, boolean>) => void;
  };
  config?: { showLineNumbers?: boolean };
  webModules?: { config?: { setShowLineNumbers?: (args: { enabled: boolean }) => void } };
}

function mountSidebarFixture(): {
  sidebar: HTMLElement;
  layout: HTMLElement;
  activityTop: HTMLElement;
  filesBtn: HTMLButtonElement;
  outlineBtn: HTMLButtonElement;
  searchBtn: HTMLButtonElement;
} {
  const layout = document.createElement('div');
  layout.id = 'markedit-app-layout';

  const activityBar = document.createElement('aside');
  activityBar.id = 'markedit-activity-bar';
  const activityTop = document.createElement('div');
  activityTop.className = 'markedit-activity-bar-top';

  const makeTabBtn = (tab: string, active: boolean): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = active ? 'markedit-activity-btn is-active' : 'markedit-activity-btn';
    btn.dataset.tab = tab;
    btn.setAttribute('aria-label', tab);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    btn.appendChild(svg);
    return btn;
  };

  const filesBtn = makeTabBtn('files', true);
  const outlineBtn = makeTabBtn('outline', false);
  const searchBtn = makeTabBtn('search', false);

  activityTop.append(filesBtn, outlineBtn, searchBtn);
  activityBar.appendChild(activityTop);

  const sidebar = document.createElement('aside');
  sidebar.id = 'markedit-sidebar';
  const header = document.createElement('div');
  header.className = 'markedit-sidebar-header';
  sidebar.appendChild(header);

  layout.append(activityBar, sidebar);
  document.body.appendChild(layout);

  return { sidebar, layout, activityTop, filesBtn, outlineBtn, searchBtn };
}

describe('installSuperbookSidebar', () => {
  const win = window as unknown as HostWindow;

  beforeEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    document.body.className = '';
    delete win.__TAURI_INTERNALS__;
    delete win.__SUPERMARK_MACOS_NATIVE__;
    delete win.__SUPERMARK_IPAD__;
    delete win.__SUPERMARK_IPHONE__;
    delete win.chromeUI;
    win.config = { showLineNumbers: true };
    delete win.webModules;
    setSidebarPinned(false);
    setMarkdownPreviewMode('editor');
  });

  test('injects style, aligns doc tab height, and builds horizontal segmented tabs on Tauri host', async () => {
    win.__TAURI_INTERNALS__ = { invoke: jest.fn(async () => null) };
    const { sidebar, filesBtn, outlineBtn, searchBtn } = mountSidebarFixture();

    let filesClicks = 0;
    let outlineClicks = 0;
    let searchClicks = 0;
    filesBtn.addEventListener('click', () => {
      filesClicks += 1;
    });
    outlineBtn.addEventListener('click', () => {
      outlineClicks += 1;
      filesBtn.classList.remove('is-active');
      outlineBtn.classList.add('is-active');
    });

    installSuperbookSidebar();

    const styleEl = document.getElementById('supermark-superbook-sidebar-style');
    expect(styleEl).not.toBeNull();
    expect(styleEl?.textContent).toContain('#markedit-activity-bar');
    expect(styleEl?.textContent).toContain('[data-action-id="close-sidebar"]');
    expect(styleEl?.textContent).toContain('.supermark-sidebar-settings-btn');
    expect(styleEl?.textContent).toContain('height: 38px !important;');
    expect(styleEl?.textContent).toContain('.markedit-doc-tab-actions');

    const topBar = document.getElementById('supermark-sidebar-top-tabs');
    expect(topBar).not.toBeNull();
    expect(sidebar.firstElementChild).toBe(topBar);

    const segButtons = Array.from(topBar?.querySelectorAll<HTMLButtonElement>('.supermark-sidebar-seg-btn') ?? []);
    expect(segButtons.map(b => b.dataset.tab)).toEqual(['files', 'outline', 'search']);
    expect(segButtons[0].classList.contains('is-active')).toBe(true);
    expect(segButtons[0].getAttribute('aria-selected')).toBe('true');

    // Clicking the already-active tab while sidebar is visible must not collapse it.
    segButtons[0].click();
    expect(filesClicks).toBe(0);

    // Clicking an inactive tab forwards the click to the underlying activity button.
    segButtons[1].click();
    expect(outlineClicks).toBe(1);
    await Promise.resolve();
    expect(segButtons[0].classList.contains('is-active')).toBe(false);
    expect(segButtons[1].classList.contains('is-active')).toBe(true);

    // Clicking the now-active outline tab is also a no-op while visible.
    segButtons[1].click();
    expect(outlineClicks).toBe(1);

    // Calling installSuperbookSidebar() repeatedly is idempotent.
    installSuperbookSidebar();
    expect(document.querySelectorAll('#supermark-superbook-sidebar-style').length).toBe(1);
    expect(document.querySelectorAll('#supermark-sidebar-top-tabs').length).toBe(1);
    expect(document.querySelectorAll('#supermark-top-toolbar').length).toBe(1);

    searchBtn.addEventListener('click', () => {
      searchClicks += 1;
    });
    segButtons[2].click();
    expect(searchClicks).toBe(1);
  });

  test('mounts full-width top toolbar with mode picker and left/right pill actions', async () => {
    const invoke = jest.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(async cmd => {
      if (cmd === 'pick_file') {
        return '/tmp/sample.md';
      }
      return null;
    });
    win.__TAURI_INTERNALS__ = { invoke };

    const calls: string[] = [];
    const setShowLineNumbers = jest.fn<(args: { enabled: boolean }) => void>();
    win.webModules = { config: { setShowLineNumbers } };
    win.chromeUI = {
      openQuickOpen: () => { calls.push('quickOpen'); },
      openSettings: () => { calls.push('settings'); },
      openGitCloneModal: () => { calls.push('openGit'); },
      setMarkdownPreviewMode: mode => {
        calls.push(`mode:${mode}`);
        setMarkdownPreviewMode(mode);
      },
      openDocumentProperties: () => { calls.push('properties'); },
      markReadingPosition: () => { calls.push('markNext'); },
      openBookmarkPicker: () => { calls.push('addBookmark'); },
      openBookmarksPanel: () => { calls.push('showBookmarks'); },
      toggleEditorLivePreview: () => { calls.push('hybrid'); },
    };

    const { layout } = mountSidebarFixture();
    installSuperbookSidebar();

    const toolbar = document.getElementById('supermark-top-toolbar');
    expect(toolbar).not.toBeNull();
    expect(document.body.classList.contains('supermark-desktop-shell')).toBe(true);
    expect(document.body.firstElementChild).toBe(toolbar);
    expect(toolbar?.nextElementSibling).toBe(layout);

    // Left actions
    const leftActions = Array.from(toolbar?.querySelectorAll<HTMLButtonElement>('.is-left .supermark-toolbar-pill') ?? [])
      .map(b => b.dataset.action);
    expect(leftActions).toEqual(['toggle-sidebar', 'open-file', 'open-folder', 'open-git-repo', 'quick-open', 'settings']);

    // Right actions
    const rightActions = Array.from(toolbar?.querySelectorAll<HTMLButtonElement>('.is-right .supermark-toolbar-pill') ?? [])
      .map(b => b.dataset.action);
    expect(rightActions).toEqual(['line-numbers', 'properties', 'bookmarks', 'hybrid', 'tools']);

    // Center mode buttons
    const modeButtons = Array.from(toolbar?.querySelectorAll<HTMLButtonElement>('.supermark-mode-btn') ?? []);
    expect(modeButtons.map(b => b.textContent)).toEqual(['Edit', 'Preview', 'Split']);

    // Switch to preview hides line-numbers button
    modeButtons[1].click();
    expect(calls).toContain('mode:preview');
    expect(modeButtons[1].classList.contains('is-active')).toBe(true);
    const lineBtn = toolbar?.querySelector<HTMLButtonElement>('[data-action="line-numbers"]');
    expect(lineBtn?.hidden).toBe(true);

    // Switch back to editor shows line-numbers button and toggling updates config + settings
    modeButtons[0].click();
    expect(lineBtn?.hidden).toBe(false);
    lineBtn?.click();
    expect(setShowLineNumbers).toHaveBeenCalledWith({ enabled: false });
    expect(invoke).toHaveBeenCalledWith('settings_update', { patch: { showLineNumbers: false } });

    // Open file, quick open, settings, properties, hybrid
    toolbar?.querySelector<HTMLButtonElement>('[data-action="open-file"]')?.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(invoke).toHaveBeenCalledWith('pick_file');
    expect(invoke).toHaveBeenCalledWith('open_document', { path: '/tmp/sample.md' });

    toolbar?.querySelector<HTMLButtonElement>('[data-action="open-git-repo"]')?.click();
    toolbar?.querySelector<HTMLButtonElement>('[data-action="quick-open"]')?.click();
    toolbar?.querySelector<HTMLButtonElement>('[data-action="settings"]')?.click();
    toolbar?.querySelector<HTMLButtonElement>('[data-action="properties"]')?.click();
    toolbar?.querySelector<HTMLButtonElement>('[data-action="hybrid"]')?.click();
    expect(calls).toEqual(expect.arrayContaining(['openGit', 'quickOpen', 'settings', 'properties', 'hybrid']));

    // Bookmarks popover actions and active badge event
    window.dispatchEvent(new CustomEvent('markedit-bookmarks-changed', { detail: { count: 2 } }));
    const bmBtn = toolbar?.querySelector<HTMLButtonElement>('[data-action="bookmarks"]');
    expect(bmBtn?.classList.contains('is-active')).toBe(true);
    bmBtn?.click();
    const bmItems = Array.from(document.querySelectorAll<HTMLButtonElement>('.supermark-bookmark-popover-item'));
    expect(bmItems.length).toBe(3);
    bmItems[2].click();
    expect(calls).toContain('showBookmarks');
  });

  test('long-pressing toggle-sidebar pins it without collapsing on click', () => {
    jest.useFakeTimers();
    try {
      win.__TAURI_INTERNALS__ = { invoke: jest.fn(async () => null) };
      const editorDiv = document.createElement('div');
      editorDiv.id = 'editor';
      document.body.appendChild(editorDiv);
      initSidebar();
      setSidebarPinned(false);
      setSidebarVisible(true);
      installSuperbookSidebar();

      const toggleBtn = document.querySelector<HTMLButtonElement>('#supermark-top-toolbar [data-action="toggle-sidebar"]');
      expect(toggleBtn).not.toBeNull();
      expect(isSidebarPinned()).toBe(false);

      // Short click toggles sidebar visibility
      toggleBtn?.click();
      expect(isSidebarVisible()).toBe(false);
      toggleBtn?.click();
      expect(isSidebarVisible()).toBe(true);

      // Long-press pins sidebar and suppresses the follow-up click
      toggleBtn?.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true }));
      jest.advanceTimersByTime(500);
      toggleBtn?.dispatchEvent(new MouseEvent('pointerup', { button: 0, bubbles: true }));
      toggleBtn?.click();

      expect(isSidebarPinned()).toBe(true);
      expect(isSidebarVisible()).toBe(true);
      expect(toggleBtn?.classList.contains('is-pinned')).toBe(true);
    } finally {
      setSidebarPinned(false);
      jest.useRealTimers();
    }
  });

  test('empty-state startup: all top-left toolbar icons, sidebar top tabs, and explorer buttons work when nothing is opened', async () => {
    resetTabsForTesting();
    setDocumentPath(null);
    const editorHost = document.createElement('div');
    editorHost.id = 'editor';
    document.body.appendChild(editorHost);
    editor.setUp('');

    const invoke = jest.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(async (cmd, args) => {
      if (cmd === 'pick_file') {
        return '/tmp/picked.md';
      }
      if (cmd === 'pick_folder') {
        return '/tmp/PickedDir';
      }
      if (cmd === 'list_folder_tree') {
        return {
          name: 'PickedDir',
          path: typeof args?.folder === 'string' ? args.folder : '/tmp/PickedDir',
          is_dir: true,
          children: [],
        };
      }
      if (cmd === 'settings_load') {
        return {};
      }
      if (cmd === 'extensions_list') {
        return { scripts: [], styles: [], loadErrors: [] };
      }
      if (cmd === 'bookmarks_load') {
        return { bookmarks: [] };
      }
      return null;
    });
    win.__TAURI_INTERNALS__ = { invoke };

    window.webModules = {
      core: {
        getEditorText: jest.fn(() => window.editor.state.doc.toString()),
        restoreFocus: jest.fn(),
      },
      search: {
        setState: jest.fn(),
        updateQuery: jest.fn(),
        findNext: jest.fn(),
        findPrevious: jest.fn(),
        replaceNext: jest.fn(),
        replaceAll: jest.fn(),
        getCounterInfo: jest.fn(() => ({ currentIndex: 0, numberOfItems: 0 })),
      },
      toc: {
        getTableOfContents: jest.fn(() => []),
        gotoHeader: jest.fn(),
      },
      selection: {
        getText: jest.fn(() => ''),
        gotoLine: jest.fn(),
      },
      config: {
        setShowLineNumbers: jest.fn(),
      },
    } as unknown as typeof window.webModules;

    initChromeUI();
    initSidebar();
    installSuperbookSidebar();
    initDocumentTabs(document.body);
    initStatusBar();

    const toolbar = document.getElementById('supermark-top-toolbar');
    expect(toolbar).not.toBeNull();

    // 1. Toggle sidebar button hides and re-shows sidebar cleanly on empty startup
    const initialVisible = isSidebarVisible();
    toolbar?.querySelector<HTMLButtonElement>('[data-action="toggle-sidebar"]')?.click();
    expect(isSidebarVisible()).toBe(!initialVisible);
    if (!isSidebarVisible()) {
      toolbar?.querySelector<HTMLButtonElement>('[data-action="toggle-sidebar"]')?.click();
    }
    expect(isSidebarVisible()).toBe(true);

    // 2. All 6 sidebar top segmented tabs switch cleanly when empty
    const segButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#supermark-sidebar-top-tabs .supermark-sidebar-seg-btn'));
    expect(segButtons.map(b => b.dataset.tab)).toEqual(['files', 'outline', 'search', 'git', 'links', 'bookmarks']);
    for (const btn of segButtons) {
      btn.click();
      await Promise.resolve();
      expect(btn.classList.contains('is-active')).toBe(true);
    }
    // Switch back to Files tab
    segButtons[0].click();
    await Promise.resolve();
    expect(segButtons[0].classList.contains('is-active')).toBe(true);

    // 3. Explorer empty-state buttons (Clone Git Repository & Open Folder) work cleanly
    const explorerGitCloneBtn = document.querySelector<HTMLButtonElement>('.markedit-sidebar-content [data-action="open-git-repo"]');
    expect(explorerGitCloneBtn).not.toBeNull();
    explorerGitCloneBtn?.click();
    await Promise.resolve();
    expect(document.querySelector('.markedit-git-clone-modal, .markedit-chrome-modal')).not.toBeNull();
    document.querySelectorAll('.markedit-chrome-modal-backdrop, .markedit-chrome-modal').forEach(el => el.remove());

    const explorerOpenFolderBtn = document.querySelector<HTMLButtonElement>('.markedit-sidebar-content .markedit-sidebar-empty-state button:not([data-action="open-git-repo"])');
    expect(explorerOpenFolderBtn).not.toBeNull();
    explorerOpenFolderBtn?.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(invoke).toHaveBeenCalledWith('pick_folder');

    // 4. Top-left toolbar open-file & open-folder invoke Tauri dialogs cleanly
    toolbar?.querySelector<HTMLButtonElement>('[data-action="open-file"]')?.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(invoke).toHaveBeenCalledWith('pick_file');
    expect(invoke).toHaveBeenCalledWith('open_document', { path: '/tmp/picked.md' });

    invoke.mockClear();
    toolbar?.querySelector<HTMLButtonElement>('[data-action="open-folder"]')?.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(invoke).toHaveBeenCalledWith('pick_folder');

    // 5. Top-left toolbar quick-open opens command palette even with nothing open
    toolbar?.querySelector<HTMLButtonElement>('[data-action="quick-open"]')?.click();
    await Promise.resolve();
    expect(document.querySelector('.markedit-palette-dialog')).not.toBeNull();
    document.querySelectorAll('.markedit-chrome-modal-backdrop, .markedit-chrome-modal').forEach(el => el.remove());

    // 6. Top-left toolbar settings opens settings modal even with nothing open
    toolbar?.querySelector<HTMLButtonElement>('[data-action="settings"]')?.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(document.querySelector('.markedit-chrome-settings-modal')).not.toBeNull();
    document.querySelectorAll('.markedit-chrome-modal-backdrop, .markedit-chrome-settings-modal').forEach(el => el.remove());

    // 7. Bookmarks change event with missing/undefined detail does not throw
    expect(() => {
      window.dispatchEvent(new CustomEvent('markedit-bookmarks-changed'));
    }).not.toThrow();

    resetTabsForTesting();
    setDocumentPath(null);
  });

  test('is a no-op on native Apple Swift hosts', () => {
    win.__TAURI_INTERNALS__ = { invoke: jest.fn(async () => null) };
    mountSidebarFixture();

    win.__SUPERMARK_MACOS_NATIVE__ = true;
    installSuperbookSidebar();
    expect(document.getElementById('supermark-superbook-sidebar-style')).toBeNull();
    expect(document.getElementById('supermark-sidebar-top-tabs')).toBeNull();
    expect(document.getElementById('supermark-top-toolbar')).toBeNull();

    delete win.__SUPERMARK_MACOS_NATIVE__;
    win.__SUPERMARK_IPAD__ = true;
    installSuperbookSidebar();
    expect(document.getElementById('supermark-superbook-sidebar-style')).toBeNull();
    expect(document.getElementById('supermark-sidebar-top-tabs')).toBeNull();
    expect(document.getElementById('supermark-top-toolbar')).toBeNull();
  });

  test('refreshes line-numbers button when markedit-settings-synced fires', () => {
    win.__TAURI_INTERNALS__ = { invoke: jest.fn(async () => null) };
    win.config = { showLineNumbers: true };
    mountSidebarFixture();
    installSuperbookSidebar();

    const lineBtn = document.querySelector<HTMLButtonElement>('#supermark-top-toolbar [data-action="line-numbers"]');
    expect(lineBtn).not.toBeNull();
    expect(lineBtn?.classList.contains('is-active')).toBe(true);
    expect(lineBtn?.getAttribute('aria-pressed')).toBe('true');

    win.config = { showLineNumbers: false };
    window.dispatchEvent(new Event('markedit-settings-synced'));
    expect(lineBtn?.classList.contains('is-active')).toBe(false);
    expect(lineBtn?.getAttribute('aria-pressed')).toBe('false');

    win.config = { showLineNumbers: true };
    window.dispatchEvent(new Event('markedit-settings-synced'));
    expect(lineBtn?.classList.contains('is-active')).toBe(true);
    expect(lineBtn?.getAttribute('aria-pressed')).toBe('true');
  });

  test('matches SwiftUI macOS top toolbar and Edit/Preview/Split dimensions', () => {
    win.__TAURI_INTERNALS__ = { invoke: jest.fn(async () => null) };
    mountSidebarFixture();
    installSuperbookSidebar();

    const style = document.getElementById('supermark-superbook-sidebar-style')?.textContent ?? '';
    expect(style).toContain('height: 45px;');
    expect(style).toContain('width: 30px;');
    expect(style).toContain('height: 24px;');
    expect(style).toContain('width: 296px;');
    expect(style).toContain('height: 31px;');
    expect(style).toContain('font-size: 16px;');
    expect(style).toContain('width: 203px;');
  });

  test('injects unified sidebar typography tokens covering all sidebar tabs and controls', () => {
    win.__TAURI_INTERNALS__ = { invoke: jest.fn(async () => null) };
    mountSidebarFixture();
    installSuperbookSidebar();

    const style = document.getElementById('supermark-superbook-sidebar-style')?.textContent ?? '';
    expect(style).toContain('--sidebar-font-family:');
    expect(style).toContain('--sidebar-size-item: var(--chrome-sidebar-font-size, 13px)');
    expect(style).toContain('--sidebar-size-control: calc(var(--sidebar-size-item) - 1px)');
    expect(style).toContain('--sidebar-size-meta: var(--chrome-sidebar-font-caption, calc(var(--sidebar-size-item) - 2px))');
    expect(style).toContain('.markedit-search-line');
    expect(style).toContain('.markedit-git-graph-subject');
    expect(style).toContain('.markedit-git-commitmsg');
    expect(style).toContain('.markedit-outline-badge');
    expect(style).toContain('.markedit-bookmarks-item');
    expect(style).toContain('.markedit-links-item');
  });

  test('long-pressing the top-right Hybrid View icon opens the 8-element submenu without toggling Hybrid View', () => {
    jest.useFakeTimers();
    try {
      const invoke = jest.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(async () => null);
      const toggleEditorLivePreview = jest.fn();
      const setLivePreviewElements = jest.fn();
      win.__TAURI_INTERNALS__ = { invoke };
      win.chromeUI = { toggleEditorLivePreview, setLivePreviewElements };
      win.config = {
        showLineNumbers: true,
        livePreview: true,
        livePreviewElements: {
          tables: true,
          images: true,
          diagrams: true,
          math: true,
          embeds: true,
          callouts: true,
          tasks: true,
          inlineSyntax: true,
        },
      } as unknown as HostWindow['config'];
      mountSidebarFixture();
      installSuperbookSidebar();

      const hybridBtn = document.querySelector<HTMLButtonElement>('#supermark-top-toolbar [data-action="hybrid"]');
      expect(hybridBtn).not.toBeNull();
      expect(hybridBtn?.getAttribute('aria-haspopup')).toBe('menu');

      // Short click toggles Hybrid View normally.
      hybridBtn?.click();
      expect(toggleEditorLivePreview).toHaveBeenCalledTimes(1);

      // Long press opens the 8-item submenu and suppresses the release click.
      hybridBtn?.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true }));
      jest.advanceTimersByTime(460);
      hybridBtn?.dispatchEvent(new MouseEvent('pointerup', { button: 0, bubbles: true }));
      hybridBtn?.click();

      expect(toggleEditorLivePreview).toHaveBeenCalledTimes(1);
      const menu = document.querySelector('.markedit-hybrid-elements-dropdown');
      expect(menu).not.toBeNull();
      const items = Array.from(menu?.querySelectorAll<HTMLButtonElement>('.markedit-tools-dropdown-item') ?? []);
      expect(items.map(item => item.dataset.elementKey)).toEqual([
        'tables',
        'images',
        'diagrams',
        'math',
        'embeds',
        'callouts',
        'tasks',
        'inlineSyntax',
      ]);

      const diagramsItem = items.find(item => item.dataset.elementKey === 'diagrams');
      diagramsItem?.click();
      expect(diagramsItem?.getAttribute('aria-checked')).toBe('false');
      expect(setLivePreviewElements).toHaveBeenCalledWith(expect.objectContaining({ diagrams: false }));
      expect(invoke).toHaveBeenCalledWith('settings_update', {
        patch: { livePreviewElements: expect.objectContaining({ diagrams: false }) },
      });
    } finally {
      jest.useRealTimers();
    }
  });
});
