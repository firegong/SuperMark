import { EditorState } from '@codemirror/state';
import { EditorSelection } from '@codemirror/state';

function getArrowMap(): Record<string, string> {
  const defaults: Record<string, string> = { '->': '→', '=>': '⇒' };
  try {
    const settings = (window as unknown as { MarkEdit?: { userSettings?: { arrowReplacements?: string } } }).MarkEdit?.userSettings;
    const raw = settings?.arrowReplacements;
    if (typeof raw === 'string' && raw.trim().length > 0) {
      const parsed = JSON.parse(raw) as unknown;
      if (typeof parsed === 'object' && parsed !== null) {
        return { ...defaults, ...parsed };
      }
    }
  } catch {
    // ignore malformed settings
  }
  return defaults;
}

function isEnabled(): boolean {
  const settings = (window as unknown as { MarkEdit?: { userSettings?: { autoArrows?: boolean } } }).MarkEdit?.userSettings;
  if (typeof settings?.autoArrows === 'boolean') {
    return settings.autoArrows;
  }
  const config = (window as unknown as { config?: { autoArrows?: boolean } }).config;
  if (typeof config?.autoArrows === 'boolean') {
    return config.autoArrows;
  }
  return true;
}

export const autoArrowsHandler = EditorState.transactionFilter.of(transaction => {
  if (!isEnabled()) {
    return transaction;
  }
  if (!transaction.isUserEvent('input.type')) {
    return transaction;
  }
  const state = transaction.startState;
  const selection = state.selection;
  if (selection.ranges.length !== 1 || !selection.main.empty) {
    return transaction;
  }

  const changes: { from: number; to: number; insert: string }[] = [];
  transaction.changes.iterChanges((from, to, _fromNew, _toNew, inserted) => {
    changes.push({ from, to, insert: inserted.toString() });
  });
  if (changes.length !== 1) {
    return transaction;
  }
  const change = changes[0];
  if (change.insert.length !== 1) {
    return transaction;
  }

  const newPos = transaction.newSelection.main.head;
  const doc = transaction.newDoc;
  const from = Math.max(0, newPos - 2);
  const two = doc.sliceString(from, newPos);
  const arrow = getArrowMap()[two] as string | undefined;
  if (arrow === undefined || arrow === '') {
    return transaction;
  }

  return [
    transaction,
    {
      changes: { from, to: newPos, insert: arrow },
      selection: EditorSelection.cursor(from + arrow.length),
      sequential: true,
    },
  ];
});
