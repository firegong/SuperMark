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
});
