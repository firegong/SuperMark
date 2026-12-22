import type { GitCommitEntry } from './gitPanel';

export type GitGraphRefKind = 'head' | 'branch' | 'remote' | 'tag';

export interface GitGraphRef {
  name: string;
  fullName: string;
  kind: GitGraphRefKind;
  isCurrent: boolean;
}

export interface GitGraphCommit {
  hash: string;
  shortHash: string;
  parents: string[];
  author: string;
  authorEmail: string;
  timestamp: number;
  date: string;
  subject: string;
  body: string;
  refs: GitGraphRef[];
  isHead: boolean;
}

export interface GitGraphResponse {
  commits: GitGraphCommit[];
  headHash: string | null;
  currentBranch: string;
  hasMore: boolean;
  totalReturned: number;
}

export interface GitCommitFileChange {
  path: string;
  oldPath?: string | null;
  status: string;
}

export interface GitCommitDetail {
  hash: string;
  shortHash: string;
  parents: string[];
  author: string;
  authorEmail: string;
  timestamp: number;
  date: string;
  subject: string;
  body: string;
  insertions: number;
  deletions: number;
  files: GitCommitFileChange[];
}

export interface GraphEdge {
  fromCol: number;
  toCol: number;
  colorIdx: number;
  half: 'top' | 'bottom' | 'full';
}

export interface GitGraphRowLayout {
  commit: GitGraphCommit;
  col: number;
  colorIdx: number;
  isMerge: boolean;
  isHead: boolean;
  edges: GraphEdge[];
  laneCount: number;
}

export const GRAPH_LANE_COLORS = [
  'var(--git-graph-lane-0, #3794ff)',
  'var(--git-graph-lane-1, #b180d7)',
  'var(--git-graph-lane-2, #3fb950)',
  'var(--git-graph-lane-3, #d29922)',
  'var(--git-graph-lane-4, #f85149)',
  'var(--git-graph-lane-5, #2bc3d8)',
  'var(--git-graph-lane-6, #ec6cb9)',
  'var(--git-graph-lane-7, #e3874f)',
] as const;

const SVG_NS = 'http://www.w3.org/2000/svg';

function laneColor(colorIdx: number): string {
  const normalized = ((colorIdx % GRAPH_LANE_COLORS.length) + GRAPH_LANE_COLORS.length) % GRAPH_LANE_COLORS.length;
  return GRAPH_LANE_COLORS[normalized];
}

function findFreeLane(activeLanes: Array<{ hash: string; colorIdx: number } | null>, preferredStart = 0): number {
  for (let i = preferredStart; i < activeLanes.length; i += 1) {
    if (activeLanes[i] === null) {
      return i;
    }
  }
  for (let i = 0; i < preferredStart; i += 1) {
    if (activeLanes[i] === null) {
      return i;
    }
  }
  return activeLanes.length;
}

/**
 * Computes VS Code-style swimlane columns and edge segments for a topologically
 * ordered list of Git commits (newest first).
 */
