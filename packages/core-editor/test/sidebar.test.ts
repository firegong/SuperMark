import { describe, expect, test, beforeEach, afterEach, jest } from '@jest/globals';
import * as editor from './utils/editor';
import { initChromeUI } from '../src/chrome';
import {
  initSidebar,
  setActiveTab,
  toggleSidebar,
  setSidebarVisible,
  isSidebarVisible,
  isSidebarPinned,
  setSidebarPinned,
  sidebarVisibleWidth,
  openFolder,
  closeFolder,
  getCurrentFolderPath,
  refreshOutline,
  registerSidebarTab,
  type FolderNode,
} from '../src/chrome/sidebar';

describe('VS Code Style Sidebar & Layout', () => {
  let mockInvoke: jest.Mock<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>;

  beforeEach(() => {
    document.body.innerHTML = '';
    setSidebarPinned(false);
    const editorDiv = document.createElement('div');
    editorDiv.id = 'editor';
    document.body.appendChild(editorDiv);

    editor.setUp('# SuperMark Guide\n\nIntro text.\n\n## Getting Started\n\nStep 1.\n\n### Advanced Tips\n\nTips.');

    mockInvoke = jest.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(async (cmd, args) => {
      if (cmd === 'list_folder_tree') {
        const folder = args?.folder as string;
        const mockTree: FolderNode = {
          name: 'MyProject',
          path: folder,
          is_dir: true,
          children: [
            {
              name: 'docs',
              path: `${folder}/docs`,
              is_dir: true,
              children: [
                {
                  name: 'readme.md',
                  path: `${folder}/docs/readme.md`,
                  is_dir: false,
                  children: [],
                },
              ],
            },
            {
              name: 'index.md',
              path: `${folder}/index.md`,
              is_dir: false,
              children: [],
            },
          ],
        };
        return mockTree;
      }
      if (cmd === 'open_document') {
        return undefined;
      }
      return undefined;
    });

    (window as unknown as { __TAURI_INTERNALS__?: { invoke?: typeof mockInvoke } }).__TAURI_INTERNALS__ = {
      invoke: mockInvoke,
    };

    window.webModules = {
      core: {
        getEditorText: jest.fn(() => window.editor.state.doc.toString()),
        restoreFocus: jest.fn(),
      },
      search: {
        setState: jest.fn(),
      },
      toc: {
        getTableOfContents: jest.fn(() => []),
      },
      selection: {
        getText: jest.fn(() => ''),
      },
    } as unknown as typeof window.webModules;

    initChromeUI();
    initSidebar();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('creates VS Code app layout with Activity Bar, Sidebar and Main Area', () => {
    const layout = document.getElementById('markedit-app-layout');
    expect(layout).not.toBeNull();

    const activityBar = document.getElementById('markedit-activity-bar');
    expect(activityBar).not.toBeNull();

    const sidebar = document.getElementById('markedit-sidebar');
    expect(sidebar).not.toBeNull();

    const mainArea = document.getElementById('markedit-main-area');
    expect(mainArea).not.toBeNull();

    // Editor should be mounted inside mainArea
    expect(mainArea?.contains(document.getElementById('editor'))).toBe(true);
  });

  test('activity bar contains Explorer and Outline tabs, plus toggle and settings buttons', () => {
    const activityBar = document.getElementById('markedit-activity-bar');
    expect(activityBar).not.toBeNull();

    const explorerBtn = activityBar?.querySelector('[data-tab="files"]');
    expect(explorerBtn).not.toBeNull();

    const outlineBtn = activityBar?.querySelector('[data-tab="outline"]');
    expect(outlineBtn).not.toBeNull();

    const toggleBtn = activityBar?.querySelector('[title*="Toggle Side Bar"]');
    expect(toggleBtn).not.toBeNull();

    const settingsBtn = activityBar?.querySelector('[title*="Settings"]');
    expect(settingsBtn).not.toBeNull();
  });

  test('sidebar header displays active tab title and actions', () => {
    setActiveTab('files');
    const title = document.querySelector('.markedit-sidebar-title');
    expect(title?.textContent).toBe('EXPLORER');

    const actions = document.querySelectorAll('.markedit-sidebar-actions .markedit-sidebar-icon-btn');
    expect(actions.length).toBeGreaterThan(0);

    setActiveTab('outline');
    expect(title?.textContent).toBe('OUTLINE');
    const addHeadingBtn = document.querySelector<HTMLButtonElement>('.markedit-sidebar-actions [data-action-id="add-outline-heading"]');
    expect(addHeadingBtn).not.toBeNull();
    expect(addHeadingBtn?.innerHTML).toContain('M2.5 3.5v9M7.5 3.5v9M2.5 8h5');
    expect(addHeadingBtn?.innerHTML).not.toContain('M9 1H4a1 1');

    setActiveTab('bookmarks');
    expect(title?.textContent).toBe('BOOKMARKS');
    const addBookmarkBtn = document.querySelector<HTMLButtonElement>('.markedit-sidebar-actions [data-action-id="add-bookmark"]');
    expect(addBookmarkBtn).not.toBeNull();
    expect(addBookmarkBtn?.innerHTML).toContain('M2.5 3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v10.2l-3-2.1-3 2.1V3z');
    expect(addBookmarkBtn?.innerHTML).not.toContain('M9 1H4a1 1');
    const bookmarkActionIds = Array.from(
      document.querySelectorAll<HTMLButtonElement>('.markedit-sidebar-actions .markedit-sidebar-icon-btn'),
    ).map(btn => btn.dataset.actionId);
    expect(bookmarkActionIds.slice(0, 2)).toEqual(['add-bookmark', 'open-bookmark-config']);
    const openConfigBtn = document.querySelector<HTMLButtonElement>('.markedit-sidebar-actions [data-action-id="open-bookmark-config"]');
    expect(openConfigBtn?.title).toBe('Open bookmark.json');
    expect(openConfigBtn?.innerHTML).toContain('M10.8 4.5');
  });

  test('clicking active Activity Bar tab button closes sidebar (VS Code behavior)', () => {
    setSidebarVisible(true);
    setActiveTab('files');
    expect(isSidebarVisible()).toBe(true);

    const explorerBtn = document.querySelector<HTMLButtonElement>('[data-tab="files"]');
    explorerBtn?.click();

    expect(isSidebarVisible()).toBe(false);

    // Clicking again re-opens the sidebar
    explorerBtn?.click();
    expect(isSidebarVisible()).toBe(true);
  });

  test('toggleSidebar and global hook toggle sidebar visibility', () => {
    setSidebarVisible(true);
    expect(isSidebarVisible()).toBe(true);
    expect(sidebarVisibleWidth()).toBeGreaterThan(0);

    toggleSidebar();
    expect(isSidebarVisible()).toBe(false);
    expect(sidebarVisibleWidth()).toBe(0);

    const toggleHook = (window as unknown as { __markeditToggleSidebar?: () => void }).__markeditToggleSidebar;
    expect(typeof toggleHook).toBe('function');
    toggleHook?.();
    expect(isSidebarVisible()).toBe(true);
  });

  test('outline view extracts and renders headings with level badges and click navigation', () => {
    setActiveTab('outline');
    refreshOutline();

    const items = document.querySelectorAll('.markedit-outline-item');
    expect(items.length).toBe(3);

    const badges = document.querySelectorAll('.markedit-outline-badge');
    expect(badges[0].textContent).toBe('H1');
    expect(badges[1].textContent).toBe('H2');
    expect(badges[2].textContent).toBe('H3');

    const labels = document.querySelectorAll('.markedit-outline-label');
    expect(labels[0].textContent).toBe('SuperMark Guide');
    expect(labels[1].textContent).toBe('Getting Started');
    expect(labels[2].textContent).toBe('Advanced Tips');

    // Clicking heading dispatches selection
    const dispatchSpy = jest.spyOn(window.editor, 'dispatch');
    (items[1] as HTMLElement).click();
    expect(dispatchSpy).toHaveBeenCalled();
  });

  test('openFolder renders file tree and allows expanding and opening files', async () => {
    await openFolder('/workspace/supermark');

    expect(mockInvoke).toHaveBeenCalledWith('list_folder_tree', { folder: '/workspace/supermark' });

    const rootHeader = document.querySelector('.markedit-filetree-root-header');
    expect(rootHeader).not.toBeNull();
    expect(rootHeader?.textContent).toContain('MYPROJECT');

    const dirs = document.querySelectorAll('.markedit-filetree-dir');
    expect(dirs.length).toBe(1);
    expect(dirs[0].textContent).toContain('docs');

    const files = document.querySelectorAll('.markedit-filetree-file');
    expect(files.length).toBeGreaterThan(0);

    // Clicking file calls open_document
    const indexFile = Array.from(files).find(f => f.textContent.includes('index.md')) as HTMLElement;
    expect(indexFile).toBeDefined();
    indexFile.click();

    expect(mockInvoke).toHaveBeenCalledWith('open_document', { path: '/workspace/supermark/index.md' });
  });

  test('extensibility: registerSidebarTab adds new custom tab to Activity Bar', () => {
    const customRender = jest.fn();
    registerSidebarTab({
      id: 'bookmarks',
      title: 'BOOKMARKS',
      tooltip: 'Bookmarks',
      iconSvg: '<svg class="custom-icon"></svg>',
      render: customRender,
    });

    const customBtn = document.querySelector('[data-tab="bookmarks"]');
    expect(customBtn).not.toBeNull();

    setActiveTab('bookmarks');
    expect(document.querySelector('.markedit-sidebar-title')?.textContent).toBe('BOOKMARKS');
    expect(customRender).toHaveBeenCalled();
  });

  test('three view modes (Edit, Split, Preview) work seamlessly with the sidebar layout', () => {
    const chrome = window.chromeUI as ChromeUI;

    // 1. Editor mode
    chrome.setMarkdownPreviewMode('editor');
    expect(chrome.getMarkdownPreviewMode()).toBe('editor');
    const editorEl = document.getElementById('editor');
    expect(editorEl?.style.display).not.toBe('none');

    // 2. Split Preview mode
    chrome.setMarkdownPreviewMode('split');
    expect(chrome.getMarkdownPreviewMode()).toBe('split');
    expect(document.body.classList.contains('markedit-mode-split')).toBe(true);

    const mainArea = document.getElementById('markedit-main-area');
    const previewPane = mainArea?.querySelector('.markedit-markdown-preview-pane');
    expect(previewPane).not.toBeNull();

    // 3. Preview Markdown mode
    chrome.setMarkdownPreviewMode('preview');
    expect(chrome.getMarkdownPreviewMode()).toBe('preview');
    expect(document.body.classList.contains('markedit-mode-preview')).toBe(true);

    // Sidebar toggle works inside preview mode without breaking main area
    toggleSidebar();
    expect(isSidebarVisible()).toBe(false);
    expect(mainArea?.contains(previewPane as Node)).toBe(true);

    toggleSidebar();
    expect(isSidebarVisible()).toBe(true);

    // Return to editor mode
    chrome.setMarkdownPreviewMode('editor');
    expect(chrome.getMarkdownPreviewMode()).toBe('editor');
  });

  test('omits daily-note and collapse-all icons in Explorer header on iPad', async () => {
    const win = window as unknown as { __SUPERMARK_IPAD__?: boolean };
    win.__SUPERMARK_IPAD__ = true;
    try {
      const sampleTree: FolderNode = {
        name: 'Vault',
        path: '/Vault',
        is_dir: true,
        children: [{ name: 'note.md', path: '/Vault/note.md', is_dir: false, children: [] }],
      };
      mockInvoke.mockImplementation(async (cmd) => (cmd === 'list_folder_tree' ? sampleTree : []));

      await openFolder('/Vault');
      setActiveTab('files', true);

      const actionIds = Array.from(
        document.querySelectorAll<HTMLButtonElement>('.markedit-sidebar-actions .markedit-sidebar-icon-btn'),
      ).map(btn => btn.dataset.actionId);

      expect(actionIds).not.toContain('open-folder');
      expect(actionIds).not.toContain('open-git-repo');
      expect(actionIds).not.toContain('new-file');
      expect(actionIds).not.toContain('daily-note');
      expect(actionIds).not.toContain('collapse-all');
      expect(actionIds).toEqual(['refresh-folder', 'close-sidebar']);
    } finally {
      delete win.__SUPERMARK_IPAD__;
    }
  });

  test('persists last opened folder, respects revealSidebar: false, and clears on closeFolder', async () => {
    const sampleTree: FolderNode = {
      name: 'Notes',
      path: '/Notes',
      is_dir: true,
      children: [{ name: 'index.md', path: '/Notes/index.md', is_dir: false, children: [] }],
    };
    mockInvoke.mockImplementation(async (cmd) => (cmd === 'list_folder_tree' ? sampleTree : []));

    toggleSidebar(false);
    expect(isSidebarVisible()).toBe(false);

    await openFolder('/Notes', { revealSidebar: false });
    expect(localStorage.getItem('markedit-sidebar-last-folder')).toBe('/Notes');
    expect(isSidebarVisible()).toBe(false);
    expect(document.querySelector('.markedit-sidebar-content')?.textContent).toContain('index.md');

    closeFolder();
    expect(localStorage.getItem('markedit-sidebar-last-folder')).toBeNull();
  });

  test('watches workspace folder, auto-refreshes on external change, preserves scroll, and defers during rename', async () => {
    const calls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
    let files = [
      { name: 'index.md', path: '/WatchWS/index.md', is_dir: false, children: [] },
    ];
    mockInvoke.mockImplementation(async (cmd, args) => {
      calls.push({ cmd, args: args as Record<string, unknown> | undefined });
      if (cmd === 'list_folder_tree') {
        return {
          name: 'WatchWS',
          path: '/WatchWS',
          is_dir: true,
          children: files.map(f => ({ ...f })),
        };
      }
      return [];
    });

    await openFolder('/WatchWS');
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(calls.some(c => c.cmd === 'watch_workspace_folder' && c.args?.folder === '/WatchWS')).toBe(true);

    const pane = document.getElementById('markedit-pane-files') as HTMLElement;
    pane.scrollTop = 42;

    // Same tree signature does not re-render DOM
    const beforeSame = document.querySelector('.markedit-filetree');
    const notify = (window as unknown as { __markeditWorkspaceChanged?: (folder?: string) => void }).__markeditWorkspaceChanged;
    expect(typeof notify).toBe('function');
    notify?.('/WatchWS');
    await new Promise(resolve => setTimeout(resolve, 360));
    expect(document.querySelector('.markedit-filetree')).toBe(beforeSame);

    // Different folder event is ignored
    files = [
      ...files,
      { name: 'external.md', path: '/WatchWS/external.md', is_dir: false, children: [] },
    ];
    notify?.('/OtherWS');
    await new Promise(resolve => setTimeout(resolve, 360));
    expect(document.querySelector('.markedit-sidebar-content')?.textContent).not.toContain('external.md');

    // Inline rename defers refresh until rename completes
    const label = document.querySelector<HTMLElement>('.markedit-filetree-item[data-path="/WatchWS/index.md"] .markedit-filetree-label');
    if (label !== null) {
      label.contentEditable = 'true';
    }
    notify?.('/WatchWS');
    await new Promise(resolve => setTimeout(resolve, 360));
    expect(document.querySelector('.markedit-sidebar-content')?.textContent).not.toContain('external.md');

    // Once rename ends, matching event updates the tree and preserves scroll position
    if (label !== null) {
      label.contentEditable = 'false';
    }
    notify?.('/WatchWS');
    await new Promise(resolve => setTimeout(resolve, 360));
    expect(document.querySelector('.markedit-sidebar-content')?.textContent).toContain('external.md');
    expect(pane.scrollTop).toBe(42);

    closeFolder();
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(calls.some(c => c.cmd === 'unwatch_workspace_folder' && c.args?.folder === '/WatchWS')).toBe(true);
  });

  test('auto-hides sidebar on outside click and editor typing when unpinned, and keeps it open when pinned', () => {
    setSidebarPinned(false);
    setSidebarVisible(true);
    expect(isSidebarVisible()).toBe(true);

    // Clicking inside sidebar does not hide it
    document.getElementById('markedit-sidebar')?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(isSidebarVisible()).toBe(true);

    // Clicking outside (editor) auto-hides it
    const editorEl = document.getElementById('editor');
    editorEl?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(isSidebarVisible()).toBe(false);

    // Typing inside editor auto-hides it when open and unpinned
    setSidebarVisible(true);
    editorEl?.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(isSidebarVisible()).toBe(false);

    // Non-editing key / shortcut (ArrowDown, Cmd+S) does not trigger editor auto-hide
    setSidebarVisible(true);
    editorEl?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    editorEl?.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true }));
    expect(isSidebarVisible()).toBe(true);

    // Pinning opens the sidebar if closed and disables auto-hide
    setSidebarVisible(false);
    setSidebarPinned(true);
    expect(isSidebarPinned()).toBe(true);
    expect(isSidebarVisible()).toBe(true);

    editorEl?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    editorEl?.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(isSidebarVisible()).toBe(true);

    // Unpinning restores auto-hide
    setSidebarPinned(false);
    expect(isSidebarPinned()).toBe(false);
    editorEl?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(isSidebarVisible()).toBe(false);
  });

  test('window.__markeditCloseFolder and chromeUI.closeWorkspaceFolder close active workspace folder', async () => {
    const invoke = jest.fn(async (cmd: string) => {
      if (cmd === 'list_folder_tree') {
        return { name: 'WS', path: '/WS', is_dir: true, children: [] };
      }
      return undefined;
    });
    (window as unknown as { __TAURI_INTERNALS__?: { invoke?: typeof invoke } }).__TAURI_INTERNALS__ = { invoke };

    initChromeUI();
    initSidebar();
    await openFolder('/WS');
    expect(getCurrentFolderPath()).toBe('/WS');

    window.chromeUI?.closeWorkspaceFolder?.();
    expect(getCurrentFolderPath()).toBeNull();

    await openFolder('/WS');
    expect(getCurrentFolderPath()).toBe('/WS');
    (window as unknown as { __markeditCloseFolder?: () => void }).__markeditCloseFolder?.();
    expect(getCurrentFolderPath()).toBeNull();
  });
});
