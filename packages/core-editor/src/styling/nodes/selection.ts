import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from '@codemirror/view';
import { EditorState, Range } from '@codemirror/state';
import { lineDecoRanges } from '../helper';

export type FocusModeScope = 'line' | 'sentence' | 'paragraph';

function configuredFocusScope(): FocusModeScope {
  const raw = (window.config as { focusModeScope?: unknown } | undefined)?.focusModeScope;
  if (raw === 'sentence' || raw === 'paragraph') {
    return raw;
  }
  return 'line';
}

/**
 * We only decorate active lines with a cm-md-activeIndicator layer,
 * use this extension to decorate all selected ranges.
 *
 * This is useful for implementing features like showing whitespaces for selections.
 */
export const selectedVisiblesDecoration = createViewPlugin('cm-selectedVisible', false);

/**
 * We only decorate active lines with a cm-md-activeIndicator layer,
 * use this extension to decorate all selected ranges.
 *
 * This is useful for implementing features like focus mode (supporting line, paragraph,
 * and sentence-level dimming).
 */
export const selectedLinesDecoration = createViewPlugin('cm-selectedLineRange', true);

function createViewPlugin(className: string, supportScope: boolean) {
  return ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    constructor(editor: EditorView) {
      window.editor = editor;
      this.decorations = createLineDecos(editor.state, className, supportScope);
    }

    update(update: ViewUpdate) {
      const scopeChanged = supportScope && update.transactions.some(tr => tr.reconfigured);
      // selectionSet is false when the selected text is cut
      if (!update.selectionSet && !update.docChanged && !scopeChanged) {
        return;
      }

      this.decorations = createLineDecos(update.state, className, supportScope);
    }
  }, { decorations: value => value.decorations });
}

function paragraphLineRanges(state: EditorState, from: number, to: number, className: string): Range<Decoration>[] {
  const doc = state.doc;
  let startLine = doc.lineAt(from).number;
  let endLine = doc.lineAt(to).number;

  while (startLine > 1 && doc.line(startLine - 1).text.trim() !== '') {
    startLine -= 1;
  }
  while (endLine < doc.lines && doc.line(endLine + 1).text.trim() !== '') {
    endLine += 1;
  }

  const out: Range<Decoration>[] = [];
  for (let lineNum = startLine; lineNum <= endLine; lineNum += 1) {
    const line = doc.line(lineNum);
    out.push(Decoration.line({ attributes: { class: className } }).range(line.from));
  }
  return out;
}

const SENTENCE_END_CHARS = new Set(['.', '!', '?', '。', '！', '？']);

function sentenceBoundsOnLine(text: string, cursorOffset: number): [number, number] {
  const clamped = Math.max(0, Math.min(cursorOffset, text.length));

  // If cursor sits right after terminal punctuation and spaces, step back into that sentence.
  let probe = clamped;
  while (probe > 0 && /\s/.test(text[probe - 1])) {
    probe -= 1;
  }
  if (probe > 0 && SENTENCE_END_CHARS.has(text[probe - 1])) {
    probe -= 1;
  }

  let start = 0;
  for (let i = probe - 1; i >= 0; i -= 1) {
    if (SENTENCE_END_CHARS.has(text[i])) {
      start = i + 1;
      break;
    }
  }
  while (start < text.length && /\s/.test(text[start])) {
    start += 1;
  }

  let end = text.length;
  for (let i = probe; i < text.length; i += 1) {
    if (SENTENCE_END_CHARS.has(text[i])) {
      end = i + 1;
      break;
    }
  }
  if (end < start) {
    return [0, text.length];
  }
  return [start, end];
}

function createLineDecos(state: EditorState, className: string, supportScope: boolean) {
  const ranges = state.selection.ranges;
  const scope: FocusModeScope = supportScope ? configuredFocusScope() : 'line';

  if (scope === 'paragraph') {
    const lineDecos = ranges.flatMap(range => paragraphLineRanges(state, range.from, range.to, className));
    return Decoration.set(lineDecos.sort((lhs, rhs) => lhs.from - rhs.from), true);
  }

  const decos: Range<Decoration>[] = [];
  for (const range of ranges) {
    decos.push(...lineDecoRanges(range.from, range.to, className));

    if (scope === 'sentence' && range.empty) {
      const line = state.doc.lineAt(range.from);
      if (line.text.trim() !== '') {
        const [sStart, sEnd] = sentenceBoundsOnLine(line.text, range.from - line.from);
        if (sStart > 0) {
          decos.push(Decoration.mark({ class: 'cm-focus-sentence-dim' }).range(line.from, line.from + sStart));
        }
        if (sEnd < line.text.length) {
          decos.push(Decoration.mark({ class: 'cm-focus-sentence-dim' }).range(line.from + sEnd, line.to));
        }
      }
    }
  }

  return Decoration.set(decos.sort((lhs, rhs) => lhs.from - rhs.from || lhs.value.startSide - rhs.value.startSide), true);
}
