import { createElement } from './utils';
import { tryGetEditor } from '../common/utils';
import { getDocumentPath, onDocumentPathChange } from '../common/documentPath';
import { previewCodeLanguageForPath } from '../common/documentKind';

export interface DocumentStatusMeta {
  encoding?: string;
  lineEndings?: string;
}

const STATUS_BAR_ID = 'markedit-status-bar';
const MAX_WORD_COUNT_CHARS = 500_000;
const LINE_ENDING_CYCLE = ['CRLF', 'LF', 'CR'] as const;

const currentMeta: Required<DocumentStatusMeta> = {
  encoding: 'UTF-8',
  lineEndings: 'CRLF',
};

let statusBarEl: HTMLElement | null = null;
let languageItem: HTMLSpanElement | null = null;
let cursorButton: HTMLButtonElement | null = null;
let lineEndingButton: HTMLButtonElement | null = null;
let encodingItem: HTMLSpanElement | null = null;
let wordCountButton: HTMLButtonElement | null = null;
let listenersAttached = false;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;

function invokeHost(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  return (window as unknown as { __TAURI_INTERNALS__?: { invoke?: (c: string, a?: Record<string, unknown>) => Promise<unknown> } }).__TAURI_INTERNALS__?.invoke;
}

function countWordsQuick(text: string): number {
  if (text.length === 0) {
    return 0;
  }
  const cjkRegex = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
  const cjkCount = text.match(cjkRegex)?.length ?? 0;
  const nonCjk = text.replace(cjkRegex, ' ').trim();
  const wsWords = nonCjk.length === 0 ? 0 : nonCjk.split(/\s+/).length;
  return wsWords + cjkCount;
}

export function setStatusBarDocumentMeta(meta: DocumentStatusMeta): void {
  if (typeof meta.encoding === 'string' && meta.encoding.trim().length > 0) {
    currentMeta.encoding = meta.encoding.trim();
  }
  if (typeof meta.lineEndings === 'string' && meta.lineEndings.trim().length > 0) {
    currentMeta.lineEndings = meta.lineEndings.trim().toUpperCase();
  }
  updateStatusBar();
}

export function getStatusBarDocumentMeta(): Required<DocumentStatusMeta> {
  return { ...currentMeta };
}

export function updateStatusBar(): void {
  if (statusBarEl?.isConnected !== true) {
    return;
  }

  const editor = tryGetEditor();
  if (editor !== null && cursorButton !== null && wordCountButton !== null) {
    const state = editor.state;
    const selection = state.selection.main;
    const line = state.doc.lineAt(selection.head);
    const column = selection.head - line.from + 1;
    const selectedLength = selection.to - selection.from;

    cursorButton.textContent = selectedLength > 0
      ? `Ln ${line.number}, Col ${column} (${selectedLength} selected)`
      : `Ln ${line.number}, Col ${column}`;

    const docLength = state.doc.length;
    if (selectedLength > 0 && selectedLength <= MAX_WORD_COUNT_CHARS) {
      const words = countWordsQuick(state.sliceDoc(selection.from, selection.to));
      wordCountButton.textContent = `${words} ${words === 1 ? 'word' : 'words'} selected`;
    } else if (docLength <= MAX_WORD_COUNT_CHARS) {
      const words = countWordsQuick(state.doc.toString());
      wordCountButton.textContent = `${words} ${words === 1 ? 'word' : 'words'}`;
    } else {
      wordCountButton.textContent = `${docLength.toLocaleString()} chars`;
    }
  }

  if (lineEndingButton !== null) {
    lineEndingButton.textContent = currentMeta.lineEndings;
    lineEndingButton.title = `Select End of Line Sequence (${currentMeta.lineEndings})`;
  }
  if (encodingItem !== null) {
    encodingItem.textContent = currentMeta.encoding;
    encodingItem.title = `Encoding: ${currentMeta.encoding}`;
  }
  if (languageItem !== null) {
    const codeLang = previewCodeLanguageForPath(getDocumentPath());
    languageItem.textContent = codeLang ?? 'Markdown';
  }
}

