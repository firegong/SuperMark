import { describe, expect, test, beforeEach, afterEach, jest } from '@jest/globals';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { livePreviewExtension, setEditorLivePreview } from '../src/chrome/liveEditorPreview';
import { history } from '../src/@vendor/commands/history';
import {
  closeTab,
  createNewTab,
  cycleTabMru,
  getActiveTab,
  getOpenTabs,
  initDocumentTabs,
  openDocumentInTab,
  reopenLastClosedTab,
  resetTabsForTesting,
  restoreSessionTabs,
  switchTab,
  togglePinTab,
} from '../src/chrome/documentTabs';
import { isContentDirty, markContentClean } from '../src/modules/history';
import { getDocumentPath, setDocumentPath } from '../src/common/documentPath';
import { Config } from '../src/config';

describe('Document Tabs & Session Restoration (M8.4)', () => {
  beforeEach(() => {
    resetTabsForTesting();
    document.body.innerHTML = '';
    setDocumentPath(null);
    window.config = { defaultLineBreak: '\n' } as Config;
    const editorHost = document.createElement('div');
    editorHost.id = 'editor';
    document.body.appendChild(editorHost);
    window.editor = new EditorView({
      doc: '',
      parent: editorHost,
      extensions: [history()],
    });
    markContentClean();
    initDocumentTabs(document.body);
  });

  afterEach(() => {
    resetTabsForTesting();
    setDocumentPath(null);
    delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    delete (window as unknown as { chromeUI?: unknown }).chromeUI;
    delete (window as unknown as { __SUPERMARK_IPAD__?: boolean }).__SUPERMARK_IPAD__;
    delete (window as unknown as { __SUPERMARK_MACOS_NATIVE__?: boolean }).__SUPERMARK_MACOS_NATIVE__;
    document.body.innerHTML = '';
  });

  test('replaces clean empty Untitled tab on first file open and deduplicates existing open path', async () => {
    const first = await openDocumentInTab({
      filePath: '/repo/one.md',
      text: '# One',
    });
    expect(getOpenTabs().length).toBe(1);
    expect(getActiveTab()?.id).toBe(first.id);
    expect(window.editor.state.doc.toString()).toBe('# One');
    expect(getDocumentPath()).toBe('/repo/one.md');

    const second = await openDocumentInTab({
      filePath: '/repo/two.md',
      text: '# Two',
    });
    expect(getOpenTabs().length).toBe(2);
    expect(getActiveTab()?.id).toBe(second.id);

    // Opening one.md again switches to existing tab without duplicating
    const reopened = await openDocumentInTab({
      filePath: '/repo/one.md',
      text: '# One',
    });
    expect(getOpenTabs().length).toBe(2);
    expect(reopened.id).toBe(first.id);
    expect(getActiveTab()?.id).toBe(first.id);
  });

  test('preserves independent EditorState and dirty status when switching tabs', async () => {
    const t1 = await openDocumentInTab({ filePath: '/repo/a.md', text: 'Alpha' });
    const t2 = await openDocumentInTab({ filePath: '/repo/b.md', text: 'Beta' });

    // Edit tab 2 -> dirty
    window.editor.dispatch({ changes: { from: 4, insert: ' edited' } });
    expect(isContentDirty()).toBe(true);

    // Switch back to tab 1 -> clean & original content
    expect(switchTab(t1.id)).toBe(true);
    expect(window.editor.state.doc.toString()).toBe('Alpha');
    expect(isContentDirty()).toBe(false);

    // Switch back to tab 2 -> dirty & edited content intact
    expect(switchTab(t2.id)).toBe(true);
    expect(window.editor.state.doc.toString()).toBe('Beta edited');
    expect(isContentDirty()).toBe(true);
  });

  test('pins tabs leftmost and handles MRU cycling', async () => {
    const t1 = await openDocumentInTab({ filePath: '/repo/a.md', text: 'A' });
    const t2 = await openDocumentInTab({ filePath: '/repo/b.md', text: 'B' });
    const t3 = await openDocumentInTab({ filePath: '/repo/c.md', text: 'C' });

    togglePinTab(t3.id);
    const orderedIds = getOpenTabs().map(t => t.id);
    expect(orderedIds[0]).toBe(t3.id);

    switchTab(t1.id);
    switchTab(t2.id);
    expect(getActiveTab()?.id).toBe(t2.id);
    expect(cycleTabMru(1)).toBe(true);
    expect(getActiveTab()?.id).toBe(t1.id);
  });

  test('prompts on dirty tab close and supports reopen closed tab', async () => {
    const tab = createNewTab();
    window.editor.dispatch({ changes: { from: 0, insert: 'Unsaved work' } });
    expect(isContentDirty()).toBe(true);

    const showAlert = jest.fn<() => Promise<number>>(async () => 2); // Cancel
    (window as unknown as { chromeUI?: { showAlert: typeof showAlert } }).chromeUI = { showAlert };

    const cancelled = await closeTab(tab.id);
    expect(cancelled).toBe(false);
    expect(showAlert).toHaveBeenCalledTimes(1);

    showAlert.mockResolvedValueOnce(1); // Don't Save
    const closed = await closeTab(tab.id);
    expect(closed).toBe(true);

    expect(await reopenLastClosedTab()).toBe(true);
    expect(window.editor.state.doc.toString()).toBe('Unsaved work');
  });

  test('restores saved tabs and active tab id from host session', async () => {
    const invoke = jest.fn(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'get_restored_window_tabs') {
        return [
          [
            { tabId: 'tab-x', path: '/repo/first.md', pinned: true },
            { tabId: 'tab-y', path: '/repo/second.md', pinned: false },
          ],
          'tab-x',
        ];
      }
      if (cmd === 'read_tab_file') {
        const p = String(args?.path ?? '');
        return {
          text: p.endsWith('first.md') ? '# First' : '# Second',
          filePath: p,
          encoding: 'UTF-8',
          lineEndings: 'LF',
        };
      }
      return undefined;
    });
    (window as unknown as { __TAURI_INTERNALS__?: { invoke?: typeof invoke } }).__TAURI_INTERNALS__ = { invoke };

    await restoreSessionTabs();
    expect(getOpenTabs().length).toBe(2);
    expect(getOpenTabs()[0].pinned).toBe(true);
    expect(getActiveTab()?.filePath).toBe('/repo/first.md');
    expect(window.editor.state.doc.toString()).toBe('# First');
  });

  test('closing the only dirty Untitled tab without saving closes it and leaves one clean Untitled tab', async () => {
    const initialTabs = getOpenTabs();
    expect(initialTabs.length).toBe(1);
    const onlyTab = initialTabs[0];

    window.editor.dispatch({ changes: { from: 0, insert: 'Draft to discard' } });
    expect(isContentDirty()).toBe(true);

    const showAlert = jest.fn<() => Promise<number>>(async () => 1); // Don't Save
    (window as unknown as { chromeUI?: { showAlert: typeof showAlert } }).chromeUI = { showAlert };

    const closed = await closeTab(onlyTab.id);
    expect(closed).toBe(true);
    expect(showAlert).toHaveBeenCalledTimes(1);

    const remaining = getOpenTabs();
    expect(remaining.length).toBe(1);
    expect(remaining[0].id).not.toBe(onlyTab.id);
    expect(remaining[0].filePath).toBeNull();
    expect(remaining[0].isDirty).toBe(false);
    expect(window.editor.state.doc.toString()).toBe('');
    expect(isContentDirty()).toBe(false);
  });

  test('renders desktop Hybrid toggle and Tools menu actions on non-Apple-Swift hosts', () => {
    const hybridBtn = document.querySelector<HTMLButtonElement>('.markedit-hybrid-toggle-btn');
    const toolsBtn = document.querySelector<HTMLButtonElement>('.markedit-tools-menu-btn');
    expect(hybridBtn).not.toBeNull();
    expect(toolsBtn).not.toBeNull();

    const toggleEditorLivePreview = jest.fn();
    const openGraphModal = jest.fn();
    const openSettings = jest.fn();
    (window as unknown as {
      chromeUI?: {
        toggleEditorLivePreview: typeof toggleEditorLivePreview;
        openGraphModal: typeof openGraphModal;
        openSettings: typeof openSettings;
      };
    }).chromeUI = {
      toggleEditorLivePreview,
      openGraphModal,
      openSettings,
    };

    hybridBtn?.click();
    expect(toggleEditorLivePreview).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new CustomEvent('markedit-view-state-changed', {
      detail: { mode: 'editor', livePreview: true },
    }));
    expect(hybridBtn?.classList.contains('is-active')).toBe(true);
    expect(hybridBtn?.getAttribute('aria-pressed')).toBe('true');

    window.dispatchEvent(new CustomEvent('markedit-view-state-changed', {
      detail: { mode: 'editor', livePreview: false },
    }));
    expect(hybridBtn?.classList.contains('is-active')).toBe(false);
    expect(hybridBtn?.getAttribute('aria-pressed')).toBe('false');

    // Open Tools menu and verify item dispatch + auto-close
    toolsBtn?.click();
    expect(toolsBtn?.getAttribute('aria-expanded')).toBe('true');
    const menu = document.querySelector('.markedit-tools-dropdown');
    expect(menu).not.toBeNull();

    const items = Array.from(menu?.querySelectorAll<HTMLButtonElement>('.markedit-tools-dropdown-item') ?? []);
    const graphItem = items.find(el => el.textContent.includes('Knowledge Graph'));
    expect(graphItem).toBeDefined();
    graphItem?.click();
    expect(openGraphModal).toHaveBeenCalledWith('workspace');
    expect(document.querySelector('.markedit-tools-dropdown')).toBeNull();
    expect(toolsBtn?.getAttribute('aria-expanded')).toBe('false');

    // Escape closes an open Tools menu
    toolsBtn?.click();
    expect(document.querySelector('.markedit-tools-dropdown')).not.toBeNull();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.querySelector('.markedit-tools-dropdown')).toBeNull();
  });

  test('omits desktop Hybrid toggle and Tools menu on native iPadOS and macOS Swift hosts', () => {
    resetTabsForTesting();
    document.body.innerHTML = '';
    (window as unknown as { __SUPERMARK_IPAD__?: boolean }).__SUPERMARK_IPAD__ = true;
    initDocumentTabs(document.body);
    expect(document.querySelector('.markedit-hybrid-toggle-btn')).toBeNull();
    expect(document.querySelector('.markedit-tools-menu-btn')).toBeNull();

    resetTabsForTesting();
    document.body.innerHTML = '';
    delete (window as unknown as { __SUPERMARK_IPAD__?: boolean }).__SUPERMARK_IPAD__;
    (window as unknown as { __SUPERMARK_MACOS_NATIVE__?: boolean }).__SUPERMARK_MACOS_NATIVE__ = true;
    initDocumentTabs(document.body);
    expect(document.querySelector('.markedit-hybrid-toggle-btn')).toBeNull();
    expect(document.querySelector('.markedit-tools-menu-btn')).toBeNull();
  });

  test('tab context menu uses markedit-chrome-disabled, closes on Escape, and handles pin/close actions', async () => {
    resetTabsForTesting();
    document.body.innerHTML = '';
    initDocumentTabs(document.body);
    await openDocumentInTab({ filePath: '/a.md', text: 'A' });
    await openDocumentInTab({ filePath: '/b.md', text: 'B' });

    const tabEls = Array.from(document.querySelectorAll<HTMLElement>('.markedit-doc-tab'));
    expect(tabEls).toHaveLength(2);

    // Pin first tab
    tabEls[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
    const pinRow = Array.from(document.querySelectorAll<HTMLElement>('.markedit-chrome-context-item'))
      .find(el => el.textContent === 'Pin Tab');
    expect(pinRow).toBeDefined();
    pinRow?.click();

    // Re-open menu on pinned tab: Close Tab should use markedit-chrome-disabled
    const pinnedTab = document.querySelectorAll<HTMLElement>('.markedit-doc-tab')[0];
    pinnedTab.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
    const closeRow = Array.from(document.querySelectorAll<HTMLElement>('.markedit-chrome-context-item'))
      .find(el => el.textContent === 'Close Tab');
    expect(closeRow?.classList.contains('markedit-chrome-disabled')).toBe(true);

    // Escape dismisses tab context menu
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.querySelector('.markedit-doc-tab-context-backdrop')).toBeNull();
  });

  test('switching tabs always re-syncs Hybrid View compartment with current toggle', () => {
    resetTabsForTesting();
    document.body.innerHTML = '';
    const editorHost = document.createElement('div');
    editorHost.id = 'editor';
    document.body.appendChild(editorHost);

    const sampleDoc = ['Top', '', '| A | B |', '| - | - |', '| 1 | 2 |', '', 'Bottom'].join('\n');
    const view = new EditorView({
      state: EditorState.create({
        doc: sampleDoc,
        selection: { anchor: sampleDoc.length },
        extensions: [livePreviewExtension()],
      }),
      parent: editorHost,
    });
    window.editor = view;
    window.config = { defaultLineBreak: '\n', livePreview: false } as unknown as Config;
    setDocumentPath('/tab-a.md');
    initDocumentTabs(document.body);

    const tabA = getActiveTab();
    expect(tabA).not.toBeNull();

    // Open Tab B while Hybrid View is OFF (captures OFF compartment in Tab A)
    const tabB = createNewTab();
    tabB.filePath = '/tab-b.md';
    tabB.editorState = EditorState.create({
      doc: sampleDoc,
      selection: { anchor: sampleDoc.length },
      extensions: [livePreviewExtension()],
    });
    setDocumentPath('/tab-b.md');
    view.setState(tabB.editorState);
    expect(view.dom.querySelector('table.cm-live-table')).toBeNull();

    // Enable Hybrid View ON Tab B, then switch back to Tab A (which had stale OFF state)
    setEditorLivePreview(true);
    expect(view.dom.querySelector('table.cm-live-table')).not.toBeNull();

    if (tabA !== null) {
      switchTab(tabA.id);
    }
    expect(view.dom.querySelector('table.cm-live-table')).not.toBeNull();

    // Disable Hybrid View on Tab A, then switch back to Tab B (which had stale ON state)
    setEditorLivePreview(false);
    expect(view.dom.querySelector('table.cm-live-table')).toBeNull();

    switchTab(tabB.id);
    expect(view.dom.querySelector('table.cm-live-table')).toBeNull();

    view.destroy();
  });

  test('long-pressing the Hybrid View button opens a submenu to toggle sub-elements without toggling Hybrid mode', () => {
    jest.useFakeTimers();
    try {
      const hybridBtn = document.querySelector<HTMLButtonElement>('.markedit-hybrid-toggle-btn');
      expect(hybridBtn).not.toBeNull();

      const toggleEditorLivePreview = jest.fn();
      const setLivePreviewElementsMock = jest.fn();
      const invokeMock = jest.fn<(...args: unknown[]) => Promise<unknown>>(async () => null);
      (window as unknown as {
        __TAURI_INTERNALS__?: { invoke: typeof invokeMock };
      }).__TAURI_INTERNALS__ = { invoke: invokeMock };
      (window as unknown as {
        chromeUI?: {
          toggleEditorLivePreview: typeof toggleEditorLivePreview;
          setLivePreviewElements: typeof setLivePreviewElementsMock;
        };
      }).chromeUI = {
        toggleEditorLivePreview,
        setLivePreviewElements: setLivePreviewElementsMock,
      };
      (window.config as { livePreviewElements?: Record<string, boolean> }).livePreviewElements = {
        tables: true,
        images: true,
        diagrams: true,
        math: true,
        embeds: true,
        callouts: true,
        tasks: true,
        inlineSyntax: true,
      };

      hybridBtn?.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true }));
      jest.advanceTimersByTime(460);
      hybridBtn?.dispatchEvent(new MouseEvent('pointerup', { button: 0, bubbles: true }));
      hybridBtn?.click();

      expect(toggleEditorLivePreview).not.toHaveBeenCalled();

      const submenu = document.querySelector('.markedit-hybrid-elements-dropdown');
      expect(submenu).not.toBeNull();
      const items = Array.from(submenu?.querySelectorAll<HTMLButtonElement>('.markedit-tools-dropdown-item') ?? []);
      expect(items).toHaveLength(8);

      const imagesItem = items.find(el => el.dataset.elementKey === 'images');
      expect(imagesItem?.getAttribute('aria-checked')).toBe('true');
      imagesItem?.click();

      expect(imagesItem?.getAttribute('aria-checked')).toBe('false');
      expect(setLivePreviewElementsMock).toHaveBeenCalledWith(expect.objectContaining({ images: false }));
      expect(invokeMock).toHaveBeenCalledWith('settings_update', {
        patch: { livePreviewElements: expect.objectContaining({ images: false }) },
      });

      document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      expect(document.querySelector('.markedit-hybrid-elements-dropdown')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
});
