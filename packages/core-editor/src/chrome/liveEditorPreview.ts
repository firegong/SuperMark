import { EditorView, Decoration, DecorationSet, WidgetType, ViewPlugin, keymap } from '@codemirror/view';
import { Compartment, Prec, StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { isMarkdownFilePath } from '../common/documentKind';
import { getDocumentPath, resolvePreviewImages } from '../common/documentPath';
import {
  diagramPlaceholder,
  getMarkdownSyntaxStandard,
  hydrateDiagrams,
  listDiagramPlugins,
  renderMath,
  renderMermaid,
  superMarkdownEngine,
} from '../modules/markdown-renderer';
import { includeOptions } from '../modules/markdown-renderer/preview/includeLoader';
import { t, tf } from './i18n';

interface PointerLockState {
  lockedLines: ReadonlySet<number>;
}

const setPointerLockEffect = StateEffect.define<PointerLockState | null>();

const pointerLockField = StateField.define<PointerLockState | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setPointerLockEffect)) {
        return effect.value;
      }
    }
    if (tr.docChanged || tr.reconfigured || tr.isUserEvent('select.keyboard') || tr.isUserEvent('input')) {
      return null;
    }
    return value;
  },
});

function rangeOverlapsLockedLines(state: EditorState, from: number, to: number, lockedLines: ReadonlySet<number>): boolean {
  if (lockedLines.size === 0) {
    return false;
  }
  const startLine = state.doc.lineAt(Math.max(0, Math.min(from, state.doc.length))).number;
  const endLine = state.doc.lineAt(Math.max(0, Math.min(to, state.doc.length))).number;
  for (let ln = startLine; ln <= endLine; ln += 1) {
    if (lockedLines.has(ln)) {
      return true;
    }
  }
  return false;
}

/**
 * Inclusive range overlap check so placing the cursor at the very start or end of a
 * decorated span or line (including via ArrowUp/ArrowDown or clicking a widget) unfolds
 * the raw Markdown for editing. While a pointer drag is in progress (`pointerLockField`),
 * only lines that were already active before `mousedown` stay unfolded so hidden syntax
 * never expands horizontally under the pointer mid-click.
 */
function isRangeRevealed(state: EditorState, from: number, to: number): boolean {
  const lock = state.field(pointerLockField, false);
  if (lock !== null && lock !== undefined) {
    return rangeOverlapsLockedLines(state, from, to, lock.lockedLines);
  }
  return state.selection.ranges.some(range => range.from <= to && range.to >= from);
}

function isLineRevealed(state: EditorState, line: { from: number; to: number }): boolean {
  return isRangeRevealed(state, line.from, line.to);
}

function disableImageDragging(root: ParentNode): void {
  root.querySelectorAll('img').forEach(img => {
    img.draggable = false;
  });
}

function requestMeasureOnImageSettle(root: ParentNode, view: EditorView): void {
  root.querySelectorAll('img').forEach(img => {
    if (!img.complete) {
      img.addEventListener('load', () => view.requestMeasure(), { once: true });
      img.addEventListener('error', () => view.requestMeasure(), { once: true });
    }
  });
}

function isSafeImageSrc(src: string): boolean {
  const trimmed = src.trim().toLowerCase();
  if (trimmed === '' || trimmed.startsWith('javascript:') || trimmed.startsWith('vbscript:')) {
    return false;
  }
  if (trimmed.startsWith('data:') && !trimmed.startsWith('data:image/')) {
    return false;
  }
  return true;
}

/** Finds character indices of unescaped `|` delimiters outside inline code spans. */
function findPipeIndices(row: string): number[] {
  const indices: number[] = [];
  let inBacktick = false;
  for (let i = 0; i < row.length; i += 1) {
    const ch = row[i];
    if (ch === '\\' && i + 1 < row.length) {
      i += 1;
      continue;
    }
    if (ch === '`') {
      inBacktick = !inBacktick;
      continue;
    }
    if (!inBacktick && ch === '|') {
      indices.push(i);
    }
  }
  return indices;
}

function parseInlineCells(row: string): string[] {
  const trimmed = row.trim();
  const pipes = findPipeIndices(trimmed);
  if (pipes.length === 0) {
    return [];
  }
  const hasLeading = pipes[0] === 0;
  const hasTrailing = pipes.length > 1 && pipes[pipes.length - 1] === trimmed.length - 1;
  const startOffset = hasLeading ? 1 : 0;
  const endOffset = hasTrailing ? trimmed.length - 1 : trimmed.length;
  const inner = trimmed.slice(startOffset, endOffset);
  const innerPipes = findPipeIndices(inner);

  const cells: string[] = [];
  let prev = 0;
  for (const pipeIdx of innerPipes) {
    cells.push(inner.slice(prev, pipeIdx).trim().replace(/\\\|/g, '|'));
    prev = pipeIdx + 1;
  }
  cells.push(inner.slice(prev).trim().replace(/\\\|/g, '|'));
  return cells;
}

function isTableSeparator(row: string): boolean {
  if (!row.includes('|')) {
    return false;
  }
  const cells = parseInlineCells(row);
  return cells.length > 0 && cells.every(cell => /^:?-{1,}:?$/.test(cell));
}

function isTableRow(row: string): boolean {
  const trimmed = row.trim();
  return trimmed.length > 0 && findPipeIndices(trimmed).length > 0;
}

