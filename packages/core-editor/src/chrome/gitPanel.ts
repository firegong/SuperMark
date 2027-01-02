import { createElement } from './utils';
import { isSupportedDocumentPath } from '../common/documentKind';
import { getDocumentPath } from '../common/documentPath';
import { getEditorText, resetEditor } from '../core';
import { isContentDirty, markContentClean } from '../modules/history';
import { setStatusBarGitBranch } from './statusBar';
import { openGitSettingsModal, type GitSettingsSection } from './gitSettingsModal';
import { notifyGitStateChanged } from './gitDiffGutter';
import { t, tf } from './i18n';
import {
  applyConflictResolutions,
  parseConflictBlocks,
  type ConflictResolutionChoice,
} from './gitConflict';
import {
  computeGitGraphLayout,
  renderGraphCellSvg,
  synthesizeLinearGraphFromLog,
  type GitCommitDetail,
  type GitGraphCommit,
  type GitGraphRef,
  type GitGraphResponse,
} from './gitGraph';

interface InvokeFn {
  (cmd: string, args?: Record<string, unknown>): Promise<unknown>;
}

export interface GitChange {
  path: string;
  index_status: string;
  worktree_status: string;
  untracked: boolean;
  conflicted?: boolean;
}

export interface GitStatus {
  branch: string;
  upstream: string | null;
  ahead: number;
  behind: number;
  changes: GitChange[];
  unpushed_changes?: GitChange[];
  is_repo: boolean;
}

export interface GitAutoPullOutcome {
  isRepo: boolean;
  hasUpstream: boolean;
  fetched: boolean;
  pulled: boolean;
  behindBefore: number;
  ahead: number;
  dirty: boolean;
  skippedReason?: string | null;
  error?: string | null;
  status?: GitStatus | null;
}

export const GIT_STATUS_UPDATED_EVENT = 'markedit-git-status-updated';

export interface GitStashEntry {
  index: number;
  reference: string;
  message: string;
}

export interface GitCommitEntry {
  hash: string;
  shortHash: string;
  author: string;
  date: string;
  subject: string;
}

export type GitCommandAction =
  | 'stageAll'
  | 'unstageAll'
  | 'commit'
  | 'sync'
  | 'pull'
  | 'push'
  | 'fetch'
  | 'stashPush'
  | 'branchManager'
  | 'settings'
  | 'initRepo'
  | 'undoLastCommit';

const GIT_PANE_CONTAINER_ATTR = 'data-markedit-git-panel-host';

export interface SimplifiedGitStatus {
  symbol: 'A' | 'M' | 'D' | '!';
  cssClass: 'A' | 'M' | 'D' | 'C';
  label: string;
}

/**
 * Collapses raw Git porcelain status codes (M/A/U/?/R/T/C/D) into four simple,
 * high-signal indicators so file rows stay clean and scannable in narrow sidebars:
 * - `A`: Added / New (merges Added + Untracked + Copied)
 * - `M`: Modified (merges Modified + Renamed + Typechange)
 * - `D`: Deleted
 * - `!`: Merge Conflict
 */
export function simplifyGitStatus(
  change: GitChange,
  mode: 'staged' | 'changes' | 'merge',
): SimplifiedGitStatus {
  if (mode === 'merge' || change.conflicted === true) {
    return { symbol: '!', cssClass: 'C', label: t('Merge Conflict') };
  }
  if (mode === 'changes' && change.untracked) {
    return { symbol: 'A', cssClass: 'A', label: t('New (Untracked)') };
  }
  const raw = (mode === 'staged' ? change.index_status : change.worktree_status).toUpperCase();
  if (raw === 'A' || raw === '?' || raw === 'U') {
    return { symbol: 'A', cssClass: 'A', label: raw === 'A' ? t('Added') : t('New (Untracked)') };
  }
  if (raw === 'D') {
    return { symbol: 'D', cssClass: 'D', label: t('Deleted') };
  }
  if (raw === 'R') {
    return { symbol: 'M', cssClass: 'M', label: t('Renamed') };
  }
  if (raw === 'C') {
    return { symbol: 'A', cssClass: 'A', label: t('Copied') };
  }
  return { symbol: 'M', cssClass: 'M', label: t('Modified') };
}

let activeRowMenuCleanup: (() => void) | null = null;
let activeRowMenuList: HTMLElement | null = null;
let activeRowMenuAnchor: HTMLElement | null = null;

function closeGitRowMenu(onlyForList?: HTMLElement): void {
  if (onlyForList !== undefined && activeRowMenuList !== onlyForList) {
    return;
  }
  activeRowMenuCleanup?.();
  activeRowMenuCleanup = null;
  activeRowMenuList = null;
  activeRowMenuAnchor = null;
}

function openGitRowMenu(
  anchor: HTMLElement,
  entries: Array<{ label: string; danger?: boolean; onSelect: () => void }>,
  ownerList?: HTMLElement,
): void {
  if (activeRowMenuCleanup !== null && activeRowMenuAnchor === anchor) {
    closeGitRowMenu();
    return;
  }
  closeGitRowMenu();
  const menu = createElement('div', 'markedit-chrome-panel markedit-chrome-context-menu markedit-git-row-menu');
  menu.setAttribute('role', 'menu');

  const cleanup = () => {
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKeyDown, true);
    menu.remove();
    if (activeRowMenuCleanup === cleanup) {
      activeRowMenuCleanup = null;
      activeRowMenuList = null;
      activeRowMenuAnchor = null;
    }
  };

  const onOutside = (event: Event) => {
    if (event.target instanceof Node && (menu.contains(event.target) || anchor.contains(event.target))) {
      return;
    }
    cleanup();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cleanup();
    }
  };

  for (const entry of entries) {
    const btn = createElement(
      'button',
      `markedit-chrome-context-item markedit-git-row-menu-item${entry.danger === true ? ' is-danger' : ''}`,
      menu,
      entry.label,
    ) as HTMLButtonElement;
    btn.type = 'button';
    btn.setAttribute('role', 'menuitem');
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      cleanup();
      entry.onSelect();
    });
  }

  document.body.appendChild(menu);
  const rect = anchor.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  const left = Math.max(8, Math.min(window.innerWidth - menuRect.width - 8, rect.right - menuRect.width));
  const top = rect.bottom + menuRect.height + 8 <= window.innerHeight
    ? rect.bottom + 4
    : Math.max(8, rect.top - menuRect.height - 4);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;

  document.addEventListener('pointerdown', onOutside, true);
  document.addEventListener('keydown', onKeyDown, true);
  activeRowMenuCleanup = cleanup;
  activeRowMenuList = ownerList ?? null;
  activeRowMenuAnchor = anchor;
}

function invoke(): InvokeFn | undefined {
  return (window as unknown as { __TAURI_INTERNALS__?: { invoke?: InvokeFn } }).__TAURI_INTERNALS__?.invoke;
}

function fileName(p: string): string {
  const idx = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  return idx >= 0 ? p.slice(idx + 1) : p;
}

function dirName(p: string): string {
  const idx = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  return idx > 0 ? p.slice(0, idx) : '';
}

function currentFolderPath(): string | null {
  const w = window as unknown as { __markeditCurrentFolderPath?: string | null };
  return w.__markeditCurrentFolderPath ?? null;
}

function joinRepoPath(folder: string, relPath: string): string {
  const cleanFolder = folder.replace(/\\/g, '/').replace(/\/+$/, '');
  const cleanRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  return `${cleanFolder}/${cleanRel}`;
}

function formatBranchBadge(st: GitStatus): string {
  const branchName = st.branch.length > 0 ? st.branch : 'HEAD';
  const aheadText = st.ahead > 0 ? ` ↑${st.ahead}` : '';
  const behindText = st.behind > 0 ? ` ↓${st.behind}` : '';
  return `⎇ ${branchName}${aheadText}${behindText}`;
}

function publishGitStatusUpdated(folder: string | null, status: GitStatus | null): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(GIT_STATUS_UPDATED_EVENT, { detail: { folder, status } }));
  }
}

function updateStatusBarFromGit(st: GitStatus | null, folderOverride?: string | null): void {
  const folder = folderOverride !== undefined ? folderOverride : currentFolderPath();
  if (st?.is_repo !== true) {
    setStatusBarGitBranch(null);
    publishGitStatusUpdated(folder, null);
    return;
  }
  const branchText = formatBranchBadge(st);
  const upstreamInfo = (st.upstream?.length ?? 0) > 0
    ? ` (${st.upstream})`
    : '';
  const changeCount = st.changes.length;
  const unpushedCount = st.unpushed_changes?.length ?? 0;
  const summarySuffix = unpushedCount > 0 && changeCount === 0
    ? tf('{count} unpushed file(s)', { count: unpushedCount })
    : tf('{count} change(s)', { count: changeCount });
  setStatusBarGitBranch(
    branchText,
    tf('Git Branch: {branch}{upstream} — {summary}. Click to open Source Control.', {
      branch: st.branch,
      upstream: upstreamInfo,
      summary: summarySuffix,
    }),
  );
  publishGitStatusUpdated(folder, st);
}

/** Publishes Git status obtained outside gitPanel (e.g. auto-pull on open) to Status Bar and Explorer. */
export function publishExternalGitStatus(folder: string, st: GitStatus | null): void {
  updateStatusBarFromGit(st, folder);
}

async function confirmDialog(title: string, message: string, okLabel: string): Promise<boolean> {
  const ui = window.chromeUI;
  if (ui !== undefined) {
    const idx = await ui.showAlert({
      title,
      message,
      buttons: [okLabel, t('Cancel')],
    });
    return idx === 0;
  }
  return false;
}

async function promptDialog(title: string, placeholder: string, defaultValue = ''): Promise<string | undefined> {
  const ui = window.chromeUI;
  if (ui !== undefined) {
    return ui.showTextBox({
      title,
      placeholder,
      defaultValue,
    });
  }
  return undefined;
}

async function notifyInfo(title: string, message: string): Promise<void> {
  const ui = window.chromeUI;
  if (ui !== undefined) {
    await ui.showAlert({
      title,
      message,
      buttons: ['OK'],
    });
  }
}

function renderDiffLines(container: HTMLElement, diffText: string): void {
  container.innerHTML = '';
  const trimmed = diffText.trimEnd();
  if (trimmed.length === 0) {
    createElement('div', 'markedit-git-diff-empty', container, t('(No differences to display)'));
    return;
  }
  const lines = trimmed.split(/\r?\n/);
  for (const line of lines) {
    let cls = 'markedit-git-diff-line markedit-git-diff-ctx';
    if (
      line.startsWith('diff --git ')
      || line.startsWith('index ')
      || line.startsWith('--- ')
      || line.startsWith('+++ ')
      || line.startsWith('new file ')
      || line.startsWith('deleted file ')
      || line.startsWith('commit ')
      || line.startsWith('Author:')
      || line.startsWith('Date:')
    ) {
      cls = 'markedit-git-diff-line markedit-git-diff-meta';
    } else if (line.startsWith('@@')) {
      cls = 'markedit-git-diff-line markedit-git-diff-hunk';
    } else if (line.startsWith('+')) {
      cls = 'markedit-git-diff-line markedit-git-diff-add';
    } else if (line.startsWith('-')) {
      cls = 'markedit-git-diff-line markedit-git-diff-del';
    }
    createElement('div', cls, container, line.length > 0 ? line : ' ');
  }
}

