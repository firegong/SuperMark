import { StateEffect, StateField, type Extension } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { tryGetEditor } from '../../common/utils';
import { createButton, createElement } from '../utils';
import { resolveSpeechLocale } from '../i18n';
import authoringCss from './authoring.css?inline';
import {
  authoringText,
  ensureAuthoringStyles,
  getAuthoringUiLanguage,
  invokeAuthoringBridge,
} from './authoringStore';

const BAR_ID = 'markedit-read-aloud-bar';

const setReadAloudRange = StateEffect.define<{ from: number; to: number } | null>();

const readAloudHighlightField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, tr) {
    let next = decorations.map(tr.changes);
    for (const effect of tr.effects) {
      if (effect.is(setReadAloudRange)) {
        if (effect.value === null) {
          next = Decoration.none;
        } else {
          const maxLen = tr.state.doc.length;
          const from = Math.max(0, Math.min(maxLen, effect.value.from));
          const to = Math.max(from, Math.min(maxLen, effect.value.to));
          next = to > from
            ? Decoration.set([Decoration.mark({ class: 'cm-read-aloud-active' }).range(from, to)])
            : Decoration.none;
        }
      }
    }
    return next;
  },
  provide: field => EditorView.decorations.from(field),
});

export function readAloudHighlightExtension(): Extension {
  return readAloudHighlightField;
}

type ReadAloudScope = 'cursor' | 'selection' | 'document';
type ReadAloudStatus = 'idle' | 'playing' | 'paused';

let barEl: HTMLElement | null = null;
let status: ReadAloudStatus = 'idle';
let rate = 1.0;
let scope: ReadAloudScope = 'cursor';
let listenersBound = false;
let webUtterance: SpeechSynthesisUtterance | null = null;

function applyHighlight(range: { from: number; to: number } | null): void {
  const editor = tryGetEditor();
  if (editor === null) {
    return;
  }
  const effects = [setReadAloudRange.of(range)];
  if (range !== null) {
    const maxLen = editor.state.doc.length;
    const pos = Math.max(0, Math.min(maxLen, range.from));
    editor.dispatch({
      effects: [...effects, EditorView.scrollIntoView(pos, { y: 'center' })],
    });
  } else {
    editor.dispatch({ effects });
  }
}

function resolveSpeechPayload(): { text: string; startOffset: number } {
  const editor = tryGetEditor();
  if (editor === null) {
    return { text: '', startOffset: 0 };
  }
  const docLen = editor.state.doc.length;
  const sel = editor.state.selection.main;
  if (scope === 'selection' && sel.to > sel.from) {
    return { text: editor.state.sliceDoc(sel.from, sel.to), startOffset: sel.from };
  }
  if (scope === 'cursor' && sel.from < docLen) {
    return { text: editor.state.sliceDoc(sel.from, docLen), startOffset: sel.from };
  }
  return { text: editor.state.doc.toString(), startOffset: 0 };
}

function renderBarControls(): void {
  if (barEl?.isConnected !== true) {
    return;
  }
  const statusEl = barEl.querySelector<HTMLElement>('.sm-read-aloud-status');
  if (statusEl !== null) {
    statusEl.textContent = status === 'playing'
      ? authoringText('낭독 중…', 'Reading…')
      : status === 'paused'
        ? authoringText('일시정지', 'Paused')
        : authoringText('대기', 'Ready');
  }
  const playBtn = barEl.querySelector<HTMLButtonElement>('[data-role="play-pause"]');
  if (playBtn !== null) {
    playBtn.textContent = status === 'playing'
      ? authoringText('일시정지', 'Pause')
      : status === 'paused'
        ? authoringText('계속', 'Resume')
        : authoringText('읽기', 'Play');
  }
  const stopBtn = barEl.querySelector<HTMLButtonElement>('[data-role="stop"]');
  if (stopBtn !== null) {
    stopBtn.textContent = authoringText('중지', 'Stop');
    stopBtn.disabled = status === 'idle';
  }
  const scopeSel = barEl.querySelector<HTMLSelectElement>('[data-role="scope"]');
  if (scopeSel !== null) {
    const labels: Record<ReadAloudScope, string> = {
      cursor: authoringText('커서부터', 'From Cursor'),
      selection: authoringText('선택 영역', 'Selection'),
      document: authoringText('전체 문서', 'Full Document'),
    };
    Array.from(scopeSel.options).forEach(opt => {
      const k = opt.value as ReadAloudScope;
      opt.textContent = labels[k];
    });
  }
}

export function stopReadAloud(): void {
  const inv = invokeAuthoringBridge();
  if (inv !== undefined) {
    void inv('read_aloud_stop', {});
  } else if (typeof speechSynthesis !== 'undefined') {
    speechSynthesis.cancel();
    webUtterance = null;
  }
  status = 'idle';
  applyHighlight(null);
  renderBarControls();
}

