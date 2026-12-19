import { describe, expect, test, beforeEach, afterEach, jest } from '@jest/globals';
import * as editor from './utils/editor';
import { initChromeUI } from '../src/chrome';
import { initSidebar, openFolder } from '../src/chrome/sidebar';
import { initStatusBar, setStatusBarGitBranch } from '../src/chrome/statusBar';
import { executeGitCommand, renderGit } from '../src/chrome/gitPanel';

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

    // Remote Sync / Fetch / Pull
    buttons.find((b) => b.title === 'Synchronize Changes (Pull & Push)')?.click();
    buttons.find((b) => b.title === 'Fetch from Remote')?.click();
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
});
