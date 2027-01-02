import { Compartment, type Extension, StateEffect, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView } from '@codemirror/view';
import authoringCss from './authoring.css?inline';
import { ensureAuthoringStyles } from './authoringStore';
import { t } from '../i18n';

export type PosCategory = 'noun' | 'verb' | 'adjective' | 'adverb' | 'conjunction';

export interface PosSpan {
  from: number;
  to: number;
  category: PosCategory;
}

const ALL_CATEGORIES: readonly PosCategory[] = [
  'noun',
  'verb',
  'adjective',
  'adverb',
  'conjunction',
];

const CATEGORY_LABEL_KEYS: Record<PosCategory, string> = {
  noun: 'Nouns',
  verb: 'Verbs',
  adjective: 'Adjectives',
  adverb: 'Adverbs',
  conjunction: 'Conjunctions',
};

const CLASS_MAP: Record<PosCategory, string> = {
  noun: 'cm-pos-noun',
  verb: 'cm-pos-verb',
  adjective: 'cm-pos-adjective',
  adverb: 'cm-pos-adverb',
  conjunction: 'cm-pos-conjunction',
};

const posCompartment = new Compartment();
const setPosDecorationsEffect = StateEffect.define<DecorationSet>();

const posDecorationField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setPosDecorationsEffect)) {
        return effect.value;
      }
    }
    return tr.docChanged ? value.map(tr.changes) : value;
  },
  provide: field => EditorView.decorations.from(field),
});

let posEnabled = false;
let activeCategories = new Set<PosCategory>(ALL_CATEGORIES);
let lastSpans: PosSpan[] = [];
let analysisSeq = 0;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let legendBarEl: HTMLElement | null = null;
let langListenerAttached = false;

function invokeHost(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  return (window as unknown as {
    __TAURI_INTERNALS__?: {
      invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
    };
  }).__TAURI_INTERNALS__?.invoke;
}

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

// Lightweight client-side heuristic fallback when native `analyze_parts_of_speech` is unavailable (e.g. Jest/web).
const EN_CONJUNCTIONS = new Set(['and', 'but', 'or', 'nor', 'for', 'yet', 'so', 'because', 'although', 'though', 'while', 'whereas', 'unless', 'since', 'if', 'whether', 'however', 'therefore', 'moreover']);
const EN_ADVERBS = new Set(['very', 'really', 'quite', 'almost', 'always', 'never', 'often', 'sometimes', 'already', 'still', 'just', 'also', 'soon', 'now', 'here', 'there', 'well', 'fast', 'too', 'only', 'even', 'perhaps', 'maybe']);
const EN_ADJECTIVES = new Set(['good', 'bad', 'new', 'old', 'big', 'small', 'large', 'little', 'long', 'short', 'high', 'low', 'fast', 'slow', 'quick', 'lazy', 'brown', 'dark', 'light', 'bright', 'quiet', 'strong', 'weak', 'happy', 'clean', 'clear', 'simple', 'easy', 'hard', 'important']);
const EN_VERBS = new Set(['is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did', 'go', 'goes', 'went', 'make', 'makes', 'made', 'run', 'runs', 'ran', 'jump', 'jumps', 'jumped', 'write', 'writes', 'wrote', 'read', 'reads', 'sleep', 'sleeps', 'slept', 'see', 'saw', 'think', 'know', 'take', 'give', 'find', 'use', 'work']);
const EN_SKIP = new Set(['the', 'a', 'an', 'this', 'that', 'these', 'those', 'my', 'your', 'his', 'her', 'its', 'our', 'their', 'in', 'on', 'at', 'to', 'of', 'with', 'from', 'by', 'as', 'into', 'over', 'under', 'after', 'before', 'between', 'through', 'about']);

const KO_CONJ = new Set(['그리고', '그러나', '하지만', '그런데', '또한', '그래서', '따라서', '그러므로', '또는', '혹은', '즉', '만약', '게다가', '반면', '그래도', '및']);
const KO_ADV = new Set(['매우', '아주', '정말', '너무', '가장', '조금', '이미', '아직', '항상', '자주', '가끔', '다시', '함께', '잘', '못', '더', '특히', '조용히', '빠르게', '천천히', '계속', '결국', '모두', '거의']);
const KO_ADJ = new Set(['빠른', '느린', '큰', '작은', '높은', '낮은', '좋은', '나쁜', '새로운', '아름다운', '따뜻한', '차가운', '조용한', '강한', '약한', '쉬운', '어려운', '중요한', '필요한', '가능한', '다양한', '간단한', '복잡한', '게으른', '갈색']);
const KO_PARTICLES = ['에서', '에게', '으로', '부터', '까지', '은', '는', '이', '가', '을', '를', '의', '에', '로', '와', '과', '도', '만'];

