import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test, beforeEach, afterEach, jest } from '@jest/globals';
import { EditorView } from '@codemirror/view';
import type { ExtensionUpdateBehavior, ExtensionsManagerState } from '../src/chrome/extensionsModal';
import type { UserSettings } from '../src/chrome/settingsModal';
import {
  exportMarkdownHtml,
  exportMarkdownJpg,
  exportMarkdownPdf,
  exportMarkdownPng,
  htmlFileNameFor,
  jpgFileNameFor,
  pdfDirectoryFor,
  pdfFileNameFor,
  pngFileNameFor,
  setMarkdownPreviewMode,
  setMarkdownRenderer,
  syncScroll,
} from '../src/chrome/markdownPreview';
import { clampExportDimensions } from '../src/chrome/pngExport';
import { formatPageSelection, parsePageSelection } from '../src/chrome/pdfExportModal';
import { setDocumentPath } from '../src/common/documentPath';
import { KEYBINDING_ACTIONS } from '../src/chrome/keybindings';
import { createLivePreviewExtension, livePreviewExtension, setEditorLivePreview, setLivePreviewElements } from '../src/chrome/liveEditorPreview';
import { beginExtensionScript, endExtensionScript, resetThemeContributions } from '../src/chrome/themeExtensions';
import {
  renderMarkdownToHtml,
  getActiveMarkdownRenderer,
} from '../src/modules/markdown-renderer';
import * as editor from './utils/editor';
import { initChromeUI } from '../src/chrome';
import { initStatusBar, setStatusBarDocumentMeta, updateStatusBar } from '../src/chrome/statusBar';
import { showAlert, showTextBox } from '../src/api/ui';
import { saveDocument } from '../src/api/methods';

describe('Chrome UI', () => {
  let mockedWebModules: {
    search: {
      setState: jest.Mock;
      updateQuery: jest.Mock;
      findNext: jest.Mock;
      findPrevious: jest.Mock;
      replaceNext: jest.Mock;
      replaceAll: jest.Mock;
      getCounterInfo: jest.Mock;
    };
    toc: {
      getTableOfContents: jest.Mock;
      gotoHeader: jest.Mock;
    };
    core: {
      getEditorText: jest.Mock;
      restoreFocus: jest.Mock;
    };
    selection: {
      getText: jest.Mock;
      gotoLine: jest.Mock;
    };
    api: {
      getMenuItemState: jest.Mock;
      handleContextMenuAction: jest.Mock;
    };
  };

  beforeEach(() => {
    document.body.innerHTML = '';
    editor.setUp('# Hello\n\nWorld.\n\n## Section\n\nMore text.');

    mockedWebModules = {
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
        getTableOfContents: jest.fn(() => [
          { title: 'Hello', level: 1, from: 0, to: 7, selected: true, lineNumber: 1 },
          { title: 'Section', level: 2, from: 10, to: 19, selected: false, lineNumber: 4 },
        ]),
        gotoHeader: jest.fn(),
      },
      core: {
        getEditorText: jest.fn(() => window.editor.state.doc.toString()),
        restoreFocus: jest.fn(),
      },
      selection: {
        getText: jest.fn(() => ''),
        gotoLine: jest.fn(),
      },
      api: {
        getMenuItemState: jest.fn(() => ({})),
        handleContextMenuAction: jest.fn(),
      },
    };

    window.webModules = mockedWebModules as unknown as typeof window.webModules;
    initChromeUI();
  });

  test('initChromeUI creates root and exposes controller', () => {
    expect(document.getElementById('markedit-chrome-root')).not.toBeNull();
    expect(window.chromeUI).toBeDefined();
  });

  test('openFindBar renders find bar and enables search state', () => {
    (window.chromeUI as ChromeUI).openFindBar(false);

    expect(document.querySelector('.markedit-chrome-findbar')).not.toBeNull();
    expect(mockedWebModules.search.setState).toHaveBeenCalledWith({ enabled: true });
  });

  test('openFindBar with replace shows replace controls', () => {
    (window.chromeUI as ChromeUI).openFindBar(true);

    const replaceRow = document.querySelector('.markedit-chrome-replace-row');
    expect(replaceRow).not.toBeNull();
    expect(replaceRow?.classList.contains('markedit-chrome-hidden')).toBe(false);
  });

  test('openFindBar expands replace in-place without clearing query and seeds single-line selection', () => {
    (mockedWebModules.selection as Record<string, unknown>).getText = jest.fn(() => 'selectedWord');
    (window.chromeUI as ChromeUI).openFindBar(false);

    const findInput = document.querySelector('.markedit-chrome-findbar-input') as HTMLInputElement;
    expect(findInput.value).toBe('selectedWord');

    (window.chromeUI as ChromeUI).openFindBar(true);
    const replaceRow = document.querySelector('.markedit-chrome-replace-row') as HTMLElement;
    expect(replaceRow.classList.contains('markedit-chrome-hidden')).toBe(false);
    expect((document.querySelector('.markedit-chrome-findbar-input') as HTMLInputElement).value).toBe('selectedWord');
  });

  test('toggleToc renders headings and supports filtering', () => {
    (window.chromeUI as ChromeUI).toggleToc();

    const items = document.querySelectorAll('.markedit-chrome-toc .markedit-chrome-list-item');
    expect(items.length).toBe(2);
    expect(items[0].textContent).toBe('Hello');
    expect(items[1].textContent).toBe('Section');

    const filter = document.querySelector('.markedit-chrome-toc input') as HTMLInputElement;
    filter.value = 'sect';
    filter.dispatchEvent(new Event('input', { bubbles: true }));

    expect(document.querySelectorAll('.markedit-chrome-toc .markedit-chrome-list-item').length).toBe(1);
  });

  test('toggleStatistics computes document statistics', () => {
    (window.chromeUI as ChromeUI).toggleStatistics();

    const body = document.querySelector('.markedit-chrome-statistics .markedit-chrome-popover-body');
    expect(body?.textContent).toContain('Characters');
    expect(body?.textContent).toContain('Words');
    expect(body?.textContent).toContain('Document');
  });

  test('openGotoLine prompts and jumps on Enter', () => {
    (window.chromeUI as ChromeUI).openGotoLine();

    const input = document.querySelector('.markedit-chrome-goto input') as HTMLInputElement;
    expect(input).not.toBeNull();

    input.value = '2';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(mockedWebModules.selection.gotoLine).toHaveBeenCalledWith({ lineNumber: 2 });
  });

  test('closeAll removes active panel', () => {
    (window.chromeUI as ChromeUI).openFindBar(false);
    (window.chromeUI as ChromeUI).closeAll();

    expect(document.querySelector('.markedit-chrome-findbar')).toBeNull();
  });

  test('Escape closes overlays and restores focus', () => {
    (window.chromeUI as ChromeUI).openFindBar(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(document.querySelector('.markedit-chrome-findbar')).toBeNull();
    expect(mockedWebModules.core.restoreFocus).toHaveBeenCalled();
  });

  test('showTextBox renders modal and resolves with value on OK', async () => {
    const promise = (window.chromeUI as ChromeUI).showTextBox({ title: 'Rename', defaultValue: 'old', placeholder: 'Name' });

    const input = document.querySelector('.markedit-chrome-modal-input') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.value).toBe('old');
    expect(input.placeholder).toBe('Name');
    expect(document.querySelector('.markedit-chrome-modal-title')?.textContent).toBe('Rename');

    input.value = 'new';
    (document.querySelector('.markedit-chrome-action-button') as HTMLButtonElement | null)?.click();

    await expect(promise).resolves.toBe('new');
    expect(document.querySelector('.markedit-chrome-modal-backdrop')).toBeNull();
  });

  test('showTextBox resolves with value on Enter', async () => {
    const promise = (window.chromeUI as ChromeUI).showTextBox({ defaultValue: 'initial' });

    const input = document.querySelector('.markedit-chrome-modal-input') as HTMLInputElement;
    input.value = 'submitted';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    await expect(promise).resolves.toBe('submitted');
  });

  test('showTextBox resolves with undefined on Cancel', async () => {
    const promise = (window.chromeUI as ChromeUI).showTextBox({ title: 'Discard' });

    const buttons = document.querySelectorAll('.markedit-chrome-modal-footer .markedit-chrome-button');
    const cancelButton = Array.from(buttons).find(button => button.textContent === 'Cancel') as HTMLButtonElement;
    cancelButton.click();

    await expect(promise).resolves.toBeUndefined();
  });

  test('showTextBox resolves with undefined on Escape', async () => {
    const promise = (window.chromeUI as ChromeUI).showTextBox({});

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    await expect(promise).resolves.toBeUndefined();
    expect(mockedWebModules.core.restoreFocus).toHaveBeenCalled();
  });

  test('showContextMenu renders items and separators', () => {
    (window.chromeUI as ChromeUI).showContextMenu({
      location: { x: 100, y: 200 },
      items: [
        { separator: true },
        { separator: false, title: 'Cut', actionID: 'cut' },
        { separator: false, title: 'Copy', actionID: 'copy', modifiers: ['Ctrl'], key: 'C' },
        { separator: false, title: 'Paste', actionID: 'paste' },
      ],
    });

    const menu = document.querySelector('.markedit-chrome-context-menu') as HTMLElement;
    expect(menu).not.toBeNull();
    expect(menu.style.left).toBe('100px');
    expect(menu.style.top).toBe('200px');

    const items = document.querySelectorAll('.markedit-chrome-context-item');
    expect(items.length).toBe(3);
    expect(items[0].textContent).toContain('Cut');
    expect(items[1].textContent).toContain('Copy');
    expect(items[1].textContent).toContain('Ctrl+C');
    expect(items[2].textContent).toContain('Paste');

    expect(document.querySelectorAll('.markedit-chrome-context-separator').length).toBe(1);
  });

  test('showContextMenu invokes handleContextMenuAction when clicking an item', () => {
    (window.chromeUI as ChromeUI).showContextMenu({
      location: { x: 0, y: 0 },
      items: [
        { separator: false, title: 'Delete', actionID: 'delete' },
      ],
    });

    const item = document.querySelector('.markedit-chrome-context-item') as HTMLElement;
    item.click();

    expect(mockedWebModules.api.handleContextMenuAction).toHaveBeenCalledWith({ id: 'delete' });
    expect(document.querySelector('.markedit-chrome-context-backdrop')).toBeNull();
  });

  test('showContextMenu renders disabled and checked states', () => {
    mockedWebModules.api.getMenuItemState.mockImplementation(args => {
      const { id } = args as { id: string };
      if (id === 'bold') {
        return { isSelected: true };
      }
      if (id === 'italic') {
        return { isEnabled: false };
      }
      return {};
    });

    (window.chromeUI as ChromeUI).showContextMenu({
      location: { x: 0, y: 0 },
      items: [
        { separator: false, title: 'Bold', actionID: 'bold', stateGetterID: 'bold' },
        { separator: false, title: 'Italic', actionID: 'italic', stateGetterID: 'italic' },
      ],
    });

    const items = document.querySelectorAll('.markedit-chrome-context-item');
    expect(items[0].textContent).toContain('✓ Bold');
    expect(items[1].classList.contains('markedit-chrome-disabled')).toBe(true);
  });

  test('showContextMenu renders nested submenus', () => {
    (window.chromeUI as ChromeUI).showContextMenu({
      location: { x: 0, y: 0 },
      items: [
        {
          separator: false,
          title: 'Share',
          children: [
            { separator: false, title: 'Email', actionID: 'email' },
          ],
        },
      ],
    });

    const submenu = document.querySelector('.markedit-chrome-submenu');
    expect(submenu).not.toBeNull();
    expect(submenu?.textContent).toContain('Email');
  });
});

