import { createElement } from './utils';
import { t, tf } from './i18n';

export type GitProviderId = 'github' | 'gitlab' | 'bitbucket' | 'codeberg' | 'custom';

export interface NormalizedGitInput {
  url: string;
  host: string;
  provider: GitProviderId;
  branch?: string;
  displayName: string;
}

export interface GitCloneResultPayload {
  path: string;
  branch?: string | null;
  provider?: string;
  mode?: string;
  defaultFile?: string | null;
}

interface RecentGitRepo {
  label: string;
  url: string;
  provider: GitProviderId;
  path: string;
}

export interface GitCloneModalOptions {
  onCloned?: (path: string, defaultFile?: string | null) => Promise<void> | void;
  onClose?: () => void;
}

const RECENT_GIT_REPOS_KEY = 'markedit-recent-git-repos';
const MAX_RECENT_GIT_REPOS = 5;
const SECRET_KEY_PREFIX = 'supermark.git.token.';

const PROVIDER_META: Record<GitProviderId, { label: string; host: string; placeholder: string }> = {
  github: {
    label: 'GitHub',
    host: 'github.com',
    placeholder: 'owner/repo or https://github.com/owner/repo',
  },
  gitlab: {
    label: 'GitLab',
    host: 'gitlab.com',
    placeholder: 'group/repo or https://gitlab.com/group/sub/repo',
  },
  bitbucket: {
    label: 'Bitbucket',
    host: 'bitbucket.org',
    placeholder: 'workspace/repo or https://bitbucket.org/workspace/repo',
  },
  codeberg: {
    label: 'Codeberg',
    host: 'codeberg.org',
    placeholder: 'owner/repo or https://codeberg.org/owner/repo',
  },
  custom: {
    label: 'Custom URL',
    host: '',
    placeholder: 'https://git.example.com/group/repo.git',
  },
};

function invoke(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  return (window as unknown as {
    __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
  }).__TAURI_INTERNALS__?.invoke;
}

function isIPadHost(): boolean {
  return Boolean((window as unknown as { __SUPERMARK_IPAD__?: boolean }).__SUPERMARK_IPAD__);
}

function detectProviderFromHost(host: string): GitProviderId {
  const lower = host.toLowerCase();
  if (lower === 'github.com' || lower.endsWith('.github.com')) {
    return 'github';
  }
  if (lower === 'gitlab.com' || lower.includes('gitlab')) {
    return 'gitlab';
  }
  if (lower === 'bitbucket.org' || lower.endsWith('.bitbucket.org')) {
    return 'bitbucket';
  }
  if (lower === 'codeberg.org' || lower.endsWith('.codeberg.org')) {
    return 'codeberg';
  }
  return 'custom';
}

function hasUnsafePathSegments(pathPart: string): boolean {
  return pathPart.split('/').some(seg => seg === '..' || seg === '.');
}

function stripTrailingGit(pathPart: string): string {
  return pathPart.replace(/\/+$/, '').replace(/\.git$/i, '');
}

function extractTreeBranch(pathname: string, provider: GitProviderId): { repoPath: string; branch?: string } {
  const trimmed = pathname.replace(/^\/+/, '').replace(/\/+$/, '');
  // GitLab style: /group(/subgroup)/repo/-/tree/<branch>
  const gitlabTreeIdx = trimmed.indexOf('/-/tree/');
  if (gitlabTreeIdx > 0) {
    const repoPath = stripTrailingGit(trimmed.slice(0, gitlabTreeIdx));
    const branch = trimmed.slice(gitlabTreeIdx + '/-/tree/'.length).trim();
    return { repoPath, branch: branch.length > 0 ? branch : undefined };
  }
  // GitHub / Codeberg / Bitbucket style: /owner/repo/tree/<branch>
  const parts = trimmed.split('/');
  const treeIdx = parts.indexOf('tree');
  if (treeIdx >= 2 && treeIdx + 1 < parts.length) {
    const repoPath = stripTrailingGit(parts.slice(0, treeIdx).join('/'));
    const branch = parts.slice(treeIdx + 1).join('/').trim();
    return { repoPath, branch: branch.length > 0 ? branch : undefined };
  }
  // Bitbucket /src/<branch>
  if (provider === 'bitbucket') {
    const srcIdx = parts.indexOf('src');
    if (srcIdx >= 2 && srcIdx + 1 < parts.length) {
      const repoPath = stripTrailingGit(parts.slice(0, srcIdx).join('/'));
      const branch = parts.slice(srcIdx + 1).join('/').trim();
      return { repoPath, branch: branch.length > 0 ? branch : undefined };
    }
  }
  return { repoPath: stripTrailingGit(trimmed) };
}

