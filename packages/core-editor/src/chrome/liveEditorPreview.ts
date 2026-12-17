import { EditorView, Decoration, DecorationSet, WidgetType } from '@codemirror/view';
import { Compartment, StateField, type EditorState, type Extension } from '@codemirror/state';
import { isMarkdownFilePath } from '../common/documentKind';
import { getDocumentPath, resolvePreviewImages } from '../common/documentPath';
import { getMarkdownSyntaxStandard, renderMath, renderMermaid } from '../modules/markdown-renderer';

/**
 * Inclusive range overlap check so placing the cursor at the very start or end of a
 * decorated span or line (including via ArrowUp/ArrowDown or clicking a widget) unfolds
 * the raw Markdown for editing.
 */
function isRangeActive(state: EditorState, from: number, to: number): boolean {
  return state.selection.ranges.some(range => range.from <= to && range.to >= from);
}

function isLineActive(state: EditorState, line: { from: number; to: number }): boolean {
  return isRangeActive(state, line.from, line.to);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeLinkHref(href: string): boolean {
  const trimmed = href.trim().toLowerCase();
  if (trimmed === '' || trimmed.startsWith('javascript:') || trimmed.startsWith('vbscript:') || trimmed.startsWith('data:')) {
    return false;
  }
  return true;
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

function formatPlainInlineSegment(segment: string): string {
  let html = escapeHtml(segment);
  html = html.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, (_match, alt: string, url: string, title?: string) => {
    const unescapedUrl = url.replace(/&amp;/g, '&');
    if (!isSafeImageSrc(unescapedUrl)) {
      return alt;
    }
    const titleAttr = title !== undefined && title !== '' ? ` title="${title}"` : '';
    return `<img class="cm-live-table-img" src="${escapeHtml(unescapedUrl)}" alt="${alt}"${titleAttr}>`;
  });
  html = html.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_match, label: string, url: string) => {
    const unescapedUrl = url.replace(/&amp;/g, '&');
    if (!isSafeLinkHref(unescapedUrl)) {
      return label;
    }
    return `<a href="${escapeHtml(unescapedUrl)}">${label}</a>`;
  });
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  html = html.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  html = html.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  html = html.replace(/(^|[^_])_([^_\n]+)_(?!_)/g, '$1<em>$2</em>');
  return html;
}

function renderCellInlineHtml(cell: string): string {
  const tokenRegex = /`([^`]+)`|(?<!\\)\$([^\s$][^$]*?)\$/g;
  let result = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(cell)) !== null) {
    if (match.index > lastIndex) {
      result += formatPlainInlineSegment(cell.slice(lastIndex, match.index));
    }
    if (match[0].startsWith('`')) {
      result += `<code>${escapeHtml(match[1])}</code>`;
    } else {
      result += renderMath(match[2], false);
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < cell.length) {
    result += formatPlainInlineSegment(cell.slice(lastIndex));
  }
  return result;
}

function renderTableHtml(header: string, separator: string, rows: string[]): string {
  const headerCells = parseInlineCells(header);
  const separatorCells = parseInlineCells(separator);
  const aligns = separatorCells.map(cell => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) {
      return 'center';
    }
    if (right) {
      return 'right';
    }
    return 'left';
  });

  const renderCells = (cells: string[], tag: string) => cells.map((cell, index) => {
    const align = aligns[index] ?? 'left';
    return `<${tag} style="text-align: ${align}">${renderCellInlineHtml(cell)}</${tag}>`;
  }).join('');

  const bodyRows = rows.map(row => `<tr>${renderCells(parseInlineCells(row), 'td')}</tr>`).join('');
  return `<table class="cm-live-table"><thead><tr>${renderCells(headerCells, 'th')}</tr></thead><tbody>${bodyRows}</tbody></table>`;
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
  element.addEventListener('mousedown', event => {
    if (event.button !== 0 || event.shiftKey) {
      return;
    }
    const maxPos = view.state.doc.length;
    const anchor = Math.max(0, Math.min(getTargetPos(event, view), maxPos));
    event.preventDefault();
    event.stopPropagation();
    view.focus();
    view.dispatch({
      selection: { anchor },
      scrollIntoView: true,
    });
  });
}

