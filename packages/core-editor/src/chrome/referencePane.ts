import { getDocumentPath, resolvePreviewImages } from '../common/documentPath';
import { tryGetEditor } from '../common/utils';
import { renderMarkdownAsync } from '../modules/markdown-renderer';
import { createElement } from './utils';
import { t } from './i18n';

interface InvokeFn {
  (cmd: string, args?: Record<string, unknown>): Promise<unknown>;
}

interface WorkspaceFileItem {
  path: string;
  relativePath: string;
  name: string;
}

const referenceState: {
  pane: HTMLElement | null;
  body: HTMLElement | null;
  select: HTMLSelectElement | null;
  modeBtn: HTMLButtonElement | null;
  saveBtn: HTMLButtonElement | null;
  syncBtn: HTMLButtonElement | null;
  path: string | null;
  showSource: boolean;
  editMode: boolean;
  syncScroll: boolean;
  originalText: string;
  draftText: string;
  textarea: HTMLTextAreaElement | null;
  allFiles: WorkspaceFileItem[];
  scrollSyncLock: boolean;
  unbindScroll: (() => void) | null;
} = {
  pane: null,
  body: null,
  select: null,
  modeBtn: null,
  saveBtn: null,
  syncBtn: null,
  path: null,
  showSource: false,
  editMode: false,
  syncScroll: false,
  originalText: '',
  draftText: '',
  textarea: null,
  allFiles: [],
  scrollSyncLock: false,
  unbindScroll: null,
};

function invoke(): InvokeFn | undefined {
  return (window as unknown as { __TAURI_INTERNALS__?: { invoke?: InvokeFn } }).__TAURI_INTERNALS__?.invoke;
}

function currentFolderPath(): string | null {
  return (window as unknown as { __markeditCurrentFolderPath?: string | null }).__markeditCurrentFolderPath ?? null;
}

async function readLocalFileText(path: string): Promise<string | null> {
  const api = (window as unknown as {
    nativeModules?: { api?: { getFileContent?: (args: { path: string }) => Promise<string | null | undefined> } };
  }).nativeModules?.api;
  if (typeof api?.getFileContent === 'function') {
    const res = await api.getFileContent({ path });
    return typeof res === 'string' ? res : null;
  }
  const inv = invoke();
  if (typeof inv === 'function') {
    try {
      const res = await inv('read_tab_file', { path }) as { text?: unknown } | null;
      return typeof res?.text === 'string' ? res.text : null;
    } catch {
      return null;
    }
  }
  return null;
}

function updateSaveBtn(): void {
  const btn = referenceState.saveBtn;
  if (btn === null) {
    return;
  }
  const dirty = referenceState.editMode && referenceState.draftText !== referenceState.originalText;
  btn.hidden = !referenceState.editMode;
  btn.disabled = !dirty;
  btn.textContent = dirty ? t('Save •') : t('Saved');
}

async function saveDualFile(): Promise<void> {
  if (!referenceState.editMode || referenceState.path === null || referenceState.draftText === referenceState.originalText) {
    return;
  }
  const inv = invoke();
  if (inv !== undefined) {
    try {
      await inv('write_file_text', { path: referenceState.path, text: referenceState.draftText });
      referenceState.originalText = referenceState.draftText;
    } catch {
      // ignore outside desktop host
    }
  }
  updateSaveBtn();
}

function attachScrollSync(): void {
  referenceState.unbindScroll?.();
  referenceState.unbindScroll = null;
  if (!referenceState.syncScroll) {
    return;
  }
  const primary = tryGetEditor()?.scrollDOM ?? null;
  const secondary = referenceState.editMode ? referenceState.textarea : referenceState.body;
  if (primary === null || secondary === null) {
    return;
  }
  const syncRatio = (source: HTMLElement, target: HTMLElement) => {
    if (referenceState.scrollSyncLock) {
      return;
    }
    const maxSrc = Math.max(1, source.scrollHeight - source.clientHeight);
    const maxDst = Math.max(0, target.scrollHeight - target.clientHeight);
    const ratio = Math.min(1, Math.max(0, source.scrollTop / maxSrc));
    referenceState.scrollSyncLock = true;
    target.scrollTop = ratio * maxDst;
    requestAnimationFrame(() => {
      referenceState.scrollSyncLock = false;
    });
  };
  const onPrimary = () => syncRatio(primary, secondary);
  const onSecondary = () => syncRatio(secondary, primary);
  primary.addEventListener('scroll', onPrimary, { passive: true });
  secondary.addEventListener('scroll', onSecondary, { passive: true });
  referenceState.unbindScroll = () => {
    primary.removeEventListener('scroll', onPrimary);
    secondary.removeEventListener('scroll', onSecondary);
  };
}

