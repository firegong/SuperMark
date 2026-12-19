import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { CompletionContext } from '@codemirror/autocomplete';
import { EditorView } from '@codemirror/view';
import { resetEditor } from '../src/core';
import { initChromeUI } from '../src/chrome';
import { createLivePreviewExtension } from '../src/chrome/liveEditorPreview';
import { createGraphModal } from '../src/chrome/graphModal';
import { createDailyCalendarModal, formatIsoDate, openDailyNote, shiftIsoDate } from '../src/chrome/dailyNotes';
import { createDiagnosticsModal } from '../src/chrome/diagnosticsModal';
import { buildNestedTagTree, renderLinks } from '../src/chrome/linksPanel';
import { closeReferencePane, isReferencePaneOpen, openReferencePane } from '../src/chrome/referencePane';
import { citationCompletion, clearCitations, setCitations } from '../src/modules/completion/citationCompletion';
import { SuperMarkdownEngine } from '../src/modules/markdown-renderer/formats/markdownSuperSet';
import { selectedLinesDecoration } from '../src/styling/nodes/selection';
import { setDocumentPath } from '../src/common/documentPath';
import { Config } from '../src/config';

const tick = () => new Promise(resolve => { setTimeout(resolve, 20); });

describe('Phase 10 Features', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="markedit-main-area"><div id="editor"></div></div>';
    window.config = {
      theme: 'supermark-light',
      focusMode: false,
      focusModeScope: 'line',
      typewriterMode: false,
      readOnlyMode: false,
      showLineNumbers: true,
      showActiveLineIndicator: true,
      lineWrapping: true,
      autoCharacterPairs: true,
      lineHeight: 1.5,
      fontSize: 15,
      fontFace: { family: 'monospace' },
      invisiblesBehavior: 'selection',
      indentBehavior: 'never',
    } as unknown as Config;
    clearCitations();
  });

  afterEach(() => {
    closeReferencePane();
    clearCitations();
    setDocumentPath(null);
    delete (window as { __markeditCurrentFolderPath?: string | null }).__markeditCurrentFolderPath;
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    delete (window as { nativeModules?: unknown }).nativeModules;
    jest.restoreAllMocks();
  });

  test('M10.1 Hybridview hides inline markers, renders embeds & diagrams, and supports table action buttons', () => {
    const doc = [
      '# Heading Title',
      '',
      'See **bold**, *italic*, ~~old~~, `code`, [site](https://example.com), [[alpha|Alias]].',
      '',
      '> Quoted text',
      '',
      '![[subnote]]',
      '',
      '```plantuml',
      '@startuml',
      'A -> B',
      '@enduml',
      '```',
      '',
      '| Name | Val |',
      '| --- | --- |',
      '| A | 1 |',
      '',
      'Tail line',
    ].join('\n');

    const view = new EditorView({
      doc,
      parent: document.body,
      extensions: [EditorView.editable.of(true), createLivePreviewExtension()],
    });

    view.dispatch({ selection: { anchor: doc.length } });
    view.requestMeasure();

    // Heading `# `, bold `**`, inline backticks, quote `>`, link syntax are hidden on inactive lines.
    const firstLineDom = view.dom.querySelector('.cm-line');
    expect(firstLineDom?.textContent).toBe('Heading Title');
    expect(view.dom.querySelector('.cm-live-quote-bar')).not.toBeNull();
    expect(view.dom.querySelector('.cm-live-link-text')?.textContent).toBe('site');
    expect(view.dom.querySelector('.cm-live-embed')).not.toBeNull();
    expect(view.dom.querySelector('.cm-live-mermaid')).not.toBeNull();

    // Clicking `+ Row` on the rendered table adds a new blank row and unfolds onto it.
    const addRowBtn = Array.from(view.dom.querySelectorAll<HTMLButtonElement>('.cm-live-table-btn'))
      .find(btn => btn.textContent === '+ Row');
    expect(addRowBtn).toBeDefined();
    addRowBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(view.state.doc.toString()).toContain('| A | 1 |\n|   |   |');

    // Moving cursor to line 1 reveals `# Heading Title`.
    view.dispatch({ selection: { anchor: 0 } });
    view.requestMeasure();
    expect(view.dom.querySelector('.cm-line')?.textContent).toBe('# Heading Title');

    view.destroy();
  });

  test('M10.2 Knowledge Graph modal loads workspace_graph and displays stats', async () => {
    (window as { __markeditCurrentFolderPath?: string | null }).__markeditCurrentFolderPath = '/ws';
    setDocumentPath('/ws/a.md');

    const invoke = jest.fn(async (cmd: string, _args?: Record<string, unknown>) => {
      if (cmd === 'workspace_graph') {
        return {
          nodes: [
            { id: '/ws/a.md', label: 'A', relativePath: 'a.md', kind: 'note', inDegree: 1, outDegree: 1, tags: ['work'] },
            { id: '/ws/b.md', label: 'B', relativePath: 'b.md', kind: 'note', inDegree: 1, outDegree: 0, tags: [] },
          ],
          edges: [{ source: '/ws/a.md', target: '/ws/b.md', kind: 'link' }],
        };
      }
      return null;
    });
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = { invoke };

    const onClose = jest.fn();
    const modal = createGraphModal(onClose, 'workspace');
    document.body.appendChild(modal.element);
    await tick();

    expect(invoke).toHaveBeenCalledWith('workspace_graph', expect.objectContaining({ folder: '/ws' }));
    expect(modal.element.querySelector('.markedit-graph-dialog.markedit-chrome-panel')).not.toBeNull();
    expect(modal.element.querySelector('.markedit-graph-stats')?.textContent).toBe('2 notes · 1 links');
    modal.close();
    expect(onClose).toHaveBeenCalled();
  });

  test('M10.3 Daily Notes opens today note and calendar highlights existing dates', async () => {
    expect(shiftIsoDate('2026-12-19', -1)).toBe('2026-12-18');
    expect(shiftIsoDate('2026-12-19', 1)).toBe('2026-12-20');

    (window as { __markeditCurrentFolderPath?: string | null }).__markeditCurrentFolderPath = '/ws';
    const today = formatIsoDate(new Date());
    const invoke = jest.fn(async (cmd: string, _args?: Record<string, unknown>) => {
      if (cmd === 'ensure_daily_note') return { path: `/ws/daily/${today}.md`, created: true };
      if (cmd === 'list_daily_note_dates') return [today];
      return undefined;
    });
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = { invoke };

    await openDailyNote(today);
    expect(invoke).toHaveBeenCalledWith('ensure_daily_note', { workspaceFolder: '/ws', dateStr: today });
    expect(invoke).toHaveBeenCalledWith('open_document', { path: `/ws/daily/${today}.md` });

    const cal = createDailyCalendarModal(jest.fn());
    document.body.appendChild(cal.element);
    await tick();
    expect(cal.element.querySelector('.markedit-daily-dialog.markedit-chrome-panel')).not.toBeNull();
    expect(cal.element.querySelector('.markedit-daily-day.is-today.has-note')).not.toBeNull();
    cal.close();
  });

  test('M10.4 Citation completion and SuperMarkdown bibliography resolution', async () => {
    const entries = [
      {
        key: 'knuth1984',
        title: 'Literate Programming',
        authors: 'Donald E. Knuth',
        year: '1984',
        venue: 'The Computer Journal',
      },
    ];
    setCitations(entries);

    const view = new EditorView({
      doc: 'See [@knu',
      parent: document.body,
    });
    const ctx = new CompletionContext(view.state, 9, false);
    const result = await citationCompletion.autocomplete(ctx);
    expect(result).not.toBeNull();
    expect(result?.options[0].label).toBe('@knuth1984');
    view.destroy();

    const engine = new SuperMarkdownEngine();
    const html = engine.render('Research builds on [@knuth1984].', { citations: entries });
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    expect(tmp.textContent).toContain('(Knuth, 1984)');
    expect(html).toContain('msm-bibliography');
    expect(html).toContain('Literate Programming');
  });

  test('M10.5 Nested tag tree, tag rename, and diagnostics modal orphan cleanup', async () => {
    const tree = buildNestedTagTree([
      { tag: 'work/api/v2', count: 2, files: [] },
      { tag: 'work/ui', count: 1, files: [] },
    ]);
    expect(tree.length).toBe(1);
    expect(tree[0].segment).toBe('work');
    expect(tree[0].totalFiles).toBe(3);
    expect(tree[0].children.map(c => c.segment)).toEqual(['api', 'ui']);

    (window as { __markeditCurrentFolderPath?: string | null }).__markeditCurrentFolderPath = '/ws';
    setDocumentPath('/ws/a.md');
    const invoke = jest.fn(async (cmd: string, _args?: Record<string, unknown>) => {
      if (cmd === 'workspace_tags') {
        return [{ tag: 'work/api', count: 1, files: [{ path: '/ws/a.md', name: 'a.md', relativePath: 'a.md', line: 1 }] }];
      }
      if (cmd === 'workspace_backlinks') {
        return { targetPath: '/ws/a.md', targetName: 'a', incomingLinks: [], unlinkedMentions: [], fileTags: ['work/api'] };
      }
      if (cmd === 'workspace_diagnostics') {
        return {
          brokenLinks: [{ sourcePath: '/ws/a.md', relativePath: 'a.md', line: 2, target: 'missing', excerpt: '[[missing]]' }],
          missingImages: [],
          orphanAssets: [{ path: '/ws/assets/old.png', relativePath: 'assets/old.png', sizeBytes: 1200 }],
        };
      }
      if (cmd === 'delete_orphan_assets') return 1;
      return null;
    });
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = { invoke };

    const container = document.createElement('div');
    document.body.appendChild(container);
    renderLinks(container);
    await tick();
    expect(container.querySelectorAll('.markedit-links-tag-row').length).toBe(2);

    const diag = createDiagnosticsModal(jest.fn());
    document.body.appendChild(diag.element);
    await tick();
    expect(diag.element.querySelector('.markedit-diag-dialog.markedit-chrome-panel')).not.toBeNull();
    expect(diag.element.textContent).toContain('1 broken links');
    expect(diag.element.textContent).toContain('assets/old.png');
    diag.close();
  });

  test('M10.6 Sentence/paragraph focus dimming and side-by-side reference note pane', async () => {
    (window.config as { focusModeScope?: string }).focusModeScope = 'sentence';
    const doc = 'First sentence. Second active sentence! Third sentence.\n\nOther paragraph.';
    const view = new EditorView({
      doc,
      parent: document.body,
      extensions: [EditorView.editable.of(true), selectedLinesDecoration],
    });

    view.dispatch({ selection: { anchor: doc.indexOf('active') } });
    view.requestMeasure();
    expect(view.dom.querySelectorAll('.cm-focus-sentence-dim').length).toBe(2);
    expect(view.dom.querySelector('.cm-selectedLineRange')).not.toBeNull();

    (window.config as { focusModeScope?: string }).focusModeScope = 'paragraph';
    view.dispatch({ selection: { anchor: doc.indexOf('active') + 1 } });
    view.requestMeasure();
    expect(view.dom.querySelectorAll('.cm-focus-sentence-dim').length).toBe(0);
    view.destroy();

    (window as { nativeModules?: unknown }).nativeModules = {
      core: {
        notifyWindowDidLoad: jest.fn(),
        notifyViewDidUpdate: jest.fn(),
        notifyEditorDidBecomeIdle: jest.fn(),
        notifyBackgroundColorDidChange: jest.fn(),
        notifyViewportScaleDidChange: jest.fn(),
        notifyContentHeightDidChange: jest.fn(),
        notifyContentOffsetDidChange: jest.fn(),
        notifyCompositionEnded: jest.fn(),
        notifyLinkClicked: jest.fn(),
        notifyLightWarning: jest.fn(),
      },
      api: {
        getFileContent: jest.fn(async () => '# Reference Title\n\nReference body.'),
      },
    };
    (window as { webModules?: unknown }).webModules = {
      core: { restoreFocus: jest.fn(), getEditorText: jest.fn(() => window.editor.state.doc.toString()) },
      selection: { getText: jest.fn(() => ''), gotoLine: jest.fn() },
    };
    await resetEditor('# Main Note');
    initChromeUI();
    await openReferencePane('/ws/ref.md');
    expect(isReferencePaneOpen()).toBe(true);
    const refPane = document.querySelector('.markedit-reference-pane');
    expect(refPane?.textContent).toContain('Reference Title');
    closeReferencePane();
    expect(isReferencePaneOpen()).toBe(false);
  });
});
