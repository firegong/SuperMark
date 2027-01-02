import { syntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState, Prec, SelectionRange } from '@codemirror/state';
import { EditorView, KeyBinding, keymap } from '@codemirror/view';
import { isMarkdownFilePath } from '../../common/documentKind';
import { getDocumentPath } from '../../common/documentPath';
import { isComposing } from '../../common/store';
import { hasTooltipCompletion } from '../completion';
import { t } from '../../chrome/i18n';

export type TableAlignment = 'left' | 'center' | 'right' | 'none';

export interface ParsedTableContext {
  startLine: number;
  endLine: number;
  separatorIndex: number;
  from: number;
  to: number;
  rows: string[][];
  alignments: TableAlignment[];
  currentRow: number;
  currentCol: number;
}

const FULLWIDTH_OR_CJK_REGEX = /[\u1100-\u11FF\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF01-\uFF60\uFFE0-\uFFE6]/;
const COMBINING_MARK_REGEX = /\p{M}/u;

export function displayWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    if (COMBINING_MARK_REGEX.test(ch)) {
      continue;
    }
    width += FULLWIDTH_OR_CJK_REGEX.test(ch) ? 2 : 1;
  }
  return width;
}

function padCellText(text: string, targetWidth: number, alignment: TableAlignment): string {
  const w = displayWidth(text);
  const diff = Math.max(0, targetWidth - w);
  if (diff === 0) {
    return text;
  }
  if (alignment === 'right') {
    return ' '.repeat(diff) + text;
  }
  if (alignment === 'center') {
    const left = Math.floor(diff / 2);
    const right = diff - left;
    return ' '.repeat(left) + text + ' '.repeat(right);
  }
  return text + ' '.repeat(diff);
}

export function splitPipeRow(lineText: string): string[] {
  const trimmed = lineText.trim();
  let start = 0;
  let end = trimmed.length;
  if (trimmed.startsWith('|')) {
    start += 1;
  }
  if (end > start && trimmed.endsWith('|') && !trimmed.endsWith('\\|')) {
    end -= 1;
  }
  const inner = trimmed.slice(start, end);
  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '\\' && i + 1 < inner.length && inner[i + 1] === '|') {
      current += '\\|';
      i += 1;
      continue;
    }
    if (ch === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

export function isDelimiterRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every(cell => /^:?-{1,}:?$/.test(cell.trim()));
}

export function parseTableAlignments(delimiterCells: string[]): TableAlignment[] {
  return delimiterCells.map(cell => {
    const t = cell.trim();
    const left = t.startsWith(':');
    const right = t.endsWith(':');
    if (left && right) return 'center';
    if (left) return 'left';
    if (right) return 'right';
    return 'none';
  });
}

function formatDelimiterCell(width: number, alignment: TableAlignment): string {
  const target = Math.max(3, width);
  if (alignment === 'center') {
    return `:${'-'.repeat(Math.max(1, target - 2))}:`;
  }
  if (alignment === 'left') {
    return `:${'-'.repeat(Math.max(2, target - 1))}`;
  }
  if (alignment === 'right') {
    return `${'-'.repeat(Math.max(2, target - 1))}:`;
  }
  return '-'.repeat(target);
}

export function formatMarkdownTable(rawRows: string[][], rawAlignments?: TableAlignment[]): {
  text: string;
  normalizedRows: string[][];
  alignments: TableAlignment[];
} {
  const colCount = Math.max(
    1,
    rawAlignments?.length ?? 0,
    ...rawRows.map(r => r.length),
  );
  const alignments: TableAlignment[] = Array.from({ length: colCount }, (_, i) => rawAlignments?.[i] ?? 'none');
  const normalizedRows = rawRows.map(row =>
    Array.from({ length: colCount }, (_, i) => (row[i] ?? '').trim()),
  );

  const colWidths = Array.from({ length: colCount }, () => 3);
  for (const row of normalizedRows) {
    for (let c = 0; c < colCount; c++) {
      colWidths[c] = Math.max(colWidths[c], displayWidth(row[c]));
    }
  }

  const lines: string[] = [];
  const header = normalizedRows[0] ?? Array.from({ length: colCount }, () => '');
  lines.push(`| ${header.map((cell, c) => padCellText(cell, colWidths[c], alignments[c])).join(' | ')} |`);
  lines.push(`| ${alignments.map((align, c) => formatDelimiterCell(colWidths[c], align)).join(' | ')} |`);
  for (let r = 1; r < normalizedRows.length; r++) {
    lines.push(`| ${normalizedRows[r].map((cell, c) => padCellText(cell, colWidths[c], alignments[c])).join(' | ')} |`);
  }

  return {
    text: lines.join('\n'),
    normalizedRows,
    alignments,
  };
}

