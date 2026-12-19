import { createElement } from './utils';
import { isSupportedDocumentPath } from '../common/documentKind';
import { setStatusBarGitBranch } from './statusBar';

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
  is_repo: boolean;
}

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
  | 'initRepo'
  | 'undoLastCommit';

const GIT_PANE_CONTAINER_ATTR = 'data-markedit-git-panel-host';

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

function updateStatusBarFromGit(st: GitStatus | null): void {
  if (st?.is_repo !== true) {
    setStatusBarGitBranch(null);
    return;
  }
  const branchText = formatBranchBadge(st);
  const upstreamInfo = (st.upstream?.length ?? 0) > 0
    ? ` (${st.upstream})`
    : '';
  const changeCount = st.changes.length;
  setStatusBarGitBranch(
    branchText,
    `Git Branch: ${st.branch}${upstreamInfo} — ${changeCount} change(s). Click to open Source Control.`,
  );
}

async function confirmDialog(title: string, message: string, okLabel: string): Promise<boolean> {
  const ui = window.chromeUI;
  if (ui !== undefined) {
    const idx = await ui.showAlert({
      title,
      message,
      buttons: [okLabel, 'Cancel'],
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
    createElement('div', 'markedit-git-diff-empty', container, '(No differences to display)');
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
      ? 'Commit'
      : (currentStaged ? 'Staged' : 'Working Tree'),
  );

  const controls = createElement('div', 'markedit-git-diff-controls', header);
  const body = createElement('pre', 'markedit-git-diff-body', dialog);
  renderDiffLines(body, options.initialDiff);

  const loadFileDiff = async (stagedFlag: boolean) => {
    const inv = invoke();
    if (inv === undefined || options.path === undefined) return;
    currentStaged = stagedFlag;
    modeBadge.textContent = currentStaged ? 'Staged' : 'Working Tree';
    try {
      const nextDiff = (await inv('git_diff', {
        folder: options.folder,
        path: options.path,
        staged: currentStaged,
      })) as string;
      renderDiffLines(body, nextDiff);
    } catch (err) {
      renderDiffLines(body, `Failed to load diff: ${String(err)}`);
    }
  };

  if (options.path !== undefined) {
    const filePath = options.path;
    const toggleBtn = createElement(
      'button',
      'markedit-chrome-button',
      controls,
      currentStaged ? 'View Working' : 'View Staged',
    ) as HTMLButtonElement;
    toggleBtn.type = 'button';
    toggleBtn.addEventListener('click', () => {
      const nextStaged = !currentStaged;
      toggleBtn.textContent = nextStaged ? 'View Working' : 'View Staged';
      void loadFileDiff(nextStaged);
    });

    const stageToggleBtn = createElement(
      'button',
      'markedit-chrome-button',
      controls,
      currentStaged ? 'Unstage' : 'Stage',
    ) as HTMLButtonElement;
    stageToggleBtn.type = 'button';
    stageToggleBtn.addEventListener('click', () => {
      void (async () => {
        const inv = invoke();
        if (inv === undefined) return;
        const cmd = currentStaged ? 'git_unstage' : 'git_stage';
        await inv(cmd, { folder: options.folder, paths: [filePath] });
        currentStaged = !currentStaged;
        stageToggleBtn.textContent = currentStaged ? 'Unstage' : 'Stage';
        toggleBtn.textContent = currentStaged ? 'View Working' : 'View Staged';
        await loadFileDiff(currentStaged);
        if (options.onRefresh !== undefined) {
          await options.onRefresh();
        }
      })();
    });

    const fullPath = joinRepoPath(options.folder, filePath);
    if (isSupportedDocumentPath(fullPath)) {
      const openBtn = createElement('button', 'markedit-chrome-button', controls, 'Open File') as HTMLButtonElement;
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

  const closeBtn = createElement('button', 'markedit-chrome-button markedit-chrome-action-button', controls, 'Close') as HTMLButtonElement;
  closeBtn.type = 'button';
  closeBtn.addEventListener('click', close);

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
    await notifyInfo('Branches Error', String(err));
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

  createElement('div', 'markedit-chrome-modal-title', dialog, 'Git Branches');

  const createRow = createElement('div', 'markedit-git-branch-create', dialog);
  const newBranchInput = createElement('input', 'markedit-chrome-input markedit-git-branch-input', createRow) as HTMLInputElement;
  newBranchInput.type = 'text';
  newBranchInput.placeholder = 'New branch name (e.g. feat/notes)';
  const createBtn = createElement('button', 'markedit-chrome-button markedit-chrome-action-button', createRow, 'Create') as HTMLButtonElement;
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
    createElement('div', 'markedit-git-empty', list, 'No local branches yet.');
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
        const switchBtn = createElement('button', 'markedit-git-action', actions, 'Switch') as HTMLButtonElement;
        switchBtn.type = 'button';
        switchBtn.addEventListener('click', () => {
          void (async () => {
            try {
              await inv('git_checkout', { folder, branch: branchName });
              close();
              await onChanged();
            } catch (err) {
              showModalError(String(err));
            }
          })();
        });

        const mergeBtn = createElement('button', 'markedit-git-action', actions, 'Merge') as HTMLButtonElement;
        mergeBtn.type = 'button';
        mergeBtn.title = `Merge ${branchName} into ${currentBranch}`;
        mergeBtn.addEventListener('click', () => {
          void (async () => {
            try {
              await inv('git_merge_branch', { folder, branch: branchName });
              close();
              await onChanged();
            } catch (err) {
              showModalError(String(err));
            }
          })();
        });

        const deleteBtn = createElement('button', 'markedit-git-action markedit-git-action-danger', actions, 'Delete') as HTMLButtonElement;
        deleteBtn.type = 'button';
        deleteBtn.title = `Delete branch ${branchName}`;
        deleteBtn.addEventListener('click', () => {
          void (async () => {
            const ok = await confirmDialog('Delete Branch', `Delete local branch "${branchName}"?`, 'Delete');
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
  const closeBtn = createElement('button', 'markedit-chrome-button', footer, 'Close') as HTMLButtonElement;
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

/** Dispatch a VS Code-style Git command from the Command Palette or shortcuts. */
export async function executeGitCommand(action: GitCommandAction): Promise<void> {
  const inv = invoke();
  const folder = currentFolderPath();
  if (inv === undefined || folder === null) {
    await notifyInfo('Source Control', 'Open a folder first to use Git commands.');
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
      if (msg.length > 0) await notifyInfo('Git Initialize', msg);
      return;
    }

    const isRepo = (await inv('git_is_repo', { folder })) as boolean;
    if (!isRepo) {
      const initOk = await confirmDialog(
        'Not a Git Repository',
        'The opened folder is not a Git repository yet. Initialize one now?',
        'Initialize Repository',
      );
      if (initOk) {
        await inv('git_init_repo', { folder });
        await refreshAfter();
      }
      return;
    }

    switch (action) {
      case 'stageAll':
        await inv('git_stage_all', { folder });
        break;
      case 'unstageAll':
        await inv('git_unstage_all', { folder });
        break;
      case 'commit': {
        const msg = await promptDialog('Git Commit', 'Commit message');
        if (msg === undefined || msg.trim().length === 0) return;
        const st = (await inv('git_status', { folder })) as GitStatus;
        const hasStaged = st.changes.some((c) => c.index_status !== '.' && c.index_status !== '?' && c.conflicted !== true);
        let stageAll = false;
        if (!hasStaged && st.changes.length > 0) {
          stageAll = await confirmDialog(
            'No Staged Changes',
            'There are no staged changes to commit. Stage all changes and commit?',
            'Stage All & Commit',
          );
          if (!stageAll) return;
        }
        await inv('git_commit', { folder, message: msg.trim(), amend: false, all: stageAll });
        break;
      }
      case 'sync':
        await inv('git_sync', { folder });
        break;
      case 'pull':
        await inv('git_pull', { folder });
        break;
      case 'push':
        await inv('git_push', { folder });
        break;
      case 'fetch':
        await inv('git_fetch', { folder });
        break;
      case 'stashPush': {
        const msg = await promptDialog('Stash Changes (optional message)', 'Stash description');
        if (msg === undefined) return;
        await inv('git_stash_push', { folder, message: msg.trim().length > 0 ? msg.trim() : null });
        break;
      }
      case 'branchManager': {
        const st = (await inv('git_status', { folder })) as GitStatus;
        await openBranchManagerModal(folder, st.branch, refreshAfter);
        return;
      }
      case 'undoLastCommit': {
        const ok = await confirmDialog(
          'Undo Last Commit',
          'Move HEAD back one commit softly and keep changes staged?',
          'Undo Commit',
        );
        if (!ok) return;
        await inv('git_undo_last_commit', { folder });
        break;
      }
    }
    await refreshAfter();
  } catch (err) {
    await notifyInfo('Git Command Failed', String(err));
  }
}

export function renderGit(container: HTMLElement): void {
  container.innerHTML = '';
  container.setAttribute(GIT_PANE_CONTAINER_ATTR, 'true');

  const root = createElement('div', 'markedit-git-panel', container);

  const header = createElement('div', 'markedit-git-header', root);
  const branchBtn = createElement('button', 'markedit-chrome-button markedit-git-branch-btn', header, '⎇ …') as HTMLButtonElement;
  branchBtn.type = 'button';
  branchBtn.title = 'Switch, Create, Merge, or Delete Branch';

  const headerActions = createElement('div', 'markedit-git-header-actions', header);
  const syncBtn = createElement('button', 'markedit-git-toolbar-btn', headerActions, '⇅ Sync') as HTMLButtonElement;
  syncBtn.type = 'button';
  syncBtn.title = 'Synchronize Changes (Pull & Push)';

  const fetchBtn = createElement('button', 'markedit-git-toolbar-btn', headerActions, 'Fetch') as HTMLButtonElement;
  fetchBtn.type = 'button';
  fetchBtn.title = 'Fetch from Remote';

  const pullBtn = createElement('button', 'markedit-git-toolbar-btn', headerActions, '↓ Pull') as HTMLButtonElement;
  pullBtn.type = 'button';
  pullBtn.title = 'Pull from Remote';

  const pushBtn = createElement('button', 'markedit-git-toolbar-btn', headerActions, '↑ Push') as HTMLButtonElement;
  pushBtn.type = 'button';
  pushBtn.title = 'Push to Remote';

  const statusLine = createElement('div', 'markedit-git-statusline', root);

  const emptyBox = createElement('div', 'markedit-git-empty-box', root);
  const emptyText = createElement('div', 'markedit-git-empty', emptyBox, 'Open a folder to use Source Control (Git).');
  const initRepoBtn = createElement('button', 'markedit-chrome-button markedit-chrome-action-button markedit-git-init-btn', emptyBox, 'Initialize Repository') as HTMLButtonElement;
  initRepoBtn.type = 'button';
  initRepoBtn.hidden = true;

  const repoBody = createElement('div', 'markedit-git-repobody', root);

  const commitRow = createElement('div', 'markedit-git-commitrow', repoBody);
  const commitInput = createElement('textarea', 'markedit-chrome-input markedit-git-commitmsg', commitRow) as HTMLTextAreaElement;
  commitInput.placeholder = 'Message (Ctrl+Enter to commit)';
  commitInput.rows = 2;

  const commitControls = createElement('div', 'markedit-git-commitcontrols', commitRow);
  const amendLabel = createElement('label', 'markedit-git-amend-label', commitControls);
  const amendCheck = createElement('input', '', amendLabel) as HTMLInputElement;
  amendCheck.type = 'checkbox';
  amendLabel.appendChild(document.createTextNode(' Amend'));

  const commitBtnGroup = createElement('div', 'markedit-git-commitbtns', commitControls);
  const undoBtn = createElement('button', 'markedit-chrome-button', commitBtnGroup, 'Undo') as HTMLButtonElement;
  undoBtn.type = 'button';
  undoBtn.title = 'Undo Last Commit (git reset --soft HEAD~1)';

  const commitPushBtn = createElement('button', 'markedit-chrome-button', commitBtnGroup, 'Commit & Push') as HTMLButtonElement;
  commitPushBtn.type = 'button';
  commitPushBtn.title = 'Commit staged changes and push to remote';

  const commitBtn = createElement('button', 'markedit-chrome-button markedit-chrome-action-button markedit-git-commitbtn', commitBtnGroup, 'Commit') as HTMLButtonElement;
  commitBtn.type = 'button';

  // Merge Conflicts Section
  const mergeSection = createElement('div', 'markedit-git-section', repoBody);
  const mergeHeader = createElement('div', 'markedit-git-section-header', mergeSection);
  const mergeTitle = createElement('div', 'markedit-git-section-title markedit-git-section-title-conflict', mergeHeader, 'Merge Changes');
  const mergeList = createElement('div', 'markedit-git-list', mergeSection);

  // Staged Changes Section
  const stagedSection = createElement('div', 'markedit-git-section', repoBody);
  const stagedHeader = createElement('div', 'markedit-git-section-header', stagedSection);
  const stagedTitle = createElement('div', 'markedit-git-section-title', stagedHeader, 'Staged Changes');
  const stagedSectionActions = createElement('div', 'markedit-git-section-actions', stagedHeader);
  const unstageAllBtn = createElement('button', 'markedit-git-action', stagedSectionActions, '− All') as HTMLButtonElement;
  unstageAllBtn.type = 'button';
  unstageAllBtn.title = 'Unstage All Changes';
  const stagedList = createElement('div', 'markedit-git-list', stagedSection);

  // Working Changes Section
  const changesSection = createElement('div', 'markedit-git-section', repoBody);
  const changesHeader = createElement('div', 'markedit-git-section-header', changesSection);
  const changesTitle = createElement('div', 'markedit-git-section-title', changesHeader, 'Changes');
  const changesSectionActions = createElement('div', 'markedit-git-section-actions', changesHeader);
  const stageAllBtn = createElement('button', 'markedit-git-action', changesSectionActions, '+ All') as HTMLButtonElement;
  stageAllBtn.type = 'button';
  stageAllBtn.title = 'Stage All Changes';
  const discardAllBtn = createElement('button', 'markedit-git-action', changesSectionActions, '↩ All') as HTMLButtonElement;
  discardAllBtn.type = 'button';
  discardAllBtn.title = 'Discard All Changes';
  const changesList = createElement('div', 'markedit-git-list', changesSection);

  // Stashes Collapsible Section
  let stashesExpanded = false;
  const stashSection = createElement('div', 'markedit-git-section', repoBody);
  const stashHeader = createElement('div', 'markedit-git-section-header', stashSection);
  const stashToggleBtn = createElement('button', 'markedit-git-collapse-btn', stashHeader, '▸ Stashes (0)') as HTMLButtonElement;
  stashToggleBtn.type = 'button';
  const stashHeaderActions = createElement('div', 'markedit-git-section-actions', stashHeader);
  const stashPushBtn = createElement('button', 'markedit-git-action', stashHeaderActions, '+ Stash') as HTMLButtonElement;
  stashPushBtn.type = 'button';
  stashPushBtn.title = 'Stash current changes (including untracked)';
  const stashList = createElement('div', 'markedit-git-list', stashSection);
  stashList.hidden = true;

  // Commits History Collapsible Section
  let commitsExpanded = false;
  const commitsSection = createElement('div', 'markedit-git-section', repoBody);
  const commitsHeader = createElement('div', 'markedit-git-section-header', commitsSection);
  const commitsToggleBtn = createElement('button', 'markedit-git-collapse-btn', commitsHeader, '▸ Commits') as HTMLButtonElement;
  commitsToggleBtn.type = 'button';
  const commitsList = createElement('div', 'markedit-git-list', commitsSection);
  commitsList.hidden = true;

  let lastStatus: GitStatus | null = null;
  let lastStashes: GitStashEntry[] = [];
  let lastCommits: GitCommitEntry[] = [];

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
      statusLine.textContent = `Diff error: ${String(err)}`;
    }
  }

  function renderFileList(
    list: HTMLElement,
    items: GitChange[],
    mode: 'staged' | 'changes' | 'merge',
  ): void {
    list.innerHTML = '';
    const folder = currentFolderPath();
    for (const c of items) {
      const item = createElement('div', 'markedit-git-item', list);
      item.title = c.path;

      const labelWrap = createElement('div', 'markedit-git-item-labelwrap', item);
      createElement('span', 'markedit-git-item-name', labelWrap, fileName(c.path));
      const parentDir = dirName(c.path);
      if (parentDir.length > 0) {
        createElement('span', 'markedit-git-item-dir', labelWrap, parentDir);
      }

      const statusText = mode === 'merge'
        ? 'C'
        : mode === 'staged'
          ? c.index_status
          : (c.untracked ? 'U' : c.worktree_status);
      const stBadge = createElement('span', `markedit-git-item-status markedit-git-status-${statusText}`, item, statusText);
      stBadge.setAttribute('aria-label', `Status ${statusText}`);

      const actions = createElement('div', 'markedit-git-item-actions', item);
      if (mode === 'staged') {
        const unstageBtn = createElement('button', 'markedit-git-action', actions, '−') as HTMLButtonElement;
        unstageBtn.type = 'button';
        unstageBtn.title = 'Unstage Changes';
        unstageBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          void runRepoAction(async (inv, repoFolder) => {
            await inv('git_unstage', { folder: repoFolder, paths: [c.path] });
          });
        });
      } else {
        const stageBtn = createElement('button', 'markedit-git-action', actions, '+') as HTMLButtonElement;
        stageBtn.type = 'button';
        stageBtn.title = mode === 'merge' ? 'Mark Resolved (Stage)' : 'Stage Changes';
        stageBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          void runRepoAction(async (inv, repoFolder) => {
            await inv('git_stage', { folder: repoFolder, paths: [c.path] });
          });
        });

        const discardBtn = createElement('button', 'markedit-git-action', actions, '↩') as HTMLButtonElement;
        discardBtn.type = 'button';
        discardBtn.title = 'Discard Changes';
        discardBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          void (async () => {
            const ok = await confirmDialog(
              'Discard Changes',
              `Discard ${c.untracked ? 'untracked file' : 'changes in'} "${c.path}"? This cannot be undone.`,
              'Discard',
            );
            if (!ok) return;
            await runRepoAction(async (inv, repoFolder) => {
              await inv('git_discard', { folder: repoFolder, paths: [c.path] });
            });
          })();
        });
      }

      const diffBtn = createElement('button', 'markedit-git-action', actions, 'Diff') as HTMLButtonElement;
      diffBtn.type = 'button';
      diffBtn.title = 'View Diff';
      diffBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void showFileDiff(c.path, mode === 'staged');
      });

      if (folder !== null) {
        const fullPath = joinRepoPath(folder, c.path);
        if (isSupportedDocumentPath(fullPath)) {
          const openBtn = createElement('button', 'markedit-git-action', actions, 'Open') as HTMLButtonElement;
          openBtn.type = 'button';
          openBtn.title = 'Open File in Editor';
          openBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            void (async () => {
              const inv = invoke();
              if (inv === undefined) return;
              await inv('open_document', { path: fullPath });
            })();
          });
        }
      }

      item.addEventListener('click', () => {
        void showFileDiff(c.path, mode === 'staged');
      });
    }
  }

  function renderStashList(): void {
    stashToggleBtn.textContent = `${stashesExpanded ? '▾' : '▸'} Stashes (${lastStashes.length})`;
    stashList.hidden = !stashesExpanded;
    stashList.innerHTML = '';
    if (!stashesExpanded) return;

    if (lastStashes.length === 0) {
      createElement('div', 'markedit-git-empty', stashList, 'No stashes.');
      return;
    }

    for (const entry of lastStashes) {
      const row = createElement('div', 'markedit-git-item', stashList);
      const textWrap = createElement('div', 'markedit-git-item-labelwrap', row);
      createElement('span', 'markedit-git-item-name', textWrap, entry.message);
      createElement('span', 'markedit-git-item-dir', textWrap, entry.reference);

      const actions = createElement('div', 'markedit-git-item-actions', row);
      const popBtn = createElement('button', 'markedit-git-action', actions, 'Pop') as HTMLButtonElement;
      popBtn.type = 'button';
      popBtn.title = `Pop ${entry.reference}`;
      popBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void runRepoAction(async (inv, repoFolder) => {
          await inv('git_stash_pop', { folder: repoFolder, reference: entry.reference });
        });
      });

      const applyBtn = createElement('button', 'markedit-git-action', actions, 'Apply') as HTMLButtonElement;
      applyBtn.type = 'button';
      applyBtn.title = `Apply ${entry.reference}`;
      applyBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void runRepoAction(async (inv, repoFolder) => {
          await inv('git_stash_apply', { folder: repoFolder, reference: entry.reference });
        });
      });

      const dropBtn = createElement('button', 'markedit-git-action markedit-git-action-danger', actions, 'Drop') as HTMLButtonElement;
      dropBtn.type = 'button';
      dropBtn.title = `Drop ${entry.reference}`;
      dropBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void (async () => {
          const ok = await confirmDialog('Drop Stash', `Drop "${entry.reference}" (${entry.message})?`, 'Drop');
          if (!ok) return;
          await runRepoAction(async (inv, repoFolder) => {
            await inv('git_stash_drop', { folder: repoFolder, reference: entry.reference });
          });
        })();
      });
    }
  }

  function renderCommitsList(): void {
    commitsToggleBtn.textContent = `${commitsExpanded ? '▾' : '▸'} Commits${lastCommits.length > 0 ? ` (${lastCommits.length})` : ''}`;
    commitsList.hidden = !commitsExpanded;
    commitsList.innerHTML = '';
    if (!commitsExpanded) return;

    if (lastCommits.length === 0) {
      createElement('div', 'markedit-git-empty', commitsList, 'No commits yet.');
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
            statusLine.textContent = `Commit diff error: ${String(err)}`;
          }
        })();
      });
    }
  }

  async function runRepoAction(
    op: (inv: InvokeFn, repoFolder: string) => Promise<void>,
    statusFeedback?: string,
  ): Promise<void> {
    const inv = invoke();
    const folder = currentFolderPath();
    if (inv === undefined || folder === null) return;
    try {
      await op(inv, folder);
      await refresh();
      if (statusFeedback !== undefined && statusFeedback.length > 0) {
        statusLine.textContent = statusFeedback;
      }
    } catch (err) {
      statusLine.textContent = `Error: ${String(err)}`;
    }
  }

  async function refresh(): Promise<void> {
    const inv = invoke();
    const folder = currentFolderPath();
    if (inv === undefined || folder === null) {
      header.style.display = 'none';
      repoBody.style.display = 'none';
      emptyBox.style.display = '';
      emptyText.textContent = 'Open a folder to use Source Control (Git).';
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
        emptyBox.style.display = '';
        emptyText.textContent = 'The opened folder is not a Git repository.';
        initRepoBtn.hidden = false;
        statusLine.textContent = '';
        updateStatusBarFromGit(null);
        return;
      }

      emptyBox.style.display = 'none';
      header.style.display = '';
      repoBody.style.display = '';

      const st = (await inv('git_status', { folder })) as GitStatus;
      lastStatus = st;
      updateStatusBarFromGit(st);

      const branchBadge = formatBranchBadge(st);
      branchBtn.textContent = branchBadge;
      branchBtn.title = st.upstream !== null && st.upstream.length > 0
        ? `Branch ${st.branch} tracking ${st.upstream} (click to manage branches)`
        : `Branch ${st.branch} (click to manage branches)`;
      syncBtn.textContent = st.ahead > 0 || st.behind > 0
        ? `⇅ ${st.ahead}↑ ${st.behind}↓`
        : '⇅ Sync';

      const conflicted = st.changes.filter((c) => c.conflicted === true);
      const staged = st.changes.filter(
        (c) => c.conflicted !== true && c.index_status !== '.' && c.index_status !== '?',
      );
      const unstaged = st.changes.filter(
        (c) => c.conflicted !== true && (c.index_status === '.' || c.index_status === '?'),
      );

      if (st.changes.length === 0) {
        statusLine.textContent = st.upstream !== null && st.upstream.length > 0
          ? `Tracking ${st.upstream} · Working tree clean`
          : 'Working tree clean';
      } else {
        const parts: string[] = [];
        if (conflicted.length > 0) parts.push(`${conflicted.length} conflict`);
        if (staged.length > 0) parts.push(`${staged.length} staged`);
        if (unstaged.length > 0) parts.push(`${unstaged.length} unstaged`);
        statusLine.textContent = parts.join(' · ');
      }

      mergeSection.style.display = conflicted.length > 0 ? '' : 'none';
      mergeTitle.textContent = `Merge Changes (${conflicted.length})`;
      renderFileList(mergeList, conflicted, 'merge');

      stagedSection.style.display = staged.length > 0 ? '' : 'none';
      stagedTitle.textContent = `Staged Changes (${staged.length})`;
      renderFileList(stagedList, staged, 'staged');

      changesSection.style.display = unstaged.length > 0 ? '' : 'none';
      changesTitle.textContent = `Changes (${unstaged.length})`;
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
    } catch (err) {
      statusLine.textContent = `Error: ${String(err)}`;
    }
  }

  async function performCommit(andPush: boolean): Promise<void> {
    const inv = invoke();
    const folder = currentFolderPath();
    const msg = commitInput.value.trim();
    if (inv === undefined || folder === null || msg.length === 0) return;

    const amend = amendCheck.checked;
    const conflictedCount = lastStatus?.changes.filter((c) => c.conflicted === true).length ?? 0;
    if (conflictedCount > 0) {
      await notifyInfo('Merge Conflicts Pending', 'Resolve and stage all Merge Changes before committing.');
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
        'No Staged Changes',
        'There are no staged changes to commit. Stage all changes and commit?',
        'Stage All & Commit',
      );
      if (!ok) return;
      stageAll = true;
    }

    try {
      await inv('git_commit', { folder, message: msg, amend, all: stageAll });
      commitInput.value = '';
      amendCheck.checked = false;
      if (andPush) {
        await inv('git_push', { folder });
      }
      await refresh();
    } catch (err) {
      statusLine.textContent = `Commit failed: ${String(err)}`;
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

  syncBtn.addEventListener('click', () => {
    void runRepoAction(async (inv, repoFolder) => {
      await inv('git_sync', { folder: repoFolder });
    }, 'Synchronized with remote.');
  });

  fetchBtn.addEventListener('click', () => {
    void runRepoAction(async (inv, repoFolder) => {
      await inv('git_fetch', { folder: repoFolder });
    }, 'Fetched remote updates.');
  });

  pullBtn.addEventListener('click', () => {
    void runRepoAction(async (inv, repoFolder) => {
      await inv('git_pull', { folder: repoFolder });
    }, 'Pulled from remote.');
  });

  pushBtn.addEventListener('click', () => {
    void runRepoAction(async (inv, repoFolder) => {
      await inv('git_push', { folder: repoFolder });
    }, 'Pushed to remote.');
  });

  stageAllBtn.addEventListener('click', () => {
    void runRepoAction(async (inv, repoFolder) => {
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
        'Discard All Changes',
        'Discard all unstaged and untracked changes in the working tree? This cannot be undone.',
        'Discard All',
      );
      if (!ok) return;
      await runRepoAction(async (inv, repoFolder) => {
        await inv('git_discard_all', { folder: repoFolder });
      });
    })();
  });

  undoBtn.addEventListener('click', () => {
    void (async () => {
      const ok = await confirmDialog(
        'Undo Last Commit',
        'Move HEAD back one commit softly and keep its changes staged?',
        'Undo Commit',
      );
      if (!ok) return;
      await runRepoAction(async (inv, repoFolder) => {
        await inv('git_undo_last_commit', { folder: repoFolder });
      }, 'Last commit undone (changes staged).');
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
      const msg = await promptDialog('Stash Changes (optional message)', 'Stash description');
      if (msg === undefined) return;
      await runRepoAction(async (inv, repoFolder) => {
        await inv('git_stash_push', { folder: repoFolder, message: msg.trim().length > 0 ? msg.trim() : null });
      }, 'Saved changes to stash.');
    })();
  });

  commitsToggleBtn.addEventListener('click', () => {
    commitsExpanded = !commitsExpanded;
    renderCommitsList();
  });

  // Initial load
  void refresh();

  // Expose refresh for external calls from sidebar activation & command palette
  (container as unknown as { __refreshGit?: () => Promise<void> }).__refreshGit = refresh;
}