function isPostTableCaptionLine(text: string): boolean {
  if (/^ {0,3}\[(?:Table|표)(?:\s+[A-Za-z0-9.-]+)?:\s*.*\]\s*(?:\[#[^\]\s]+\])?\s*$/i.test(text)) {
    return true;
  }
  if (/^ {0,3}:\s+.+?\s*(?:\[#[^\]\s]+\])?\s*$/.test(text)) {
    return true;
  }
  const unwrapped = text.trim().replace(/^(\*\*|__|\*|_)(.*)\1$/, '$2').trim();
  if (/^(?:Table|표)(?:\s+[A-Za-z0-9.-]+(?:\s*-\s*[A-Za-z0-9]+)?)?\s*:\s*.+/i.test(unwrapped)) {
    return true;
  }
  if (/^ {0,3}\{[^{}\n]*\b(?:caption|title)\s*=[^{}\n]+\}\s*$/i.test(text)) {
    return true;
  }
  return false;
}

function isGridTableBorder(text: string): boolean {
  return /^\s*\+(?:[-=:]+\+)+\s*$/.test(text);
}

function findPipeTableSeparatorLine(doc: EditorState['doc'], startLineNumber: number): number | null {
  if (!isTableRow(doc.line(startLineNumber).text)) {
    return null;
  }
  const maxHeaderScan = Math.min(doc.lines, startLineNumber + 8);
  for (let next = startLineNumber + 1; next <= maxHeaderScan; next += 1) {
    const text = doc.line(next).text;
    if (!isTableRow(text)) {
      return null;
    }
    if (isTableSeparator(text)) {
      return next;
    }
  }
  return null;
}

function isBlockStarterForQuoteLazyLine(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed === '') {
    return true;
  }
  return /^ {0,3}(?:#{1,6}(?:[ \t]|$)|(?:```|~~~)|(?:[-*_])(?:\s*[-*_]){2,}\s*$|[-*+][ \t]+|\d+[.)][ \t]+|\$\$|:{3,})/.test(text);
}

function logicalColumnIndexForCell(cell: HTMLTableCellElement): number {
  let col = 0;
  let sibling = cell.previousElementSibling;
  while (sibling !== null) {
    if (sibling instanceof HTMLTableCellElement) {
      col += Math.max(1, sibling.colSpan || 1);
    }
    sibling = sibling.previousElementSibling;
  }
  return col;
}

/**
 * Computes the document offset inside `lineText` for the start of `colIndex` (0-based),
 * skipping leading whitespace after the opening `|`.
 */
function cellEditPosition(lineText: string, lineFrom: number, colIndex: number): number {
  const pipes = findPipeIndices(lineText);
  if (pipes.length === 0) {
    return lineFrom;
  }
  const hasLeading = lineText.trimStart().startsWith('|') && pipes[0] === lineText.indexOf('|');
  const boundaries: Array<{ start: number; end: number }> = [];

  if (!hasLeading) {
    boundaries.push({ start: 0, end: pipes[0] });
  }
  for (let i = 0; i < pipes.length; i += 1) {
    const start = pipes[i] + 1;
    const end = i + 1 < pipes.length ? pipes[i + 1] : lineText.length;
    if (i + 1 === pipes.length && lineText.slice(start).trim() === '') {
      continue;
    }
    boundaries.push({ start, end });
  }

  if (boundaries.length === 0) {
    return lineFrom;
  }
  const target = boundaries[Math.max(0, Math.min(colIndex, boundaries.length - 1))];
  let pos = target.start;
  while (pos < target.end && (lineText[pos] === ' ' || lineText[pos] === '\t')) {
    pos += 1;
  }
  return lineFrom + pos;
}

function attachClickToEdit(
  element: HTMLElement,
  view: EditorView,
  getTargetPos: (event: MouseEvent, view: EditorView) => number,
): void {
  const shouldIgnore = (target: HTMLElement | null) =>
    target?.closest('.cm-live-table-actions, summary, .msm-tab-button, .cm-live-block-edit-btn') !== null;

  element.addEventListener('mousedown', event => {
    if (event.button !== 0 || event.shiftKey) {
      return;
    }
    if (shouldIgnore(event.target as HTMLElement | null)) {
      return;
    }
    const maxPos = view.state.doc.length;
    const anchor = Math.max(0, Math.min(getTargetPos(event, view), maxPos));
    event.preventDefault();
    event.stopPropagation();
    view.focus();
    view.dispatch({
      selection: { anchor },
      effects: setPointerLockEffect.of(null),
      scrollIntoView: true,
    });
  });

  for (const type of ['mouseup', 'click'] as const) {
    element.addEventListener(type, event => {
      if (event.button !== 0 || event.shiftKey) {
        return;
      }
      if (shouldIgnore(event.target as HTMLElement | null)) {
        return;
      }
      event.stopPropagation();
    });
  }
}

function isPrimaryClickEvent(event: Event): boolean {
  if (event.type === 'click') {
    return true;
  }
  if (event.type === 'mousedown' || event.type === 'mouseup') {
    const mouse = event as MouseEvent;
    return mouse.button === 0 && !mouse.shiftKey;
  }
  return false;
}

function arrayEqual<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((val, idx) => val === b[idx]);
}

class CheckboxWidget extends WidgetType {
  constructor(
    private readonly checked: boolean,
    private readonly lineFrom: number,
  ) {
    super();
  }

  override eq(other: CheckboxWidget): boolean {
    return this.checked === other.checked && this.lineFrom === other.lineFrom;
  }

  override ignoreEvent(event: Event): boolean {
    return event.type === 'mousedown' || event.type === 'click' || event.type === 'change';
  }

  toDOM(view: EditorView): HTMLElement {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'cm-live-checkbox';
    input.checked = this.checked;
    // Prevent CodeMirror from moving the cursor onto this line on mousedown and
    // immediately unmounting the checkbox widget before change fires.
    input.addEventListener('mousedown', event => {
      event.stopPropagation();
    });
    input.addEventListener('change', () => {
      const clamped = Math.min(this.lineFrom, view.state.doc.length);
      const line = view.state.doc.lineAt(clamped);
      const match = /^(\s*[-*+]\s+\[)[ xX](\])/.exec(line.text);
      if (match === null) {
        return;
      }
      const markerPos = line.from + match[1].length;
      view.dispatch({
        changes: { from: markerPos, to: markerPos + 1, insert: input.checked ? 'x' : ' ' },
      });
    });
    return input;
  }
}

class ExtendedCheckboxWidget extends WidgetType {
  constructor(
    private readonly state: 'doing' | 'cancelled',
    private readonly lineFrom: number,
  ) {
    super();
  }

  override eq(other: ExtendedCheckboxWidget): boolean {
    return this.state === other.state && this.lineFrom === other.lineFrom;
  }

  override ignoreEvent(event: Event): boolean {
    return event.type === 'mousedown' || event.type === 'click';
  }

  toDOM(view: EditorView): HTMLElement {
    const span = document.createElement('span');
    span.className = `msm-checkbox is-${this.state} cm-live-checkbox-ext`;
    span.setAttribute('role', 'checkbox');
    span.setAttribute('aria-checked', this.state === 'doing' ? 'mixed' : 'false');
    span.title = this.state === 'doing'
      ? t('In progress (click to mark done)')
      : t('Cancelled (click to reset)');
    span.addEventListener('mousedown', event => {
      event.preventDefault();
      event.stopPropagation();
    });
    span.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      const clamped = Math.min(this.lineFrom, view.state.doc.length);
      const line = view.state.doc.lineAt(clamped);
      const match = /^(\s*[-*+]\s+\[)[/-](\])/.exec(line.text);
      if (match === null) {
        return;
      }
      const markerPos = line.from + match[1].length;
      const nextChar = this.state === 'doing' ? 'x' : ' ';
      view.dispatch({
        changes: { from: markerPos, to: markerPos + 1, insert: nextChar },
      });
    });
    return span;
  }
}

class HrWidget extends WidgetType {
  constructor(private readonly lineFrom: number) {
    super();
  }

  override eq(other: HrWidget): boolean {
    return this.lineFrom === other.lineFrom;
  }

  override ignoreEvent(event: Event): boolean {
    return isPrimaryClickEvent(event);
  }

  toDOM(view: EditorView): HTMLElement {
    const hr = document.createElement('hr');
    hr.className = 'cm-live-hr';
    attachClickToEdit(hr, view, () => this.lineFrom);
    return hr;
  }
}

class MathWidget extends WidgetType {
  constructor(
    private readonly latex: string,
    private readonly displayMode: boolean,
    private readonly editPos: number,
  ) {
    super();
  }

  override eq(other: MathWidget): boolean {
    return (
      this.latex === other.latex &&
      this.displayMode === other.displayMode &&
      this.editPos === other.editPos
    );
  }

  override ignoreEvent(event: Event): boolean {
    return isPrimaryClickEvent(event);
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement(this.displayMode ? 'div' : 'span');
    wrapper.className = this.displayMode ? 'cm-live-math cm-live-math-block' : 'cm-live-math';
    wrapper.innerHTML = renderMath(this.latex, this.displayMode);
    attachClickToEdit(wrapper, view, () => this.editPos);
    return wrapper;
  }
}

const diagramHtmlCache = new Map<string, string>();

class DiagramWidget extends WidgetType {
  constructor(
    private readonly lang: string,
    private readonly source: string,
    private readonly editPos: number,
  ) {
    super();
  }

  override eq(other: DiagramWidget): boolean {
    return this.lang === other.lang && this.source === other.source && this.editPos === other.editPos;
  }

  override ignoreEvent(event: Event): boolean {
    return isPrimaryClickEvent(event);
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.className = 'cm-live-mermaid';
    const normLang = this.lang.toLowerCase();
    const cacheKey = `${normLang}:${this.source}`;

    if (normLang === 'mermaid') {
      wrapper.innerHTML = renderMermaid(this.source);
    } else if (diagramHtmlCache.has(cacheKey)) {
      wrapper.innerHTML = diagramHtmlCache.get(cacheKey) ?? '';
    } else {
      const pluginId = listDiagramPlugins().find(p => p.languages.includes(normLang))?.id ?? normLang;
      wrapper.innerHTML = diagramPlaceholder(pluginId, normLang, this.source);
      void (async () => {
        await hydrateDiagrams(wrapper);
        if (wrapper.querySelector('svg, img') !== null) {
          diagramHtmlCache.set(cacheKey, wrapper.innerHTML);
          requestMeasureOnImageSettle(wrapper, view);
          view.requestMeasure();
        }
      })();
    }

    attachClickToEdit(wrapper, view, () => this.editPos);
    return wrapper;
  }
}

class NoteEmbedWidget extends WidgetType {
  constructor(
    private readonly target: string,
    private readonly editPos: number,
  ) {
    super();
  }

  override eq(other: NoteEmbedWidget): boolean {
    return this.target === other.target && this.editPos === other.editPos;
  }

  override ignoreEvent(event: Event): boolean {
    return isPrimaryClickEvent(event);
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.className = 'cm-live-embed';
    const syntax = `![[${this.target}]]`;
    const incOpts = includeOptions(syntax, () => {
      reconfigureLivePreviewForDocument();
    });
    const rendered = superMarkdownEngine.render(syntax, incOpts);
    wrapper.innerHTML = rendered;
    resolvePreviewImages(wrapper);
    disableImageDragging(wrapper);
    requestMeasureOnImageSettle(wrapper, view);
    attachClickToEdit(wrapper, view, () => this.editPos);
    return wrapper;
  }
}

class QuoteBarWidget extends WidgetType {
  constructor(private readonly depth: number) {
    super();
  }

  override eq(other: QuoteBarWidget): boolean {
    return this.depth === other.depth;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'cm-live-quote-bars';
    const count = Math.max(1, Math.min(this.depth, 5));
    for (let i = 0; i < count; i += 1) {
      const bar = document.createElement('span');
      bar.className = 'cm-live-quote-bar';
      span.appendChild(bar);
    }
    return span;
  }
}

function appendCellToLine(lineText: string, value: string): string {
  const trimmedEnd = lineText.trimEnd();
  if (trimmedEnd.endsWith('|')) {
    return `${trimmedEnd} ${value} |`;
  }
  return `${trimmedEnd} | ${value}`;
}

function cycleSeparatorAlignment(separatorText: string, colIdx: number): string {
  const cells = parseInlineCells(separatorText);
  if (cells.length === 0) {
    return separatorText;
  }
  const idx = Math.max(0, Math.min(colIdx, cells.length - 1));
  const current = cells[idx];
  const left = current.startsWith(':');
  const right = current.endsWith(':');
  let next = ':---:';
  if (left && right) {
    next = '---:';
  } else if (right) {
    next = ':---';
  } else if (left) {
    next = ':---:';
  }
  const updated = cells.map((c, i) => (i === idx ? next : c));
  return `| ${updated.join(' | ')} |`;
}

class TableWidget extends WidgetType {
  constructor(
    private readonly headerLines: string[],
    private readonly separator: string,
    private readonly rows: string[],
    private readonly captionLine: string | null,
    private readonly lineFroms: number[],
  ) {
    super();
  }

  override eq(other: TableWidget): boolean {
    return (
      arrayEqual(this.headerLines, other.headerLines) &&
      this.separator === other.separator &&
      arrayEqual(this.rows, other.rows) &&
      this.captionLine === other.captionLine &&
      arrayEqual(this.lineFroms, other.lineFroms)
    );
  }

  override ignoreEvent(event: Event): boolean {
    if (event.type === 'click') {
      return true;
    }
    if (event.type === 'mousedown') {
      const mouse = event as MouseEvent;
      return mouse.button === 0 && !mouse.shiftKey;
    }
    return false;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.className = 'cm-live-table-wrap';

    const actions = document.createElement('div');
    actions.className = 'cm-live-table-actions';

    let activeColIdx = 0;

    const addAction = (label: string, title: string, onClick: () => void) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cm-live-table-btn';
      btn.textContent = label;
      btn.title = title;
      btn.addEventListener('mousedown', event => {
        event.preventDefault();
        event.stopPropagation();
      });
      btn.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        onClick();
      });
      actions.appendChild(btn);
    };

    const getTableLines = () => {
      const headerStartLine = view.state.doc.lineAt(Math.min(this.lineFroms[0] ?? 0, view.state.doc.length));
      const headerCount = Math.max(1, this.headerLines.length);
      const sepLine = view.state.doc.line(Math.min(headerStartLine.number + headerCount, view.state.doc.lines));
      const lastRowNum = Math.min(sepLine.number + this.rows.length, view.state.doc.lines);
      const lastRowLine = view.state.doc.line(lastRowNum);
      return { headerStartLine, headerCount, sepLine, lastRowLine };
    };

    addAction(t('+ Row'), t('Add table row'), () => {
      const { lastRowLine } = getTableLines();
      const colCount = Math.max(1, parseInlineCells(this.separator).length || parseInlineCells(this.headerLines[0] ?? '').length);
      const blankRow = `| ${Array.from({ length: colCount }, () => ' ').join(' | ')} |`;
      const newLineTextStart = lastRowLine.to + 1;
      view.focus();
      view.dispatch({
        changes: { from: lastRowLine.to, to: lastRowLine.to, insert: `\n${blankRow}` },
        selection: { anchor: newLineTextStart + 2 },
        scrollIntoView: true,
      });
    });

    addAction(t('+ Col'), t('Add table column'), () => {
      const { headerStartLine, headerCount, sepLine } = getTableLines();
      const changes: Array<{ from: number; to: number; insert: string }> = [];
      for (let h = 0; h < headerCount; h += 1) {
        const lineNum = headerStartLine.number + h;
        if (lineNum <= view.state.doc.lines) {
          const hLine = view.state.doc.line(lineNum);
          changes.push({ from: hLine.from, to: hLine.to, insert: appendCellToLine(hLine.text, h === 0 ? 'Col' : '') });
        }
      }
      changes.push({ from: sepLine.from, to: sepLine.to, insert: appendCellToLine(sepLine.text, '---') });
      for (let i = 0; i < this.rows.length; i += 1) {
        const lineNum = sepLine.number + 1 + i;
        if (lineNum <= view.state.doc.lines) {
          const rLine = view.state.doc.line(lineNum);
          changes.push({ from: rLine.from, to: rLine.to, insert: appendCellToLine(rLine.text, '') });
        }
      }
      view.dispatch({ changes });
    });

    addAction(t('Align'), t('Cycle column alignment'), () => {
      const { sepLine } = getTableLines();
      const nextSep = cycleSeparatorAlignment(sepLine.text, activeColIdx);
      view.dispatch({
        changes: { from: sepLine.from, to: sepLine.to, insert: nextSep },
      });
    });

    addAction(t('Edit'), t('Edit Markdown source'), () => {
      const { headerStartLine } = getTableLines();
      const anchor = cellEditPosition(headerStartLine.text, headerStartLine.from, 0);
      view.focus();
      view.dispatch({ selection: { anchor }, scrollIntoView: true });
    });

    const sourceLines = [...this.headerLines, this.separator, ...this.rows];
    if (this.captionLine !== null) {
      sourceLines.push(this.captionLine);
    }
    const source = sourceLines.join('\n');

    const tableHolder = document.createElement('div');
    tableHolder.className = 'cm-live-supermark-block markedit-preview-body';
    const incOpts = includeOptions(source, () => {
      reconfigureLivePreviewForDocument();
    });
    tableHolder.innerHTML = superMarkdownEngine.render(source, incOpts);
    tableHolder.querySelectorAll('table').forEach(tbl => {
      tbl.classList.add('cm-live-table');
    });
    resolvePreviewImages(tableHolder);
    disableImageDragging(tableHolder);
    requestMeasureOnImageSettle(tableHolder, view);
    void (async () => {
      await hydrateDiagrams(tableHolder);
      requestMeasureOnImageSettle(tableHolder, view);
      view.requestMeasure();
    })();

    tableHolder.addEventListener('mouseover', event => {
      const cell = (event.target as HTMLElement | null)?.closest('th, td') as HTMLTableCellElement | null;
      if (cell !== null) {
        activeColIdx = logicalColumnIndexForCell(cell);
      }
    });

    wrapper.appendChild(actions);
    wrapper.appendChild(tableHolder);

    attachClickToEdit(wrapper, view, event => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('caption') !== null && this.captionLine !== null && this.lineFroms.length > 0) {
        return this.lineFroms[this.lineFroms.length - 1];
      }
      const cell = target?.closest('th, td') as HTMLTableCellElement | null;
      const tr = cell?.closest('tr') as HTMLTableRowElement | null;
      let lineIdx = 0;
      let colIdx = 0;
      if (tr !== null) {
        const dataLine = tr.getAttribute('data-line');
        const parsedLine = dataLine !== null ? Number.parseInt(dataLine, 10) : Number.NaN;
        if (!Number.isNaN(parsedLine) && parsedLine >= 0 && parsedLine < this.lineFroms.length) {
          lineIdx = parsedLine;
        } else if (tr.closest('thead') !== null) {
          const thead = tr.closest('thead');
          const headIdx = thead !== null ? Array.from(thead.rows).indexOf(tr) : 0;
          lineIdx = Math.max(0, headIdx);
        } else {
          const tbody = tr.closest('tbody');
          const bodyIndex = tbody !== null ? Array.from(tbody.rows).indexOf(tr) : 0;
          lineIdx = this.headerLines.length + 1 + Math.max(0, bodyIndex);
        }
        if (cell !== null) {
          colIdx = logicalColumnIndexForCell(cell);
        }
      }
      const clampedLine = Math.max(0, Math.min(lineIdx, this.lineFroms.length - 1));
      const targetLineFrom = this.lineFroms.length > 0 ? this.lineFroms[clampedLine] : 0;
      const liveLine = view.state.doc.lineAt(Math.min(targetLineFrom, view.state.doc.length));
      return cellEditPosition(liveLine.text, liveLine.from, colIdx);
    });

    return wrapper;
  }
}