function isInsideCodeNode(state: EditorState, pos: number): boolean {
  let node: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(state).resolveInner(pos, -1);
  while (node !== null) {
    if (node.name === 'FencedCode' || node.name === 'CodeBlock') {
      return true;
    }
    node = node.parent;
  }
  return false;
}

function isPipeTableLine(lineText: string): boolean {
  const trimmed = lineText.trim();
  return trimmed.includes('|') && trimmed.length >= 2;
}

function columnIndexAtOffset(lineText: string, colOffset: number): number {
  const trimmedLeading = lineText.length - lineText.trimStart().length;
  let pos = trimmedLeading;
  if (lineText[pos] === '|') {
    pos += 1;
  }
  let col = 0;
  for (let i = pos; i < lineText.length && i < colOffset; i++) {
    if (lineText[i] === '\\' && i + 1 < lineText.length && lineText[i + 1] === '|') {
      i += 1;
      continue;
    }
    if (lineText[i] === '|') {
      col += 1;
    }
  }
  return col;
}

export function findTableAtCursor(state: EditorState, pos = state.selection.main.head): ParsedTableContext | null {
  if (!isMarkdownFilePath(getDocumentPath())) {
    return null;
  }
  if (isInsideCodeNode(state, pos)) {
    return null;
  }

  const cursorLine = state.doc.lineAt(pos);
  if (!isPipeTableLine(cursorLine.text)) {
    return null;
  }

  let startLine = cursorLine.number;
  while (startLine > 1) {
    const prev = state.doc.line(startLine - 1);
    if (!isPipeTableLine(prev.text) || isInsideCodeNode(state, prev.from)) {
      break;
    }
    startLine -= 1;
  }

  let endLine = cursorLine.number;
  while (endLine < state.doc.lines) {
    const next = state.doc.line(endLine + 1);
    if (!isPipeTableLine(next.text) || isInsideCodeNode(state, next.from)) {
      break;
    }
    endLine += 1;
  }

  if (endLine - startLine + 1 < 2) {
    return null;
  }

  const rawLineCells: string[][] = [];
  for (let n = startLine; n <= endLine; n++) {
    rawLineCells.push(splitPipeRow(state.doc.line(n).text));
  }

  const separatorOffset = rawLineCells.findIndex((cells, idx) => idx >= 1 && isDelimiterRow(cells));
  if (separatorOffset < 1) {
    return null;
  }

  const alignments = parseTableAlignments(rawLineCells[separatorOffset]);
  const rows: string[][] = [];
  for (let i = 0; i < rawLineCells.length; i++) {
    if (i !== separatorOffset) {
      rows.push(rawLineCells[i]);
    }
  }

  const lineRel = cursorLine.number - startLine;
  const currentRow = lineRel < separatorOffset
    ? lineRel
    : lineRel === separatorOffset
      ? 1
      : lineRel - 1;
  const colRaw = columnIndexAtOffset(cursorLine.text, pos - cursorLine.from);
  const colCount = Math.max(alignments.length, ...(rows.map(r => r.length)), 1);
  const currentCol = Math.max(0, Math.min(colRaw, colCount - 1));

  return {
    startLine,
    endLine,
    separatorIndex: separatorOffset,
    from: state.doc.line(startLine).from,
    to: state.doc.line(endLine).to,
    rows,
    alignments,
    currentRow: Math.max(0, Math.min(currentRow, Math.max(0, rows.length - 1))),
    currentCol,
  };
}