export function parseAndNormalizeGitRepoInput(
  rawInput: string,
  selectedProvider: GitProviderId,
): NormalizedGitInput {
  const trimmed = rawInput.trim();
  if (trimmed.length === 0) {
    throw new Error(t('Enter a repository URL or owner/repo.'));
  }
  if (trimmed.startsWith('-')) {
    throw new Error(t('Repository URL cannot start with "-".'));
  }
  if (/\s/.test(trimmed)) {
    throw new Error(t('Repository URL cannot contain whitespace.'));
  }

  const lower = trimmed.toLowerCase();
  if (lower.startsWith('file:') || lower.startsWith('ext:')) {
    throw new Error(t('Only HTTPS, HTTP, and SSH Git URLs are supported.'));
  }

  // SSH scp-like form: git@host:owner/repo.git
  const scpMatch = /^git@([^:/\s]+):([^?\s#]+)$/.exec(trimmed);
  if (scpMatch !== null) {
    const host = scpMatch[1].toLowerCase();
    const repoPath = stripTrailingGit(scpMatch[2].replace(/^\/+/, ''));
    if (repoPath.length === 0 || !repoPath.includes('/') || hasUnsafePathSegments(repoPath)) {
      throw new Error(t('Invalid SSH repository path.'));
    }
    const provider = detectProviderFromHost(host);
    return {
      url: `git@${host}:${repoPath}.git`,
      host,
      provider,
      displayName: repoPath,
    };
  }

  // Full URL: https://, http://, ssh://
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error(t('Invalid Git repository URL.'));
    }
    const protocol = parsed.protocol.toLowerCase();
    if (protocol !== 'https:' && protocol !== 'http:' && protocol !== 'ssh:') {
      throw new Error(tf('Unsupported protocol "{protocol}". Use https://, http://, or ssh://.', { protocol: parsed.protocol }));
    }
    const host = parsed.host.toLowerCase();
    if (host.length === 0) {
      throw new Error(t('Repository URL is missing a host name.'));
    }
    const provider = detectProviderFromHost(parsed.hostname);
    const { repoPath, branch } = extractTreeBranch(parsed.pathname, provider);
    if (repoPath.length === 0 || !repoPath.includes('/') || hasUnsafePathSegments(repoPath)) {
      throw new Error(t('Repository URL must include owner/repository path.'));
    }
    if (protocol === 'ssh:') {
      const userPrefix = parsed.username.length > 0 ? `${parsed.username}@` : '';
      return {
        url: `ssh://${userPrefix}${host}/${repoPath}.git`,
        host: parsed.hostname.toLowerCase(),
        provider,
        branch,
        displayName: repoPath,
      };
    }
    return {
      url: `${protocol}//${host}/${repoPath}.git`,
      host: parsed.hostname.toLowerCase(),
      provider,
      branch,
      displayName: repoPath,
    };
  }

  // Shorthand: owner/repo (or group/subgroup/repo for GitLab)
  if (selectedProvider === 'custom') {
    throw new Error(t('For Custom URL, enter a full URL starting with https://, http://, or git@.'));
  }
  const cleanShorthand = stripTrailingGit(trimmed.replace(/^\/+/, ''));
  const segments = cleanShorthand.split('/').filter(s => s.length > 0);
  if (segments.length < 2 || hasUnsafePathSegments(cleanShorthand)) {
    throw new Error(tf('Enter "owner/repo" or a full {provider} URL.', { provider: PROVIDER_META[selectedProvider].label }));
  }
  if (selectedProvider !== 'gitlab' && segments.length > 2) {
    throw new Error(tf('Enter "owner/repo" or a full {provider} URL.', { provider: PROVIDER_META[selectedProvider].label }));
  }
  const host = PROVIDER_META[selectedProvider].host;
  const repoPath = segments.join('/');
  return {
    url: `https://${host}/${repoPath}.git`,
    host,
    provider: selectedProvider,
    displayName: repoPath,
  };
}