interface DiffModalOptions {
  folder: string;
  path?: string;
  staged?: boolean;
  commitHash?: string;
  titleText: string;
  initialDiff: string;
  onRefresh?: () => Promise<void>;
}

function openDiffModal(options: DiffModalOptions): void {
  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop markedit-git-diff-backdrop');
  const dialog = createElement('div', 'markedit-chrome-panel markedit-git-diff-modal', backdrop);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');

  let currentStaged = options.staged === true;

  const close = () => {
    document.removeEventListener('keydown', onKeyDown, true);
    backdrop.remove();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };
  document.addEventListener('keydown', onKeyDown, true);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) {
      close();
    }
  });

  const header = createElement('div', 'markedit-git-diff-header', dialog);
  const titleWrap = createElement('div', 'markedit-git-diff-titlewrap', header);
  createElement('span', 'markedit-git-diff-title', titleWrap, options.titleText);
  const modeBadge = createElement(
    'span',
    'markedit-git-diff-badge',
    titleWrap,
    options.commitHash !== undefined
      ? t('Commit')
      : (currentStaged ? t('Staged') : t('Working Tree')),
  );

  const controls = createElement('div', 'markedit-git-diff-controls', header);
  const body = createElement('pre', 'markedit-git-diff-body', dialog);
  renderDiffLines(body, options.initialDiff);

  const loadFileDiff = async (stagedFlag: boolean) => {
    const inv = invoke();
    if (inv === undefined || options.path === undefined) return;
    currentStaged = stagedFlag;
    modeBadge.textContent = currentStaged ? t('Staged') : t('Working Tree');
    try {
      const nextDiff = (await inv('git_diff', {
        folder: options.folder,
        path: options.path,
        staged: currentStaged,
      })) as string;
      renderDiffLines(body, nextDiff);
    } catch (err) {
      renderDiffLines(body, tf('Failed to load diff: {error}', { error: String(err) }));
    }
  };

  if (options.path !== undefined) {
    const filePath = options.path;
    const toggleBtn = createElement(
      'button',
      'markedit-chrome-button',
      controls,
      currentStaged ? t('View Working') : t('View Staged'),
    ) as HTMLButtonElement;
    toggleBtn.type = 'button';
    toggleBtn.addEventListener('click', () => {
      const nextStaged = !currentStaged;
      toggleBtn.textContent = nextStaged ? t('View Working') : t('View Staged');
      void loadFileDiff(nextStaged);
    });

    const stageToggleBtn = createElement(
      'button',
      'markedit-chrome-button',
      controls,
      currentStaged ? t('Unstage') : t('Stage'),
    ) as HTMLButtonElement;
    stageToggleBtn.type = 'button';
    stageToggleBtn.addEventListener('click', () => {
      void (async () => {
        const inv = invoke();
        if (inv === undefined) return;
        const cmd = currentStaged ? 'git_unstage' : 'git_stage';
        await inv(cmd, { folder: options.folder, paths: [filePath] });
        currentStaged = !currentStaged;
        stageToggleBtn.textContent = currentStaged ? t('Unstage') : t('Stage');
        toggleBtn.textContent = currentStaged ? t('View Working') : t('View Staged');
        await loadFileDiff(currentStaged);
        if (options.onRefresh !== undefined) {
          await options.onRefresh();
        }
      })();
    });

    const fullPath = joinRepoPath(options.folder, filePath);
    if (isSupportedDocumentPath(fullPath)) {
      const openBtn = createElement('button', 'markedit-chrome-button', controls, t('Open File')) as HTMLButtonElement;
      openBtn.type = 'button';
      openBtn.addEventListener('click', () => {
        void (async () => {
          const inv = invoke();
          if (inv === undefined) return;
          await inv('open_document', { path: fullPath });
          close();
        })();
      });
    }
  }

  const closeBtn = createElement('button', 'markedit-chrome-button markedit-chrome-action-button', controls, t('Close')) as HTMLButtonElement;
  closeBtn.type = 'button';
  closeBtn.addEventListener('click', close);

  document.body.appendChild(backdrop);
}

interface ConflictModalOptions {
  folder: string;
  path: string;
  initialContent: string;
  onResolved: () => Promise<void>;
}

function openConflictResolverModal(options: ConflictModalOptions): void {
  const existing = document.querySelector('.markedit-git-conflict-backdrop');
  if (existing !== null) {
    existing.remove();
  }

  const blocks = parseConflictBlocks(options.initialContent);
  const choices = new Map<number, ConflictResolutionChoice>();

  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop markedit-git-conflict-backdrop');
  const dialog = createElement('div', 'markedit-chrome-panel markedit-git-conflict-modal', backdrop);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', tf('Resolve Merge Conflicts: {path}', { path: options.path }));

  const close = () => {
    document.removeEventListener('keydown', onKeyDown, true);
    backdrop.remove();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };
  document.addEventListener('keydown', onKeyDown, true);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) {
      close();
    }
  });

  const header = createElement('div', 'markedit-git-diff-header', dialog);
  const titleWrap = createElement('div', 'markedit-git-diff-titlewrap', header);
  createElement('span', 'markedit-git-diff-title', titleWrap, tf('Resolve Conflicts: {path}', { path: options.path }));
  const summaryBadge = createElement(
    'span',
    'markedit-git-diff-badge',
    titleWrap,
    blocks.length > 0 ? tf('{resolved} / {total} resolved', { resolved: 0, total: blocks.length }) : t('No markers'),
  );

  const controls = createElement('div', 'markedit-git-diff-controls', header);

  const errorBanner = createElement('div', 'markedit-git-modal-error', dialog);
  errorBanner.hidden = true;

  const body = createElement('div', 'markedit-git-conflict-body', dialog);

  const applyStrategyDirectly = async (strategy: ConflictResolutionChoice) => {
    const inv = invoke();
    if (inv === undefined) return;
    errorBanner.hidden = true;
    try {
      await inv('git_resolve_conflict', {
        folder: options.folder,
        path: options.path,
        strategy,
        stage: true,
      });
      await reloadOpenDocumentIfInsideRepo(inv, options.folder);
      close();
      await options.onResolved();
    } catch (err) {
      errorBanner.textContent = String(err);
      errorBanner.hidden = false;
    }
  };

  const saveAndStageBtn = createElement(
    'button',
    'markedit-chrome-button markedit-chrome-action-button',
    controls,
    t('Save & Stage'),
  ) as HTMLButtonElement;
  saveAndStageBtn.type = 'button';

  const updateSummary = () => {
    if (blocks.length === 0) {
      summaryBadge.textContent = t('No conflict markers');
      saveAndStageBtn.hidden = true;
      return;
    }
    summaryBadge.textContent = tf('{resolved} / {total} resolved', { resolved: choices.size, total: blocks.length });
    saveAndStageBtn.disabled = choices.size < blocks.length;
  };

  const choiceButtonsByBlock = new Map<number, Map<ConflictResolutionChoice, HTMLButtonElement>>();

  const selectChoice = (blockIdx: number, choice: ConflictResolutionChoice) => {
    choices.set(blockIdx, choice);
    const map = choiceButtonsByBlock.get(blockIdx);
    if (map !== undefined) {
      for (const [key, btn] of map.entries()) {
        btn.classList.toggle('is-active', key === choice);
        btn.setAttribute('aria-pressed', key === choice ? 'true' : 'false');
      }
    }
    updateSummary();
  };

  if (blocks.length > 0) {
    const allCurrentBtn = createElement('button', 'markedit-chrome-button', controls, t('All Current')) as HTMLButtonElement;
    allCurrentBtn.type = 'button';
    allCurrentBtn.addEventListener('click', () => {
      for (const b of blocks) selectChoice(b.index, 'ours');
    });

    const allIncomingBtn = createElement('button', 'markedit-chrome-button', controls, t('All Incoming')) as HTMLButtonElement;
    allIncomingBtn.type = 'button';
    allIncomingBtn.addEventListener('click', () => {
      for (const b of blocks) selectChoice(b.index, 'theirs');
    });

    const allBothBtn = createElement('button', 'markedit-chrome-button', controls, t('All Both')) as HTMLButtonElement;
    allBothBtn.type = 'button';
    allBothBtn.addEventListener('click', () => {
      for (const b of blocks) selectChoice(b.index, 'both');
    });

    for (const block of blocks) {
      const card = createElement('div', 'markedit-git-conflict-card', body);
      const cardHead = createElement('div', 'markedit-git-conflict-card-head', card);
      createElement(
        'span',
        'markedit-git-conflict-card-title',
        cardHead,
        tf('Conflict #{num} (lines {start}–{end})', {
          num: block.index + 1,
          start: block.startLine + 1,
          end: block.endLine + 1,
        }),
      );

      const cardBtns = createElement('div', 'markedit-git-conflict-card-btns', cardHead);
      const btnMap = new Map<ConflictResolutionChoice, HTMLButtonElement>();
      const defs: Array<{ key: ConflictResolutionChoice; label: string }> = [
        { key: 'ours', label: t('Accept Current') },
        { key: 'theirs', label: t('Accept Incoming') },
        { key: 'both', label: t('Accept Both') },
      ];
      for (const def of defs) {
        const btn = createElement('button', 'markedit-git-action markedit-git-conflict-choice', cardBtns, def.label) as HTMLButtonElement;
        btn.type = 'button';
        btn.dataset.choice = def.key;
        btn.addEventListener('click', () => selectChoice(block.index, def.key));
        btnMap.set(def.key, btn);
      }
      choiceButtonsByBlock.set(block.index, btnMap);

      const sides = createElement('div', 'markedit-git-conflict-sides', card);

      const oursPane = createElement('div', 'markedit-git-conflict-side is-ours', sides);
      createElement('div', 'markedit-git-conflict-side-label', oursPane, tf('Current ({label})', { label: block.oursLabel }));
      createElement('pre', 'markedit-git-conflict-code', oursPane, block.ours.length > 0 ? block.ours : t('(empty)'));

      const theirsPane = createElement('div', 'markedit-git-conflict-side is-theirs', sides);
      createElement('div', 'markedit-git-conflict-side-label', theirsPane, tf('Incoming ({label})', { label: block.theirsLabel }));
      createElement('pre', 'markedit-git-conflict-code', theirsPane, block.theirs.length > 0 ? block.theirs : t('(empty)'));
    }

    saveAndStageBtn.addEventListener('click', () => {
      void (async () => {
        const inv = invoke();
        if (inv === undefined) return;
        if (choices.size < blocks.length) {
          errorBanner.textContent = t('Select a resolution for every conflict block first.');
          errorBanner.hidden = false;
          return;
        }
        errorBanner.hidden = true;
        try {
          const resolvedContent = applyConflictResolutions(options.initialContent, choices);
          await inv('git_resolve_conflict', {
            folder: options.folder,
            path: options.path,
            strategy: 'manual',
            content: resolvedContent,
            stage: true,
          });
          await reloadOpenDocumentIfInsideRepo(inv, options.folder);
          close();
          await options.onResolved();
        } catch (err) {
          errorBanner.textContent = String(err);
          errorBanner.hidden = false;
        }
      })();
    });
  } else {
    const fallbackBox = createElement('div', 'markedit-git-conflict-fallback', body);
    createElement(
      'div',
      'markedit-git-clone-subtitle',
      fallbackBox,
      t('No inline conflict markers were found (for example, a binary or delete/modify conflict). Choose which version to keep:'),
    );
    const fallbackActions = createElement('div', 'markedit-git-settings-row-actions', fallbackBox);
    const keepOursBtn = createElement('button', 'markedit-chrome-button', fallbackActions, t('Keep Current (Ours)')) as HTMLButtonElement;
    keepOursBtn.type = 'button';
    keepOursBtn.addEventListener('click', () => {
      void applyStrategyDirectly('ours');
    });
    const keepTheirsBtn = createElement('button', 'markedit-chrome-button', fallbackActions, t('Take Incoming (Theirs)')) as HTMLButtonElement;
    keepTheirsBtn.type = 'button';
    keepTheirsBtn.addEventListener('click', () => {
      void applyStrategyDirectly('theirs');
    });
  }

  const fullPath = joinRepoPath(options.folder, options.path);
  if (isSupportedDocumentPath(fullPath)) {
    const openBtn = createElement('button', 'markedit-chrome-button', controls, t('Open in Editor')) as HTMLButtonElement;
    openBtn.type = 'button';
    openBtn.addEventListener('click', () => {
      void (async () => {
        const inv = invoke();
        if (inv === undefined) return;
        await inv('open_document', { path: fullPath });
        close();
      })();
    });
  }

  const closeBtn = createElement('button', 'markedit-chrome-button', controls, t('Close')) as HTMLButtonElement;
  closeBtn.type = 'button';
  closeBtn.addEventListener('click', close);

  updateSummary();
  document.body.appendChild(backdrop);
}

