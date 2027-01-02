import { createElement } from './utils';
import { t, tf } from './i18n';

export type GitSettingsSection = 'identity' | 'remotes' | 'tokens';

export interface GitAuthorConfigPayload {
  userName: string;
  userEmail: string;
  hasLocalName: boolean;
  hasLocalEmail: boolean;
}

export interface GitRemoteInfoPayload {
  name: string;
  url: string;
  host: string | null;
}

export interface GitTokenEntryPayload {
  host: string;
  hasToken: boolean;
  maskedPreview?: string | null;
}

export interface GitTokenVerifyPayload {
  ok: boolean;
  hasToken: boolean;
  host: string;
  login?: string | null;
  canPush?: boolean | null;
  message: string;
}

export interface GitSettingsModalOptions {
  folder: string;
  initialSection?: GitSettingsSection;
  onChanged?: () => Promise<void> | void;
  onClose?: () => void;
}

function invoke(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  return (window as unknown as {
    __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
  }).__TAURI_INTERNALS__?.invoke;
}

function isIPadHost(): boolean {
  return Boolean((window as unknown as { __SUPERMARK_IPAD__?: boolean }).__SUPERMARK_IPAD__);
}

export interface GitSettingsModalController {
  element: HTMLElement;
  close: () => void;
}

export function createGitSettingsModal(options: GitSettingsModalOptions): GitSettingsModalController {
  let activeSection: GitSettingsSection = options.initialSection ?? 'identity';
  let remotesState: GitRemoteInfoPayload[] = [];
  let tokensState: GitTokenEntryPayload[] = [];

  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop markedit-git-settings-backdrop');
  const dialog = createElement('div', 'markedit-chrome-panel markedit-chrome-modal markedit-git-settings-modal', backdrop);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', t('Git Settings'));

  const close = () => {
    document.removeEventListener('keydown', onKeyDown, true);
    backdrop.remove();
    options.onClose?.();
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

  createElement('div', 'markedit-chrome-modal-title', dialog, t('Git Settings'));

  const tabBar = createElement('div', 'markedit-git-settings-tabs', dialog);
  const tabButtons = new Map<GitSettingsSection, HTMLButtonElement>();
  const tabDefs: Array<{ id: GitSettingsSection; label: string }> = [
    { id: 'identity', label: 'Author' },
    { id: 'remotes', label: 'Remotes' },
    { id: 'tokens', label: 'Access Tokens' },
  ];

  const feedbackBanner = createElement('div', 'markedit-git-settings-feedback', dialog);
  feedbackBanner.hidden = true;

  const setFeedback = (message: string, kind: 'ok' | 'error' | 'clear') => {
    if (kind === 'clear' || message.length === 0) {
      feedbackBanner.hidden = true;
      feedbackBanner.textContent = '';
      feedbackBanner.className = 'markedit-git-settings-feedback';
      return;
    }
    feedbackBanner.hidden = false;
    feedbackBanner.textContent = message;
    feedbackBanner.className = `markedit-git-settings-feedback is-${kind}`;
  };

  const body = createElement('div', 'markedit-git-settings-body', dialog);

  // --- Section 1: Author Identity ---
  const identityPane = createElement('div', 'markedit-git-settings-pane', body);
  createElement(
    'div',
    'markedit-git-clone-subtitle',
    identityPane,
    t('Name and email recorded on Git commits in this repository.'),
  );

  const nameLabel = createElement('label', 'markedit-git-clone-label', identityPane, t('Author Name (user.name)'));
  const nameInput = createElement('input', 'markedit-chrome-input markedit-git-clone-input', nameLabel) as HTMLInputElement;
  nameInput.type = 'text';
  nameInput.placeholder = t('Your Name');

  const emailLabel = createElement('label', 'markedit-git-clone-label', identityPane, t('Author Email (user.email)'));
  const emailInput = createElement('input', 'markedit-chrome-input markedit-git-clone-input', emailLabel) as HTMLInputElement;
  emailInput.type = 'email';
  emailInput.placeholder = 'you@example.com';

  const saveDefaultRow = createElement('label', 'markedit-git-clone-checkbox-row', identityPane);
  const saveDefaultCheck = createElement('input', '', saveDefaultRow) as HTMLInputElement;
  saveDefaultCheck.type = 'checkbox';
  saveDefaultCheck.checked = isIPadHost();
  createElement(
    'span',
    '',
    saveDefaultRow,
    isIPadHost() ? t('Save as default author for all repositories') : t('Also update global Git default (~/.gitconfig)'),
  );

  const identityActions = createElement('div', 'markedit-git-settings-row-actions', identityPane);
  const saveIdentityBtn = createElement('button', 'markedit-chrome-button markedit-chrome-action-button', identityActions, t('Save Author')) as HTMLButtonElement;
  saveIdentityBtn.type = 'button';

  saveIdentityBtn.addEventListener('click', () => {
    void (async () => {
      const inv = invoke();
      if (inv === undefined) return;
      setFeedback('', 'clear');
      try {
        const saved = (await inv('git_set_config', {
          folder: options.folder,
          userName: nameInput.value.trim(),
          userEmail: emailInput.value.trim(),
          saveAsDefault: saveDefaultCheck.checked,
        })) as GitAuthorConfigPayload | undefined;
        if (saved !== undefined) {
          nameInput.value = saved.userName;
          emailInput.value = saved.userEmail;
        }
        setFeedback(t('Git author settings saved.'), 'ok');
        await options.onChanged?.();
      } catch (err) {
        setFeedback(String(err), 'error');
      }
    })();
  });

  // --- Section 2: Remotes ---
  const remotesPane = createElement('div', 'markedit-git-settings-pane', body);
  createElement(
    'div',
    'markedit-git-clone-subtitle',
    remotesPane,
    t('Connect or update remote Git servers (such as origin) for Fetch, Pull, and Push.'),
  );

  const remotesList = createElement('div', 'markedit-git-settings-list', remotesPane);

  const remoteForm = createElement('div', 'markedit-git-settings-form', remotesPane);
  const remoteNameLabel = createElement('label', 'markedit-git-clone-label', remoteForm, t('Remote Name'));
  const remoteNameInput = createElement('input', 'markedit-chrome-input markedit-git-clone-input', remoteNameLabel) as HTMLInputElement;
  remoteNameInput.type = 'text';
  remoteNameInput.value = 'origin';
  remoteNameInput.placeholder = 'origin';

  const remoteUrlLabel = createElement('label', 'markedit-git-clone-label', remoteForm, t('Remote URL'));
  const remoteUrlInput = createElement('input', 'markedit-chrome-input markedit-git-clone-input', remoteUrlLabel) as HTMLInputElement;
  remoteUrlInput.type = 'text';
  remoteUrlInput.autocomplete = 'off';
  remoteUrlInput.spellcheck = false;
  remoteUrlInput.placeholder = 'https://github.com/owner/repo.git';

  const remoteActions = createElement('div', 'markedit-git-settings-row-actions', remoteForm);
  const saveRemoteBtn = createElement('button', 'markedit-chrome-button markedit-chrome-action-button', remoteActions, t('Save Remote')) as HTMLButtonElement;
  saveRemoteBtn.type = 'button';

  const renderRemotes = () => {
    remotesList.innerHTML = '';
    if (remotesState.length === 0) {
      createElement('div', 'markedit-git-empty', remotesList, t('No remotes configured. Add "origin" below to push or pull.'));
      return;
    }
    for (const remote of remotesState) {
      const row = createElement('div', 'markedit-git-settings-item', remotesList);
      const info = createElement('div', 'markedit-git-item-labelwrap', row);
      createElement('span', 'markedit-git-item-name', info, remote.name);
      createElement('span', 'markedit-git-item-dir', info, remote.url);

      const rowBtns = createElement('div', 'markedit-git-item-actions', row);
      const editBtn = createElement('button', 'markedit-git-action', rowBtns, t('Edit')) as HTMLButtonElement;
      editBtn.type = 'button';
      editBtn.addEventListener('click', () => {
        remoteNameInput.value = remote.name;
        remoteUrlInput.value = remote.url;
        remoteUrlInput.focus();
      });

      const removeBtn = createElement('button', 'markedit-git-action markedit-git-action-danger', rowBtns, t('Remove')) as HTMLButtonElement;
      removeBtn.type = 'button';
      removeBtn.addEventListener('click', () => {
        void (async () => {
          const inv = invoke();
          if (inv === undefined) return;
          setFeedback('', 'clear');
          try {
            const next = (await inv('git_remove_remote', {
              folder: options.folder,
              name: remote.name,
            })) as GitRemoteInfoPayload[] | undefined;
            remotesState = Array.isArray(next) ? next : remotesState.filter(r => r.name !== remote.name);
            renderRemotes();
            setFeedback(tf('Removed remote "{name}".', { name: remote.name }), 'ok');
            await options.onChanged?.();
          } catch (err) {
            setFeedback(String(err), 'error');
          }
        })();
      });
    }
  };

  saveRemoteBtn.addEventListener('click', () => {
    void (async () => {
      const inv = invoke();
      if (inv === undefined) return;
      const name = remoteNameInput.value.trim();
      const url = remoteUrlInput.value.trim();
      if (name.length === 0 || url.length === 0) {
        setFeedback(t('Enter both remote name and URL.'), 'error');
        return;
      }
      setFeedback('', 'clear');
      try {
        const next = (await inv('git_set_remote', {
          folder: options.folder,
          name,
          url,
        })) as GitRemoteInfoPayload[] | undefined;
        remotesState = Array.isArray(next) ? next : remotesState;
        renderRemotes();
        const savedHost = remotesState.find(r => r.name === name)?.host;
        if (typeof savedHost === 'string' && savedHost.length > 0 && tokenHostInput.value.trim().length === 0) {
          tokenHostInput.value = savedHost;
        }
        setFeedback(tf('Saved remote "{name}".', { name }), 'ok');
        await options.onChanged?.();
      } catch (err) {
        setFeedback(String(err), 'error');
      }
    })();
  });

  // --- Section 3: Personal Access Tokens ---
  const tokensPane = createElement('div', 'markedit-git-settings-pane', body);
  createElement(
    'div',
    'markedit-git-clone-subtitle',
    tokensPane,
    t('Personal Access Tokens are stored in secure OS storage (Keychain) and used automatically for HTTPS Fetch, Pull, Push, and Clone.'),
  );

  const tokensList = createElement('div', 'markedit-git-settings-list', tokensPane);

  const tokenForm = createElement('div', 'markedit-git-settings-form', tokensPane);
  const tokenHostLabel = createElement('label', 'markedit-git-clone-label', tokenForm, t('Git Server Host'));
  const tokenHostInput = createElement('input', 'markedit-chrome-input markedit-git-clone-input', tokenHostLabel) as HTMLInputElement;
  tokenHostInput.type = 'text';
  tokenHostInput.autocomplete = 'off';
  tokenHostInput.spellcheck = false;
  tokenHostInput.placeholder = 'github.com';

  const quickHosts = createElement('div', 'markedit-git-provider-pills', tokenForm);
  for (const presetHost of ['github.com', 'gitlab.com', 'bitbucket.org', 'codeberg.org']) {
    const pill = createElement('button', 'markedit-git-provider-pill', quickHosts, presetHost) as HTMLButtonElement;
    pill.type = 'button';
    pill.addEventListener('click', () => {
      tokenHostInput.value = presetHost;
      tokenValueInput.focus();
    });
  }

  const tokenValueLabel = createElement('label', 'markedit-git-clone-label', tokenForm, t('Personal Access Token'));
  const tokenValueRow = createElement('div', 'markedit-git-clone-inline-row', tokenValueLabel);
  const tokenValueInput = createElement('input', 'markedit-chrome-input markedit-git-clone-input', tokenValueRow) as HTMLInputElement;
  tokenValueInput.type = 'password';
  tokenValueInput.autocomplete = 'off';
  tokenValueInput.spellcheck = false;
  tokenValueInput.placeholder = 'ghp_… / glpat-…';

  const showTokenBtn = createElement('button', 'markedit-chrome-button', tokenValueRow, t('Show')) as HTMLButtonElement;
  showTokenBtn.type = 'button';
  showTokenBtn.addEventListener('click', () => {
    const visible = tokenValueInput.type === 'text';
    tokenValueInput.type = visible ? 'password' : 'text';
    showTokenBtn.textContent = visible ? t('Show') : t('Hide');
  });

  const tokenActions = createElement('div', 'markedit-git-settings-row-actions', tokenForm);
  const saveTokenBtn = createElement('button', 'markedit-chrome-button markedit-chrome-action-button', tokenActions, t('Save Token')) as HTMLButtonElement;
  saveTokenBtn.type = 'button';

  const syncTokenPlaceholder = () => {
    const typedHost = tokenHostInput.value.trim().toLowerCase();
    const matched = tokensState.find(entry => entry.host.toLowerCase() === typedHost);
    if (matched !== undefined) {
      const previewText = typeof matched.maskedPreview === 'string' && matched.maskedPreview.length > 0
        ? matched.maskedPreview
        : t('Saved');
      tokenValueInput.placeholder = tf('Saved ({preview}) — enter new token to replace', { preview: previewText });
    } else {
      tokenValueInput.placeholder = 'ghp_… / github_pat_… / glpat-…';
    }
  };
  tokenHostInput.addEventListener('input', syncTokenPlaceholder);

  const runVerifyToken = async (host: string) => {
    const inv = invoke();
    if (inv === undefined) return;
    setFeedback(tf('Verifying saved token for {host}…', { host }), 'ok');
    try {
      const res = (await inv('git_verify_token', {
        host,
        folder: options.folder,
      })) as GitTokenVerifyPayload | undefined;
      if (res !== undefined && typeof res.message === 'string') {
        setFeedback(res.message, res.ok ? 'ok' : 'error');
      } else {
        setFeedback(tf('Token is saved for {host}.', { host }), 'ok');
      }
    } catch (err) {
      setFeedback(String(err), 'error');
    }
  };

  const renderTokens = () => {
    tokensList.innerHTML = '';
    if (tokensState.length === 0) {
      createElement('div', 'markedit-git-empty', tokensList, t('No saved access tokens yet.'));
      syncTokenPlaceholder();
      return;
    }
    for (const entry of tokensState) {
      const row = createElement('div', 'markedit-git-settings-item', tokensList);
      const info = createElement('div', 'markedit-git-item-labelwrap', row);
      createElement('span', 'markedit-git-item-name', info, `✓ ${entry.host}`);
      const previewLabel = typeof entry.maskedPreview === 'string' && entry.maskedPreview.length > 0
        ? tf('Saved · {preview}', { preview: entry.maskedPreview })
        : t('Token saved in secure storage');
      createElement('span', 'markedit-git-item-dir', info, previewLabel);

      const rowBtns = createElement('div', 'markedit-git-item-actions', row);
      const testBtn = createElement('button', 'markedit-git-action', rowBtns, t('Test')) as HTMLButtonElement;
      testBtn.type = 'button';
      testBtn.title = t('Verify token authentication and push access');
      testBtn.addEventListener('click', () => {
        void runVerifyToken(entry.host);
      });

      const replaceBtn = createElement('button', 'markedit-git-action', rowBtns, t('Update')) as HTMLButtonElement;
      replaceBtn.type = 'button';
      replaceBtn.addEventListener('click', () => {
        tokenHostInput.value = entry.host;
        syncTokenPlaceholder();
        tokenValueInput.focus();
      });

      const delBtn = createElement('button', 'markedit-git-action markedit-git-action-danger', rowBtns, t('Delete')) as HTMLButtonElement;
      delBtn.type = 'button';
      delBtn.addEventListener('click', () => {
        void (async () => {
          const inv = invoke();
          if (inv === undefined) return;
          setFeedback('', 'clear');
          try {
            await inv('git_delete_token', { host: entry.host });
            tokensState = tokensState.filter(item => item.host !== entry.host);
            renderTokens();
            setFeedback(tf('Deleted token for {host}.', { host: entry.host }), 'ok');
            await options.onChanged?.();
          } catch (err) {
            setFeedback(String(err), 'error');
          }
        })();
      });
    }
    syncTokenPlaceholder();
  };

  tokenValueInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      saveTokenBtn.click();
    }
  });

  saveTokenBtn.addEventListener('click', () => {
    void (async () => {
      const inv = invoke();
      if (inv === undefined) return;
      const host = tokenHostInput.value.trim();
      const token = tokenValueInput.value.trim();
      if (host.length === 0 || token.length === 0) {
        setFeedback(t('Enter both server host and Personal Access Token.'), 'error');
        return;
      }
      setFeedback('', 'clear');
      try {
        const saved = (await inv('git_set_token', { host, token })) as GitTokenEntryPayload | undefined;
        tokenValueInput.value = '';
        const reloaded = (await inv('git_list_tokens')) as GitTokenEntryPayload[] | undefined;
        if (Array.isArray(reloaded) && reloaded.length > 0) {
          tokensState = reloaded;
        } else if (saved?.hasToken === true) {
          tokensState = [
            ...tokensState.filter(t => t.host !== saved.host),
            saved,
          ].sort((a, b) => a.host.localeCompare(b.host));
        }
        renderTokens();
        setFeedback(tf('Saved Personal Access Token for {host}.', { host: saved?.host ?? host }), 'ok');
        await options.onChanged?.();
      } catch (err) {
        setFeedback(String(err), 'error');
      }
    })();
  });

  const panes: Record<GitSettingsSection, HTMLElement> = {
    identity: identityPane,
    remotes: remotesPane,
    tokens: tokensPane,
  };

  const setActiveSection = (section: GitSettingsSection) => {
    activeSection = section;
    for (const [id, btn] of tabButtons.entries()) {
      const active = id === section;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    for (const [id, pane] of Object.entries(panes) as Array<[GitSettingsSection, HTMLElement]>) {
      pane.hidden = id !== section;
    }
    setFeedback('', 'clear');
  };

  for (const def of tabDefs) {
    const btn = createElement('button', 'markedit-git-settings-tab', tabBar, t(def.label)) as HTMLButtonElement;
    btn.type = 'button';
    btn.dataset.section = def.id;
    btn.addEventListener('click', () => setActiveSection(def.id));
    tabButtons.set(def.id, btn);
  }
  setActiveSection(activeSection);

  const footer = createElement('div', 'markedit-chrome-modal-footer', dialog);
  const closeBtn = createElement('button', 'markedit-chrome-button', footer, t('Close')) as HTMLButtonElement;
  closeBtn.type = 'button';
  closeBtn.addEventListener('click', close);

  // Hydrate state from backend
  void (async () => {
    const inv = invoke();
    if (inv === undefined) return;
    try {
      const cfg = (await inv('git_get_config', { folder: options.folder })) as Partial<GitAuthorConfigPayload> | undefined;
      if (cfg !== undefined) {
        nameInput.value = cfg.userName ?? '';
        emailInput.value = cfg.userEmail ?? '';
      }
    } catch {
      // ignore if repo not ready
    }
    try {
      const remotes = (await inv('git_remotes', { folder: options.folder })) as GitRemoteInfoPayload[] | undefined;
      remotesState = Array.isArray(remotes) ? remotes : [];
      renderRemotes();
      const originHost = remotesState.find(r => r.name === 'origin')?.host ?? remotesState[0]?.host;
      if (typeof originHost === 'string' && originHost.length > 0 && tokenHostInput.value.trim().length === 0) {
        tokenHostInput.value = originHost;
      }
    } catch {
      renderRemotes();
    }
    try {
      const tokens = (await inv('git_list_tokens')) as GitTokenEntryPayload[] | undefined;
      tokensState = Array.isArray(tokens) ? tokens : [];
      renderTokens();
    } catch {
      renderTokens();
    }
  })();

  return {
    element: backdrop,
    close,
  };
}

export function openGitSettingsModal(options: GitSettingsModalOptions): void {
  const existing = document.querySelector('.markedit-git-settings-backdrop');
  if (existing !== null) {
    existing.remove();
  }
  const modal = createGitSettingsModal(options);
  document.body.appendChild(modal.element);
}
