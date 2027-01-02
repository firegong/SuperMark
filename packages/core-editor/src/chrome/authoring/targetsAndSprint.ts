import { getDocumentPath } from '../../common/documentPath';
import { getEditorText } from '../../core';
import { getWordTarget, setWordTarget } from '../statusBar';
import { createButton, createElement } from '../utils';
import authoringCss from './authoring.css?inline';
import {
  authoringText,
  countAuthoringWords,
  currentAuthoringFolder,
  ensureAuthoringStyles,
  getCachedAuthoringState,
  loadAuthoringState,
  parseAuthoringMeta,
  saveAuthoringState,
  todayDateKey,
  type AuthoringWorkspaceState,
} from './authoringStore';
import type { AuthoringModalController } from './corkboardModal';

interface SprintRuntime {
  running: boolean;
  durationMinutes: number;
  remainingSeconds: number;
  startWords: number;
  timerId: ReturnType<typeof setInterval> | null;
}

const sessionBaselines = new Map<string, number>();
let trackedTodayWords = 0;

const sprint: SprintRuntime = {
  running: false,
  durationMinutes: 25,
  remainingSeconds: 25 * 60,
  startWords: 0,
  timerId: null,
};

function currentDocWords(): number {
  try {
    return countAuthoringWords(getEditorText());
  } catch {
    return 0;
  }
}

export function trackSessionWordProgress(): void {
  const docKey = getDocumentPath() ?? '__untitled__';
  const words = currentDocWords();
  const baseline = sessionBaselines.get(docKey);
  if (baseline === undefined) {
    sessionBaselines.set(docKey, words);
    return;
  }
  const delta = words - baseline;
  if (delta > 0) {
    trackedTodayWords += delta;
    sessionBaselines.set(docKey, words);
  } else if (delta < 0) {
    sessionBaselines.set(docKey, words);
  }
}

function formatMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mm = String(Math.floor(safe / 60)).padStart(2, '0');
  const ss = String(safe % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function computeStreak(dailyCounts: Record<string, number>): number {
  let streak = 0;
  const cursor = new Date();
  for (let i = 0; i < 365; i += 1) {
    const y = cursor.getFullYear();
    const m = String(cursor.getMonth() + 1).padStart(2, '0');
    const d = String(cursor.getDate()).padStart(2, '0');
    const key = `${y}-${m}-${d}`;
    const count = dailyCounts[key] ?? 0;
    if (count > 0 || (i === 0 && trackedTodayWords > 0)) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

export interface AuthoringStatusSummary {
  todayWords: number;
  docPercent: number | null;
  sprintRunning: boolean;
  sprintClock: string;
}

export function getAuthoringStatusSummary(): AuthoringStatusSummary {
  trackSessionWordProgress();
  const state = getCachedAuthoringState();
  const todayKey = todayDateKey();
  const storedToday = state.dailyCounts[todayKey] ?? 0;
  const todayWords = Math.max(storedToday, trackedTodayWords);

  let docTarget = getWordTarget();
  if (docTarget === null) {
    try {
      docTarget = parseAuthoringMeta(getEditorText()).targetWords;
    } catch {
      docTarget = null;
    }
  }
  const words = currentDocWords();
  const docPercent = docTarget !== null && docTarget > 0
    ? Math.min(100, Math.round((words / docTarget) * 100))
    : null;

  return {
    todayWords,
    docPercent,
    sprintRunning: sprint.running,
    sprintClock: formatMmSs(sprint.remainingSeconds),
  };
}

function notifyStatusChange(): void {
  window.dispatchEvent(new Event('markedit-authoring-sprint-tick'));
}

function finishSprint(): void {
  if (sprint.timerId !== null) {
    clearInterval(sprint.timerId);
    sprint.timerId = null;
  }
  sprint.running = false;
  const added = Math.max(0, currentDocWords() - sprint.startWords);
  const folder = currentAuthoringFolder();
  void (async () => {
    const state = await loadAuthoringState(folder);
    const key = todayDateKey();
    state.dailyCounts[key] = Math.max(state.dailyCounts[key] ?? 0, trackedTodayWords) + added;
    state.sprints.unshift({ date: key, minutes: sprint.durationMinutes, wordsAdded: added });
    state.sprints = state.sprints.slice(0, 50);
    await saveAuthoringState(folder, state);
    notifyStatusChange();
  })();
}

export function createTargetsSprintModal(options: { onClose: () => void }): AuthoringModalController {
  ensureAuthoringStyles(authoringCss);
  trackSessionWordProgress();

  let state: AuthoringWorkspaceState | null = null;
  const folder = currentAuthoringFolder();

  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop sm-authoring-backdrop');
  const modal = createElement('div', 'sm-authoring-modal is-compact', backdrop);
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', authoringText('집필 목표 · 스프린트 타이머', 'Writing Targets & Sprint Timer'));

  const header = createElement('div', 'sm-authoring-header', modal);
  const titleEl = createElement('div', 'sm-authoring-title', header, authoringText('집필 목표 · 스프린트 타이머', 'Writing Targets & Sprint Timer'));
  const closeBtn = createButton(authoringText('닫기', 'Close'), close, 'markedit-chrome-button');
  header.appendChild(closeBtn);

  const body = createElement('div', 'sm-authoring-body', modal);
  const footer = createElement('div', 'sm-authoring-footer', modal);
  const doneBtn = createButton(authoringText('확인', 'Done'), close, 'markedit-chrome-button markedit-chrome-action-button');
  footer.appendChild(doneBtn);

  const onTick = () => {
    updateTimerDisplay();
  };
  const onLanguageChanged = () => {
    if (!backdrop.isConnected) {
      window.removeEventListener('markedit-language-changed', onLanguageChanged);
      return;
    }
    const title = authoringText('집필 목표 · 스프린트 타이머', 'Writing Targets & Sprint Timer');
    modal.setAttribute('aria-label', title);
    titleEl.textContent = title;
    closeBtn.textContent = authoringText('닫기', 'Close');
    doneBtn.textContent = authoringText('확인', 'Done');
    render();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  };
  window.addEventListener('markedit-authoring-sprint-tick', onTick);
  window.addEventListener('markedit-language-changed', onLanguageChanged);
  window.addEventListener('keydown', onKeyDown, true);
  backdrop.addEventListener('click', event => {
    if (event.target === backdrop) {
      close();
    }
  });

  let timerDisplayEl: HTMLElement | null = null;
  let sprintWordsEl: HTMLElement | null = null;

  function updateTimerDisplay(): void {
    if (timerDisplayEl !== null) {
      timerDisplayEl.textContent = formatMmSs(sprint.remainingSeconds);
    }
    if (sprintWordsEl !== null) {
      const gained = sprint.running ? Math.max(0, currentDocWords() - sprint.startWords) : 0;
      sprintWordsEl.textContent = sprint.running
        ? authoringText(`이번 스프린트 +${gained.toLocaleString()} 단어`, `This sprint +${gained.toLocaleString()} words`)
        : authoringText('준비됨', 'Ready');
    }
  }

  function close(): void {
    window.removeEventListener('markedit-authoring-sprint-tick', onTick);
    window.removeEventListener('markedit-language-changed', onLanguageChanged);
    window.removeEventListener('keydown', onKeyDown, true);
    backdrop.remove();
    options.onClose();
  }

  function startSprint(): void {
    if (sprint.running) {
      return;
    }
    if (sprint.remainingSeconds <= 0) {
      sprint.remainingSeconds = sprint.durationMinutes * 60;
    }
    sprint.startWords = currentDocWords();
    sprint.running = true;
    sprint.timerId = setInterval(() => {
      sprint.remainingSeconds -= 1;
      if (sprint.remainingSeconds <= 0) {
        sprint.remainingSeconds = 0;
        finishSprint();
      } else {
        notifyStatusChange();
      }
    }, 1000);
    notifyStatusChange();
    render();
  }

  function pauseSprint(): void {
    if (sprint.timerId !== null) {
      clearInterval(sprint.timerId);
      sprint.timerId = null;
    }
    sprint.running = false;
    notifyStatusChange();
    render();
  }

  function resetSprint(minutes?: number): void {
    pauseSprint();
    if (minutes !== undefined) {
      sprint.durationMinutes = minutes;
    }
    sprint.remainingSeconds = sprint.durationMinutes * 60;
    notifyStatusChange();
    render();
  }

  function render(): void {
    body.innerHTML = '';
    const words = currentDocWords();
    const docTarget = getWordTarget() ?? parseAuthoringMeta(getEditorText()).targetWords;
    const todayKey = todayDateKey();
    const todayTotal = Math.max(state?.dailyCounts[todayKey] ?? 0, trackedTodayWords);
    const streak = computeStreak(state?.dailyCounts ?? {});

    const grid = createElement('div', 'sm-targets-grid', body);

    // Document Target Card
    const docCard = createElement('div', 'sm-targets-card', grid);
    createElement('div', 'sm-authoring-section-title', docCard, authoringText('현재 문서 목표', 'Document Target'));
    const docPct = docTarget !== null && docTarget > 0 ? Math.min(100, Math.round((words / docTarget) * 100)) : 0;
    createElement('div', 'sm-targets-big', docCard, docTarget !== null ? `${words.toLocaleString()} / ${docTarget.toLocaleString()}` : authoringText(`${words.toLocaleString()} 단어`, `${words.toLocaleString()} words`));
    if (docTarget !== null) {
      const track = createElement('div', 'sm-progress-track', docCard);
      const fill = createElement('div', `sm-progress-fill${docPct >= 100 ? ' is-done' : ''}`, track);
      fill.style.width = `${docPct}%`;
    }
    const docInput = createElement('input', 'markedit-chrome-input', docCard);
    docInput.type = 'number';
    docInput.min = '0';
    docInput.placeholder = authoringText('목표 단어 수 입력', 'Enter target words');
    docInput.value = docTarget !== null ? String(docTarget) : '';
    docInput.addEventListener('change', () => {
      const val = Number(docInput.value);
      setWordTarget(Number.isFinite(val) && val > 0 ? val : null);
      render();
    });

    // Today Session & Streak Card
    const sessionCard = createElement('div', 'sm-targets-card', grid);
    createElement('div', 'sm-authoring-section-title', sessionCard, authoringText('오늘 세션 · 연속 집필', 'Today & Streak'));
    createElement('div', 'sm-targets-big', sessionCard, authoringText(`+${todayTotal.toLocaleString()} 단어`, `+${todayTotal.toLocaleString()} words`));
    createElement('div', 'sm-corkboard-card-path', sessionCard, authoringText(`연속 집필 ${streak}일째`, `${streak}-day streak`));

    // Project Target & Deadline Card
    const projCard = createElement('div', 'sm-targets-card', grid);
    createElement('div', 'sm-authoring-section-title', projCard, authoringText('프로젝트 목표 · 마감일', 'Project Target & Deadline'));
    const projInput = createElement('input', 'markedit-chrome-input', projCard);
    projInput.type = 'number';
    projInput.min = '0';
    projInput.placeholder = authoringText('전체 목표 단어 수', 'Total project word target');
    projInput.value = state?.projectTargetWords !== null && state?.projectTargetWords !== undefined
      ? String(state.projectTargetWords)
      : '';
    projInput.addEventListener('change', () => {
      if (state === null) {
        return;
      }
      const val = Number(projInput.value);
      state.projectTargetWords = Number.isFinite(val) && val > 0 ? Math.round(val) : null;
      const s = state;
      void (async () => {
        await saveAuthoringState(folder, s);
        render();
      })();
    });

    const dlInput = createElement('input', 'markedit-chrome-input', projCard);
    dlInput.type = 'date';
    dlInput.value = state?.deadlineIso ?? '';
    dlInput.addEventListener('change', () => {
      if (state === null) {
        return;
      }
      state.deadlineIso = dlInput.value;
      const s = state;
      void (async () => {
        await saveAuthoringState(folder, s);
        render();
      })();
    });

    if (state?.projectTargetWords !== null && state?.projectTargetWords !== undefined && state.deadlineIso.length > 0) {
      const remaining = Math.max(0, state.projectTargetWords - todayTotal);
      const diffMs = new Date(state.deadlineIso).getTime() - Date.now();
      const daysLeft = Math.max(1, Math.ceil(diffMs / 86_400_000));
      const dailyQuota = Math.ceil(remaining / daysLeft);
      createElement('div', 'sm-corkboard-card-path', projCard, authoringText(`남은 ${daysLeft}일 · 일일 권장 ${dailyQuota.toLocaleString()} 단어`, `${daysLeft}d left · ${dailyQuota.toLocaleString()} words/day`));
    }

    // Sprint Timer Card
    const sprintCard = createElement('div', 'sm-targets-card', body);
    createElement('div', 'sm-authoring-section-title', sprintCard, authoringText('집필 스프린트 타이머', 'Writing Sprint Timer'));
    timerDisplayEl = createElement('div', 'sm-sprint-timer', sprintCard, formatMmSs(sprint.remainingSeconds));
    sprintWordsEl = createElement('div', 'sm-corkboard-card-path', sprintCard, '');
    sprintWordsEl.style.textAlign = 'center';
    updateTimerDisplay();

    const presetRow = createElement('div', 'sm-sprint-controls', sprintCard);
    for (const min of [15, 25, 45]) {
      presetRow.appendChild(createButton(authoringText(`${min}분`, `${min}m`), () => resetSprint(min), 'markedit-chrome-button'));
    }

    const ctrlRow = createElement('div', 'sm-sprint-controls', sprintCard);
    if (sprint.running) {
      ctrlRow.appendChild(createButton(authoringText('일시정지', 'Pause'), pauseSprint, 'markedit-chrome-button markedit-chrome-action-button'));
    } else {
      ctrlRow.appendChild(createButton(authoringText('시작', 'Start'), startSprint, 'markedit-chrome-button markedit-chrome-action-button'));
    }
    ctrlRow.appendChild(createButton(authoringText('초기화', 'Reset'), () => resetSprint(), 'markedit-chrome-button'));

    if ((state?.sprints.length ?? 0) > 0) {
      const hist = createElement('div', 'sm-inspector-field', body);
      hist.style.marginTop = '12px';
      createElement('label', '', hist, authoringText('최근 스프린트 기록', 'Recent Sprints'));
      for (const rec of (state?.sprints ?? []).slice(0, 5)) {
        createElement('div', 'sm-corkboard-card-path', hist, authoringText(`${rec.date} · ${rec.minutes}분 · +${rec.wordsAdded.toLocaleString()} 단어`, `${rec.date} · ${rec.minutes}m · +${rec.wordsAdded.toLocaleString()} words`));
      }
    }
  }

  void (async () => {
    state = await loadAuthoringState(folder);
    render();
  })();

  return {
    element: backdrop,
    focus: () => closeBtn.focus(),
    close,
  };
}
