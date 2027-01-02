import { RangeSet, RangeSetBuilder, StateEffect, StateField, type Extension } from '@codemirror/state';
import { EditorView, GutterMarker, ViewPlugin, gutter, type ViewUpdate } from '@codemirror/view';
import { getDocumentPath, onDocumentPathChange } from '../../common/documentPath';
import { tryGetEditor } from '../../common/utils';
import {
  authoringRelativePath,
  computeLineDiff,
  currentAuthoringFolder,
  ensureAuthoringStateLoaded,
  getCachedAuthoringState,
  normalizeAuthoringPath,
  type AuthoringRevisionSet,
} from './authoringStore';

class RevisionBarMarker extends GutterMarker {
  constructor(private readonly color: string, private readonly title: string) {
    super();
  }

  toDOM(): HTMLElement {
    const el = document.createElement('div');
    el.className = 'cm-revision-bar';
    el.style.background = this.color;
    el.title = this.title;
    return el;
  }

  eq(other: RevisionBarMarker): boolean {
    return this.color === other.color && this.title === other.title;
  }
}

const setRevisionMarkers = StateEffect.define<RangeSet<GutterMarker>>();

const revisionMarkersField = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setRevisionMarkers)) {
        return effect.value;
      }
    }
    return value.map(tr.changes);
  },
});

export function computeRevisionChangedLines(baseline: string, current: string): Set<number> {
  const changed = new Set<number>();
  const diff = computeLineDiff(baseline, current);
  for (const row of diff) {
    if (row.type === 'add' && row.newLine !== undefined) {
      changed.add(row.newLine);
    }
  }
  return changed;
}

export function getActiveRevisionSet(): AuthoringRevisionSet | null {
  const state = getCachedAuthoringState();
  if (state.activeRevisionSetId === null) {
    return null;
  }
  return state.revisionSets.find(s => s.id === state.activeRevisionSetId) ?? null;
}

export function resolveRevisionBaseline(
  revSet: AuthoringRevisionSet,
  docPath: string | null,
): string | undefined {
  if (docPath === null) {
    return undefined;
  }
  const normFull = normalizeAuthoringPath(docPath);
  const rel = authoringRelativePath(docPath, currentAuthoringFolder());
  return revSet.baselineByPath[normFull] ?? revSet.baselineByPath[rel];
}

export function isRevisionModeActive(): boolean {
  return getActiveRevisionSet() !== null;
}

function buildMarkersForView(view: EditorView): RangeSet<GutterMarker> {
  const revSet = getActiveRevisionSet();
  if (revSet === null) {
    return RangeSet.empty;
  }
  const baseline = resolveRevisionBaseline(revSet, getDocumentPath());
  if (baseline === undefined) {
    return RangeSet.empty;
  }
  const changed = computeRevisionChangedLines(baseline, view.state.doc.toString());
  if (changed.size === 0) {
    return RangeSet.empty;
  }
  const builder = new RangeSetBuilder<GutterMarker>();
  const marker = new RevisionBarMarker(revSet.color, revSet.name);
  const sorted = [...changed].sort((a, b) => a - b);
  for (const lineNo of sorted) {
    if (lineNo >= 1 && lineNo <= view.state.doc.lines) {
      const line = view.state.doc.line(lineNo);
      builder.add(line.from, line.from, marker);
    }
  }
  return builder.finish();
}

export function refreshRevisionGutter(): void {
  const editor = tryGetEditor();
  if (editor === null) {
    return;
  }
  editor.dispatch({
    effects: setRevisionMarkers.of(buildMarkersForView(editor)),
  });
}

let listenersAttached = false;

export function revisionModeExtension(): Extension {
  const plugin = ViewPlugin.fromClass(class {
    private timer: ReturnType<typeof setTimeout> | null = null;

    constructor(private readonly view: EditorView) {
      if (!listenersAttached && typeof window !== 'undefined') {
        listenersAttached = true;
        window.addEventListener('markedit-authoring-state-changed', () => refreshRevisionGutter());
        onDocumentPathChange(() => refreshRevisionGutter());
      }
      void ensureAuthoringStateLoaded().then(() => {
        refreshRevisionGutter();
        return undefined;
      });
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
        this.view.dispatch({
          effects: setRevisionMarkers.of(buildMarkersForView(this.view)),
        });
      }, 160);
    }

    destroy(): void {
      if (this.timer !== null) {
        clearTimeout(this.timer);
      }
    }
  });

  const revGutter = gutter({
    class: 'cm-revision-gutter',
    markers: view => view.state.field(revisionMarkersField),
    initialSpacer: () => new RevisionBarMarker('transparent', ''),
  });

  return [revisionMarkersField, revGutter, plugin];
}