export function analyzePosFallback(text: string): PosSpan[] {
  const spans: PosSpan[] = [];
  const excluded: Array<[number, number]> = [];
  const codeRe = /```[\s\S]*?```|`[^`\n]+`|https?:\/\/[^\s<>)\]]+/g;
  let cm: RegExpExecArray | null;
  while ((cm = codeRe.exec(text)) !== null) {
    excluded.push([cm.index, cm.index + cm[0].length]);
  }
  const isExcluded = (from: number, to: number) =>
    excluded.some(([s, e]) => from < e && to > s);

  const wordRe = /[A-Za-z]+|[가-힣]+/g;
  let wm: RegExpExecArray | null;
  while ((wm = wordRe.exec(text)) !== null) {
    const word = wm[0];
    const from = wm.index;
    const to = from + word.length;
    if (isExcluded(from, to)) {
      continue;
    }

    if (/[가-힣]/.test(word)) {
      if (KO_CONJ.has(word)) {
        spans.push({ from, to, category: 'conjunction' });
      } else if (KO_ADV.has(word) || (word.length >= 3 && /(?:게|히|적으로)$/.test(word))) {
        spans.push({ from, to, category: 'adverb' });
      } else if (KO_ADJ.has(word) || (word.length >= 3 && /(?:러운|로운|적인)$/.test(word))) {
        spans.push({ from, to, category: 'adjective' });
      } else if (/(?:었다|았다|였다|한다|된다|있다|없다|넘고|하고|되고|하는|되는|습니다)$/.test(word)) {
        spans.push({ from, to, category: 'verb' });
      } else {
        const p = KO_PARTICLES.find(pt => word.endsWith(pt) && word.length > pt.length);
        const end = p !== undefined ? to - p.length : to;
        if (end - from >= 1 && (p !== undefined || word.length >= 2)) {
          spans.push({ from, to: end, category: 'noun' });
        }
      }
      continue;
    }

    const lower = word.toLowerCase();
    if (EN_SKIP.has(lower) || lower.length <= 1) {
      continue;
    }
    if (EN_CONJUNCTIONS.has(lower)) {
      spans.push({ from, to, category: 'conjunction' });
    } else if (EN_ADVERBS.has(lower) || (lower.length > 4 && lower.endsWith('ly'))) {
      spans.push({ from, to, category: 'adverb' });
    } else if (EN_ADJECTIVES.has(lower) || (lower.length > 5 && /(?:ful|less|ous|ive|able|ible|al)$/.test(lower))) {
      spans.push({ from, to, category: 'adjective' });
    } else if (EN_VERBS.has(lower) || (lower.length > 4 && /(?:ed|ing)$/.test(lower))) {
      spans.push({ from, to, category: 'verb' });
    } else {
      spans.push({ from, to, category: 'noun' });
    }
  }
  return spans;
}

function isValidCategory(value: unknown): value is PosCategory {
  return typeof value === 'string' && (ALL_CATEGORIES as readonly string[]).includes(value);
}

function buildDecorations(spans: PosSpan[], docLength: number): DecorationSet {
  const ranges = spans
    .filter(s => activeCategories.has(s.category) && s.from >= 0 && s.to > s.from && s.to <= docLength)
    .sort((a, b) => a.from - b.from || a.to - b.to)
    .map(s => Decoration.mark({ class: CLASS_MAP[s.category] }).range(s.from, s.to));
  return Decoration.set(ranges, true);
}

function applySpansToEditor(view: EditorView, spans: PosSpan[]): void {
  view.dispatch({
    effects: setPosDecorationsEffect.of(buildDecorations(spans, view.state.doc.length)),
  });
}

function renderLegendBar(): void {
  if (!posEnabled) {
    legendBarEl?.remove();
    legendBarEl = null;
    return;
  }

  ensureAuthoringStyles(authoringCss);
  if (legendBarEl?.isConnected !== true) {
    legendBarEl = document.createElement('div');
    legendBarEl.className = 'sm-pos-bar';
    legendBarEl.setAttribute('role', 'toolbar');
    legendBarEl.setAttribute('aria-label', t('Parts of Speech Filter'));
    document.body.appendChild(legendBarEl);
  } else {
    legendBarEl.setAttribute('aria-label', t('Parts of Speech Filter'));
  }

  const counts: Record<PosCategory, number> = {
    noun: 0,
    verb: 0,
    adjective: 0,
    adverb: 0,
    conjunction: 0,
  };
  for (const s of lastSpans) {
    counts[s.category] += 1;
  }

  legendBarEl.innerHTML = '';
  for (const cat of ALL_CATEGORIES) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `sm-pos-chip${activeCategories.has(cat) ? ' is-active' : ''}`;
    chip.dataset.category = cat;
    chip.setAttribute('aria-pressed', String(activeCategories.has(cat)));

    const dot = document.createElement('span');
    dot.className = `sm-pos-dot is-${cat}`;
    const label = document.createElement('span');
    label.textContent = t(CATEGORY_LABEL_KEYS[cat]);
    const count = document.createElement('span');
    count.className = 'sm-pos-count';
    count.textContent = String(counts[cat]);

    chip.append(dot, label, count);
    chip.addEventListener('click', () => {
      if (activeCategories.has(cat)) {
        activeCategories.delete(cat);
      } else {
        activeCategories.add(cat);
      }
      const view = tryGetEditorView();
      if (view !== null) {
        applySpansToEditor(view, lastSpans);
      }
      renderLegendBar();
    });
    legendBarEl.appendChild(chip);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'sm-pos-close';
  closeBtn.textContent = '×';
  closeBtn.title = t('Close');
  closeBtn.setAttribute('aria-label', t('Close'));
  closeBtn.addEventListener('click', () => {
    setPosHighlightEnabled(false);
  });
  legendBarEl.appendChild(closeBtn);
}

async function runAnalysis(view: EditorView): Promise<void> {
  if (!posEnabled) {
    return;
  }
  const seq = ++analysisSeq;
  const text = view.state.doc.toString();
  const inv = invokeHost();
  let spans: PosSpan[] | null = null;

  if (typeof inv === 'function') {
    try {
      const raw = await inv('analyze_parts_of_speech', { text });
      if (Array.isArray(raw)) {
        const parsed: PosSpan[] = [];
        for (const item of raw) {
          if (typeof item !== 'object' || item === null) {
            continue;
          }
          const rec = item as { from?: unknown; to?: unknown; category?: unknown };
          if (typeof rec.from === 'number' && typeof rec.to === 'number' && isValidCategory(rec.category)) {
            parsed.push({ from: rec.from, to: rec.to, category: rec.category });
          }
        }
        spans = parsed;
      }
    } catch {
      spans = null;
    }
  }

  if (seq !== analysisSeq) {
    return;
  }

  lastSpans = spans ?? analyzePosFallback(text);
  const currentView = tryGetEditorView();
  if (currentView !== null) {
    applySpansToEditor(currentView, lastSpans);
  }
  renderLegendBar();
}

function scheduleAnalysis(view: EditorView, delay = 220): void {
  if (debounceTimer !== null) {
    clearTimeout(debounceTimer);
  }
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void runAnalysis(view);
  }, delay);
}

const posUpdateListener = EditorView.updateListener.of(update => {
  if (posEnabled && update.docChanged) {
    scheduleAnalysis(update.view, 220);
  }
});

export function posHighlightExtension(): Extension {
  return posCompartment.of(posEnabled ? [posDecorationField, posUpdateListener] : []);
}

export function isPosHighlightEnabled(): boolean {
  return posEnabled;
}

export function setPosHighlightEnabled(enabled: boolean): boolean {
  posEnabled = enabled;
  if (debounceTimer !== null) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  if (!langListenerAttached && typeof window !== 'undefined') {
    langListenerAttached = true;
    window.addEventListener('markedit-language-changed', () => {
      if (posEnabled) {
        renderLegendBar();
      }
    });
  }

  const view = tryGetEditorView();
  if (enabled) {
    ensureAuthoringStyles(authoringCss);
    activeCategories = new Set<PosCategory>(ALL_CATEGORIES);
    if (view !== null) {
      view.dispatch({
        effects: posCompartment.reconfigure([posDecorationField, posUpdateListener]),
      });
      renderLegendBar();
      void runAnalysis(view);
    } else {
      renderLegendBar();
    }
  } else {
    analysisSeq += 1;
    lastSpans = [];
    if (view !== null) {
      view.dispatch({
        effects: posCompartment.reconfigure([]),
      });
    }
    renderLegendBar();
  }
  return posEnabled;
}

export function togglePosHighlight(): boolean {
  return setPosHighlightEnabled(!posEnabled);
}
