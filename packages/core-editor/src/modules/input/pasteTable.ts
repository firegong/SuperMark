import { syntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { isMarkdownFilePath } from '../../common/documentKind';
import { getDocumentPath } from '../../common/documentPath';
import { formatMarkdownTable } from '../commands/tableCommands';
import { scrollCaretToVisible } from '../selection';

let rawPasteRequestedUntil = 0;

export function markShiftPasteBypassWindow(): void {
  rawPasteRequestedUntil = Date.now() + 250;
}

export function isShiftPasteBypassActive(): boolean {
  if (Date.now() <= rawPasteRequestedUntil) {
    rawPasteRequestedUntil = 0;
    return true;
  }
  return false;
}

function escapeCellContent(text: string): string {
  return text
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\|/g, '\\|');
}

export function htmlTableToMarkdown(html: string): string | null {
  if (!/<table\b/i.test(html)) {
    return null;
  }
  if (typeof DOMParser === 'undefined') {
    return null;
  }

  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const tableEl = parsed.querySelector('table');
  if (tableEl === null) {
    return null;
  }

  const trList = Array.from(tableEl.querySelectorAll('tr'));
  if (trList.length === 0) {
    return null;
  }

  const rows: string[][] = [];
  for (const tr of trList) {
    const cellEls = Array.from(tr.children).filter(
      el => el.tagName === 'TH' || el.tagName === 'TD',
    );
    if (cellEls.length === 0) {
      continue;
    }
    const row: string[] = [];
    for (const cellEl of cellEls) {
      const value = escapeCellContent(cellEl.textContent);
      const spanAttr = parseInt(cellEl.getAttribute('colspan') ?? '1', 10);
      const span = Number.isFinite(spanAttr) && spanAttr > 1 ? Math.min(spanAttr, 16) : 1;
      row.push(value);
      for (let extra = 1; extra < span; extra++) {
        row.push('<<');
      }
    }
    rows.push(row);
  }

  if (rows.length < 1) {
    return null;
  }
  if (rows.length === 1) {
    rows.push(rows[0].map(() => ''));
  }

  return formatMarkdownTable(rows).text;
}

export function tsvToMarkdownTable(text: string): string | null {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trimEnd();
  if (!normalized.includes('\t')) {
    return null;
  }

  const rawLines = normalized.split('\n');
  if (rawLines.length < 2) {
    return null;
  }

  const rows: string[][] = [];
  let maxCols = 0;
  let linesWithTabs = 0;

  for (const line of rawLines) {
    if (line.includes('\t')) {
      linesWithTabs += 1;
    }
    const cols = line.split('\t').map(cell => escapeCellContent(cell));
    maxCols = Math.max(maxCols, cols.length);
    rows.push(cols);
  }

  if (maxCols < 2 || linesWithTabs < 2) {
    return null;
  }

  return formatMarkdownTable(rows).text;
}

function isInsideCodeContext(state: EditorState, pos: number): boolean {
  let node: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(state).resolveInner(pos, -1);
  while (node !== null) {
    if (node.name === 'FencedCode' || node.name === 'CodeBlock' || node.name === 'InlineCode') {
      return true;
    }
    node = node.parent;
  }
  return false;
}

export function extractMarkdownTableFromClipboard(dataTransfer: DataTransfer | null | undefined): string | null {
  if (dataTransfer === null || dataTransfer === undefined) {
    return null;
  }

  // If image binary files are attached (e.g. Excel copying a range also puts bitmap in clipboard
  // OR screenshot paste), prefer HTML table if present, otherwise don't intercept image files.
  const html = dataTransfer.getData('text/html');
  if (html.length > 0) {
    const fromHtml = htmlTableToMarkdown(html);
    if (fromHtml !== null) {
      return fromHtml;
    }
  }

  const plain = dataTransfer.getData('text/plain');
  if (plain.length > 0) {
    return tsvToMarkdownTable(plain);
  }

  return null;
}

export const pasteTableHandler = EditorView.domEventHandlers({
  keydown(event) {
    if (event.shiftKey && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v') {
      markShiftPasteBypassWindow();
    }
    return false;
  },
  paste(event, view) {
    if (view.state.readOnly) {
      return false;
    }
    if (isShiftPasteBypassActive()) {
      return false;
    }
    if (!isMarkdownFilePath(getDocumentPath())) {
      return false;
    }

    const pos = view.state.selection.main.from;
    if (isInsideCodeContext(view.state, pos)) {
      return false;
    }

    const markdown = extractMarkdownTableFromClipboard(event.clipboardData);
    if (markdown === null) {
      return false;
    }

    event.preventDefault();
    const sel = view.state.selection.main;
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: markdown },
      selection: EditorSelection.cursor(sel.from + markdown.length),
      userEvent: 'input.paste',
    });
    scrollCaretToVisible();
    return true;
  },
});
