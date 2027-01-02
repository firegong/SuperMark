/**
 * @jest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import fs from 'node:fs';
import path from 'node:path';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  DEFAULT_LIVE_PREVIEW_ELEMENTS,
  createLivePreviewExtension,
  livePreviewExtension,
  setEditorLivePreview,
  setLivePreviewElements,
} from '../src/chrome/liveEditorPreview';
import { setMarkdownPreviewMode } from '../src/chrome/markdownPreview';
import { initChromeUI } from '../src/chrome';
import { setDocumentPath } from '../src/common/documentPath';
import { setMarkdownSyntaxStandard } from '../src/modules/markdown-renderer';

function mountHybridView(doc: string, selectionAnchor?: number): { view: EditorView; host: HTMLDivElement } {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: selectionAnchor === undefined ? undefined : { anchor: selectionAnchor },
      extensions: [EditorView.editable.of(true), createLivePreviewExtension()],
    }),
    parent: host,
  });
  return { view, host };
}

describe('Hybrid View SuperMark Specification Alignment', () => {
  beforeEach(() => {
    setMarkdownSyntaxStandard('extended');
    (window as unknown as { config: Record<string, unknown> }).config = {
      livePreview: true,
    };
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  test('renders SuperMark merged table cells (^, <, >), multi-row headers, captions, and checkboxes', () => {
    const doc = [
      'Intro line',
      '',
      '| Group | < | Status |',
      '| Item | Detail | ^ |',
      '| --- | --- | :---: |',
      '| Alpha | First | [x] |',
      '| ^ | Second | [/] |',
      '[Table: Feature Matrix] [#tbl:matrix]',
      '',
      'Outro line',
    ].join('\n');

    // Place cursor on last line so the entire table is rendered as a Hybrid View widget.
    const { view } = mountHybridView(doc, doc.length);

    const table = view.dom.querySelector<HTMLTableElement>('table.cm-live-table');
    expect(table).not.toBeNull();
    expect(table?.classList.contains('markedit-preview-table')).toBe(true);

    // Header cell merges: `Group | <` -> colspan="2", `Status` + `^` -> rowspan="2"
    const groupHeader = Array.from(table?.querySelectorAll('thead th') ?? []).find(th => th.textContent.includes('Group'));
    expect(groupHeader?.getAttribute('colspan')).toBe('2');

    const statusHeader = Array.from(table?.querySelectorAll('thead th') ?? []).find(th => th.textContent.includes('Status'));
    expect(statusHeader?.getAttribute('rowspan')).toBe('2');

    // Body vertical cell merge: `Alpha` + `^` -> rowspan="2"
    const alphaCell = Array.from(table?.querySelectorAll('tbody td') ?? []).find(td => td.textContent.includes('Alpha'));
    expect(alphaCell?.getAttribute('rowspan')).toBe('2');

    // SuperMark checkboxes inside table cells
    expect(table?.querySelector('.msm-checkbox.is-done')).not.toBeNull();
    expect(table?.querySelector('.msm-checkbox.is-doing')).not.toBeNull();

    // SuperMark table caption
    const caption = table?.querySelector('caption.msm-caption');
    expect(caption?.textContent).toContain('Feature Matrix');

    view.destroy();
  });

  test('renders SuperMark callouts (> [!NOTE] Frequently Asked Question) cleanly without > | leakage', () => {
    const doc = [
      'Top paragraph',
      '',
      '> [!NOTE] Frequently Asked Question',
      '> How does SuperMark render callouts?',
      '> It supports **rich** inline syntax and multi-line content.',
      '',
      'Bottom paragraph',
    ].join('\n');

    const { view } = mountHybridView(doc, doc.length);

    const calloutBlock = view.dom.querySelector('.cm-live-callout-block');
    expect(calloutBlock).not.toBeNull();

    const alert = calloutBlock?.querySelector('.markedit-preview-alert.msm-callout.is-note');
    expect(alert).not.toBeNull();
    expect(alert?.querySelector('.markedit-preview-alert-title')?.textContent).toContain('Frequently Asked Question');
    expect(alert?.querySelector('.markedit-preview-alert-content')?.textContent).toContain('How does SuperMark render callouts?');
    expect(alert?.querySelector('.markedit-preview-alert-content strong')?.textContent).toBe('rich');

    // No raw `>` prefix or blockquote bar should leak for a callout
    expect(view.dom.querySelector('.cm-live-quote-bar')).toBeNull();
    const calloutText = calloutBlock?.textContent ?? '';
    expect(calloutText).not.toContain('[!NOTE]');
    expect(calloutText.trim().startsWith('>')).toBe(false);

    view.destroy();
  });

  test('renders collapsible callouts (> [!FAQ]-) and fenced div tabsets (::: {.tabset})', () => {
    const doc = [
      'Start',
      '',
      '> [!FAQ]- Can I collapse this?',
      '> Yes, just like SuperMark Preview.',
      '',
      ':::: {.tabset}',
      '::: {.tab title="macOS"}',
      'Install via DMG.',
      ':::',
      '::: {.tab title="Windows"}',
      'Install via NSIS.',
      ':::',
      '::::',
      '',
      'End',
    ].join('\n');

    const { view } = mountHybridView(doc, doc.length);

    const details = view.dom.querySelector<HTMLDetailsElement>('.cm-live-callout-block details.msm-callout');
    expect(details).not.toBeNull();
    expect(details?.open).toBe(false);
    expect(details?.querySelector('summary')?.textContent).toContain('Can I collapse this?');

    const tabset = view.dom.querySelector('.cm-live-div-block .msm-tabset');
    expect(tabset).not.toBeNull();
    const tabButtons = Array.from(tabset?.querySelectorAll<HTMLButtonElement>('.msm-tab-button') ?? []);
    expect(tabButtons.map(b => b.textContent)).toEqual(['macOS', 'Windows']);

    // Clicking the second tab switches active panel inside Hybrid View
    tabButtons[1].click();
    expect(tabButtons[1].classList.contains('is-active')).toBe(true);
    const panels = Array.from(tabset?.querySelectorAll('.msm-tab-panel') ?? []);
    expect(panels[1]?.classList.contains('is-active')).toBe(true);

    view.destroy();
  });

  test('renders SuperMark grid tables (+---+), extended tasks, and ==highlight== inline markers', () => {
    const doc = [
      'First line',
      '',
      '+-------+-------+',
      '| Col A | Col B |',
      '+=======+=======+',
      '| Val 1 | Val 2 |',
      '+-------+-------+',
      '',
      '- [/] In progress task',
      'Mark ==important== and H~2~O with x^2^',
      '',
      'Last line',
    ].join('\n');

    const { view } = mountHybridView(doc, doc.length);

    const gridTable = view.dom.querySelector('table.cm-live-table.msm-grid-table');
    expect(gridTable).not.toBeNull();
    expect(gridTable?.textContent).toContain('Val 1');

    expect(view.dom.querySelector('.cm-live-checkbox-ext.is-doing')).not.toBeNull();
    expect(view.dom.querySelector('.cm-live-highlight')?.textContent).toBe('important');
    expect(view.dom.querySelector('.cm-live-sub')?.textContent).toBe('2');
    expect(view.dom.querySelector('.cm-live-sup')?.textContent).toBe('2');

    view.destroy();
  });

  test('standalone image unfolds editable Markdown source above a live preview without collapsing', () => {
    const imageLine = '![Architecture](images/arch.png)';
    const doc = ['Intro line', imageLine, 'Outro line'].join('\n');
    const { view } = mountHybridView(doc, 0);

    // Inactive: replaced by collapsed image widget with dragging disabled.
    const collapsed = view.dom.querySelector<HTMLElement>('.cm-live-image-wrap');
    expect(collapsed).not.toBeNull();
    expect(collapsed?.classList.contains('is-active-preview')).toBe(false);
    expect(collapsed?.querySelector('img')?.draggable).toBe(false);

    // Click image widget -> places caret inside the image URL and keeps live preview below source line.
    collapsed?.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true }));
    const imageLineObj = view.state.doc.line(2);
    expect(view.state.selection.main.head).toBe(imageLineObj.from + '![Architecture]('.length);
    expect(view.dom.textContent).toContain(imageLine);
    const activePreview = view.dom.querySelector<HTMLElement>('.cm-live-image-wrap.is-active-preview');
    expect(activePreview).not.toBeNull();

    // Moving cursor to an arbitrary character inside the image line keeps source editable.
    view.dispatch({ selection: { anchor: imageLineObj.from + 4 } });
    expect(view.state.selection.main.head).toBe(imageLineObj.from + 4);
    expect(view.dom.querySelector('.cm-live-image-wrap.is-active-preview')).not.toBeNull();

    // Moving cursor away folds back into the single collapsed widget.
    view.dispatch({ selection: { anchor: doc.length } });
    expect(view.dom.querySelector('.cm-live-image-wrap.is-active-preview')).toBeNull();
    expect(view.dom.querySelector('.cm-live-image-wrap')).not.toBeNull();

    view.destroy();
  });

  test('pointer-lock keeps inactive link line collapsed during mousedown and unfolds on mouseup', () => {
    const doc = ['Top line', 'Check [diagram](https://example.com/very/long/path.png) end'].join('\n');
    const { view } = mountHybridView(doc, 0);

    // Before click, line 2's Markdown link syntax is hidden.
    expect(view.dom.querySelectorAll('.cm-live-link-text').length).toBe(1);

    // Simulate mousedown on line 2 while line 1 was active -> pointer-lock keeps line 2 collapsed mid-click.
    view.contentDOM.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true }));
    const line2 = view.state.doc.line(2);
    view.dispatch({ selection: { anchor: line2.from + 10 } });
    expect(view.dom.querySelectorAll('.cm-live-link-text').length).toBe(1);

    // Releasing mouse button immediately unfolds the active line around the exact caret position.
    window.dispatchEvent(new MouseEvent('mouseup', { button: 0, bubbles: true }));
    expect(view.state.selection.main.head).toBe(line2.from + 10);
    expect(view.dom.querySelectorAll('.cm-live-link-text').length).toBe(0);

    view.destroy();
  });

  test('ArrowDown from above a standalone image enters and unfolds the image line', () => {
    const doc = ['Line above', '![Diagram](images/diag.png)', 'Line below'].join('\n');
    const { view } = mountHybridView(doc, 0);
    expect(view.dom.querySelector('.cm-live-image-wrap.is-active-preview')).toBeNull();

    // Dispatch a real ArrowDown key event via CodeMirror's keymap.
    view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    const line2 = view.state.doc.line(2);
    expect(view.state.selection.main.head).toBeGreaterThanOrEqual(line2.from);
    expect(view.state.selection.main.head).toBeLessThanOrEqual(line2.to);
    expect(view.dom.querySelector('.cm-live-image-wrap.is-active-preview')).not.toBeNull();

    view.destroy();
  });

  test('setEditorLivePreview always re-syncs active editor compartment even when config flag matches', () => {
    setDocumentPath('/tmp/doc.md');
    (window as unknown as { config: Record<string, unknown> }).config = { livePreview: false };
    const host = document.createElement('div');
    document.body.appendChild(host);
    const doc = ['Top', '', '| A | B |', '| - | - |', '| 1 | 2 |', '', 'Bottom'].join('\n');
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: doc.length },
        extensions: [EditorView.editable.of(true), livePreviewExtension()],
      }),
      parent: host,
    });
    (window as unknown as { editor: EditorView }).editor = view;

    expect(view.dom.querySelector('table.cm-live-table')).toBeNull();
    // Simulate stale config flag already true while compartment is still empty
    (window as unknown as { config: Record<string, unknown> }).config.livePreview = true;
    setEditorLivePreview(true);
    expect(view.dom.querySelector('table.cm-live-table')).not.toBeNull();

    view.destroy();
    delete (window as unknown as { editor?: EditorView }).editor;
    setDocumentPath(null);
  });

  test('ImageWidget clears fallback and restores image visibility on load recovery', () => {
    setDocumentPath('/tmp/doc.md');
    const doc = ['Line above', '![Diagram](images/diag.png)', 'Line below'].join('\n');
    const { view } = mountHybridView(doc, 0);

    const img = view.dom.querySelector<HTMLImageElement>('.cm-live-image-wrap img');
    expect(img).not.toBeNull();
    img?.dispatchEvent(new Event('error'));
    expect(img?.style.display).toBe('none');
    expect(view.dom.querySelector('.cm-live-image-fallback')).not.toBeNull();

    img?.dispatchEvent(new Event('load'));
    expect(img?.style.display).toBe('');
    expect(view.dom.querySelector('.cm-live-image-fallback')).toBeNull();

    view.destroy();
    setDocumentPath(null);
  });

  test('pointer-lock releases on pointerup, visibilitychange, and keyboard selection', () => {
    const doc = ['Top line', 'Check [diagram](https://example.com/path.png) end'].join('\n');
    const { view } = mountHybridView(doc, 0);

    // 1. Release on pointerup
    view.contentDOM.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true }));
    const line2 = view.state.doc.line(2);
    view.dispatch({ selection: { anchor: line2.from + 8 } });
    expect(view.dom.querySelectorAll('.cm-live-link-text').length).toBe(1);
    window.dispatchEvent(new Event('pointerup'));
    expect(view.dom.querySelectorAll('.cm-live-link-text').length).toBe(0);

    // 2. Release on visibilitychange
    view.dispatch({ selection: { anchor: 0 } });
    view.contentDOM.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true }));
    view.dispatch({ selection: { anchor: line2.from + 8 } });
    expect(view.dom.querySelectorAll('.cm-live-link-text').length).toBe(1);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(view.dom.querySelectorAll('.cm-live-link-text').length).toBe(0);

    // 3. Release on keyboard selection transaction
    view.dispatch({ selection: { anchor: 0 } });
    view.contentDOM.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true }));
    view.dispatch({ selection: { anchor: line2.from + 8 }, userEvent: 'select.keyboard' });
    expect(view.dom.querySelectorAll('.cm-live-link-text').length).toBe(0);

    view.destroy();
  });

  test('toggleEditorLivePreview switches out of preview mode and keeps Hybrid View active on mode transitions', () => {
    document.body.innerHTML = '';
    const editorDiv = document.createElement('div');
    editorDiv.id = 'editor';
    document.body.appendChild(editorDiv);
    setDocumentPath('/tmp/doc.md');
    (window as unknown as { config: Record<string, unknown> }).config = { livePreview: false };
    (window as unknown as { webModules: unknown }).webModules = {
      core: { getEditorText: () => '', restoreFocus: () => undefined },
      selection: { getText: () => '' },
      search: { setState: () => undefined },
      toc: { getTableOfContents: () => [] },
    };
    const doc = ['Top', '', '| A | B |', '| - | - |', '| 1 | 2 |', '', 'Bottom'].join('\n');
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: doc.length },
        extensions: [EditorView.editable.of(true), livePreviewExtension()],
      }),
      parent: editorDiv,
    });
    (window as unknown as { editor: EditorView }).editor = view;

    initChromeUI();
    setMarkdownPreviewMode('preview');
    expect(document.body.classList.contains('markedit-mode-preview')).toBe(true);

    // Toggle Hybrid View ON while in preview mode -> exits preview to editor with Hybrid active
    window.chromeUI?.toggleEditorLivePreview();
    expect(document.body.classList.contains('markedit-mode-preview')).toBe(false);
    expect(document.body.classList.contains('markedit-mode-hybrid')).toBe(true);
    expect(view.dom.querySelector('table.cm-live-table')).not.toBeNull();

    // Switching split -> editor and preview -> editor keeps Hybrid View active
    setMarkdownPreviewMode('split');
    expect(view.dom.querySelector('table.cm-live-table')).toBeNull();
    setMarkdownPreviewMode('editor');
    expect(document.body.classList.contains('markedit-mode-hybrid')).toBe(true);
    expect(view.dom.querySelector('table.cm-live-table')).not.toBeNull();

    setMarkdownPreviewMode('preview');
    setMarkdownPreviewMode('editor');
    expect(document.body.classList.contains('markedit-mode-hybrid')).toBe(true);
    expect(view.dom.querySelector('table.cm-live-table')).not.toBeNull();

    view.destroy();
    delete (window as unknown as { editor?: EditorView }).editor;
    setDocumentPath(null);
  });

  test('skips redundant live preview dispatches when settings sync repeats the active state', () => {
    document.body.innerHTML = '';
    const editorDiv = document.createElement('div');
    editorDiv.id = 'editor';
    document.body.appendChild(editorDiv);
    setDocumentPath('/tmp/sync.md');
    setMarkdownPreviewMode('editor');
    (window as unknown as { config: Record<string, unknown> }).config = {
      livePreview: true,
      livePreviewElements: { ...DEFAULT_LIVE_PREVIEW_ELEMENTS },
    };
    const doc = ['Top', '', '| A | B |', '| - | - |', '| 1 | 2 |', '', 'Bottom'].join('\n');
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: doc.length },
        extensions: [EditorView.editable.of(true), livePreviewExtension()],
      }),
      parent: editorDiv,
    });
    (window as unknown as { editor: EditorView }).editor = view;
    const dispatchSpy = jest.spyOn(view, 'dispatch');

    // Sync initial state matching the already-active compartment & elements
    expect(setEditorLivePreview(true)).toBe(false);
    expect(setLivePreviewElements({ ...DEFAULT_LIVE_PREVIEW_ELEMENTS })).toBe(false);
    expect(dispatchSpy).not.toHaveBeenCalled();

    // Simulate Rust build_live_sync_js mutating window.config in place with identical values
    Object.assign(window.config, {
      livePreview: true,
      livePreviewElements: { ...DEFAULT_LIVE_PREVIEW_ELEMENTS },
    });
    expect(setEditorLivePreview(true)).toBe(false);
    expect(setLivePreviewElements({ ...DEFAULT_LIVE_PREVIEW_ELEMENTS })).toBe(false);
    expect(dispatchSpy).not.toHaveBeenCalled();

    // Changing an element flag DOES reconfigure
    expect(setLivePreviewElements({ ...DEFAULT_LIVE_PREVIEW_ELEMENTS, tables: false })).toBe(true);
    expect(dispatchSpy).toHaveBeenCalledTimes(1);
    dispatchSpy.mockClear();

    // Turning livePreview off DOES reconfigure and returns true
    expect(setEditorLivePreview(false)).toBe(true);
    expect(dispatchSpy).toHaveBeenCalledTimes(1);
    dispatchSpy.mockClear();

    // Repeating off does NOT reconfigure
    expect(setEditorLivePreview(false)).toBe(false);
    expect(setLivePreviewElements({ ...DEFAULT_LIVE_PREVIEW_ELEMENTS, tables: false })).toBe(false);
    expect(dispatchSpy).not.toHaveBeenCalled();

    dispatchSpy.mockRestore();
    view.destroy();
    delete (window as unknown as { editor?: EditorView }).editor;
    setDocumentPath(null);
  });

  test('does not throw when window.editor is still the DOM div before resetEditor', () => {
    document.body.innerHTML = '';
    const editorDiv = document.createElement('div');
    editorDiv.id = 'editor';
    document.body.appendChild(editorDiv);
    setDocumentPath(null);
    (window as unknown as { editor: unknown }).editor = editorDiv;
    (window as unknown as { config: Record<string, unknown> }).config = {
      livePreview: false,
      livePreviewElements: { ...DEFAULT_LIVE_PREVIEW_ELEMENTS },
    };

    expect(() => setEditorLivePreview(true)).not.toThrow();
    expect(() => setLivePreviewElements({ tables: false })).not.toThrow();
    expect(() => setEditorLivePreview(false)).not.toThrow();

    delete (window as unknown as { editor?: unknown }).editor;
  });

  test('applies cm-md-italic, cm-md-bold, and cm-md-strikethrough marks directly and requests measure on image settle', () => {
    const doc = [
      'Cursor line',
      '*수심 숫자는 보기일 뿐이며, 점선은 현장에서 확인할 가설이다.*',
      '[^1]: Reference with *Micropterus salmoides*, **bold**, and ~~strike~~.',
      '![Diagram](diagram.png)',
    ].join('\n');

    const { view } = mountHybridView(doc, 0);
    const measureSpy = jest.spyOn(view, 'requestMeasure');

    const italicTexts = Array.from(view.dom.querySelectorAll('.cm-md-italic')).map(el => el.textContent);
    expect(italicTexts).toContain('수심 숫자는 보기일 뿐이며, 점선은 현장에서 확인할 가설이다.');
    expect(italicTexts).toContain('Micropterus salmoides');
    expect(view.dom.querySelector('.cm-md-bold')?.textContent).toBe('bold');
    expect(view.dom.querySelector('.cm-md-strikethrough')?.textContent).toBe('strike');

    const img = view.dom.querySelector<HTMLImageElement>('.cm-live-image-wrap img');
    expect(img).not.toBeNull();
    img?.dispatchEvent(new Event('load'));
    expect(measureSpy).toHaveBeenCalled();

    measureSpy.mockRestore();
    view.destroy();
  });

  test('Hybrid View block widgets avoid vertical CSS margin drift and give image hover outline left clearance', () => {
    const chromeCss = fs.readFileSync(path.resolve(__dirname, '../src/chrome/index.css'), 'utf8');
    const rootCss = fs.readFileSync(path.resolve(__dirname, '../index.css'), 'utf8');

    expect(rootCss).toContain('.cm-md-italic {\n  font-style: italic;\n}');
    expect(chromeCss).toContain('.cm-live-image-wrap {\n  display: block;\n  width: 100%;\n  box-sizing: border-box;\n  margin: 0;\n  padding: 6px 3px;');
    expect(chromeCss).toContain('.cm-live-table-wrap {\n  position: relative;\n  margin: 0;\n  padding: 6px 3px;');
    expect(chromeCss).toContain('.cm-live-callout-block,\n.cm-live-div-block {\n  margin: 0;\n  padding: 6px 0;\n}');
  });
});