function scheduleStatusBarRefresh(): void {
  if (refreshTimer !== undefined) {
    clearTimeout(refreshTimer);
  }
  refreshTimer = setTimeout(() => {
    refreshTimer = undefined;
    updateStatusBar();
  }, 50);
}

async function cycleLineEndings(): Promise<void> {
  const index = LINE_ENDING_CYCLE.indexOf(currentMeta.lineEndings as typeof LINE_ENDING_CYCLE[number]);
  const next = LINE_ENDING_CYCLE[(index + 1) % LINE_ENDING_CYCLE.length];
  const invoke = invokeHost();
  if (typeof invoke === 'function') {
    try {
      const reply = await invoke('set_document_line_endings', { lineEndings: next }) as DocumentStatusMeta | undefined;
      if (reply !== undefined) {
        setStatusBarDocumentMeta(reply);
        return;
      }
    } catch (error) {
      console.error('[MarkEdit] Failed to update line endings:', error);
    }
  }
  setStatusBarDocumentMeta({ lineEndings: next });
}

export async function refreshStatusBarMetaFromHost(): Promise<void> {
  const invoke = invokeHost();
  if (typeof invoke !== 'function') {
    return;
  }
  try {
    const reply = await invoke('document_meta') as DocumentStatusMeta | undefined;
    if (reply !== undefined) {
      setStatusBarDocumentMeta(reply);
    }
  } catch {
    // Ignore when command isn't registered in non-desktop test environments.
  }
}

export function initStatusBar(container?: HTMLElement | null): HTMLElement {
  const host = container
    ?? document.getElementById('markedit-workspace-column')
    ?? document.body;

  const existing = document.getElementById(STATUS_BAR_ID);
  if (existing !== null) {
    statusBarEl = existing;
    if (existing.parentElement !== host) {
      host.appendChild(existing);
    }
    updateStatusBar();
    return existing;
  }

  const bar = createElement('footer', 'markedit-status-bar');
  bar.id = STATUS_BAR_ID;
  bar.setAttribute('aria-label', 'Editor Status Bar');

  const left = createElement('div', 'markedit-status-bar-left', bar);
  languageItem = createElement('span', 'markedit-status-bar-item', left, 'Markdown');

  const right = createElement('div', 'markedit-status-bar-right', bar);

  cursorButton = createElement('button', 'markedit-status-bar-button', right, 'Ln 1, Col 1');
  cursorButton.type = 'button';
  cursorButton.title = 'Go to Line/Column';
  cursorButton.addEventListener('click', () => {
    window.chromeUI?.openGotoLine();
  });

  lineEndingButton = createElement('button', 'markedit-status-bar-button', right, currentMeta.lineEndings);
  lineEndingButton.type = 'button';
  lineEndingButton.title = `Select End of Line Sequence (${currentMeta.lineEndings})`;
  lineEndingButton.addEventListener('click', () => {
    void cycleLineEndings();
  });

  encodingItem = createElement('span', 'markedit-status-bar-item', right, currentMeta.encoding);
  encodingItem.title = `Encoding: ${currentMeta.encoding}`;

  wordCountButton = createElement('button', 'markedit-status-bar-button', right, '0 words');
  wordCountButton.type = 'button';
  wordCountButton.title = 'Toggle Document Statistics';
  wordCountButton.addEventListener('click', () => {
    window.chromeUI?.toggleStatistics();
  });

  statusBarEl = bar;
  host.appendChild(bar);

  if (!listenersAttached) {
    listenersAttached = true;
    window.addEventListener('markedit-selection-change', scheduleStatusBarRefresh);
    window.addEventListener('markedit-editor-reset', () => updateStatusBar());
    onDocumentPathChange(() => updateStatusBar());
  }

  updateStatusBar();
  void refreshStatusBarMetaFromHost();
  return bar;
}