class SuperMarkBlockWidget extends WidgetType {
  constructor(
    private readonly source: string,
    private readonly lineFroms: number[],
    private readonly kind: 'callout' | 'div' | 'table',
  ) {
    super();
  }

  override eq(other: SuperMarkBlockWidget): boolean {
    return (
      this.source === other.source &&
      this.kind === other.kind &&
      arrayEqual(this.lineFroms, other.lineFroms)
    );
  }

  override ignoreEvent(event: Event): boolean {
    const target = event.target as HTMLElement | null;
    if (target?.closest('summary, .msm-tab-button, .cm-live-block-edit-btn') !== null) {
      return true;
    }
    return isPrimaryClickEvent(event);
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.className = `cm-live-supermark-block cm-live-${this.kind}-block markedit-preview-body`;

    const incOpts = includeOptions(this.source, () => {
      reconfigureLivePreviewForDocument();
    });
    wrapper.innerHTML = superMarkdownEngine.render(this.source, incOpts);
    if (this.kind === 'table') {
      wrapper.querySelectorAll('table').forEach(tbl => {
        tbl.classList.add('cm-live-table');
      });
    }
    resolvePreviewImages(wrapper);
    disableImageDragging(wrapper);
    requestMeasureOnImageSettle(wrapper, view);
    void (async () => {
      await hydrateDiagrams(wrapper);
      requestMeasureOnImageSettle(wrapper, view);
      view.requestMeasure();
    })();

    // Wire interactive tabsets inside fenced divs without forcing source unfold.
    wrapper.querySelectorAll<HTMLButtonElement>('.msm-tab-button').forEach(btn => {
      btn.addEventListener('mousedown', event => {
        event.preventDefault();
        event.stopPropagation();
      });
      btn.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        const tabset = btn.closest('.msm-tabset');
        const tabId = btn.getAttribute('data-tab');
        if (tabset === null || tabId === null) {
          return;
        }
        tabset.querySelectorAll('.msm-tab-button').forEach(b => {
          b.classList.toggle('is-active', b.getAttribute('data-tab') === tabId);
        });
        tabset.querySelectorAll('.msm-tab-panel').forEach(p => {
          p.classList.toggle('is-active', p.getAttribute('data-tab') === tabId);
        });
      });
    });

    // Collapsible callouts (<details>) and tabsets expose an explicit hover Edit button
    // so clicking <summary> or tab headers stays interactive while body clicks unfold.
    const hasInteractiveChrome = wrapper.querySelector('details.msm-callout > summary, .msm-tab-button') !== null;
    if (hasInteractiveChrome) {
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'cm-live-table-btn cm-live-block-edit-btn';
      editBtn.textContent = t('Edit');
      editBtn.title = t('Edit Markdown source');
      editBtn.addEventListener('mousedown', event => {
        event.preventDefault();
        event.stopPropagation();
      });
      editBtn.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        const pos = Math.min(this.lineFroms[0] ?? 0, view.state.doc.length);
        view.focus();
        view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
      });
      wrapper.appendChild(editBtn);
    }

    wrapper.addEventListener('mousedown', event => {
      if (event.button !== 0 || event.shiftKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target === null) {
        return;
      }
      if (target.closest('summary, .msm-tab-button, .cm-live-block-edit-btn') !== null) {
        return;
      }
      const lineCarrier = target.closest<HTMLElement>('[data-line]');
      const dataLine = lineCarrier?.getAttribute('data-line') ?? null;
      const parsed = dataLine !== null ? Number.parseInt(dataLine, 10) : Number.NaN;
      const lineIdx = !Number.isNaN(parsed) && parsed >= 0 && parsed < this.lineFroms.length ? parsed : 0;
      const anchor = Math.max(0, Math.min(this.lineFroms[lineIdx] ?? 0, view.state.doc.length));
      event.preventDefault();
      event.stopPropagation();
      view.focus();
      view.dispatch({ selection: { anchor }, scrollIntoView: true });
    });

    return wrapper;
  }
}