function cellSelectionInFormattedTable(
  formattedText: string,
  tableFrom: number,
  targetRow: number,
  targetCol: number,
): SelectionRange {
  const lines = formattedText.split('\n');
  const physicalLineIdx = targetRow === 0 ? 0 : targetRow + 1;
  const clampedLineIdx = Math.max(0, Math.min(physicalLineIdx, lines.length - 1));
  const line = lines[clampedLineIdx] ?? '';

  let lineStartOffset = 0;
  for (let i = 0; i < clampedLineIdx; i++) {
    lineStartOffset += lines[i].length + 1;
  }

  let pipeCount = 0;
  let cellStart = 1;
  let cellEnd = line.length;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\' && i + 1 < line.length && line[i + 1] === '|') {
      i += 1;
      continue;
    }
    if (line[i] === '|') {
      if (pipeCount === targetCol) {
        cellStart = i + 1;
      } else if (pipeCount === targetCol + 1) {
        cellEnd = i;
        break;
      }
      pipeCount += 1;
    }
  }

  const slice = line.slice(cellStart, cellEnd);
  const trimmed = slice.trim();
  if (trimmed.length === 0) {
    const caretInCell = cellStart + (slice.startsWith(' ') ? 1 : 0);
    return EditorSelection.cursor(tableFrom + lineStartOffset + Math.min(caretInCell, cellEnd));
  }
  const leadSpaces = slice.length - slice.trimStart().length;
  const from = tableFrom + lineStartOffset + cellStart + leadSpaces;
  return EditorSelection.range(from, from + trimmed.length);
}

export function moveTableCell(view: EditorView, direction: 'next' | 'prev'): boolean {
  const table = findTableAtCursor(view.state);
  if (table === null) {
    return false;
  }

  const colCount = Math.max(table.alignments.length, ...(table.rows.map(r => r.length)), 1);
  const rows = table.rows.map(row => Array.from({ length: colCount }, (_, i) => row[i] ?? ''));
  let nextRow = table.currentRow;
  let nextCol = table.currentCol;

  if (direction === 'next') {
    if (nextCol + 1 < colCount) {
      nextCol += 1;
    } else if (nextRow + 1 < rows.length) {
      nextRow += 1;
      nextCol = 0;
    } else {
      rows.push(Array.from({ length: colCount }, () => ''));
      nextRow = rows.length - 1;
      nextCol = 0;
    }
  } else if (nextCol - 1 >= 0) {
    nextCol -= 1;
  } else if (nextRow - 1 >= 0) {
    nextRow -= 1;
    nextCol = colCount - 1;
  }

  const formatted = formatMarkdownTable(rows, table.alignments);
  const selection = cellSelectionInFormattedTable(formatted.text, table.from, nextRow, nextCol);
  view.dispatch({
    changes: { from: table.from, to: table.to, insert: formatted.text },
    selection,
    scrollIntoView: true,
  });
  return true;
}

export function insertTableRowOnEnter(view: EditorView): boolean {
  const table = findTableAtCursor(view.state);
  if (table === null) {
    return false;
  }
  const colCount = Math.max(table.alignments.length, ...(table.rows.map(r => r.length)), 1);
  const rows = table.rows.map(row => Array.from({ length: colCount }, (_, i) => row[i] ?? ''));
  const insertIndex = Math.max(1, table.currentRow + 1);
  rows.splice(insertIndex, 0, Array.from({ length: colCount }, () => ''));

  const formatted = formatMarkdownTable(rows, table.alignments);
  const selection = cellSelectionInFormattedTable(formatted.text, table.from, insertIndex, 0);
  view.dispatch({
    changes: { from: table.from, to: table.to, insert: formatted.text },
    selection,
    scrollIntoView: true,
  });
  return true;
}