describe('Extensions Manager', () => {
  let invokeMock: jest.Mock<(_cmd: string, args?: Record<string, unknown>) => Promise<ExtensionsManagerState>>;

  const sampleState: ExtensionsManagerState = {
    catalog: [
      {
        id: 'supermark-parser-gfm',
        name: 'GitHub Flavored Markdown',
        description: 'Standalone GFM parser extension.',
        author: 'firegong',
        homepage: 'https://github.com/firegong/SuperMark-extensions',
        category: 'extension',
        featured: true,
        latest: { version: '1.2.0', url: 'https://example.com/supermark-parser-gfm.js', sha256: 'abc', notes: 'Bug fixes' },
      },
      {
        id: 'markedit-theme-catppuccin',
        name: 'Catppuccin Theme',
        description: 'A soothing pastel theme.',
        author: 'Catppuccin',
        homepage: 'https://github.com/Catppuccin/markedit-theme-catppuccin',
        category: 'theme',
        colorScheme: 'both',
        colorPatterns: [
          '#eff1f5,#4c4f69,#1e66f5,#d20f39,#40a02b,#9ca0b0',
          '#1e1e2e,#cdd6f4,#89b4fa,#f38ba8,#a6e3a1,#6c7086',
        ],
        featured: false,
        latest: { version: '2.0.0', url: 'https://example.com/catppuccin.zip', sha256: 'def' },
      },
    ],
    installed: [
      {
        id: 'markedit-theme-sample',
        version: '1.1.0',
        file: 'markedit-theme-sample.zip',
        enabled: true,
      },
    ],
    updates: [
      {
        id: 'markedit-theme-sample',
        installedVersion: '1.1.0',
        latestVersion: '1.2.0',
      },
    ],
    updateBehavior: 'quiet',
    appVersion: '1.0.0',
  };

  const refreshedState: ExtensionsManagerState = {
    catalog: sampleState.catalog,
    installed: [],
    updates: [],
    updateBehavior: 'notify',
    appVersion: '1.0.0',
  };

  const tick = () => new Promise(resolve => { setTimeout(resolve, 0); });

  async function openAndRender(tab: 'discover' | 'installed' | 'updates'): Promise<void> {
    (window.chromeUI as ChromeUI).openExtensionsManager(tab);
    await tick();
  }

  beforeEach(() => {
    document.body.innerHTML = '';
    editor.setUp('# Hello\n\nWorld.');

    invokeMock = jest.fn(async (_cmd: string, args?: Record<string, unknown>): Promise<ExtensionsManagerState> => {
      if (args !== undefined && 'behavior' in args) {
        return { ...sampleState, updateBehavior: args.behavior as ExtensionUpdateBehavior };
      }

      return sampleState;
    });

    window.__TAURI_INTERNALS__ = { invoke: invokeMock } as unknown as typeof window.__TAURI_INTERNALS__;
    window.webModules = {
      core: { restoreFocus: jest.fn() },
    } as unknown as typeof window.webModules;
    initChromeUI();
  });

  test('openExtensionsManager renders Discover theme cards and Manage Theme title', async () => {
    await openAndRender('discover');

    expect(document.querySelector('.markedit-chrome-extensions-backdrop')).not.toBeNull();
    expect(document.querySelector('.markedit-chrome-extensions-title')?.textContent).toBe('Manage Theme');
    expect(invokeMock).toHaveBeenCalledWith('extensions_get_state', { forceRefresh: false });

    const cards = document.querySelectorAll('.markedit-chrome-extensions-card');
    expect(cards.length).toBe(1);
    expect(cards[0].textContent).toContain('Catppuccin Theme');
    expect(cards[0].textContent).not.toContain('GitHub Flavored Markdown');

    const icons = document.querySelectorAll('.markedit-ext-icon');
    expect(icons.length).toBe(1);

    expect(document.querySelector('.markedit-ext-theme-preview')).not.toBeNull();
    expect(document.querySelectorAll('.markedit-ext-theme-pane').length).toBe(2);
  });

  test('Installed tab excludes non-theme extensions and builtins, showing installed themes only', async () => {
    invokeMock.mockImplementation(async () => ({
      ...sampleState,
      builtins: [{
        id: 'supermarkdown',
        name: 'SuperMarkdown',
        description: 'Markdown parser',
        version: '0.1.0',
        enabled: true,
      }],
      installed: [
        ...sampleState.installed,
        { id: 'supermark-parser-gfm', version: '1.0.0', file: 'supermark-parser-gfm.js', enabled: true },
      ],
    }));
    await openAndRender('installed');

    const rows = document.querySelectorAll('.markedit-chrome-extensions-row');
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toContain('markedit-theme-sample');
    expect(rows[0].textContent).not.toContain('SuperMarkdown');
    expect(rows[0].textContent).not.toContain('supermark-parser-gfm');
  });

  test('search filters Discover cards', async () => {
    await openAndRender('discover');

    const search = document.querySelector('.markedit-chrome-extensions-search') as HTMLInputElement;
    search.value = 'catppuccin';
    search.dispatchEvent(new Event('input', { bubbles: true }));

    const cards = document.querySelectorAll('.markedit-chrome-extensions-card');
    expect(cards.length).toBe(1);
    expect(cards[0].textContent).toContain('Catppuccin Theme');
  });

  test('Discover tab lists only Light & Dark paired themes and shows a support notice', async () => {
    invokeMock.mockImplementation(async () => ({
      ...sampleState,
      catalog: [
        ...sampleState.catalog,
        {
          id: 'markedit-theme-dark-only',
          name: 'Dark Only Theme',
          description: 'Single dark mode theme.',
          category: 'theme',
          colorScheme: 'dark',
          latest: { version: '1.0.0', url: 'https://example.com/dark.zip', sha256: '111' },
        },
        {
          id: 'markedit-theme-light-only',
          name: 'Light Only Theme',
          description: 'Single light mode theme.',
          category: 'theme',
          colorScheme: 'light',
          latest: { version: '1.0.0', url: 'https://example.com/light.zip', sha256: '222' },
        },
      ],
    }));
    await openAndRender('discover');

    const notice = document.querySelector('.markedit-chrome-extensions-notice');
    expect(notice?.textContent).toContain('Light and Dark');

    const cards = document.querySelectorAll('.markedit-chrome-extensions-card');
    expect(cards.length).toBe(1);
    expect(cards[0].textContent).toContain('Catppuccin Theme');
    expect(document.body.textContent).not.toContain('Dark Only Theme');
    expect(document.body.textContent).not.toContain('Light Only Theme');
  });

  test('clicking Install invokes extensions_install', async () => {
    await openAndRender('discover');

    const installButton = document.querySelector('[data-action="install"][data-extension-id="markedit-theme-catppuccin"]') as HTMLButtonElement;
    expect(installButton).not.toBeNull();
    installButton.click();

    expect(invokeMock).toHaveBeenCalledWith('extensions_install', { id: 'markedit-theme-catppuccin' });
  });

  test('Installed tab lists extensions and supports toggle/uninstall', async () => {
    await openAndRender('installed');

    const rows = document.querySelectorAll('.markedit-chrome-extensions-row');
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toContain('markedit-theme-sample');

    const toggle = document.querySelector('[data-action="toggle-enabled"][data-extension-id="markedit-theme-sample"]') as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    toggle.click();

    expect(invokeMock).toHaveBeenCalledWith('extensions_set_enabled', { id: 'markedit-theme-sample', enabled: false });

    await tick();

    const uninstallButton = document.querySelector('[data-action="uninstall"][data-extension-id="markedit-theme-sample"]') as HTMLButtonElement;
    uninstallButton.click();

    expect(invokeMock).toHaveBeenCalledWith('extensions_uninstall', { id: 'markedit-theme-sample' });
  });

  test('Updates tab lists pending updates and Update All invokes extensions_update', async () => {
    await openAndRender('updates');

    const rows = document.querySelectorAll('.markedit-chrome-extensions-row');
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toContain('1.1.0');
    expect(rows[0].textContent).toContain('1.2.0');

    const updateAllButton = document.querySelector('[data-action="update-all"]') as HTMLButtonElement;
    expect(updateAllButton).not.toBeNull();
    expect(updateAllButton.textContent).toBe('Update All (1)');
    updateAllButton.click();

    expect(invokeMock).toHaveBeenCalledWith('extensions_update', {});
  });

  test('changing update behavior invokes extensions_set_update_behavior', async () => {
    await openAndRender('discover');

    const select = document.querySelector('[data-action="update-behavior"]') as HTMLSelectElement;
    select.value = 'automatic';
    select.dispatchEvent(new Event('change', { bubbles: true }));

    expect(invokeMock).toHaveBeenCalledWith('extensions_set_update_behavior', { behavior: 'automatic' });
  });

  test('refresh button invokes extensions_get_state with forceRefresh', async () => {
    await openAndRender('discover');

    const refreshButton = Array.from(document.querySelectorAll('.markedit-chrome-extensions-header-actions .markedit-chrome-button'))
      .find(button => button.textContent === '↻') as HTMLButtonElement;
    refreshButton.click();

    expect(invokeMock).toHaveBeenCalledWith('extensions_get_state', { forceRefresh: true });
  });

  test('Install from URL expands input and invokes extensions_install_url', async () => {
    await openAndRender('discover');

    const urlButton = Array.from(document.querySelectorAll('.markedit-chrome-extensions-header-actions .markedit-chrome-button'))
      .find(button => button.textContent === 'Install from URL...') as HTMLButtonElement;
    urlButton.click();

    const urlInput = document.querySelector('.markedit-chrome-extensions-url-input') as HTMLInputElement;
    expect(urlInput).not.toBeNull();

    urlInput.value = 'https://example.com/custom.zip';
    urlInput.dispatchEvent(new Event('input', { bubbles: true }));
    urlInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(invokeMock).toHaveBeenCalledWith('extensions_install_url', { url: 'https://example.com/custom.zip' });
  });

  test('Open Folder invokes extensions_open_folder', async () => {
    await openAndRender('discover');

    const folderButton = Array.from(document.querySelectorAll('.markedit-chrome-extensions-header-actions .markedit-chrome-button'))
      .find(button => button.textContent === 'Open Folder') as HTMLButtonElement;
    folderButton.click();

    expect(invokeMock).toHaveBeenCalledWith('extensions_open_folder', {});
  });

  test('Ctrl+Shift+X is left to Format > Strikethrough', () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'X', ctrlKey: true, shiftKey: true, bubbles: true }));

    expect(document.querySelector('.markedit-chrome-extensions-backdrop')).toBeNull();
  });

  test('Escape closes Extensions Manager and restores focus', async () => {
    await openAndRender('discover');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(document.querySelector('.markedit-chrome-extensions-backdrop')).toBeNull();
    expect((window.webModules.core as { restoreFocus: jest.Mock }).restoreFocus).toHaveBeenCalled();
  });

  test('gracefully falls back to empty state when Tauri internals are unavailable', async () => {
    window.__TAURI_INTERNALS__ = undefined;
    (window.chromeUI as ChromeUI).openExtensionsManager('discover');

    await tick();

    expect(document.querySelector('.markedit-chrome-extensions-empty')?.textContent).toBe('No themes found.');
  });

  test('displays error banner when IPC call rejects', async () => {
    let installCalls = 0;
    invokeMock.mockImplementation(async (cmd: string, args?: Record<string, unknown>): Promise<ExtensionsManagerState> => {
      if (cmd === 'extensions_install' && args !== undefined && 'id' in args && args.id === 'markedit-theme-catppuccin') {
        installCalls += 1;
        if (installCalls === 1) {
          throw new Error('Network unavailable');
        }
      }

      return sampleState;
    });

    await openAndRender('discover');

    const installButton = document.querySelector('[data-action="install"][data-extension-id="markedit-theme-catppuccin"]') as HTMLButtonElement;
    installButton.click();

    await tick();

    const errorBanner = document.querySelector('.markedit-chrome-extensions-error') as HTMLElement;
    expect(errorBanner).not.toBeNull();
    expect(errorBanner.textContent).toContain('Network unavailable');
  });

  test('Update All button is hidden when no updates are available', async () => {
    invokeMock.mockResolvedValue(refreshedState);
    await openAndRender('updates');

    const updateAllButton = document.querySelector('[data-action="update-all"]') as HTMLButtonElement;
    expect(updateAllButton.classList.contains('markedit-chrome-hidden')).toBe(true);
  });

  test('Sample Theme button creates sample theme extension and switches to Installed tab', async () => {
    const withSample: ExtensionsManagerState = {
      ...sampleState,
      installed: [
        ...sampleState.installed,
        { id: 'supermark-theme-sample', file: 'supermark-theme-sample.js', installDate: '2026-04-02T00:00:00Z' },
      ],
    };
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'extensions_create_sample_theme') {
        return { path: '/ext/scripts/supermark-theme-sample.js', state: withSample } as unknown as ExtensionsManagerState;
      }
      return sampleState;
    });

    await openAndRender('discover');

    const sampleBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('.markedit-chrome-extensions-header-actions button'))
      .find(btn => btn.textContent === 'Sample Theme');
    expect(sampleBtn).toBeDefined();
    sampleBtn?.click();
    await tick();

    expect(invokeMock).toHaveBeenCalledWith('extensions_create_sample_theme', {});
    expect(document.querySelector('.markedit-chrome-extensions-body')?.textContent).toContain('supermark-theme-sample');
  });
});

