import { Compartment, type Extension } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import authoringCss from './authoring.css?inline';
import { analyzeWritingStyle, ensureAuthoringStyles } from './authoringStore';

const styleCheckCompartment = new Compartment();
let styleCheckEnabled = false;

const CLASS_MAP = {
  'long-sentence': 'cm-style-long-sentence',
  repetition: 'cm-style-repetition',
  filler: 'cm-style-filler',
} as const;

function buildStyleDecorations(view: EditorView): DecorationSet {
  const text = view.state.doc.toString();
  const issues = analyzeWritingStyle(text);
  const decos = issues
    .filter(i => i.from >= 0 && i.to > i.from && i.to <= text.length)
    .map(i => Decoration.mark({
      class: CLASS_MAP[i.kind],
      attributes: { title: i.message },
    }).range(i.from, i.to));
  return Decoration.set(decos, true);
}

const styleCheckPlugin = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly view: EditorView) {
    this.decorations = buildStyleDecorations(view);
  }

  update(update: ViewUpdate): void {
    if (!update.docChanged) {
      return;
    }
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      this.decorations = buildStyleDecorations(this.view);
      this.view.dispatch({});
    }, 250);
  }

  destroy(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}, {
  decorations: plugin => plugin.decorations,
});

function tryGetEditorView(): EditorView | null {
  const candidate: unknown = (window as unknown as { editor?: unknown }).editor;
  if (typeof candidate !== 'object' || candidate === null) {
    return null;
  }
  const view = candidate as { dispatch?: unknown; state?: { doc?: unknown } };
  if (typeof view.dispatch !== 'function' || view.state?.doc === undefined) {
    return null;
  }
  return candidate as EditorView;
}

export function styleCheckExtension(): Extension {
  return styleCheckCompartment.of(styleCheckEnabled ? styleCheckPlugin : []);
}

export function isStyleCheckEnabled(): boolean {
  return styleCheckEnabled;
}

export function setStyleCheckEnabled(enabled: boolean): boolean {
  styleCheckEnabled = enabled;
  if (enabled) {
    ensureAuthoringStyles(authoringCss);
  }
  const editor = tryGetEditorView();
  if (editor !== null) {
    editor.dispatch({
      effects: styleCheckCompartment.reconfigure(enabled ? styleCheckPlugin : []),
    });
  }
  return styleCheckEnabled;
}

export function toggleStyleCheck(): boolean {
  return setStyleCheckEnabled(!styleCheckEnabled);
}
