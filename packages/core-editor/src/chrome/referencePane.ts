import { getDocumentPath, resolvePreviewImages } from '../common/documentPath';
import { renderMarkdownAsync } from '../modules/markdown-renderer';
import { createElement } from './utils';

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
  path: string | null;
  showSource: boolean;
} = {
  pane: null,
  body: null,
  select: null,
  modeBtn: null,
  path: null,
  showSource: false,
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

async function renderReferenceContent(): Promise<void> {
  const body = referenceState.body;
  if (body === null) {
    return;
  }
  if (referenceState.path === null) {
    body.innerHTML = '<div class="markedit-reference-empty">Choose a note from the dropdown or right-click a file in Explorer → Open as Reference Note.</div>';
    return;
  }

  const text = await readLocalFileText(referenceState.path);
  if (text === null) {
    body.innerHTML = '<div class="markedit-reference-empty">Unable to read the selected reference file.</div>';
    return;
  }

  if (referenceState.showSource) {
    body.innerHTML = '';
    const pre = createElement('pre', 'markedit-reference-source', body, text);
    pre.tabIndex = -1;
    return;
  }

  const html = await renderMarkdownAsync(text);
  body.innerHTML = `<div class="markedit-preview-body markedit-reference-rendered">${html}</div>`;
  resolvePreviewImages(body);
}

async function populateFileSelector(): Promise<void> {
  const select = referenceState.select;
  if (select === null) {
    return;
  }
  const inv = invoke();
  const folder = currentFolderPath();
  select.innerHTML = '';

  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = folder === null ? 'Select note…' : 'Choose reference note…';
  select.appendChild(placeholder);

  if (inv !== undefined && folder !== null) {
    try {
      const files = await inv('workspace_file_index', { folder }) as WorkspaceFileItem[];
      for (const file of files) {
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
  pane.setAttribute('aria-label', 'Reference Note');

  const header = createElement('div', 'markedit-reference-header', pane);
  const select = createElement('select', 'markedit-chrome-select markedit-reference-select', header) as HTMLSelectElement;
  select.addEventListener('change', () => {
    referenceState.path = select.value !== '' ? select.value : null;
    void renderReferenceContent();
  });

  const modeBtn = createElement('button', 'markedit-chrome-button', header, 'Source') as HTMLButtonElement;
  modeBtn.type = 'button';
  modeBtn.title = 'Toggle Rendered / Source';
  modeBtn.addEventListener('click', () => {
    referenceState.showSource = !referenceState.showSource;
    modeBtn.textContent = referenceState.showSource ? 'Preview' : 'Source';
    void renderReferenceContent();
  });

  const openBtn = createElement('button', 'markedit-chrome-button', header, 'Edit') as HTMLButtonElement;
  openBtn.type = 'button';
  openBtn.title = 'Open Reference Note in Editor';
  openBtn.addEventListener('click', () => {
    if (referenceState.path !== null) {
      void invoke()?.('open_document', { path: referenceState.path });
    }
  });

  const closeBtn = createElement('button', 'markedit-chrome-close-button', header, '✕') as HTMLButtonElement;
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close Reference Note');
  closeBtn.addEventListener('click', () => closeReferencePane());

  const body = createElement('div', 'markedit-reference-body', pane);

  referenceState.pane = pane;
  referenceState.select = select;
  referenceState.modeBtn = modeBtn;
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

export function closeReferencePane(): void {
  if (referenceState.pane !== null) {
    referenceState.pane.remove();
    referenceState.pane = null;
    referenceState.body = null;
    referenceState.select = null;
    referenceState.modeBtn = null;
  }
}

export function toggleReferencePane(): void {
  if (isReferencePaneOpen()) {
    closeReferencePane();
  } else {
    void openReferencePane();
  }
}