export function computeGitGraphLayout(commits: GitGraphCommit[]): { rows: GitGraphRowLayout[]; maxLanes: number } {
  const activeLanes: Array<{ hash: string; colorIdx: number } | null> = [];
  const rows: GitGraphRowLayout[] = [];
  let nextColor = 1; // Reserve color 0 for lane 0 / HEAD primary chain.
  let maxLanes = commits.length > 0 ? 1 : 0;

  const allocColor = (lane: number): number => {
    if (lane === 0) {
      return 0;
    }
    const c = nextColor;
    nextColor = (nextColor + 1) % GRAPH_LANE_COLORS.length;
    if (nextColor === 0) {
      nextColor = 1;
    }
    return c;
  };

  for (const commit of commits) {
    const edges: GraphEdge[] = [];
    const matchingCols: number[] = [];
    for (let i = 0; i < activeLanes.length; i += 1) {
      if (activeLanes[i]?.hash === commit.hash) {
        matchingCols.push(i);
      }
    }

    let col: number;
    let colorIdx: number;
    let maxColTouched = 0;

    if (matchingCols.length > 0) {
      col = matchingCols[0];
      const primaryLane = activeLanes[col];
      colorIdx = primaryLane?.colorIdx ?? allocColor(col);
      // Incoming vertical segment on the primary lane.
      edges.push({ fromCol: col, toCol: col, colorIdx, half: 'top' });
      // Secondary lanes targeting this same commit converge from above.
      for (let m = 1; m < matchingCols.length; m += 1) {
        const extraCol = matchingCols[m];
        const extraColor = activeLanes[extraCol]?.colorIdx ?? colorIdx;
        edges.push({ fromCol: extraCol, toCol: col, colorIdx: extraColor, half: 'top' });
        activeLanes[extraCol] = null;
        if (extraCol > maxColTouched) {
          maxColTouched = extraCol;
        }
      }
    } else {
      col = findFreeLane(activeLanes);
      colorIdx = commit.isHead ? 0 : allocColor(col);
      if (col === activeLanes.length) {
        activeLanes.push({ hash: commit.hash, colorIdx });
      } else {
        activeLanes[col] = { hash: commit.hash, colorIdx };
      }
    }

    if (col > maxColTouched) {
      maxColTouched = col;
    }

    // Pass-through vertical edges for unrelated active lanes.
    for (let i = 0; i < activeLanes.length; i += 1) {
      const lane = activeLanes[i];
      if (i !== col && lane !== null) {
        edges.push({ fromCol: i, toCol: i, colorIdx: lane.colorIdx, half: 'full' });
        if (i > maxColTouched) {
          maxColTouched = i;
        }
      }
    }

    // Route outgoing edges to parent commits.
    if (commit.parents.length === 0) {
      activeLanes[col] = null;
    } else {
      const firstParent = commit.parents[0];
      const existingFirstIdx = activeLanes.findIndex(
        (lane, idx) => idx !== col && lane?.hash === firstParent,
      );
      if (existingFirstIdx >= 0 && existingFirstIdx < col) {
        const targetColor = activeLanes[existingFirstIdx]?.colorIdx ?? colorIdx;
        edges.push({ fromCol: col, toCol: existingFirstIdx, colorIdx: targetColor, half: 'bottom' });
        activeLanes[col] = null;
        if (existingFirstIdx > maxColTouched) {
          maxColTouched = existingFirstIdx;
        }
      } else {
        // Keep the lower-numbered lane (e.g. main on lane 0); any higher lane
        // targeting the same parent will converge into it from above on the parent row.
        activeLanes[col] = { hash: firstParent, colorIdx };
        edges.push({ fromCol: col, toCol: col, colorIdx, half: 'bottom' });
      }

      for (let p = 1; p < commit.parents.length; p += 1) {
        const parentHash = commit.parents[p];
        const existingIdx = activeLanes.findIndex(lane => lane?.hash === parentHash);
        if (existingIdx >= 0) {
          const targetColor = activeLanes[existingIdx]?.colorIdx ?? allocColor(existingIdx);
          edges.push({ fromCol: col, toCol: existingIdx, colorIdx: targetColor, half: 'bottom' });
          if (existingIdx > maxColTouched) {
            maxColTouched = existingIdx;
          }
        } else {
          const newCol = findFreeLane(activeLanes, col + 1);
          const branchColor = allocColor(newCol);
          if (newCol === activeLanes.length) {
            activeLanes.push({ hash: parentHash, colorIdx: branchColor });
          } else {
            activeLanes[newCol] = { hash: parentHash, colorIdx: branchColor };
          }
          edges.push({ fromCol: col, toCol: newCol, colorIdx: branchColor, half: 'bottom' });
          if (newCol > maxColTouched) {
            maxColTouched = newCol;
          }
        }
      }
    }

    // Trim trailing empty slots so lanes compact cleanly after merges.
    while (activeLanes.length > 0 && activeLanes[activeLanes.length - 1] === null) {
      activeLanes.pop();
    }

    const laneCount = Math.max(1, maxColTouched + 1);
    if (laneCount > maxLanes) {
      maxLanes = laneCount;
    }

    rows.push({
      commit,
      col,
      colorIdx,
      isMerge: commit.parents.length > 1,
      isHead: commit.isHead,
      edges,
      laneCount,
    });
  }

  return { rows, maxLanes };
}

function createSvgEl(tag: string, attrs: Record<string, string>): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, v);
  }
  return el;
}

/**
 * Renders one commit row's SVG swimlane cell using safe DOM SVG element creation.
 */
