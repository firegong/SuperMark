import { EditorSelection, SelectionRange } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { isComposing } from '../common/store';
import { t } from './i18n';

export type SelectionFormatAction =
  | 'bold'
  | 'italic'
  | 'strikethrough'
  | 'code'
  | 'highlight'
  | 'link'
  | 'quote'
  | 'callout';

export interface SelectionToolbarButton {
  action: SelectionFormatAction;
  label: string;
  title: string;
}

export const SELECTION_TOOLBAR_BUTTONS: SelectionToolbarButton[] = [
  { action: 'bold', label: 'B', title: 'Bold (**text**)' },
  { action: 'italic', label: 'I', title: 'Italic (*text*)' },
  { action: 'strikethrough', label: 'S', title: 'Strikethrough (~~text~~)' },
  { action: 'code', label: '</>', title: 'Inline Code (`code`)' },
  { action: 'highlight', label: 'H', title: 'Highlight (==text==)' },
  { action: 'link', label: 'Link', title: 'Insert Link ([text](url))' },
  { action: 'quote', label: '>', title: 'Blockquote (> line)' },
  { action: 'callout', label: 'Note', title: 'Note Callout (> [!NOTE])' },
];

export function isSelectionToolbarEnabled(): boolean {
  const userSettings = (window as unknown as {
    MarkEdit?: { userSettings?: { selectionToolbar?: unknown } };
  }).MarkEdit?.userSettings;
  if (userSettings !== undefined && typeof userSettings.selectionToolbar === 'boolean') {
    return userSettings.selectionToolbar;
  }
  const globalMarkEdit = (globalThis as unknown as {
    MarkEdit?: { userSettings?: { selectionToolbar?: unknown } };
  }).MarkEdit?.userSettings;
  if (globalMarkEdit !== undefined && typeof globalMarkEdit.selectionToolbar === 'boolean') {
    return globalMarkEdit.selectionToolbar;
  }
  return true;
}

function toggleWrap(view: EditorView, range: SelectionRange, marker: string): void {
  const selected = view.state.sliceDoc(range.from, range.to);
  const len = marker.length;

  if (selected.startsWith(marker) && selected.endsWith(marker) && selected.length >= len * 2) {
    const unwrapped = selected.slice(len, selected.length - len);
    view.dispatch({
      changes: { from: range.from, to: range.to, insert: unwrapped },
      selection: EditorSelection.range(range.from, range.from + unwrapped.length),
    });
    return;
  }

  const beforeStart = Math.max(0, range.from - len);
  const afterEnd = Math.min(view.state.doc.length, range.to + len);
  const before = view.state.sliceDoc(beforeStart, range.from);
  const after = view.state.sliceDoc(range.to, afterEnd);

  if (before === marker && after === marker && (marker !== '*' || (!view.state.sliceDoc(Math.max(0, range.from - 2), range.from).startsWith('**')))) {
    view.dispatch({
      changes: { from: beforeStart, to: afterEnd, insert: selected },
      selection: EditorSelection.range(beforeStart, beforeStart + selected.length),
    });
    return;
  }

  const insert = `${marker}${selected}${marker}`;
  view.dispatch({
    changes: { from: range.from, to: range.to, insert },
    selection: EditorSelection.range(range.from + len, range.from + len + selected.length),
  });
}

function prefixSelectedLines(view: EditorView, range: SelectionRange, prefix: string, calloutHeader?: string): void {
  const firstLine = view.state.doc.lineAt(range.from);
  const endPos = range.to > range.from && view.state.doc.lineAt(range.to).from === range.to
    ? range.to - 1
    : range.to;
  const lastLine = view.state.doc.lineAt(Math.max(range.from, endPos));

  const lines: string[] = [];
  for (let n = firstLine.number; n <= lastLine.number; n++) {
    const text = view.state.doc.line(n).text;
    lines.push(text.startsWith(prefix) ? text : `${prefix}${text}`);
  }
  if (calloutHeader !== undefined && !lines[0].startsWith(`${prefix}[`)) {
    lines.unshift(calloutHeader);
  }
  const insert = lines.join('\n');
  view.dispatch({
    changes: { from: firstLine.from, to: lastLine.to, insert },
    selection: EditorSelection.range(firstLine.from, firstLine.from + insert.length),
  });
}

