import { describe, expect, test, beforeEach, afterEach, jest } from '@jest/globals';
import { EditorView } from '@codemirror/view';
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
});
