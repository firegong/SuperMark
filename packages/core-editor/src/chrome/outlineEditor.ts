export interface OutlineHeading {
  index: number;
  level: number;
  text: string;
  line: number;
  from: number;
  to: number;
  sectionEndLine: number;
  sectionFrom: number;
  sectionTo: number;
}

export interface OutlineDocEdit {
  from: number;
  to: number;
  insert: string;
  targetLine: number;
  targetHeadingIndex: number;
}

interface LineInfo {
  text: string;
  from: number;
  to: number;
}

export function detectLineBreak(text: string): string {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

function splitLinesWithOffsets(docText: string): LineInfo[] {
  const result: LineInfo[] = [];
  let cursor = 0;
  let lineStart = 0;

  while (cursor < docText.length) {
    const ch = docText[cursor];
    if (ch === '\r' || ch === '\n') {
      result.push({
        text: docText.slice(lineStart, cursor),
        from: lineStart,
        to: cursor,
      });
      if (ch === '\r' && docText[cursor + 1] === '\n') {
        cursor += 2;
      } else {
        cursor += 1;
      }
      lineStart = cursor;
    } else {
      cursor += 1;
    }
  }

  result.push({
    text: docText.slice(lineStart),
    from: lineStart,
    to: docText.length,
  });

  return result;
}

function stripClosingHashes(raw: string): string {
  return raw.replace(/[ \t]+#+[ \t]*$/, '').trim();
}

export function parseOutlineHeadings(docText: string): OutlineHeading[] {
  const lines = splitLinesWithOffsets(docText);
  const headings: OutlineHeading[] = [];

  let inFrontmatter = false;
  let activeFenceChar = '';
  let activeFenceLen = 0;

  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i].text;
    const trimmed = lineText.trim();

    if (i === 0 && trimmed === '---') {
      inFrontmatter = true;
      continue;
    }
    if (inFrontmatter) {
      if (trimmed === '---' || trimmed === '...') {
        inFrontmatter = false;
      }
      continue;
    }

    const fenceMatch = /^ {0,3}(`{3,}|~{3,})/.exec(lineText);
    if (fenceMatch !== null) {
      const marker = fenceMatch[1];
      const ch = marker[0];
      if (activeFenceChar === '') {
        activeFenceChar = ch;
        activeFenceLen = marker.length;
        continue;
      } else if (ch === activeFenceChar && marker.length >= activeFenceLen && trimmed.replace(new RegExp(`\\${ch}`, 'g'), '').length === 0) {
        activeFenceChar = '';
        activeFenceLen = 0;
        continue;
      }
    }
    if (activeFenceChar !== '') {
      continue;
    }

    const match = /^( {0,3})(#{1,6})(?:[ \t]+(.*))?$/.exec(lineText);
    if (match === null) {
      continue;
    }
    const rawTitle = (match[3] as string | undefined) ?? '';
    const title = stripClosingHashes(rawTitle);
    if (title.length === 0) {
      continue;
    }

    headings.push({
      index: headings.length,
      level: match[2].length,
      text: title,
      line: i,
      from: lines[i].from,
      to: lines[i].to,
      sectionEndLine: lines.length - 1,
      sectionFrom: lines[i].from,
      sectionTo: docText.length,
    });
  }

  for (let i = 0; i < headings.length; i++) {
    const current = headings[i];
    let endLine = lines.length - 1;
    for (let j = i + 1; j < headings.length; j++) {
      if (headings[j].level <= current.level) {
        endLine = headings[j].line - 1;
        break;
      }
    }
    current.sectionEndLine = Math.max(current.line, endLine);
    current.sectionFrom = lines[current.line].from;
    current.sectionTo = lines[current.sectionEndLine].to;
  }

  return headings;
}

function findHeadingAtLine(headings: OutlineHeading[], targetLine: number): number {
  const exact = headings.findIndex(h => h.line === targetLine);
  if (exact >= 0) return exact;
  return headings.length > 0 ? 0 : -1;
}

function buildWholeDocEdit(docText: string, nextLines: string[], targetLine: number): OutlineDocEdit {
  const eol = detectLineBreak(docText);
  const insert = nextLines.join(eol);
  const nextHeadings = parseOutlineHeadings(insert);
  const targetHeadingIndex = findHeadingAtLine(nextHeadings, targetLine);
  return {
    from: 0,
    to: docText.length,
    insert,
    targetLine,
    targetHeadingIndex,
  };
}

function getSiblingNeighborIndex(
  headings: OutlineHeading[],
  index: number,
  direction: 'up' | 'down',
): number {
  const current = headings[index] as OutlineHeading | undefined;
  if (current === undefined) return -1;

  if (direction === 'up') {
    for (let i = index - 1; i >= 0; i--) {
      if (headings[i].level < current.level) {
        return -1;
      }
      if (headings[i].level === current.level) {
        return i;
      }
    }
    return -1;
  }

  for (let i = index + 1; i < headings.length; i++) {
    if (headings[i].level < current.level) {
      return -1;
    }
    if (headings[i].level === current.level) {
      return i;
    }
  }
  return -1;
}

export function canMoveOutlineSection(
  headings: OutlineHeading[],
  index: number,
  direction: 'up' | 'down',
): boolean {
  return getSiblingNeighborIndex(headings, index, direction) >= 0;
}

export function renameOutlineHeading(
  docText: string,
  index: number,
  newTitle: string,
): OutlineDocEdit | null {
  const headings = parseOutlineHeadings(docText);
  const heading = headings[index] as OutlineHeading | undefined;
  if (heading === undefined) return null;

  const cleanTitle = newTitle.replace(/[\r\n]+/g, ' ').trim();
  if (cleanTitle.length === 0 || cleanTitle === heading.text) {
    return null;
  }

  const lines = splitLinesWithOffsets(docText).map(l => l.text);
  const indentMatch = /^( {0,3})/.exec(lines[heading.line]);
  const indent = indentMatch !== null ? indentMatch[1] : '';
  lines[heading.line] = `${indent}${'#'.repeat(heading.level)} ${cleanTitle}`;

  return {
    from: heading.from,
    to: heading.to,
    insert: lines[heading.line],
    targetLine: heading.line,
    targetHeadingIndex: index,
  };
}

export function changeOutlineHeadingLevel(
  docText: string,
  index: number,
  delta: -1 | 1,
  includeChildren = false,
): OutlineDocEdit | null {
  const headings = parseOutlineHeadings(docText);
  const heading = headings[index] as OutlineHeading | undefined;
  if (heading === undefined) return null;

  const targets = includeChildren
    ? headings.filter(h => h.line >= heading.line && h.line <= heading.sectionEndLine)
    : [heading];

  const lines = splitLinesWithOffsets(docText).map(l => l.text);
  let changed = false;

  for (const h of targets) {
    const nextLevel = Math.max(1, Math.min(6, h.level + delta));
    if (nextLevel === h.level) continue;
    const indentMatch = /^( {0,3})/.exec(lines[h.line]);
    const indent = indentMatch !== null ? indentMatch[1] : '';
    lines[h.line] = `${indent}${'#'.repeat(nextLevel)} ${h.text}`;
    changed = true;
  }

  if (!changed) return null;
  return buildWholeDocEdit(docText, lines, heading.line);
}

export function addOutlineHeading(
  docText: string,
  afterIndex: number | null,
  options: { level?: number; title?: string } = {},
): OutlineDocEdit {
  const headings = parseOutlineHeadings(docText);
  const lines = docText.length === 0 ? [] : splitLinesWithOffsets(docText).map(l => l.text);
  const title = (options.title ?? 'New Section').replace(/[\r\n]+/g, ' ').trim() || 'New Section';

  const anchor = afterIndex !== null ? (headings[afterIndex] as OutlineHeading | undefined) : undefined;
  const level = Math.max(1, Math.min(6, options.level ?? anchor?.level ?? 2));
  const headingLine = `${'#'.repeat(level)} ${title}`;

  if (anchor === undefined) {
    const nextLines = [...lines];
    if (nextLines.length > 0 && nextLines[nextLines.length - 1].trim().length > 0) {
      nextLines.push('');
    }
    const targetLine = nextLines.length;
    nextLines.push(headingLine);
    nextLines.push('');
    return buildWholeDocEdit(docText, nextLines, targetLine);
  }

  let insertAt = anchor.sectionEndLine + 1;
  while (insertAt > anchor.line + 1 && lines[insertAt - 1].trim().length === 0) {
    insertAt -= 1;
  }

  const block = ['', headingLine, ''];
  const nextLines = [...lines];
  nextLines.splice(insertAt, 0, ...block);
  const targetLine = insertAt + 1;
  return buildWholeDocEdit(docText, nextLines, targetLine);
}

export function deleteOutlineHeading(
  docText: string,
  index: number,
): OutlineDocEdit | null {
  const headings = parseOutlineHeadings(docText);
  const heading = headings[index] as OutlineHeading | undefined;
  if (heading === undefined) return null;

  const lines = splitLinesWithOffsets(docText).map(l => l.text);
  lines.splice(heading.line, 1);
  // Avoid leaving stacked leading blank lines if the removed heading had a blank line right after it.
  if (heading.line < lines.length && lines[heading.line].trim().length === 0) {
    const prevEmpty = heading.line === 0 || lines[heading.line - 1].trim().length === 0;
    if (prevEmpty) {
      lines.splice(heading.line, 1);
    }
  }

  const eol = detectLineBreak(docText);
  const insert = lines.join(eol);
  const nextHeadings = parseOutlineHeadings(insert);
  const nextIndex = nextHeadings.length === 0 ? -1 : Math.min(index, nextHeadings.length - 1);
  return {
    from: 0,
    to: docText.length,
    insert,
    targetLine: nextIndex >= 0 ? nextHeadings[nextIndex].line : 0,
    targetHeadingIndex: nextIndex,
  };
}

function normalizeSectionGap(block: string[]): string[] {
  const trimmedEnd = [...block];
  while (trimmedEnd.length > 0 && trimmedEnd[trimmedEnd.length - 1].trim().length === 0) {
    trimmedEnd.pop();
  }
  return trimmedEnd;
}

export function moveOutlineSection(
  docText: string,
  index: number,
  direction: 'up' | 'down',
): OutlineDocEdit | null {
  const neighborIdx = getSiblingNeighborIndex(parseOutlineHeadings(docText), index, direction);
  if (neighborIdx < 0) return null;
  return reorderOutlineSection(
    docText,
    index,
    neighborIdx,
    direction === 'up' ? 'before' : 'after',
  );
}

export function reorderOutlineSection(
  docText: string,
  sourceIndex: number,
  targetIndex: number,
  position: 'before' | 'after',
): OutlineDocEdit | null {
  if (sourceIndex === targetIndex) return null;
  const headings = parseOutlineHeadings(docText);
  const source = headings[sourceIndex] as OutlineHeading | undefined;
  const target = headings[targetIndex] as OutlineHeading | undefined;
  if (source === undefined || target === undefined) return null;

  // Reject dropping a section inside its own descendant subtree.
  if (target.line >= source.line && target.line <= source.sectionEndLine) {
    return null;
  }

  const hadTrailingNewline = docText.endsWith('\n') || docText.endsWith('\r');
  const lines = splitLinesWithOffsets(docText).map(l => l.text);

  const sourceStart = source.line;
  const sourceCount = source.sectionEndLine - source.line + 1;
  const rawSourceSlice = lines.slice(sourceStart, sourceStart + sourceCount);
  const sourceBlock = normalizeSectionGap(rawSourceSlice);

  const insertAnchorLine = position === 'before' ? target.line : target.sectionEndLine + 1;
  if (insertAnchorLine === sourceStart || insertAnchorLine === sourceStart + sourceCount) {
    return null;
  }

  const working = [...lines];
  // Remove source section first.
  working.splice(sourceStart, sourceCount);
  let adjustedInsert = insertAnchorLine;
  if (insertAnchorLine > sourceStart) {
    adjustedInsert -= sourceCount;
  }

  // Trim blank lines at the cut seam so we insert a clean single blank-line separator.
  while (adjustedInsert > 0 && working[adjustedInsert - 1].trim().length === 0) {
    working.splice(adjustedInsert - 1, 1);
    adjustedInsert -= 1;
  }
  while (adjustedInsert < working.length && working[adjustedInsert].trim().length === 0) {
    working.splice(adjustedInsert, 1);
  }

  const toInsert: string[] = [];
  if (adjustedInsert > 0) {
    toInsert.push('');
  }
  const targetLine = adjustedInsert + toInsert.length;
  toInsert.push(...sourceBlock);
  if (adjustedInsert < working.length) {
    toInsert.push('');
  }

  working.splice(adjustedInsert, 0, ...toInsert);

  if (hadTrailingNewline && (working.length === 0 || working[working.length - 1].trim().length > 0)) {
    working.push('');
  } else if (!hadTrailingNewline) {
    while (working.length > 0 && working[working.length - 1].trim().length === 0) {
      working.pop();
    }
  }

  return buildWholeDocEdit(docText, working, targetLine);
}