function handlePlayPause(): void {
  const inv = invokeAuthoringBridge();
  if (status === 'playing') {
    if (inv !== undefined) {
      void inv('read_aloud_pause', {});
    } else if (typeof speechSynthesis !== 'undefined') {
      speechSynthesis.pause();
    }
    status = 'paused';
    renderBarControls();
    return;
  }

  if (status === 'paused') {
    if (inv !== undefined) {
      void inv('read_aloud_resume', {});
    } else if (typeof speechSynthesis !== 'undefined') {
      speechSynthesis.resume();
    }
    status = 'playing';
    renderBarControls();
    return;
  }

  const { text, startOffset } = resolveSpeechPayload();
  if (text.trim().length === 0) {
    return;
  }
  status = 'playing';
  renderBarControls();

  if (inv !== undefined) {
    void inv('read_aloud_start', {
      text,
      language: resolveSpeechLocale(text, getAuthoringUiLanguage()),
      rate,
      startOffset,
    });
    return;
  }

  if (typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined') {
    speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    utt.lang = resolveSpeechLocale(text, getAuthoringUiLanguage());
    utt.rate = rate;
    utt.onboundary = ev => {
      const from = startOffset + ev.charIndex;
      const to = from + Math.max(1, ev.charLength || 1);
      applyHighlight({ from, to });
    };
    utt.onend = () => {
      status = 'idle';
      applyHighlight(null);
      renderBarControls();
    };
    utt.onerror = () => {
      status = 'idle';
      applyHighlight(null);
      renderBarControls();
    };
    webUtterance = utt;
    speechSynthesis.speak(utt);
  }
}

export function toggleReadAloudBar(): boolean {
  ensureAuthoringStyles(authoringCss);
  if (barEl?.isConnected === true) {
    stopReadAloud();
    barEl.remove();
    barEl = null;
    return false;
  }

  if (!listenersBound) {
    listenersBound = true;
    window.addEventListener('markedit-read-aloud-event', (event: Event) => {
      const detail = (event as CustomEvent<{ state?: string; from?: number; to?: number }>).detail;
      if (detail.state === 'progress' && typeof detail.from === 'number' && typeof detail.to === 'number') {
        status = 'playing';
        applyHighlight({ from: detail.from, to: detail.to });
        renderBarControls();
      } else if (detail.state === 'playing') {
        status = 'playing';
        renderBarControls();
      } else if (detail.state === 'paused') {
        status = 'paused';
        renderBarControls();
      } else if (detail.state === 'finished' || detail.state === 'stopped') {
        status = 'idle';
        applyHighlight(null);
        renderBarControls();
      }
    });
    window.addEventListener('markedit-language-changed', () => {
      renderBarControls();
    });
  }

  const bar = createElement('div', '', document.body);
  bar.id = BAR_ID;
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', authoringText('음성 낭독 퇴고', 'Read Aloud'));

  const playBtn = createButton(authoringText('읽기', 'Play'), handlePlayPause, 'markedit-chrome-button markedit-chrome-action-button');
  playBtn.dataset.role = 'play-pause';

  const stopBtn = createButton(authoringText('중지', 'Stop'), stopReadAloud, 'markedit-chrome-button');
  stopBtn.dataset.role = 'stop';

  const scopeSel = createElement('select', 'markedit-chrome-select', undefined);
  scopeSel.dataset.role = 'scope';
  for (const id of ['cursor', 'selection', 'document'] as const) {
    const o = document.createElement('option');
    o.value = id;
    o.selected = id === scope;
    scopeSel.appendChild(o);
  }
  scopeSel.addEventListener('change', () => {
    scope = scopeSel.value as ReadAloudScope;
  });

  const rateSel = createElement('select', 'markedit-chrome-select', undefined);
  rateSel.setAttribute('aria-label', 'Speed');
  for (const val of [0.75, 1.0, 1.25, 1.5, 1.75]) {
    const o = document.createElement('option');
    o.value = String(val);
    o.textContent = `${val.toFixed(2).replace(/\.00$/, '.0')}x`;
    o.selected = val === rate;
    rateSel.appendChild(o);
  }
  rateSel.addEventListener('change', () => {
    rate = Number(rateSel.value) || 1.0;
  });

  const statusEl = createElement('span', 'sm-read-aloud-status', undefined, '');
  const closeBtn = createButton('✕', () => {
    void toggleReadAloudBar();
  }, 'markedit-chrome-close-button');
  closeBtn.setAttribute('aria-label', authoringText('닫기', 'Close'));

  bar.append(playBtn, stopBtn, scopeSel, rateSel, statusEl, closeBtn);
  barEl = bar;
  renderBarControls();
  void webUtterance;
  return true;
}
