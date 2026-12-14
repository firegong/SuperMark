export type MergeChunkKind = 'equal' | 'mine' | 'disk' | 'both' | 'conflict';
export type ConflictResolution = 'mine' | 'disk' | 'both';

export interface MergeChunk {
  id: number;
  kind: MergeChunkKind;
  baseStartLine: number;
  baseLines: string[];
  mineLines: string[];
  diskLines: string[];
}

export interface ThreeWayMergeResult {
  chunks: MergeChunk[];
  conflictCount: number;
  hasDiskChanges: boolean;
}

interface BaseEdit {
  baseStart: number;
  baseEnd: number;
  lines: string[];
}

function splitNormalizedLines(text: string): string[] {
  if (text.length === 0) {
    return [];
  }
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
}

/**
 * Computes edit regions replacing slices of `base` with slices of `target`
 * using longest-common-subsequence matching over trimmed/exact lines.
 */
function diffAgainstBase(base: string[], target: string[]): BaseEdit[] {
  const n = base.length;
  const m = target.length;

  // Guard against extreme O(n*m) memory on huge files (> 8000 lines per side):
  // fall back to prefix/suffix matching which stays O(n + m).
  if (n * m > 4_000_000) {
    let prefix = 0;
    while (prefix < n && prefix < m && base[prefix] === target[prefix]) {
      prefix += 1;
    }
    let suffix = 0;
    while (
      suffix < n - prefix
      && suffix < m - prefix
      && base[n - 1 - suffix] === target[m - 1 - suffix]
    ) {
      suffix += 1;
    }
    if (prefix === n && prefix === m) {
      return [];
    }
    return [{
      baseStart: prefix,
      baseEnd: n - suffix,
      lines: target.slice(prefix, m - suffix),
    }];
  }

  // Strip common prefix and suffix before DP for speed on large mostly-unchanged files.
  let prefix = 0;
  while (prefix < n && prefix < m && base[prefix] === target[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < n - prefix
    && suffix < m - prefix
    && base[n - 1 - suffix] === target[m - 1 - suffix]
  ) {
    suffix += 1;
  }

  const midBase = base.slice(prefix, n - suffix);
  const midTarget = target.slice(prefix, m - suffix);
  const aLen = midBase.length;
  const bLen = midTarget.length;

  if (aLen === 0 && bLen === 0) {
    return [];
  }

  const dp: Int32Array[] = Array.from({ length: aLen + 1 }, () => new Int32Array(bLen + 1));
  for (let i = aLen - 1; i >= 0; i -= 1) {
    const row = dp[i];
    const nextRow = dp[i + 1];
    for (let j = bLen - 1; j >= 0; j -= 1) {
      if (midBase[i] === midTarget[j]) {
        row[j] = nextRow[j + 1] + 1;
      } else {
        row[j] = nextRow[j] >= row[j + 1] ? nextRow[j] : row[j + 1];
      }
    }
  }

  const anchors: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < aLen && j < bLen) {
    if (midBase[i] === midTarget[j]) {
      anchors.push([prefix + i, prefix + j]);
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i += 1;
    } else {
      j += 1;
    }
  }
  anchors.push([n - suffix, m - suffix]);

  const edits: BaseEdit[] = [];
  let prevBase = prefix;
  let prevTarget = prefix;
  for (const [bIdx, tIdx] of anchors) {
    if (bIdx > prevBase || tIdx > prevTarget) {
      edits.push({
        baseStart: prevBase,
        baseEnd: bIdx,
        lines: target.slice(prevTarget, tIdx),
      });
    }
    prevBase = bIdx + 1;
    prevTarget = tIdx + 1;
  }
  return edits;
}

function linesEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

function applyEditsToSlice(base: string[], sliceStart: number, sliceEnd: number, edits: BaseEdit[]): string[] {
  const out: string[] = [];
  let cursor = sliceStart;
  for (const edit of edits) {
    if (edit.baseStart > cursor) {
      out.push(...base.slice(cursor, edit.baseStart));
    }
    out.push(...edit.lines);
    cursor = edit.baseEnd;
  }
  if (cursor < sliceEnd) {
    out.push(...base.slice(cursor, sliceEnd));
  }
  return out;
}

/**
 * Performs a 3-way line merge around common ancestor `baseText`,
 * local unsaved edits `mineText`, and external file contents `diskText`.
 */
