export type PreviewFormatKind = 'highlight' | 'bold' | 'italic';

export interface PreviewSelectionQuery {
  selectedText: string;
  startLine: number | null;
  endLineExclusive: number | null;
  plainOffsetInBlock: number;
}

export interface MarkdownPlainMap {
  plain: string;
  sourceStarts: number[];
  sourceEnds: number[];
}

export interface TextEdit {
  from: number;
  to: number;
  insert: string;
}

const FORMAT_MARKERS: Record<PreviewFormatKind, string> = {
  highlight: '==',
  bold: '**',
  italic: '*',
};

const BLOCK_LINE_PREFIX_RE = /^([ \t]*(?:(?:>[ \t]*)+|#{1,6}[ \t]+|(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?))/;
const HTML_TAG_RE = /^<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]*)?\/?>/;
const FENCE_LINE_RE = /^[ \t]*(?:`{3,}|~{3,})/;

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /[\p{L}\p{N}]/u.test(ch);
}

function isWhitespaceChar(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\u00a0';
}

function isAsciiPunctuation(ch: string | undefined): boolean {
  return ch !== undefined && /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/.test(ch);
}

function findMatchingClosingParen(source: string, openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < source.length; i++) {
    const ch = source[i];
    if (ch === '\\' && i + 1 < source.length) {
      i++;
      continue;
    }
    if (ch === '\n') {
      return -1;
    }
    if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      depth--;
      if (depth === 0) {
        return i;
      }
    }
  }
  return -1;
}

function findClosingBracket(source: string, openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < source.length; i++) {
    const ch = source[i];
    if (ch === '\\' && i + 1 < source.length) {
      i++;
      continue;
    }
    if (ch === '\n') {
      return -1;
    }
    if (ch === '[') {
      depth++;
    } else if (ch === ']') {
      depth--;
      if (depth === 0) {
        return i;
      }
    }
  }
  return -1;
}

/**
 * Normalizes rendered/selected plain text by collapsing runs of whitespace to a single space
 * and trimming leading/trailing whitespace.
 */
export function normalizePlainText(text: string): string {
  return text.replace(/[\s\u00a0]+/g, ' ').trim();
}

/**
 * Walks raw Markdown source and builds a plain-text projection together with the exact
 * start/end character offsets in `source` for each projected character.
 */
export function buildMarkdownPlainMap(source: string): MarkdownPlainMap {
  let plain = '';
  const sourceStarts: number[] = [];
  const sourceEnds: number[] = [];
  let pendingSpaceStart = -1;
  let pendingSpaceEnd = -1;

  const pushSpace = (start: number, end: number): void => {
    if (plain.length === 0) {
      return;
    }
    if (pendingSpaceStart === -1) {
      pendingSpaceStart = start;
    }
    pendingSpaceEnd = end;
  };

  const pushChar = (ch: string, start: number, end: number): void => {
    if (pendingSpaceStart !== -1) {
      plain += ' ';
      sourceStarts.push(pendingSpaceStart);
      sourceEnds.push(pendingSpaceEnd);
      pendingSpaceStart = -1;
      pendingSpaceEnd = -1;
    }
    plain += ch;
    sourceStarts.push(start);
    sourceEnds.push(end);
  };

  const emitRange = (start: number, end: number): void => {
    let i = start;
    let atLineStart = true;

    while (i < end) {
      if (atLineStart) {
        let skippedPrefix = false;
        while (i < end) {
          const rest = source.slice(i, end);
          const bqMatch = rest.match(/^[ \t]*(?:>[ \t]*)+/);
          if (bqMatch !== null) {
            if (skippedPrefix || plain.length > 0) {
              pushSpace(i, i + bqMatch[0].length);
            }
            i += bqMatch[0].length;
            skippedPrefix = true;
            continue;
          }
          const headingMatch = rest.match(/^[ \t]*#{1,6}[ \t]+/);
          if (headingMatch !== null) {
            pushSpace(i, i + headingMatch[0].length);
            i += headingMatch[0].length;
            skippedPrefix = true;
            break;
          }
          const listMatch = rest.match(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/);
          if (listMatch !== null) {
            pushSpace(i, i + listMatch[0].length);
            i += listMatch[0].length;
            skippedPrefix = true;
            break;
          }
          break;
        }
        atLineStart = false;
        if (i >= end) {
          break;
        }
      }

      const ch = source[i];

      if (isWhitespaceChar(ch)) {
        const wsStart = i;
        let sawNewline = false;
        while (i < end && isWhitespaceChar(source[i])) {
          if (source[i] === '\n' || source[i] === '\r') {
            sawNewline = true;
          }
          i++;
        }
        pushSpace(wsStart, i);
        if (sawNewline) {
          atLineStart = true;
        }
        continue;
      }

      // Backslash escape: skip the backslash, keep the escaped character.
      if (ch === '\\' && i + 1 < end && isAsciiPunctuation(source[i + 1])) {
        pushChar(source[i + 1], i + 1, i + 2);
        i += 2;
        continue;
      }

      // Inline code span: preserve inner text verbatim and skip backtick delimiters.
      if (ch === '`') {
        let tickLen = 0;
        while (i + tickLen < end && source[i + tickLen] === '`') {
          tickLen++;
        }
        const delimiter = '`'.repeat(tickLen);
        const closeIndex = source.indexOf(delimiter, i + tickLen);
        if (closeIndex !== -1 && closeIndex + tickLen <= end) {
          const innerStart = i + tickLen;
          const innerEnd = closeIndex;
          for (let j = innerStart; j < innerEnd; j++) {
            const innerCh = source[j];
            if (isWhitespaceChar(innerCh)) {
              let k = j;
              while (k < innerEnd && isWhitespaceChar(source[k])) {
                k++;
              }
              pushSpace(j, k);
              j = k - 1;
            } else {
              pushChar(innerCh, j, j + 1);
            }
          }
          i = closeIndex + tickLen;
          continue;
        }
      }

      // Table pipe separator.
      if (ch === '|') {
        pushSpace(i, i + 1);
        i++;
        continue;
      }

      // Inline HTML tags (e.g., <mark>, </mark>, <strong>, <br/>).
      if (ch === '<') {
        const tagMatch = source.slice(i, end).match(HTML_TAG_RE);
        if (tagMatch !== null) {
          i += tagMatch[0].length;
          continue;
        }
      }

      // Image syntax: ![alt](url) -> map alt text.
      if (ch === '!' && i + 1 < end && source[i + 1] === '[') {
        const closeBracket = findClosingBracket(source, i + 1);
        if (closeBracket !== -1 && closeBracket < end && source[closeBracket + 1] === '(') {
          const closeParen = findMatchingClosingParen(source, closeBracket + 1);
          if (closeParen !== -1 && closeParen < end) {
            emitRange(i + 2, closeBracket);
            i = closeParen + 1;
            continue;
          }
        }
      }

      // Wikilink syntax: [[target|alias]] or [[target]].
      if (ch === '[' && i + 1 < end && source[i + 1] === '[') {
        const closeWiki = source.indexOf(']]', i + 2);
        const newline = source.indexOf('\n', i + 2);
        if (closeWiki !== -1 && closeWiki + 2 <= end && (newline === -1 || newline > closeWiki)) {
          const inner = source.slice(i + 2, closeWiki);
          const pipeIndex = inner.indexOf('|');
          if (pipeIndex !== -1) {
            emitRange(i + 2 + pipeIndex + 1, closeWiki);
          } else {
            emitRange(i + 2, closeWiki);
          }
          i = closeWiki + 2;
          continue;
        }
      }

      // Markdown link syntax: [label](url) -> map label text.
      if (ch === '[') {
        const closeBracket = findClosingBracket(source, i);
        if (closeBracket !== -1 && closeBracket < end && source[closeBracket + 1] === '(') {
          const closeParen = findMatchingClosingParen(source, closeBracket + 1);
          if (closeParen !== -1 && closeParen < end) {
            emitRange(i + 1, closeBracket);
            i = closeParen + 1;
            continue;
          }
        }
      }

      // Multi-character inline formatting delimiters.
      const three = source.slice(i, Math.min(i + 3, end));
      if (three === '***' || three === '___') {
        i += 3;
        continue;
      }
      const two = source.slice(i, Math.min(i + 2, end));
      if (two === '**' || two === '__' || two === '==' || two === '~~') {
        i += 2;
        continue;
      }

      // Single-character emphasis delimiters.
      if (ch === '*') {
        i++;
        continue;
      }
      if (ch === '_') {
        const prev = i > 0 ? source[i - 1] : undefined;
        const next = i + 1 < end ? source[i + 1] : undefined;
        const isOpening = !isWordChar(prev) && next !== undefined && !isWhitespaceChar(next);
        const isClosing = prev !== undefined && !isWhitespaceChar(prev) && !isWordChar(next);
        if (isOpening || isClosing) {
          i++;
          continue;
        }
      }

      pushChar(ch, i, i + 1);
      i++;
    }
  };

  emitRange(0, source.length);
  return { plain, sourceStarts, sourceEnds };
}

function computeLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') {
      starts.push(i + 1);
    }
  }
  return starts;
}

function lineNumberForOffset(lineStarts: number[], offset: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid] <= offset) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return Math.max(0, hi);
}

/**
 * Resolves a preview selection query to exact `{ from, to }` character offsets in `docText`.
 */
export function findMarkdownRangeForPreviewSelection(
  docText: string,
  query: PreviewSelectionQuery,
): { from: number; to: number } | null {
  const needle = normalizePlainText(query.selectedText);
  if (needle.length === 0 || docText.length === 0) {
    return null;
  }

  const lineStarts = computeLineStarts(docText);

  const searchSlice = (
    sliceStart: number,
    sliceEnd: number,
    preferredPlainOffset: number | null,
    preferredLine: number | null,
  ): { from: number; to: number } | null => {
    const slice = docText.slice(sliceStart, sliceEnd);
    const map = buildMarkdownPlainMap(slice);
    const matches: number[] = [];
    let searchFrom = 0;
    while (searchFrom <= map.plain.length - needle.length) {
      const idx = map.plain.indexOf(needle, searchFrom);
      if (idx === -1) {
        break;
      }
      matches.push(idx);
      searchFrom = idx + 1;
    }
    if (matches.length === 0) {
      return null;
    }

    let bestIndex = matches[0];
    if (matches.length > 1) {
      if (preferredPlainOffset !== null) {
        let bestDist = Math.abs(bestIndex - preferredPlainOffset);
        for (let i = 1; i < matches.length; i++) {
          const dist = Math.abs(matches[i] - preferredPlainOffset);
          if (dist < bestDist) {
            bestDist = dist;
            bestIndex = matches[i];
          }
        }
      } else if (preferredLine !== null) {
        let bestDist = Math.abs(lineNumberForOffset(lineStarts, sliceStart + map.sourceStarts[bestIndex]) - preferredLine);
        for (let i = 1; i < matches.length; i++) {
          const candidateLine = lineNumberForOffset(lineStarts, sliceStart + map.sourceStarts[matches[i]]);
          const dist = Math.abs(candidateLine - preferredLine);
          if (dist < bestDist) {
            bestDist = dist;
            bestIndex = matches[i];
          }
        }
      }
    }

    const from = sliceStart + map.sourceStarts[bestIndex];
    const to = sliceStart + map.sourceEnds[bestIndex + needle.length - 1];
    if (to <= from) {
      return null;
    }
    return { from, to };
  };

  if (query.startLine !== null && query.startLine >= 0 && query.startLine < lineStarts.length) {
    const sliceStart = lineStarts[query.startLine];
    const endLine = query.endLineExclusive !== null && query.endLineExclusive > query.startLine
      ? query.endLineExclusive
      : lineStarts.length;
    const sliceEnd = endLine < lineStarts.length ? lineStarts[endLine] : docText.length;
    const scopedMatch = searchSlice(sliceStart, sliceEnd, query.plainOffsetInBlock, query.startLine);
    if (scopedMatch !== null) {
      return scopedMatch;
    }
  }

  return searchSlice(0, docText.length, null, query.startLine);
}

