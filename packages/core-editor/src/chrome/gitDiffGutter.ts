import { RangeSet, RangeSetBuilder, StateEffect, StateField, type Extension } from '@codemirror/state';
import { EditorView, GutterMarker, ViewPlugin, ViewUpdate, gutter } from '@codemirror/view';
import { getDocumentPath, onDocumentPathChange } from '../common/documentPath';
import { t } from './i18n';

export type GitLineChangeKind = 'added' | 'modified' | 'deleted';

export interface GitFileHeadContentPayload {
  inRepo: boolean;
  tracked: boolean;
  content: string | null;
}

const GIT_STATE_CHANGED_EVENT = 'supermark-git-state-changed';
const MAX_LCS_CELLS = 250_000;
const MAX_UNTRACKED_MARKED_LINES = 5_000;
const DIFF_DEBOUNCE_MS = 140;

export function notifyGitStateChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(GIT_STATE_CHANGED_EVENT));
  }
}

function splitNormalizedLines(text: string): string[] {
  if (text.length === 0) {
    return [];
  }
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const raw = normalized.split('\n');
  // Drop the single trailing empty sentinel produced by a terminating newline so
  // adding/removing a final newline doesn't look like an extra blank line diff.
  if (raw.length > 1 && raw[raw.length - 1] === '') {
    raw.pop();
  }
  return raw;
}

/**
 * Computes 1-based line numbers in `currentText` that are added, modified, or mark a deletion
 * relative to `baseText` (Git HEAD).
 */
export function computeGitLineChanges(
  baseText: string,
  currentText: string,
): Map<number, GitLineChangeKind> {
  const result = new Map<number, GitLineChangeKind>();
  const baseLines = splitNormalizedLines(baseText);
  const currLines = splitNormalizedLines(currentText);

  if (baseLines.length === 0 && currLines.length === 0) {
    return result;
  }

  // Fast trim of identical prefix & suffix lines.
  let prefix = 0;
  const minLen = Math.min(baseLines.length, currLines.length);
  while (prefix < minLen && baseLines[prefix] === currLines[prefix]) {
    prefix += 1;
  }

  if (prefix === baseLines.length && prefix === currLines.length) {
    return result;
  }

  let baseEnd = baseLines.length;
  let currEnd = currLines.length;
  while (
    baseEnd > prefix
    && currEnd > prefix
    && baseLines[baseEnd - 1] === currLines[currEnd - 1]
  ) {
    baseEnd -= 1;
    currEnd -= 1;
  }

  const baseMid = baseLines.slice(prefix, baseEnd);
  const currMid = currLines.slice(prefix, currEnd);
  const totalCurrLines = Math.max(1, currLines.length);

  const recordHunk = (delCount: number, insStartZeroBased: number, insCount: number) => {
    if (delCount === 0 && insCount === 0) {
      return;
    }
    if (delCount === 0) {
      for (let i = 0; i < insCount; i += 1) {
        result.set(insStartZeroBased + i + 1, 'added');
      }
      return;
    }
    if (insCount === 0) {
      const anchor = Math.max(1, Math.min(totalCurrLines, insStartZeroBased === 0 ? 1 : insStartZeroBased));
      if (!result.has(anchor)) {
        result.set(anchor, 'deleted');
      }
      return;
    }
    const modifiedCount = Math.min(delCount, insCount);
    for (let i = 0; i < modifiedCount; i += 1) {
      result.set(insStartZeroBased + i + 1, 'modified');
    }
    for (let i = modifiedCount; i < insCount; i += 1) {
      result.set(insStartZeroBased + i + 1, 'added');
    }
  };

  if (baseMid.length === 0 || currMid.length === 0) {
    recordHunk(baseMid.length, prefix, currMid.length);
    return result;
  }

  // Fallback for huge rewrites so typing stays responsive.
  if (baseMid.length * currMid.length > MAX_LCS_CELLS) {
    recordHunk(baseMid.length, prefix, currMid.length);
    return result;
  }

  // Exact LCS DP on the trimmed middle window.
  const rows = baseMid.length;
  const cols = currMid.length;
  const stride = cols + 1;
  const dp = new Uint32Array((rows + 1) * stride);

  for (let i = rows - 1; i >= 0; i -= 1) {
    const rowOff = i * stride;
    const nextRowOff = (i + 1) * stride;
    const bLine = baseMid[i];
    for (let j = cols - 1; j >= 0; j -= 1) {
      if (bLine === currMid[j]) {
        dp[rowOff + j] = dp[nextRowOff + j + 1] + 1;
      } else {
        const down = dp[nextRowOff + j];
        const right = dp[rowOff + j + 1];
        dp[rowOff + j] = down >= right ? down : right;
      }
    }
  }

  // Walk edit script and group contiguous deletions/insertions into hunks.
  let i = 0;
  let j = 0;
  let hunkDel = 0;
  let hunkIns = 0;
  let hunkInsStart = prefix;

  const flushHunk = () => {
    if (hunkDel > 0 || hunkIns > 0) {
      recordHunk(hunkDel, hunkInsStart, hunkIns);
      hunkDel = 0;
      hunkIns = 0;
    }
  };

  while (i < rows && j < cols) {
    if (baseMid[i] === currMid[j]) {
      flushHunk();
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
      if (hunkDel === 0 && hunkIns === 0) {
        hunkInsStart = prefix + j;
      }
      hunkDel += 1;
      i += 1;
    } else {
      if (hunkDel === 0 && hunkIns === 0) {
        hunkInsStart = prefix + j;
      }
      hunkIns += 1;
      j += 1;
    }
  }

  if (i < rows || j < cols) {
    if (hunkDel === 0 && hunkIns === 0) {
      hunkInsStart = prefix + j;
    }
    hunkDel += rows - i;
    hunkIns += cols - j;
  }
  flushHunk();

  return result;
}