export function threeWayMerge(baseText: string, mineText: string, diskText: string): ThreeWayMergeResult {
  const base = splitNormalizedLines(baseText);
  const mine = splitNormalizedLines(mineText);
  const disk = splitNormalizedLines(diskText);

  const mineEdits = diffAgainstBase(base, mine);
  const diskEdits = diffAgainstBase(base, disk);

  const chunks: MergeChunk[] = [];
  let nextId = 1;
  let conflictCount = 0;
  let cursor = 0;
  let mi = 0;
  let di = 0;

  const pushEqual = (end: number) => {
    if (end > cursor) {
      const equalLines = base.slice(cursor, end);
      chunks.push({
        id: nextId++,
        kind: 'equal',
        baseStartLine: cursor + 1,
        baseLines: equalLines,
        mineLines: equalLines,
        diskLines: equalLines,
      });
      cursor = end;
    }
  };

  while (mi < mineEdits.length || di < diskEdits.length) {
    const startM = mi < mineEdits.length ? mineEdits[mi].baseStart : Number.MAX_SAFE_INTEGER;
    const startD = di < diskEdits.length ? diskEdits[di].baseStart : Number.MAX_SAFE_INTEGER;
    const regionStart = Math.min(startM, startD);
    pushEqual(regionStart);

    // Collect maximal overlapping/adjacent edit cluster from both sides
    let regionEnd = regionStart;
    const clusterM: BaseEdit[] = [];
    const clusterD: BaseEdit[] = [];

    const advanceCluster = () => {
      let progressed = true;
      while (progressed) {
        progressed = false;
        while (mi < mineEdits.length) {
          const edit = mineEdits[mi];
          const touches = clusterM.length === 0 && clusterD.length === 0
            ? edit.baseStart === regionStart
            : edit.baseStart < regionEnd || (edit.baseStart === regionEnd && edit.baseStart === edit.baseEnd);
          if (!touches) {
            break;
          }
          clusterM.push(edit);
          regionEnd = Math.max(regionEnd, edit.baseEnd);
          mi += 1;
          progressed = true;
        }
        while (di < diskEdits.length) {
          const edit = diskEdits[di];
          const touches = clusterM.length === 0 && clusterD.length === 0
            ? edit.baseStart === regionStart
            : edit.baseStart < regionEnd || (edit.baseStart === regionEnd && edit.baseStart === edit.baseEnd);
          if (!touches) {
            break;
          }
          clusterD.push(edit);
          regionEnd = Math.max(regionEnd, edit.baseEnd);
          di += 1;
          progressed = true;
        }
      }
    };

    advanceCluster();
    const baseSlice = base.slice(regionStart, regionEnd);
    const mineSlice = applyEditsToSlice(base, regionStart, regionEnd, clusterM);
    const diskSlice = applyEditsToSlice(base, regionStart, regionEnd, clusterD);

    let kind: MergeChunkKind;
    if (clusterD.length === 0) {
      kind = 'mine';
    } else if (clusterM.length === 0) {
      kind = 'disk';
    } else if (linesEqual(mineSlice, diskSlice)) {
      kind = 'both';
    } else {
      kind = 'conflict';
      conflictCount += 1;
    }

    chunks.push({
      id: nextId++,
      kind,
      baseStartLine: regionStart + 1,
      baseLines: baseSlice,
      mineLines: mineSlice,
      diskLines: diskSlice,
    });
    cursor = regionEnd;
  }

  pushEqual(base.length);

  return {
    chunks,
    conflictCount,
    hasDiskChanges: diskEdits.length > 0,
  };
}

export function resolveThreeWayMerge(
  result: ThreeWayMergeResult,
  resolutions: Map<number, ConflictResolution> = new Map(),
): string {
  const lines: string[] = [];
  for (const chunk of result.chunks) {
    switch (chunk.kind) {
      case 'equal':
      case 'mine':
      case 'both':
        lines.push(...chunk.mineLines);
        break;
      case 'disk':
        lines.push(...chunk.diskLines);
        break;
      case 'conflict': {
        const choice = resolutions.get(chunk.id) ?? 'mine';
        if (choice === 'mine') {
          lines.push(...chunk.mineLines);
        } else if (choice === 'disk') {
          lines.push(...chunk.diskLines);
        } else {
          lines.push(...chunk.mineLines, ...chunk.diskLines);
        }
        break;
      }
    }
  }
  return lines.join('\n');
}