function countCharsBefore(text: string, index: number, ch: string): number {
  let count = 0;
  let pos = index - 1;
  while (pos >= 0 && text[pos] === ch) {
    count++;
    pos--;
  }
  return count;
}

function countCharsAfter(text: string, index: number, ch: string): number {
  let count = 0;
  let pos = index;
  while (pos < text.length && text[pos] === ch) {
    count++;
    pos++;
  }
  return count;
}

function toggleSingleLineInlineFormat(
  docText: string,
  from: number,
  to: number,
  kind: PreviewFormatKind,
): TextEdit | null {
  const selected = docText.slice(from, to);
  if (selected.length === 0) {
    return null;
  }

  const mark = FORMAT_MARKERS[kind];
  const markLen = mark.length;

  if (kind === 'italic') {
    const beforeStars = countCharsBefore(docText, from, '*');
    const afterStars = countCharsAfter(docText, to, '*');
    if (beforeStars % 2 === 1 && afterStars % 2 === 1) {
      return { from: from - 1, to: to + 1, insert: selected };
    }

    const leadingStars = countCharsAfter(selected, 0, '*');
    const trailingStars = countCharsBefore(selected, selected.length, '*');
    if (
      leadingStars % 2 === 1
      && trailingStars % 2 === 1
      && selected.length > leadingStars + trailingStars
    ) {
      return { from, to, insert: selected.slice(1, -1) };
    }

    return { from, to, insert: `*${selected}*` };
  }

  if (
    from >= markLen
    && docText.slice(from - markLen, from) === mark
    && docText.slice(to, to + markLen) === mark
  ) {
    return { from: from - markLen, to: to + markLen, insert: selected };
  }

  if (selected.length > markLen * 2 && selected.startsWith(mark) && selected.endsWith(mark)) {
    return { from, to, insert: selected.slice(markLen, -markLen) };
  }

  return { from, to, insert: `${mark}${selected}${mark}` };
}

