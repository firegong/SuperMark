import { createElement } from './utils';
import { t, tf } from './i18n';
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
const WORD_TARGETS_STORAGE_KEY = 'markedit-word-targets';
const DEFAULT_WORDS_PER_MINUTE = 225;

const currentMeta: Required<DocumentStatusMeta> = {
  encoding: 'UTF-8',
  lineEndings: 'CRLF',
};

let statusBarEl: HTMLElement | null = null;
let languageItem: HTMLSpanElement | null = null;
let gitBranchButton: HTMLButtonElement | null = null;
let cursorButton: HTMLButtonElement | null = null;
let lineEndingButton: HTMLButtonElement | null = null;
let encodingItem: HTMLSpanElement | null = null;
let wordCountButton: HTMLButtonElement | null = null;
let readingTimeItem: HTMLSpanElement | null = null;
let wordGoalButton: HTMLButtonElement | null = null;
let authoringPillButton: HTMLButtonElement | null = null;
let authoringSummaryLoader: (() => { todayWords: number; docPercent: number | null; sprintRunning: boolean; sprintClock: string }) | null = null;
let listenersAttached = false;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;

export function estimateReadingMinutes(wordCount: number, wordsPerMinute = DEFAULT_WORDS_PER_MINUTE): number {
  if (!Number.isFinite(wordCount) || wordCount <= 0) {
    return 0;
  }
  return Math.max(1, Math.ceil(wordCount / wordsPerMinute));
}

function wordTargetKey(docPath?: string | null): string {
  const path = docPath ?? getDocumentPath();
  return typeof path === 'string' && path.trim().length > 0 ? path.trim() : '__untitled__';
}

export function getWordTarget(docPath?: string | null): number | null {
  try {
    const raw = localStorage.getItem(WORD_TARGETS_STORAGE_KEY);
    if (raw === null) {
      return null;
    }
    const map = JSON.parse(raw) as Record<string, unknown>;
    const val = map[wordTargetKey(docPath)];
    return typeof val === 'number' && Number.isFinite(val) && val > 0 ? Math.round(val) : null;
  } catch {
    return null;
  }
}

