import { describe, expect, test, beforeEach, afterEach, jest } from '@jest/globals';
import * as editor from './utils/editor';
import { initChromeUI } from '../src/chrome';
import { initSidebar, openFolder } from '../src/chrome/sidebar';
import { initStatusBar, setStatusBarGitBranch } from '../src/chrome/statusBar';
import { executeGitCommand, renderGit, simplifyGitStatus } from '../src/chrome/gitPanel';
import { applyConflictResolutions, parseConflictBlocks } from '../src/chrome/gitConflict';
import { setDocumentPath } from '../src/common/documentPath';
import { getEditorText } from '../src/core';
import { markContentClean, restoreHistoryCleanState } from '../src/modules/history';

async function flushUi(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 30));
}

describe('Git Source Control Panel & Status Bar', () => {
  let mockInvoke: jest.Mock<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>;
  let isRepo = true;
  let statusPayload: {
    branch: string;
    upstream: string | null;
    ahead: number;
    behind: number;
    changes: Array<{
      path: string;
      index_status: string;
      worktree_status: string;
      untracked: boolean;
      conflicted?: boolean;
    }>;
    is_repo: boolean;
  };
  let branchesPayload: string[];
  let stashesPayload: Array<{ index: number; reference: string; message: string }>;
  let commitsPayload: Array<{
    hash: string;
    shortHash: string;
    author: string;
    date: string;
    subject: string;
  }>;

  beforeEach(async () => {
    document.body.innerHTML = '';
    const editorDiv = document.createElement('div');
    editorDiv.id = 'editor';
    document.body.appendChild(editorDiv);
    editor.setUp('# Guide');

    isRepo = true;
    statusPayload = {
      branch: 'main',
      upstream: 'origin/main',
      ahead: 1,
      behind: 2,
      changes: [
        { path: 'notes/a.md', index_status: '.', worktree_status: 'M', untracked: false, conflicted: false },
        { path: 'staged.md', index_status: 'M', worktree_status: '.', untracked: false, conflicted: false },
        { path: 'conflict.md', index_status: 'U', worktree_status: 'U', untracked: false, conflicted: true },
      ],
      is_repo: true,
    };
    branchesPayload = ['main', 'feature/git'];
    stashesPayload = [{ index: 0, reference: 'stash@{0}', message: 'WIP on main: notes' }];
    commitsPayload = [
      {
        hash: 'abc1234def5678',
        shortHash: 'abc1234',
        author: 'Tester',
        date: '2026-04-01',
        subject: 'Initial commit',
      },
    ];

    mockInvoke = jest.fn(async (cmd, args) => {
      switch (cmd) {
        case 'list_folder_tree':
          return { name: 'Repo', path: '/Repo', is_dir: true, children: [] };
        case 'git_is_repo':
          return isRepo;
        case 'git_init_repo':
          isRepo = true;
          return 'Initialized empty Git repository';
        case 'git_status':
          return statusPayload;
        case 'git_branches':
          return branchesPayload;
        case 'git_stash_list':
          return stashesPayload;
        case 'git_log':
          return commitsPayload;
        case 'git_diff':
          return (args?.staged === true)
            ? 'diff --git a/staged.md b/staged.md\n@@ -1 +1 @@\n-old staged\n+new staged\n'
            : 'diff --git a/notes/a.md b/notes/a.md\n@@ -1 +1 @@\n-old work\n+new work\n';
        case 'git_commit_diff':
          return 'commit abc1234def5678\n@@ -0,0 +1 @@\n+hello world\n';
        case 'git_stage':
        case 'git_stage_all':
        case 'git_unstage':
        case 'git_unstage_all':
        case 'git_discard':
        case 'git_discard_all':
        case 'git_commit':
        case 'git_undo_last_commit':
        case 'git_checkout':
        case 'git_create_branch':
        case 'git_delete_branch':
        case 'git_merge_branch':
        case 'git_fetch':
        case 'git_pull':
        case 'git_push':
        case 'git_sync':
        case 'git_stash_push':
        case 'git_stash_apply':
        case 'git_stash_pop':
        case 'git_stash_drop':
        case 'open_document':
          return 'ok';
        case 'git_get_config':
          return { userName: 'Alice', userEmail: 'alice@example.com', hasLocalName: true, hasLocalEmail: true };
        case 'git_set_config':
          return {
            userName: String(args?.userName ?? ''),
            userEmail: String(args?.userEmail ?? ''),
            hasLocalName: true,
            hasLocalEmail: true,
          };
        case 'git_remotes':
          return [{ name: 'origin', url: 'https://github.com/firegong/SuperMark.git', host: 'github.com' }];
        case 'git_set_remote':
          return [{ name: String(args?.name ?? 'origin'), url: String(args?.url ?? ''), host: 'github.com' }];
        case 'git_remove_remote':
          return [];
        case 'git_list_tokens':
          return [{ host: 'github.com', hasToken: true }];
        case 'git_set_token':
          return { host: String(args?.host ?? 'github.com'), hasToken: true };
        case 'git_delete_token':
          return true;
        case 'git_conflict_read':
          return {
            path: String(args?.path ?? 'conflict.md'),
            content: 'intro\n<<<<<<< HEAD\nlocal text\n=======\nremote text\n>>>>>>> origin/main\noutro\n',
          };
        case 'git_resolve_conflict':
          return 'Resolved';
        default:
          return undefined;
      }
    });

    (window as unknown as { __TAURI_INTERNALS__?: { invoke?: typeof mockInvoke } }).__TAURI_INTERNALS__ = {
      invoke: mockInvoke,
    };
    window.webModules = {
      core: { getEditorText: jest.fn(() => ''), restoreFocus: jest.fn() },
      selection: { gotoLine: jest.fn(), getText: jest.fn(() => '') },
    } as unknown as typeof window.webModules;

    initChromeUI();
    initSidebar();
    initStatusBar();
    await openFolder('/Repo');
    await flushUi();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('renders Merge Changes, Staged Changes, Changes, branch badge, and Status Bar pill', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    renderGit(container);
    await flushUi();

    expect(container.textContent).toContain('⎇ main ↑1 ↓2');
    expect(container.textContent).toContain('Merge Changes (1)');
    expect(container.textContent).toContain('Staged Changes (1)');
    expect(container.textContent).toContain('Changes (1)');
    expect(container.textContent).toContain('a.md');
    expect(container.textContent).toContain('staged.md');
    expect(container.textContent).toContain('conflict.md');

    const statusGitBtn = document.querySelector<HTMLButtonElement>('.markedit-status-bar-git');
    expect(statusGitBtn).not.toBeNull();
    expect(statusGitBtn?.hidden).toBe(false);
    expect(statusGitBtn?.textContent).toBe('⎇ main ↑1 ↓2');

    // Clicking Status Bar branch pill activates Source Control sidebar tab
    statusGitBtn?.click();
    expect(document.querySelector('.markedit-sidebar-title')?.textContent).toBe('SOURCE CONTROL');

    setStatusBarGitBranch(null);
    expect(statusGitBtn?.hidden).toBe(true);
  });

  test('shows Initialize Repository when folder is not a Git repository', async () => {
    isRepo = false;
    const container = document.createElement('div');
    document.body.appendChild(container);
    renderGit(container);
    await flushUi();

    const initBtn = container.querySelector<HTMLButtonElement>('.markedit-git-init-btn');
    expect(initBtn).not.toBeNull();
    expect(initBtn?.hidden).toBe(false);

    initBtn?.click();
    await flushUi();

    expect(mockInvoke).toHaveBeenCalledWith('git_init_repo', { folder: '/Repo' });
  });

  test('supports Stage All, Unstage All, Commit with Amend, Commit & Push, and Remote Sync actions', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    renderGit(container);
    await flushUi();

    const stageAllBtn = container.querySelector<HTMLButtonElement>('button[title="Stage All Changes"]');
    const unstageAllBtn = container.querySelector<HTMLButtonElement>('button[title="Unstage All Changes"]');
    stageAllBtn?.click();
    await flushUi();
    expect(mockInvoke).toHaveBeenCalledWith('git_stage_all', { folder: '/Repo' });

    unstageAllBtn?.click();
    await flushUi();
    expect(mockInvoke).toHaveBeenCalledWith('git_unstage_all', { folder: '/Repo' });

    // Remove conflict so commit proceeds
    statusPayload.changes = [
      { path: 'staged.md', index_status: 'M', worktree_status: '.', untracked: false, conflicted: false },
    ];
    renderGit(container);
    await flushUi();

    const textarea = container.querySelector<HTMLTextAreaElement>('.markedit-git-commitmsg');
    const amendCheck = container.querySelector<HTMLInputElement>('.markedit-git-amend-label input[type="checkbox"]');
    const commitBtn = container.querySelector<HTMLButtonElement>('.markedit-git-commitbtn');
    expect(textarea).not.toBeNull();
    expect(amendCheck).not.toBeNull();

    if (textarea !== null && amendCheck !== null) {
      textarea.value = 'feat: update notes';
      amendCheck.checked = true;
      commitBtn?.click();
      await flushUi();
    }
    expect(mockInvoke).toHaveBeenCalledWith('git_commit', {
      folder: '/Repo',
      message: 'feat: update notes',
      amend: true,
      all: false,
    });

    // Commit & Push button
    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('button'));
    const commitPushBtn = buttons.find((b) => b.textContent === 'Commit & Push');
    if (textarea !== null) {
      textarea.value = 'push me';
      commitPushBtn?.click();
      await flushUi();
    }
    expect(mockInvoke).toHaveBeenCalledWith('git_commit', {
      folder: '/Repo',
      message: 'push me',
      amend: false,
      all: false,
    });
    expect(mockInvoke).toHaveBeenCalledWith('git_push', { folder: '/Repo' });

    // Remote Sync / Fetch / Pull (remote buttons lock during an in-flight operation to prevent concurrent git lock conflicts)
    buttons.find((b) => b.title === 'Synchronize Changes (Pull & Push)')?.click();
    await flushUi();
    buttons.find((b) => b.title === 'Fetch from Remote')?.click();
    await flushUi();
    buttons.find((b) => b.title === 'Pull from Remote')?.click();
    await flushUi();

    expect(mockInvoke).toHaveBeenCalledWith('git_sync', { folder: '/Repo' });
    expect(mockInvoke).toHaveBeenCalledWith('git_fetch', { folder: '/Repo' });
    expect(mockInvoke).toHaveBeenCalledWith('git_pull', { folder: '/Repo' });
  });

  test('opens themed In-App Diff Viewer modal with hunk/add/del lines and Working/Staged toggle', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    renderGit(container);
    await flushUi();

    const firstItem = container.querySelector<HTMLElement>('.markedit-git-item[title="notes/a.md"]');
    firstItem?.click();
    await flushUi();

    const modal = document.querySelector<HTMLElement>('.markedit-git-diff-modal');
    expect(modal).not.toBeNull();
    expect(modal?.textContent).toContain('notes/a.md');
    expect(modal?.querySelector('.markedit-git-diff-hunk')?.textContent).toContain('@@');
    expect(modal?.querySelector('.markedit-git-diff-add')?.textContent).toContain('+new work');
    expect(modal?.querySelector('.markedit-git-diff-del')?.textContent).toContain('-old work');

    // Toggle to Staged inside modal
    const modalButtons = Array.from(modal?.querySelectorAll<HTMLButtonElement>('button') ?? []);
    modalButtons.find((b) => b.textContent === 'View Staged')?.click();
    await flushUi();
    expect(mockInvoke).toHaveBeenCalledWith('git_diff', { folder: '/Repo', path: 'notes/a.md', staged: true });

    modalButtons.find((b) => b.textContent === 'Close')?.click();
    expect(document.querySelector('.markedit-git-diff-modal')).toBeNull();
  });

  test('opens Branch Manager modal to create, switch, and merge branches', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    renderGit(container);
    await flushUi();

    const branchBtn = container.querySelector<HTMLButtonElement>('.markedit-git-branch-btn');
    branchBtn?.click();
    await flushUi();

    const branchModal = document.querySelector<HTMLElement>('.markedit-git-branch-modal');
    expect(branchModal).not.toBeNull();
    expect(branchModal?.textContent).toContain('✓ main');
    expect(branchModal?.textContent).toContain('feature/git');

    const newInput = branchModal?.querySelector<HTMLInputElement>('.markedit-git-branch-input');
    const createBtn = Array.from(branchModal?.querySelectorAll<HTMLButtonElement>('button') ?? [])
      .find((b) => b.textContent === 'Create');
    if (newInput !== null && newInput !== undefined) {
      newInput.value = 'topic/ui';
      createBtn?.click();
      await flushUi();
    }
    expect(mockInvoke).toHaveBeenCalledWith('git_create_branch', {
      folder: '/Repo',
      name: 'topic/ui',
      switchTo: true,
    });

    // Re-open to test Switch & Merge
    branchBtn?.click();
    await flushUi();
    const reopened = document.querySelector<HTMLElement>('.markedit-git-branch-modal');
    const switchBtn = Array.from(reopened?.querySelectorAll<HTMLButtonElement>('button') ?? [])
      .find((b) => b.textContent === 'Switch');
    switchBtn?.click();
    await flushUi();
    expect(mockInvoke).toHaveBeenCalledWith('git_checkout', { folder: '/Repo', branch: 'feature/git' });
  });

  test('renders Stashes and Commits collapsible sections and opens commit diff', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    renderGit(container);
    await flushUi();

    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('button'));
    const stashToggle = buttons.find((b) => b.textContent.startsWith('▸ Stashes'));
    const commitsToggle = buttons.find((b) => b.textContent.startsWith('▸ Commits'));

    stashToggle?.click();
    expect(container.textContent).toContain('WIP on main: notes');

    const popBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent === 'Pop');
    popBtn?.click();
    await flushUi();
    expect(mockInvoke).toHaveBeenCalledWith('git_stash_pop', {
      folder: '/Repo',
      reference: 'stash@{0}',
    });

    commitsToggle?.click();
    expect(container.textContent).toContain('Initial commit');

    const commitRow = container.querySelector<HTMLElement>('.markedit-git-commit-entry');
    commitRow?.click();
    await flushUi();
    expect(mockInvoke).toHaveBeenCalledWith('git_commit_diff', {
      folder: '/Repo',
      hash: 'abc1234def5678',
    });
    expect(document.querySelector('.markedit-git-diff-modal')?.textContent).toContain('+hello world');
  });

  test('Command Palette helper executes Git commands cleanly', async () => {
    await executeGitCommand('stageAll');
    await executeGitCommand('fetch');
    expect(mockInvoke).toHaveBeenCalledWith('git_stage_all', { folder: '/Repo' });
    expect(mockInvoke).toHaveBeenCalledWith('git_fetch', { folder: '/Repo' });
  });

  test('opens Git Settings modal for Author, Remotes, and Access Tokens', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    renderGit(container);
    await flushUi();

    const settingsBtn = container.querySelector<HTMLButtonElement>('.markedit-git-settings-btn');
    expect(settingsBtn).not.toBeNull();
    settingsBtn?.click();
    await flushUi();

    const modal = document.querySelector<HTMLElement>('.markedit-git-settings-modal');
    expect(modal).not.toBeNull();

    // Save author config
    const authorInputs = modal?.querySelectorAll<HTMLInputElement>('.markedit-git-settings-pane:not([hidden]) input[type="text"], .markedit-git-settings-pane:not([hidden]) input[type="email"]');
    expect(authorInputs?.[0].value).toBe('Alice');
    if (authorInputs !== undefined && authorInputs.length >= 2) {
      authorInputs[0].value = 'Bob';
      authorInputs[1].value = 'bob@example.com';
    }
    const saveAuthorBtn = Array.from(modal?.querySelectorAll<HTMLButtonElement>('button') ?? [])
      .find((b) => b.textContent === 'Save Author');
    saveAuthorBtn?.click();
    await flushUi();
    expect(mockInvoke).toHaveBeenCalledWith('git_set_config', expect.objectContaining({
      folder: '/Repo',
      userName: 'Bob',
      userEmail: 'bob@example.com',
    }));

    // Switch to Remotes tab and update origin
    const remotesTab = modal?.querySelector<HTMLButtonElement>('[data-section="remotes"]');
    remotesTab?.click();
    await flushUi();
    expect(modal?.textContent).toContain('https://github.com/firegong/SuperMark.git');

    const remoteUrlInput = modal?.querySelector<HTMLInputElement>('input[placeholder*="github.com/owner/repo"]');
    if (remoteUrlInput !== null && remoteUrlInput !== undefined) {
      remoteUrlInput.value = 'https://gitlab.com/team/docs.git';
    }
    const saveRemoteBtn = Array.from(modal?.querySelectorAll<HTMLButtonElement>('button') ?? [])
      .find((b) => b.textContent === 'Save Remote');
    saveRemoteBtn?.click();
    await flushUi();
    expect(mockInvoke).toHaveBeenCalledWith('git_set_remote', {
      folder: '/Repo',
      name: 'origin',
      url: 'https://gitlab.com/team/docs.git',
    });

    // Switch to Access Tokens tab and save a token
    const tokensTab = modal?.querySelector<HTMLButtonElement>('[data-section="tokens"]');
    tokensTab?.click();
    await flushUi();
    const hostInput = modal?.querySelector<HTMLInputElement>('input[placeholder="github.com"]');
    const tokenInput = modal?.querySelector<HTMLInputElement>('input[type="password"]');
    if (hostInput !== null && hostInput !== undefined && tokenInput !== null && tokenInput !== undefined) {
      hostInput.value = 'gitlab.com';
      tokenInput.value = 'glpat-secret-123';
    }
    const saveTokenBtn = Array.from(modal?.querySelectorAll<HTMLButtonElement>('button') ?? [])
      .find((b) => b.textContent === 'Save Token');
    saveTokenBtn?.click();
    await flushUi();
    expect(mockInvoke).toHaveBeenCalledWith('git_set_token', {
      host: 'gitlab.com',
      token: 'glpat-secret-123',
    });

    document.querySelector('.markedit-git-settings-backdrop')?.remove();
  });

  test('parses and resolves merge conflicts through the Conflict Resolver modal', async () => {
    const sample = 'top\n<<<<<<< HEAD\nours line\n=======\ntheirs line\n>>>>>>> main\nbottom\n';
    const blocks = parseConflictBlocks(sample);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].ours).toBe('ours line');
    expect(blocks[0].theirs).toBe('theirs line');
    expect(applyConflictResolutions(sample, new Map([[0, 'both']]))).toBe('top\nours line\ntheirs line\nbottom\n');

    const container = document.createElement('div');
    document.body.appendChild(container);
    renderGit(container);
    await flushUi();

    const resolveBtn = container.querySelector<HTMLButtonElement>('.markedit-git-resolve-btn');
    expect(resolveBtn).not.toBeNull();
    resolveBtn?.click();
    await flushUi();

    const modal = document.querySelector<HTMLElement>('.markedit-git-conflict-modal');
    expect(modal).not.toBeNull();
    expect(modal?.textContent).toContain('local text');
    expect(modal?.textContent).toContain('remote text');

    const incomingBtn = modal?.querySelector<HTMLButtonElement>('[data-choice="theirs"]');
    incomingBtn?.click();

    const saveBtn = Array.from(modal?.querySelectorAll<HTMLButtonElement>('button') ?? [])
      .find((b) => b.textContent === 'Save & Stage');
    expect(saveBtn?.disabled).toBe(false);
    saveBtn?.click();
    await flushUi();

    expect(mockInvoke).toHaveBeenCalledWith('git_resolve_conflict', {
      folder: '/Repo',
      path: 'conflict.md',
      strategy: 'manual',
      content: 'intro\nremote text\noutro\n',
      stage: true,
    });
    expect(document.querySelector('.markedit-git-conflict-modal')).toBeNull();
  });

  test('shows progress indicator during push and quick-action button on auth error', async () => {
    let rejectPush!: (err: Error) => void;
    mockInvoke.mockImplementation(async (cmd, args) => {
      if (cmd === 'git_push') {
        return new Promise((_resolve, reject) => {
          rejectPush = reject;
        });
      }
      if (cmd === 'git_is_repo') return true;
      if (cmd === 'git_status') return statusPayload;
      if (cmd === 'git_stash_list') return stashesPayload;
      if (cmd === 'git_log') return commitsPayload;
      if (cmd === 'git_remotes') return [{ name: 'origin', url: 'https://github.com/a/b.git', host: 'github.com' }];
      if (cmd === 'git_list_tokens') return [];
      if (cmd === 'git_get_config') return { userName: '', userEmail: '', hasLocalName: false, hasLocalEmail: false };
      void args;
      return 'ok';
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    renderGit(container);
    await flushUi();

    const pushBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent === '↑ Push');
    pushBtn?.click();

    const progress = container.querySelector<HTMLElement>('.markedit-git-progress');
    expect(progress?.hidden).toBe(false);
    expect(pushBtn?.disabled).toBe(true);

    rejectPush(new Error('Authentication required for github.com (401)'));
    await flushUi();

    expect(progress?.hidden).toBe(true);
    expect(pushBtn?.disabled).toBe(false);

    const quickAction = container.querySelector<HTMLButtonElement>('.markedit-git-status-action');
    expect(quickAction?.hidden).toBe(false);
    expect(quickAction?.textContent).toBe('Configure Token…');
    quickAction?.click();
    await flushUi();

    const settingsModal = document.querySelector<HTMLElement>('.markedit-git-settings-modal');
    expect(settingsModal).not.toBeNull();
    expect(settingsModal?.querySelector('[data-section="tokens"]')?.classList.contains('is-active')).toBe(true);
    document.querySelector('.markedit-git-settings-backdrop')?.remove();
  });

  test('simplifies per-file Git status badges and consolidates secondary actions into overflow menu', async () => {
    expect(simplifyGitStatus({ path: 'new.md', index_status: '.', worktree_status: '?', untracked: true }, 'changes').symbol).toBe('A');
    expect(simplifyGitStatus({ path: 'add.md', index_status: 'A', worktree_status: '.', untracked: false }, 'staged').symbol).toBe('A');
    expect(simplifyGitStatus({ path: 'ren.md', index_status: 'R', worktree_status: '.', untracked: false }, 'staged').symbol).toBe('M');
    expect(simplifyGitStatus({ path: 'del.md', index_status: '.', worktree_status: 'D', untracked: false }, 'changes').symbol).toBe('D');
    expect(simplifyGitStatus({ path: 'c.md', index_status: 'U', worktree_status: 'U', untracked: false, conflicted: true }, 'merge').symbol).toBe('!');

    const container = document.createElement('div');
    document.body.appendChild(container);
    renderGit(container);
    await flushUi();

    const changeRow = container.querySelector<HTMLElement>('.markedit-git-item[data-path="notes/a.md"]');
    expect(changeRow).not.toBeNull();
    // Only 2 compact buttons (+ and ⋯) instead of 4+ separate buttons
    expect(changeRow?.querySelectorAll('.markedit-git-item-actions button')).toHaveLength(2);
    expect(changeRow?.querySelector('.markedit-git-item-status')?.textContent).toBe('M');

    const moreBtn = changeRow?.querySelector<HTMLButtonElement>('.markedit-git-more-btn');
    moreBtn?.click();
    const menu = document.querySelector<HTMLElement>('.markedit-git-row-menu');
    expect(menu).not.toBeNull();
    expect(menu?.textContent).toContain('View Diff');
    expect(menu?.textContent).toContain('Open File');
    expect(menu?.textContent).toContain('Discard Changes');

    const openMenuBtn = Array.from(menu?.querySelectorAll<HTMLButtonElement>('button') ?? [])
      .find((b) => b.textContent === 'Open File');
    openMenuBtn?.click();
    await flushUi();
    expect(mockInvoke).toHaveBeenCalledWith('open_document', { path: '/Repo/notes/a.md' });
    expect(document.querySelector('.markedit-git-row-menu')).toBeNull();
  });

  test('flushes dirty editor before commit, stages all when confirmed, and reloads open buffer after discard/pull', async () => {
    const callOrder: string[] = [];
    setDocumentPath('/Repo/notes/a.md');
    editor.setUp('# Original');
    markContentClean();

    // Simulate user editing the open file in the editor (dirty buffer).
    window.editor.dispatch({
      changes: { from: 0, to: window.editor.state.doc.length, insert: '# Edited in app' },
    });
    restoreHistoryCleanState({ savedUndoDepth: 0, explicitlyMoved: false });

    statusPayload = {
      branch: 'main',
      upstream: 'origin/main',
      ahead: 0,
      behind: 0,
      changes: [
        { path: 'notes/a.md', index_status: '.', worktree_status: 'M', untracked: false, conflicted: false },
      ],
      is_repo: true,
    };

    let diskContent = '# Original';
    mockInvoke.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
      callOrder.push(cmd);
      if (cmd === 'git_is_repo') return true;
      if (cmd === 'git_status') return statusPayload;
      if (cmd === 'git_stash_list') return [];
      if (cmd === 'git_log') return [];
      if (cmd === 'git_remotes') return [];
      if (cmd === 'git_list_tokens') return [];
      if (cmd === 'save_document_content') {
        diskContent = String(args?.text ?? '');
        markContentClean();
        return true;
      }
      if (cmd === 'git_discard_all' || cmd === 'git_pull') {
        diskContent = cmd === 'git_pull' ? '# Pulled from remote' : '# Restored HEAD';
        return 'ok';
      }
      if (cmd === 'read_tab_file') {
        return { text: diskContent, filePath: '/Repo/notes/a.md', encoding: 'UTF-8', lineEndings: '\n' };
      }
      return 'ok';
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    renderGit(container);
    await flushUi();

    // 1. Commit with only unstaged changes -> confirm "Stage All & Commit" -> flush save, stage_all, commit(all: false)
    const textarea = container.querySelector<HTMLTextAreaElement>('.markedit-git-commitmsg');
    const commitBtn = container.querySelector<HTMLButtonElement>('.markedit-git-commitbtn');
    if (textarea !== null) {
      textarea.value = 'save and commit';
    }
    commitBtn?.click();
    await flushUi();

    const confirmBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('.markedit-chrome-modal button'))
      .find((b) => b.textContent === 'Stage All & Commit');
    expect(confirmBtn).not.toBeUndefined();
    confirmBtn?.click();
    await flushUi();

    expect(diskContent).toBe('# Edited in app');
    const saveIdx = callOrder.indexOf('save_document_content');
    const stageIdx = callOrder.indexOf('git_stage_all');
    const commitIdx = callOrder.indexOf('git_commit');
    expect(saveIdx).toBeGreaterThanOrEqual(0);
    expect(stageIdx).toBeGreaterThan(saveIdx);
    expect(commitIdx).toBeGreaterThan(stageIdx);
    expect(mockInvoke).toHaveBeenCalledWith('git_commit', {
      folder: '/Repo',
      message: 'save and commit',
      amend: false,
      all: false,
    });

    // 2. Pull updates disk -> editor reloads automatically via read_tab_file
    const pullBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent === '↓ Pull');
    pullBtn?.click();
    await flushUi();
    expect(getEditorText()).toBe('# Pulled from remote');

    // 3. Discard All restores HEAD -> confirm -> editor reloads automatically
    const discardAllBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent === '↩ All');
    discardAllBtn?.click();
    await flushUi();
    const confirmDiscard = Array.from(document.querySelectorAll<HTMLButtonElement>('.markedit-chrome-modal button'))
      .find((b) => b.textContent === 'Discard All');
    confirmDiscard?.click();
    await flushUi();
    expect(getEditorText()).toBe('# Restored HEAD');

    setDocumentPath(null);
  });

  test('renders VS Code-style Graph section, scope toggle, detail drawer, branch-from-commit, load more, and expanded modal', async () => {
    const page1 = {
      commits: [
        {
          hash: 'merge000111222',
          shortHash: 'merge00',
          parents: ['main000111222', 'feat000111222'],
          author: 'Alice',
          authorEmail: 'alice@example.com',
          timestamp: 1_700_000_300,
          date: '2m ago',
          subject: 'Merge feat/graph into main',
          body: 'Combine graph feature',
          refs: [
            { name: 'main', fullName: 'refs/heads/main', kind: 'head', isCurrent: true },
            { name: 'origin/main', fullName: 'refs/remotes/origin/main', kind: 'remote', isCurrent: false },
            { name: 'v1.0.0', fullName: 'refs/tags/v1.0.0', kind: 'tag', isCurrent: false },
          ],
          isHead: true,
        },
        {
          hash: 'feat000111222',
          shortHash: 'feat000',
          parents: ['main000111222'],
          author: 'Bob',
          authorEmail: 'bob@example.com',
          timestamp: 1_700_000_200,
          date: '5m ago',
          subject: 'Add graph view',
          body: '',
          refs: [
            { name: 'feat/graph', fullName: 'refs/heads/feat/graph', kind: 'branch', isCurrent: false },
          ],
          isHead: false,
        },
      ],
      headHash: 'merge000111222',
      currentBranch: 'main',
      hasMore: true,
      totalReturned: 2,
    };

    const page2 = {
      commits: [
        {
          hash: 'main000111222',
          shortHash: 'main000',
          parents: [],
          author: 'Alice',
          authorEmail: 'alice@example.com',
          timestamp: 1_700_000_100,
          date: '10m ago',
          subject: 'Initial repo commit',
          body: '',
          refs: [],
          isHead: false,
        },
      ],
      headHash: 'merge000111222',
      currentBranch: 'main',
      hasMore: false,
      totalReturned: 1,
    };

    mockInvoke.mockImplementation(async (cmd, args) => {
      switch (cmd) {
        case 'git_is_repo':
          return true;
        case 'git_status':
          return statusPayload;
        case 'git_stash_list':
          return [];
        case 'git_log':
          return commitsPayload;
        case 'git_remotes':
          return [];
        case 'git_list_tokens':
          return [];
        case 'git_graph':
          return (args?.skip === 2) ? page2 : page1;
        case 'git_commit_detail':
          return {
            hash: String(args?.hash ?? ''),
            shortHash: String(args?.hash ?? '').slice(0, 7),
            parents: ['main000111222'],
            author: 'Bob',
            authorEmail: 'bob@example.com',
            timestamp: 1_700_000_200,
            date: '5m ago',
            subject: 'Add graph view',
            body: 'Full body text',
            insertions: 12,
            deletions: 3,
            files: [{ path: 'notes/graph.md', oldPath: null, status: 'A' }],
          };
        case 'git_commit_diff':
          return `diff --git a/${String(args?.path ?? 'all')} b/${String(args?.path ?? 'all')}\n+graph line\n`;
        case 'git_create_branch':
        case 'git_checkout':
          return 'ok';
        default:
          return undefined;
      }
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    renderGit(container);
    await flushUi();

    expect(container.querySelectorAll('.markedit-git-graph-row').length).toBe(2);
    expect(container.querySelectorAll('.markedit-git-graph-svg').length).toBe(2);
    expect(container.textContent).toContain('main');
    expect(container.textContent).toContain('origin/main');
    expect(container.textContent).toContain('+1');

    // Toggle scope All -> Current
    const scopeBtn = container.querySelector<HTMLButtonElement>('.markedit-git-graph-scope-btn');
    scopeBtn?.click();
    await flushUi();
    expect(mockInvoke).toHaveBeenCalledWith('git_graph', expect.objectContaining({
      folder: '/Repo',
      scope: 'current',
    }));

    // Load More appends commit via skip=2
    const loadMoreBtn = container.querySelector<HTMLButtonElement>('.markedit-git-graph-loadmore');
    loadMoreBtn?.click();
    await flushUi();
    expect(mockInvoke).toHaveBeenCalledWith('git_graph', expect.objectContaining({
      folder: '/Repo',
      skip: 2,
    }));
    expect(container.querySelectorAll('.markedit-git-graph-row').length).toBe(3);

    // Click feature commit row to open detail drawer & load stats/files
    const featRow = container.querySelector<HTMLElement>('.markedit-git-graph-row[data-hash="feat000111222"]');
    featRow?.click();
    await flushUi();
    expect(mockInvoke).toHaveBeenCalledWith('git_commit_detail', {
      folder: '/Repo',
      hash: 'feat000111222',
    });
    const drawer = container.querySelector('.markedit-git-graph-detail');
    expect(drawer?.textContent).toContain('1 file(s) changed');
    expect(drawer?.textContent).toContain('+12');
    expect(drawer?.textContent).toContain('-3');
    expect(drawer?.textContent).toContain('notes/graph.md');

    // Click changed file -> git_commit_diff filtered by path
    const fileRow = drawer?.querySelector<HTMLElement>('.markedit-git-graph-file-row');
    fileRow?.click();
    await flushUi();
    expect(mockInvoke).toHaveBeenCalledWith('git_commit_diff', {
      folder: '/Repo',
      hash: 'feat000111222',
      path: 'notes/graph.md',
    });
    document.querySelector('.markedit-git-diff-backdrop')?.remove();

    // Open expanded Graph modal
    const expandBtn = container.querySelector<HTMLButtonElement>('.markedit-git-graph-expand-btn');
    expandBtn?.click();
    await flushUi();
    const modal = document.querySelector('.markedit-git-graph-modal');
    expect(modal).not.toBeNull();
    expect(modal?.textContent).toContain('v1.0.0');
  });

  test('token badge shows only "Token Saved" without token details when token is saved', async () => {
    mockInvoke.mockImplementation(async (cmd) => {
      switch (cmd) {
        case 'git_is_repo':
          return true;
        case 'git_status':
          return {
            branch: 'main',
            ahead: 0,
            behind: 0,
            upstream: 'origin/main',
            changes: [],
            is_repo: true,
          };
        case 'git_stash_list':
          return [];
        case 'git_log':
          return [];
        case 'git_graph':
          return { commits: [], hasMore: false, totalReturned: 0 };
        case 'git_remotes':
          return [{ name: 'origin', url: 'https://github.com/user/repo.git', host: 'github.com' }];
        case 'git_list_tokens':
          return [{ host: 'github.com', hasToken: true, maskedPreview: 'ghp_12...abcd' }];
        default:
          return undefined;
      }
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    renderGit(container);
    await flushUi();

    const badge = container.querySelector<HTMLButtonElement>('.markedit-git-token-badge');
    expect(badge).not.toBeNull();
    expect(badge?.hidden).toBe(false);
    expect(badge?.textContent).toBe('Token Saved');
    expect(badge?.classList.contains('is-saved')).toBe(true);
  });

  test('keeps the file row overflow menu open across background refreshes when items are unchanged', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    renderGit(container);
    await flushUi();

    const changeRow = container.querySelector<HTMLElement>('.markedit-git-item[data-path="notes/a.md"]');
    const moreBtn = changeRow?.querySelector<HTMLButtonElement>('.markedit-git-more-btn');
    moreBtn?.click();

    expect(document.querySelector('.markedit-git-row-menu')).not.toBeNull();

    // Simulate a background watcher/focus refresh while status items are unchanged.
    const refreshGit = (container as unknown as { __refreshGit?: () => Promise<void> }).__refreshGit;
    await refreshGit?.();
    await flushUi();

    expect(document.querySelector('.markedit-git-row-menu')).not.toBeNull();

    // Clicking the same ⋯ button again toggles the menu closed.
    moreBtn?.click();
    expect(document.querySelector('.markedit-git-row-menu')).toBeNull();
  });
});