function toggleLineContent(line: string, kind: PreviewFormatKind): string {
  if (line.trim().length === 0 || FENCE_LINE_RE.test(line)) {
    return line;
  }

  const prefixMatch = line.match(BLOCK_LINE_PREFIX_RE);
  const prefix = prefixMatch === null ? '' : prefixMatch[0];
  const body = line.slice(prefix.length);
  const leadingWs = body.match(/^[ \t]*/)?.[0] ?? '';
  const trailingWs = body.match(/[ \t]*$/)?.[0] ?? '';
  const coreStart = prefix.length + leadingWs.length;
  const coreEnd = line.length - trailingWs.length;
  if (coreEnd <= coreStart) {
    return line;
  }

  const edit = toggleSingleLineInlineFormat(line, coreStart, coreEnd, kind);
  if (edit === null) {
    return line;
  }
  return line.slice(0, edit.from) + edit.insert + line.slice(edit.to);
}

/**
 * Computes a CodeMirror-compatible `{ from, to, insert }` edit that toggles `highlight`
 * (`==...==`), `bold` (`**...**`), or `italic` (`*...*`) on the given source range.
 */
export function applyMarkdownInlineFormat(
  docText: string,
  from: number,
  to: number,
  kind: PreviewFormatKind,
): TextEdit | null {
  if (from < 0 || to <= from || to > docText.length) {
    return null;
  }

  const selected = docText.slice(from, to);
  if (!selected.includes('\n')) {
    return toggleSingleLineInlineFormat(docText, from, to, kind);
  }

  const lineTexts = selected.split('\n');
  if (lineTexts.length === 1) {
    return toggleSingleLineInlineFormat(docText, from, to, kind);
  }

  const lineStarts = computeLineStarts(docText);
  const startLineIdx = lineNumberForOffset(lineStarts, from);
  const firstLineStart = lineStarts[startLineIdx];
  const firstLinePrefix = docText.slice(firstLineStart, from);

  const formattedLines = lineTexts.map((segment, index) => {
    if (index === 0) {
      const fullFirstLine = firstLinePrefix + segment;
      const toggled = toggleLineContent(fullFirstLine, kind);
      return toggled.startsWith(firstLinePrefix)
        ? toggled.slice(firstLinePrefix.length)
        : toggleLineContent(segment, kind);
    }
    return toggleLineContent(segment, kind);
  });

  const insert = formattedLines.join('\n');
  if (insert === selected) {
    return null;
  }
  return { from, to, insert };
}