describe('Settings Modal', () => {
  let settingsInvokeMock: jest.Mock<(_cmd: string, _args?: Record<string, unknown>) => Promise<UserSettings>>;
  let configSetters: Record<string, jest.Mock>;

  const sampleSettings: UserSettings = {
    theme: 'supermark-light',
    themeExtension: '',
    fontFamily: 'ui-monospace',
    fontSize: 16,
    showLineNumbers: true,
    showActiveLineIndicator: true,
    invisiblesBehavior: 'selection',
    typewriterMode: false,
    focusMode: false,
    livePreview: false,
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
    lineWrapping: true,
    lineHeight: 1.5,
    tabKeyBehavior: 2,
    indentUnit: '    ',
    suggestWhileTyping: true,
    autoCharacterPairs: true,
    imagePasteFolder: 'assets',
    autoArrows: true,
    arrowReplacements: '{"->":"→","=>":"⇒"}',
    smartQuotesEnabled: true,
    selectionToolbar: true,
    insertFinalNewline: true,
    trimTrailingWhitespace: false,
    appearance: 'system',
    newFilenameExtension: 'md',
    defaultTextEncoding: 'UTF-8',
    defaultLineBreak: '\n',
    startupBehavior: 'newDocument',
    checkForUpdates: true,
    reduceTransparency: false,
    uiFontSize: 0,
    markdownRenderer: 'extended',
    diagramServer: 'https://kroki.io',
    diagramRendering: 'auto',
    plantumlCommand: 'plantuml',
    javaHome: '',
    d2Command: 'd2',
    previewThemeStyles: {},
    supermarkCaptionGuidelines: true,
    enableCodeExecution: false,
    codeExecutionTimeoutSeconds: 5,
    keybindings: '{}',
  };

  const tick = () => new Promise(resolve => { setTimeout(resolve, 0); });
  const themeButton = () => document.querySelector('.markedit-theme-picker-button') as HTMLButtonElement;
  const themeOptions = () => Array.from(document.querySelectorAll<HTMLElement>('.markedit-theme-picker-option'));
  const selectTheme = (value: string) => {
    themeButton().click();
    const option = themeOptions().find(element => element.dataset.value === value);
    expect(option).toBeDefined();
    option?.click();
  };

  beforeEach(() => {
    document.body.innerHTML = '';
    editor.setUp('# Hello\n\nWorld.');

    settingsInvokeMock = jest.fn(async (cmd: string, _args?: Record<string, unknown>): Promise<UserSettings> => {
      if (cmd === 'extensions_get_state') {
        return {
          catalog: [],
          installed: [],
          updates: [],
          updateBehavior: 'quiet',
          appVersion: '1.0.0',
        } as unknown as UserSettings;
      }

      return sampleSettings;
    });
    window.__TAURI_INTERNALS__ = { invoke: settingsInvokeMock } as unknown as typeof window.__TAURI_INTERNALS__;

    configSetters = {
      setTheme: jest.fn(),
      setFontSize: jest.fn(),
      setShowLineNumbers: jest.fn(),
      setShowActiveLineIndicator: jest.fn(),
      setInvisiblesBehavior: jest.fn(),
      setTypewriterMode: jest.fn(),
      setFocusMode: jest.fn(),
      setLineWrapping: jest.fn(),
      setLineHeight: jest.fn(),
      setTabKeyBehavior: jest.fn(),
      setIndentUnit: jest.fn(),
      setSuggestWhileTyping: jest.fn(),
      setSmartQuotesEnabled: jest.fn(),
      setAutoCharacterPairs: jest.fn(),
      setDefaultLineBreak: jest.fn(),
    };

    window.webModules = {
      core: { restoreFocus: jest.fn() },
      config: configSetters,
    } as unknown as typeof window.webModules;

    initChromeUI();
  });

  test('openSettings renders tabs and theme drop-down', async () => {
    (window.chromeUI as ChromeUI).openSettings('editor');
    await tick();

    expect(document.querySelector('.markedit-chrome-settings-backdrop')).not.toBeNull();
    expect(document.querySelector('.markedit-chrome-settings-title')?.textContent).toBe('Settings');

    const tabs = document.querySelectorAll('.markedit-chrome-settings-tab');
    expect(tabs.length).toBe(5);
    expect(Array.from(tabs).map(tab => tab.textContent)).toEqual(['General', 'Editor', 'Assistant', 'Preview', 'Window']);

    // A drop-down whose button and options show SuperMark built-in without Light/Dark split.
    expect(themeButton().dataset.value).toBe('supermark');
    expect(themeButton().querySelector('.markedit-theme-swatch')).not.toBeNull();
    expect(themeOptions().length).toBe(1);
    expect(themeOptions().every(option => option.querySelector('.markedit-theme-swatch') !== null)).toBe(true);
    expect(themeOptions().some(option => /\((Light|Dark)\)/.test(option.textContent))).toBe(false);
    expect(themeOptions().find(option => option.getAttribute('aria-selected') === 'true')?.dataset.value).toBe('supermark');

    expect(document.querySelector('.markedit-settings-more-themes')).not.toBeNull();
  });

  test('theme drop-down works with the keyboard, and Escape closes only the list', async () => {
    const theming = window as unknown as { __markeditTheming__?: { customThemes: Record<string, unknown> } };
    theming.__markeditTheming__ = { customThemes: {} };
    resetThemeContributions();
    beginExtensionScript();
    theming.__markeditTheming__.customThemes.light = 'sample-light';
    theming.__markeditTheming__.customThemes.dark = 'sample-dark';
    endExtensionScript('supermark-theme-sample.js');

    try {
      (window.chromeUI as ChromeUI).openSettings('editor');
      await tick();

      themeButton().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      expect(themeButton().getAttribute('aria-expanded')).toBe('true');
      const list = document.querySelector('.markedit-theme-picker-list') as HTMLElement;
      expect(list.getAttribute('aria-activedescendant')).toBe(themeOptions().find(option => option.getAttribute('aria-selected') === 'true')?.id);

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(themeButton().getAttribute('aria-expanded')).toBe('false');
      expect(document.querySelector('.markedit-chrome-settings-backdrop')).not.toBeNull();

      themeButton().click();
      list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      list.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await tick();
      expect(settingsInvokeMock).toHaveBeenCalledWith('settings_update', { patch: { themeExtension: 'supermark-theme-sample.js' } });
    } finally {
      resetThemeContributions();
      delete theming.__markeditTheming__;
    }
  });

  test('selecting SuperMark built-in theme invokes settings_update while preserving light/dark mode', async () => {
    settingsInvokeMock.mockImplementation(async () => ({ ...sampleSettings, theme: 'supermark-dark', appearance: 'dark', themeExtension: 'markedit-theme-one-dark.js' }));
    (window.chromeUI as ChromeUI).openSettings('editor');
    await tick();

    selectTheme('supermark');
    await tick();

    expect(settingsInvokeMock).toHaveBeenCalledWith('settings_update', { patch: { themeExtension: '' } });
    expect(settingsInvokeMock).toHaveBeenCalledWith('settings_update', { patch: { theme: 'supermark-dark' } });
    expect(configSetters.setTheme).toHaveBeenCalledWith({ name: 'supermark-dark' });
  });

  test('installed theme extensions are offered as themes and saved as the theme extension', async () => {
    // A theme extension recorded while extension scripts ran (see themeExtensions.ts).
    const theming = window as unknown as { __markeditTheming__?: { customThemes: Record<string, unknown> } };
    theming.__markeditTheming__ = { customThemes: {} };
    resetThemeContributions();
    beginExtensionScript();
    theming.__markeditTheming__.customThemes.dark = 'one-dark';
    endExtensionScript('markedit-theme-one-dark.js');

    // The host keeps what was saved.
    let saved: UserSettings = { ...sampleSettings };
    settingsInvokeMock.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'settings_update') {
        saved = { ...saved, ...(args?.patch as Partial<UserSettings>) };
      }
      return saved;
    });

    try {
      (window.chromeUI as ChromeUI).openSettings('editor');
      await tick();

      const option = themeOptions()
        .find(element => element.closest('[role="group"]')?.textContent.startsWith('Extensions') === true && element.textContent.includes('One Dark'));
      expect(option).toBeDefined();
      selectTheme(option?.dataset.value ?? '');
      await tick();
      expect(themeButton().dataset.value).toBe('extension:markedit-theme-one-dark.js');

      expect(settingsInvokeMock).toHaveBeenCalledWith('settings_update', { patch: { themeExtension: 'markedit-theme-one-dark.js' } });
      expect(theming.__markeditTheming__.customThemes).toEqual({ dark: 'one-dark' });

      // Back to the built-in SuperMark theme: the extension's colors are removed.
      selectTheme('supermark');
      await tick();
      expect(settingsInvokeMock).toHaveBeenCalledWith('settings_update', { patch: { themeExtension: '' } });
      expect(theming.__markeditTheming__.customThemes).toEqual({});
    } finally {
      resetThemeContributions();
      delete theming.__markeditTheming__;
    }
  });

  test('toggle switch invokes settings_update and config setter', async () => {
    (window.chromeUI as ChromeUI).openSettings('editor');
    await tick();

    const toggle = document.querySelector('.markedit-settings-toggle input') as HTMLInputElement;
    expect(toggle).not.toBeNull();
    toggle.click();

    await tick();

    expect(settingsInvokeMock).toHaveBeenCalledWith('settings_update', { patch: { showLineNumbers: false } });
    expect(configSetters.setShowLineNumbers).toHaveBeenCalledWith({ enabled: false });
  });

  test('Assistant tab renders its controls', async () => {
    (window.chromeUI as ChromeUI).openSettings('assistant');
    await tick();

    const toggles = document.querySelectorAll('.markedit-settings-toggle');
    expect(toggles.length).toBeGreaterThanOrEqual(3);
    expect(document.body.textContent).toContain('Insert Final Newline');
    expect(document.body.textContent).toContain('Smart Quotes');
  });

  test('Assistant tab edits shortcuts in a UI table and stores JSON', async () => {
    (window.chromeUI as ChromeUI).openSettings('assistant');
    await tick();

    const rows = Array.from(document.querySelectorAll<HTMLElement>('.markedit-keybindings-row'));
    expect(rows.length).toBe(KEYBINDING_ACTIONS.length);

    const findRow = rows.find(row => row.querySelector('.markedit-keybindings-command')?.textContent === 'Find');
    expect(findRow).toBeDefined();
    const comboButton = findRow?.querySelector<HTMLButtonElement>('.markedit-keybindings-combo');
    expect(comboButton?.textContent).toBe('Ctrl+F');

    comboButton?.click();
    expect(comboButton?.textContent).toBe('Press keys…');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, shiftKey: true }));

    const update = settingsInvokeMock.mock.calls.find(([cmd]) => cmd === 'settings_update');
    expect(update?.[1]).toEqual({ patch: { keybindings: JSON.stringify({ 'Ctrl+Shift+K': 'openFind' }, null, 2) } });
  });

  test('keyboard shortcuts resolve from settings and reset to defaults', async () => {
    let saved: UserSettings = { ...sampleSettings, keybindings: JSON.stringify({ 'Ctrl+Shift+K': 'openFind' }) };
    settingsInvokeMock.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'settings_update') {
        saved = { ...saved, ...(args?.patch as Partial<UserSettings>) };
      }
      return saved;
    });

    (window.chromeUI as ChromeUI).openSettings('assistant');
    await tick();

    const findRow = Array.from(document.querySelectorAll<HTMLElement>('.markedit-keybindings-row'))
      .find(row => row.querySelector('.markedit-keybindings-command')?.textContent === 'Find');
    const comboButton = findRow?.querySelector<HTMLButtonElement>('.markedit-keybindings-combo');
    expect(comboButton?.textContent).toBe('Ctrl+Shift+K');

    const reset = findRow?.querySelector<HTMLButtonElement>('.markedit-keybindings-reset');
    expect(reset?.disabled).toBe(false);
    reset?.click();

    const update = settingsInvokeMock.mock.calls.find(([cmd]) => cmd === 'settings_update');
    expect(update?.[1]).toEqual({ patch: { keybindings: '{}' } });
  });

  test('General tab renders controls and Reset to Defaults invokes settings_reset', async () => {
    (window.chromeUI as ChromeUI).openSettings('general');
    await tick();

    expect(document.body.textContent).toContain('Appearance');
    expect(document.body.textContent).toContain('Default Line Endings');

    const resetButton = Array.from(document.querySelectorAll('.markedit-chrome-button'))
      .find(button => button.textContent === 'Reset to Defaults') as HTMLButtonElement;
    expect(resetButton).not.toBeNull();
    resetButton.click();

    await tick();

    expect(settingsInvokeMock).toHaveBeenCalledWith('settings_reset', undefined);
  });

  test('Window tab renders Reduce Transparency toggle', async () => {
    (window.chromeUI as ChromeUI).openSettings('window');
    await tick();

    expect(document.body.textContent).toContain('Reduce Transparency');
  });

  test('Preview tab saves per-theme preview styles and applies them to the preview', async () => {
    (window.config as { theme?: string }).theme = 'supermark-light';
    // The host keeps what was saved.
    let saved: UserSettings = { ...sampleSettings };
    settingsInvokeMock.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'settings_update') {
        saved = { ...saved, ...(args?.patch as Partial<UserSettings>) };
      }
      return saved;
    });
    (window.chromeUI as ChromeUI).openSettings('preview');
    await tick();

    const themeSelect = document.querySelector('.markedit-chrome-settings-body select') as HTMLSelectElement;
    expect(themeSelect.value).toBe('supermark-light');

    const size = document.querySelector('input[data-element="h1"][data-property="fontSize"]') as HTMLInputElement;
    size.value = '32';
    size.dispatchEvent(new Event('change'));
    await tick();

    expect(settingsInvokeMock).toHaveBeenCalledWith('settings_update', {
      patch: { previewThemeStyles: { 'supermark-light': { h1: { fontSize: 32 } } } },
    });
    expect(document.getElementById('markedit-preview-theme-styles')?.textContent)
      .toContain('.markedit-preview-body h1 { font-size: 32px; }');

    const color = document.querySelector('input[data-element="body"][data-property="color"]') as HTMLInputElement;
    color.value = '#336699';
    color.dispatchEvent(new Event('change'));
    await tick();
    expect(document.getElementById('markedit-preview-theme-styles')?.textContent)
      .toContain('.markedit-preview-body { color: #336699; }');

    // Styles of another theme are kept apart and not applied to this one.
    const otherTheme = document.querySelector('.markedit-chrome-settings-body select') as HTMLSelectElement;
    otherTheme.value = 'supermark-dark';
    otherTheme.dispatchEvent(new Event('change'));
    await tick();
    expect((document.querySelector('input[data-element="h1"][data-property="fontSize"]') as HTMLInputElement).value).toBe('');
    expect(document.getElementById('markedit-preview-theme-styles')?.textContent).toContain('font-size: 32px');

    window.chromeUI?.setPreviewThemeStyles({});
  });

  test('preview styles follow the theme in use', () => {
    const config = window.config as { theme?: string; themeExtension?: string };
    config.theme = 'supermark-light';
    config.themeExtension = '';
    window.chromeUI?.setPreviewThemeStyles({
      'supermark-light': { h2: { color: '#112233', fontWeight: 700 } },
      'supermark-dark': { h2: { fontFamily: 'Georgia; } body { display: none', fontSize: 500 } },
      bogus: 'not an object',
    });
    const css = () => document.getElementById('markedit-preview-theme-styles')?.textContent ?? '';
    expect(css()).toContain('h2 { font-weight: 700; color: #112233; }');

    config.theme = 'supermark-dark';
    window.dispatchEvent(new Event('editor-colors-changed'));
    // Values are sanitized: nothing escapes the declaration, sizes are clamped.
    expect(css()).toContain('h2 { font-family: Georgia  body  display none; font-size: 96px; }');
    expect(css()).not.toContain('}  body {');

    config.theme = 'cobalt';
    window.dispatchEvent(new Event('editor-colors-changed'));
    expect(document.getElementById('markedit-preview-theme-styles')).toBeNull();

    window.chromeUI?.setPreviewThemeStyles({});
    config.theme = 'supermark-light';
  });

  test('Get More Themes opens Extensions Manager', async () => {
    (window.chromeUI as ChromeUI).openSettings('editor');
    await tick();

    const moreButton = document.querySelector('.markedit-settings-more-themes') as HTMLButtonElement;
    moreButton.click();

    expect(document.querySelector('.markedit-chrome-extensions-backdrop')).not.toBeNull();
  });

  test('normalizes dotted settings keys from backend and updates font size via stepper buttons', async () => {
    settingsInvokeMock.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'settings_get_state') {
        return {
          'editor.lightTheme': 'dracula',
          'editor.fontFamily': 'Consolas, monospace',
          'editor.fontSize': 20,
          'editor.showLineNumbers': false,
          'assistant.autoCharacterPairs': true,
        } as unknown as UserSettings;
      }

      if (cmd === 'settings_update') {
        const patch = (args?.patch ?? {}) as Record<string, unknown>;
        return {
          'editor.lightTheme': 'dracula',
          'editor.fontFamily': 'Consolas, monospace',
          'editor.fontSize': patch.fontSize ?? 20,
          'editor.showLineNumbers': patch.showLineNumbers ?? false,
          'assistant.autoCharacterPairs': patch.autoCharacterPairs ?? true,
        } as unknown as UserSettings;
      }

      return sampleSettings;
    });

    (window.chromeUI as ChromeUI).openSettings('editor');
    await tick();

    const numberInput = document.querySelector('.markedit-settings-number') as HTMLInputElement;
    expect(numberInput).not.toBeNull();
    expect(numberInput.value).toBe('20');

    const plusBtn = Array.from(document.querySelectorAll('.markedit-settings-stepper-btn'))
      .find(btn => btn.textContent === '+') as HTMLButtonElement;
    expect(plusBtn).toBeDefined();
    plusBtn.click();
    await tick();

    expect(settingsInvokeMock).toHaveBeenCalledWith('settings_update', { patch: { fontSize: 21 } });
    expect(configSetters.setFontSize).toHaveBeenCalledWith({ fontSize: 21 });
    expect((document.querySelector('.markedit-settings-number') as HTMLInputElement).value).toBe('21');
  });

  test('Assistant tab autoCharacterPairs toggle calls config.setAutoCharacterPairs', async () => {
    (window.chromeUI as ChromeUI).openSettings('assistant');
    await tick();

    const toggles = document.querySelectorAll('.markedit-settings-toggle input');
    // Order on Assistant tab: insertFinalNewline (0), trimTrailingWhitespace (1), suggestWhileTyping (2), autoCharacterPairs (3), smartQuotesEnabled (4), selectionToolbar (5), autoArrows (6)
    expect(toggles.length).toBe(7);
    (toggles[3] as HTMLInputElement).click();
    await tick();

    expect(settingsInvokeMock).toHaveBeenCalledWith('settings_update', { patch: { autoCharacterPairs: false } });
    expect(configSetters.setAutoCharacterPairs).toHaveBeenCalledWith({ enabled: false });
  });
});

