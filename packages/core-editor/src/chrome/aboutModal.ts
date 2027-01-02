import { createButton, createElement, setupModalTitleBar } from './utils';
import { t, tf } from './i18n';

export interface AboutModalOptions {
  version?: string;
  author?: string;
}

export interface LicensesModalOptions {
  version?: string;
  licensesText?: string;
}

export interface ModalController {
  readonly element: HTMLElement;
  close(): void;
  focus(): void;
}

interface AppLicenseInfoPayload {
  version?: string;
  author?: string;
  licensesText?: string;
}

const DEFAULT_FALLBACK_LICENSES = [
  'MIT License',
  '',
  'Copyright (c) 2026 firegong',
  '',
  'SuperMark-Edit is built on top of MarkEdit (MIT License, Copyright (c) 2023 MarkEdit.app / cyanzhong and contributors).',
  '',
  'Bundled fonts:',
  '- Pretendard (OFL-1.1, Copyright (c) 2021 Kil Hyung-jin)',
  '- D2Coding (OFL-1.1, Copyright (c) 2016-2024 NAVER Corp.)',
].join('\n');

function invokeTauri(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  return (window as unknown as {
    __TAURI_INTERNALS__?: {
      invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
    };
  }).__TAURI_INTERNALS__?.invoke;
}

async function fetchAppLicenseInfo(): Promise<AppLicenseInfoPayload | null> {
  const invoke = invokeTauri();
  if (invoke === undefined) {
    return null;
  }
  try {
    const raw = await invoke('get_app_license_info');
    if (typeof raw === 'object' && raw !== null) {
      return raw as AppLicenseInfoPayload;
    }
  } catch {
    // Ignore when running outside Tauri or older host builds.
  }
  return null;
}

/**
 * Displays the custom About SuperMark-Edit modal featuring the Disney-style author illustration
 * with `firegong` attribution underneath.
 */
export function createAboutModal(
  options: AboutModalOptions = {},
  onClose: () => void,
): ModalController {
  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop markedit-about-backdrop');
  const dialog = createElement('div', 'markedit-chrome-panel markedit-chrome-modal-dialog markedit-about-dialog', backdrop);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', t('About SuperMark-Edit'));

  const header = createElement('div', 'markedit-chrome-modal-header', dialog);
  const aboutTitleEl = createElement('h2', 'markedit-chrome-modal-title', header, t('About SuperMark-Edit'));

  const body = createElement('div', 'markedit-about-body', dialog);

  const appMeta = createElement('div', 'markedit-about-meta', body);
  createElement('div', 'markedit-about-app-name', appMeta, 'SuperMark-Edit');
  const versionBadge = createElement(
    'span',
    'markedit-about-version',
    appMeta,
    options.version !== undefined && options.version.trim().length > 0 ? `v${options.version.trim()}` : 'v1.0.1',
  );
  const descEl = createElement(
    'p',
    'markedit-about-desc',
    body,
    t('Fast, lightweight Markdown editor powered by Tauri v2 (Rust) and CodeMirror 6 CoreEditor.'),
  );

  const figure = createElement('figure', 'markedit-about-figure', body);
  const imgWrap = createElement('div', 'markedit-about-art-frame', figure);
  const img = createElement('img', 'markedit-about-art', imgWrap) as HTMLImageElement;
  img.src = 'assets/about-author.jpg';
  img.alt = tf('{author} illustration', { author: options.author ?? 'firegong' });
  img.decoding = 'async';
  img.addEventListener('error', () => {
    imgWrap.hidden = true;
  });

  const authorCaption = createElement('figcaption', 'markedit-about-author', figure);
  const createdByEl = createElement('span', 'markedit-about-author-label', authorCaption, t('Created by'));
  const authorName = createElement(
    'span',
    'markedit-about-author-name',
    authorCaption,
    options.author ?? 'firegong',
  );

  const footer = createElement('div', 'markedit-about-footer', dialog);
  const licensesBtn = createButton(t('Licenses...'), () => {
    close();
    window.chromeUI?.openLicenses({
      version: versionBadge.textContent.replace(/^v/, ''),
    });
  }, 'markedit-chrome-button');
  const okBtn = createButton(t('OK'), () => close(), 'markedit-chrome-button is-primary');
  footer.append(licensesBtn, okBtn);

  const onLangChange = () => {
    dialog.setAttribute('aria-label', t('About SuperMark-Edit'));
    aboutTitleEl.textContent = t('About SuperMark-Edit');
    descEl.textContent = t('Fast, lightweight Markdown editor powered by Tauri v2 (Rust) and CodeMirror 6 CoreEditor.');
    img.alt = tf('{author} illustration', { author: authorName.textContent.trim() || 'firegong' });
    createdByEl.textContent = t('Created by');
    licensesBtn.textContent = t('Licenses...');
    okBtn.textContent = t('OK');
  };
  window.addEventListener('markedit-language-changed', onLangChange);

  const close = () => {
    window.removeEventListener('markedit-language-changed', onLangChange);
    backdrop.remove();
    onClose();
  };

  backdrop.addEventListener('click', event => {
    if (event.target === backdrop) {
      close();
    }
  });
  setupModalTitleBar(header, aboutTitleEl, close);

  if (options.version === undefined || options.version.trim().length === 0) {
    void (async () => {
      const info = await fetchAppLicenseInfo();
      if (!backdrop.isConnected || info === null) {
        return;
      }
      if (typeof info.version === 'string' && info.version.trim().length > 0) {
        versionBadge.textContent = `v${info.version.trim()}`;
      }
      if (typeof info.author === 'string' && info.author.trim().length > 0) {
        authorName.textContent = info.author.trim();
      }
    })();
  }

  return {
    element: backdrop,
    close,
    focus: () => okBtn.focus(),
  };
}