function findCounterpartFile(): string | null {
  const active = getDocumentPath();
  if (active === null || referenceState.allFiles.length === 0) {
    return null;
  }
  const normActive = active.replace(/\\/g, '/');
  const activeName = normActive.split('/').pop() ?? '';
  if (activeName === '') {
    return null;
  }
  const matches = referenceState.allFiles.filter(f => {
    const fNorm = f.path.replace(/\\/g, '/');
    return fNorm !== normActive && (f.name === activeName || fNorm.endsWith(`/${activeName}`));
  });
  if (matches.length === 0) {
    return null;
  }
  if (/\/KR\//i.test(normActive)) {
    return matches.find(m => /\/EN\//i.test(m.path.replace(/\\/g, '/')))?.path ?? matches[0].path;
  }
  if (/\/EN\//i.test(normActive)) {
    return matches.find(m => /\/KR\//i.test(m.path.replace(/\\/g, '/')))?.path ?? matches[0].path;
  }
  return matches[0].path;
}

async function renderReferenceContent(): Promise<void> {
  const body = referenceState.body;
  if (body === null) {
    return;
  }
  referenceState.textarea = null;
  body.classList.remove('is-dual-edit');
  if (referenceState.path === null) {
    body.innerHTML = `<div class="markedit-reference-empty">${t('Choose a note from the dropdown or right-click a file in Explorer → Open as Reference Note.')}</div>`;
    updateSaveBtn();
    attachScrollSync();
    return;
  }

  const text = await readLocalFileText(referenceState.path);
  if (text === null) {
    body.innerHTML = `<div class="markedit-reference-empty">${t('Unable to read the selected reference file.')}</div>`;
    updateSaveBtn();
    attachScrollSync();
    return;
  }

  referenceState.originalText = text;
  referenceState.draftText = text;

  if (__ENABLE_MANUSCRIPT_COMPILE__ && referenceState.editMode) {
    body.classList.add('is-dual-edit');
    body.innerHTML = '';
    const ta = createElement('textarea', 'markedit-dual-editor', body);
    ta.value = text;
    ta.addEventListener('input', () => {
      referenceState.draftText = ta.value;
      updateSaveBtn();
    });
    ta.addEventListener('keydown', ev => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 's') {
        ev.preventDefault();
        void saveDualFile();
      }
    });
    referenceState.textarea = ta;
    updateSaveBtn();
    attachScrollSync();
    return;
  }

  if (referenceState.showSource) {
    body.innerHTML = '';
    const pre = createElement('pre', 'markedit-reference-source', body, text);
    pre.tabIndex = -1;
    updateSaveBtn();
    attachScrollSync();
    return;
  }

  const html = await renderMarkdownAsync(text);
  body.innerHTML = `<div class="markedit-preview-body markedit-reference-rendered">${html}</div>`;
  resolvePreviewImages(body);
  updateSaveBtn();
  attachScrollSync();
}

async function populateFileSelector(): Promise<void> {
  const select = referenceState.select;
  if (select === null) {
    return;
  }
  const inv = invoke();
  const folder = currentFolderPath();
  select.innerHTML = '';
  referenceState.allFiles = [];

  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = folder === null ? t('Select note…') : t('Choose reference note…');
  select.appendChild(placeholder);

  if (inv !== undefined && folder !== null) {
    try {
      const files = await inv('workspace_file_index', { folder }) as WorkspaceFileItem[];
      referenceState.allFiles = Array.isArray(files) ? files : [];
      for (const file of referenceState.allFiles) {
        const opt = document.createElement('option');
        opt.value = file.path;
        opt.textContent = file.relativePath || file.name;
        select.appendChild(opt);
      }
    } catch {
      // Ignore outside desktop runtime
    }
  }

  if (referenceState.path !== null) {
    if (!Array.from(select.options).some(o => o.value === referenceState.path)) {
      const opt = document.createElement('option');
      opt.value = referenceState.path;
      opt.textContent = referenceState.path.split(/[\\/]/).pop() ?? referenceState.path;
      select.appendChild(opt);
    }
    select.value = referenceState.path;
  }
}