describe('Version History Modal', () => {
  let versionsInvokeMock: jest.Mock<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>;
  const tick = () => new Promise(resolve => { setTimeout(resolve, 0); });

  beforeEach(() => {
    document.body.innerHTML = '';
    editor.setUp('# Hello\n\nWorld.');

    versionsInvokeMock = jest.fn(async (cmd: string, args?: Record<string, unknown>): Promise<unknown> => {
      if (cmd === 'versions_list') {
        return { filePath: '/docs/note.md', versions: ['v3', 'v2', 'v1'] };
      }

      if (cmd === 'versions_get_content' && args !== undefined && 'version' in args) {
        return `Content of ${args.version}`;
      }

      if (cmd === 'versions_restore') {
        return true;
      }

      if (cmd === 'versions_delete_all') {
        return true;
      }

      return undefined;
    });

    window.__TAURI_INTERNALS__ = { invoke: versionsInvokeMock } as unknown as typeof window.__TAURI_INTERNALS__;
    window.webModules = {
      core: { restoreFocus: jest.fn() },
    } as unknown as typeof window.webModules;

    initChromeUI();
  });

  test('openVersionHistory lists versions and previews first', async () => {
    (window.chromeUI as ChromeUI).openVersionHistory();
    await tick();

    expect(document.querySelector('.markedit-chrome-versions-backdrop')).not.toBeNull();
    expect(document.querySelector('.markedit-chrome-versions-title')?.textContent).toBe('Version History');
    expect(versionsInvokeMock).toHaveBeenCalledWith('versions_list', undefined);

    const items = document.querySelectorAll('.markedit-chrome-versions-item');
    expect(items.length).toBe(3);
    expect(items[0].textContent).toBe('v3');
    expect(items[0].classList.contains('is-selected')).toBe(true);

    expect(versionsInvokeMock).toHaveBeenCalledWith('versions_get_content', { version: 'v3' });

    const preview = document.querySelector('.markedit-chrome-versions-preview-content') as HTMLTextAreaElement;
    expect(preview.value).toBe('Content of v3');
  });

  test('selecting a version loads its content', async () => {
    (window.chromeUI as ChromeUI).openVersionHistory();
    await tick();

    const items = document.querySelectorAll('.markedit-chrome-versions-item') as NodeListOf<HTMLButtonElement>;
    items[2].click();

    await tick();

    expect(versionsInvokeMock).toHaveBeenCalledWith('versions_get_content', { version: 'v1' });

    const preview = document.querySelector('.markedit-chrome-versions-preview-content') as HTMLTextAreaElement;
    expect(preview.value).toBe('Content of v1');
  });

  test('restore selected version invokes versions_restore and closes modal', async () => {
    (window.chromeUI as ChromeUI).openVersionHistory();
    await tick();

    const restoreButton = document.querySelector('[data-action="restore-version"]') as HTMLButtonElement;
    restoreButton.click();

    await tick();

    expect(versionsInvokeMock).toHaveBeenCalledWith('versions_restore', { version: 'v3' });
    expect(document.querySelector('.markedit-chrome-versions-backdrop')).toBeNull();
  });

  test('delete all versions invokes versions_delete_all', async () => {
    (window.chromeUI as ChromeUI).openVersionHistory();
    await tick();

    const deleteButton = document.querySelector('[data-action="delete-all-versions"]') as HTMLButtonElement;
    deleteButton.click();

    await tick();

    expect(versionsInvokeMock).toHaveBeenCalledWith('versions_delete_all', undefined);
    expect(document.querySelectorAll('.markedit-chrome-versions-item').length).toBe(0);
  });
});

describe('Markdown Preview', () => {
  const tick = () => new Promise(resolve => { setTimeout(resolve, 0); });

  beforeEach(() => {
    document.body.className = '';
    (window.chromeUI as ChromeUI).setMarkdownPreviewMode('editor');
  });

  test('renderMarkdownToHtml simple', () => {
    const html = renderMarkdownToHtml('# Heading\n\nHello world.');
    expect(html).toContain('<h1');
  });

  test('renderMarkdownToHtml handles headings, tables, tasks, code, alerts and hides frontmatter', () => {
    const html = renderMarkdownToHtml('---\nfront: value\n---\n\n# Heading\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- [ ] task a\n- [x] task b\n\n> [!WARNING]\n> Watch out\n\n```js\nconst x = 1;\n```\n\n---');

    expect(html).toContain('<h1');
    expect(html).toContain('<table');
    expect(html).toContain('markedit-preview-task-checkbox');
    expect(html).toContain('markedit-preview-code-block');
    expect(html).toContain('is-warning');
    expect(html).not.toContain('markedit-preview-frontmatter');
    expect(html).not.toContain('front: value');
  });

  test('renderMarkdownToHtml table only', () => {
    const html = renderMarkdownToHtml('| a | b |\n|---|---|\n| 1 | 2 |');
    expect(html).toContain('<table');
  });

  test('renderMarkdownToHtml task list only', () => {
    const html = renderMarkdownToHtml('- [ ] task a\n- [x] task b');
    expect(html).toContain('markedit-preview-task-checkbox');
  });

  test('renderMarkdownToHtml alert only', () => {
    const html = renderMarkdownToHtml('> [!WARNING]\n> Watch out');
    expect(html).toContain('is-warning');
  });

  test('renderMarkdownToHtml code only', () => {
    const html = renderMarkdownToHtml('```js\nconst x = 1;\n```');
    expect(html).toContain('markedit-preview-code-block');
  });

  test('renderMarkdownToHtml hides frontmatter only documents', () => {
    const html = renderMarkdownToHtml('---\nfront: value\n---');
    expect(html).not.toContain('markedit-preview-frontmatter');
    expect(html).not.toContain('front: value');
  });

  test('toggleMarkdownPreview switches to split and back', async () => {
    expect((window.chromeUI as ChromeUI).getMarkdownPreviewMode()).toBe('editor');

    (window.chromeUI as ChromeUI).toggleMarkdownPreview('split');
    await tick();

    expect((window.chromeUI as ChromeUI).getMarkdownPreviewMode()).toBe('split');
    expect(document.body.classList.contains('markedit-mode-split')).toBe(true);
    expect(document.querySelector('.markedit-markdown-preview-pane')).not.toBeNull();
    expect(document.querySelector('.markedit-preview-body')?.textContent).toContain('Hello');

    (window.chromeUI as ChromeUI).toggleMarkdownPreview('split');
    await tick();

    expect((window.chromeUI as ChromeUI).getMarkdownPreviewMode()).toBe('editor');
    expect(document.body.classList.contains('markedit-mode-split')).toBe(false);
  });

  test('setMarkdownPreviewMode switches between modes', async () => {
    (window.chromeUI as ChromeUI).setMarkdownPreviewMode('preview');
    await tick();

    expect((window.chromeUI as ChromeUI).getMarkdownPreviewMode()).toBe('preview');
    expect(document.body.classList.contains('markedit-mode-preview')).toBe(true);

    (window.chromeUI as ChromeUI).setMarkdownPreviewMode('editor');
    await tick();

    expect(document.body.classList.contains('markedit-mode-preview')).toBe(false);
  });

  test('the preview pane has no view buttons; modes are set from the native View menu', async () => {
    (window.chromeUI as ChromeUI).setMarkdownPreviewMode('split');
    await tick();

    expect(document.querySelector('.markedit-markdown-preview-pane')).not.toBeNull();
    expect(document.querySelector('.markedit-preview-toolbar')).toBeNull();
    expect(document.querySelector('[data-mode]')).toBeNull();
    expect(document.querySelector('.markedit-preview-standard-select')).toBeNull();

    (window.chromeUI as ChromeUI).setMarkdownPreviewMode('preview');
    await tick();
    expect((window.chromeUI as ChromeUI).getMarkdownPreviewMode()).toBe('preview');
  });

  test('Escape returns from Markdown view to the editor', async () => {
    (window.chromeUI as ChromeUI).setMarkdownPreviewMode('preview');
    await tick();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await tick();

    expect((window.chromeUI as ChromeUI).getMarkdownPreviewMode()).toBe('editor');
  });

  test('Ctrl+Shift+P toggles split preview', () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'P', ctrlKey: true, shiftKey: true, bubbles: true }));

    expect((window.chromeUI as ChromeUI).getMarkdownPreviewMode()).toBe('split');
  });

  test('Ctrl+Shift+V toggles Markdown view; AltGr-like Ctrl+Alt+P does nothing', () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, altKey: true, bubbles: true }));
    expect((window.chromeUI as ChromeUI).getMarkdownPreviewMode()).toBe('editor');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'V', ctrlKey: true, shiftKey: true, bubbles: true }));
    expect((window.chromeUI as ChromeUI).getMarkdownPreviewMode()).toBe('preview');
  });
});

describe('Markdown Preview Rendering', () => {
  test('renderMarkdownToHtml renders inline math as MathML', () => {
    const html = renderMarkdownToHtml('The equation $E = mc^2$ is famous.');
    expect(html).toContain('<math xmlns="http://www.w3.org/1998/Math/MathML"');
    expect(html).toContain('<mi>E</mi>');
    expect(html).toContain('<mn>2</mn>');
  });

  test('renderMarkdownToHtml renders display math as MathML', () => {
    const html = renderMarkdownToHtml('$$\\frac{a}{b}$$');
    expect(html).toContain('<math xmlns="http://www.w3.org/1998/Math/MathML"');
    expect(html).toContain(' display="block"');
    expect(html).toContain('<mfrac>');
    expect(html).toContain('<mi>a</mi>');
    expect(html).toContain('<mi>b</mi>');
  });

  test('renderMarkdownToHtml renders mermaid code block as SVG', () => {
    const html = renderMarkdownToHtml('```mermaid\ngraph TD\nA[Start] --> B[End]\n```');
    expect(html).toContain('<svg class="markedit-mermaid-svg"');
    expect(html).toContain('Start');
    expect(html).toContain('End');
    expect(html).toContain('markedit-preview-mermaid');
  });

  test('renderMarkdownToHtml renders task list inline without paragraph wrapping', () => {
    const html = renderMarkdownToHtml('- [ ] task a\n- [x] task b');
    expect(html).toContain('<ul class="markedit-preview-list markedit-preview-task-list">');
    expect(html).toContain('markedit-preview-task-item');
    expect(html).toContain('markedit-preview-task-checkbox');
    expect(html).not.toContain('<p ');
  });
});