function isPrimaryClickEvent(event: Event): boolean {
  if (event.type === 'click') {
    return true;
  }
  if (event.type === 'mousedown') {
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

class MermaidWidget extends WidgetType {
  constructor(
    private readonly source: string,
    private readonly editPos: number,
  ) {
    super();
  }

  override eq(other: MermaidWidget): boolean {
    return this.source === other.source && this.editPos === other.editPos;
  }

  override ignoreEvent(event: Event): boolean {
    return isPrimaryClickEvent(event);
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.className = 'cm-live-mermaid';
    wrapper.innerHTML = renderMermaid(this.source);
    attachClickToEdit(wrapper, view, () => this.editPos);
    return wrapper;
  }
}

class TableWidget extends WidgetType {
  constructor(
    private readonly header: string,
    private readonly separator: string,
    private readonly rows: string[],
    private readonly lineFroms: number[],
  ) {
    super();
  }

  override eq(other: TableWidget): boolean {
    return (
      this.header === other.header &&
      this.separator === other.separator &&
      arrayEqual(this.rows, other.rows) &&
      arrayEqual(this.lineFroms, other.lineFroms)
    );
  }

  override ignoreEvent(event: Event): boolean {
    return isPrimaryClickEvent(event);
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.className = 'cm-live-table-wrap';
    wrapper.innerHTML = renderTableHtml(this.header, this.separator, this.rows);
    resolvePreviewImages(wrapper);

    attachClickToEdit(wrapper, view, event => {
      const target = event.target as HTMLElement | null;
      const cell = target?.closest('th, td') as HTMLTableCellElement | null;
      const tr = cell?.closest('tr') as HTMLTableRowElement | null;
      let rowIdx = 0;
      let colIdx = 0;
      if (tr !== null) {
        if (tr.closest('thead') !== null) {
          rowIdx = 0;
        } else {
          const tbody = tr.closest('tbody');
          const bodyIndex = tbody !== null ? Array.from(tbody.rows).indexOf(tr) : 0;
          rowIdx = Math.max(0, bodyIndex) + 1;
        }
        if (cell !== null) {
          colIdx = Math.max(0, cell.cellIndex);
        }
      }
      const clampedRow = Math.max(0, Math.min(rowIdx, this.lineFroms.length - 1));
      const targetLineFrom = this.lineFroms.length > 0 ? this.lineFroms[clampedRow] : 0;
      const liveLine = view.state.doc.lineAt(Math.min(targetLineFrom, view.state.doc.length));
      return cellEditPosition(liveLine.text, liveLine.from, colIdx);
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
    private readonly editPos: number,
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
      this.editPos === other.editPos
    );
  }

  override ignoreEvent(event: Event): boolean {
    return isPrimaryClickEvent(event);
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement(this.blockMode ? 'figure' : 'span');
    wrapper.className = this.blockMode
      ? 'cm-live-image-wrap'
      : 'cm-live-image-wrap is-inline';

    const img = document.createElement('img');
    img.src = this.src;
    img.alt = this.alt;
    if (this.caption !== '') {
      img.title = this.caption;
    }
    if (this.width !== '') {
      img.style.width = this.width;
    }
    img.addEventListener('error', () => {
      if (wrapper.querySelector('.cm-live-image-fallback') !== null) {
        return;
      }
      img.style.display = 'none';
      const fallback = document.createElement('span');
      fallback.className = 'cm-live-image-fallback';
      fallback.textContent = `Image not found: ${this.alt || this.src}`;
      wrapper.appendChild(fallback);
    });
    wrapper.appendChild(img);

    if (this.blockMode && this.caption !== '') {
      const figcaption = document.createElement('figcaption');
      figcaption.className = 'cm-live-image-caption';
      figcaption.textContent = this.caption;
      wrapper.appendChild(figcaption);
    }

    resolvePreviewImages(wrapper);
    attachClickToEdit(wrapper, view, () => this.editPos);
    return wrapper;
  }
}

class CalloutBadgeWidget extends WidgetType {
  constructor(private readonly type: string) {
    super();
  }

  override eq(other: CalloutBadgeWidget): boolean {
    return this.type === other.type;
  }

  toDOM(): HTMLElement {
    const badge = document.createElement('span');
    badge.className = 'cm-live-callout-badge';
    badge.textContent = this.type.toUpperCase();
    return badge;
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
          spans.push({ start: i, end: close + 2, src: target, alt, caption: '', width });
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

function buildDecorations(state: EditorState): DecorationSet {
  const decorations: Array<{ from: number; to: number; value: Decoration }> = [];
  const doc = state.doc;
  const standard = getMarkdownSyntaxStandard();
  const supportsGfm = standard !== 'commonmark';
  const supportsExtended = standard === 'extended' || (standard !== 'commonmark' && standard !== 'gfm');
  let inCodeBlock = false;
  const startLineNumber = yamlFrontmatterEndLine(doc) + 1;

  for (let lineNumber = startLineNumber; lineNumber <= doc.lines; lineNumber += 1) {
    const line = doc.line(lineNumber);
    const trimmed = line.text.trim();

    // Mermaid fenced block must be detected before generic fence toggling and before
    // active-line short-circuit so multi-line blocks always stay balanced.
    const mermaidMatch = !inCodeBlock && supportsExtended ? /^(```|~~~)\s*mermaid\s*$/.exec(trimmed) : null;
    if (mermaidMatch !== null) {
      const fence = mermaidMatch[1];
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
      if (source.length > 0 && !isRangeActive(state, line.from, endLine.to)) {
        decorations.push(Decoration.replace({ widget: new MermaidWidget(source, editPos), block: true }).range(line.from, endLine.to));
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
    if (trimmed.startsWith('$$') && supportsExtended) {
      const leadingSpaces = line.text.indexOf('$$');
      const closeOnSameLine = trimmed.indexOf('$$', 2);

      if (closeOnSameLine !== -1) {
        const latex = trimmed.slice(2, closeOnSameLine).trim();
        const trailing = trimmed.slice(closeOnSameLine + 2).trim();
        if (latex.length > 0) {
          if (trailing.length === 0) {
            if (!isRangeActive(state, line.from, line.to)) {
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
          if (!isLineActive(state, line) && !isRangeActive(state, spanFrom, spanTo)) {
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
          if (latex.length > 0 && !isRangeActive(state, startLine.from, endLine.to)) {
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

    // GFM table (parsed unconditionally so cursor inside any row unfolds the whole table cleanly)
    if (isTableRow(line.text) && supportsGfm) {
      const header = line.text;
      const nextLine = lineNumber + 1 <= doc.lines ? doc.line(lineNumber + 1) : null;
      if (nextLine !== null && isTableSeparator(nextLine.text)) {
        const rows: string[] = [];
        const lineFroms: number[] = [line.from];
        let current = lineNumber + 2;
        while (current <= doc.lines) {
          const rowLine = doc.line(current);
          if (!isTableRow(rowLine.text)) {
            break;
          }
          rows.push(rowLine.text);
          lineFroms.push(rowLine.from);
          current += 1;
        }

        const tableEnd = rows.length > 0 ? doc.line(current - 1).to : nextLine.to;
        if (!isRangeActive(state, line.from, tableEnd)) {
          decorations.push(
            Decoration.replace({
              widget: new TableWidget(header, nextLine.text, rows, lineFroms),
              block: true,
            }).range(line.from, tableEnd),
          );
        }
        lineNumber = current - 1;
        continue;
      }
    }

    // Standalone image line (`![alt](src "title"){attrs} [#fig:id]` or `![[img.png]]`)
    const lineImages = findImageSpans(line.text, supportsExtended);
    if (lineImages.length === 1) {
      const imgSpan = lineImages[0];
      const before = line.text.slice(0, imgSpan.start).trim();
      const after = line.text.slice(imgSpan.end).trim();
      const onlyTrailingRef = after === '' || /^\[#[^\]\s]+\]$/.test(after);
      if (before === '' && onlyTrailingRef) {
        if (!isRangeActive(state, line.from, line.to)) {
          decorations.push(
            Decoration.replace({
              widget: new ImageWidget(
                imgSpan.src,
                imgSpan.alt,
                imgSpan.caption,
                imgSpan.width,
                true,
                line.from + imgSpan.start + 2,
              ),
              block: true,
            }).range(line.from, line.to),
          );
        }
        continue;
      }
    }

    if (isLineActive(state, line)) {
      continue;
    }

    const lineOccupied: Array<[number, number]> = [];

    // Horizontal rule (skip Setext H2 `---` underline under a paragraph line)
    if (/^([*\-_])(\s*\1){2,}\s*$/.test(trimmed)) {
      const isSetextDash = /^-+$/.test(trimmed.replace(/\s+/g, '')) &&
        lineNumber > startLineNumber &&
        isLikelySetextParagraphLine(doc.line(lineNumber - 1).text);
      if (!isSetextDash) {
        decorations.push(Decoration.replace({ widget: new HrWidget(line.from) }).range(line.from, line.to));
        continue;
      }
    }

    // Task list checkbox
    const taskMatch = /^(\s*)[-*+](\s+)\[([ xX])\](\s+)/.exec(line.text);
    if (taskMatch !== null && supportsGfm) {
      const checked = taskMatch[3].toLowerCase() === 'x';
      const prefix = taskMatch[0];
      const bracketIndex = prefix.indexOf('[');
      const from = line.from + bracketIndex;
      const to = from + 3;
      lineOccupied.push([from, to]);
      decorations.push(Decoration.replace({ widget: new CheckboxWidget(checked, line.from) }).range(from, to));
    }

    // Callout badge
    const calloutMatch = /^(\s*>\s*)\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/.exec(line.text);
    if (calloutMatch !== null && supportsExtended) {
      const type = calloutMatch[2].toLowerCase();
      const prefix = calloutMatch[1];
      const badgeStart = prefix.length;
      const from = line.from + badgeStart;
      // `[!TYPE]` is the type plus 3 characters; clamp so a last line without "\n" stays in range.
      const to = Math.min(from + calloutMatch[2].length + 3, line.to);
      decorations.push(Decoration.line({ class: `cm-live-callout is-${type}` }).range(line.from, line.from));
      if (!overlapsAny(lineOccupied, from, to)) {
        lineOccupied.push([from, to]);
        decorations.push(Decoration.replace({ widget: new CalloutBadgeWidget(type) }).range(from, to));
      }
    }

    // Inline images
    for (const imgSpan of lineImages) {
      const from = line.from + imgSpan.start;
      const to = line.from + imgSpan.end;
      if (!isRangeActive(state, from, to) && !overlapsAny(lineOccupied, from, to)) {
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
            ),
          }).range(from, to),
        );
      }
    }

    // Inline math
    if (supportsExtended) {
      for (const span of findInlineMathSpans(line.text)) {
        const from = line.from + span.start;
        const to = line.from + span.end;
        if (!isRangeActive(state, from, to) && !overlapsAny(lineOccupied, from, to)) {
          lineOccupied.push([from, to]);
          decorations.push(Decoration.replace({ widget: new MathWidget(span.latex, false, from + 1) }).range(from, to));
        }
      }
    }
  }

  return Decoration.set(decorations, true);
}

export function createLivePreviewExtension(): Extension {
  const field = StateField.define<DecorationSet>({
    create(state) {
      return buildDecorations(state);
    },
    update(decorations, transaction) {
      if (transaction.docChanged || transaction.selection) {
        return buildDecorations(transaction.state);
      }
      return decorations;
    },
    provide: f => EditorView.decorations.from(f),
  });

  return field;
}

// ---------------------------------------------------------------------------------------------
// Hybridview enables live preview inside the editor while Edit, Preview, and Splitview keep
// plain Markdown source in the editor pane. Controlled from View → Hybridview.
// ---------------------------------------------------------------------------------------------

const livePreviewCompartment = new Compartment();

function configuredLivePreview(): boolean {
  return (window.config as { livePreview?: unknown } | undefined)?.livePreview === true;
}

function activeLivePreviewExtension(): Extension {
  return configuredLivePreview() && isMarkdownFilePath(getDocumentPath())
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
  const editor = window.editor as typeof window.editor | undefined;
  if (editor !== undefined && typeof editor.dispatch === 'function') {
    editor.dispatch({ effects: livePreviewCompartment.reconfigure(activeLivePreviewExtension()) });
  }
}

/** Turns live preview on or off in this window (no-op when already in that state). */
export function setEditorLivePreview(enabled: boolean): boolean {
  const changed = configuredLivePreview() !== enabled;
  (window.config as { livePreview?: boolean }).livePreview = enabled;
  const editor = window.editor as typeof window.editor | undefined;
  if (changed && editor !== undefined && typeof editor.dispatch === 'function') {
    editor.dispatch({ effects: livePreviewCompartment.reconfigure(activeLivePreviewExtension()) });
  }
  return changed;
}