export function renderGraphCellSvg(
  row: GitGraphRowLayout,
  maxLanes: number,
  rowHeight = 32,
  laneSpacing = 12,
  padX = 10,
): SVGSVGElement {
  const safeLanes = Math.max(1, maxLanes);
  const width = padX * 2 + (safeLanes - 1) * laneSpacing;
  const midY = rowHeight / 2;
  const xFor = (col: number) => padX + col * laneSpacing;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'markedit-git-graph-svg');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(rowHeight));
  svg.setAttribute('viewBox', `0 0 ${width} ${rowHeight}`);
  svg.setAttribute('aria-hidden', 'true');

  // Render pass-through and edge connectors behind the node circle.
  for (const edge of row.edges) {
    const stroke = laneColor(edge.colorIdx);
    const x1 = xFor(edge.fromCol);
    const x2 = xFor(edge.toCol);

    if (edge.half === 'full') {
      svg.appendChild(createSvgEl('line', {
        x1: String(x1),
        y1: '0',
        x2: String(x1),
        y2: String(rowHeight),
        stroke,
        'stroke-width': '1.8',
        'stroke-linecap': 'round',
      }));
    } else if (edge.half === 'top') {
      if (x1 === x2) {
        svg.appendChild(createSvgEl('line', {
          x1: String(x1),
          y1: '0',
          x2: String(x2),
          y2: String(midY),
          stroke,
          'stroke-width': '1.8',
          'stroke-linecap': 'round',
        }));
      } else {
        const d = `M ${x1} 0 C ${x1} ${midY * 0.65}, ${x2} ${midY * 0.35}, ${x2} ${midY}`;
        svg.appendChild(createSvgEl('path', {
          d,
          fill: 'none',
          stroke,
          'stroke-width': '1.8',
          'stroke-linecap': 'round',
        }));
      }
    } else if (x1 === x2) {
      svg.appendChild(createSvgEl('line', {
        x1: String(x1),
        y1: String(midY),
        x2: String(x2),
        y2: String(rowHeight),
        stroke,
        'stroke-width': '1.8',
        'stroke-linecap': 'round',
      }));
    } else {
      const bottomSpan = rowHeight - midY;
      const d = `M ${x1} ${midY} C ${x1} ${midY + bottomSpan * 0.45}, ${x2} ${midY + bottomSpan * 0.55}, ${x2} ${rowHeight}`;
      svg.appendChild(createSvgEl('path', {
        d,
        fill: 'none',
        stroke,
        'stroke-width': '1.8',
        'stroke-linecap': 'round',
      }));
    }
  }

  const cx = String(xFor(row.col));
  const cy = String(midY);
  const nodeColor = laneColor(row.colorIdx);

  if (row.isHead) {
    svg.appendChild(createSvgEl('circle', {
      class: 'markedit-git-graph-head-halo',
      cx,
      cy,
      r: '6.5',
      fill: nodeColor,
      opacity: '0.25',
    }));
  }

  if (row.isMerge) {
    svg.appendChild(createSvgEl('circle', {
      class: 'markedit-git-graph-node is-merge',
      cx,
      cy,
      r: '4.2',
      fill: 'var(--chrome-bg-solid, #1e1e1e)',
      stroke: nodeColor,
      'stroke-width': '2',
    }));
  } else {
    svg.appendChild(createSvgEl('circle', {
      class: `markedit-git-graph-node${row.isHead ? ' is-head' : ''}`,
      cx,
      cy,
      r: '3.6',
      fill: nodeColor,
      stroke: 'var(--chrome-bg-solid, #1e1e1e)',
      'stroke-width': '1.2',
    }));
  }

  return svg;
}

/**
 * Fallback linear graph builder for hosts that only expose `git_log` without `git_graph`.
 */
export function synthesizeLinearGraphFromLog(
  commits: GitCommitEntry[],
  branch: string,
): GitGraphResponse {
  const mapped: GitGraphCommit[] = commits.map((c, idx) => ({
    hash: c.hash,
    shortHash: c.shortHash,
    parents: idx + 1 < commits.length ? [commits[idx + 1].hash] : [],
    author: c.author,
    authorEmail: '',
    timestamp: 0,
    date: c.date,
    subject: c.subject,
    body: '',
    refs: idx === 0 && branch.length > 0
      ? [{ name: branch, fullName: `refs/heads/${branch}`, kind: 'head', isCurrent: true }]
      : [],
    isHead: idx === 0,
  }));

  return {
    commits: mapped,
    headHash: mapped[0]?.hash ?? null,
    currentBranch: branch.length > 0 ? branch : 'HEAD',
    hasMore: false,
    totalReturned: mapped.length,
  };
}