async function openBranchManagerModal(
  folder: string,
  currentBranch: string,
  onChanged: () => Promise<void>,
): Promise<void> {
  const inv = invoke();
  if (inv === undefined) return;

  let branches: string[] = [];
  try {
    const raw = (await inv('git_branches', { folder })) as unknown;
    if (Array.isArray(raw)) {
      branches = raw.filter((item): item is string => typeof item === 'string');
    }
  } catch (err) {
    await notifyInfo(t('Branches Error'), String(err));
    return;
  }

  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop markedit-git-branch-backdrop');
  const dialog = createElement('div', 'markedit-chrome-panel markedit-chrome-modal markedit-git-branch-modal', backdrop);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');

  const close = () => {
    document.removeEventListener('keydown', onKeyDown, true);
    backdrop.remove();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };
  document.addEventListener('keydown', onKeyDown, true);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) {
      close();
    }
  });

  createElement('div', 'markedit-chrome-modal-title', dialog, t('Git Branches'));

  const createRow = createElement('div', 'markedit-git-branch-create', dialog);
  const newBranchInput = createElement('input', 'markedit-chrome-input markedit-git-branch-input', createRow) as HTMLInputElement;
  newBranchInput.type = 'text';
  newBranchInput.placeholder = t('New branch name (e.g. feat/notes)');
  const createBtn = createElement('button', 'markedit-chrome-button markedit-chrome-action-button', createRow, t('Create')) as HTMLButtonElement;
  createBtn.type = 'button';

  const errorBanner = createElement('div', 'markedit-git-modal-error', dialog);
  errorBanner.hidden = true;

  const showModalError = (msg: string) => {
    errorBanner.textContent = msg;
    errorBanner.hidden = false;
  };

  const createAndSwitch = async () => {
    const name = newBranchInput.value.trim();
    if (name.length === 0) return;
    try {
      await inv('git_create_branch', { folder, name, switchTo: true });
      close();
      await onChanged();
    } catch (err) {
      showModalError(String(err));
    }
  };

  createBtn.addEventListener('click', () => {
    void createAndSwitch();
  });
  newBranchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void createAndSwitch();
    }
  });

  const list = createElement('div', 'markedit-git-branch-list', dialog);
  if (branches.length === 0) {
    createElement('div', 'markedit-git-empty', list, t('No local branches yet.'));
  } else {
    for (const branchName of branches) {
      const row = createElement('div', 'markedit-git-branch-row', list);
      const isCurrent = branchName === currentBranch;
      const label = createElement(
        'span',
        `markedit-git-branch-name${isCurrent ? ' is-current' : ''}`,
        row,
        `${isCurrent ? '✓ ' : ''}${branchName}`,
      );
      label.title = branchName;

      const actions = createElement('div', 'markedit-git-branch-actions', row);
      if (!isCurrent) {
        const switchBtn = createElement('button', 'markedit-git-action', actions, t('Switch')) as HTMLButtonElement;
        switchBtn.type = 'button';
        switchBtn.addEventListener('click', () => {
          void (async () => {
            try {
              await inv('git_checkout', { folder, branch: branchName });
              await reloadOpenDocumentIfInsideRepo(inv, folder);
              close();
              await onChanged();
            } catch (err) {
              showModalError(String(err));
            }
          })();
        });

        const mergeBtn = createElement('button', 'markedit-git-action', actions, t('Merge')) as HTMLButtonElement;
        mergeBtn.type = 'button';
        mergeBtn.title = tf('Merge {branch} into {current}', { branch: branchName, current: currentBranch });
        mergeBtn.addEventListener('click', () => {
          void (async () => {
            try {
              await inv('git_merge_branch', { folder, branch: branchName });
              await reloadOpenDocumentIfInsideRepo(inv, folder);
              close();
              await onChanged();
            } catch (err) {
              showModalError(String(err));
            }
          })();
        });

        const deleteBtn = createElement('button', 'markedit-git-action markedit-git-action-danger', actions, t('Delete')) as HTMLButtonElement;
        deleteBtn.type = 'button';
        deleteBtn.title = tf('Delete branch {branch}', { branch: branchName });
        deleteBtn.addEventListener('click', () => {
          void (async () => {
            const ok = await confirmDialog(
              t('Delete Branch'),
              tf('Delete local branch "{branch}"?', { branch: branchName }),
              t('Delete'),
            );
            if (!ok) return;
            try {
              await inv('git_delete_branch', { folder, name: branchName, force: false });
              close();
              await onChanged();
            } catch (err) {
              showModalError(String(err));
            }
          })();
        });
      }
    }
  }

  const footer = createElement('div', 'markedit-chrome-modal-footer', dialog);
  const closeBtn = createElement('button', 'markedit-chrome-button', footer, t('Close')) as HTMLButtonElement;
  closeBtn.type = 'button';
  closeBtn.addEventListener('click', close);

  document.body.appendChild(backdrop);
  newBranchInput.focus();
}

/** Query current folder's Git status solely to keep the Status Bar branch pill up to date. */
export async function refreshGitStatusBar(): Promise<void> {
  const inv = invoke();
  const folder = currentFolderPath();
  if (inv === undefined || folder === null) {
    updateStatusBarFromGit(null);
    return;
  }
  try {
    const isRepo = (await inv('git_is_repo', { folder })) as boolean;
    if (!isRepo) {
      updateStatusBarFromGit(null);
      return;
    }
    const st = (await inv('git_status', { folder })) as GitStatus;
    updateStatusBarFromGit(st);
  } catch {
    updateStatusBarFromGit(null);
  }
}

function getMountedGitPanelRefresh(): (() => Promise<void>) | undefined {
  const host = document.querySelector(`[${GIT_PANE_CONTAINER_ATTR}="true"]`);
  if (host === null) {
    return undefined;
  }
  return (host as unknown as { __refreshGit?: () => Promise<void> }).__refreshGit;
}

function isPathInsideFolder(filePath: string, folder: string): boolean {
  const normFile = filePath.replace(/\\/g, '/').toLowerCase();
  const normFolder = folder.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return normFolder.length > 0 && (normFile === normFolder || normFile.startsWith(`${normFolder}/`));
}

/**
 * Flushes unsaved editor edits to disk if the currently open file lives inside `folder`.
 * Prevents "nothing to commit, working tree clean" when committing right after editing
 * (especially on iPadOS where touch editing relies on auto-save).
 */
async function flushDirtyDocumentForGit(inv: InvokeFn, folder: string): Promise<boolean> {
  const docPath = getDocumentPath();
  if (docPath === null || docPath.length === 0 || !isPathInsideFolder(docPath, folder)) {
    return false;
  }
  if (!isContentDirty()) {
    return false;
  }
  try {
    const text = getEditorText();
    await inv('save_document_content', { text, saveAs: false, silent: true });
    return true;
  } catch {
    return false;
  }
}

/** Checks whether the currently open document belongs to `folder` and has unsaved edits in the editor buffer. */
export function isOpenDocumentDirtyInsideFolder(folder: string): boolean {
  const docPath = getDocumentPath();
  if (docPath === null || docPath.length === 0 || !isPathInsideFolder(docPath, folder)) {
    return false;
  }
  return isContentDirty();
}

/**
 * Reloads the currently open document from disk if it belongs to `folder` and its on-disk content
 * differs from the editor buffer. Called after Git operations that modify the working tree
 * (discard, pull, sync, checkout, merge, stash, conflict resolution) so the editor never shows
 * stale text or accidentally overwrites updated files on the next auto-save.
 */
