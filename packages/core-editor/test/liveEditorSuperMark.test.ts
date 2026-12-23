/**
 * @jest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, test } from '@jest/globals';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { createLivePreviewExtension } from '../src/chrome/liveEditorPreview';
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
});
