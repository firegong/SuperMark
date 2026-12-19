import { describe, expect, test, beforeEach, afterEach, jest } from '@jest/globals';
import * as editor from './utils/editor';
import { initSidebar } from '../src/chrome/sidebar';
import { parseAndNormalizeGitRepoInput } from '../src/chrome/gitCloneModal';

async function flushUi(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 30));
}

describe('parseAndNormalizeGitRepoInput', () => {
  test('expands shorthands for GitHub, GitLab nested groups, Bitbucket, and Codeberg', () => {
    expect(parseAndNormalizeGitRepoInput('firegong/SuperMark', 'github')).toEqual({
      url: 'https://github.com/firegong/SuperMark.git',
      host: 'github.com',
      provider: 'github',
      displayName: 'firegong/SuperMark',
    });
    expect(parseAndNormalizeGitRepoInput('org/team/notes', 'gitlab')).toEqual({
      url: 'https://gitlab.com/org/team/notes.git',
      host: 'gitlab.com',
      provider: 'gitlab',
      displayName: 'org/team/notes',
    });
    expect(parseAndNormalizeGitRepoInput('ws/docs', 'bitbucket')).toEqual({
      url: 'https://bitbucket.org/ws/docs.git',
      host: 'bitbucket.org',
      provider: 'bitbucket',
      displayName: 'ws/docs',
    });
    expect(parseAndNormalizeGitRepoInput('alice/wiki', 'codeberg')).toEqual({
      url: 'https://codeberg.org/alice/wiki.git',
      host: 'codeberg.org',
      provider: 'codeberg',
      displayName: 'alice/wiki',
    });
  });

  test('detects provider and branch from web tree URLs', () => {
    expect(parseAndNormalizeGitRepoInput('https://github.com/firegong/SuperMark/tree/docs/v2', 'custom')).toEqual({
      url: 'https://github.com/firegong/SuperMark.git',
      host: 'github.com',
      provider: 'github',
      branch: 'docs/v2',
      displayName: 'firegong/SuperMark',
    });
    expect(parseAndNormalizeGitRepoInput('https://gitlab.example.org/team/sub/wiki/-/tree/main', 'github')).toEqual({
      url: 'https://gitlab.example.org/team/sub/wiki.git',
      host: 'gitlab.example.org',
      provider: 'gitlab',
      branch: 'main',
      displayName: 'team/sub/wiki',
    });
  });

  test('supports SSH URLs and rejects unsafe schemes or arguments', () => {
    expect(parseAndNormalizeGitRepoInput('git@github.com:firegong/SuperMark.git', 'github')).toEqual({
      url: 'git@github.com:firegong/SuperMark.git',
      host: 'github.com',
      provider: 'github',
      displayName: 'firegong/SuperMark',
    });
    expect(() => parseAndNormalizeGitRepoInput('--upload-pack=sh', 'github')).toThrow();
    expect(() => parseAndNormalizeGitRepoInput('file:///etc/passwd', 'custom')).toThrow();
    expect(() => parseAndNormalizeGitRepoInput('ext::sh -c id', 'custom')).toThrow();
    expect(() => parseAndNormalizeGitRepoInput('owner/../evil', 'github')).toThrow();
    expect(() => parseAndNormalizeGitRepoInput('owner/repo', 'custom')).toThrow();
  });
});

describe('Explorer Open from Git Server UI', () => {
  let mockInvoke: jest.Mock<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>;

  beforeEach(() => {
    document.body.innerHTML = '';
    const editorDiv = document.createElement('div');
    editorDiv.id = 'editor';
    document.body.appendChild(editorDiv);
    editor.setUp('');
    localStorage.clear();
    mockInvoke = jest.fn(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'git_default_clone_dir') {
        return '/tmp/SuperMark-Repos';
      }
      if (cmd === 'git_clone_repo') {
        return {
          path: '/tmp/SuperMark-Repos/SuperMark',
          branch: (args?.branch as string | null) ?? 'main',
          provider: args?.provider ?? 'github',
          mode: 'git',
          defaultFile: '/tmp/SuperMark-Repos/SuperMark/README.md',
        };
      }
      if (cmd === 'list_folder_tree') {
        return {
          name: 'SuperMark',
          path: '/tmp/SuperMark-Repos/SuperMark',
          is_dir: true,
          children: [],
          loaded: true,
        };
      }
      return null;
    });

    (window as unknown as {
      __TAURI_INTERNALS__?: { invoke?: typeof mockInvoke };
    }).__TAURI_INTERNALS__ = { invoke: mockInvoke };
  });

  afterEach(() => {
    document.querySelectorAll('.markedit-git-clone-backdrop').forEach(el => el.remove());
    document.body.innerHTML = '';
    delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  test('renders divider and Open from Git button below Open Folder and Open File', () => {
    initSidebar();
    const emptyState = document.querySelector('.markedit-sidebar-empty-state');
    expect(emptyState).not.toBeNull();

    const children = Array.from(emptyState?.children ?? []).map(el => el.textContent.trim());
    const openFolderIdx = children.findIndex(text => text.includes('Open Folder'));
    const openFileIdx = children.findIndex(text => text.includes('Open File'));
    const dividerIdx = Array.from(emptyState?.children ?? []).findIndex(el => el.classList.contains('markedit-sidebar-divider'));
    const openGitIdx = Array.from(emptyState?.children ?? []).findIndex(el => (el as HTMLElement).dataset.action === 'open-git-repo');

    expect(openFolderIdx).toBeGreaterThanOrEqual(0);
    expect(openFileIdx).toBe(openFolderIdx + 1);
    expect(dividerIdx).toBe(openFileIdx + 1);
    expect(openGitIdx).toBe(dividerIdx + 1);
  });

  test('opens modal, clones repository, opens folder tree and README.md', async () => {
    initSidebar();
    const openGitBtn = document.querySelector('[data-action="open-git-repo"]') as HTMLButtonElement;
    expect(openGitBtn).not.toBeNull();
    openGitBtn.click();
    await flushUi();

    const modal = document.querySelector('.markedit-git-clone-modal');
    expect(modal).not.toBeNull();

    const inputs = Array.from(modal?.querySelectorAll('input.markedit-git-clone-input') ?? []) as HTMLInputElement[];
    inputs[0].value = 'firegong/SuperMark';
    inputs[0].dispatchEvent(new Event('input', { bubbles: true }));
    inputs[1].value = 'main';

    const form = modal?.querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flushUi();

    expect(mockInvoke).toHaveBeenCalledWith('git_clone_repo', {
      url: 'https://github.com/firegong/SuperMark.git',
      branch: 'main',
      token: null,
      destinationParent: '/tmp/SuperMark-Repos',
      provider: 'github',
    });
    expect(mockInvoke).toHaveBeenCalledWith('list_folder_tree', {
      folder: '/tmp/SuperMark-Repos/SuperMark',
    });
    expect(mockInvoke).toHaveBeenCalledWith('open_document', {
      path: '/tmp/SuperMark-Repos/SuperMark/README.md',
    });
    expect(document.querySelector('.markedit-git-clone-backdrop')).toBeNull();
  });
});