class ImageWidget extends WidgetType {
  constructor(
    private readonly src: string,
    private readonly alt: string,
    private readonly caption: string,
    private readonly width: string,
    private readonly blockMode: boolean,
    private readonly altPos: number,
    private readonly urlPos: number,
    private readonly previewOnly = false,
  ) {
    super();
  }

  override eq(other: ImageWidget): boolean {
    return (
      this.src === other.src &&
      this.alt === other.alt &&
      this.caption === other.caption &&
      this.width === other.width &&
      this.blockMode === other.blockMode &&
      this.altPos === other.altPos &&
      this.urlPos === other.urlPos &&
      this.previewOnly === other.previewOnly
    );
  }

  override ignoreEvent(event: Event): boolean {
    return isPrimaryClickEvent(event);
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement(this.blockMode ? 'figure' : 'span');
    const classes = ['cm-live-image-wrap'];
    if (!this.blockMode) {
      classes.push('is-inline');
    }
    if (this.previewOnly) {
      classes.push('is-active-preview');
    }
    wrapper.className = classes.join(' ');

    const img = document.createElement('img');
    img.src = this.src;
    img.alt = this.alt;
    img.draggable = false;
    if (this.caption !== '') {
      img.title = this.caption;
    }
    if (this.width !== '') {
      img.style.width = this.width;
    }
    img.addEventListener('load', () => {
      img.style.display = '';
      wrapper.querySelector('.cm-live-image-fallback')?.remove();
      view.requestMeasure();
    });
    wrapper.appendChild(img);

    if (this.blockMode && this.caption !== '') {
      const figcaption = document.createElement('figcaption');
      figcaption.className = 'cm-live-image-caption';
      figcaption.textContent = this.caption;
      wrapper.appendChild(figcaption);
    }

    resolvePreviewImages(wrapper);
    img.addEventListener('error', () => {
      if (wrapper.querySelector('.cm-live-image-fallback') !== null) {
        return;
      }
      img.style.display = 'none';
      const fallback = document.createElement('span');
      fallback.className = 'cm-live-image-fallback';
      fallback.textContent = tf('Image not found: {target}', { target: this.alt || this.src });
      wrapper.appendChild(fallback);
      view.requestMeasure();
    });
    disableImageDragging(wrapper);
    attachClickToEdit(wrapper, view, event => {
      if (this.previewOnly) {
        return this.urlPos;
      }
      if (this.alt.length > 0) {
        const rect = wrapper.getBoundingClientRect();
        if (rect.width > 0 && event.clientX < rect.left + rect.width * 0.4) {
          return this.altPos;
        }
      }
      return this.urlPos;
    });
    return wrapper;
  }
}

function yamlFrontmatterEndLine(doc: EditorState['doc']): number {
  if (doc.lines < 2 || doc.line(1).text.trim() !== '---') {
    return 0;
  }
  const limit = Math.min(doc.lines, 200);
  for (let i = 2; i <= limit; i += 1) {
    const text = doc.line(i).text.trim();
    if (text === '---' || text === '...') {
      return i;
    }
  }
  return 0;
}

function isLikelySetextParagraphLine(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed === '') {
    return false;
  }
  return !/^(?:#{1,6}\s|>\s?|[-*+]\s|\d+\.\s|```|~~~|\||([*\-_])(?:\s*\1){2,}\s*$)/.test(trimmed);
}

const WIKI_IMAGE_EXT = /\.(?:png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i;

interface ParsedImageSpan {
  start: number;
  end: number;
  urlStart: number;
  src: string;
  alt: string;
  caption: string;
  width: string;
}

function findBracketClose(text: string, openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length) {
      i += 1;
      continue;
    }
    if (ch === '[') {
      depth += 1;
    } else if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
  }
  return -1;
}

function parseImageDestination(text: string, openParen: number): { src: string; title: string; end: number } | null {
  if (text[openParen] !== '(') {
    return null;
  }
  let pos = openParen + 1;
  while (pos < text.length && /\s/.test(text[pos])) {
    pos += 1;
  }
  if (pos >= text.length || text[pos] === ')') {
    return null;
  }

  let src = '';
  if (text[pos] === '<') {
    const closeAngle = text.indexOf('>', pos + 1);
    if (closeAngle === -1) {
      return null;
    }
    src = text.slice(pos + 1, closeAngle).trim();
    pos = closeAngle + 1;
  } else {
    let parenDepth = 0;
    const start = pos;
    while (pos < text.length) {
      const ch = text[pos];
      if (ch === '\\' && pos + 1 < text.length) {
        pos += 2;
        continue;
      }
      if (ch === '(') {
        parenDepth += 1;
      } else if (ch === ')') {
        if (parenDepth === 0) {
          break;
        }
        parenDepth -= 1;
      } else if (/\s/.test(ch)) {
        break;
      }
      pos += 1;
    }
    src = text.slice(start, pos).replace(/\\(.)/g, '$1');
  }

  while (pos < text.length && /\s/.test(text[pos])) {
    pos += 1;
  }

  let title = '';
  if (pos < text.length && (text[pos] === '"' || text[pos] === '\'')) {
    const quote = text[pos];
    pos += 1;
    const titleStart = pos;
    while (pos < text.length && text[pos] !== quote) {
      if (text[pos] === '\\' && pos + 1 < text.length) {
        pos += 2;
        continue;
      }
      pos += 1;
    }
    if (pos >= text.length) {
      return null;
    }
    title = text.slice(titleStart, pos).replace(/\\(.)/g, '$1');
    pos += 1;
    while (pos < text.length && /\s/.test(text[pos])) {
      pos += 1;
    }
  }

  if (text[pos] !== ')') {
    return null;
  }
  return { src, title, end: pos + 1 };
}

function parseImageAttributes(text: string, start: number): { width: string; caption: string; end: number } {
  if (text[start] !== '{') {
    return { width: '', caption: '', end: start };
  }
  const close = text.indexOf('}', start + 1);
  if (close === -1) {
    return { width: '', caption: '', end: start };
  }
  const body = text.slice(start + 1, close);
  const widthMatch = /\bwidth\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s}]+))/i.exec(body);
  const captionMatch = /\b(?:caption|title)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s}]+))/i.exec(body);
  let width = widthMatch?.[1] ?? widthMatch?.[2] ?? widthMatch?.[3] ?? '';
  if (/^\d+$/.test(width)) {
    width = `${width}px`;
  }
  const caption = captionMatch?.[1] ?? captionMatch?.[2] ?? captionMatch?.[3] ?? '';
  return { width, caption, end: close + 1 };
}

function findImageSpans(text: string, allowWikiEmbeds: boolean): ParsedImageSpan[] {
  const spans: ParsedImageSpan[] = [];
  let inBacktick = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length) {
      i += 1;
      continue;
    }
    if (ch === '`') {
      inBacktick = !inBacktick;
      continue;
    }
    if (inBacktick || ch !== '!') {
      continue;
    }

    if (allowWikiEmbeds && text.startsWith('![[', i)) {
      const close = text.indexOf(']]', i + 3);
      if (close !== -1) {
        const inner = text.slice(i + 3, close);
        const pipeIdx = inner.indexOf('|');
        const target = (pipeIdx === -1 ? inner : inner.slice(0, pipeIdx)).trim();
        const modifier = (pipeIdx === -1 ? '' : inner.slice(pipeIdx + 1)).trim();
        if (WIKI_IMAGE_EXT.test(target) && isSafeImageSrc(target)) {
          let width = '';
          let alt = target;
          if (/^\d+(?:px|%)?$/i.test(modifier)) {
            width = /^\d+$/.test(modifier) ? `${modifier}px` : modifier;
          } else if (modifier !== '') {
            alt = modifier;
          }
          spans.push({ start: i, end: close + 2, urlStart: i + 3, src: target, alt, caption: '', width });
          i = close + 1;
          continue;
        }
      }
    }

    if (text[i + 1] === '[') {
      const closeBracket = findBracketClose(text, i + 1);
      if (closeBracket !== -1) {
        const dest = parseImageDestination(text, closeBracket + 1);
        if (dest !== null && isSafeImageSrc(dest.src)) {
          const alt = text.slice(i + 2, closeBracket).replace(/\\(.)/g, '$1');
          const attrs = parseImageAttributes(text, dest.end);
          spans.push({
            start: i,
            end: attrs.end,
            urlStart: closeBracket + 2,
            src: dest.src,
            alt,
            caption: attrs.caption || dest.title,
            width: attrs.width,
          });
          i = attrs.end - 1;
        }
      }
    }
  }
  return spans;
}