export function applySelectionFormat(view: EditorView, action: SelectionFormatAction): void {
  const range = view.state.selection.main;
  if (range.empty) {
    return;
  }

  switch (action) {
    case 'bold':
      toggleWrap(view, range, '**');
      break;
    case 'italic':
      toggleWrap(view, range, '*');
      break;
    case 'strikethrough':
      toggleWrap(view, range, '~~');
      break;
    case 'code':
      toggleWrap(view, range, '`');
      break;
    case 'highlight':
      toggleWrap(view, range, '==');
      break;
    case 'link': {
      const text = view.state.sliceDoc(range.from, range.to);
      const insert = `[${text}](url)`;
      const urlStart = range.from + text.length + 3;
      view.dispatch({
        changes: { from: range.from, to: range.to, insert },
        selection: EditorSelection.range(urlStart, urlStart + 3),
      });
      break;
    }
    case 'quote':
      prefixSelectedLines(view, range, '> ');
      break;
    case 'callout':
      prefixSelectedLines(view, range, '> ', '> [!NOTE]');
      break;
  }
  view.focus();
}

export function shouldShowSelectionToolbar(view: EditorView): boolean {
  if (!isSelectionToolbarEnabled()) {
    return false;
  }
  if (view.state.readOnly || isComposing()) {
    return false;
  }
  const sel = view.state.selection.main;
  if (sel.empty || view.state.selection.ranges.length > 1) {
    return false;
  }
  const selected = view.state.sliceDoc(sel.from, sel.to);
  if (selected.trim().length === 0) {
    return false;
  }
  if (document.querySelector('.markedit-chrome-modal-backdrop') !== null) {
    return false;
  }
  return true;
}

export interface SelectionToolbarHandle {
  dispose: () => void;
  refreshNow: () => void;
}

export function setupSelectionToolbar(): SelectionToolbarHandle {
  const existing = document.querySelector<HTMLElement>('.markedit-selection-toolbar');
  if (existing !== null) {
    existing.remove();
  }

  const toolbar = document.createElement('div');
  toolbar.className = 'markedit-chrome-panel markedit-selection-toolbar';
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', t('Formatting toolbar'));
  toolbar.hidden = true;

  for (const item of SELECTION_TOOLBAR_BUTTONS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `markedit-selection-toolbar-btn is-${item.action}`;
    button.title = t(item.title);
    button.textContent = item.label === 'Link' || item.label === 'Note' ? t(item.label) : item.label;
    button.addEventListener('mousedown', event => {
      event.preventDefault();
      event.stopPropagation();
    });
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      const view = (window as unknown as { editor?: EditorView }).editor;
      if (view !== undefined) {
        applySelectionFormat(view, item.action);
        scheduleUpdate(10);
      }
    });
    toolbar.appendChild(button);
  }

  document.body.appendChild(toolbar);

  let timer: ReturnType<typeof setTimeout> | undefined;

  const hide = () => {
    toolbar.hidden = true;
    toolbar.classList.remove('is-visible');
  };

  const refreshNow = () => {
    const view = (window as unknown as { editor?: EditorView }).editor;
    if (view === undefined || !shouldShowSelectionToolbar(view)) {
      hide();
      return;
    }

    const sel = view.state.selection.main;
    const fromRect = view.coordsAtPos(sel.from);
    const toRect = view.coordsAtPos(sel.to);
    if (fromRect === null || toRect === null) {
      hide();
      return;
    }

    const topEdge = Math.min(fromRect.top, toRect.top);
    const bottomEdge = Math.max(fromRect.bottom, toRect.bottom);
    const centerX = (fromRect.left + toRect.right) / 2;

    toolbar.hidden = false;
    toolbar.classList.add('is-visible');

    const width = toolbar.offsetWidth > 0 ? toolbar.offsetWidth : 280;
    const height = toolbar.offsetHeight > 0 ? toolbar.offsetHeight : 34;

    const preferredTop = topEdge - height - 8;
    const finalTop = preferredTop >= 44 ? preferredTop : bottomEdge + 8;
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    const finalLeft = Math.max(8, Math.min(centerX - width / 2, maxLeft));

    toolbar.style.left = `${Math.round(finalLeft)}px`;
    toolbar.style.top = `${Math.round(finalTop)}px`;
  };

  const scheduleUpdate = (delay = 110) => {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = undefined;
      refreshNow();
    }, delay);
  };

  const onMouseUp = () => scheduleUpdate(80);
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      hide();
      return;
    }
    scheduleUpdate(120);
  };
  const onSelectionChange = () => scheduleUpdate(110);
  const onScroll = () => hide();

  document.addEventListener('mouseup', onMouseUp, true);
  document.addEventListener('keyup', onKeyUp, true);
  document.addEventListener('selectionchange', onSelectionChange, true);
  window.addEventListener('scroll', onScroll, true);

  return {
    refreshNow,
    dispose: () => {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      document.removeEventListener('mouseup', onMouseUp, true);
      document.removeEventListener('keyup', onKeyUp, true);
      document.removeEventListener('selectionchange', onSelectionChange, true);
      window.removeEventListener('scroll', onScroll, true);
      toolbar.remove();
    },
  };
}
