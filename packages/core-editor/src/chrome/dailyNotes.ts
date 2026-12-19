import { getDocumentPath } from '../common/documentPath';
import { createElement } from './utils';

interface InvokeFn {
  (cmd: string, args?: Record<string, unknown>): Promise<unknown>;
}

function invoke(): InvokeFn | undefined {
  return (window as unknown as { __TAURI_INTERNALS__?: { invoke?: InvokeFn } }).__TAURI_INTERNALS__?.invoke;
}

function currentFolderPath(): string | null {
  return (window as unknown as { __markeditCurrentFolderPath?: string | null }).__markeditCurrentFolderPath ?? null;
}

export function formatIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function shiftIsoDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  return formatIsoDate(dt);
}

export function activeDailyNoteDate(): string | null {
  const path = getDocumentPath();
  if (path === null) {
    return null;
  }
  const base = path.split(/[\\/]/).pop() ?? '';
  const match = /^(\d{4}-\d{2}-\d{2})\.md$/i.exec(base);
  return match !== null ? match[1] : null;
}

export async function openDailyNote(dateStr: string = formatIsoDate(new Date())): Promise<void> {
  const inv = invoke();
  const folder = currentFolderPath();
  if (inv === undefined || folder === null) {
    await window.chromeUI?.showAlert({
      title: 'Daily Notes',
      message: 'Please open a workspace folder first to create or open Daily Notes.',
      buttons: ['OK'],
    });
    return;
  }

  try {
    const res = await inv('ensure_daily_note', {
      workspaceFolder: folder,
      dateStr,
    }) as { path: string; created: boolean };
    await inv('open_document', { path: res.path });
  } catch (error) {
    console.error('[MarkEdit] Failed to open daily note:', error);
  }
}

export async function stepDailyNote(deltaDays: number): Promise<void> {
  const anchor = activeDailyNoteDate() ?? formatIsoDate(new Date());
  await openDailyNote(shiftIsoDate(anchor, deltaDays));
}

export interface DailyCalendarController {
  readonly element: HTMLElement;
  close(): void;
  focus(): void;
}

export function createDailyCalendarModal(onClose: () => void): DailyCalendarController {
  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop markedit-daily-backdrop');
  const dialog = createElement('div', 'markedit-chrome-panel markedit-chrome-modal-dialog markedit-daily-dialog', backdrop);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-label', 'Daily Notes Calendar');

  const header = createElement('div', 'markedit-chrome-modal-header', dialog);
  createElement('h2', 'markedit-chrome-modal-title', header, 'Daily Notes');
  const closeBtn = createElement('button', 'markedit-chrome-close-button', header, '✕') as HTMLButtonElement;
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close');

  const quickBar = createElement('div', 'markedit-daily-quickbar', dialog);
  const prevDayBtn = createElement('button', 'markedit-chrome-button', quickBar, '◀ Previous Day') as HTMLButtonElement;
  const todayBtn = createElement('button', 'markedit-chrome-button is-primary', quickBar, 'Open Today') as HTMLButtonElement;
  const nextDayBtn = createElement('button', 'markedit-chrome-button', quickBar, 'Next Day ▶') as HTMLButtonElement;

  const navRow = createElement('div', 'markedit-daily-nav', dialog);
  const prevMonthBtn = createElement('button', 'markedit-chrome-button', navRow, '‹') as HTMLButtonElement;
  const monthTitle = createElement('span', 'markedit-daily-month-title', navRow, '');
  const nextMonthBtn = createElement('button', 'markedit-chrome-button', navRow, '›') as HTMLButtonElement;

  const grid = createElement('div', 'markedit-daily-grid', dialog);

  const now = new Date();
  let viewYear = now.getFullYear();
  let viewMonth = now.getMonth();
  let existingDates = new Set<string>();

  const close = () => {
    backdrop.remove();
    onClose();
  };

  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('mousedown', event => {
    if (event.target === backdrop) {
      close();
    }
  });

  const renderGrid = () => {
    grid.innerHTML = '';
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    monthTitle.textContent = `${viewYear} ${monthNames[viewMonth]}`;

    for (const weekday of ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']) {
      createElement('div', 'markedit-daily-weekday', grid, weekday);
    }

    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const todayStr = formatIsoDate(new Date());

    for (let i = 0; i < firstDay; i += 1) {
      createElement('div', 'markedit-daily-empty', grid);
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const dateStr = formatIsoDate(new Date(viewYear, viewMonth, day));
      const cell = createElement('button', 'markedit-daily-day', grid, String(day)) as HTMLButtonElement;
      cell.type = 'button';
      if (dateStr === todayStr) {
        cell.classList.add('is-today');
      }
      if (existingDates.has(dateStr)) {
        cell.classList.add('has-note');
      }
      cell.addEventListener('click', () => {
        close();
        void openDailyNote(dateStr);
      });
    }
  };

  const loadExisting = async () => {
    const inv = invoke();
    const folder = currentFolderPath();
    if (inv !== undefined && folder !== null) {
      try {
        const list = await inv('list_daily_note_dates', { workspaceFolder: folder });
        if (Array.isArray(list)) {
          existingDates = new Set(list.filter((d): d is string => typeof d === 'string'));
        }
      } catch {
        existingDates = new Set();
      }
    }
    renderGrid();
  };

  prevMonthBtn.addEventListener('click', () => {
    viewMonth -= 1;
    if (viewMonth < 0) {
      viewMonth = 11;
      viewYear -= 1;
    }
    renderGrid();
  });

  nextMonthBtn.addEventListener('click', () => {
    viewMonth += 1;
    if (viewMonth > 11) {
      viewMonth = 0;
      viewYear += 1;
    }
    renderGrid();
  });

  prevDayBtn.addEventListener('click', () => {
    close();
    void stepDailyNote(-1);
  });
  todayBtn.addEventListener('click', () => {
    close();
    void openDailyNote();
  });
  nextDayBtn.addEventListener('click', () => {
    close();
    void stepDailyNote(1);
  });

  renderGrid();
  void loadExisting();

  return {
    element: backdrop,
    close,
    focus: () => todayBtn.focus(),
  };
}
