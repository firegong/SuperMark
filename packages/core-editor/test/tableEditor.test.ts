import { describe, expect, test, beforeEach, afterEach } from '@jest/globals';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  displayWidth,
  findTableAtCursor,
  formatMarkdownTable,
  insertTableRowOnEnter,
  moveTableCell,
  mutateTable,
  setupTableToolbar,
} from '../src/modules/commands/tableCommands';
import {
  htmlTableToMarkdown,
  tsvToMarkdownTable,
} from '../src/modules/input/pasteTable';
import { setDocumentPath } from '../src/common/documentPath';

function createTableView(doc: string, cursorPos: number): EditorView {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursorPos),
    extensions: [markdown({ base: markdownLanguage })],
  });
  return new EditorView({ state, parent: host });
}

describe('Visual Table Editor & Clipboard Table Paste (M8.3)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    setDocumentPath('/repo/doc.md');
  });

  afterEach(() => {
    setDocumentPath(null);
    document.body.innerHTML = '';
  });

  test('computes East-Asian display width and aligns CJK and SuperMark merge tokens', () => {
    expect(displayWidth('abc')).toBe(3);
    expect(displayWidth('한글')).toBe(4);

    const formatted = formatMarkdownTable(
      [
        ['항목', 'Value', 'Note'],
        ['A', '100', '^^'],
        ['B', '<<', 'ok'],
      ],
      ['left', 'right', 'center'],
    );
    const lines = formatted.text.split('\n');
    expect(lines[1]).toBe('| :--- | ----: | :--: |');
    expect(lines[2]).toContain('^^');
    expect(lines[3]).toContain('<<');
  });

  test('navigates cells with Tab/Shift-Tab and appends row from last cell', () => {
    const view = createTableView('| A | B |\n| --- | --- |\n| 1 | 2 |', 2);
    expect(moveTableCell(view, 'next')).toBe(true);
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe('B');

    // Jump through remaining cells to append a new row
    expect(moveTableCell(view, 'next')).toBe(true);
    expect(moveTableCell(view, 'next')).toBe(true);
    expect(moveTableCell(view, 'next')).toBe(true);
    expect(view.state.doc.lines).toBe(4);

    // Shift-Tab moves back to previous cell
    expect(moveTableCell(view, 'prev')).toBe(true);
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe('2');
    view.destroy();
  });

  test('inserts row on Enter and mutates columns/rows/alignments cleanly', () => {
    const view = createTableView('| Col1 | Col2 |\n| --- | --- |\n| x | y |', 3);
    expect(insertTableRowOnEnter(view)).toBe(true);
    expect(view.state.doc.lines).toBe(4);

    expect(mutateTable(view, 'addColRight')).toBe(true);
    expect(findTableAtCursor(view.state)?.alignments.length).toBe(3);

    expect(mutateTable(view, 'alignRight')).toBe(true);
    expect(view.state.doc.line(2).text).toContain('---:');

    expect(mutateTable(view, 'deleteCol')).toBe(true);
    expect(findTableAtCursor(view.state)?.alignments.length).toBe(2);

    const toolbar = setupTableToolbar();
    expect(document.querySelector('.markedit-table-toolbar')).not.toBeNull();
    toolbar.dispose();
    view.destroy();
  });

  test('converts HTML table (with colspan) and TSV clipboard text into Markdown tables', () => {
    const html = '<table><tr><th>Name</th><th colspan="2">Scores</th></tr><tr><td>Kim</td><td>95</td><td>98</td></tr></table>';
    const mdFromHtml = htmlTableToMarkdown(html);
    expect(mdFromHtml).not.toBeNull();
    if (mdFromHtml !== null) {
      expect(mdFromHtml).toContain('| Name | Scores | <<  |');
      expect(mdFromHtml).toContain('| Kim  | 95     | 98  |');
    }

    const tsv = 'Item\tQty\tPrice\nApple\t3\t1200';
    const mdFromTsv = tsvToMarkdownTable(tsv);
    expect(mdFromTsv).not.toBeNull();
    if (mdFromTsv !== null) {
      expect(mdFromTsv).toContain('| Item  | Qty | Price |');
      expect(mdFromTsv).toContain('| Apple | 3   | 1200  |');
    }
  });
});