function overlapsAny(occupied: ReadonlyArray<readonly [number, number]>, from: number, to: number): boolean {
  return occupied.some(([start, end]) => from < end && to > start);
}

function findInlineMathSpans(text: string): Array<{ start: number; end: number; latex: string }> {
  const spans: Array<{ start: number; end: number; latex: string }> = [];
  let inBacktick = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length) {
      i += 1;
      continue;
    }
    if (ch === '`') {
      inBacktick = !inBacktick;
      continue;
    }
    if (inBacktick || ch !== '$') {
      continue;
    }
    // Skip `$$` display delimiter here; handled separately.
    if (text[i + 1] === '$') {
      i += 1;
      continue;
    }
    if (i + 1 >= text.length || /\s/.test(text[i + 1])) {
      continue;
    }
    let close = -1;
    for (let j = i + 1; j < text.length; j += 1) {
      if (text[j] === '\\' && j + 1 < text.length) {
        j += 1;
        continue;
      }
      if (text[j] === '$') {
        close = j;
        break;
      }
    }
    if (close > i + 1) {
      const latex = text.slice(i + 1, close);
      spans.push({ start: i, end: close + 1, latex });
      i = close;
    }
  }
  return spans;
}

const DIAGRAM_LANGUAGES = new Set(['mermaid', 'plantuml', 'puml', 'd2', 'graphviz', 'dot']);

function addInlineSyntaxDecorations(
  lineText: string,
  lineFrom: number,
  allowGfm: boolean,
  allowExtended: boolean,
  lineOccupied: Array<[number, number]>,
  decorations: Array<{ from: number; to: number; value: Decoration }>,
): void {
  const pushHidden = (from: number, to: number): boolean => {
    if (from >= to || overlapsAny(lineOccupied, from, to)) {
      return false;
    }
    lineOccupied.push([from, to]);
    decorations.push(Decoration.replace({}).range(from, to));
    return true;
  };

  // 1. ATX Heading prefix `# ` and optional closing ` ###`
  const headingMatch = /^(\s{0,3})(#{1,6})([ \t]+)(.*)$/.exec(lineText);
  if (headingMatch !== null) {
    const hashStart = lineFrom + headingMatch[1].length;
    const prefixEnd = hashStart + headingMatch[2].length + headingMatch[3].length;
    pushHidden(hashStart, prefixEnd);
  }

  // 2. Inline code backticks `` `code` `` (scan first so formatting inside code stays hidden from regexes)
  const codeRanges: Array<[number, number]> = [];
  for (let i = 0; i < lineText.length; i += 1) {
    if (lineText[i] === '\\' && i + 1 < lineText.length) {
      i += 1;
      continue;
    }
    if (lineText[i] === '`') {
      let tickLen = 1;
      while (lineText[i + tickLen] === '`') {
        tickLen += 1;
      }
      const closeIdx = lineText.indexOf('`'.repeat(tickLen), i + tickLen);
      if (closeIdx !== -1 && closeIdx > i + tickLen) {
        const spanFrom = lineFrom + i;
        const spanTo = lineFrom + closeIdx + tickLen;
        codeRanges.push([spanFrom, spanTo]);
        pushHidden(spanFrom, spanFrom + tickLen);
        pushHidden(spanTo - tickLen, spanTo);
        i = closeIdx + tickLen - 1;
      } else {
        i += tickLen - 1;
      }
    }
  }

  const inCode = (from: number, to: number) => overlapsAny(codeRanges, from, to);

  // 3. Wikilinks [[target|alias]] / [[target]]
  if (allowExtended) {
    const wikiRe = /(?<!!)\[\[([^[\]\n]+)\]\]/g;
    let m: RegExpExecArray | null;
    while ((m = wikiRe.exec(lineText)) !== null) {
      const start = lineFrom + m.index;
      const end = start + m[0].length;
      if (inCode(start, end) || overlapsAny(lineOccupied, start, end)) {
        continue;
      }
      const inner = m[1];
      const pipeIdx = inner.indexOf('|');
      const labelStart = pipeIdx !== -1 ? start + 2 + pipeIdx + 1 : start + 2;
      const labelEnd = end - 2;
      if (labelStart < labelEnd) {
        pushHidden(start, labelStart);
        pushHidden(labelEnd, end);
        decorations.push(Decoration.mark({ class: 'cm-live-link-text' }).range(labelStart, labelEnd));
      }
    }
  }

  // 4. Standard links [label](url) (skip images, footnotes, citations, cross-refs)
  const linkRe = /(?<!!)\[([^[\]\n]+)\]\(([^)\n]+)\)/g;
  let lm: RegExpExecArray | null;
  while ((lm = linkRe.exec(lineText)) !== null) {
    const start = lineFrom + lm.index;
    const end = start + lm[0].length;
    if (inCode(start, end) || overlapsAny(lineOccupied, start, end)) {
      continue;
    }
    const labelEnd = start + 1 + lm[1].length;
    pushHidden(start, start + 1);
    pushHidden(labelEnd, end);
    decorations.push(Decoration.mark({ class: 'cm-live-link-text' }).range(start + 1, labelEnd));
  }

  // 5. Bold (**text** or __text__)
  const boldRe = /(\*\*|__)([^\s*_](?:[^*\n]*?[^\s*_])?)\1/g;
  let bm: RegExpExecArray | null;
  while ((bm = boldRe.exec(lineText)) !== null) {
    const start = lineFrom + bm.index;
    const end = start + bm[0].length;
    if (inCode(start, end) || overlapsAny(lineOccupied, start, end)) {
      continue;
    }
    pushHidden(start, start + 2);
    pushHidden(end - 2, end);
    decorations.push(Decoration.mark({ class: 'cm-md-bold' }).range(start + 2, end - 2));
  }

  // 6. Strikethrough (~~text~~)
  if (allowGfm) {
    const strikeRe = /~~([^~\n]+)~~/g;
    let sm: RegExpExecArray | null;
    while ((sm = strikeRe.exec(lineText)) !== null) {
      const start = lineFrom + sm.index;
      const end = start + sm[0].length;
      if (inCode(start, end) || overlapsAny(lineOccupied, start, end)) {
        continue;
      }
      pushHidden(start, start + 2);
      pushHidden(end - 2, end);
      decorations.push(Decoration.mark({ class: 'cm-md-strikethrough' }).range(start + 2, end - 2));
    }
  }

  // 7. Italic (*text* or _text_)
  const italicRe = /(^|[^*\w])([*_])([^\s*_](?:[^*_\n]*?[^\s*_])?)\2(?![*\w])/g;
  let im: RegExpExecArray | null;
  while ((im = italicRe.exec(lineText)) !== null) {
    const prefixLen = im[1].length;
    const start = lineFrom + im.index + prefixLen;
    const end = start + 1 + im[3].length + 1;
    if (inCode(start, end) || overlapsAny(lineOccupied, start, end)) {
      continue;
    }
    pushHidden(start, start + 1);
    pushHidden(end - 1, end);
    decorations.push(Decoration.mark({ class: 'cm-md-italic' }).range(start + 1, end - 1));
  }

  // 8. SuperMark extended inline syntax: ==highlight==, ^sup^, ~sub~
  if (allowExtended) {
    const highlightRe = /==([^=\n]+)==/g;
    let hm: RegExpExecArray | null;
    while ((hm = highlightRe.exec(lineText)) !== null) {
      const start = lineFrom + hm.index;
      const end = start + hm[0].length;
      if (inCode(start, end) || overlapsAny(lineOccupied, start, end)) {
        continue;
      }
      pushHidden(start, start + 2);
      pushHidden(end - 2, end);
      decorations.push(Decoration.mark({ class: 'cm-live-highlight' }).range(start + 2, end - 2));
    }

    const supRe = /\^([^\s^\n]+)\^/g;
    let supm: RegExpExecArray | null;
    while ((supm = supRe.exec(lineText)) !== null) {
      const start = lineFrom + supm.index;
      const end = start + supm[0].length;
      if (inCode(start, end) || overlapsAny(lineOccupied, start, end)) {
        continue;
      }
      pushHidden(start, start + 1);
      pushHidden(end - 1, end);
      decorations.push(Decoration.mark({ class: 'cm-live-sup' }).range(start + 1, end - 1));
    }

    const subRe = /(?<!~)~([^\s~\n]+)~(?!~)/g;
    let subm: RegExpExecArray | null;
    while ((subm = subRe.exec(lineText)) !== null) {
      const start = lineFrom + subm.index;
      const end = start + subm[0].length;
      if (inCode(start, end) || overlapsAny(lineOccupied, start, end)) {
        continue;
      }
      pushHidden(start, start + 1);
      pushHidden(end - 1, end);
      decorations.push(Decoration.mark({ class: 'cm-live-sub' }).range(start + 1, end - 1));
    }
  }
}