class GitDiffLineMarker extends GutterMarker {
  readonly kind: GitLineChangeKind;

  constructor(kind: GitLineChangeKind) {
    super();
    this.kind = kind;
  }

  eq(other: GutterMarker): boolean {
    return other instanceof GitDiffLineMarker && other.kind === this.kind;
  }

  toDOM(): HTMLElement {
    const el = document.createElement('div');
    el.className = `cm-git-diff-marker is-${this.kind}`;
    el.title = this.kind === 'added'
      ? t('Added line (Git)')
      : this.kind === 'modified'
        ? t('Modified line (Git)')
        : t('Deleted lines (Git)');
    el.setAttribute('aria-hidden', 'true');
    return el;
  }
}

const addedMarker = new GitDiffLineMarker('added');
const modifiedMarker = new GitDiffLineMarker('modified');
const deletedMarker = new GitDiffLineMarker('deleted');
const emptyMarkers: RangeSet<GutterMarker> = RangeSet.empty;

const setGitDiffMarkersEffect = StateEffect.define<RangeSet<GutterMarker>>();

const gitDiffGutterField = StateField.define<RangeSet<GutterMarker>>({
  create() {
    return emptyMarkers;
  },
  update(markers, tr) {
    let next = markers.map(tr.changes);
    for (const effect of tr.effects) {
      if (effect.is(setGitDiffMarkersEffect)) {
        next = effect.value;
      }
    }
    return next;
  },
});

function buildMarkerRangeSet(
  view: EditorView,
  changes: Map<number, GitLineChangeKind>,
): RangeSet<GutterMarker> {
  if (changes.size === 0) {
    return emptyMarkers;
  }
  const builder = new RangeSetBuilder<GutterMarker>();
  const totalLines = view.state.doc.lines;
  const sortedLines = Array.from(changes.keys()).sort((a, b) => a - b);
  for (const lineNumber of sortedLines) {
    if (lineNumber < 1 || lineNumber > totalLines) {
      continue;
    }
    const kind = changes.get(lineNumber);
    if (kind === undefined) {
      continue;
    }
    const line = view.state.doc.line(lineNumber);
    const marker = kind === 'added'
      ? addedMarker
      : kind === 'modified'
        ? modifiedMarker
        : deletedMarker;
    builder.add(line.from, line.from, marker);
  }
  return builder.finish();
}

function invokeHost(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  return (window as unknown as {
    __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
  }).__TAURI_INTERNALS__?.invoke;
}

function currentWorkspaceFolder(): string | null {
  return (window as unknown as { __markeditCurrentFolderPath?: string | null }).__markeditCurrentFolderPath ?? null;
}

