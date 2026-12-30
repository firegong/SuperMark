import { describe, test, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { closeFolder, getCurrentFolderPath, initSidebar, openFolder, showFileTreeContextMenu } from '../src/chrome/sidebar';
import { getActiveTab, getOpenTabs, openDocumentInTab, resetTabsForTesting } from '../src/chrome/documentTabs';

function installNativeApiMock(overrides: Record<string, unknown> = {}) {
  const api = {
    createFile: jest.fn(async (_args: Record<string, unknown>) => true),
    deleteFile: jest.fn(async (_args: Record<string, unknown>) => true),
    moveFile: jest.fn(async (_args: Record<string, unknown>) => true),
    revealFile: jest.fn(async (_args: Record<string, unknown>) => true),
    openFile: jest.fn(async (_args: Record<string, unknown>) => true),
    getFileContent: jest.fn(async (_args: Record<string, unknown>) => '# Original\n'),
    ...overrides,
  };
  (window as unknown as { nativeModules?: { api: typeof api } }).nativeModules = { api };
  return api;
}

function clickMenuItem(label: string): void {
  const item = Array.from(document.querySelectorAll<HTMLElement>('.markedit-chrome-context-item'))
    .find(el => el.querySelector('.markedit-chrome-context-label')?.textContent === label);
  expect(item).toBeDefined();
  item?.click();
}

describe('file tree context menu actions', () => {
  const baseTree = {
    name: 'MyRepo',
    path: '/workspace/MyRepo',
    is_dir: true,
    children: [
      { name: 'notes', path: '/workspace/MyRepo/notes', is_dir: true, children: [] },
      { name: 'README.md', path: '/workspace/MyRepo/README.md', is_dir: false, children: [] },
    ],
  };

  beforeEach(() => {
    resetTabsForTesting();
    document.body.innerHTML = '<div id="editor"></div><div class="markedit-chrome-root"></div>';
  });

  afterEach(() => {
    closeFolder();
    resetTabsForTesting();
    document.body.innerHTML = '';
    delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    delete (window as unknown as { nativeModules?: unknown }).nativeModules;
    delete (window as unknown as { chromeUI?: unknown }).chromeUI;
  });

  test('shows Close Folder in root/dir/file context menus and resets workspace when clicked', async () => {
    const invoked: string[] = [];
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string) => {
        invoked.push(cmd);
        if (cmd === 'list_folder_tree') {
          return baseTree;
        }
        return null;
      },
    };

    initSidebar();
    await openFolder('/workspace/MyRepo');
    expect(getCurrentFolderPath()).toBe('/workspace/MyRepo');

    showFileTreeContextMenu(10, 10, { kind: 'root', path: '/workspace/MyRepo' });
    const rootLabels = Array.from(document.querySelectorAll('.markedit-chrome-context-label')).map(el => el.textContent);
    expect(rootLabels).toContain('Close Folder');

    showFileTreeContextMenu(10, 10, { kind: 'dir', path: '/workspace/MyRepo/notes' });
    const dirLabels = Array.from(document.querySelectorAll('.markedit-chrome-context-label')).map(el => el.textContent);
    expect(dirLabels).toContain('Close Folder');

    showFileTreeContextMenu(10, 10, { kind: 'file', path: '/workspace/MyRepo/README.md', supported: true });
    clickMenuItem('Close Folder');

    expect(getCurrentFolderPath()).toBeNull();
    expect((window as unknown as { __markeditCurrentFolderPath?: string | null }).__markeditCurrentFolderPath).toBeNull();
    expect(document.querySelector('.markedit-sidebar-empty-state')).not.toBeNull();
    expect(invoked).toContain('clear_workspace_folder');
  });

  test('executes Open, Open with Default App, Reveal, New File, New Folder, Duplicate, Copy Path, and Refresh', async () => {
    const invoked: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args?: Record<string, unknown>) => {
        invoked.push({ cmd, args });
        if (cmd === 'list_folder_tree') {
          return baseTree;
        }
        return null;
      },
    };
    const api = installNativeApiMock();

    initSidebar();
    await openFolder('/workspace/MyRepo');

    showFileTreeContextMenu(10, 10, { kind: 'file', path: '/workspace/MyRepo/README.md', supported: true });
    clickMenuItem('Open');
    await Promise.resolve();
    expect(invoked.some(c => c.cmd === 'open_document' && c.args?.path === '/workspace/MyRepo/README.md')).toBe(true);

    showFileTreeContextMenu(10, 10, { kind: 'file', path: '/workspace/MyRepo/README.md', supported: true });
    clickMenuItem('Open with Default App');
    await Promise.resolve();
    expect(api.openFile).toHaveBeenCalledWith({ path: '/workspace/MyRepo/README.md' });

    const revealLabel = /Mac|iPhone|iPad/.test(navigator.platform) ? 'Reveal in Finder' : 'Reveal in File Explorer';
    showFileTreeContextMenu(10, 10, { kind: 'file', path: '/workspace/MyRepo/README.md', supported: true });
    clickMenuItem(revealLabel);
    await Promise.resolve();
    expect(api.revealFile).toHaveBeenCalledWith({ path: '/workspace/MyRepo/README.md' });

    showFileTreeContextMenu(10, 10, { kind: 'file', path: '/workspace/MyRepo/README.md', supported: true });
    clickMenuItem('Duplicate');
    await new Promise(resolve => setTimeout(resolve, 15));
    expect(api.createFile).toHaveBeenCalledWith({
      options: { path: '/workspace/MyRepo/README copy.md', isDirectory: false, content: '# Original\n' },
    });

    showFileTreeContextMenu(10, 10, { kind: 'dir', path: '/workspace/MyRepo/notes' });
    clickMenuItem('New File...');
    await new Promise(resolve => setTimeout(resolve, 15));
    expect(api.createFile).toHaveBeenCalledWith({
      options: { path: '/workspace/MyRepo/notes/Untitled.md', isDirectory: false, content: '' },
    });

    showFileTreeContextMenu(10, 10, { kind: 'dir', path: '/workspace/MyRepo/notes' });
    clickMenuItem('New Folder...');
    await new Promise(resolve => setTimeout(resolve, 15));
    expect(api.createFile).toHaveBeenCalledWith({
      options: { path: '/workspace/MyRepo/notes/New Folder', isDirectory: true },
    });

    const listCallsBefore = invoked.filter(c => c.cmd === 'list_folder_tree').length;
    showFileTreeContextMenu(10, 10, { kind: 'root', path: '/workspace/MyRepo' });
    clickMenuItem('Refresh');
    await new Promise(resolve => setTimeout(resolve, 15));
    expect(invoked.filter(c => c.cmd === 'list_folder_tree').length).toBeGreaterThan(listCallsBefore);

    // Copy Path falls back to native clipboard when navigator.clipboard is unavailable in jsdom
    showFileTreeContextMenu(10, 10, { kind: 'file', path: '/workspace/MyRepo/README.md', supported: true });
    clickMenuItem('Copy Path');
    await new Promise(resolve => setTimeout(resolve, 10));
    showFileTreeContextMenu(10, 10, { kind: 'file', path: '/workspace/MyRepo/README.md', supported: true });
    clickMenuItem('Copy Relative Path');
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(invoked.some(c => c.cmd === 'copy_preview_clipboard' && c.args?.text === '/workspace/MyRepo/README.md')).toBe(true);
    expect(invoked.some(c => c.cmd === 'copy_preview_clipboard' && c.args?.text === 'README.md')).toBe(true);
  });

  test('deletes files and closes matching open tabs, or alerts on failure', async () => {
    const showAlert = jest.fn(async (_opts: Record<string, unknown>) => 0);
    (window as unknown as { chromeUI?: { showAlert: typeof showAlert } }).chromeUI = { showAlert };
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string) => (cmd === 'list_folder_tree' ? baseTree : null),
    };
    const api = installNativeApiMock();

    initSidebar();
    await openFolder('/workspace/MyRepo');
    await openDocumentInTab({ filePath: '/workspace/MyRepo/README.md', text: '# Readme' });
    expect(getActiveTab()?.filePath).toBe('/workspace/MyRepo/README.md');

    showFileTreeContextMenu(10, 10, { kind: 'file', path: '/workspace/MyRepo/README.md', supported: true });
    clickMenuItem('Delete');
    await new Promise(resolve => setTimeout(resolve, 20));

    expect(showAlert).toHaveBeenCalledWith(expect.objectContaining({ title: 'Delete File' }));
    expect(api.deleteFile).toHaveBeenCalledWith({ path: '/workspace/MyRepo/README.md' });
    expect(getOpenTabs().some(t => t.filePath === '/workspace/MyRepo/README.md')).toBe(false);

    // Failure shows explicit Delete Failed alert
    api.deleteFile.mockImplementationOnce(async () => false);
    showFileTreeContextMenu(10, 10, { kind: 'dir', path: '/workspace/MyRepo/notes' });
    clickMenuItem('Delete');
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(showAlert).toHaveBeenCalledWith(expect.objectContaining({ title: 'Delete Failed' }));
  });

  test('renames a markdown file, refactors links, and updates open tab path', async () => {
    const invoked: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args?: Record<string, unknown>) => {
        invoked.push({ cmd, args });
        if (cmd === 'list_folder_tree') {
          return baseTree;
        }
        return null;
      },
    };
    const api = installNativeApiMock();

    initSidebar();
    await openFolder('/workspace/MyRepo');
    await openDocumentInTab({ filePath: '/workspace/MyRepo/README.md', text: '# Readme' });

    showFileTreeContextMenu(10, 10, { kind: 'file', path: '/workspace/MyRepo/README.md', supported: true });
    clickMenuItem('Rename');

    const label = document.querySelector<HTMLElement>('.markedit-filetree-item[data-path="/workspace/MyRepo/README.md"] .markedit-filetree-label');
    expect(label?.contentEditable).toBe('true');
    if (label !== null) {
      label.textContent = 'INTRO.md';
      label.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    }
    await new Promise(resolve => setTimeout(resolve, 25));

    expect(api.moveFile).toHaveBeenCalledWith({
      options: { from: '/workspace/MyRepo/README.md', to: '/workspace/MyRepo/INTRO.md', overwrite: false },
    });
    expect(invoked.some(c =>
      c.cmd === 'update_links_for_rename'
      && c.args?.oldPath === '/workspace/MyRepo/README.md'
      && c.args.newPath === '/workspace/MyRepo/INTRO.md',
    )).toBe(true);
    expect(getOpenTabs().some(t => t.filePath === '/workspace/MyRepo/INTRO.md')).toBe(true);
  });
});