function isTrashedPath(path: string): boolean {
  const normalized = path.replace(/\\/g, '/');
  return normalized.includes('/.Trash/') || normalized.endsWith('/.Trash');
}

function loadRecentGitRepos(): RecentGitRepo[] {
  try {
    const raw = localStorage.getItem(RECENT_GIT_REPOS_KEY);
    if (raw === null) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is RecentGitRepo => (
      typeof item === 'object'
      && item !== null
      && typeof (item as RecentGitRepo).label === 'string'
      && typeof (item as RecentGitRepo).path === 'string'
      && !isTrashedPath((item as RecentGitRepo).path)
    )).slice(0, MAX_RECENT_GIT_REPOS);
  } catch {
    return [];
  }
}

function saveRecentGitRepo(entry: RecentGitRepo): void {
  try {
    if (isTrashedPath(entry.path)) return;
    const existing = loadRecentGitRepos().filter(item => item.path !== entry.path);
    const next = [entry, ...existing].slice(0, MAX_RECENT_GIT_REPOS);
    localStorage.setItem(RECENT_GIT_REPOS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

function unwrapSecretValue(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length === 0) {
    return null;
  }
  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const parsed = JSON.parse(raw) as { value?: unknown };
      if (typeof parsed.value === 'string' && parsed.value.length > 0) {
        return parsed.value;
      }
      if (parsed.value === null || parsed.value === undefined) {
        return null;
      }
    } catch {
      // treat as raw token
    }
  }
  return raw;
}

async function hasSavedTokenForHost(host: string): Promise<boolean> {
  const inv = invoke();
  if (inv !== undefined) {
    try {
      const list = await inv('git_list_tokens');
      if (Array.isArray(list)) {
        const lower = host.toLowerCase();
        if (list.some((item) => typeof item === 'object' && item !== null && (item as { host?: string }).host?.toLowerCase() === lower)) {
          return true;
        }
      }
    } catch {
      // fall through
    }
  }
  return (await readSecretToken(host)) !== null;
}