function ensurePane(): HTMLElement {
  if (referenceState.pane?.isConnected === true) {
    return referenceState.pane;
  }

  const pane = createElement('aside', 'markedit-reference-pane');
  pane.setAttribute('aria-label', t('Reference Note'));

  const header = createElement('div', 'markedit-reference-header', pane);
  const select = createElement('select', 'markedit-chrome-select markedit-reference-select', header);
  select.addEventListener('change', () => {
    referenceState.path = select.value !== '' ? select.value : null;
    void renderReferenceContent();
  });

  const modeBtn = createElement('button', 'markedit-chrome-button', header, t('Source'));
  modeBtn.type = 'button';
  modeBtn.title = t('Toggle Rendered / Source');
  modeBtn.addEventListener('click', () => {
    if (__ENABLE_MANUSCRIPT_COMPILE__) {
      if (!referenceState.showSource && !referenceState.editMode) {
        referenceState.showSource = true;
        referenceState.editMode = false;
        modeBtn.textContent = t('Dual Edit');
      } else if (referenceState.showSource) {
        referenceState.showSource = false;
        referenceState.editMode = true;
        modeBtn.textContent = t('Preview');
      } else {
        referenceState.showSource = false;
        referenceState.editMode = false;
        modeBtn.textContent = t('Source');
      }
    } else {
      referenceState.showSource = !referenceState.showSource;
      modeBtn.textContent = referenceState.showSource ? t('Preview') : t('Source');
    }
    void renderReferenceContent();
  });

  let saveBtn: HTMLButtonElement | null = null;
  let syncBtn: HTMLButtonElement | null = null;
  if (__ENABLE_MANUSCRIPT_COMPILE__) {
    const pairBtn = createElement('button', 'markedit-chrome-button', header, t('Pair'));
    pairBtn.type = 'button';
    pairBtn.title = t('Auto-match KR/EN counterpart file');
    pairBtn.addEventListener('click', () => {
      const matched = findCounterpartFile();
      if (matched !== null) {
        referenceState.path = matched;
        select.value = matched;
        void renderReferenceContent();
      }
    });

    syncBtn = createElement('button', 'markedit-chrome-button', header, t('Sync: Off'));
    syncBtn.type = 'button';
    syncBtn.title = t('Synchronize scroll position with primary editor');
    syncBtn.addEventListener('click', () => {
      referenceState.syncScroll = !referenceState.syncScroll;
      if (syncBtn !== null) {
        syncBtn.textContent = referenceState.syncScroll ? t('Sync: On') : t('Sync: Off');
      }
      attachScrollSync();
    });

    saveBtn = createElement('button', 'markedit-chrome-button', header, t('Saved'));
    saveBtn.type = 'button';
    saveBtn.hidden = true;
    saveBtn.addEventListener('click', () => {
      void saveDualFile();
    });
  }

  const openBtn = createElement('button', 'markedit-chrome-button', header, t('Tab'));
  openBtn.type = 'button';
  openBtn.title = t('Open Reference Note in Primary Editor');
  openBtn.addEventListener('click', () => {
    if (referenceState.path !== null) {
      void invoke()?.('open_document', { path: referenceState.path });
    }
  });

  const closeBtn = createElement('button', 'markedit-chrome-close-button', header, '✕');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', t('Close Reference Note'));
  closeBtn.addEventListener('click', () => closeReferencePane());

  const body = createElement('div', 'markedit-reference-body', pane);

  referenceState.pane = pane;
  referenceState.select = select;
  referenceState.modeBtn = modeBtn;
  referenceState.saveBtn = saveBtn;
  referenceState.syncBtn = syncBtn;
  referenceState.body = body;

  const mainArea = document.getElementById('markedit-main-area');
  if (mainArea !== null) {
    mainArea.appendChild(pane);
  } else {
    document.body.appendChild(pane);
  }

  return pane;
}

export function isReferencePaneOpen(): boolean {
  return referenceState.pane?.isConnected === true && referenceState.pane.style.display !== 'none';
}

export async function openReferencePane(filePath?: string): Promise<void> {
  // Reference pane sits side-by-side with the editor; exit full Preview if active.
  if (window.chromeUI?.getMarkdownPreviewMode() === 'preview') {
    window.chromeUI.setMarkdownPreviewMode('editor');
  }
  const pane = ensurePane();
  pane.style.display = 'flex';
  if (filePath !== undefined) {
    referenceState.path = filePath;
  } else if (referenceState.path === null) {
    const active = getDocumentPath();
    if (active !== null) {
      referenceState.path = active;
    }
  }
  await populateFileSelector();
  await renderReferenceContent();
}

export async function openDualEditorPane(filePath?: string): Promise<void> {
  referenceState.editMode = true;
  referenceState.showSource = false;
  await openReferencePane(filePath);
  if (referenceState.modeBtn !== null) {
    referenceState.modeBtn.textContent = t('Preview');
  }
  if (filePath === undefined && referenceState.path === getDocumentPath()) {
    const pair = findCounterpartFile();
    if (pair !== null) {
      referenceState.path = pair;
      if (referenceState.select !== null) {
        referenceState.select.value = pair;
      }
      await renderReferenceContent();
    }
  }
}

export function closeReferencePane(): void {
  referenceState.unbindScroll?.();
  referenceState.unbindScroll = null;
  if (referenceState.pane !== null) {
    referenceState.pane.remove();
    referenceState.pane = null;
    referenceState.body = null;
    referenceState.select = null;
    referenceState.modeBtn = null;
    referenceState.saveBtn = null;
    referenceState.syncBtn = null;
    referenceState.textarea = null;
  }
}

export function toggleReferencePane(): void {
  if (isReferencePaneOpen()) {
    closeReferencePane();
  } else {
    void openReferencePane();
  }
}