export type TableMutationAction =
  | 'addRowAbove'
  | 'addRowBelow'
  | 'moveRowUp'
  | 'moveRowDown'
  | 'deleteRow'
  | 'addColLeft'
  | 'addColRight'
  | 'moveColLeft'
  | 'moveColRight'
  | 'deleteCol'
  | 'alignLeft'
  | 'alignCenter'
  | 'alignRight'
  | 'sortAsc'
  | 'sortDesc'
  | 'format';

/** Exports table rows as RFC-4180 CSV. */
export function tableToCsv(rows: string[][]): string {
  return rows.map(row => row.map(cell => {
    const value = cell.replace(/\\\|/g, '|');
    if (/[",\n\r]/.test(value)) {
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  }).join(',')).join('\n');
}

function compareCellValues(a: string, b: string): number {
  const cleanA = a.replace(/,/g, '').trim();
  const cleanB = b.replace(/,/g, '').trim();
  const numA = cleanA.length > 0 ? Number(cleanA) : NaN;
  const numB = cleanB.length > 0 ? Number(cleanB) : NaN;
  if (Number.isFinite(numA) && Number.isFinite(numB)) {
    return numA - numB;
  }
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

export function mutateTable(view: EditorView, action: TableMutationAction): boolean {
  const table = findTableAtCursor(view.state);
  if (table === null) {
    return false;
  }

  const colCount = Math.max(table.alignments.length, ...(table.rows.map(r => r.length)), 1);
  const rows = table.rows.map(row => Array.from({ length: colCount }, (_, i) => row[i] ?? ''));
  const alignments = [...Array.from({ length: colCount }, (_, i) => table.alignments[i] ?? 'none')];

  let targetRow = table.currentRow;
  let targetCol = table.currentCol;

  switch (action) {
    case 'addRowAbove': {
      const idx = Math.max(1, table.currentRow);
      rows.splice(idx, 0, Array.from({ length: colCount }, () => ''));
      targetRow = idx;
      targetCol = 0;
      break;
    }
    case 'addRowBelow': {
      const idx = Math.max(1, table.currentRow + 1);
      rows.splice(idx, 0, Array.from({ length: colCount }, () => ''));
      targetRow = idx;
      targetCol = 0;
      break;
    }
    case 'moveRowUp': {
      if (table.currentRow <= 1) {
        return false;
      }
      const prev = table.currentRow - 1;
      [rows[prev], rows[table.currentRow]] = [rows[table.currentRow], rows[prev]];
      targetRow = prev;
      break;
    }
    case 'moveRowDown': {
      if (table.currentRow < 1 || table.currentRow >= rows.length - 1) {
        return false;
      }
      const next = table.currentRow + 1;
      [rows[next], rows[table.currentRow]] = [rows[table.currentRow], rows[next]];
      targetRow = next;
      break;
    }
    case 'deleteRow': {
      if (rows.length <= 2) {
        return false;
      }
      const removeIdx = Math.max(1, table.currentRow);
      rows.splice(removeIdx, 1);
      targetRow = Math.min(removeIdx, rows.length - 1);
      break;
    }
    case 'addColLeft': {
      const insertCol = table.currentCol;
      for (let r = 0; r < rows.length; r++) {
        rows[r].splice(insertCol, 0, r === 0 ? `Col ${colCount + 1}` : '');
      }
      alignments.splice(insertCol, 0, 'none');
      targetCol = insertCol;
      break;
    }
    case 'addColRight': {
      const insertCol = table.currentCol + 1;
      for (let r = 0; r < rows.length; r++) {
        rows[r].splice(insertCol, 0, r === 0 ? `Col ${colCount + 1}` : '');
      }
      alignments.splice(insertCol, 0, 'none');
      targetCol = insertCol;
      break;
    }
    case 'moveColLeft': {
      if (table.currentCol <= 0) {
        return false;
      }
      const prev = table.currentCol - 1;
      for (const row of rows) {
        [row[prev], row[table.currentCol]] = [row[table.currentCol], row[prev]];
      }
      [alignments[prev], alignments[table.currentCol]] = [alignments[table.currentCol], alignments[prev]];
      targetCol = prev;
      break;
    }
    case 'moveColRight': {
      if (table.currentCol >= colCount - 1) {
        return false;
      }
      const next = table.currentCol + 1;
      for (const row of rows) {
        [row[next], row[table.currentCol]] = [row[table.currentCol], row[next]];
      }
      [alignments[next], alignments[table.currentCol]] = [alignments[table.currentCol], alignments[next]];
      targetCol = next;
      break;
    }
    case 'deleteCol': {
      if (colCount <= 1) {
        return false;
      }
      for (const row of rows) {
        row.splice(table.currentCol, 1);
      }
      alignments.splice(table.currentCol, 1);
      targetCol = Math.max(0, Math.min(table.currentCol, alignments.length - 1));
      break;
    }
    case 'alignLeft':
      alignments[targetCol] = 'left';
      break;
    case 'alignCenter':
      alignments[targetCol] = 'center';
      break;
    case 'alignRight':
      alignments[targetCol] = 'right';
      break;
    case 'sortAsc':
    case 'sortDesc': {
      if (rows.length <= 2) {
        return false;
      }
      const header = rows[0];
      const body = rows.slice(1);
      const dir = action === 'sortAsc' ? 1 : -1;
      body.sort((a, b) => dir * compareCellValues(a[targetCol] ?? '', b[targetCol] ?? ''));
      rows.splice(0, rows.length, header, ...body);
      break;
    }
    case 'format':
      break;
  }

  const formatted = formatMarkdownTable(rows, alignments);
  const selection = cellSelectionInFormattedTable(formatted.text, table.from, targetRow, targetCol);
  view.dispatch({
    changes: { from: table.from, to: table.to, insert: formatted.text },
    selection,
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

const tableBindings: KeyBinding[] = [
  {
    key: 'Tab',
    run: editor => {
      if (isComposing() || hasTooltipCompletion()) {
        return false;
      }
      return moveTableCell(editor, 'next');
    },
  },
  {
    key: 'Shift-Tab',
    run: editor => {
      if (isComposing() || hasTooltipCompletion()) {
        return false;
      }
      return moveTableCell(editor, 'prev');
    },
  },
  {
    key: 'Enter',
    run: editor => {
      if (isComposing() || hasTooltipCompletion()) {
        return false;
      }
      return insertTableRowOnEnter(editor);
    },
  },
];

export const tableKeymap = Prec.high(keymap.of(tableBindings));

export interface TableToolbarHandle {
  refreshNow: () => void;
  dispose: () => void;
}

const ALIGN_LEFT_ICON = '<svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M2 3h12v1.5H2V3zm0 4h8v1.5H2V7zm0 4h10v1.5H2V11z"/></svg>';
const ALIGN_CENTER_ICON = '<svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M2 3h12v1.5H2V3zm2 4h8v1.5H4V7zm1 4h6v1.5H5V11z"/></svg>';
const ALIGN_RIGHT_ICON = '<svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M2 3h12v1.5H2V3zm4 4h8v1.5H6V7zm2 4h6v1.5H8V11z"/></svg>';

interface TableToolbarBtnSpec {
  action: TableMutationAction | 'copyCsv';
  label: string;
  iconSvg?: string;
  titleKey: string;
  align?: TableAlignment;
}

const TABLE_TOOLBAR_GROUPS: TableToolbarBtnSpec[][] = [
  [
    { action: 'addRowAbove', label: '+↑', titleKey: 'Insert Row Above' },
    { action: 'addRowBelow', label: '+↓', titleKey: 'Insert Row Below' },
    { action: 'moveRowUp', label: '▲', titleKey: 'Move Row Up' },
    { action: 'moveRowDown', label: '▼', titleKey: 'Move Row Down' },
    { action: 'deleteRow', label: '−R', titleKey: 'Delete Current Row' },
  ],
  [
    { action: 'addColLeft', label: '←+', titleKey: 'Insert Column Left' },
    { action: 'addColRight', label: '+→', titleKey: 'Insert Column Right' },
    { action: 'moveColLeft', label: '◀', titleKey: 'Move Column Left' },
    { action: 'moveColRight', label: '▶', titleKey: 'Move Column Right' },
    { action: 'deleteCol', label: '−C', titleKey: 'Delete Current Column' },
  ],
  [
    { action: 'alignLeft', label: 'L', iconSvg: ALIGN_LEFT_ICON, titleKey: 'Align Column Left', align: 'left' },
    { action: 'alignCenter', label: 'C', iconSvg: ALIGN_CENTER_ICON, titleKey: 'Align Column Center', align: 'center' },
    { action: 'alignRight', label: 'R', iconSvg: ALIGN_RIGHT_ICON, titleKey: 'Align Column Right', align: 'right' },
  ],
  [
    { action: 'sortAsc', label: 'A↑', titleKey: 'Sort Column Ascending' },
    { action: 'sortDesc', label: 'Z↓', titleKey: 'Sort Column Descending' },
    { action: 'format', label: 'Format', titleKey: 'Align & Format Table Columns' },
    { action: 'copyCsv', label: 'CSV', titleKey: 'Copy Table as CSV' },
  ],
];

export function setupTableToolbar(): TableToolbarHandle {
  const existing = document.querySelector<HTMLElement>('.markedit-table-toolbar');
  if (existing !== null) {
    existing.remove();
  }

  const toolbar = document.createElement('div');
  toolbar.className = 'markedit-chrome-panel markedit-table-toolbar';
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', t('Table formatting toolbar'));
  toolbar.hidden = true;

  const badge = document.createElement('span');
  badge.className = 'markedit-table-toolbar-badge';
  toolbar.appendChild(badge);

  const buttonRefs: { el: HTMLButtonElement; spec: TableToolbarBtnSpec }[] = [];
  let csvResetTimer: ReturnType<typeof setTimeout> | undefined;

  for (const group of TABLE_TOOLBAR_GROUPS) {
    const sep = document.createElement('span');
    sep.className = 'markedit-table-toolbar-sep';
    sep.setAttribute('aria-hidden', 'true');
    toolbar.appendChild(sep);

    const groupEl = document.createElement('div');
    groupEl.className = 'markedit-table-toolbar-group';

    for (const spec of group) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'markedit-selection-toolbar-btn markedit-table-toolbar-btn';
      el.dataset.action = spec.action;
      el.title = t(spec.titleKey);
      el.setAttribute('aria-label', t(spec.titleKey));
      if (spec.iconSvg !== undefined) {
        el.innerHTML = spec.iconSvg;
      } else {
        el.textContent = spec.action === 'format' ? t('Format') : spec.label;
      }
      el.addEventListener('mousedown', event => {
        event.preventDefault();
        event.stopPropagation();
      });
      el.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        const view = (window as unknown as { editor?: EditorView }).editor;
        if (view === undefined) {
          return;
        }
        if (spec.action === 'copyCsv') {
          const table = findTableAtCursor(view.state);
          if (table !== null) {
            const csv = tableToCsv(table.rows);
            void (async () => {
              try {
                await navigator.clipboard.writeText(csv);
              } catch {
                // ignore clipboard errors in restricted environments
              }
            })();
            el.textContent = '✓';
            if (csvResetTimer !== undefined) {
              clearTimeout(csvResetTimer);
            }
            csvResetTimer = setTimeout(() => {
              el.textContent = 'CSV';
              csvResetTimer = undefined;
            }, 1200);
          }
          return;
        }
        mutateTable(view, spec.action);
        scheduleUpdate(10);
      });
      groupEl.appendChild(el);
      buttonRefs.push({ el, spec });
    }
    toolbar.appendChild(groupEl);
  }

  document.body.appendChild(toolbar);

  let timer: ReturnType<typeof setTimeout> | undefined;

  const hide = () => {
    toolbar.hidden = true;
  };

  const applyLocalizedLabels = () => {
    toolbar.setAttribute('aria-label', t('Table formatting toolbar'));
    for (const ref of buttonRefs) {
      const title = t(ref.spec.titleKey);
      ref.el.title = title;
      ref.el.setAttribute('aria-label', title);
      if (ref.spec.action === 'format') {
        ref.el.textContent = t('Format');
      }
    }
  };

  const refreshNow = () => {
    const view = (window as unknown as { editor?: EditorView }).editor;
    if (view === undefined || view.state.readOnly || isComposing() || !view.state.selection.main.empty) {
      hide();
      return;
    }
    if (document.querySelector('.markedit-chrome-modal-backdrop') !== null) {
      hide();
      return;
    }
    const table = findTableAtCursor(view.state);
    if (table === null) {
      hide();
      return;
    }
    const coords = view.coordsAtPos(table.from);
    if (coords === null) {
      hide();
      return;
    }

    const colCount = Math.max(table.alignments.length, ...(table.rows.map(r => r.length)), 1);
    const activeAlign = table.alignments[table.currentCol] ?? 'none';
    badge.textContent = `R${table.currentRow + 1}·C${table.currentCol + 1} (${table.rows.length}×${colCount})`;
    for (const ref of buttonRefs) {
      if (ref.spec.align !== undefined) {
        const isActive = activeAlign === ref.spec.align;
        ref.el.classList.toggle('is-active', isActive);
        ref.el.setAttribute('aria-pressed', String(isActive));
      } else if (ref.spec.action === 'moveRowUp') {
        ref.el.disabled = table.currentRow <= 1;
      } else if (ref.spec.action === 'moveRowDown') {
        ref.el.disabled = table.currentRow < 1 || table.currentRow >= table.rows.length - 1;
      } else if (ref.spec.action === 'deleteRow') {
        ref.el.disabled = table.rows.length <= 2;
      } else if (ref.spec.action === 'moveColLeft') {
        ref.el.disabled = table.currentCol <= 0;
      } else if (ref.spec.action === 'moveColRight') {
        ref.el.disabled = table.currentCol >= colCount - 1;
      } else if (ref.spec.action === 'deleteCol') {
        ref.el.disabled = colCount <= 1;
      } else if (ref.spec.action === 'sortAsc' || ref.spec.action === 'sortDesc') {
        ref.el.disabled = table.rows.length <= 2;
      }
    }

    toolbar.hidden = false;
    const width = toolbar.offsetWidth > 0 ? toolbar.offsetWidth : 520;
    const height = toolbar.offsetHeight > 0 ? toolbar.offsetHeight : 34;
    const top = coords.top - height - 6 >= 44 ? coords.top - height - 6 : coords.bottom + 8;
    const left = Math.max(8, Math.min(coords.left, Math.max(8, window.innerWidth - width - 8)));
    toolbar.style.left = `${Math.round(left)}px`;
    toolbar.style.top = `${Math.round(top)}px`;
  };

  const scheduleUpdate = (delay = 120) => {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = undefined;
      refreshNow();
    }, delay);
  };

  const onMouseUp = () => scheduleUpdate(80);
  const onKeyUp = () => scheduleUpdate(100);
  const onSelectionChange = () => scheduleUpdate(100);
  const onScroll = () => hide();

  document.addEventListener('mouseup', onMouseUp, true);
  document.addEventListener('keyup', onKeyUp, true);
  document.addEventListener('selectionchange', onSelectionChange, true);
  window.addEventListener('scroll', onScroll, true);
  window.addEventListener('markedit-language-changed', applyLocalizedLabels);

  return {
    refreshNow,
    dispose: () => {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      if (csvResetTimer !== undefined) {
        clearTimeout(csvResetTimer);
      }
      document.removeEventListener('mouseup', onMouseUp, true);
      document.removeEventListener('keyup', onKeyUp, true);
      document.removeEventListener('selectionchange', onSelectionChange, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('markedit-language-changed', applyLocalizedLabels);
      toolbar.remove();
    },
  };
}