function buildDecorations(state: EditorState): DecorationSet {
  const decorations: Array<{ from: number; to: number; value: Decoration }> = [];
  const doc = state.doc;
  const standard = getMarkdownSyntaxStandard();
  const supportsGfm = standard !== 'commonmark';
  const supportsExtended = standard === 'extended' || (standard !== 'commonmark' && standard !== 'gfm');
  const elements = getLivePreviewElements();
  let inCodeBlock = false;
  const startLineNumber = yamlFrontmatterEndLine(doc) + 1;

  for (let lineNumber = startLineNumber; lineNumber <= doc.lines; lineNumber += 1) {
    const line = doc.line(lineNumber);
    const trimmed = line.text.trim();

    // Fenced diagram block (Mermaid, PlantUML, D2, Graphviz) detected before generic fence toggling
    const diagramMatch = !inCodeBlock && supportsExtended && elements.diagrams
      ? /^(```|~~~)\s*([A-Za-z0-9_-]+)\s*(?:render\b.*)?$/.exec(trimmed)
      : null;
    if (diagramMatch !== null && DIAGRAM_LANGUAGES.has(diagramMatch[2].toLowerCase())) {
      const fence = diagramMatch[1];
      const lang = diagramMatch[2].toLowerCase();
      const parts: string[] = [];
      let current = lineNumber + 1;
      let endLine = line;
      let closed = false;

      while (current <= doc.lines) {
        const nextLine = doc.line(current);
        endLine = nextLine;
        if (nextLine.text.trim().startsWith(fence)) {
          closed = true;
          break;
        }
        parts.push(nextLine.text);
        current += 1;
      }

      if (!closed) {
        inCodeBlock = true;
        continue;
      }

      const source = parts.join('\n').trim();
      const editPos = lineNumber + 1 <= doc.lines ? doc.line(lineNumber + 1).from : line.from;
      if (source.length > 0 && !isRangeRevealed(state, line.from, endLine.to)) {
        decorations.push(
          Decoration.replace({ widget: new DiagramWidget(lang, source, editPos), block: true }).range(line.from, endLine.to),
        );
      }
      lineNumber = current;
      continue;
    }

    // Fences start a line (up to 3 spaces of indent); `~~~` elsewhere in prose is not a fence.
    if (/^ {0,3}(```|~~~)/.test(line.text)) {
      inCodeBlock = !inCodeBlock;
      continue;
    }

    if (inCodeBlock) {
      continue;
    }

    // Multi-line or standalone display math (`$$ ... $$`)
    if (trimmed.startsWith('$$') && supportsExtended && elements.math) {
      const leadingSpaces = line.text.indexOf('$$');
      const closeOnSameLine = trimmed.indexOf('$$', 2);

      if (closeOnSameLine !== -1) {
        const latex = trimmed.slice(2, closeOnSameLine).trim();
        const trailing = trimmed.slice(closeOnSameLine + 2).trim();
        if (latex.length > 0) {
          if (trailing.length === 0) {
            if (!isRangeRevealed(state, line.from, line.to)) {
              decorations.push(
                Decoration.replace({
                  widget: new MathWidget(latex, true, line.from + leadingSpaces + 2),
                  block: true,
                }).range(line.from, line.to),
              );
            }
            continue;
          }
          // Single-line `$$ ... $$ (8.1)` or `[#eq:...]` with trailing annotation on same line
          const spanFrom = line.from + leadingSpaces;
          const spanTo = spanFrom + closeOnSameLine + 2;
          if (!isLineRevealed(state, line) && !isRangeRevealed(state, spanFrom, spanTo)) {
            decorations.push(
              Decoration.replace({
                widget: new MathWidget(latex, false, spanFrom + 2),
              }).range(spanFrom, spanTo),
            );
          }
          continue;
        }
      } else {
        const startLine = line;
        let endLine = line;
        let closed = false;
        const parts: string[] = [];
        const opener = trimmed.slice(2).trim();
        if (opener.length > 0) {
          parts.push(opener);
        }

        let current = lineNumber + 1;
        while (current <= doc.lines) {
          const nextLine = doc.line(current);
          const nextTrimmed = nextLine.text.trim();
          endLine = nextLine;
          if (nextTrimmed.endsWith('$$')) {
            const inner = nextTrimmed.slice(0, -2).trim();
            if (inner.length > 0) {
              parts.push(inner);
            }
            closed = true;
            break;
          }
          parts.push(nextLine.text);
          current += 1;
        }

        if (closed) {
          const latex = parts.join('\n').trim();
          const editPos = lineNumber + 1 <= doc.lines ? doc.line(lineNumber + 1).from : startLine.from;
          if (latex.length > 0 && !isRangeRevealed(state, startLine.from, endLine.to)) {
            decorations.push(
              Decoration.replace({
                widget: new MathWidget(latex, true, editPos),
                block: true,
              }).range(startLine.from, endLine.to),
            );
          }
          lineNumber = current;
          continue;
        }
      }
    }

    // SuperMark Callout block (`> [!TYPE][+-]? Title` + contiguous `>` lines)
    if (elements.callouts && supportsExtended && /^ {0,3}>\s*\[!([\w-]+)\]([+-])?(?:[ \t]+(.*?))?[ \t]*$/.test(line.text)) {
      const calloutLines: string[] = [line.text];
      const calloutFroms: number[] = [line.from];
      let endLine = line;
      let current = lineNumber + 1;
      let lastWasText = true;
      let nestedFence: string | null = null;

      while (current <= doc.lines) {
        const nextLine = doc.line(current);
        const quoteMatch = /^ {0,3}> ?(.*)$/.exec(nextLine.text);
        if (quoteMatch !== null) {
          const inner = quoteMatch[1];
          const fenceMatch = /^ {0,3}(`{3,}|~{3,})/.exec(inner);
          if (fenceMatch !== null) {
            if (nestedFence === null) {
              nestedFence = fenceMatch[1][0];
            } else if (fenceMatch[1][0] === nestedFence) {
              nestedFence = null;
            }
          }
          calloutLines.push(nextLine.text);
          calloutFroms.push(nextLine.from);
          endLine = nextLine;
          lastWasText = inner.trim().length > 0 && nestedFence === null;
          current += 1;
        } else if (lastWasText && !isBlockStarterForQuoteLazyLine(nextLine.text)) {
          calloutLines.push(nextLine.text);
          calloutFroms.push(nextLine.from);
          endLine = nextLine;
          current += 1;
        } else {
          break;
        }
      }

      if (!isRangeRevealed(state, line.from, endLine.to)) {
        decorations.push(
          Decoration.replace({
            widget: new SuperMarkBlockWidget(calloutLines.join('\n'), calloutFroms, 'callout'),
            block: true,
          }).range(line.from, endLine.to),
        );
      }
      lineNumber = current - 1;
      continue;
    }

    // SuperMark Fenced Div / Tabset (`::: ... :::`)
    const fencedDivOpen = elements.callouts && supportsExtended
      ? /^ {0,3}(:{3,})[ \t]+(.+?)\s*$/.exec(line.text)
      : null;
    if (fencedDivOpen !== null) {
      const openColons = fencedDivOpen[1].length;
      const divLines: string[] = [line.text];
      const divFroms: number[] = [line.from];
      let depth = 1;
      let current = lineNumber + 1;
      let endLine = line;
      let closed = false;

      while (current <= doc.lines) {
        const nextLine = doc.line(current);
        divLines.push(nextLine.text);
        divFroms.push(nextLine.from);
        endLine = nextLine;
        const divLine = /^ {0,3}(:{3,})(.*)$/.exec(nextLine.text);
        if (divLine !== null) {
          const isBare = divLine[2].replace(/:+$/, '').trim().length === 0;
          if (!isBare) {
            depth += 1;
          } else if (depth > 1) {
            depth -= 1;
          } else if (divLine[1].length >= openColons) {
            closed = true;
            break;
          } else {
            depth += 1;
          }
        }
        current += 1;
      }

      if (closed) {
        if (!isRangeRevealed(state, line.from, endLine.to)) {
          decorations.push(
            Decoration.replace({
              widget: new SuperMarkBlockWidget(divLines.join('\n'), divFroms, 'div'),
              block: true,
            }).range(line.from, endLine.to),
          );
        }
        lineNumber = current;
        continue;
      }
    }

    // SuperMark Grid Table (`+---+---+`)
    if (supportsExtended && elements.tables && isGridTableBorder(line.text)) {
      const gridLines: string[] = [line.text];
      const gridFroms: number[] = [line.from];
      let current = lineNumber + 1;
      let hasRow = false;
      let lastBorderIdx = -1;

      while (current <= doc.lines) {
        const nextLine = doc.line(current);
        const nextTrim = nextLine.text.trim();
        if (isGridTableBorder(nextLine.text)) {
          gridLines.push(nextLine.text);
          gridFroms.push(nextLine.from);
          lastBorderIdx = gridLines.length - 1;
          current += 1;
        } else if (nextTrim.startsWith('|') && nextTrim.endsWith('|')) {
          gridLines.push(nextLine.text);
          gridFroms.push(nextLine.from);
          hasRow = true;
          current += 1;
        } else {
          break;
        }
      }

      if (hasRow && lastBorderIdx > 0) {
        // Trim any trailing non-border pipe lines and attach optional post-table caption.
        gridLines.length = lastBorderIdx + 1;
        gridFroms.length = lastBorderIdx + 1;
        let endLineNum = lineNumber + lastBorderIdx;
        if (endLineNum + 1 <= doc.lines && isPostTableCaptionLine(doc.line(endLineNum + 1).text)) {
          endLineNum += 1;
          const capLine = doc.line(endLineNum);
          gridLines.push(capLine.text);
          gridFroms.push(capLine.from);
        }
        const tableEnd = doc.line(endLineNum).to;
        if (!isRangeRevealed(state, line.from, tableEnd)) {
          decorations.push(
            Decoration.replace({
              widget: new SuperMarkBlockWidget(gridLines.join('\n'), gridFroms, 'table'),
              block: true,
            }).range(line.from, tableEnd),
          );
        }
        lineNumber = endLineNum;
        continue;
      }
    }

    // SuperMark & GFM pipe table (multi-row headers, ^/</> cell merges, checkboxes, captions)
    if (isTableRow(line.text) && supportsGfm) {
      const sepLineNum = findPipeTableSeparatorLine(doc, lineNumber);
      if (sepLineNum !== null) {
        const headerLines: string[] = [];
        const lineFroms: number[] = [];
        for (let h = lineNumber; h < sepLineNum; h += 1) {
          const hLine = doc.line(h);
          headerLines.push(hLine.text);
          lineFroms.push(hLine.from);
        }
        const sepLine = doc.line(sepLineNum);
        lineFroms.push(sepLine.from);

        const rows: string[] = [];
        let current = sepLineNum + 1;
        while (current <= doc.lines) {
          const rowLine = doc.line(current);
          if (!isTableRow(rowLine.text)) {
            break;
          }
          rows.push(rowLine.text);
          lineFroms.push(rowLine.from);
          current += 1;
        }

        let captionLine: string | null = null;
        if (supportsExtended && current <= doc.lines && isPostTableCaptionLine(doc.line(current).text)) {
          const cap = doc.line(current);
          captionLine = cap.text;
          lineFroms.push(cap.from);
          current += 1;
        }

        const tableEnd = doc.line(current - 1).to;
        if (elements.tables && !isRangeRevealed(state, line.from, tableEnd)) {
          decorations.push(
            Decoration.replace({
              widget: new TableWidget(headerLines, sepLine.text, rows, captionLine, lineFroms),
              block: true,
            }).range(line.from, tableEnd),
          );
        }
        lineNumber = current - 1;
        continue;
      }
    }

    // Standalone image line (`![alt](src "title"){attrs} [#fig:id]` or `![[img.png]]`)
    const lineImages = elements.images ? findImageSpans(line.text, supportsExtended) : [];
    if (elements.images && lineImages.length === 1) {
      const imgSpan = lineImages[0];
      const before = line.text.slice(0, imgSpan.start).trim();
      const after = line.text.slice(imgSpan.end).trim();
      const onlyTrailingRef = after === '' || /^\[#[^\]\s]+\]$/.test(after);
      if (before === '' && onlyTrailingRef) {
        const altPos = line.from + imgSpan.start + 2;
        const urlPos = line.from + imgSpan.urlStart;
        if (!isRangeRevealed(state, line.from, line.to)) {
          decorations.push(
            Decoration.replace({
              widget: new ImageWidget(
                imgSpan.src,
                imgSpan.alt,
                imgSpan.caption,
                imgSpan.width,
                true,
                altPos,
                urlPos,
                false,
              ),
              block: true,
            }).range(line.from, line.to),
          );
        } else {
          // Keep the raw Markdown source editable on top with the live image preview right below it,
          // avoiding a jarring layout collapse when clicking into an image link to edit it.
          decorations.push(
            Decoration.widget({
              widget: new ImageWidget(
                imgSpan.src,
                imgSpan.alt,
                imgSpan.caption,
                imgSpan.width,
                true,
                altPos,
                urlPos,
                true,
              ),
              block: true,
              side: 1,
            }).range(line.to),
          );
        }
        continue;
      }
    }

    // Standalone note embed `![[note]]` / `![[note#heading]]`
    const noteEmbedMatch = supportsExtended && elements.embeds ? /^\s*!\[\[([^[\]\n]+)\]\]\s*$/.exec(line.text) : null;
    if (noteEmbedMatch !== null) {
      const rawTarget = noteEmbedMatch[1].trim();
      const filePart = rawTarget.split('|')[0].split('#')[0].trim();
      if (!WIKI_IMAGE_EXT.test(filePart)) {
        if (!isRangeRevealed(state, line.from, line.to)) {
          decorations.push(
            Decoration.replace({
              widget: new NoteEmbedWidget(rawTarget, line.from + line.text.indexOf('![[') + 3),
              block: true,
            }).range(line.from, line.to),
          );
        }
        continue;
      }
    }

    if (isLineRevealed(state, line)) {
      continue;
    }

    const lineOccupied: Array<[number, number]> = [];

    // Horizontal rule (skip Setext H2 `---` underline under a paragraph line)
    if (elements.callouts && /^([*\-_])(\s*\1){2,}\s*$/.test(trimmed)) {
      const isSetextDash = /^-+$/.test(trimmed.replace(/\s+/g, '')) &&
        lineNumber > startLineNumber &&
        isLikelySetextParagraphLine(doc.line(lineNumber - 1).text);
      if (!isSetextDash) {
        decorations.push(Decoration.replace({ widget: new HrWidget(line.from) }).range(line.from, line.to));
        continue;
      }
    }

    // Task list checkbox (GFM `[ ]`/`[x]` + SuperMark extended `[/]`/`[-]`)
    const taskMatch = elements.tasks && supportsGfm ? /^(\s*)[-*+](\s+)\[([ xX/-])\](\s+)/.exec(line.text) : null;
    if (taskMatch !== null) {
      const marker = taskMatch[3];
      const prefix = taskMatch[0];
      const bracketIndex = prefix.indexOf('[');
      const from = line.from + bracketIndex;
      const to = from + 3;
      if (marker === ' ' || marker === 'x' || marker === 'X') {
        lineOccupied.push([from, to]);
        decorations.push(Decoration.replace({ widget: new CheckboxWidget(marker.toLowerCase() === 'x', line.from) }).range(from, to));
      } else if (supportsExtended && (marker === '/' || marker === '-')) {
        lineOccupied.push([from, to]);
        decorations.push(
          Decoration.replace({
            widget: new ExtendedCheckboxWidget(marker === '/' ? 'doing' : 'cancelled', line.from),
          }).range(from, to),
        );
      }
    }

    // Standard blockquote visual bar (SuperMark callouts are rendered as full block widgets above)
    if (elements.callouts) {
      const quoteMatch = /^(\s*>+(?:\s*>)*)(\s?)/.exec(line.text);
      if (quoteMatch !== null) {
        const depth = (quoteMatch[1].match(/>/g) ?? []).length;
        const from = line.from;
        const to = Math.min(line.from + quoteMatch[0].length, line.to);
        decorations.push(Decoration.line({ class: 'cm-live-quote' }).range(line.from, line.from));
        if (from < to && !overlapsAny(lineOccupied, from, to)) {
          lineOccupied.push([from, to]);
          decorations.push(Decoration.replace({ widget: new QuoteBarWidget(depth) }).range(from, to));
        }
      }
    }

    // Inline images
    if (elements.images) {
      for (const imgSpan of lineImages) {
        const from = line.from + imgSpan.start;
        const to = line.from + imgSpan.end;
        if (!isRangeRevealed(state, from, to) && !overlapsAny(lineOccupied, from, to)) {
          lineOccupied.push([from, to]);
          decorations.push(
            Decoration.replace({
              widget: new ImageWidget(
                imgSpan.src,
                imgSpan.alt,
                imgSpan.caption,
                imgSpan.width,
                false,
                from + 2,
                line.from + imgSpan.urlStart,
                false,
              ),
            }).range(from, to),
          );
        }
      }
    }

    // Inline math
    if (supportsExtended && elements.math) {
      for (const span of findInlineMathSpans(line.text)) {
        const from = line.from + span.start;
        const to = line.from + span.end;
        if (!isRangeRevealed(state, from, to) && !overlapsAny(lineOccupied, from, to)) {
          lineOccupied.push([from, to]);
          decorations.push(Decoration.replace({ widget: new MathWidget(span.latex, false, from + 1) }).range(from, to));
        }
      }
    }

    // Hide Markdown syntax markers (`# `, `**`, `*`, `~~`, `` ` ``, links) on inactive lines
    if (elements.inlineSyntax) {
      addInlineSyntaxDecorations(
        line.text,
        line.from,
        supportsGfm,
        supportsExtended,
        lineOccupied,
        decorations,
      );
    }
  }

  return Decoration.set(decorations, true);
}

export function createLivePreviewExtension(): Extension {
  const decoField = StateField.define<DecorationSet>({
    create(state) {
      return buildDecorations(state);
    },
    update(decorations, transaction) {
      const hasLockEffect = transaction.effects.some(e => e.is(setPointerLockEffect));
      if (transaction.docChanged || transaction.selection || hasLockEffect) {
        return buildDecorations(transaction.state);
      }
      return decorations;
    },
    provide: f => EditorView.decorations.from(f),
  });

  const pointerLockPlugin = ViewPlugin.fromClass(class {
    private readonly release: () => void;
    private readonly onMouseDown: (event: MouseEvent) => void;

    constructor(private readonly view: EditorView) {
      this.release = () => {
        const current = this.view.state.field(pointerLockField, false);
        if (current !== null && current !== undefined) {
          this.view.dispatch({ effects: setPointerLockEffect.of(null) });
        }
      };
      this.onMouseDown = (event: MouseEvent) => {
        if (event.button !== 0 || event.shiftKey) {
          return;
        }
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (target === null) {
          return;
        }
        if (target.closest('.cm-live-image-wrap, .cm-live-table-wrap, .cm-live-mermaid, .cm-live-math, .cm-live-embed, .cm-live-supermark-block, .cm-live-hr, .cm-live-checkbox, .cm-live-checkbox-ext') !== null) {
          return;
        }
        const lockedLines = new Set<number>();
        for (const range of this.view.state.selection.ranges) {
          const startLine = this.view.state.doc.lineAt(range.from).number;
          const endLine = this.view.state.doc.lineAt(range.to).number;
          for (let ln = startLine; ln <= endLine; ln += 1) {
            lockedLines.add(ln);
          }
        }
        this.view.dispatch({ effects: setPointerLockEffect.of({ lockedLines }) });
      };
      this.view.contentDOM.addEventListener('mousedown', this.onMouseDown, true);
      window.addEventListener('mouseup', this.release, true);
      window.addEventListener('pointerup', this.release, true);
      window.addEventListener('dragend', this.release, true);
      window.addEventListener('pointercancel', this.release, true);
      window.addEventListener('blur', this.release);
      document.addEventListener('visibilitychange', this.release);
    }

    destroy(): void {
      this.view.contentDOM.removeEventListener('mousedown', this.onMouseDown, true);
      window.removeEventListener('mouseup', this.release, true);
      window.removeEventListener('pointerup', this.release, true);
      window.removeEventListener('dragend', this.release, true);
      window.removeEventListener('pointercancel', this.release, true);
      window.removeEventListener('blur', this.release);
      document.removeEventListener('visibilitychange', this.release);
    }
  });

  const stepIntoBlock = (view: EditorView, forward: boolean): boolean => {
    const state = view.state;
    const sel = state.selection;
    if (sel.ranges.length !== 1 || !sel.main.empty) {
      return false;
    }
    const range = sel.main;
    const currentLine = state.doc.lineAt(range.head);
    const nextLineNum = currentLine.number + (forward ? 1 : -1);
    if (nextLineNum < 1 || nextLineNum > state.doc.lines) {
      return false;
    }
    const moved = view.moveVertically(range, forward);
    const movedLine = state.doc.lineAt(moved.head);
    if (movedLine.number === currentLine.number) {
      return false;
    }

    const targetLine = state.doc.line(nextLineNum);
    const decos = state.field(decoField, false);
    if (decos === undefined) {
      return false;
    }
    const blocks: Array<{ from: number; to: number }> = [];
    decos.between(targetLine.from, targetLine.to, (from, to, value) => {
      if (from < to && value.spec.block === true) {
        blocks.push({ from, to });
      }
    });
    if (blocks.length === 0) {
      return false;
    }
    const found = blocks[0];
    const skippedOrAtFarEnd = forward
      ? moved.head > targetLine.to || moved.head === found.to
      : moved.head < targetLine.from || moved.head === found.from;
    if (!skippedOrAtFarEnd) {
      return false;
    }
    view.dispatch({
      selection: { anchor: targetLine.from },
      effects: setPointerLockEffect.of(null),
      scrollIntoView: true,
    });
    return true;
  };

  const arrowKeymap = Prec.high(keymap.of([
    { key: 'ArrowDown', run: view => stepIntoBlock(view, true) },
    { key: 'ArrowUp', run: view => stepIntoBlock(view, false) },
  ]));

  const keydownRelease = EditorView.domEventHandlers({
    keydown(_event, view) {
      const current = view.state.field(pointerLockField, false);
      if (current !== null && current !== undefined) {
        view.dispatch({ effects: setPointerLockEffect.of(null) });
      }
      return false;
    },
  });

  return [pointerLockField, decoField, pointerLockPlugin, arrowKeymap, keydownRelease];
}

// ---------------------------------------------------------------------------------------------
// Hybrid View enables live preview inside the editor while Edit, Preview, and Split View keep
// plain Markdown source in the editor pane. Controlled from View → Hybrid View.
// ---------------------------------------------------------------------------------------------

export interface LivePreviewElements {
  tables: boolean;
  images: boolean;
  diagrams: boolean;
  math: boolean;
  embeds: boolean;
  callouts: boolean;
  tasks: boolean;
  inlineSyntax: boolean;
}

export const DEFAULT_LIVE_PREVIEW_ELEMENTS: LivePreviewElements = {
  tables: true,
  images: true,
  diagrams: true,
  math: true,
  embeds: true,
  callouts: true,
  tasks: true,
  inlineSyntax: true,
};

export function normalizeLivePreviewElements(raw: unknown): LivePreviewElements {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const flag = (key: keyof LivePreviewElements) =>
    typeof obj[key] === 'boolean' ? (obj[key] as boolean) : DEFAULT_LIVE_PREVIEW_ELEMENTS[key];
  return {
    tables: flag('tables'),
    images: flag('images'),
    diagrams: flag('diagrams'),
    math: flag('math'),
    embeds: flag('embeds'),
    callouts: flag('callouts'),
    tasks: flag('tasks'),
    inlineSyntax: flag('inlineSyntax'),
  };
}

export function getLivePreviewElements(): LivePreviewElements {
  const cfg = (window as unknown as { config?: { livePreviewElements?: unknown } }).config;
  return normalizeLivePreviewElements(cfg?.livePreviewElements);
}

export function setLivePreviewElements(elements: Partial<LivePreviewElements>): boolean {
  const next = normalizeLivePreviewElements({
    ...getLivePreviewElements(),
    ...elements,
  });
  const nextKey = JSON.stringify(next);
  (window.config as { livePreviewElements?: LivePreviewElements }).livePreviewElements = next;
  if (lastAppliedElementsKey === nextKey) {
    return false;
  }
  lastAppliedElementsKey = nextKey;
  reconfigureLivePreviewForDocument();
  return true;
}

const livePreviewCompartment = new Compartment();

let lastAppliedLivePreview: boolean | null = null;
let lastAppliedElementsKey: string | null = null;

function configuredLivePreview(): boolean {
  return (window.config as { livePreview?: unknown } | undefined)?.livePreview === true;
}

function isSplitMode(): boolean {
  return typeof document !== 'undefined' && document.body.classList.contains('markedit-mode-split');
}

function shouldLivePreviewBeActive(): boolean {
  return configuredLivePreview() && !isSplitMode() && isMarkdownFilePath(getDocumentPath());
}

function tryGetLiveEditorView(): EditorView | null {
  const candidate: unknown = (window as unknown as { editor?: unknown }).editor;
  if (typeof candidate !== 'object' || candidate === null) {
    return null;
  }
  const view = candidate as { dispatch?: unknown; state?: { field?: unknown } };
  if (typeof view.dispatch !== 'function' || typeof view.state?.field !== 'function') {
    return null;
  }
  return candidate as EditorView;
}

function isLivePreviewActiveInView(editor: EditorView): boolean {
  return editor.state.field(pointerLockField, false) !== undefined;
}

function activeLivePreviewExtension(): Extension {
  return shouldLivePreviewBeActive()
    ? createLivePreviewExtension()
    : [];
}

/** The editor extension slot; starts off unless Hybridview is enabled for Markdown. */
export function livePreviewExtension(): Extension {
  return livePreviewCompartment.of(activeLivePreviewExtension());
}

export function isEditorLivePreview(): boolean {
  return configuredLivePreview();
}

export function reconfigureLivePreviewForDocument(): void {
  const editor = tryGetLiveEditorView();
  if (editor === null) {
    return;
  }
  const wasActive = isLivePreviewActiveInView(editor);
  const shouldBeActive = shouldLivePreviewBeActive();
  if (!wasActive && !shouldBeActive) {
    return;
  }
  editor.dispatch({ effects: livePreviewCompartment.reconfigure(activeLivePreviewExtension()) });
  if (shouldBeActive) {
    lastAppliedElementsKey = JSON.stringify(getLivePreviewElements());
  }
}

/** Turns live preview on or off in this window and reconfigures only when the active state changes. */
export function setEditorLivePreview(enabled: boolean): boolean {
  const editor = tryGetLiveEditorView();
  const wasActive = editor !== null ? isLivePreviewActiveInView(editor) : false;
  const prevApplied = lastAppliedLivePreview;
  (window.config as { livePreview?: boolean }).livePreview = enabled;
  lastAppliedLivePreview = enabled;
  const shouldBeActive = shouldLivePreviewBeActive();
  const compartmentChanged = wasActive !== shouldBeActive;
  if (editor !== null && compartmentChanged) {
    editor.dispatch({ effects: livePreviewCompartment.reconfigure(activeLivePreviewExtension()) });
    if (shouldBeActive) {
      lastAppliedElementsKey = JSON.stringify(getLivePreviewElements());
    }
  }
  return compartmentChanged || (prevApplied !== null && prevApplied !== enabled);
}