function asElement(node: Node | null): Element | null {
  if (node === null) {
    return null;
  }
  if (node.nodeType === 1) {
    return node as Element;
  }
  return node.parentElement;
}

function findBlockWithDataLine(node: Node | null, previewRoot: HTMLElement): Element | null {
  const el = asElement(node);
  if (el === null) {
    return null;
  }
  const block = el.closest('[data-line]');
  if (block === null || !previewRoot.contains(block)) {
    return null;
  }
  return block;
}

function parseDataLine(el: Element | null): number | null {
  if (el === null) {
    return null;
  }
  const raw = el.getAttribute('data-line');
  if (raw === null) {
    return null;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/**
 * Extracts a Markdown source lookup query from a DOM `Range` inside the preview pane.
 * Returns `null` for collapsed ranges or selections inside `<pre>` code blocks.
 */
export function extractPreviewSelectionQuery(
  range: Range,
  previewRoot: HTMLElement,
): PreviewSelectionQuery | null {
  if (range.collapsed) {
    return null;
  }

  const startEl = asElement(range.startContainer);
  const endEl = asElement(range.endContainer);
  const commonEl = asElement(range.commonAncestorContainer);
  if (startEl === null || endEl === null || commonEl === null) {
    return null;
  }
  if (!previewRoot.contains(startEl) && !previewRoot.contains(endEl)) {
    return null;
  }
  if (startEl.closest('pre') !== null || endEl.closest('pre') !== null || commonEl.closest('pre') !== null) {
    return null;
  }

  const rawSelectedText = range.toString();
  const selectedText = normalizePlainText(rawSelectedText);
  if (selectedText.length === 0) {
    return null;
  }

  const startBlock = findBlockWithDataLine(range.startContainer, previewRoot);
  const endBlock = findBlockWithDataLine(range.endContainer, previewRoot) ?? startBlock;
  const startLine = parseDataLine(startBlock);

  let endLineExclusive: number | null = null;
  if (endBlock !== null) {
    const blocks = Array.from(previewRoot.querySelectorAll('[data-line]'));
    const endIdx = blocks.indexOf(endBlock);
    if (endIdx !== -1) {
      const endLine = parseDataLine(endBlock);
      for (let i = endIdx + 1; i < blocks.length; i++) {
        const nextLine = parseDataLine(blocks[i]);
        if (nextLine !== null && (endLine === null || nextLine > endLine)) {
          endLineExclusive = nextLine;
          break;
        }
      }
    }
  }

  let plainOffsetInBlock = 0;
  if (startBlock !== null) {
    try {
      const prefixRange = previewRoot.ownerDocument.createRange();
      prefixRange.setStart(startBlock, 0);
      prefixRange.setEnd(range.startContainer, range.startOffset);
      const fragment = prefixRange.cloneContents();
      fragment.querySelectorAll('[data-supermark-bookmark-badge]').forEach(node => node.remove());
      const prefixText = fragment.textContent;
      const leadingWs = rawSelectedText.match(/^[\s\u00a0]+/)?.[0] ?? '';
      plainOffsetInBlock = normalizePlainText(prefixText + leadingWs).length;
    } catch {
      plainOffsetInBlock = 0;
    }
  }

  return {
    selectedText,
    startLine,
    endLineExclusive,
    plainOffsetInBlock,
  };
}
