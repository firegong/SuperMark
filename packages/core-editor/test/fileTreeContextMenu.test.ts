import { describe, test, expect, beforeEach, afterEach } from '@jest/globals';
import { closeFolder, getCurrentFolderPath, initSidebar, openFolder, showFileTreeContextMenu } from '../src/chrome/sidebar';

describe('file tree context menu Close Folder', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="editor"></div><div class="markedit-chrome-root"></div>';
  });

  afterEach(() => {
    closeFolder();
    document.body.innerHTML = '';
    delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  test('shows Close Folder in root/dir/file context menus and resets workspace when clicked', async () => {
    const invoked: string[] = [];
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string) => {
        invoked.push(cmd);
        if (cmd === 'list_folder_tree') {
          return {
            name: 'MyRepo',
            path: '/workspace/MyRepo',
            is_dir: true,
            children: [
              { name: 'notes', path: '/workspace/MyRepo/notes', is_dir: true, children: [] },
              { name: 'README.md', path: '/workspace/MyRepo/README.md', is_dir: false, children: [] },
            ],
          };
        }
        return null;
      },
    };

    initSidebar();
    await openFolder('/workspace/MyRepo');
    expect(getCurrentFolderPath()).toBe('/workspace/MyRepo');

    // Root context menu has Close Folder
    showFileTreeContextMenu(10, 10, { kind: 'root', path: '/workspace/MyRepo' });
    const rootLabels = Array.from(document.querySelectorAll('.markedit-chrome-context-label')).map(el => el.textContent);
    expect(rootLabels).toContain('Close Folder');

    // Subdirectory context menu also has Close Folder
    showFileTreeContextMenu(10, 10, { kind: 'dir', path: '/workspace/MyRepo/notes' });
    const dirLabels = Array.from(document.querySelectorAll('.markedit-chrome-context-label')).map(el => el.textContent);
    expect(dirLabels).toContain('Close Folder');

    // File context menu also has Close Folder
    showFileTreeContextMenu(10, 10, { kind: 'file', path: '/workspace/MyRepo/README.md', supported: true });
    const closeItem = Array.from(document.querySelectorAll('.markedit-chrome-context-item')).find(
      el => el.textContent === 'Close Folder',
    ) as HTMLElement | undefined;
    expect(closeItem).toBeDefined();

    closeItem?.click();

    expect(getCurrentFolderPath()).toBeNull();
    expect((window as unknown as { __markeditCurrentFolderPath?: string | null }).__markeditCurrentFolderPath).toBeNull();
    expect(document.querySelector('.markedit-sidebar-empty-state')).not.toBeNull();
    expect(invoked).toContain('clear_workspace_folder');
  });
});