const gitDiffPlugin = ViewPlugin.fromClass(class {
  private readonly view: EditorView;
  private baseline: GitFileHeadContentPayload | null = null;
  private baselinePath: string | null = null;
  private fetchSeq = 0;
  private recomputeTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;
  private readonly unsubscribePath: () => void;
  private readonly onGitStateChanged: () => void;
  private readonly onEditorReset: () => void;

  constructor(view: EditorView) {
    this.view = view;
    this.onGitStateChanged = () => {
      void this.reloadBaseline(true);
    };
    this.onEditorReset = () => {
      void this.reloadBaseline(false);
    };
    this.unsubscribePath = onDocumentPathChange(() => {
      void this.reloadBaseline(true);
    });
    window.addEventListener(GIT_STATE_CHANGED_EVENT, this.onGitStateChanged);
    window.addEventListener('markedit-editor-reset', this.onEditorReset);
    void this.reloadBaseline(true);
  }

  update(update: ViewUpdate): void {
    if (update.docChanged) {
      this.scheduleRecompute();
    }
  }

  destroy(): void {
    this.destroyed = true;
    if (this.recomputeTimer !== null) {
      clearTimeout(this.recomputeTimer);
      this.recomputeTimer = null;
    }
    this.unsubscribePath();
    window.removeEventListener(GIT_STATE_CHANGED_EVENT, this.onGitStateChanged);
    window.removeEventListener('markedit-editor-reset', this.onEditorReset);
  }

  private scheduleRecompute(): void {
    if (this.recomputeTimer !== null) {
      clearTimeout(this.recomputeTimer);
    }
    this.recomputeTimer = setTimeout(() => {
      this.recomputeTimer = null;
      if (!this.destroyed) {
        this.applyDiffMarkers();
      }
    }, DIFF_DEBOUNCE_MS);
  }

  private async reloadBaseline(force: boolean): Promise<void> {
    const docPath = getDocumentPath();
    const inv = invokeHost();
    if (docPath === null || docPath.length === 0 || inv === undefined) {
      this.baseline = null;
      this.baselinePath = null;
      this.dispatchMarkers(emptyMarkers);
      return;
    }
    if (!force && this.baselinePath === docPath && this.baseline !== null) {
      this.applyDiffMarkers();
      return;
    }

    const seq = ++this.fetchSeq;
    try {
      const folder = currentWorkspaceFolder();
      const raw = await inv('git_file_head_content', { folder, path: docPath });
      if (this.destroyed || seq !== this.fetchSeq) {
        return;
      }
      if (typeof raw === 'object' && raw !== null) {
        const payload = raw as Partial<GitFileHeadContentPayload>;
        this.baseline = {
          inRepo: payload.inRepo === true,
          tracked: payload.tracked === true,
          content: typeof payload.content === 'string' ? payload.content : null,
        };
      } else {
        this.baseline = { inRepo: false, tracked: false, content: null };
      }
      this.baselinePath = docPath;
      this.applyDiffMarkers();
    } catch {
      if (this.destroyed || seq !== this.fetchSeq) {
        return;
      }
      this.baseline = null;
      this.baselinePath = docPath;
      this.dispatchMarkers(emptyMarkers);
    }
  }

  private applyDiffMarkers(): void {
    const base = this.baseline;
    if (base?.inRepo !== true) {
      this.dispatchMarkers(emptyMarkers);
      return;
    }

    const currentText = this.view.state.doc.toString();
    let changes: Map<number, GitLineChangeKind>;
    if (base.tracked) {
      if (base.content === null) {
        this.dispatchMarkers(emptyMarkers);
        return;
      }
      changes = computeGitLineChanges(base.content, currentText);
    } else {
      // Untracked file inside a Git repo: mark lines as added when non-empty.
      changes = new Map<number, GitLineChangeKind>();
      if (currentText.length > 0) {
        const count = Math.min(this.view.state.doc.lines, MAX_UNTRACKED_MARKED_LINES);
        for (let line = 1; line <= count; line += 1) {
          changes.set(line, 'added');
        }
      }
    }

    const rangeSet = buildMarkerRangeSet(this.view, changes);
    this.dispatchMarkers(rangeSet);
  }

  private dispatchMarkers(rangeSet: RangeSet<GutterMarker>): void {
    if (this.destroyed) {
      return;
    }
    const current = this.view.state.field(gitDiffGutterField, false);
    if (current?.size === 0 && rangeSet.size === 0) {
      return;
    }
    this.view.dispatch({
      effects: setGitDiffMarkersEffect.of(rangeSet),
    });
  }
});

const gitDiffGutter = gutter({
  class: 'cm-git-diff-gutter',
  markers: view => view.state.field(gitDiffGutterField, false) ?? emptyMarkers,
  initialSpacer: () => addedMarker,
});

export function gitDiffGutterExtension(): Extension {
  return [
    gitDiffGutterField,
    gitDiffGutter,
    gitDiffPlugin,
  ];
}