describe('Native View menu state', () => {
  const tick = () => new Promise(resolve => { setTimeout(resolve, 0); });

  beforeEach(() => {
    document.body.innerHTML = '';
    editor.setUp('# Hello\n\nWorld.');

    window.webModules = {
      core: { restoreFocus: jest.fn(), getEditorText: jest.fn(() => window.editor.state.doc.toString()) },
      search: { setState: jest.fn(), updateQuery: jest.fn(), findNext: jest.fn(), findPrevious: jest.fn(), replaceNext: jest.fn(), replaceAll: jest.fn(), getCounterInfo: jest.fn(() => ({ currentIndex: 0, numberOfItems: 0 })) },
      toc: { getTableOfContents: jest.fn(() => []), gotoHeader: jest.fn() },
      selection: { getText: jest.fn(() => ''), gotoLine: jest.fn() },
      api: { getMenuItemState: jest.fn(() => ({})), handleContextMenuAction: jest.fn() },
    } as unknown as typeof window.webModules;

    initChromeUI();
    setMarkdownPreviewMode('editor');
  });

  afterEach(() => {
    setMarkdownPreviewMode('editor');
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
  const viewStates = (invoke: jest.Mock<Invoke>) => invoke.mock.calls
    .filter(([cmd]) => cmd === 'view_state_changed')
    .map(([, args]) => args);

  test('no floating mode switcher is added to the page', () => {
    expect(document.getElementById('markedit-mode-switcher')).toBeNull();
  });

  test('mode, parser and scroll sync changes are reported to the View menu', async () => {
    const invoke = jest.fn<Invoke>(async () => undefined);
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = { invoke };

    setMarkdownPreviewMode('split');
    await tick();
    expect(viewStates(invoke).at(-1)).toEqual({ mode: 'split', renderer: getActiveMarkdownRenderer().id, syncScroll: true, livePreview: false });

    (window.chromeUI as ChromeUI).togglePreviewSyncScroll();
    expect(viewStates(invoke).at(-1)).toMatchObject({ mode: 'split', syncScroll: false });
    (window.chromeUI as ChromeUI).togglePreviewSyncScroll();

    (window.chromeUI as ChromeUI).setMarkdownRenderer('super');
    expect(viewStates(invoke).at(-1)).toMatchObject({ renderer: 'super' });
    (window.chromeUI as ChromeUI).setMarkdownRenderer('extended');

    // The menu is shared by all windows: a focused window reports its own state.
    const before = viewStates(invoke).length;
    window.dispatchEvent(new Event('focus'));
    expect(viewStates(invoke).length).toBe(before + 1);
  });

  test('Hybridview is a View mode (not a Settings toggle) and toggles live preview cleanly', async () => {
    const invoke = jest.fn<Invoke>(async () => undefined);
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = { invoke };
    document.body.innerHTML = '';
    editor.setUp('Intro\n\n| a | b |\n|---|---|\n| 1 | 2 |', livePreviewExtension());
    const view = window.editor;
    view.dispatch({ selection: { anchor: 0 } });

    // Edit mode starts without live table widgets when livePreview is false.
    expect(view.dom.querySelector('.cm-live-table')).toBeNull();
    expect((window.chromeUI as ChromeUI).getMarkdownPreviewMode()).toBe('editor');

    // Enabling Live Preview in Editor (Hybrid View) activates inline widgets while staying in Edit mode.
    (window.chromeUI as ChromeUI).setEditorLivePreview(true);
    await tick();
    expect((window.chromeUI as ChromeUI).getMarkdownPreviewMode()).toBe('editor');
    expect(document.body.classList.contains('markedit-mode-hybrid')).toBe(true);
    expect(document.body.classList.contains('markedit-mode-split')).toBe(false);
    expect(document.body.classList.contains('markedit-mode-preview')).toBe(false);
    expect(document.querySelector('.markedit-markdown-preview-pane')).toBeNull();
    expect(view.dom.querySelector('.cm-live-table')).not.toBeNull();
    expect(viewStates(invoke).at(-1)).toMatchObject({ mode: 'editor', livePreview: true });

    // Switching to Split View opens the preview pane and suspends inline live preview widgets in the editor.
    (window.chromeUI as ChromeUI).setMarkdownPreviewMode('split');
    await tick();
    expect((window.chromeUI as ChromeUI).getMarkdownPreviewMode()).toBe('split');
    expect(document.body.classList.contains('markedit-mode-split')).toBe(true);
    expect(view.dom.querySelector('.cm-live-table')).toBeNull();
    expect(viewStates(invoke).at(-1)).toMatchObject({ mode: 'split', livePreview: true });

    (window.chromeUI as ChromeUI).setMarkdownPreviewMode('editor');
    await tick();
    expect(document.body.classList.contains('markedit-mode-hybrid')).toBe(true);
    expect(view.dom.querySelector('.cm-live-table')).not.toBeNull();

    // toggleEditorLivePreview toggles inline Hybrid View on and off without changing View mode.
    (window.chromeUI as ChromeUI).toggleEditorLivePreview();
    await tick();
    expect((window.chromeUI as ChromeUI).getMarkdownPreviewMode()).toBe('editor');
    expect(view.dom.querySelector('.cm-live-table')).toBeNull();
    expect(viewStates(invoke).at(-1)).toMatchObject({ mode: 'editor', livePreview: false });

    (window.chromeUI as ChromeUI).toggleEditorLivePreview();
    await tick();
    expect((window.chromeUI as ChromeUI).getMarkdownPreviewMode()).toBe('editor');
    expect(view.dom.querySelector('.cm-live-table')).not.toBeNull();
    expect(viewStates(invoke).at(-1)).toMatchObject({ mode: 'editor', livePreview: true });
  });

  test('Preview image URLs stay intact across Hybrid toggle, window focus, and view mode switches', async () => {
    const invoke = jest.fn<Invoke>(async () => ({}));
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
      invoke,
      convertFileSrc: (filePath: string) => {
        const clean = filePath.replace(/^\/+/, '');
        return `supermark-asset://workspace/${clean.split('/').map(encodeURIComponent).join('/')}`;
      },
    };
    const setPath = (window as unknown as { __markeditSetDocumentPath?: (p: string | null) => void }).__markeditSetDocumentPath;
    setPath?.('/Users/me/notes/guide.md');

    document.body.innerHTML = '';
    const doc = '# Images\n\n![fig](images/fig.png)\n';
    editor.setUp(doc, livePreviewExtension());
    const view = window.editor;
    view.dispatch({ selection: { anchor: 0 } });

    const ui = window.chromeUI as ChromeUI;
    ui.setMarkdownPreviewMode('preview');
    await tick();

    const expectedPrefix = 'supermark-asset://workspace/Users/me/notes/images/fig.png';
    const checkImg = () => {
      const img = document.querySelector('.markedit-markdown-preview-pane img');
      expect(img).not.toBeNull();
      const src = img?.getAttribute('src') ?? '';
      expect(src.startsWith(expectedPrefix)).toBe(true);
      expect(src.match(/supermark-asset:\/\//g)?.length).toBe(1);
    };
    checkImg();

    // Toggle Hybrid View ON and OFF while staying in Preview mode.
    ui.setEditorLivePreview(true);
    await tick();
    checkImg();
    ui.setEditorLivePreview(false);
    await tick();
    checkImg();

    // Simulate returning from another app.
    window.dispatchEvent(new Event('focus'));
    (window as unknown as { __markeditRefreshPreviewImages?: () => void }).__markeditRefreshPreviewImages?.();
    await tick();
    checkImg();

    // Cycle Preview -> Split -> Edit -> Preview.
    ui.setMarkdownPreviewMode('split');
    await tick();
    checkImg();
    ui.setMarkdownPreviewMode('editor');
    await tick();
    ui.setMarkdownPreviewMode('preview');
    await tick();
    checkImg();

    setPath?.(null);
  });

  test('Settings Editor tab exposes Live Preview in Editor (Hybrid View) toggle and selectable element filters', async () => {
    const invoke = jest.fn<Invoke>(async () => ({}));
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = { invoke };
    (window.chromeUI as ChromeUI).openSettings('editor');
    await tick();

    const labels = Array.from(document.querySelectorAll('.markedit-chrome-settings-modal .markedit-settings-toggle-label'))
      .map(el => el.textContent.trim());
    expect(labels).toContain('Live Preview in Editor (Hybrid View)');
    expect(labels).toContain('Tables');
    expect(labels).toContain('Images');
    expect(labels).toContain('Diagrams (Mermaid / PlantUML / D2 / Dot)');
    expect(labels).toContain('Math (LaTeX)');
    expect(labels).toContain('Hide Inactive Markdown Syntax');

    // Toggle off "Tables" while leaving Images enabled and verify livePreviewElements patch is sent.
    const tablesToggle = Array.from(document.querySelectorAll<HTMLLabelElement>('.markedit-settings-subtoggles .markedit-settings-toggle'))
      .find(el => el.textContent.includes('Tables'))
      ?.querySelector('input') as HTMLInputElement | undefined;
    expect(tablesToggle).toBeDefined();
    tablesToggle?.click();
    await tick();

    expect(invoke).toHaveBeenCalledWith('settings_update', {
      patch: {
        livePreviewElements: expect.objectContaining({
          tables: false,
          images: true,
        }),
      },
    });
  });

  test('Copy Preview HTML copies the rendered document in any mode', async () => {
    const writeText = jest.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

    (window.chromeUI as ChromeUI).copyPreviewHtml();
    await tick();
    expect(writeText.mock.calls[0][0]).toContain('<h1');
  });
});

describe('Split View Sync Scroll', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    editor.setUp('# Heading\n\n- item 1\n- item 2\n\nMore text.');

    window.webModules = {
      core: { restoreFocus: jest.fn(), getEditorText: jest.fn(() => window.editor.state.doc.toString()) },
    } as unknown as typeof window.webModules;

    initChromeUI();
    setMarkdownPreviewMode('split');
  });

  afterEach(() => {
    setMarkdownPreviewMode('editor');
  });

  // jsdom has no layout: give the preview blocks positions and both panes scroll metrics.
  function setupPreviewBody(): HTMLElement {
    const body = document.querySelector('.markedit-preview-body') as HTMLElement;
    body.innerHTML = `
      <div class="markedit-preview-block" data-line="0"><h1>Heading</h1></div>
      <ul class="markedit-preview-list">
        <li class="markedit-preview-block" data-line="2">item 1</li>
        <li class="markedit-preview-block" data-line="3">item 2</li>
      </ul>
      <div class="markedit-preview-block" data-line="5"><p>More text.</p></div>
    `;

    const tops: Record<string, number> = { 0: 0, 2: 200, 3: 300, 5: 600 };
    body.querySelectorAll<HTMLElement>('[data-line]').forEach(element => {
      element.getBoundingClientRect = () => ({ top: tops[element.dataset.line ?? ''] - body.scrollTop, width: 100, height: 20 }) as DOMRect;
    });
    body.getBoundingClientRect = () => ({ top: 0, width: 100, height: 200 }) as DOMRect;
    mockScroller(body, 1000, 200);
    return body;
  }

  function mockScroller(element: HTMLElement, scrollHeight: number, clientHeight: number): void {
    let top = 0;
    Object.defineProperty(element, 'scrollTop', {
      configurable: true,
      get: () => top,
      set: (value: number) => { top = Math.max(0, Math.min(value, scrollHeight - clientHeight)); },
    });
    Object.defineProperty(element, 'scrollHeight', { value: scrollHeight, configurable: true });
    Object.defineProperty(element, 'clientHeight', { value: clientHeight, configurable: true });
  }

  // Editor lines are 100px tall; the 6-line document is 600px in a 100px viewport.
  function setupEditorScroller(): HTMLElement {
    const view = window.editor;
    const scroller = view.scrollDOM;
    mockScroller(scroller, 600, 100);
    const blockOf = (index: number) => {
      const doc = view.state.doc;
      const line = doc.line(Math.max(0, Math.min(index, doc.lines - 1)) + 1);
      return { from: line.from, to: line.to, top: (line.number - 1) * 100, height: 100 };
    };
    Object.defineProperty(view, 'documentTop', { configurable: true, get: () => -scroller.scrollTop });
    view.lineBlockAtHeight = ((height: number) => blockOf(Math.floor(height / 100))) as unknown as typeof view.lineBlockAtHeight;
    view.lineBlockAt = ((pos: number) => blockOf(view.state.doc.lineAt(pos).number - 1)) as unknown as typeof view.lineBlockAt;
    return scroller;
  }

  test('editor scrolling moves the preview to the interpolated position', () => {
    const body = setupPreviewBody();
    const scroller = setupEditorScroller();

    // Reference offset 300 of 600 → line 3 → preview offset 300 → scrollTop 300 × 800 / 1000.
    scroller.scrollTop = 250;
    scroller.dispatchEvent(new Event('scroll'));
    expect(body.scrollTop).toBeCloseTo(250);

    // Line 4.2 lies between line 3 (300) and line 5 (600): preview offset 480.
    scroller.scrollTop = 350;
    syncScroll();
    expect(body.scrollTop).toBeCloseTo(375);

    scroller.scrollTop = 0;
    syncScroll();
    expect(body.scrollTop).toBe(0);

    scroller.scrollTop = 500;
    syncScroll();
    expect(body.scrollTop).toBe(800);
  });

  test('preview scrolling moves the editor', () => {
    const body = setupPreviewBody();
    const scroller = setupEditorScroller();

    body.dispatchEvent(new Event('wheel', { bubbles: true }));
    body.scrollTop = 240; // reference offset 300 → line 3 → editor offset 300
    body.dispatchEvent(new Event('scroll'));
    expect(scroller.scrollTop).toBeCloseTo(240);

    // The editor's own scroll event (caused by the sync) does not move the preview back.
    scroller.dispatchEvent(new Event('scroll'));
    expect(body.scrollTop).toBe(240);
  });

  // CodeMirror measures in animation frames and would reset the mocked editor scroll position.
  const useFakeTimers = () => jest.useFakeTimers({ doNotFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });

  test('editing pauses sync until there has been no edit for a second', () => {
    useFakeTimers();
    try {
      const body = setupPreviewBody();
      const scroller = setupEditorScroller();
      // The user works in the editor, so the editor leads when sync resumes.
      window.editor.contentDOM.dispatchEvent(new Event('keydown', { bubbles: true }));

      window.editor.dispatch({ changes: { from: 0, insert: 'x' } });
      scroller.scrollTop = 250;
      scroller.dispatchEvent(new Event('scroll'));
      expect(body.scrollTop).toBe(0);

      // Another edit 600 ms later restarts the quiet period.
      jest.advanceTimersByTime(600);
      window.editor.dispatch({ changes: { from: 0, insert: 'y' } });
      scroller.dispatchEvent(new Event('scroll'));
      jest.advanceTimersByTime(600);
      expect(body.scrollTop).toBe(0);

      // A second without edits: sync resumes and re-aligns the preview.
      jest.advanceTimersByTime(500);
      expect(body.scrollTop).toBeCloseTo(250);
    } finally {
      jest.useRealTimers();
    }
  });

  test('a selection pauses sync until it has been cleared for a second', () => {
    useFakeTimers();
    try {
      const body = setupPreviewBody();
      const scroller = setupEditorScroller();
      // The user works in the editor, so the editor leads when sync resumes.
      window.editor.contentDOM.dispatchEvent(new Event('keydown', { bubbles: true }));

      window.editor.dispatch({ selection: { anchor: 0, head: 5 } });
      scroller.scrollTop = 250;
      scroller.dispatchEvent(new Event('scroll'));
      jest.advanceTimersByTime(3000);
      expect(body.scrollTop).toBe(0);

      window.editor.dispatch({ selection: { anchor: 0 } });
      document.dispatchEvent(new Event('selectionchange'));
      jest.advanceTimersByTime(800);
      expect(body.scrollTop).toBe(0);

      jest.advanceTimersByTime(400);
      expect(body.scrollTop).toBeCloseTo(250);
    } finally {
      jest.useRealTimers();
    }
  });

  test('preview scroll caused by the sync or by re-rendering does not move the editor', () => {
    const body = setupPreviewBody();
    const scroller = setupEditorScroller();

    window.editor.contentDOM.dispatchEvent(new Event('wheel', { bubbles: true }));
    scroller.scrollTop = 250;
    scroller.dispatchEvent(new Event('scroll'));
    body.dispatchEvent(new Event('scroll'));
    expect(scroller.scrollTop).toBe(250);

    body.scrollTop = 10;
    body.dispatchEvent(new Event('scroll'));
    expect(scroller.scrollTop).toBe(250);
  });
});