async function readSecretToken(host: string): Promise<string | null> {
  const key = `${SECRET_KEY_PREFIX}${host}`;
  try {
    const nativeSecret = (window as unknown as {
      nativeModules?: { secretStorage?: { get?: (args: { key: string }) => Promise<unknown> } };
    }).nativeModules?.secretStorage;
    if (nativeSecret?.get !== undefined) {
      const value = unwrapSecretValue(await nativeSecret.get({ key }));
      if (value !== null) {
        return value;
      }
    }
  } catch {
    // fall through
  }
  try {
    const bridge = (window as unknown as {
      webkit?: {
        messageHandlers?: {
          bridge?: { postMessage: (payload: unknown) => Promise<unknown> };
        };
      };
    }).webkit?.messageHandlers?.bridge;
    if (bridge !== undefined) {
      const value = unwrapSecretValue(await bridge.postMessage({
        moduleName: 'secretStorage',
        methodName: 'get',
        parameters: JSON.stringify({ key }),
      }));
      if (value !== null) {
        return value;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

async function writeSecretToken(host: string, token: string): Promise<void> {
  const inv = invoke();
  if (inv !== undefined) {
    try {
      const res = await inv('git_set_token', { host, token });
      if (res !== undefined) {
        return;
      }
    } catch {
      // fall through to legacy secretStorage bridge
    }
  }
  const key = `${SECRET_KEY_PREFIX}${host}`;
  try {
    const nativeSecret = (window as unknown as {
      nativeModules?: { secretStorage?: { set?: (args: { key: string; value: string }) => Promise<unknown> } };
    }).nativeModules?.secretStorage;
    if (nativeSecret?.set !== undefined) {
      await nativeSecret.set({ key, value: token });
      return;
    }
  } catch {
    // fall through
  }
  try {
    const bridge = (window as unknown as {
      webkit?: {
        messageHandlers?: {
          bridge?: { postMessage: (payload: unknown) => Promise<unknown> };
        };
      };
    }).webkit?.messageHandlers?.bridge;
    if (bridge !== undefined) {
      await bridge.postMessage({
        moduleName: 'secretStorage',
        methodName: 'set',
        parameters: JSON.stringify({ key, value: token }),
      });
    }
  } catch {
    // ignore
  }
}

export interface GitCloneModalController {
  element: HTMLElement;
  focus: () => void;
  close: () => void;
}

export function createGitCloneModal(options: GitCloneModalOptions = {}): GitCloneModalController {
  let selectedProvider: GitProviderId = 'github';
  let destinationParent = '';
  let savedHostWithToken: string | null = null;
  let busy = false;

  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop markedit-git-clone-backdrop');
  const dialog = createElement('div', 'markedit-chrome-panel markedit-chrome-modal markedit-git-clone-modal', backdrop);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', t('Open from Git Server'));

  const close = () => {
    document.removeEventListener('keydown', onKeyDown, true);
    backdrop.remove();
    options.onClose?.();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !busy) {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };
  document.addEventListener('keydown', onKeyDown, true);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop && !busy) {
      close();
    }
  });

  createElement('div', 'markedit-chrome-modal-title', dialog, t('Open from Git Server'));
  createElement(
    'div',
    'markedit-git-clone-subtitle',
    dialog,
    isIPadHost()
      ? t('Clone a Git repository over HTTPS into your local SuperMark folder (supports Commit, Pull, and Push).')
      : t('Clone a repository from GitHub, GitLab, Bitbucket, Codeberg, or any Git server.'),
  );

  // Provider pills
  const pillsRow = createElement('div', 'markedit-git-provider-pills', dialog);
  const pillButtons = new Map<GitProviderId, HTMLButtonElement>();

  const form = createElement('form', 'markedit-git-clone-form', dialog) as HTMLFormElement;

  const urlLabel = createElement('label', 'markedit-git-clone-label', form, t('Repository URL or shorthand'));
  const urlInput = createElement('input', 'markedit-chrome-input markedit-git-clone-input', urlLabel) as HTMLInputElement;
  urlInput.type = 'text';
  urlInput.autocomplete = 'off';
  urlInput.spellcheck = false;
  urlInput.placeholder = t(PROVIDER_META[selectedProvider].placeholder);

  const branchLabel = createElement('label', 'markedit-git-clone-label', form, t('Branch / Tag (optional)'));
  const branchInput = createElement('input', 'markedit-chrome-input markedit-git-clone-input', branchLabel) as HTMLInputElement;
  branchInput.type = 'text';
  branchInput.autocomplete = 'off';
  branchInput.spellcheck = false;
  branchInput.placeholder = t('Default branch (e.g. main)');

  const tokenLabel = createElement('label', 'markedit-git-clone-label', form, t('Access Token (optional, for private repos)'));
  const tokenRow = createElement('div', 'markedit-git-clone-inline-row', tokenLabel);
  const tokenInput = createElement('input', 'markedit-chrome-input markedit-git-clone-input', tokenRow) as HTMLInputElement;
  tokenInput.type = 'password';
  tokenInput.autocomplete = 'off';
  tokenInput.spellcheck = false;
  tokenInput.placeholder = t('Personal Access Token');

  const tokenToggleBtn = createElement('button', 'markedit-chrome-button', tokenRow, t('Show')) as HTMLButtonElement;
  tokenToggleBtn.type = 'button';
  tokenToggleBtn.addEventListener('click', () => {
    const showing = tokenInput.type === 'text';
    tokenInput.type = showing ? 'password' : 'text';
    tokenToggleBtn.textContent = showing ? t('Show') : t('Hide');
  });

  const rememberRow = createElement('label', 'markedit-git-clone-checkbox-row', form);
  const rememberCheckbox = createElement('input', '', rememberRow) as HTMLInputElement;
  rememberCheckbox.type = 'checkbox';
  rememberCheckbox.checked = true;
  const rememberText = createElement('span', '', rememberRow, t('Remember token in secure storage'));

  const savedTokenHint = createElement('div', 'markedit-git-clone-hint', form);
  savedTokenHint.hidden = true;

  // Destination folder
  const destLabel = createElement(
    'label',
    'markedit-git-clone-label',
    form,
    isIPadHost() ? t('Local Storage Folder') : t('Destination Folder'),
  );
  const destRow = createElement('div', 'markedit-git-clone-inline-row', destLabel);
  const destInput = createElement('input', 'markedit-chrome-input markedit-git-clone-input', destRow) as HTMLInputElement;
  destInput.type = 'text';
  destInput.readOnly = isIPadHost();
  destInput.placeholder = isIPadHost() ? 'On My iPad / SuperMark / GitRepos' : t('Choose destination folder…');

  let chooseDestBtn: HTMLButtonElement | null = null;
  if (!isIPadHost()) {
    chooseDestBtn = createElement('button', 'markedit-chrome-button', destRow, t('Choose…')) as HTMLButtonElement;
    chooseDestBtn.type = 'button';
    chooseDestBtn.addEventListener('click', () => {
      void (async () => {
        const inv = invoke();
        if (inv === undefined) return;
        const picked = await inv('pick_folder');
        if (typeof picked === 'string' && picked.length > 0) {
          destinationParent = picked;
          destInput.value = picked;
        }
      })();
    });
  }

  const errorBanner = createElement('div', 'markedit-git-modal-error', form);
  errorBanner.hidden = true;

  const statusLine = createElement('div', 'markedit-git-clone-status', form);
  statusLine.hidden = true;

  const footer = createElement('div', 'markedit-chrome-modal-actions markedit-git-clone-actions', form);
  const cancelBtn = createElement('button', 'markedit-chrome-button', footer, t('Cancel')) as HTMLButtonElement;
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', () => {
    if (!busy) close();
  });

  const submitBtn = createElement(
    'button',
    'markedit-chrome-button markedit-chrome-action-button',
    footer,
    t('Clone & Open'),
  ) as HTMLButtonElement;
  submitBtn.type = 'submit';

  const setActiveProvider = (provider: GitProviderId) => {
    selectedProvider = provider;
    for (const [id, btn] of pillButtons.entries()) {
      const active = id === provider;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    urlInput.placeholder = t(PROVIDER_META[provider].placeholder);
  };

  for (const id of ['github', 'gitlab', 'bitbucket', 'codeberg', 'custom'] as GitProviderId[]) {
    const providerLabel = id === 'custom' ? t(PROVIDER_META[id].label) : PROVIDER_META[id].label;
    const btn = createElement('button', 'markedit-git-provider-pill', pillsRow, providerLabel) as HTMLButtonElement;
    btn.type = 'button';
    btn.dataset.provider = id;
    btn.addEventListener('click', () => {
      setActiveProvider(id);
      void refreshSavedTokenHint();
    });
    pillButtons.set(id, btn);
  }
  setActiveProvider('github');

  const refreshSavedTokenHint = async () => {
    let host = PROVIDER_META[selectedProvider].host;
    try {
      const parsed = parseAndNormalizeGitRepoInput(urlInput.value, selectedProvider);
      host = parsed.host;
    } catch {
      // keep provider host hint
    }
    if (host.length === 0) {
      savedTokenHint.hidden = true;
      savedHostWithToken = null;
      rememberText.textContent = t('Remember token in secure storage');
      return;
    }
    rememberText.textContent = tf('Remember token for {host}', { host });
    const hasSaved = await hasSavedTokenForHost(host);
    if (hasSaved) {
      savedHostWithToken = host;
      savedTokenHint.textContent = tf('Saved token found for {host}. Leave blank to reuse it.', { host });
      savedTokenHint.hidden = false;
    } else {
      savedHostWithToken = null;
      savedTokenHint.hidden = true;
    }
  };

  urlInput.addEventListener('input', () => {
    const raw = urlInput.value.trim();
    if (/^https?:\/\//i.test(raw) || /^ssh:\/\//i.test(raw) || /^git@/.test(raw)) {
      try {
        const parsed = parseAndNormalizeGitRepoInput(raw, selectedProvider);
        if (parsed.provider !== selectedProvider) {
          setActiveProvider(parsed.provider);
        }
        if (parsed.branch !== undefined && branchInput.value.trim().length === 0) {
          branchInput.value = parsed.branch;
        }
      } catch {
        // ignore partial input while typing
      }
    }
    void refreshSavedTokenHint();
  });

  // Recent & locally cloned repositories section
  const recentWrap = createElement('div', 'markedit-git-clone-recents', dialog);
  recentWrap.hidden = true;
  createElement('div', 'markedit-git-clone-recents-title', recentWrap, t('Cloned & Recent Repositories'));
  const recentList = createElement('div', 'markedit-git-clone-recents-list', recentWrap);

  const renderRecents = (items: RecentGitRepo[]) => {
    recentList.innerHTML = '';
    const unique: RecentGitRepo[] = [];
    const seen = new Set<string>();
    for (const item of items) {
      if (isTrashedPath(item.path) || seen.has(item.path)) continue;
      seen.add(item.path);
      unique.push(item);
      if (unique.length >= MAX_RECENT_GIT_REPOS) break;
    }
    if (unique.length === 0) {
      recentWrap.hidden = true;
      return;
    }
    recentWrap.hidden = false;
    for (const item of unique) {
      const row = createElement('div', 'markedit-git-clone-recent-row', recentList);
      const info = createElement('div', 'markedit-git-clone-recent-info', row);
      createElement('div', 'markedit-git-clone-recent-label', info, item.label);
      createElement('div', 'markedit-git-clone-recent-path', info, item.path);
      const openBtn = createElement('button', 'markedit-chrome-button', row, t('Open')) as HTMLButtonElement;
      openBtn.type = 'button';
      openBtn.addEventListener('click', () => {
        if (busy) return;
        close();
        void options.onCloned?.(item.path, null);
      });
    }
  };

  renderRecents(loadRecentGitRepos());

  const setBusy = (next: boolean, message = '') => {
    busy = next;
    urlInput.disabled = next;
    branchInput.disabled = next;
    tokenInput.disabled = next;
    tokenToggleBtn.disabled = next;
    rememberCheckbox.disabled = next;
    if (chooseDestBtn !== null) chooseDestBtn.disabled = next;
    cancelBtn.disabled = next;
    submitBtn.disabled = next;
    if (next) {
      statusLine.textContent = message;
      statusLine.hidden = false;
    } else {
      statusLine.hidden = true;
    }
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy) return;
    errorBanner.hidden = true;

    let normalized: NormalizedGitInput;
    try {
      normalized = parseAndNormalizeGitRepoInput(urlInput.value, selectedProvider);
    } catch (err) {
      errorBanner.textContent = err instanceof Error ? err.message : String(err);
      errorBanner.hidden = false;
      return;
    }

    const inv = invoke();
    if (inv === undefined) {
      errorBanner.textContent = t('Host bridge unavailable.');
      errorBanner.hidden = false;
      return;
    }

    void (async () => {
      setBusy(true, t('Cloning repository…'));
      try {
        const typedToken = tokenInput.value.trim();
        let effectiveToken: string | null = typedToken.length > 0 ? typedToken : null;
        if (effectiveToken === null && savedHostWithToken === normalized.host) {
          effectiveToken = await readSecretToken(normalized.host);
        }

        const branchText = branchInput.value.trim();
        const effectiveBranch = branchText.length > 0 ? branchText : (normalized.branch ?? null);
        const destValue = destInput.value.trim();
        const effectiveDest = destValue.length > 0 ? destValue : (destinationParent.length > 0 ? destinationParent : null);

        const result = (await inv('git_clone_repo', {
          url: normalized.url,
          branch: effectiveBranch,
          token: effectiveToken,
          destinationParent: effectiveDest,
          provider: normalized.provider,
        })) as GitCloneResultPayload;

        if (typedToken.length > 0 && rememberCheckbox.checked) {
          await writeSecretToken(normalized.host, typedToken);
        }

        if (typeof result.path !== 'string' || result.path.length === 0) {
          throw new Error(t('Clone succeeded but no repository path was returned.'));
        }

        saveRecentGitRepo({
          label: normalized.displayName,
          url: normalized.url,
          provider: normalized.provider,
          path: result.path,
        });

        setBusy(false);
        close();
        if (options.onCloned !== undefined) {
          await options.onCloned(result.path, result.defaultFile ?? null);
        } else if (typeof result.defaultFile === 'string' && result.defaultFile.length > 0) {
          await inv('open_document', { path: result.defaultFile });
        }
      } catch (err) {
        setBusy(false);
        errorBanner.textContent = err instanceof Error ? err.message : String(err);
        errorBanner.hidden = false;
      }
    })();
  });

  // Load default destination folder, locally cloned repos & token status asynchronously
  void (async () => {
    const inv = invoke();
    if (inv !== undefined) {
      try {
        const defaultDir = await inv('git_default_clone_dir');
        if (typeof defaultDir === 'string' && defaultDir.length > 0 && destInput.value.length === 0) {
          destinationParent = defaultDir;
          destInput.value = defaultDir;
        }
      } catch {
        // leave empty
      }
      try {
        const discovered = await inv('git_list_cloned_repos');
        if (Array.isArray(discovered) && discovered.length > 0) {
          const validDiscovered = discovered.filter((item): item is RecentGitRepo => (
            typeof item === 'object'
            && item !== null
            && typeof (item as RecentGitRepo).label === 'string'
            && typeof (item as RecentGitRepo).path === 'string'
            && !isTrashedPath((item as RecentGitRepo).path)
          ));
          renderRecents([...validDiscovered, ...loadRecentGitRepos()]);
        }
      } catch {
        // optional host command
      }
    }
    await refreshSavedTokenHint();
  })();

  return {
    element: backdrop,
    focus: () => {
      urlInput.focus();
    },
    close,
  };
}

export async function openGitCloneModal(options: GitCloneModalOptions = {}): Promise<void> {
  if (document.querySelector('.markedit-git-clone-backdrop') !== null) {
    return;
  }
  if ((window as unknown as { __SUPERMARK_IPHONE__?: boolean }).__SUPERMARK_IPHONE__ === true) {
    window.chromeUI?.toggleSidebar(false);
  }
  const modal = createGitCloneModal({
    ...options,
    onCloned: options.onCloned ?? (async (path, defaultFile) => {
      const inv = invoke();
      const sidebar = await import('./sidebar');
      await sidebar.openFolder(path);
      if (typeof defaultFile === 'string' && defaultFile.length > 0 && inv !== undefined) {
        await inv('open_document', { path: defaultFile });
      }
    }),
  });
  (document.querySelector('.markedit-chrome-root') ?? document.body).appendChild(modal.element);
  modal.focus();
}
