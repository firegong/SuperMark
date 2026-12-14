import { createButton, createElement } from './utils';
import {
  ConflictResolution,
  resolveThreeWayMerge,
  threeWayMerge,
} from '../modules/diff/threeWayMerge';

export type ExternalChangeAction =
  | { type: 'apply-merge'; text: string }
  | { type: 'reload-disk' }
  | { type: 'keep-mine' };

export interface ExternalChangeModalOptions {
  filePath: string;
  baseText: string;
  mineText: string;
  diskText: string;
}

export interface ExternalChangeModalController {
  readonly element: HTMLElement;
  readonly promise: Promise<ExternalChangeAction>;
  focus(): void;
  close(): void;
}

export function createExternalChangeModal(
  options: ExternalChangeModalOptions,
  onClose: () => void,
): ExternalChangeModalController {
  const mergeResult = threeWayMerge(options.baseText, options.mineText, options.diskText);
  const resolutions = new Map<number, ConflictResolution>();
  for (const chunk of mergeResult.chunks) {
    if (chunk.kind === 'conflict') {
      resolutions.set(chunk.id, 'disk');
    }
  }

  let resolvePromise: (action: ExternalChangeAction) => void;
  const promise = new Promise<ExternalChangeAction>(resolve => {
    resolvePromise = resolve;
  });

  let settled = false;
  const close = (action: ExternalChangeAction = { type: 'keep-mine' }) => {
    if (settled) {
      return;
    }
    settled = true;
    document.removeEventListener('keydown', onKeyDown, true);
    backdrop.remove();
    onClose();
    resolvePromise(action);
  };

  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop');
  backdrop.addEventListener('click', event => {
    if (event.target === backdrop) {
      close({ type: 'keep-mine' });
    }
  });

  const dialog = createElement('div', 'markedit-chrome-panel markedit-chrome-modal markedit-merge-modal', backdrop);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');

  const fileName = options.filePath.split(/[\\/]/).pop() ?? options.filePath;
  createElement('div', 'markedit-chrome-modal-title', dialog, `External Change Detected — ${fileName}`);

  const summaryText = mergeResult.conflictCount === 0
    ? 'Your unsaved edits and the changes on disk do not overlap and can be merged automatically.'
    : `${mergeResult.conflictCount} overlapping section(s) found between your unsaved edits and disk. Choose how to resolve each chunk.`;
  createElement('div', 'markedit-chrome-modal-message', dialog, summaryText);

  const chunksContainer = createElement('div', 'markedit-merge-chunks', dialog);
  const changedChunks = mergeResult.chunks.filter(c => c.kind !== 'equal');

  if (changedChunks.length === 0) {
    createElement('div', 'markedit-merge-empty', chunksContainer, 'Both versions match after line normalization.');
  } else {
    for (const chunk of changedChunks) {
      const card = createElement('div', `markedit-merge-chunk is-${chunk.kind}`, chunksContainer);
      const header = createElement('div', 'markedit-merge-chunk-header', card);
      const badgeLabel = chunk.kind === 'conflict'
        ? `Conflict near line ${chunk.baseStartLine}`
        : chunk.kind === 'disk'
          ? `Disk edit near line ${chunk.baseStartLine} (auto-merged)`
          : chunk.kind === 'mine'
            ? `Your edit near line ${chunk.baseStartLine} (auto-kept)`
            : `Identical edit near line ${chunk.baseStartLine}`;
      createElement('span', 'markedit-merge-chunk-title', header, badgeLabel);

      if (chunk.kind === 'conflict') {
        const actions = createElement('div', 'markedit-merge-chunk-actions', header);
        const choiceButtons: Array<{ choice: ConflictResolution; button: HTMLButtonElement }> = [];
        const updateChoiceUI = () => {
          const active = resolutions.get(chunk.id) ?? 'disk';
          for (const entry of choiceButtons) {
            entry.button.classList.toggle('is-selected', entry.choice === active);
          }
        };

        const optionsList: Array<[ConflictResolution, string]> = [
          ['mine', 'Use Mine'],
          ['disk', 'Use Disk'],
          ['both', 'Keep Both'],
        ];
        for (const [choice, label] of optionsList) {
          const btn = createButton(label, () => {
            resolutions.set(chunk.id, choice);
            updateChoiceUI();
          }, 'markedit-chrome-button markedit-merge-choice-btn');
          actions.appendChild(btn);
          choiceButtons.push({ choice, button: btn });
        }
        updateChoiceUI();
      }

      const columns = createElement('div', 'markedit-merge-columns', card);
      if (chunk.kind === 'conflict' || chunk.kind === 'mine' || chunk.kind === 'both') {
        const mineCol = createElement('div', 'markedit-merge-side is-mine', columns);
        createElement('div', 'markedit-merge-side-label', mineCol, 'Yours');
        createElement('pre', 'markedit-merge-code', mineCol, chunk.mineLines.join('\n') || '(empty)');
      }
      if (chunk.kind === 'conflict' || chunk.kind === 'disk' || chunk.kind === 'both') {
        const diskCol = createElement('div', 'markedit-merge-side is-disk', columns);
        createElement('div', 'markedit-merge-side-label', diskCol, 'Disk');
        createElement('pre', 'markedit-merge-code', diskCol, chunk.diskLines.join('\n') || '(empty)');
      }
    }
  }

  const footer = createElement('div', 'markedit-chrome-modal-footer', dialog);
  const applyButton = createButton(
    mergeResult.conflictCount === 0 ? 'Auto-Merge & Apply' : 'Apply Merge',
    () => close({ type: 'apply-merge', text: resolveThreeWayMerge(mergeResult, resolutions) }),
    'markedit-chrome-button markedit-chrome-action-button',
  );
  const reloadButton = createButton(
    'Reload Disk (Backup Mine)',
    () => close({ type: 'reload-disk' }),
    'markedit-chrome-button',
  );
  const keepButton = createButton(
    'Keep Mine',
    () => close({ type: 'keep-mine' }),
    'markedit-chrome-button',
  );
  footer.append(applyButton, reloadButton, keepButton);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      close({ type: 'keep-mine' });
      event.preventDefault();
      event.stopPropagation();
    }
  };
  document.addEventListener('keydown', onKeyDown, true);

  return {
    element: backdrop,
    promise,
    focus: () => applyButton.focus(),
    close: () => close({ type: 'keep-mine' }),
  };
}