describe('Settings Modal Window Controls', () => {
  const tick = () => new Promise(resolve => { setTimeout(resolve, 0); });

  const minimalSettings: UserSettings = {
    theme: 'supermark-light',
    themeExtension: '',
    fontFamily: 'ui-monospace',
    fontSize: 16,
    showLineNumbers: true,
    showActiveLineIndicator: true,
    invisiblesBehavior: 'selection',
    typewriterMode: false,
    focusMode: false,
    livePreview: false,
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
    lineWrapping: true,
    lineHeight: 1.5,
    tabKeyBehavior: 2,
    indentUnit: '    ',
    suggestWhileTyping: true,
    autoCharacterPairs: true,
    imagePasteFolder: 'assets',
    autoArrows: true,
    arrowReplacements: '{"->":"→","=>":"⇒"}',
    smartQuotesEnabled: true,
    selectionToolbar: true,
    insertFinalNewline: true,
    trimTrailingWhitespace: false,
    appearance: 'system',
    newFilenameExtension: 'md',
    defaultTextEncoding: 'UTF-8',
    defaultLineBreak: '\n',
    startupBehavior: 'newDocument',
    checkForUpdates: true,
    reduceTransparency: false,
    uiFontSize: 0,
    markdownRenderer: 'extended',
    diagramServer: 'https://kroki.io',
    diagramRendering: 'auto',
    plantumlCommand: 'plantuml',
    javaHome: '',
    d2Command: 'd2',
    previewThemeStyles: {},
    supermarkCaptionGuidelines: true,
    enableCodeExecution: false,
    codeExecutionTimeoutSeconds: 5,
    keybindings: '{}',
  };

  beforeEach(() => {
    document.body.innerHTML = '';
    editor.setUp('# Hello\n\nWorld.');

    window.__TAURI_INTERNALS__ = {
      invoke: jest.fn(async () => minimalSettings),
    } as unknown as typeof window.__TAURI_INTERNALS__;

    window.webModules = {
      core: { restoreFocus: jest.fn() },
    } as unknown as typeof window.webModules;

    initChromeUI();
  });

  afterEach(() => {
    delete document.documentElement.dataset.windowControls;
    const hostWindow = window as unknown as {
      __SUPERMARK_IPAD__?: boolean;
      __SUPERMARK_IPHONE__?: boolean;
    };
    delete hostWindow.__SUPERMARK_IPAD__;
    delete hostWindow.__SUPERMARK_IPHONE__;
  });

  test('macOS traffic lights render on the left and close the modal', async () => {
    document.documentElement.dataset.windowControls = 'macos';

    (window.chromeUI as ChromeUI).openSettings('editor');
    await tick();

    const controls = document.querySelector('.markedit-window-controls.is-macos');
    expect(controls).not.toBeNull();

    const closeButton = controls?.querySelector('.markedit-traffic-light.is-close.markedit-chrome-close-button');
    expect(closeButton).not.toBeNull();
    expect(controls?.firstChild === closeButton).toBe(true);

    (closeButton as HTMLButtonElement).click();
    await tick();

    expect(document.querySelector('.markedit-chrome-settings-backdrop')).toBeNull();
  });

  test('Windows caption close button renders on the right and closes the modal', async () => {
    document.documentElement.dataset.windowControls = 'windows';

    (window.chromeUI as ChromeUI).openSettings('editor');
    await tick();

    const controls = document.querySelector('.markedit-window-controls.is-windows');
    expect(controls).not.toBeNull();

    const closeButton = controls?.querySelector('.markedit-win-caption-close.markedit-chrome-close-button');
    expect(closeButton).not.toBeNull();

    const titleRow = document.querySelector('.markedit-chrome-settings-title-row');
    expect(titleRow?.lastChild === controls).toBe(true);

    (closeButton as HTMLButtonElement).click();
    await tick();

    expect(document.querySelector('.markedit-chrome-settings-backdrop')).toBeNull();
  });

  test('iOS/iPadOS renders a single close button on the right without macOS traffic lights', async () => {
    const hostWindow = window as unknown as {
      __SUPERMARK_IPAD__?: boolean;
      __SUPERMARK_IPHONE__?: boolean;
    };
    hostWindow.__SUPERMARK_IPAD__ = true;
    hostWindow.__SUPERMARK_IPHONE__ = true;

    (window.chromeUI as ChromeUI).openSettings('editor');
    await tick();

    const controls = document.querySelector('.markedit-window-controls.is-ios');
    expect(controls).not.toBeNull();
    expect(document.querySelectorAll('.markedit-traffic-light')).toHaveLength(0);

    const closeButton = controls?.querySelector('.markedit-ios-modal-close.markedit-chrome-close-button');
    expect(closeButton).not.toBeNull();

    const titleRow = document.querySelector('.markedit-chrome-settings-title-row');
    expect(titleRow?.lastChild === controls).toBe(true);

    (closeButton as HTMLButtonElement).click();
    await tick();

    expect(document.querySelector('.markedit-chrome-settings-backdrop')).toBeNull();
  });
});

describe('Live Editor Preview Extension', () => {
  test('renders checkboxes, math, mermaid, and tables in hybrid mode when cursor is elsewhere', () => {
    const doc = [
      '- [ ] task a',
      '',
      '$E=mc^2$',
      '',
      '```mermaid',
      'graph TD',
      'A[Start] --> B[End]',
      '```',
      '',
      '| a | b |',
      '|---|---|',
      '| 1 | 2 |',
      '',
      'After',
    ].join('\n');

    const view = new EditorView({
      doc,
      parent: document.body,
      extensions: [
        EditorView.editable.of(true),
        createLivePreviewExtension(),
      ],
    });

    view.dispatch({ selection: { anchor: doc.length } });
    view.requestMeasure();

    expect(view.dom.querySelector('.cm-live-checkbox')).not.toBeNull();
    expect(view.dom.querySelector('.cm-live-math')).not.toBeNull();
    expect(view.dom.querySelector('.cm-live-mermaid')).not.toBeNull();
    expect(view.dom.querySelector('.cm-live-table')).not.toBeNull();

    view.destroy();
  });

  test('clicking a rendered table cell unfolds the Markdown table at that cell and re-renders when cursor leaves', () => {
    const doc = [
      'Intro',
      '',
      '| Name | Value |',
      '| :--- | :---: |',
      '| **Alpha** | `42` |',
      '',
      'Outro',
    ].join('\n');

    const view = new EditorView({
      doc,
      parent: document.body,
      extensions: [
        EditorView.editable.of(true),
        createLivePreviewExtension(),
      ],
    });

    view.dispatch({ selection: { anchor: 0 } });
    view.requestMeasure();

    const table = view.dom.querySelector('.cm-live-table');
    expect(table).not.toBeNull();
    expect(table?.querySelector('strong')?.textContent).toBe('Alpha');
    expect(table?.querySelector('code')?.textContent).toBe('42');

    // Click the second cell (`42`) in the body row.
    const bodyCells = table?.querySelectorAll('tbody td') ?? [];
    expect(bodyCells.length).toBe(2);
    bodyCells[1].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    view.requestMeasure();

    // Table unfolds for editing and cursor lands in the clicked cell (`42`).
    expect(view.dom.querySelector('.cm-live-table')).toBeNull();
    const cursorPos = view.state.selection.main.anchor;
    const activeLine = view.state.doc.lineAt(cursorPos);
    expect(activeLine.text).toBe('| **Alpha** | `42` |');
    expect(activeLine.text.slice(cursorPos - activeLine.from)).toMatch(/^`42`/);

    // Moving cursor to start or end boundary of the table keeps it editable.
    const headerLine = view.state.doc.line(3);
    view.dispatch({ selection: { anchor: headerLine.from } });
    view.requestMeasure();
    expect(view.dom.querySelector('.cm-live-table')).toBeNull();

    view.dispatch({ selection: { anchor: activeLine.to } });
    view.requestMeasure();
    expect(view.dom.querySelector('.cm-live-table')).toBeNull();

    // Moving cursor back outside re-renders the table.
    view.dispatch({ selection: { anchor: doc.length } });
    view.requestMeasure();
    expect(view.dom.querySelector('.cm-live-table')).not.toBeNull();

    view.destroy();
  });

  test('checkbox toggles inline, and frontmatter / unclosed blocks / trailing math text do not break rendering', () => {
    const doc = [
      '---',
      'title: Note',
      '---',
      '',
      '- [ ] todo item',
      '',
      '$$res t[\\mu s] = \\frac{8}{f[MHz]}$$ (8.1)',
      '',
      '```mermaid',
      'graph TD',
      'A --> B',
    ].join('\n');

    const view = new EditorView({
      doc,
      parent: document.body,
      extensions: [
        EditorView.editable.of(true),
        createLivePreviewExtension(),
      ],
    });

    view.dispatch({ selection: { anchor: doc.indexOf('title:') } });
    view.requestMeasure();

    // YAML frontmatter `---` must not turn into <hr>.
    expect(view.dom.querySelector('.cm-live-hr')).toBeNull();

    // Unclosed mermaid fence stays editable source instead of swallowing lines.
    expect(view.dom.querySelector('.cm-live-mermaid')).toBeNull();

    // Task checkbox toggles cleanly without unfolding into `[ ]`.
    const checkbox = view.dom.querySelector<HTMLInputElement>('.cm-live-checkbox');
    expect(checkbox).not.toBeNull();
    if (checkbox !== null) {
      checkbox.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
      checkbox.checked = true;
      checkbox.dispatchEvent(new Event('change', { bubbles: true }));
    }
    expect(view.state.doc.toString()).toContain('- [x] todo item');

    // Inline math widget renders for `$$...$$ (8.1)` without eating trailing lines.
    expect(view.dom.querySelector('.cm-live-math')).not.toBeNull();

    view.destroy();
  });

  test('renders standalone, wiki-embed, and inline images in hybrid mode and unfolds on click', () => {
    setDocumentPath('/Users/alice/Notes/doc.md');
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
      convertFileSrc: (p: string) => `asset://localhost/${encodeURIComponent(p)}`,
      invoke: jest.fn(async () => undefined),
    };

    const doc = [
      'Intro',
      '',
      '![Architecture](assets/flow.png "System Flow"){width=360} [#fig:flow]',
      '',
      '![[diagram.webp|240]]',
      '',
      'Inline ![icon](assets/icon.png) and unsafe ![bad](javascript:alert(1)) text',
    ].join('\n');

    const view = new EditorView({
      doc,
      parent: document.body,
      extensions: [
        EditorView.editable.of(true),
        createLivePreviewExtension(),
      ],
    });

    view.dispatch({ selection: { anchor: 0 } });
    view.requestMeasure();

    const wraps = Array.from(view.dom.querySelectorAll('.cm-live-image-wrap'));
    expect(wraps.length).toBe(3);

    const standaloneImg = wraps[0].querySelector('img');
    expect(standaloneImg?.getAttribute('src')).toContain('asset://localhost/');
    expect(standaloneImg?.getAttribute('data-sm-asset-path')).toBe('/Users/alice/Notes/assets/flow.png');
    expect(standaloneImg?.style.width).toBe('360px');
    expect(wraps[0].querySelector('.cm-live-image-caption')?.textContent).toBe('System Flow');

    const wikiImg = wraps[1].querySelector('img');
    expect(wikiImg?.getAttribute('data-sm-asset-path')).toBe('/Users/alice/Notes/diagram.webp');
    expect(wikiImg?.style.width).toBe('240px');

    expect(wraps[2].classList.contains('is-inline')).toBe(true);

    // Clicking the standalone rendered image unfolds raw Markdown source above a live preview.
    wraps[0].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    view.requestMeasure();
    expect(view.dom.querySelectorAll('.cm-live-image-wrap:not(.is-active-preview)').length).toBe(2);
    expect(view.dom.querySelectorAll('.cm-live-image-wrap.is-active-preview').length).toBe(1);
    const activeLine = view.state.doc.lineAt(view.state.selection.main.anchor);
    expect(activeLine.text).toContain('![Architecture](assets/flow.png');

    view.destroy();
    setDocumentPath(null);
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  test('filters live-rendered elements by livePreviewElements config (tables vs images)', () => {
    setDocumentPath('/Users/alice/Notes/doc.md');
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
      convertFileSrc: (p: string) => `asset://localhost/${encodeURIComponent(p)}`,
      invoke: jest.fn(async () => undefined),
    };

    const doc = [
      'Intro',
      '',
      '| a | b |',
      '|---|---|',
      '| 1 | 2 |',
      '',
      '![Diagram](assets/fig.png)',
    ].join('\n');

    document.body.innerHTML = '';
    editor.setUp(doc, livePreviewExtension());
    setEditorLivePreview(true);
    setLivePreviewElements({ tables: true, images: true });
    expect(window.editor.dom.querySelector('.cm-live-table')).not.toBeNull();
    expect(window.editor.dom.querySelector('.cm-live-image-wrap')).not.toBeNull();

    setLivePreviewElements({ tables: false, images: true });
    expect(window.editor.dom.querySelector('.cm-live-table')).toBeNull();
    expect(window.editor.dom.querySelector('.cm-live-image-wrap')).not.toBeNull();

    setLivePreviewElements({ tables: true, images: false });
    expect(window.editor.dom.querySelector('.cm-live-table')).not.toBeNull();
    expect(window.editor.dom.querySelector('.cm-live-image-wrap')).toBeNull();

    setLivePreviewElements({ tables: true, images: true });
    setEditorLivePreview(false);
    setDocumentPath(null);
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });
});