export async function reloadOpenDocumentIfInsideRepo(inv: InvokeFn, folder: string): Promise<boolean> {
  const docPath = getDocumentPath();
  if (docPath === null || docPath.length === 0 || !isPathInsideFolder(docPath, folder)) {
    return false;
  }
  try {
    const raw = await inv('read_tab_file', { path: docPath });
    if (typeof raw !== 'object' || raw === null) {
      return false;
    }
    const reply = raw as { text?: unknown };
    if (typeof reply.text !== 'string') {
      return false;
    }
    let currentText: string;
    try {
      currentText = getEditorText();
    } catch {
      return false;
    }
    if (reply.text !== currentText) {
      await resetEditor(reply.text, undefined, false);
      markContentClean();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** Dispatch a VS Code-style Git command from the Command Palette or shortcuts. */
export async function executeGitCommand(action: GitCommandAction): Promise<void> {
  const inv = invoke();
  const folder = currentFolderPath();
  if (inv === undefined || folder === null) {
    await notifyInfo(t('Source Control'), t('Open a folder first to use Git commands.'));
    return;
  }

  const refreshAfter = async () => {
    const mountedRefresh = getMountedGitPanelRefresh();
    if (mountedRefresh !== undefined) {
      await mountedRefresh();
    } else {
      await refreshGitStatusBar();
    }
  };

  try {
    if (action === 'initRepo') {
      const msg = (await inv('git_init_repo', { folder })) as string;
      await refreshAfter();
      if (msg.length > 0) await notifyInfo(t('Git Initialize'), msg);
      return;
    }

    const isRepo = (await inv('git_is_repo', { folder })) as boolean;
    if (!isRepo) {
      const initOk = await confirmDialog(
        t('Not a Git Repository'),
        t('The opened folder is not a Git repository yet. Initialize one now?'),
        t('Initialize Repository'),
      );
      if (initOk) {
        await inv('git_init_repo', { folder });
        await refreshAfter();
      }
      return;
    }

    switch (action) {
      case 'stageAll':
        await flushDirtyDocumentForGit(inv, folder);
        await inv('git_stage_all', { folder });
        break;
      case 'unstageAll':
        await inv('git_unstage_all', { folder });
        break;
      case 'commit': {
        const msg = await promptDialog(t('Git Commit'), t('Commit message'));
        if (msg === undefined || msg.trim().length === 0) return;
        await flushDirtyDocumentForGit(inv, folder);
        const st = (await inv('git_status', { folder })) as GitStatus;
        const hasStaged = st.changes.some((c) => c.index_status !== '.' && c.index_status !== '?' && c.conflicted !== true);
        let stageAll = false;
        if (!hasStaged && st.changes.length > 0) {
          stageAll = await confirmDialog(
            t('No Staged Changes'),
            t('There are no staged changes to commit. Stage all changes and commit?'),
            t('Stage All & Commit'),
          );
          if (!stageAll) return;
        }
        if (stageAll) {
          await inv('git_stage_all', { folder });
        }
        await inv('git_commit', { folder, message: msg.trim(), amend: false, all: false });
        break;
      }
      case 'sync':
        await inv('git_sync', { folder });
        await reloadOpenDocumentIfInsideRepo(inv, folder);
        break;
      case 'pull':
        await inv('git_pull', { folder });
        await reloadOpenDocumentIfInsideRepo(inv, folder);
        break;
      case 'push':
        await inv('git_push', { folder });
        break;
      case 'fetch':
        await inv('git_fetch', { folder });
        break;
      case 'stashPush': {
        const msg = await promptDialog(t('Stash Changes (optional message)'), t('Stash description'));
        if (msg === undefined) return;
        await flushDirtyDocumentForGit(inv, folder);
        await inv('git_stash_push', { folder, message: msg.trim().length > 0 ? msg.trim() : null });
        await reloadOpenDocumentIfInsideRepo(inv, folder);
        break;
      }
      case 'branchManager': {
        const st = (await inv('git_status', { folder })) as GitStatus;
        await openBranchManagerModal(folder, st.branch, refreshAfter);
        return;
      }
      case 'settings': {
        openGitSettingsModal({
          folder,
          initialSection: 'identity',
          onChanged: refreshAfter,
        });
        return;
      }
      case 'undoLastCommit': {
        const ok = await confirmDialog(
          t('Undo Last Commit'),
          t('Move HEAD back one commit softly and keep changes staged?'),
          t('Undo Commit'),
        );
        if (!ok) return;
        await inv('git_undo_last_commit', { folder });
        break;
      }
    }
    await refreshAfter();
  } catch (err) {
    await notifyInfo(t('Git Command Failed'), String(err));
  }
}

export function renderGit(container: HTMLElement): void {
  container.innerHTML = '';
  container.setAttribute(GIT_PANE_CONTAINER_ATTR, 'true');

  const root = createElement('div', 'markedit-git-panel', container);

  const header = createElement('div', 'markedit-git-header', root);
  const branchBtn = createElement('button', 'markedit-chrome-button markedit-git-branch-btn', header, '⎇ …') as HTMLButtonElement;
  branchBtn.type = 'button';
  branchBtn.title = t('Switch, Create, Merge, or Delete Branch');

  const headerActions = createElement('div', 'markedit-git-header-actions', header);
  const syncBtn = createElement('button', 'markedit-git-toolbar-btn', headerActions, t('⇅ Sync')) as HTMLButtonElement;
  syncBtn.type = 'button';
  syncBtn.title = t('Synchronize Changes (Pull & Push)');

  const fetchBtn = createElement('button', 'markedit-git-toolbar-btn', headerActions, t('Fetch')) as HTMLButtonElement;
  fetchBtn.type = 'button';
  fetchBtn.title = t('Fetch from Remote');

  const pullBtn = createElement('button', 'markedit-git-toolbar-btn', headerActions, t('↓ Pull')) as HTMLButtonElement;
  pullBtn.type = 'button';
  pullBtn.title = t('Pull from Remote');

  const pushBtn = createElement('button', 'markedit-git-toolbar-btn', headerActions, t('↑ Push')) as HTMLButtonElement;
  pushBtn.type = 'button';
  pushBtn.title = t('Push to Remote');

  const settingsBtn = createElement('button', 'markedit-git-toolbar-btn markedit-git-settings-btn', headerActions, '⚙') as HTMLButtonElement;
  settingsBtn.type = 'button';
  settingsBtn.title = t('Git Settings (Author, Remotes & Access Tokens)');
  settingsBtn.setAttribute('aria-label', t('Git Settings'));

  const progressBar = createElement('div', 'markedit-git-progress', root);
  progressBar.hidden = true;
  createElement('span', 'markedit-git-spinner', progressBar);
  const progressText = createElement('span', 'markedit-git-progress-text', progressBar);

  const tokenBadgeBtn = createElement('button', 'markedit-git-token-badge', root) as HTMLButtonElement;
  tokenBadgeBtn.type = 'button';
  tokenBadgeBtn.hidden = true;
  tokenBadgeBtn.addEventListener('click', () => {
    const folder = currentFolderPath();
    if (folder === null) return;
    openGitSettingsModal({
      folder,
      initialSection: 'tokens',
      onChanged: refresh,
    });
  });

  const statusWrap = createElement('div', 'markedit-git-statuswrap', root);
  const statusLine = createElement('div', 'markedit-git-statusline', statusWrap);
  const statusActionBtn = createElement('button', 'markedit-git-action markedit-git-status-action', statusWrap) as HTMLButtonElement;
  statusActionBtn.type = 'button';
  statusActionBtn.hidden = true;
  let statusActionHandler: (() => void) | null = null;
  statusActionBtn.addEventListener('click', () => {
    statusActionHandler?.();
  });

  const setStatusMessage = (
    text: string,
    kind: 'normal' | 'success' | 'error' = 'normal',
    quickAction?: { label: string; section: GitSettingsSection },
  ) => {
    statusLine.textContent = text;
    statusLine.className = `markedit-git-statusline${kind !== 'normal' ? ` is-${kind}` : ''}`;
    const folder = currentFolderPath();
    if (quickAction !== undefined && folder !== null) {
      statusActionBtn.textContent = quickAction.label;
      statusActionBtn.hidden = false;
      statusActionHandler = () => {
        openGitSettingsModal({
          folder,
          initialSection: quickAction.section,
          onChanged: refresh,
        });
      };
    } else {
      statusActionBtn.hidden = true;
      statusActionHandler = null;
    }
  };

  const inferQuickActionForError = (errorText: string): { label: string; section: GitSettingsSection } | undefined => {
    const lower = errorText.toLowerCase();
    if (
      lower.includes('authentication')
      || lower.includes('credential')
      || lower.includes('401')
      || lower.includes('403')
      || lower.includes('personal access token')
      || lower.includes('could not read username')
      || lower.includes('permission denied')
    ) {
      return { label: t('Configure Token…'), section: 'tokens' };
    }
    if (
      lower.includes("no remote 'origin'")
      || lower.includes('no configured push destination')
      || lower.includes('does not appear to be a git repository')
      || lower.includes('no tracking information')
    ) {
      return { label: t('Configure Remote…'), section: 'remotes' };
    }
    if (
      lower.includes('user.name')
      || lower.includes('user.email')
      || lower.includes('author identity')
      || lower.includes('tell me who you are')
    ) {
      return { label: t('Set Author…'), section: 'identity' };
    }
    return undefined;
  };

  const emptyBox = createElement('div', 'markedit-git-empty-box', root);
  const emptyText = createElement('div', 'markedit-git-empty', emptyBox, t('Open a folder to use Source Control (Git).'));
  const initRepoBtn = createElement('button', 'markedit-chrome-button markedit-chrome-action-button markedit-git-init-btn', emptyBox, t('Initialize Repository')) as HTMLButtonElement;
  initRepoBtn.type = 'button';
  initRepoBtn.hidden = true;

  const repoBody = createElement('div', 'markedit-git-repobody', root);

  const commitRow = createElement('div', 'markedit-git-commitrow', repoBody);
  const commitInput = createElement('textarea', 'markedit-chrome-input markedit-git-commitmsg', commitRow) as HTMLTextAreaElement;
  commitInput.placeholder = t('Message (Ctrl+Enter to commit)');
  commitInput.rows = 2;

  const commitControls = createElement('div', 'markedit-git-commitcontrols', commitRow);
  const amendLabel = createElement('label', 'markedit-git-amend-label', commitControls);
  const amendCheck = createElement('input', '', amendLabel) as HTMLInputElement;
  amendCheck.type = 'checkbox';
  const amendTextSpan = createElement('span', '', amendLabel, ` ${t('Amend')}`);

  const commitBtnGroup = createElement('div', 'markedit-git-commitbtns', commitControls);
  const undoBtn = createElement('button', 'markedit-chrome-button', commitBtnGroup, t('Undo')) as HTMLButtonElement;
  undoBtn.type = 'button';
  undoBtn.title = t('Undo Last Commit (git reset --soft HEAD~1)');

  const commitPushBtn = createElement('button', 'markedit-chrome-button', commitBtnGroup, t('Commit & Push')) as HTMLButtonElement;
  commitPushBtn.type = 'button';
  commitPushBtn.title = t('Commit staged changes and push to remote');

  const commitBtn = createElement('button', 'markedit-chrome-button markedit-chrome-action-button markedit-git-commitbtn', commitBtnGroup, t('Commit')) as HTMLButtonElement;
  commitBtn.type = 'button';

  // Merge Conflicts Section
  const mergeSection = createElement('div', 'markedit-git-section', repoBody);
  const mergeHeader = createElement('div', 'markedit-git-section-header', mergeSection);
  const mergeTitle = createElement('div', 'markedit-git-section-title markedit-git-section-title-conflict', mergeHeader, t('Merge Changes'));
  const mergeList = createElement('div', 'markedit-git-list', mergeSection);

  // Staged Changes Section
  const stagedSection = createElement('div', 'markedit-git-section', repoBody);
  const stagedHeader = createElement('div', 'markedit-git-section-header', stagedSection);
  const stagedTitle = createElement('div', 'markedit-git-section-title', stagedHeader, t('Staged Changes'));
  const stagedSectionActions = createElement('div', 'markedit-git-section-actions', stagedHeader);
  const unstageAllBtn = createElement('button', 'markedit-git-action', stagedSectionActions, t('− All')) as HTMLButtonElement;
  unstageAllBtn.type = 'button';
  unstageAllBtn.title = t('Unstage All Changes');
  const stagedList = createElement('div', 'markedit-git-list', stagedSection);

  // Working Changes Section
  const changesSection = createElement('div', 'markedit-git-section', repoBody);
  const changesHeader = createElement('div', 'markedit-git-section-header', changesSection);
  const changesTitle = createElement('div', 'markedit-git-section-title', changesHeader, t('Changes'));
  const changesSectionActions = createElement('div', 'markedit-git-section-actions', changesHeader);
  const stageAllBtn = createElement('button', 'markedit-git-action', changesSectionActions, t('+ All')) as HTMLButtonElement;
  stageAllBtn.type = 'button';
  stageAllBtn.title = t('Stage All Changes');
  const discardAllBtn = createElement('button', 'markedit-git-action', changesSectionActions, t('↩ All')) as HTMLButtonElement;
  discardAllBtn.type = 'button';
  discardAllBtn.title = t('Discard All Changes');
  const changesList = createElement('div', 'markedit-git-list', changesSection);

  // Stashes Collapsible Section
  let stashesExpanded = false;
  const stashSection = createElement('div', 'markedit-git-section', repoBody);
  const stashHeader = createElement('div', 'markedit-git-section-header', stashSection);
  const stashToggleBtn = createElement('button', 'markedit-git-collapse-btn', stashHeader, `▸ ${tf('Stashes ({count})', { count: 0 })}`) as HTMLButtonElement;
  stashToggleBtn.type = 'button';
  const stashHeaderActions = createElement('div', 'markedit-git-section-actions', stashHeader);
  const stashPushBtn = createElement('button', 'markedit-git-action', stashHeaderActions, t('+ Stash')) as HTMLButtonElement;
  stashPushBtn.type = 'button';
  stashPushBtn.title = t('Stash current changes (including untracked)');
  const stashList = createElement('div', 'markedit-git-list', stashSection);
  stashList.hidden = true;

  // Graph (VS Code-style Source Control Graph) Collapsible Section
  let graphExpanded = true;
  let graphScope: 'all' | 'current' = 'all';
  let graphCommits: GitGraphCommit[] = [];
  let graphHasMore = false;
  let selectedGraphHash: string | null = null;
  const commitDetailCache = new Map<string, GitCommitDetail>();
  let activeGraphModalRerender: (() => void) | null = null;

  const graphSection = createElement('div', 'markedit-git-section markedit-git-graph-section', repoBody);
  const graphHeader = createElement('div', 'markedit-git-section-header', graphSection);
  const graphToggleBtn = createElement('button', 'markedit-git-collapse-btn', graphHeader, `▾ ${t('Graph')}`) as HTMLButtonElement;
  graphToggleBtn.type = 'button';
  const graphHeaderActions = createElement('div', 'markedit-git-section-actions', graphHeader);
  const graphScopeBtn = createElement('button', 'markedit-git-action markedit-git-graph-scope-btn', graphHeaderActions, t('All')) as HTMLButtonElement;
  graphScopeBtn.type = 'button';
  graphScopeBtn.title = t('Toggle All Branches vs Current Branch');
  const graphRefreshBtn = createElement('button', 'markedit-git-action markedit-git-graph-refresh-btn', graphHeaderActions, '↻') as HTMLButtonElement;
  graphRefreshBtn.type = 'button';
  graphRefreshBtn.title = t('Refresh Graph');
  const graphExpandBtn = createElement('button', 'markedit-git-action markedit-git-graph-expand-btn', graphHeaderActions, '⤢') as HTMLButtonElement;
  graphExpandBtn.type = 'button';
  graphExpandBtn.title = t('Open Expanded Graph View');
  const graphList = createElement('div', 'markedit-git-graph-list', graphSection);

  // Commits History Collapsible Section
  let commitsExpanded = false;
  const commitsSection = createElement('div', 'markedit-git-section', repoBody);
  const commitsHeader = createElement('div', 'markedit-git-section-header', commitsSection);
  const commitsToggleBtn = createElement('button', 'markedit-git-collapse-btn', commitsHeader, `▸ ${t('Commits')}`) as HTMLButtonElement;
  commitsToggleBtn.type = 'button';
  const commitsList = createElement('div', 'markedit-git-list', commitsSection);
  commitsList.hidden = true;

  let lastStatus: GitStatus | null = null;
  let lastStashes: GitStashEntry[] = [];
  let lastCommits: GitCommitEntry[] = [];
  let inFlightOperation: string | null = null;

  function setBusyState(label: string | null): void {
    inFlightOperation = label;
    const busy = label !== null;
    progressBar.hidden = !busy;
    progressText.textContent = label ?? '';
    syncBtn.disabled = busy;
    fetchBtn.disabled = busy;
    pullBtn.disabled = busy;
    pushBtn.disabled = busy;
    commitBtn.disabled = busy;
    commitPushBtn.disabled = busy;
  }

  async function openConflictHelper(path: string): Promise<void> {
    const inv = invoke();
    const folder = currentFolderPath();
    if (inv === undefined || folder === null) return;
    try {
      const data = (await inv('git_conflict_read', { folder, path })) as { path: string; content: string } | undefined;
      const content = typeof data?.content === 'string' ? data.content : '';
      openConflictResolverModal({
        folder,
        path,
        initialContent: content,
        onResolved: async () => {
          await refresh();
          setStatusMessage(tf('Resolved and staged "{path}".', { path }), 'success');
        },
      });
    } catch (err) {
      setStatusMessage(tf('Conflict read error: {error}', { error: String(err) }), 'error');
    }
  }

  async function showFileDiff(path: string, staged: boolean): Promise<void> {
    const inv = invoke();
    const folder = currentFolderPath();
    if (inv === undefined || folder === null) return;
    try {
      const d = (await inv('git_diff', { folder, path, staged })) as string;
      openDiffModal({
        folder,
        path,
        staged,
        titleText: path,
        initialDiff: d,
        onRefresh: refresh,
      });
    } catch (err) {
      statusLine.textContent = tf('Diff error: {error}', { error: String(err) });
    }
  }

  function renderFileList(
    list: HTMLElement,
    items: GitChange[],
    mode: 'staged' | 'changes' | 'merge',
  ): void {
    const folder = currentFolderPath();
    const nextSig = `${mode}|${folder ?? ''}|${items
      .map((c) => `${c.path}\0${c.index_status}\0${c.worktree_status}\0${c.untracked ? '1' : '0'}\0${c.conflicted === true ? '1' : '0'}`)
      .join('\n')}`;
    if (list.dataset.itemsSig === nextSig && list.childElementCount === items.length) {
      return;
    }
    list.dataset.itemsSig = nextSig;
    closeGitRowMenu(list);
    list.innerHTML = '';
    for (const c of items) {
      const item = createElement('div', 'markedit-git-item', list);
      const statusInfo = simplifyGitStatus(c, mode);
      item.title = c.path;
      item.dataset.path = c.path;

      const labelWrap = createElement('div', 'markedit-git-item-labelwrap', item);
      createElement('span', 'markedit-git-item-name', labelWrap, fileName(c.path));
      const parentDir = dirName(c.path);
      if (parentDir.length > 0) {
        createElement('span', 'markedit-git-item-dir', labelWrap, parentDir);
      }

      const actions = createElement('div', 'markedit-git-item-actions', item);
      if (mode === 'merge') {
        const resolveBtn = createElement('button', 'markedit-git-action markedit-git-resolve-btn', actions, t('Resolve')) as HTMLButtonElement;
        resolveBtn.type = 'button';
        resolveBtn.title = t('Open Merge Conflict Resolver');
        resolveBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          void openConflictHelper(c.path);
        });
      } else if (mode === 'staged') {
        const unstageBtn = createElement('button', 'markedit-git-icon-action', actions, '−') as HTMLButtonElement;
        unstageBtn.type = 'button';
        unstageBtn.title = t('Unstage Changes');
        unstageBtn.setAttribute('aria-label', tf('Unstage {path}', { path: c.path }));
        unstageBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          void runRepoAction(async (inv, repoFolder) => {
            await inv('git_unstage', { folder: repoFolder, paths: [c.path] });
          });
        });
      } else {
        const stageBtn = createElement('button', 'markedit-git-icon-action', actions, '+') as HTMLButtonElement;
        stageBtn.type = 'button';
        stageBtn.title = t('Stage Changes');
        stageBtn.setAttribute('aria-label', tf('Stage {path}', { path: c.path }));
        stageBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          void runRepoAction(async (inv, repoFolder) => {
            await inv('git_stage', { folder: repoFolder, paths: [c.path] });
          });
        });
      }

      const menuEntries: Array<{ label: string; danger?: boolean; onSelect: () => void }> = [];
      if (mode === 'merge') {
        menuEntries.push({
          label: t('Mark Resolved (Stage)'),
          onSelect: () => {
            void runRepoAction(async (inv, repoFolder) => {
              await inv('git_stage', { folder: repoFolder, paths: [c.path] });
            });
          },
        });
      }
      menuEntries.push({
        label: t('View Diff'),
        onSelect: () => {
          void showFileDiff(c.path, mode === 'staged');
        },
      });
      if (folder !== null) {
        const fullPath = joinRepoPath(folder, c.path);
        if (isSupportedDocumentPath(fullPath)) {
          menuEntries.push({
            label: t('Open File'),
            onSelect: () => {
              void (async () => {
                const inv = invoke();
                if (inv === undefined) return;
                await inv('open_document', { path: fullPath });
              })();
            },
          });
        }
      }
      if (mode !== 'staged') {
        menuEntries.push({
          label: t('Discard Changes'),
          danger: true,
          onSelect: () => {
            void (async () => {
              const target = t(c.untracked ? 'untracked file' : 'changes in');
              const ok = await confirmDialog(
                t('Discard Changes'),
                tf('Discard {target} "{path}"? This cannot be undone.', { target, path: c.path }),
                t('Discard'),
              );
              if (!ok) return;
              await runRepoAction(async (inv, repoFolder) => {
                await inv('git_discard', { folder: repoFolder, paths: [c.path] });
                await reloadOpenDocumentIfInsideRepo(inv, repoFolder);
              });
            })();
          },
        });
      }

      const moreBtn = createElement('button', 'markedit-git-icon-action markedit-git-more-btn', actions, '⋯') as HTMLButtonElement;
      moreBtn.type = 'button';
      moreBtn.title = t('More Actions');
      moreBtn.setAttribute('aria-label', tf('More actions for {path}', { path: c.path }));
      moreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openGitRowMenu(moreBtn, menuEntries, list);
      });

      const stBadge = createElement(
        'span',
        `markedit-git-item-status markedit-git-status-${statusInfo.cssClass}`,
        item,
        statusInfo.symbol,
      );
      stBadge.title = statusInfo.label;
      stBadge.setAttribute('aria-label', statusInfo.label);

      item.addEventListener('click', () => {
        if (mode === 'merge') {
          void openConflictHelper(c.path);
        } else {
          void showFileDiff(c.path, mode === 'staged');
        }
      });
    }
  }

  function renderStashList(): void {
    stashToggleBtn.textContent = `${stashesExpanded ? '▾' : '▸'} ${tf('Stashes ({count})', { count: lastStashes.length })}`;
    stashList.hidden = !stashesExpanded;
    stashList.innerHTML = '';
    if (!stashesExpanded) return;

    if (lastStashes.length === 0) {
      createElement('div', 'markedit-git-empty', stashList, t('No stashes.'));
      return;
    }

    for (const entry of lastStashes) {
      const row = createElement('div', 'markedit-git-item', stashList);
      const textWrap = createElement('div', 'markedit-git-item-labelwrap', row);
      createElement('span', 'markedit-git-item-name', textWrap, entry.message);
      createElement('span', 'markedit-git-item-dir', textWrap, entry.reference);

      const actions = createElement('div', 'markedit-git-item-actions', row);
      const popBtn = createElement('button', 'markedit-git-action', actions, t('Pop')) as HTMLButtonElement;
      popBtn.type = 'button';
      popBtn.title = tf('Pop {reference}', { reference: entry.reference });
      popBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void runRepoAction(async (inv, repoFolder) => {
          await inv('git_stash_pop', { folder: repoFolder, reference: entry.reference });
          await reloadOpenDocumentIfInsideRepo(inv, repoFolder);
        });
      });

      const applyBtn = createElement('button', 'markedit-git-action', actions, t('Apply')) as HTMLButtonElement;
      applyBtn.type = 'button';
      applyBtn.title = tf('Apply {reference}', { reference: entry.reference });
      applyBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void runRepoAction(async (inv, repoFolder) => {
          await inv('git_stash_apply', { folder: repoFolder, reference: entry.reference });
          await reloadOpenDocumentIfInsideRepo(inv, repoFolder);
        });
      });

      const dropBtn = createElement('button', 'markedit-git-action markedit-git-action-danger', actions, t('Drop')) as HTMLButtonElement;
      dropBtn.type = 'button';
      dropBtn.title = tf('Drop {reference}', { reference: entry.reference });
      dropBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void (async () => {
          const ok = await confirmDialog(
            t('Drop Stash'),
            tf('Drop "{reference}" ({message})?', { reference: entry.reference, message: entry.message }),
            t('Drop'),
          );
          if (!ok) return;
          await runRepoAction(async (inv, repoFolder) => {
            await inv('git_stash_drop', { folder: repoFolder, reference: entry.reference });
          });
        })();
      });
    }
  }

  function fileStatusClass(status: string): string {
    const ch = status.toUpperCase();
    if (ch === 'A' || ch === 'C') return 'A';
    if (ch === 'D') return 'D';
    return 'M';
  }

  function renderRefPills(parent: HTMLElement, refs: GitGraphRef[], maxInline: number | null): void {
    if (refs.length === 0) return;
    const shown = maxInline !== null && refs.length > maxInline ? refs.slice(0, maxInline) : refs;
    for (const ref of shown) {
      const kindCls = ref.kind === 'head'
        ? 'is-head'
        : ref.kind === 'branch'
          ? 'is-branch'
          : ref.kind === 'remote'
            ? 'is-remote'
            : 'is-tag';
      const pill = createElement('span', `markedit-git-graph-ref ${kindCls}`, parent, ref.name);
      pill.title = ref.fullName;
    }
    if (maxInline !== null && refs.length > maxInline) {
      const hidden = refs.slice(maxInline);
      const overflow = createElement('span', 'markedit-git-graph-ref is-overflow', parent, `+${hidden.length}`);
      overflow.title = hidden.map((r) => r.name).join(', ');
    }
  }

  async function openCommitFileDiff(hash: string, shortHash: string, subject: string, path?: string): Promise<void> {
    const inv = invoke();
    const folder = currentFolderPath();
    if (inv === undefined || folder === null) return;
    try {
      const args: Record<string, unknown> = { folder, hash };
      if (path !== undefined && path.length > 0) {
        args.path = path;
      }
      const diffText = (await inv('git_commit_diff', args)) as string;
      openDiffModal({
        folder,
        commitHash: hash,
        titleText: path !== undefined ? `${shortHash}: ${path}` : `${shortHash}: ${subject}`,
        initialDiff: diffText,
      });
    } catch (err) {
      setStatusMessage(tf('Commit diff error: {error}', { error: String(err) }), 'error');
    }
  }

  function buildCommitDetailDrawer(commit: GitGraphCommit, rerenderAll: () => void): HTMLElement {
    const drawer = createElement('div', 'markedit-git-graph-detail');
    drawer.dataset.detailHash = commit.hash;

    createElement('div', 'markedit-git-graph-detail-subject', drawer, commit.subject);

    const bodyEl = createElement('pre', 'markedit-git-graph-detail-body', drawer);
    bodyEl.hidden = commit.body.length === 0;
    bodyEl.textContent = commit.body;

    const meta = createElement('div', 'markedit-git-graph-detail-meta', drawer);
    const authorLine = commit.authorEmail.length > 0
      ? `${commit.author} <${commit.authorEmail}> · ${commit.date}`
      : `${commit.author} · ${commit.date}`;
    createElement('div', '', meta, authorLine);
    createElement('div', '', meta, tf('Commit: {hash}', { hash: commit.hash }));
    if (commit.parents.length > 0) {
      createElement(
        'div',
        '',
        meta,
        tf('Parents: {parents}', { parents: commit.parents.map((p) => p.slice(0, 7)).join(', ') }),
      );
    }

    if (commit.refs.length > 0) {
      const refsWrap = createElement('div', 'markedit-git-graph-detail-refs', drawer);
      renderRefPills(refsWrap, commit.refs, null);
    }

    const actions = createElement('div', 'markedit-git-graph-detail-actions', drawer);
    const viewDiffBtn = createElement('button', 'markedit-git-action', actions, t('View Diff')) as HTMLButtonElement;
    viewDiffBtn.type = 'button';
    viewDiffBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      void openCommitFileDiff(commit.hash, commit.shortHash, commit.subject);
    });

    const copyBtn = createElement('button', 'markedit-git-action', actions, t('Copy SHA')) as HTMLButtonElement;
    copyBtn.type = 'button';
    copyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      void (async () => {
        try {
          await navigator.clipboard.writeText(commit.hash);
          copyBtn.textContent = t('Copied');
          setTimeout(() => {
            copyBtn.textContent = t('Copy SHA');
          }, 1200);
        } catch {
          setStatusMessage(commit.hash, 'normal');
        }
      })();
    });

    const createBranchBtn = createElement('button', 'markedit-git-action', actions, t('Create Branch…')) as HTMLButtonElement;
    createBranchBtn.type = 'button';
    createBranchBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      void (async () => {
        const name = await promptDialog(t('Create Branch at Commit'), tf('New branch from {hash}', { hash: commit.shortHash }));
        if (name === undefined || name.trim().length === 0) return;
        await runRepoAction(async (inv, repoFolder) => {
          await inv('git_create_branch', {
            folder: repoFolder,
            name: name.trim(),
            switchTo: true,
            startPoint: commit.hash,
          });
          await reloadOpenDocumentIfInsideRepo(inv, repoFolder);
        }, tf('Created and switched to "{name}".', { name: name.trim() }));
      })();
    });

    const otherLocalBranch = commit.refs.find((r) => r.kind === 'branch' && !r.isCurrent);
    if (otherLocalBranch !== undefined) {
      const checkoutBtn = createElement('button', 'markedit-git-action', actions, tf('Checkout {branch}', { branch: otherLocalBranch.name })) as HTMLButtonElement;
      checkoutBtn.type = 'button';
      checkoutBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void runRepoAction(async (inv, repoFolder) => {
          await inv('git_checkout', { folder: repoFolder, branch: otherLocalBranch.name });
          await reloadOpenDocumentIfInsideRepo(inv, repoFolder);
        }, tf('Switched to "{name}".', { name: otherLocalBranch.name }));
      });
    }

    const statsEl = createElement('div', 'markedit-git-graph-stats', drawer);
    const filesEl = createElement('div', 'markedit-git-graph-files', drawer);

    const populateDetail = (detail: GitCommitDetail) => {
      if (detail.body.length > 0) {
        bodyEl.textContent = detail.body;
        bodyEl.hidden = false;
      }
      statsEl.innerHTML = '';
      createElement('span', '', statsEl, tf('{count} file(s) changed', { count: detail.files.length }));
      createElement('span', 'markedit-git-graph-stats-add', statsEl, `+${detail.insertions}`);
      createElement('span', 'markedit-git-graph-stats-del', statsEl, `-${detail.deletions}`);

      filesEl.innerHTML = '';
      for (const file of detail.files) {
        const frow = createElement('div', 'markedit-git-graph-file-row', filesEl);
        frow.title = file.oldPath !== null && file.oldPath !== undefined
          ? `${file.oldPath} → ${file.path}`
          : file.path;
        const badge = createElement(
          'span',
          `markedit-git-graph-file-status markedit-git-status-${fileStatusClass(file.status)}`,
          frow,
          file.status,
        );
        badge.setAttribute('aria-label', file.status);
        createElement('span', 'markedit-git-graph-file-path', frow, file.path);
        frow.addEventListener('click', (e) => {
          e.stopPropagation();
          void openCommitFileDiff(commit.hash, commit.shortHash, commit.subject, file.path);
        });
      }
    };

    const cached = commitDetailCache.get(commit.hash);
    if (cached !== undefined) {
      populateDetail(cached);
    } else {
      statsEl.textContent = t('Loading commit details…');
      const inv = invoke();
      const folder = currentFolderPath();
      if (inv !== undefined && folder !== null) {
        void (async () => {
          try {
            const raw = await inv('git_commit_detail', { folder, hash: commit.hash });
            if (typeof raw === 'object' && raw !== null && Array.isArray((raw as Partial<GitCommitDetail>).files)) {
              const detail = raw as GitCommitDetail;
              commitDetailCache.set(commit.hash, detail);
              if (drawer.isConnected && selectedGraphHash === commit.hash) {
                populateDetail(detail);
              }
            } else if (drawer.isConnected) {
              statsEl.textContent = t('Click "View Diff" to inspect changes.');
            }
          } catch {
            if (drawer.isConnected) {
              statsEl.textContent = t('Click "View Diff" to inspect changes.');
            }
          }
        })();
      }
    }

    drawer.addEventListener('click', (e) => {
      e.stopPropagation();
    });

    // Expose rerender reference only to keep signature explicit for callers.
    void rerenderAll;
    return drawer;
  }

  function renderGraphRowsInto(target: HTMLElement, maxInlineRefs: number | null, rerenderAll: () => void): void {
    target.innerHTML = '';
    if (graphCommits.length === 0) {
      createElement('div', 'markedit-git-empty', target, t('No commits yet.'));
      return;
    }

    const layout = computeGitGraphLayout(graphCommits);
    for (const rowLayout of layout.rows) {
      const commit = rowLayout.commit;
      const isSelected = selectedGraphHash === commit.hash;
      const row = createElement(
        'div',
        `markedit-git-graph-row${commit.isHead ? ' is-head' : ''}${isSelected ? ' is-selected' : ''}`,
        target,
      );
      row.dataset.hash = commit.hash;
      row.title = `${commit.shortHash} — ${commit.subject}\n${commit.author} · ${commit.date}`;

      const svgWrap = createElement('div', 'markedit-git-graph-svg-wrap', row);
      svgWrap.appendChild(renderGraphCellSvg(rowLayout, layout.maxLanes, 32));

      const content = createElement('div', 'markedit-git-graph-content', row);
      const topline = createElement('div', 'markedit-git-graph-topline', content);
      createElement('span', 'markedit-git-graph-subject', topline, commit.subject);
      if (commit.refs.length > 0) {
        const refsWrap = createElement('div', 'markedit-git-graph-refs', topline);
        renderRefPills(refsWrap, commit.refs, maxInlineRefs);
      }
      createElement(
        'div',
        'markedit-git-graph-meta',
        content,
        `${commit.shortHash} · ${commit.author} · ${commit.date}`,
      );

      row.addEventListener('click', () => {
        selectedGraphHash = selectedGraphHash === commit.hash ? null : commit.hash;
        rerenderAll();
      });

      if (isSelected) {
        target.appendChild(buildCommitDetailDrawer(commit, rerenderAll));
      }
    }

    if (graphHasMore) {
      const loadMoreBtn = createElement(
        'button',
        'markedit-chrome-button markedit-git-graph-loadmore',
        target,
        t('Load More…'),
      ) as HTMLButtonElement;
      loadMoreBtn.type = 'button';
      loadMoreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void loadGraph(false);
      });
    }
  }

  function renderGraphList(): void {
    const graphLabel = graphCommits.length > 0
      ? tf('Graph ({count})', { count: graphCommits.length })
      : t('Graph');
    graphToggleBtn.textContent = `${graphExpanded ? '▾' : '▸'} ${graphLabel}`;
    graphScopeBtn.textContent = graphScope === 'all' ? t('All') : t('Current');
    graphList.hidden = !graphExpanded;
    if (graphExpanded) {
      renderGraphRowsInto(graphList, 2, renderGraphList);
    }
    activeGraphModalRerender?.();
  }

  async function loadGraph(reset: boolean): Promise<void> {
    const inv = invoke();
    const folder = currentFolderPath();
    if (inv === undefined || folder === null) {
      graphCommits = [];
      graphHasMore = false;
      renderGraphList();
      return;
    }

    if (reset) {
      commitDetailCache.clear();
    }

    try {
      const raw = await inv('git_graph', {
        folder,
        limit: 50,
        skip: reset ? 0 : graphCommits.length,
        scope: graphScope,
      });
      if (typeof raw === 'object' && raw !== null && Array.isArray((raw as Partial<GitGraphResponse>).commits)) {
        const res = raw as GitGraphResponse;
        if (reset) {
          graphCommits = res.commits;
        } else {
          const seen = new Set(graphCommits.map((c) => c.hash));
          for (const commit of res.commits) {
            if (!seen.has(commit.hash)) {
              graphCommits.push(commit);
              seen.add(commit.hash);
            }
          }
        }
        graphHasMore = res.hasMore;
      } else if (reset) {
        const fallback = synthesizeLinearGraphFromLog(lastCommits, lastStatus?.branch ?? 'HEAD');
        graphCommits = fallback.commits;
        graphHasMore = fallback.hasMore;
      }
    } catch {
      if (reset) {
        const fallback = synthesizeLinearGraphFromLog(lastCommits, lastStatus?.branch ?? 'HEAD');
        graphCommits = fallback.commits;
        graphHasMore = fallback.hasMore;
      }
    }
    renderGraphList();
  }

  function openExpandedGraphModal(): void {
    const existing = document.querySelector('.markedit-git-graph-modal-backdrop');
    if (existing !== null) {
      existing.remove();
    }

    const backdrop = createElement('div', 'markedit-chrome-modal-backdrop markedit-git-graph-modal-backdrop');
    const dialog = createElement('div', 'markedit-chrome-panel markedit-git-graph-modal markedit-git-graph-section', backdrop);
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Git Graph');

    const close = () => {
      document.removeEventListener('keydown', onKeyDown, true);
      activeGraphModalRerender = null;
      backdrop.remove();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) {
        close();
      }
    });

    const modalHeader = createElement('div', 'markedit-git-diff-header', dialog);
    const titleWrap = createElement('div', 'markedit-git-diff-titlewrap', modalHeader);
    createElement('span', 'markedit-git-diff-title', titleWrap, t('Git Graph'));
    const countBadge = createElement('span', 'markedit-git-diff-badge', titleWrap, tf('{count} commits', { count: graphCommits.length }));

    const controls = createElement('div', 'markedit-git-diff-controls', modalHeader);
    const modalScopeBtn = createElement(
      'button',
      'markedit-chrome-button markedit-git-graph-scope-btn',
      controls,
      graphScope === 'all' ? t('All') : t('Current'),
    ) as HTMLButtonElement;
    modalScopeBtn.type = 'button';
    modalScopeBtn.addEventListener('click', () => {
      graphScope = graphScope === 'all' ? 'current' : 'all';
      modalScopeBtn.textContent = graphScope === 'all' ? t('All') : t('Current');
      void loadGraph(true);
    });

    const modalRefreshBtn = createElement('button', 'markedit-chrome-button', controls, t('↻ Refresh')) as HTMLButtonElement;
    modalRefreshBtn.type = 'button';
    modalRefreshBtn.addEventListener('click', () => {
      void loadGraph(true);
    });

    const closeBtn = createElement('button', 'markedit-chrome-button markedit-chrome-action-button', controls, t('Close')) as HTMLButtonElement;
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', close);

    const modalBody = createElement('div', 'markedit-git-graph-modal-body', dialog);

    const renderModalBody = () => {
      countBadge.textContent = tf('{count} commits', { count: graphCommits.length });
      modalScopeBtn.textContent = graphScope === 'all' ? t('All') : t('Current');
      renderGraphRowsInto(modalBody, null, () => {
        renderGraphList();
      });
    };
    activeGraphModalRerender = renderModalBody;
    renderModalBody();

    document.body.appendChild(backdrop);
  }

  function renderCommitsList(): void {
    const commitsLabel = lastCommits.length > 0
      ? tf('Commits ({count})', { count: lastCommits.length })
      : t('Commits');
    commitsToggleBtn.textContent = `${commitsExpanded ? '▾' : '▸'} ${commitsLabel}`;
    commitsList.hidden = !commitsExpanded;
    commitsList.innerHTML = '';
    if (!commitsExpanded) return;

    if (lastCommits.length === 0) {
      createElement('div', 'markedit-git-empty', commitsList, t('No commits yet.'));
      return;
    }

    const folder = currentFolderPath();
    for (const commit of lastCommits) {
      const row = createElement('div', 'markedit-git-item markedit-git-commit-entry', commitsList);
      row.title = `${commit.shortHash} — ${commit.subject}\n${commit.author} · ${commit.date}`;
      const labelWrap = createElement('div', 'markedit-git-item-labelwrap', row);
      createElement('span', 'markedit-git-item-name', labelWrap, commit.subject);
      createElement('span', 'markedit-git-item-dir', labelWrap, `${commit.shortHash} · ${commit.author} · ${commit.date}`);

      row.addEventListener('click', () => {
        void (async () => {
          const inv = invoke();
          if (inv === undefined || folder === null) return;
          try {
            const diffText = (await inv('git_commit_diff', { folder, hash: commit.hash })) as string;
            openDiffModal({
              folder,
              commitHash: commit.hash,
              titleText: `${commit.shortHash}: ${commit.subject}`,
              initialDiff: diffText,
            });
          } catch (err) {
            statusLine.textContent = tf('Commit diff error: {error}', { error: String(err) });
          }
        })();
      });
    }
  }

  async function runRepoAction(
    op: (inv: InvokeFn, repoFolder: string) => Promise<void>,
    statusFeedback?: string,
    busyLabel?: string,
  ): Promise<void> {
    const inv = invoke();
    const folder = currentFolderPath();
    if (inv === undefined || folder === null) return;
    if (inFlightOperation !== null) return;
    if (busyLabel !== undefined && busyLabel.length > 0) {
      setBusyState(busyLabel);
    }
    try {
      await op(inv, folder);
      setBusyState(null);
      await refresh();
      if (statusFeedback !== undefined && statusFeedback.length > 0) {
        setStatusMessage(statusFeedback, 'success');
      }
    } catch (err) {
      setBusyState(null);
      const errText = String(err);
      setStatusMessage(tf('Error: {error}', { error: errText }), 'error', inferQuickActionForError(errText));
    }
  }

  async function refresh(): Promise<void> {
    const inv = invoke();
    const folder = currentFolderPath();
    if (inv === undefined || folder === null) {
      header.style.display = 'none';
      repoBody.style.display = 'none';
      tokenBadgeBtn.hidden = true;
      emptyBox.style.display = '';
      emptyText.textContent = t('Open a folder to use Source Control (Git).');
      initRepoBtn.hidden = true;
      statusLine.textContent = '';
      updateStatusBarFromGit(null);
      return;
    }

    try {
      const isRepo = (await inv('git_is_repo', { folder })) as boolean;
      if (!isRepo) {
        header.style.display = 'none';
        repoBody.style.display = 'none';
        tokenBadgeBtn.hidden = true;
        emptyBox.style.display = '';
        emptyText.textContent = t('The opened folder is not a Git repository.');
        initRepoBtn.hidden = false;
        statusLine.textContent = '';
        updateStatusBarFromGit(null);
        return;
      }

      emptyBox.style.display = 'none';
      header.style.display = '';
      repoBody.style.display = '';

      if ((window as unknown as { __SUPERMARK_IPAD__?: boolean }).__SUPERMARK_IPAD__ === true) {
        await flushDirtyDocumentForGit(inv, folder);
      }

      const st = (await inv('git_status', { folder })) as GitStatus;
      lastStatus = st;
      updateStatusBarFromGit(st);

      const branchBadge = formatBranchBadge(st);
      branchBtn.textContent = branchBadge;
      branchBtn.title = st.upstream !== null && st.upstream.length > 0
        ? tf('Branch {branch} tracking {upstream} (click to manage branches)', { branch: st.branch, upstream: st.upstream })
        : tf('Branch {branch} (click to manage branches)', { branch: st.branch });
      syncBtn.textContent = st.ahead > 0 || st.behind > 0
        ? `⇅ ${st.ahead}↑ ${st.behind}↓`
        : t('⇅ Sync');

      const conflicted = st.changes.filter((c) => c.conflicted === true);
      const staged = st.changes.filter(
        (c) => c.conflicted !== true && c.index_status !== '.' && c.index_status !== '?',
      );
      const unstaged = st.changes.filter(
        (c) => c.conflicted !== true && (c.index_status === '.' || c.index_status === '?'),
      );

      if (st.changes.length === 0) {
        setStatusMessage(
          st.upstream !== null && st.upstream.length > 0
            ? tf('Tracking {upstream} · Working tree clean', { upstream: st.upstream })
            : t('Working tree clean'),
        );
      } else {
        const parts: string[] = [];
        if (conflicted.length > 0) parts.push(tf('{count} conflict', { count: conflicted.length }));
        if (staged.length > 0) parts.push(tf('{count} staged', { count: staged.length }));
        if (unstaged.length > 0) parts.push(tf('{count} unstaged', { count: unstaged.length }));
        setStatusMessage(parts.join(' · '));
      }

      mergeSection.style.display = conflicted.length > 0 ? '' : 'none';
      mergeTitle.textContent = tf('Merge Changes ({count})', { count: conflicted.length });
      renderFileList(mergeList, conflicted, 'merge');

      stagedSection.style.display = staged.length > 0 ? '' : 'none';
      stagedTitle.textContent = tf('Staged Changes ({count})', { count: staged.length });
      renderFileList(stagedList, staged, 'staged');

      changesSection.style.display = unstaged.length > 0 ? '' : 'none';
      changesTitle.textContent = tf('Changes ({count})', { count: unstaged.length });
      renderFileList(changesList, unstaged, 'changes');

      // Load stashes & commit log safely without failing status rendering if backend doesn't mock them.
      try {
        const stashesRaw = (await inv('git_stash_list', { folder })) as unknown;
        lastStashes = Array.isArray(stashesRaw) ? (stashesRaw as GitStashEntry[]) : [];
      } catch {
        lastStashes = [];
      }
      renderStashList();

      try {
        const logRaw = (await inv('git_log', { folder, limit: 25 })) as unknown;
        lastCommits = Array.isArray(logRaw) ? (logRaw as GitCommitEntry[]) : [];
      } catch {
        lastCommits = [];
      }
      renderCommitsList();
      await loadGraph(true);
      notifyGitStateChanged();

      // Show persistent token status badge (survives app restarts) for the repository's remote host.
      try {
        const [remotesRaw, tokensRaw] = await Promise.all([
          inv('git_remotes', { folder }).catch(() => []),
          inv('git_list_tokens').catch(() => []),
        ]);
        const remotesList = Array.isArray(remotesRaw)
          ? (remotesRaw as Array<{ name?: string; host?: string | null }>)
          : [];
        const tokensList = Array.isArray(tokensRaw)
          ? (tokensRaw as Array<{ host?: string; hasToken?: boolean }>)
          : [];
        const originHost = (
          remotesList.find((r) => r.name === 'origin')?.host
          ?? remotesList[0]?.host
          ?? ''
        ).toLowerCase();
        const matchedToken = originHost.length > 0
          ? tokensList.find((t) => t.hasToken === true && (t.host ?? '').toLowerCase() === originHost)
          : tokensList.find((t) => t.hasToken === true);
        if (matchedToken !== undefined) {
          tokenBadgeBtn.textContent = t('Token Saved');
          tokenBadgeBtn.className = 'markedit-git-token-badge is-saved';
          tokenBadgeBtn.title = t('Personal Access Token is saved. Click to manage or test push permission.');
          tokenBadgeBtn.hidden = false;
        } else if (originHost.length > 0) {
          tokenBadgeBtn.textContent = tf('No saved token for {host} — tap to set', { host: originHost });
          tokenBadgeBtn.className = 'markedit-git-token-badge is-missing';
          tokenBadgeBtn.title = t('Click to add a Personal Access Token for HTTPS Push/Pull.');
          tokenBadgeBtn.hidden = false;
        } else {
          tokenBadgeBtn.hidden = true;
        }
      } catch {
        tokenBadgeBtn.hidden = true;
      }

      const normalizedFolder = folder.replace(/\\/g, '/');
      if (normalizedFolder.includes('/.Trash/') || normalizedFolder.endsWith('/.Trash')) {
        setStatusMessage(
          t('This folder is in Trash (.Trash). Open your cloned repository inside GitRepos instead.'),
          'error',
        );
      } else if (
        lastCommits.length === 0
        && (st.upstream === null || st.upstream.length === 0)
        && unstaged.length > 0
        && unstaged.every((c) => c.untracked)
      ) {
        setStatusMessage(
          tf('Empty local repository (0 commits, no remote) · {count} untracked. If you cloned this repo, open the folder in GitRepos or re-clone via Open from Git.', { count: unstaged.length }),
        );
      }
    } catch (err) {
      statusLine.textContent = tf('Error: {error}', { error: String(err) });
    }
  }

  async function performCommit(andPush: boolean): Promise<void> {
    const inv = invoke();
    const folder = currentFolderPath();
    const msg = commitInput.value.trim();
    if (inv === undefined || folder === null || msg.length === 0) return;

    const amend = amendCheck.checked;
    const flushed = await flushDirtyDocumentForGit(inv, folder);
    if (flushed) {
      try {
        lastStatus = (await inv('git_status', { folder })) as GitStatus;
      } catch {
        // Keep previous lastStatus if status refresh fails.
      }
    }

    const conflictedCount = lastStatus?.changes.filter((c) => c.conflicted === true).length ?? 0;
    if (conflictedCount > 0) {
      await notifyInfo(t('Merge Conflicts Pending'), t('Resolve and stage all Merge Changes before committing.'));
      return;
    }

    const stagedCount = lastStatus?.changes.filter(
      (c) => c.conflicted !== true && c.index_status !== '.' && c.index_status !== '?',
    ).length ?? 0;
    const unstagedCount = lastStatus?.changes.filter(
      (c) => c.conflicted !== true && (c.index_status === '.' || c.index_status === '?'),
    ).length ?? 0;

    let stageAll = false;
    if (stagedCount === 0 && !amend && unstagedCount > 0) {
      const ok = await confirmDialog(
        t('No Staged Changes'),
        t('There are no staged changes to commit. Stage all changes and commit?'),
        t('Stage All & Commit'),
      );
      if (!ok) return;
      stageAll = true;
    }

    try {
      if (andPush) {
        setBusyState(t('Committing and pushing to remote…'));
      }
      if (stageAll) {
        await inv('git_stage_all', { folder });
      }
      await inv('git_commit', { folder, message: msg, amend, all: false });
      commitInput.value = '';
      amendCheck.checked = false;
      if (andPush) {
        await inv('git_push', { folder });
      }
      setBusyState(null);
      await refresh();
      setStatusMessage(andPush ? t('Committed and pushed to remote.') : t('Committed changes.'), 'success');
    } catch (err) {
      setBusyState(null);
      const errText = String(err);
      setStatusMessage(tf('Commit failed: {error}', { error: errText }), 'error', inferQuickActionForError(errText));
    }
  }

  initRepoBtn.addEventListener('click', () => {
    void runRepoAction(async (inv, repoFolder) => {
      await inv('git_init_repo', { folder: repoFolder });
    });
  });

  branchBtn.addEventListener('click', () => {
    const folder = currentFolderPath();
    if (folder === null) return;
    void openBranchManagerModal(folder, lastStatus?.branch ?? 'HEAD', refresh);
  });

  settingsBtn.addEventListener('click', () => {
    const folder = currentFolderPath();
    if (folder === null) return;
    openGitSettingsModal({
      folder,
      initialSection: 'identity',
      onChanged: refresh,
    });
  });

  syncBtn.addEventListener('click', () => {
    void runRepoAction(async (inv, repoFolder) => {
      await inv('git_sync', { folder: repoFolder });
      await reloadOpenDocumentIfInsideRepo(inv, repoFolder);
    }, t('Synchronized with remote.'), t('Synchronizing with remote…'));
  });

  fetchBtn.addEventListener('click', () => {
    void runRepoAction(async (inv, repoFolder) => {
      await inv('git_fetch', { folder: repoFolder });
    }, t('Fetched remote updates.'), t('Fetching from remote…'));
  });

  pullBtn.addEventListener('click', () => {
    void runRepoAction(async (inv, repoFolder) => {
      await inv('git_pull', { folder: repoFolder });
      await reloadOpenDocumentIfInsideRepo(inv, repoFolder);
    }, t('Pulled from remote.'), t('Pulling from remote…'));
  });

  pushBtn.addEventListener('click', () => {
    void runRepoAction(async (inv, repoFolder) => {
      await inv('git_push', { folder: repoFolder });
    }, t('Pushed to remote.'), t('Pushing to remote…'));
  });

  stageAllBtn.addEventListener('click', () => {
    void runRepoAction(async (inv, repoFolder) => {
      await flushDirtyDocumentForGit(inv, repoFolder);
      await inv('git_stage_all', { folder: repoFolder });
    });
  });

  unstageAllBtn.addEventListener('click', () => {
    void runRepoAction(async (inv, repoFolder) => {
      await inv('git_unstage_all', { folder: repoFolder });
    });
  });

  discardAllBtn.addEventListener('click', () => {
    void (async () => {
      const ok = await confirmDialog(
        t('Discard All Changes'),
        t('Discard all unstaged and untracked changes in the working tree? This cannot be undone.'),
        t('Discard All'),
      );
      if (!ok) return;
      await runRepoAction(async (inv, repoFolder) => {
        await inv('git_discard_all', { folder: repoFolder });
        await reloadOpenDocumentIfInsideRepo(inv, repoFolder);
      });
    })();
  });

  undoBtn.addEventListener('click', () => {
    void (async () => {
      const ok = await confirmDialog(
        t('Undo Last Commit'),
        t('Move HEAD back one commit softly and keep its changes staged?'),
        t('Undo Commit'),
      );
      if (!ok) return;
      await runRepoAction(async (inv, repoFolder) => {
        await inv('git_undo_last_commit', { folder: repoFolder });
      }, t('Last commit undone (changes staged).'));
    })();
  });

  commitBtn.addEventListener('click', () => {
    void performCommit(false);
  });

  commitPushBtn.addEventListener('click', () => {
    void performCommit(true);
  });

  commitInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void performCommit(false);
    }
  });

  stashToggleBtn.addEventListener('click', () => {
    stashesExpanded = !stashesExpanded;
    renderStashList();
  });

  stashPushBtn.addEventListener('click', () => {
    void (async () => {
      const msg = await promptDialog(t('Stash Changes (optional message)'), t('Stash description'));
      if (msg === undefined) return;
      await runRepoAction(async (inv, repoFolder) => {
        await flushDirtyDocumentForGit(inv, repoFolder);
        await inv('git_stash_push', { folder: repoFolder, message: msg.trim().length > 0 ? msg.trim() : null });
        await reloadOpenDocumentIfInsideRepo(inv, repoFolder);
      }, t('Saved changes to stash.'));
    })();
  });

  graphToggleBtn.addEventListener('click', () => {
    graphExpanded = !graphExpanded;
    renderGraphList();
  });

  graphScopeBtn.addEventListener('click', () => {
    graphScope = graphScope === 'all' ? 'current' : 'all';
    void loadGraph(true);
  });

  graphRefreshBtn.addEventListener('click', () => {
    void loadGraph(true);
  });

  graphExpandBtn.addEventListener('click', () => {
    openExpandedGraphModal();
  });

  commitsToggleBtn.addEventListener('click', () => {
    commitsExpanded = !commitsExpanded;
    renderCommitsList();
  });

  // Auto-refresh the mounted Git panel when a document inside the workspace is saved
  // (e.g. via iPad auto-save on idle/background or Cmd+S).
  let saveRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  const onDocumentSaved = () => {
    if (!container.isConnected) {
      window.removeEventListener('markedit-document-saved', onDocumentSaved);
      if (saveRefreshTimer !== null) {
        clearTimeout(saveRefreshTimer);
        saveRefreshTimer = null;
      }
      return;
    }
    if (saveRefreshTimer !== null) {
      clearTimeout(saveRefreshTimer);
    }
    saveRefreshTimer = setTimeout(() => {
      saveRefreshTimer = null;
      if (container.isConnected) {
        void refresh();
      } else {
        window.removeEventListener('markedit-document-saved', onDocumentSaved);
      }
    }, 350);
  };
  window.addEventListener('markedit-document-saved', onDocumentSaved);

  const onLanguageChanged = () => {
    if (!container.isConnected) {
      window.removeEventListener('markedit-language-changed', onLanguageChanged);
      return;
    }
    syncBtn.title = t('Synchronize Changes (Pull & Push)');
    fetchBtn.textContent = t('Fetch');
    fetchBtn.title = t('Fetch from Remote');
    pullBtn.textContent = t('↓ Pull');
    pullBtn.title = t('Pull from Remote');
    pushBtn.textContent = t('↑ Push');
    pushBtn.title = t('Push to Remote');
    settingsBtn.title = t('Git Settings (Author, Remotes & Access Tokens)');
    settingsBtn.setAttribute('aria-label', t('Git Settings'));
    initRepoBtn.textContent = t('Initialize Repository');
    commitInput.placeholder = t('Message (Ctrl+Enter to commit)');
    amendTextSpan.textContent = ` ${t('Amend')}`;
    undoBtn.textContent = t('Undo');
    undoBtn.title = t('Undo Last Commit (git reset --soft HEAD~1)');
    commitPushBtn.textContent = t('Commit & Push');
    commitPushBtn.title = t('Commit staged changes and push to remote');
    commitBtn.textContent = t('Commit');
    unstageAllBtn.textContent = t('− All');
    unstageAllBtn.title = t('Unstage All Changes');
    stageAllBtn.textContent = t('+ All');
    stageAllBtn.title = t('Stage All Changes');
    discardAllBtn.textContent = t('↩ All');
    discardAllBtn.title = t('Discard All Changes');
    stashPushBtn.textContent = t('+ Stash');
    stashPushBtn.title = t('Stash current changes (including untracked)');
    graphScopeBtn.title = t('Toggle All Branches vs Current Branch');
    graphRefreshBtn.title = t('Refresh Graph');
    graphExpandBtn.title = t('Open Expanded Graph View');
    mergeList.dataset.itemsSig = '';
    stagedList.dataset.itemsSig = '';
    changesList.dataset.itemsSig = '';
    renderStashList();
    renderGraphList();
    renderCommitsList();
    void refresh();
  };
  window.addEventListener('markedit-language-changed', onLanguageChanged);

  // Initial load
  void refresh();

  // Expose refresh for external calls from sidebar activation & command palette
  (container as unknown as { __refreshGit?: () => Promise<void> }).__refreshGit = refresh;
}