/**
 * Displays SuperMark's MIT license and bundled third-party package attributions (opened from Help → Licenses...).
 */
export function createLicensesModal(
  options: LicensesModalOptions = {},
  onClose: () => void,
): ModalController {
  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop markedit-licenses-backdrop');
  const dialog = createElement('div', 'markedit-chrome-panel markedit-chrome-modal-dialog markedit-licenses-dialog', backdrop);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', t('Open Source Licenses'));

  let activeVersion = options.version !== undefined && options.version.trim().length > 0
    ? options.version.trim()
    : '';
  const formatLicensesTitle = () => (
    activeVersion.length > 0
      ? tf('Open Source Licenses — SuperMark-Edit v{version}', { version: activeVersion })
      : t('Open Source Licenses')
  );

  const header = createElement('div', 'markedit-chrome-modal-header', dialog);
  const titleEl = createElement(
    'h2',
    'markedit-chrome-modal-title',
    header,
    formatLicensesTitle(),
  );

  const content = createElement('div', 'markedit-licenses-body', dialog);
  const pre = createElement(
    'pre',
    'markedit-licenses-pre',
    content,
    options.licensesText !== undefined && options.licensesText.trim().length > 0
      ? options.licensesText
      : DEFAULT_FALLBACK_LICENSES,
  );

  const footer = createElement('div', 'markedit-about-footer', dialog);
  const okBtn = createButton(t('Close'), () => close(), 'markedit-chrome-button is-primary');
  footer.appendChild(okBtn);

  const onLangChange = () => {
    dialog.setAttribute('aria-label', t('Open Source Licenses'));
    titleEl.textContent = formatLicensesTitle();
    okBtn.textContent = t('Close');
  };
  window.addEventListener('markedit-language-changed', onLangChange);

  const close = () => {
    window.removeEventListener('markedit-language-changed', onLangChange);
    backdrop.remove();
    onClose();
  };

  backdrop.addEventListener('click', event => {
    if (event.target === backdrop) {
      close();
    }
  });
  setupModalTitleBar(header, titleEl, close);

  if (options.licensesText === undefined || options.licensesText.trim().length === 0) {
    void (async () => {
      const info = await fetchAppLicenseInfo();
      if (!backdrop.isConnected || info === null) {
        return;
      }
      if (typeof info.version === 'string' && info.version.trim().length > 0) {
        activeVersion = info.version.trim();
        titleEl.textContent = formatLicensesTitle();
      }
      if (typeof info.licensesText === 'string' && info.licensesText.trim().length > 0) {
        pre.textContent = info.licensesText;
      }
    })();
  }

  return {
    element: backdrop,
    close,
    focus: () => okBtn.focus(),
  };
}