export function setWordTarget(target: number | null, docPath?: string | null): void {
  try {
    const raw = localStorage.getItem(WORD_TARGETS_STORAGE_KEY);
    const map: Record<string, number> = raw !== null ? (JSON.parse(raw) as Record<string, number>) : {};
    const key = wordTargetKey(docPath);
    if (target === null || !Number.isFinite(target) || target <= 0) {
      delete map[key];
    } else {
      map[key] = Math.round(target);
    }
    localStorage.setItem(WORD_TARGETS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
  updateStatusBar();
}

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

export function setStatusBarGitBranch(branchLabel: string | null, title?: string): void {
  if (gitBranchButton === null) {
    return;
  }
  const trimmed = branchLabel !== null ? branchLabel.trim() : '';
  if (trimmed.length === 0) {
    gitBranchButton.textContent = '';
    gitBranchButton.hidden = true;
    gitBranchButton.title = '';
    return;
  }
  gitBranchButton.textContent = trimmed;
  gitBranchButton.hidden = false;
  gitBranchButton.title = title !== undefined && title.trim().length > 0
    ? title
    : t('Open Source Control (Git)');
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
      ? tf('Ln {line}, Col {col} ({selected} selected)', { line: line.number, col: column, selected: selectedLength })
      : tf('Ln {line}, Col {col}', { line: line.number, col: column });
    cursorButton.title = t('Go to Line/Column');

    const docLength = state.doc.length;
    let docWords = 0;
    if (selectedLength > 0 && selectedLength <= MAX_WORD_COUNT_CHARS) {
      const words = countWordsQuick(state.sliceDoc(selection.from, selection.to));
      wordCountButton.textContent = tf(words === 1 ? '{count} word selected' : '{count} words selected', { count: words });
      docWords = docLength <= MAX_WORD_COUNT_CHARS ? countWordsQuick(state.doc.toString()) : words;
    } else if (docLength <= MAX_WORD_COUNT_CHARS) {
      docWords = countWordsQuick(state.doc.toString());
      wordCountButton.textContent = tf(docWords === 1 ? '{count} word' : '{count} words', { count: docWords });
    } else {
      wordCountButton.textContent = tf('{count} chars', { count: docLength.toLocaleString() });
    }
    wordCountButton.title = t('Toggle Document Statistics');

    if (readingTimeItem !== null) {
      const minutes = estimateReadingMinutes(docWords);
      readingTimeItem.textContent = minutes > 0 ? tf('~{min} min read', { min: minutes }) : '';
      readingTimeItem.title = t('Estimated reading time (~225 WPM)');
      readingTimeItem.hidden = minutes <= 0;
    }

    if (wordGoalButton !== null) {
      const target = getWordTarget();
      if (target !== null) {
        const pct = Math.min(999, Math.round((docWords / target) * 100));
        wordGoalButton.textContent = tf('Goal {current}/{target} ({pct}%)', { current: docWords, target, pct });
        wordGoalButton.classList.toggle('is-goal-reached', docWords >= target);
        wordGoalButton.title = tf('Goal {current}/{target} ({pct}%)', { current: docWords, target, pct });
      } else {
        wordGoalButton.textContent = t('Set Goal');
        wordGoalButton.classList.remove('is-goal-reached');
        wordGoalButton.title = t('Set target word count for this document');
      }
    }

    if (__ENABLE_MANUSCRIPT_COMPILE__ && authoringPillButton !== null && authoringSummaryLoader !== null) {
      const info = authoringSummaryLoader();
      const parts = [tf('Today +{count}', { count: info.todayWords.toLocaleString() })];
      if (info.docPercent !== null) {
        parts.push(`${info.docPercent}%`);
      }
      if (info.sprintRunning) {
        parts.push(`⏱ ${info.sprintClock}`);
      }
      authoringPillButton.textContent = parts.join(' · ');
      authoringPillButton.title = t('Open writing targets & sprint timer');
      authoringPillButton.classList.toggle('is-sprinting', info.sprintRunning);
    }
  }

  if (lineEndingButton !== null) {
    lineEndingButton.textContent = currentMeta.lineEndings;
    lineEndingButton.title = tf('Select End of Line Sequence ({eol})', { eol: currentMeta.lineEndings });
  }
  if (encodingItem !== null) {
    encodingItem.textContent = currentMeta.encoding;
    encodingItem.title = tf('Encoding: {enc}', { enc: currentMeta.encoding });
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
  bar.setAttribute('aria-label', t('Editor Status Bar'));

  const left = createElement('div', 'markedit-status-bar-left', bar);
  languageItem = createElement('span', 'markedit-status-bar-item', left, 'Markdown');
  gitBranchButton = createElement('button', 'markedit-status-bar-button markedit-status-bar-git', left, '');
  gitBranchButton.type = 'button';
  gitBranchButton.hidden = true;
  gitBranchButton.title = t('Open Source Control (Git)');
  gitBranchButton.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('markedit-open-git-panel'));
  });

  const right = createElement('div', 'markedit-status-bar-right', bar);

  cursorButton = createElement('button', 'markedit-status-bar-button', right, tf('Ln {line}, Col {col}', { line: 1, col: 1 }));
  cursorButton.type = 'button';
  cursorButton.title = t('Go to Line/Column');
  cursorButton.addEventListener('click', () => {
    window.chromeUI?.openGotoLine();
  });

  lineEndingButton = createElement('button', 'markedit-status-bar-button', right, currentMeta.lineEndings);
  lineEndingButton.type = 'button';
  lineEndingButton.title = tf('Select End of Line Sequence ({eol})', { eol: currentMeta.lineEndings });
  lineEndingButton.addEventListener('click', () => {
    void cycleLineEndings();
  });

  encodingItem = createElement('span', 'markedit-status-bar-item', right, currentMeta.encoding);
  encodingItem.title = tf('Encoding: {enc}', { enc: currentMeta.encoding });

  wordCountButton = createElement('button', 'markedit-status-bar-button', right, tf('{count} words', { count: 0 }));
  wordCountButton.type = 'button';
  wordCountButton.title = t('Toggle Document Statistics');
  wordCountButton.addEventListener('click', () => {
    window.chromeUI?.toggleStatistics();
  });

  readingTimeItem = createElement('span', 'markedit-status-bar-item', right, '');
  readingTimeItem.hidden = true;
  readingTimeItem.title = t('Estimated reading time (~225 WPM)');

  wordGoalButton = createElement('button', 'markedit-status-bar-button', right, t('Set Goal'));
  wordGoalButton.type = 'button';
  wordGoalButton.title = t('Set target word count for this document');
  wordGoalButton.addEventListener('click', () => {
    void (async () => {
      const current = getWordTarget();
      const ui = window.chromeUI;
      if (ui === undefined) {
        return;
      }
      const reply = await ui.showTextBox({
        title: t('Target Word Count (0 or empty to clear)'),
        defaultValue: current === null ? '' : String(current),
        placeholder: 'e.g. 1500',
      });
      if (reply === undefined) {
        return;
      }
      const parsed = parseInt(reply.trim(), 10);
      setWordTarget(Number.isFinite(parsed) && parsed > 0 ? parsed : null);
    })();
  });

  statusBarEl = bar;
  host.appendChild(bar);

  if (__ENABLE_MANUSCRIPT_COMPILE__) {
    authoringPillButton = createElement('button', 'markedit-status-bar-button sm-status-authoring-btn', right, tf('Today +{count}', { count: 0 }));
    authoringPillButton.type = 'button';
    authoringPillButton.title = t('Open writing targets & sprint timer');
    authoringPillButton.addEventListener('click', () => {
      (window.chromeUI as unknown as { openTargetsModal?: () => void } | undefined)?.openTargetsModal?.();
    });
    void (async () => {
      try {
        const mod = await import('./authoring/targetsAndSprint');
        authoringSummaryLoader = mod.getAuthoringStatusSummary;
        updateStatusBar();
      } catch {
        // ignore if module unavailable
      }
    })();
  }

  if (!listenersAttached) {
    listenersAttached = true;
    window.addEventListener('markedit-selection-change', scheduleStatusBarRefresh);
    window.addEventListener('markedit-editor-reset', () => updateStatusBar());
    window.addEventListener('markedit-language-changed', () => {
      statusBarEl?.setAttribute('aria-label', t('Editor Status Bar'));
      updateStatusBar();
    });
    if (__ENABLE_MANUSCRIPT_COMPILE__) {
      window.addEventListener('markedit-authoring-sprint-tick', () => updateStatusBar());
      window.addEventListener('markedit-authoring-state-changed', () => updateStatusBar());
    }
    onDocumentPathChange(() => updateStatusBar());
  }

  updateStatusBar();
  void refreshStatusBarMetaFromHost();
  return bar;
}
