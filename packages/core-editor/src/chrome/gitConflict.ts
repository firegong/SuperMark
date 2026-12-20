export type ConflictResolutionChoice = 'ours' | 'theirs' | 'both';

export interface GitConflictBlock {
  index: number;
  startLine: number;
  endLine: number;
  oursLabel: string;
  theirsLabel: string;
  ours: string;
  theirs: string;
  base?: string;
}

export function parseConflictBlocks(content: string): GitConflictBlock[] {
  const normalized = content.replace(/\r\n/g, '\n');
  if (normalized.length === 0) {
    return [];
  }
  const rawLines = normalized.split('\n');
  const lines = normalized.endsWith('\n') && rawLines[rawLines.length - 1] === ''
    ? rawLines.slice(0, -1)
    : rawLines;

  const blocks: GitConflictBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const startText = lines[i];
    if (startText.startsWith('<<<<<<<')) {
      const startLine = i;
      const oursLabel = startText.slice(7).trim() || 'Current (HEAD)';
      i += 1;

      const oursLines: string[] = [];
      const baseLines: string[] = [];
      const theirsLines: string[] = [];
      let inBase = false;
      let hasBase = false;
      let inTheirs = false;
      let closed = false;
      let theirsLabel = 'Incoming';

      while (i < lines.length) {
        const line = lines[i];
        if (!inTheirs && line.startsWith('|||||||')) {
          inBase = true;
          hasBase = true;
        } else if (!inTheirs && line.startsWith('=======')) {
          inBase = false;
          inTheirs = true;
        } else if (inTheirs && line.startsWith('>>>>>>>')) {
          theirsLabel = line.slice(7).trim() || 'Incoming';
          closed = true;
          const endLine = i;
          blocks.push({
            index: blocks.length,
            startLine,
            endLine,
            oursLabel,
            theirsLabel,
            ours: oursLines.join('\n'),
            theirs: theirsLines.join('\n'),
            base: hasBase ? baseLines.join('\n') : undefined,
          });
          i += 1;
          break;
        } else if (inTheirs) {
          theirsLines.push(line);
        } else if (inBase) {
          baseLines.push(line);
        } else {
          oursLines.push(line);
        }
        i += 1;
      }

      if (!closed) {
        break;
      }
    } else {
      i += 1;
    }
  }

  return blocks;
}

export function applyConflictResolutions(
  content: string,
  choices: Map<number, ConflictResolutionChoice>,
): string {
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const normalized = content.replace(/\r\n/g, '\n');
  const hasTrailingNewline = normalized.endsWith('\n');
  const rawLines = normalized.length === 0 ? [] : normalized.split('\n');
  const lines = hasTrailingNewline && rawLines[rawLines.length - 1] === ''
    ? rawLines.slice(0, -1)
    : rawLines;

  const blocks = parseConflictBlocks(content);
  if (blocks.length === 0) {
    return content;
  }

  const out: string[] = [];
  let cursor = 0;

  for (const block of blocks) {
    while (cursor < block.startLine) {
      out.push(lines[cursor]);
      cursor += 1;
    }

    const choice = choices.get(block.index);
    if (choice === undefined) {
      for (let k = block.startLine; k <= block.endLine; k += 1) {
        out.push(lines[k]);
      }
    } else if (choice === 'ours') {
      if (block.ours.length > 0) {
        out.push(...block.ours.split('\n'));
      }
    } else if (choice === 'theirs') {
      if (block.theirs.length > 0) {
        out.push(...block.theirs.split('\n'));
      }
    } else {
      if (block.ours.length > 0) {
        out.push(...block.ours.split('\n'));
      }
      if (block.theirs.length > 0) {
        out.push(...block.theirs.split('\n'));
      }
    }

    cursor = block.endLine + 1;
  }

  while (cursor < lines.length) {
    out.push(lines[cursor]);
    cursor += 1;
  }

  let joined = out.join(eol);
  if (hasTrailingNewline && joined.length > 0) {
    joined += eol;
  }
  return joined;
}

export function hasUnresolvedConflictMarkers(content: string): boolean {
  return parseConflictBlocks(content).length > 0;
}