describe('PDF Export & Page Selection', () => {
  // The export settles inside two animation frames before reporting to the host; give the
  // event loop enough real time to run them, not just microtasks.
  const flushAsync = async (rounds = 8) => {
    for (let i = 0; i < rounds; i += 1) {
      await Promise.resolve();
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    await new Promise(resolve => setTimeout(resolve, 60));
  };

  beforeEach(() => {
    document.body.innerHTML = '';
    editor.setUp('# Chapter 1\n\nFirst paragraph.\n\n## Chapter 2\n\nSecond paragraph.');
    setDocumentPath('/Users/alice/Notes/Design Doc.md');
    window.webModules = {
      core: {
        getEditorText: () => '# Chapter 1\n\nFirst paragraph.\n\n## Chapter 2\n\nSecond paragraph.',
        restoreFocus: jest.fn(),
      },
    } as unknown as typeof window.webModules;
  });

  afterEach(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    setMarkdownPreviewMode('editor');
    setDocumentPath(null);
    delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  test('derives default PDF directory and file name from the Markdown path', () => {
    expect(pdfFileNameFor('/Users/alice/Notes/Design Doc.md')).toBe('Design Doc.pdf');
    expect(pdfFileNameFor('C:\\Users\\alice\\readme.markdown')).toBe('readme.pdf');
    expect(pdfFileNameFor(null)).toBe('Untitled.pdf');

    expect(pdfDirectoryFor('/Users/alice/Notes/Design Doc.md')).toBe('/Users/alice/Notes');
    expect(pdfDirectoryFor('C:\\Users\\alice\\readme.md')).toBe('C:\\Users\\alice');
    expect(pdfDirectoryFor(null)).toBeNull();

    expect(pngFileNameFor('/Users/alice/Notes/Design Doc.md')).toBe('Design Doc.png');
    expect(pngFileNameFor('C:\\Users\\alice\\readme.markdown')).toBe('readme.png');
    expect(pngFileNameFor(null)).toBe('Untitled.png');

    expect(jpgFileNameFor('/Users/alice/Notes/Design Doc.md')).toBe('Design Doc.jpg');
    expect(jpgFileNameFor(null)).toBe('Untitled.jpg');

    expect(htmlFileNameFor('/Users/alice/Notes/Design Doc.md')).toBe('Design Doc.html');
    expect(htmlFileNameFor(null)).toBe('Untitled.html');
  });

  test('clamps ultra-tall image dimensions cleanly', () => {
    expect(clampExportDimensions(900, 1200, 2)).toEqual({
      pixelWidth: 1800,
      pixelHeight: 2400,
      effectiveScale: 2,
    });
    const tall = clampExportDimensions(900, 30_000, 2);
    expect(tall.pixelWidth).toBeLessThanOrEqual(16_384);
    expect(tall.pixelHeight).toBeLessThanOrEqual(16_384);
    expect(tall.pixelWidth * tall.pixelHeight).toBeLessThanOrEqual(64_000_000);
    expect(tall.effectiveScale).toBeLessThan(2);
  });

  test('parses and formats page range selections', () => {
    expect(parsePageSelection('1-3, 5', 6)).toEqual([1, 2, 3, 5]);
    expect(parsePageSelection('all', 4)).toEqual([1, 2, 3, 4]);
    expect(parsePageSelection('3, 1, 2, 2', 5)).toEqual([1, 2, 3]);
    expect(parsePageSelection('0-2', 5)).toBeNull();
    expect(parsePageSelection('2-7', 5)).toBeNull();
    expect(parsePageSelection('4-2', 5)).toBeNull();
    expect(parsePageSelection('abc', 5)).toBeNull();
    expect(formatPageSelection([1, 2, 3, 5, 7, 8])).toBe('1-3, 5, 7-8');
  });

  test('exports full document, lets user select pages, and defaults save path to Markdown folder and name', async () => {
    const invoke = jest.fn(async (cmd: string, _args?: Record<string, unknown>) => {
      if (cmd === 'prepare_pdf_export') {
        expect(document.documentElement.classList.contains('markedit-exporting-pdf')).toBe(true);
        expect(document.body.classList.contains('markedit-exporting-pdf')).toBe(true);
        const exportPane = document.querySelector('.markedit-pdf-export');
        expect(exportPane?.textContent).toContain('Chapter 1');
        expect(exportPane?.textContent).toContain('Chapter 2');
        return {
          exportId: 'pdf-1',
          pageCount: 3,
          thumbnails: ['data:image/jpeg;base64,p1', 'data:image/jpeg;base64,p2', 'data:image/jpeg;base64,p3'],
        };
      }
      if (cmd === 'choose_export_path') {
        return '/Users/alice/Notes/Design Doc.pdf';
      }
      if (cmd === 'save_pdf_pages') {
        return null;
      }
      if (cmd === 'discard_pdf_export') {
        return null;
      }
      return null;
    });

    window.__TAURI_INTERNALS__ = { invoke } as unknown as typeof window.__TAURI_INTERNALS__;
    initChromeUI();

    const exportPromise = exportMarkdownPdf();
    await flushAsync();
    await exportPromise;

    // Restores normal layout before showing the page selection modal.
    expect(document.documentElement.classList.contains('markedit-exporting-pdf')).toBe(false);
    expect(document.body.classList.contains('markedit-exporting-pdf')).toBe(false);

    const modal = document.querySelector('.markedit-pdf-modal');
    expect(modal).not.toBeNull();
    expect(modal?.querySelectorAll('.markedit-pdf-page-card').length).toBe(3);

    // Deselect page 2 by clicking its page card, leaving pages [1, 3].
    const page2Card = modal?.querySelector('.markedit-pdf-page-card[data-page="2"]') as HTMLButtonElement;
    page2Card.click();

    const rangeInput = modal?.querySelector('.markedit-pdf-range-input') as HTMLInputElement;
    expect(rangeInput.value).toBe('1, 3');

    const saveBtn = modal?.querySelector('[data-action="export-pdf-save"]') as HTMLButtonElement;
    saveBtn.click();
    await flushAsync();

    expect(invoke).toHaveBeenCalledWith('choose_export_path', {
      filterName: 'PDF Document',
      extensions: ['pdf'],
      defaultDirectory: '/Users/alice/Notes',
      fileName: 'Design Doc.pdf',
    });
    expect(invoke).toHaveBeenCalledWith('save_pdf_pages', expect.objectContaining({
      exportId: 'pdf-1',
      path: '/Users/alice/Notes/Design Doc.pdf',
      pages: [1, 3],
      decorations: expect.objectContaining({
        footer: '{page} / {pages}',
        skipFirstPage: true,
        title: 'Design Doc',
      }),
    }));
    expect(document.querySelector('.markedit-pdf-modal')).toBeNull();
  });

  test('paginated modal can export selected pages as JPG images', async () => {
    const invoke = jest.fn(async (cmd: string, _args?: Record<string, unknown>) => {
      if (cmd === 'prepare_pdf_export') {
        return { exportId: 'pdf-img', pageCount: 2, thumbnails: [null, null] };
      }
      if (cmd === 'choose_export_path') {
        return '/Users/alice/Notes/Design Doc.jpg';
      }
      if (cmd === 'save_pdf_pages_as_images') {
        return ['/Users/alice/Notes/Design Doc-page-1.jpg', '/Users/alice/Notes/Design Doc-page-2.jpg'];
      }
      return null;
    });
    window.__TAURI_INTERNALS__ = { invoke } as unknown as typeof window.__TAURI_INTERNALS__;
    initChromeUI();

    await exportMarkdownPdf();
    await flushAsync();

    const formatSelect = document.querySelector('[data-control="pdf-output-format"]') as HTMLSelectElement;
    formatSelect.value = 'jpg';
    formatSelect.dispatchEvent(new Event('change'));

    const saveBtn = document.querySelector('[data-action="export-pdf-save"]') as HTMLButtonElement;
    saveBtn.click();
    await flushAsync();

    expect(invoke).toHaveBeenCalledWith('choose_export_path', {
      filterName: 'JPEG Image',
      extensions: ['jpg', 'jpeg'],
      defaultDirectory: '/Users/alice/Notes',
      fileName: 'Design Doc.jpg',
    });
    expect(invoke).toHaveBeenCalledWith('save_pdf_pages_as_images', {
      exportId: 'pdf-img',
      path: '/Users/alice/Notes/Design Doc.jpg',
      pages: [1, 2],
      format: 'jpg',
      scale: 2,
      quality: 0.9,
    });
  });

  test('image export supports switching PNG and JPG with native capture', async () => {
    const invoke = jest.fn(async (cmd: string, _args?: Record<string, unknown>) => {
      if (cmd === 'prepare_image_export') {
        return {
          supported: true,
          exportId: 'img-1',
          width: 900,
          height: 1400,
          pixelWidth: 1800,
          pixelHeight: 2800,
          effectiveScale: 2,
          previewDataUrl: 'data:image/jpeg;base64,thumb',
        };
      }
      if (cmd === 'choose_export_path') {
        return '/Users/alice/Notes/Design Doc.jpg';
      }
      return null;
    });
    window.__TAURI_INTERNALS__ = { invoke } as unknown as typeof window.__TAURI_INTERNALS__;
    initChromeUI();

    await exportMarkdownPng();
    await flushAsync();

    const modal = document.querySelector('.markedit-image-modal');
    expect(modal).not.toBeNull();

    const formatSelect = modal?.querySelector('[data-control="image-format"]') as HTMLSelectElement;
    expect(formatSelect.value).toBe('png');
    formatSelect.value = 'jpg';
    formatSelect.dispatchEvent(new Event('change'));

    const qualitySelect = modal?.querySelector('[data-control="image-quality"]') as HTMLSelectElement;
    qualitySelect.value = '0.75';
    qualitySelect.dispatchEvent(new Event('change'));

    const saveBtn = modal?.querySelector('[data-action="export-image-save"]') as HTMLButtonElement;
    saveBtn.click();
    await flushAsync();

    expect(invoke).toHaveBeenCalledWith('choose_export_path', {
      filterName: 'JPEG Image',
      extensions: ['jpg', 'jpeg'],
      defaultDirectory: '/Users/alice/Notes',
      fileName: 'Design Doc.jpg',
    });
    expect(invoke).toHaveBeenCalledWith('save_image_export', {
      exportId: 'img-1',
      path: '/Users/alice/Notes/Design Doc.jpg',
      format: 'jpg',
      scale: 2,
      quality: 0.75,
    });
    expect(document.querySelector('.markedit-image-modal')).toBeNull();
  });

  test('exportMarkdownJpg opens with JPG preselected and HTML exports standalone file', async () => {
    const invoke = jest.fn(async (cmd: string, _args?: Record<string, unknown>) => {
      if (cmd === 'prepare_image_export') {
        return {
          supported: true,
          exportId: 'img-jpg',
          width: 900,
          height: 800,
          pixelWidth: 1800,
          pixelHeight: 1600,
          effectiveScale: 2,
          previewDataUrl: null,
        };
      }
      if (cmd === 'choose_export_path') {
        return '/Users/alice/Notes/Design Doc.html';
      }
      return null;
    });
    window.__TAURI_INTERNALS__ = { invoke } as unknown as typeof window.__TAURI_INTERNALS__;
    initChromeUI();

    await exportMarkdownJpg();
    await flushAsync();
    const formatSelect = document.querySelector('[data-control="image-format"]') as HTMLSelectElement;
    expect(formatSelect.value).toBe('jpg');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushAsync();

    await exportMarkdownHtml();
    await flushAsync();

    expect(invoke).toHaveBeenCalledWith('choose_export_path', {
      filterName: 'HTML Document',
      extensions: ['html', 'htm'],
      defaultDirectory: '/Users/alice/Notes',
      fileName: 'Design Doc.html',
    });
    const htmlCall = invoke.mock.calls.find(call => call[0] === 'write_file_text');
    expect(htmlCall).toBeDefined();
    expect((htmlCall?.[1] as { content: string }).content).toContain('<!DOCTYPE html>');
    expect((htmlCall?.[1] as { content: string }).content).toContain('Chapter 1');
  });

  test('preview right-click context menu offers PDF, PNG, JPG, and HTML exports', async () => {
    const invoke = jest.fn(async (cmd: string, _args?: Record<string, unknown>) => {
      if (cmd === 'prepare_pdf_export') {
        return { exportId: 'pdf-ctx', pageCount: 2, thumbnails: [null, null] };
      }
      return null;
    });
    window.__TAURI_INTERNALS__ = { invoke } as unknown as typeof window.__TAURI_INTERNALS__;
    initChromeUI();
    setMarkdownPreviewMode('split');

    const previewBody = document.querySelector('.markedit-preview-body') as HTMLElement;
    previewBody.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 40, clientY: 60 }));

    const menuItems = Array.from(document.querySelectorAll('.markedit-preview-context-menu > div'));
    const labels = menuItems.map(item => item.textContent);
    expect(labels).toContain('Export as PDF');
    expect(labels).toContain('Export as PNG');
    expect(labels).toContain('Export as JPG');
    expect(labels).toContain('Export as HTML');

    const exportItem = menuItems.find(item => item.textContent === 'Export as PDF') as HTMLElement | undefined;
    expect(exportItem).toBeDefined();

    exportItem?.click();
    await flushAsync();

    expect(invoke).toHaveBeenCalledWith('prepare_pdf_export', { paperSize: 'a4', orientation: 'portrait' });
    expect(document.querySelector('.markedit-pdf-modal')).not.toBeNull();
  });

  test('preview settings toggle persists supermarkCaptionGuidelines and refreshes preview', async () => {
    const doc = 'Table: 테스트 표\n| A |\n|---|\n| 1 |';
    const invoke = jest.fn(async (_cmd: string, _args?: Record<string, unknown>) => null);
    window.__TAURI_INTERNALS__ = { invoke } as unknown as typeof window.__TAURI_INTERNALS__;
    window.webModules = {
      core: {
        getEditorText: () => doc,
        restoreFocus: jest.fn(),
      },
    } as unknown as typeof window.webModules;
    editor.setUp(doc);
    initChromeUI();
    setMarkdownRenderer('super');
    setMarkdownPreviewMode('split');
    await flushAsync();

    const previewBody = document.querySelector('.markedit-preview-body') as HTMLElement;
    expect(previewBody.innerHTML).toContain('<caption class="msm-caption">');

    window.chromeUI?.openSettings('preview');
    await flushAsync();

    const toggles = Array.from(document.querySelectorAll('.markedit-settings-toggle'));
    const row = toggles.find(item => item.textContent.includes('SuperMark Caption Guidelines'));
    expect(row).toBeDefined();
    const checkbox = row?.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(checkbox.checked).toBe(true);

    checkbox.checked = false;
    checkbox.dispatchEvent(new Event('change'));
    await flushAsync();

    expect(invoke).toHaveBeenCalledWith('settings_update', { patch: { supermarkCaptionGuidelines: false } });
    expect(previewBody.innerHTML).not.toContain('<caption class="msm-caption">');
    window.chromeUI?.setSupermarkCaptionGuidelines(true);
  });

  test('general settings can discover and select an OpenJDK path for PlantUML', async () => {
    const invoke = jest.fn(async (cmd: string, _args?: Record<string, unknown>) => {
      if (cmd === 'find_java_installations') {
        return [
          {
            javaHome: '/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home',
            executable: '/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home/bin/java',
            version: 'openjdk version "21.0.5"',
            source: 'Homebrew OpenJDK',
          },
        ];
      }
      if (cmd === 'diagram_tools_status') {
        return [
          {
            tool: 'java',
            command: '/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home',
            available: true,
            version: 'openjdk version "21.0.5"',
            error: null,
          },
        ];
      }
      return null;
    });
    window.__TAURI_INTERNALS__ = { invoke } as unknown as typeof window.__TAURI_INTERNALS__;
    initChromeUI();

    window.chromeUI?.openSettings('general');
    await flushAsync();

    const buttons = Array.from(document.querySelectorAll('.markedit-chrome-button')) as HTMLButtonElement[];
    const findBtn = buttons.find(btn => btn.textContent === 'Find OpenJDK');
    expect(findBtn).toBeDefined();
    findBtn?.click();
    await flushAsync();

    expect(invoke).toHaveBeenCalledWith('find_java_installations', undefined);
    const status = document.querySelector('.markedit-settings-tool-status') as HTMLElement;
    expect(status.textContent).toContain('openjdk version "21.0.5"');

    const useBtn = status.querySelector('.markedit-settings-java-use') as HTMLButtonElement;
    expect(useBtn.textContent).toBe('Use');
    useBtn.click();
    await flushAsync();

    expect(invoke).toHaveBeenCalledWith('settings_update', {
      patch: { javaHome: '/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home' },
    });

    const checkBtn = buttons.find(btn => btn.textContent === 'Check Local Tools');
    checkBtn?.click();
    await flushAsync();
    expect(status.textContent).toContain('Java (OpenJDK): openjdk version "21.0.5"');
  });

  test('general settings auto-connects detected tools and lets users browse missing tools manually', async () => {
    let pandocPath = '';
    const invoke = jest.fn(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'inspect_external_tools') {
        const pandocAvailable = pandocPath.length > 0;
        return {
          settings: {
            pandocCommand: pandocPath,
            d2Command: '/opt/homebrew/bin/d2',
          },
          tools: [
            {
              tool: 'pandoc',
              settingKey: 'pandocCommand',
              configuredPath: pandocPath,
              resolvedPath: pandocAvailable ? pandocPath : null,
              available: pandocAvailable,
              version: pandocAvailable ? 'pandoc 3.9.9' : null,
              error: pandocAvailable ? null : 'Pandoc was not found',
              autoConnected: false,
            },
            {
              tool: 'd2',
              settingKey: 'd2Command',
              configuredPath: '/opt/homebrew/bin/d2',
              resolvedPath: '/opt/homebrew/bin/d2',
              available: true,
              version: 'v0.6.8',
              error: null,
              autoConnected: true,
            },
          ],
        };
      }
      if (cmd === 'pick_tool_executable' && args?.tool === 'pandoc') {
        return '/custom/bin/pandoc';
      }
      if (cmd === 'settings_update') {
        const patch = args?.patch as Record<string, unknown> | undefined;
        if (typeof patch?.pandocCommand === 'string') {
          pandocPath = patch.pandocCommand;
        }
        return null;
      }
      return null;
    });
    window.__TAURI_INTERNALS__ = { invoke } as unknown as typeof window.__TAURI_INTERNALS__;
    initChromeUI();

    window.chromeUI?.openSettings('general');
    await flushAsync();

    expect(invoke).toHaveBeenCalledWith('inspect_external_tools', {
      autoConnect: true,
      forceRedetect: false,
    });

    const d2Input = document.querySelector('input[data-external-tool="d2"]') as HTMLInputElement;
    expect(d2Input.value).toBe('/opt/homebrew/bin/d2');

    const pandocInput = document.querySelector('input[data-external-tool="pandoc"]') as HTMLInputElement;
    expect(pandocInput.value).toBe('');
    const pandocCard = pandocInput.closest('.markedit-settings-ext-tool') as HTMLElement;
    expect(pandocCard.querySelector('.markedit-settings-ext-badge')?.textContent).toContain('✗ Not Found');

    const browseBtn = pandocCard.querySelector('.markedit-settings-ext-browse') as HTMLButtonElement;
    browseBtn.click();
    await flushAsync();

    expect(invoke).toHaveBeenCalledWith('pick_tool_executable', { tool: 'pandoc' });
    expect(invoke).toHaveBeenCalledWith('settings_update', {
      patch: { pandocCommand: '/custom/bin/pandoc' },
    });
    expect(pandocInput.value).toBe('/custom/bin/pandoc');
    expect(pandocCard.querySelector('.markedit-settings-ext-badge')?.textContent).toContain('✓ Connected — pandoc 3.9.9');
  });

  test('assistant settings manage structured text replacements and custom snippets', async () => {
    const invoke = jest.fn(async (_cmd: string, _args?: Record<string, unknown>) => null);
    window.__TAURI_INTERNALS__ = { invoke } as unknown as typeof window.__TAURI_INTERNALS__;
    initChromeUI();

    window.chromeUI?.openSettings('assistant');
    await flushAsync();

    const rows = document.querySelectorAll('.markedit-replacements-row');
    expect(rows.length).toBeGreaterThan(10);

    const addBar = document.querySelector('.markedit-replacements-add') as HTMLElement;
    const triggerInput = addBar.querySelector('.markedit-replacements-trigger') as HTMLInputElement;
    const outputInput = addBar.querySelector('.markedit-replacements-output') as HTMLInputElement;
    const addBtn = addBar.querySelector('.markedit-replacements-add-btn') as HTMLButtonElement;

    triggerInput.value = '/sig';
    outputInput.value = '-- Alice ({{date}})';
    addBtn.click();
    await flushAsync();

    const patchCall = invoke.mock.calls.find(call => {
      if (call[0] !== 'settings_update') {
        return false;
      }
      const patch = (call[1] as { patch?: { arrowReplacements?: string } } | undefined)?.patch;
      return typeof patch?.arrowReplacements === 'string' && patch.arrowReplacements.includes('"/sig"');
    });
    expect(patchCall).toBeDefined();

    // Record a keyboard shortcut on the first symbol row in the table.
    const firstHotkeyBtn = document.querySelector('.markedit-replacements-row .markedit-replacements-hotkey') as HTMLButtonElement;
    expect(firstHotkeyBtn.textContent).toBe('Set key');
    firstHotkeyBtn.click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'R', altKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    await flushAsync();

    const shortcutCall = invoke.mock.calls.find(call => {
      if (call[0] !== 'settings_update') {
        return false;
      }
      const patch = (call[1] as { patch?: { arrowReplacements?: string } } | undefined)?.patch;
      return typeof patch?.arrowReplacements === 'string' && patch.arrowReplacements.includes('Alt+Shift+R');
    });
    expect(shortcutCall).toBeDefined();
  });

  test('status bar reflects cursor, selection, encoding, and cycles line endings', async () => {
    const invoke = jest.fn(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'document_meta') {
        return { encoding: 'UTF-8 with BOM', lineEndings: 'LF' };
      }
      if (cmd === 'set_document_line_endings') {
        return { encoding: 'UTF-8 with BOM', lineEndings: args?.lineEndings ?? 'CR' };
      }
      return null;
    });
    window.__TAURI_INTERNALS__ = { invoke } as unknown as typeof window.__TAURI_INTERNALS__;
    initChromeUI();
    const bar = initStatusBar();
    await flushAsync();

    expect(bar.textContent).toContain('UTF-8 with BOM');
    expect(bar.textContent).toContain('LF');
    expect(bar.textContent).toContain('Ln 1, Col 1');

    window.editor.dispatch({ selection: { anchor: 2, head: 7 } });
    updateStatusBar();
    expect(bar.textContent).toContain('Ln 1, Col 8 (5 selected)');

    const eolBtn = Array.from(bar.querySelectorAll('button')).find(btn => btn.textContent === 'LF');
    eolBtn?.click();
    await flushAsync();
    expect(invoke).toHaveBeenCalledWith('set_document_line_endings', { lineEndings: 'CR' });
    expect(bar.textContent).toContain('CR');

    setStatusBarDocumentMeta({ encoding: 'EUC-KR', lineEndings: 'CRLF' });
    expect(bar.textContent).toContain('EUC-KR');
    expect(bar.textContent).toContain('CRLF');
  });

  test('showAlert custom buttons, showTextBox, and saveDocument await desktop resolution', async () => {
    const originalWebkit = window.webkit;
    const originalTauri = window.__TAURI_INTERNALS__;
    window.webkit = undefined as unknown as typeof window.webkit;
    const invoke = jest.fn(async (cmd: string, _args?: Record<string, unknown>) => cmd === 'save_document_content');
    window.__TAURI_INTERNALS__ = { invoke } as unknown as typeof window.__TAURI_INTERNALS__;
    initChromeUI();

    const alertPromise = showAlert({
      title: 'Confirm Merge',
      message: 'Pick an option.',
      buttons: ['Apply', 'Reload', 'Cancel'],
    });
    const dialogButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.markedit-chrome-modal-footer button'));
    expect(dialogButtons.map(b => b.textContent)).toEqual(['Apply', 'Reload', 'Cancel']);
    dialogButtons[1]?.click();
    await expect(alertPromise).resolves.toBe(1);

    const promptPromise = showTextBox({ title: 'Enter Tag', defaultValue: 'v1' });
    const promptInput = document.querySelector<HTMLInputElement>('.markedit-chrome-modal-input');
    expect(promptInput?.value).toBe('v1');
    if (promptInput) {
      promptInput.value = 'v2-custom';
    }
    const okBtn = document.querySelector<HTMLButtonElement>('.markedit-chrome-modal-footer .markedit-chrome-action-button');
    okBtn?.click();
    await expect(promptPromise).resolves.toBe('v2-custom');

    await expect(saveDocument()).resolves.toBe(true);
    expect(invoke).toHaveBeenCalledWith('save_document_content', {
      text: window.editor.state.doc.toString(),
      saveAs: false,
      silent: false,
    });

    window.webkit = originalWebkit;
    window.__TAURI_INTERNALS__ = originalTauri;
  });

  test('outputFormat option controls only-html and only-pdf conditional blocks', () => {
    setMarkdownRenderer('super');
    const source = [
      '::: only-html',
      'HTML ONLY TEXT',
      ':::',
      '',
      '::: only-pdf',
      'PDF ONLY TEXT',
      ':::',
    ].join('\n');

    const htmlOut = getActiveMarkdownRenderer().render(source, { outputFormat: 'html' });
    expect(htmlOut).toContain('HTML ONLY TEXT');
    expect(htmlOut).not.toContain('PDF ONLY TEXT');

    const pdfOut = getActiveMarkdownRenderer().render(source, { outputFormat: 'pdf' });
    expect(pdfOut).toContain('PDF ONLY TEXT');
    expect(pdfOut).not.toContain('HTML ONLY TEXT');
  });

  test('focused preview pane keyboard scroll (PageDown) syncs editor scroll in split view', () => {
    const lines = Array.from({ length: 40 }, (_, i) => `Paragraph line ${i + 1}\n`).join('\n');
    initChromeUI();
    window.editor.dispatch({
      changes: { from: 0, to: window.editor.state.doc.length, insert: lines },
    });
    window.chromeUI?.setMarkdownPreviewMode('split');

    const pane = document.querySelector<HTMLElement>('.markedit-markdown-preview-pane');
    const previewBody = document.querySelector<HTMLElement>('.markedit-preview-body');
    expect(pane?.tabIndex).toBe(-1);
    expect(previewBody?.tabIndex).toBe(-1);
    if (pane === null || previewBody === null) {
      return;
    }

    Object.defineProperty(previewBody, 'scrollHeight', { configurable: true, value: 2000 });
    Object.defineProperty(previewBody, 'clientHeight', { configurable: true, value: 500 });
    Object.defineProperty(window.editor.scrollDOM, 'scrollHeight', { configurable: true, value: 2000 });
    Object.defineProperty(window.editor.scrollDOM, 'clientHeight', { configurable: true, value: 500 });

    previewBody.focus();
    previewBody.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }));
    previewBody.scrollTop = 600;
    previewBody.dispatchEvent(new Event('scroll'));

    expect(window.editor.scrollDOM.scrollTop).toBeGreaterThan(0);
    window.chromeUI?.setMarkdownPreviewMode('editor');
  });

  test('blockquote custom style updates --pv-quote-text and index.css keeps unified blockquote descendant colors', () => {
    const css = fs.readFileSync(path.join(__dirname, '../src/chrome/index.css'), 'utf8');
    expect(css).toContain('.markedit-preview-body blockquote strong,\n.markedit-preview-body blockquote b,\n.markedit-preview-body blockquote em,\n.markedit-preview-body blockquote i {\n  color: inherit;\n}');
    expect(css).toContain('.markedit-pdf-export .markedit-preview-body {\n  overflow: visible !important;');

    (window.config as { theme?: string; themeExtension?: string }).theme = 'supermark-light';
    (window.config as { theme?: string; themeExtension?: string }).themeExtension = '';
    initChromeUI();
    window.chromeUI?.setPreviewThemeStyles({
      'supermark-light': {
        blockquote: { color: '#556677' },
      },
    });
    const overrideStyle = document.getElementById('markedit-preview-theme-styles')?.textContent ?? '';
    expect(overrideStyle).toContain('color: #556677;');
    expect(overrideStyle).toContain('--pv-quote-text: #556677;');
  });
});
