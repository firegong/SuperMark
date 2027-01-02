import { getUiLanguage, t, type UiLanguage } from '../i18n';

export type AuthoringStatus = 'todo' | 'draft' | 'revise' | 'final';
export type AuthoringLabel = 'none' | 'blue' | 'green' | 'amber' | 'rose' | 'purple' | 'gray';

export interface AuthoringMeta {
  synopsis: string;
  status: AuthoringStatus;
  label: AuthoringLabel;
  targetWords: number | null;
}

export interface AuthoringComment {
  id: string;
  quote: string;
  text: string;
  createdAt: string;
  resolved: boolean;
}

export interface GlossaryEntry {
  id: string;
  term: string;
  note: string;
}

export interface SprintRecord {
  date: string;
  minutes: number;
  wordsAdded: number;
}

export interface AuthoringAlternateTake {
  id: string;
  label: string;
  text: string;
  createdAt: string;
}

export interface AuthoringAlternateGroup {
  id: string;
  title: string;
  activeIndex: number;
  takes: AuthoringAlternateTake[];
}

export interface AuthoringRevisionSet {
  id: string;
  name: string;
  color: string;
  createdAt: string;
  baselineByPath: Record<string, string>;
}

export interface AuthoringWorkspaceState {
  folderOrder: Record<string, string[]>;
  docNotes: Record<string, string>;
  docComments: Record<string, AuthoringComment[]>;
  docAlternates: Record<string, AuthoringAlternateGroup[]>;
  projectNotes: string;
  glossary: GlossaryEntry[];
  projectTargetWords: number | null;
  deadlineIso: string;
  dailyCounts: Record<string, number>;
  sprints: SprintRecord[];
  revisionSets: AuthoringRevisionSet[];
  activeRevisionSetId: string | null;
}

export interface AuthoringSnapshot {
  id: string;
  path: string;
  title: string;
  createdAt: string;
  wordCount: number;
  text: string;
}

export interface DiffLine {
  type: 'same' | 'add' | 'del';
  text: string;
  oldLine?: number;
  newLine?: number;
}

export interface StyleIssue {
  from: number;
  to: number;
  kind: 'long-sentence' | 'repetition' | 'filler';
  message: string;
}

export const AUTHORING_STYLE_ID = 'supermark-authoring-styles';

export type AuthoringUiLanguage = UiLanguage;

export function getAuthoringUiLanguage(): AuthoringUiLanguage {
  return getUiLanguage();
}

export function authoringText(ko: string, en: string): string {
  return t(en, { ko });
}

export function getAuthoringStatusOptions(): ReadonlyArray<{ id: AuthoringStatus; label: string }> {
  return [
    { id: 'todo', label: authoringText('초고 전', 'To Do') },
    { id: 'draft', label: authoringText('초고', 'Draft') },
    { id: 'revise', label: authoringText('퇴고 중', 'Revising') },
    { id: 'final', label: authoringText('완료', 'Final') },
  ];
}

export function getAuthoringLabelOptions(): ReadonlyArray<{ id: AuthoringLabel; label: string; color: string }> {
  return [
    { id: 'none', label: authoringText('없음', 'None'), color: 'transparent' },
    { id: 'blue', label: authoringText('파랑', 'Blue'), color: '#2563eb' },
    { id: 'green', label: authoringText('초록', 'Green'), color: '#16a34a' },
    { id: 'amber', label: authoringText('주황', 'Amber'), color: '#d97706' },
    { id: 'rose', label: authoringText('장미', 'Rose'), color: '#e11d48' },
    { id: 'purple', label: authoringText('보라', 'Purple'), color: '#7c3aed' },
    { id: 'gray', label: authoringText('회색', 'Gray'), color: '#6b7280' },
  ];
}

export function getRevisionColorOptions(): ReadonlyArray<{ id: string; label: string; color: string }> {
  return [
    { id: 'blue', label: authoringText('파랑', 'Blue'), color: '#2563eb' },
    { id: 'pink', label: authoringText('분홍', 'Pink'), color: '#db2777' },
    { id: 'yellow', label: authoringText('노랑', 'Yellow'), color: '#ca8a04' },
    { id: 'green', label: authoringText('초록', 'Green'), color: '#16a34a' },
    { id: 'purple', label: authoringText('보라', 'Purple'), color: '#7c3aed' },
  ];
}

export function swapAlternateTextInDoc(
  docText: string,
  currentTakeText: string,
  nextTakeText: string,
): { updated: string; replaced: boolean } {
  if (currentTakeText.length === 0) {
    return { updated: docText, replaced: false };
  }
  const idx = docText.indexOf(currentTakeText);
  if (idx < 0) {
    return { updated: docText, replaced: false };
  }
  return {
    updated: `${docText.slice(0, idx)}${nextTakeText}${docText.slice(idx + currentTakeText.length)}`,
    replaced: true,
  };
}

export function createEmptyAuthoringState(): AuthoringWorkspaceState {
  return {
    folderOrder: {},
    docNotes: {},
    docComments: {},
    docAlternates: {},
    projectNotes: '',
    glossary: [],
    projectTargetWords: null,
    deadlineIso: '',
    dailyCounts: {},
    sprints: [],
    revisionSets: [],
    activeRevisionSetId: null,
  };
}

export function todayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function invokeAuthoringBridge(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  return (window as unknown as {
    __TAURI_INTERNALS__?: {
      invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
    };
  }).__TAURI_INTERNALS__?.invoke;
}

export function currentAuthoringFolder(): string | null {
  const value = (window as unknown as { __markeditCurrentFolderPath?: unknown }).__markeditCurrentFolderPath;
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

export function normalizeAuthoringPath(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+/g, '/');
}

export function authoringRelativePath(fullPath: string, folderPath: string | null): string {
  const normFull = normalizeAuthoringPath(fullPath);
  if (folderPath === null || folderPath.trim().length === 0) {
    return normFull;
  }
  const normFolder = normalizeAuthoringPath(folderPath).replace(/\/+$/, '');
  if (normFull.startsWith(`${normFolder}/`)) {
    return normFull.slice(normFolder.length + 1);
  }
  return normFull;
}

export function ensureAuthoringStyles(cssText: string): void {
  if (document.getElementById(AUTHORING_STYLE_ID) !== null) {
    return;
  }
  const style = document.createElement('style');
  style.id = AUTHORING_STYLE_ID;
  style.textContent = cssText;
  (document.head as HTMLElement | null ?? document.documentElement).appendChild(style);
}

export function generateAuthoringId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

// -----------------------------------------------------------------------------
// YAML Frontmatter Authoring Metadata
// -----------------------------------------------------------------------------

const FRONTMATTER_REGEX = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

function unquoteYaml(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2)
    || (trimmed.startsWith('\'') && trimmed.endsWith('\'') && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, '\n');
  }
  return trimmed;
}

function quoteYamlIfNeeded(value: string): string {
  const cleaned = value.replace(/\r?\n/g, ' ').trim();
  if (cleaned === '') {
    return '""';
  }
  if (/[:#"']|[[\]{},&*?|>!%@`]|^\s|\s$/.test(cleaned)) {
    return `"${cleaned.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return cleaned;
}

function normalizeStatus(raw: string): AuthoringStatus {
  const val = raw.trim().toLowerCase();
  if (val === 'todo' || val === 'draft' || val === 'revise' || val === 'final') {
    return val;
  }
  return 'todo';
}

function normalizeLabel(raw: string): AuthoringLabel {
  const val = raw.trim().toLowerCase();
  if (
    val === 'none'
    || val === 'blue'
    || val === 'green'
    || val === 'amber'
    || val === 'rose'
    || val === 'purple'
    || val === 'gray'
  ) {
    return val;
  }
  return 'none';
}

export function stripYamlFrontmatter(markdown: string): string {
  const match = FRONTMATTER_REGEX.exec(markdown);
  return match === null ? markdown : markdown.slice(match[0].length);
}

export function parseAuthoringMeta(markdown: string): AuthoringMeta {
  const meta: AuthoringMeta = {
    synopsis: '',
    status: 'todo',
    label: 'none',
    targetWords: null,
  };
  const match = FRONTMATTER_REGEX.exec(markdown);
  if (match === null) {
    return meta;
  }
  for (const line of match[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (kv === null) {
      continue;
    }
    const key = kv[1].toLowerCase();
    const value = unquoteYaml(kv[2]);
    if (key === 'synopsis') {
      meta.synopsis = value;
    } else if (key === 'status') {
      meta.status = normalizeStatus(value);
    } else if (key === 'label') {
      meta.label = normalizeLabel(value);
    } else if (key === 'target_words') {
      const parsed = Number(value);
      meta.targetWords = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
    }
  }
  return meta;
}

export function updateYamlAuthoringMeta(markdown: string, patch: Partial<AuthoringMeta>): string {
  const entriesToSet: Array<[string, string | null]> = [];
  if (patch.synopsis !== undefined) {
    const clean = patch.synopsis.trim();
    entriesToSet.push(['synopsis', clean.length > 0 ? quoteYamlIfNeeded(clean) : null]);
  }
  if (patch.status !== undefined) {
    entriesToSet.push(['status', patch.status]);
  }
  if (patch.label !== undefined) {
    entriesToSet.push(['label', patch.label === 'none' ? null : patch.label]);
  }
  if (patch.targetWords !== undefined) {
    const valid = patch.targetWords !== null && Number.isFinite(patch.targetWords) && patch.targetWords > 0
      ? String(Math.round(patch.targetWords))
      : null;
    entriesToSet.push(['target_words', valid]);
  }

  if (entriesToSet.length === 0) {
    return markdown;
  }

  const newline = markdown.includes('\r\n') ? '\r\n' : '\n';
  const match = FRONTMATTER_REGEX.exec(markdown);
  if (match === null) {
    const lines = entriesToSet
      .filter((entry): entry is [string, string] => entry[1] !== null)
      .map(([k, v]) => `${k}: ${v}`);
    if (lines.length === 0) {
      return markdown;
    }
    return `---${newline}${lines.join(newline)}${newline}---${newline}${newline}${markdown}`;
  }

  const body = markdown.slice(match[0].length);
  const yamlLines = match[1].split(/\r?\n/);
  const seenKeys = new Set<string>();
  const nextLines: string[] = [];

  const patchMap = new Map<string, string | null>(entriesToSet);
  for (const line of yamlLines) {
    const kv = /^([A-Za-z0-9_-]+)\s*:/.exec(line);
    if (kv === null) {
      nextLines.push(line);
      continue;
    }
    const key = kv[1].toLowerCase();
    if (patchMap.has(key)) {
      seenKeys.add(key);
      const nextVal = patchMap.get(key) ?? null;
      if (nextVal !== null) {
        nextLines.push(`${kv[1]}: ${nextVal}`);
      }
    } else {
      nextLines.push(line);
    }
  }

  for (const [k, v] of entriesToSet) {
    if (!seenKeys.has(k) && v !== null) {
      nextLines.push(`${k}: ${v}`);
    }
  }

  if (nextLines.length === 0) {
    return body;
  }
  return `---${newline}${nextLines.join(newline)}${newline}---${newline}${body}`;
}

export function extractDocumentTitle(markdown: string, fallbackName: string): string {
  const body = stripYamlFrontmatter(markdown);
  const h1 = /^#\s+(.+?)\s*#*\s*$/m.exec(body);
  if (h1 !== null && h1[1].trim().length > 0) {
    return h1[1].trim();
  }
  return fallbackName.replace(/\.[^.]+$/, '');
}

export function countAuthoringWords(markdown: string): number {
  const body = stripYamlFrontmatter(markdown);
  if (body.trim().length === 0) {
    return 0;
  }
  const cjkRegex = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
  const cjkCount = body.match(cjkRegex)?.length ?? 0;
  const nonCjk = body.replace(cjkRegex, ' ').trim();
  const wsWords = nonCjk.length === 0 ? 0 : nonCjk.split(/\s+/).length;
  return wsWords + cjkCount;
}

// -----------------------------------------------------------------------------
// LCS Line Diff (Snapshots)
// -----------------------------------------------------------------------------

const MAX_LCS_CELLS = 250_000;

export function computeLineDiff(oldText: string, newText: string): DiffLine[] {
  const oldLines = oldText.length === 0 ? [] : oldText.split(/\r?\n/);
  const newLines = newText.length === 0 ? [] : newText.split(/\r?\n/);

  if (oldLines.length === 0 && newLines.length === 0) {
    return [];
  }

  let prefix = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) {
    prefix += 1;
  }

  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (oldEnd > prefix && newEnd > prefix && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
    oldEnd -= 1;
    newEnd -= 1;
  }

  const out: DiffLine[] = [];
  for (let i = 0; i < prefix; i += 1) {
    out.push({ type: 'same', text: oldLines[i], oldLine: i + 1, newLine: i + 1 });
  }

  const midOld = oldLines.slice(prefix, oldEnd);
  const midNew = newLines.slice(prefix, newEnd);
  const m = midOld.length;
  const n = midNew.length;

  if (m === 0) {
    for (let j = 0; j < n; j += 1) {
      out.push({ type: 'add', text: midNew[j], newLine: prefix + j + 1 });
    }
  } else if (n === 0) {
    for (let i = 0; i < m; i += 1) {
      out.push({ type: 'del', text: midOld[i], oldLine: prefix + i + 1 });
    }
  } else if (m * n > MAX_LCS_CELLS) {
    for (let i = 0; i < m; i += 1) {
      out.push({ type: 'del', text: midOld[i], oldLine: prefix + i + 1 });
    }
    for (let j = 0; j < n; j += 1) {
      out.push({ type: 'add', text: midNew[j], newLine: prefix + j + 1 });
    }
  } else {
    const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
    for (let i = m - 1; i >= 0; i -= 1) {
      for (let j = n - 1; j >= 0; j -= 1) {
        dp[i][j] = midOld[i] === midNew[j]
          ? dp[i + 1][j + 1] + 1
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midOld[i] === midNew[j]) {
        out.push({ type: 'same', text: midOld[i], oldLine: prefix + i + 1, newLine: prefix + j + 1 });
        i += 1;
        j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        out.push({ type: 'del', text: midOld[i], oldLine: prefix + i + 1 });
        i += 1;
      } else {
        out.push({ type: 'add', text: midNew[j], newLine: prefix + j + 1 });
        j += 1;
      }
    }
    while (i < m) {
      out.push({ type: 'del', text: midOld[i], oldLine: prefix + i + 1 });
      i += 1;
    }
    while (j < n) {
      out.push({ type: 'add', text: midNew[j], newLine: prefix + j + 1 });
      j += 1;
    }
  }

  const tailCount = oldLines.length - oldEnd;
  for (let k = 0; k < tailCount; k += 1) {
    out.push({
      type: 'same',
      text: oldLines[oldEnd + k],
      oldLine: oldEnd + k + 1,
      newLine: newEnd + k + 1,
    });
  }

  return out;
}

// -----------------------------------------------------------------------------
// Writing Style Analysis (Long Sentences, Repetitions, Fillers)
// -----------------------------------------------------------------------------

const STYLE_STOPWORDS = new Set([
  '그리고', '그러나', '하지만', '그래서', '또한', '때문', '있다', '있는', '한다', '하는', '된다',
  '되는', '이다', '있는', '없는', '위해', '통해', '대한', '대해', '같은', '것을', '것이', '것이다',
  'this', 'that', 'with', 'from', 'have', 'been', 'were', 'they', 'their', 'about', 'which',
  'when', 'what', 'where', 'there', 'would', 'could', 'should', 'into', 'than', 'then', 'also',
  'some', 'more', 'most', 'only', 'such', 'each', 'many', 'other',
]);

const FILLER_PATTERNS: ReadonlyArray<{ regex: RegExp; label: () => string }> = [
  { regex: /것이다/g, label: () => authoringText('군더더기 표현: "것이다"', 'Filler phrasing: "것이다"') },
  { regex: /에\s*있어서/g, label: () => authoringText('번역투 표현: "에 있어서"', 'Wordy phrasing: "에 있어서"') },
  { regex: /매우\s+/g, label: () => authoringText('강조 부사: "매우"', 'Weak intensifier: "매우"') },
  { regex: /정말\s+/g, label: () => authoringText('강조 부사: "정말"', 'Weak intensifier: "정말"') },
  { regex: /굉장히\s+/g, label: () => authoringText('강조 부사: "굉장히"', 'Weak intensifier: "굉장히"') },
  { regex: /하게\s*되다/g, label: () => authoringText('피동/우회 표현: "하게 되다"', 'Indirect phrasing: "하게 되다"') },
  { regex: /적인\s+/g, label: () => authoringText('접미사 표현: "적인"', 'Modifier suffix: "적인"') },
  { regex: /\b(?:very|really|just|actually|basically|in order to)\b/gi, label: () => authoringText('약한/군더더기 표현', 'Weak/filler phrasing') },
];

export function analyzeWritingStyle(text: string): StyleIssue[] {
  const issues: StyleIssue[] = [];
  if (text.trim().length === 0) {
    return issues;
  }

  let bodyStart = 0;
  const fmMatch = FRONTMATTER_REGEX.exec(text);
  if (fmMatch !== null) {
    bodyStart = fmMatch[0].length;
  }

  // Split text into non-code blocks tracking exact character offsets.
  let offset = bodyStart;
  let inFence = false;
  const proseChunks: Array<{ start: number; text: string }> = [];
  let paraStart = -1;
  let paraEnd = -1;

  const flushParagraph = () => {
    if (paraStart >= 0 && paraEnd > paraStart) {
      proseChunks.push({ start: paraStart, text: text.slice(paraStart, paraEnd) });
    }
    paraStart = -1;
    paraEnd = -1;
  };

  const lines = text.slice(bodyStart).split(/(\r?\n)/);
  for (let idx = 0; idx < lines.length; idx += 2) {
    const line = lines[idx];
    const br = lines[idx + 1] ?? '';
    const trimmed = line.trim();
    const lineStart = offset;
    const lineEnd = lineStart + line.length;
    offset = lineEnd + br.length;

    if (/^(`{3,}|~{3,})/.test(trimmed)) {
      flushParagraph();
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      continue;
    }
    if (trimmed === '' || /^#{1,6}\s/.test(trimmed)) {
      flushParagraph();
      continue;
    }
    if (paraStart === -1) {
      paraStart = lineStart;
    }
    paraEnd = lineEnd;
  }
  flushParagraph();

  for (const chunk of proseChunks) {
    // 1. Long sentences (>= 120 chars or >= 35 whitespace words)
    const sentenceRegex = /[^.!?\n]+[.!?]?/g;
    let sm: RegExpExecArray | null = sentenceRegex.exec(chunk.text);
    while (sm !== null) {
      const raw = sm[0];
      const leadingWs = raw.length - raw.trimStart().length;
      const trimmed = raw.trim();
      if (trimmed.length > 0) {
        const words = trimmed.split(/\s+/).filter(Boolean).length;
        if (trimmed.length >= 120 || words >= 35) {
          const from = chunk.start + sm.index + leadingWs;
          const to = from + trimmed.length;
          issues.push({
            from,
            to,
            kind: 'long-sentence',
            message: authoringText(
              `긴 문장 (${trimmed.length}자 / ${words}어절) — 나누기를 고려해 보세요.`,
              `Long sentence (${trimmed.length} chars / ${words} words) — consider splitting.`,
            ),
          });
        }
      }
      sm = sentenceRegex.exec(chunk.text);
    }

    // 2. Repeated content words (3+ occurrences within same paragraph)
    const koParticleRegex = /(?:에서는|으로는|에서도|까지는|부터는|에서|에게|으로|까지|부터|은|는|이|가|을|를|의|에|도|로|과|와)$/;
    const tokenRegex = /[가-힣]{2,}|[A-Za-z]{4,}/g;
    const occurrences = new Map<string, Array<{ from: number; to: number }>>();
    let tm: RegExpExecArray | null = tokenRegex.exec(chunk.text);
    while (tm !== null) {
      const rawWord = tm[0].toLowerCase();
      const stemmed = /^[가-힣]{3,}$/.test(rawWord) ? rawWord.replace(koParticleRegex, '') : rawWord;
      const word = stemmed.length >= 2 ? stemmed : rawWord;
      if (!STYLE_STOPWORDS.has(word)) {
        const list = occurrences.get(word) ?? [];
        list.push({
          from: chunk.start + tm.index,
          to: chunk.start + tm.index + tm[0].length,
        });
        occurrences.set(word, list);
      }
      tm = tokenRegex.exec(chunk.text);
    }
    for (const [word, locs] of occurrences) {
      if (locs.length >= 3) {
        for (const loc of locs) {
          issues.push({
            from: loc.from,
            to: loc.to,
            kind: 'repetition',
            message: authoringText(
              `같은 문단에서 "${word}" 단어가 ${locs.length}회 반복됩니다.`,
              `"${word}" repeats ${locs.length} times in this paragraph.`,
            ),
          });
        }
      }
    }

    // 3. Filler / weak phrasing
    for (const pattern of FILLER_PATTERNS) {
      const re = new RegExp(pattern.regex.source, pattern.regex.flags);
      let fm: RegExpExecArray | null = re.exec(chunk.text);
      while (fm !== null) {
        const from = chunk.start + fm.index;
        const to = from + fm[0].trimEnd().length;
        if (to > from) {
          issues.push({
            from,
            to,
            kind: 'filler',
            message: pattern.label(),
          });
        }
        fm = re.exec(chunk.text);
      }
    }
  }

  return issues.sort((a, b) => a.from - b.from || a.to - b.to);
}

// -----------------------------------------------------------------------------
// Persistence (Swift Bridge + localStorage fallback)
// -----------------------------------------------------------------------------

function stateStorageKey(folder: string | null): string {
  return `supermark-authoring-state:${folder ?? '__default__'}`;
}

function snapshotStorageKey(folder: string | null): string {
  return `supermark-authoring-snapshots:${folder ?? '__default__'}`;
}

function normalizeState(raw: unknown): AuthoringWorkspaceState {
  const base = createEmptyAuthoringState();
  if (typeof raw !== 'object' || raw === null) {
    return base;
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.folderOrder === 'object' && obj.folderOrder !== null) {
    base.folderOrder = obj.folderOrder as Record<string, string[]>;
  }
  if (typeof obj.docNotes === 'object' && obj.docNotes !== null) {
    base.docNotes = obj.docNotes as Record<string, string>;
  }
  if (typeof obj.docComments === 'object' && obj.docComments !== null) {
    base.docComments = obj.docComments as Record<string, AuthoringComment[]>;
  }
  if (typeof obj.docAlternates === 'object' && obj.docAlternates !== null) {
    base.docAlternates = obj.docAlternates as Record<string, AuthoringAlternateGroup[]>;
  }
  if (typeof obj.projectNotes === 'string') {
    base.projectNotes = obj.projectNotes;
  }
  if (Array.isArray(obj.glossary)) {
    base.glossary = obj.glossary as GlossaryEntry[];
  }
  if (typeof obj.projectTargetWords === 'number' && Number.isFinite(obj.projectTargetWords) && obj.projectTargetWords > 0) {
    base.projectTargetWords = Math.round(obj.projectTargetWords);
  }
  if (typeof obj.deadlineIso === 'string') {
    base.deadlineIso = obj.deadlineIso;
  }
  if (typeof obj.dailyCounts === 'object' && obj.dailyCounts !== null) {
    base.dailyCounts = obj.dailyCounts as Record<string, number>;
  }
  if (Array.isArray(obj.sprints)) {
    base.sprints = obj.sprints as SprintRecord[];
  }
  if (Array.isArray(obj.revisionSets)) {
    base.revisionSets = obj.revisionSets as AuthoringRevisionSet[];
  }
  if (typeof obj.activeRevisionSetId === 'string') {
    base.activeRevisionSetId = obj.activeRevisionSetId;
  }
  return base;
}

let stateLoadPromise: Promise<AuthoringWorkspaceState> | null = null;
let stateLoadKey: string | null = null;

export function ensureAuthoringStateLoaded(): Promise<AuthoringWorkspaceState> {
  const key = currentAuthoringFolder() ?? '__default__';
  if (cachedState !== null && cachedFolderKey === key) {
    return Promise.resolve(cachedState);
  }
  if (stateLoadPromise !== null && stateLoadKey === key) {
    return stateLoadPromise;
  }
  stateLoadKey = key;
  const loader = async (): Promise<AuthoringWorkspaceState> => {
    try {
      return await loadAuthoringState(currentAuthoringFolder());
    } finally {
      stateLoadPromise = null;
    }
  };
  stateLoadPromise = loader();
  return stateLoadPromise;
}

let cachedState: AuthoringWorkspaceState | null = null;
let cachedFolderKey: string | null = null;

export async function loadAuthoringState(folder?: string | null): Promise<AuthoringWorkspaceState> {
  const targetFolder = folder === undefined ? currentAuthoringFolder() : folder;
  const inv = invokeAuthoringBridge();
  if (inv !== undefined) {
    try {
      const res = await inv('authoring_state_load', { folder: targetFolder }) as { state?: unknown } | null;
      if (res?.state !== undefined && res.state !== null) {
        const parsed = normalizeState(res.state);
        cachedState = parsed;
        cachedFolderKey = targetFolder ?? '__default__';
        return parsed;
      }
    } catch {
      // fall through to localStorage
    }
  }
  try {
    const raw = localStorage.getItem(stateStorageKey(targetFolder));
    if (raw !== null) {
      const parsed = normalizeState(JSON.parse(raw));
      cachedState = parsed;
      cachedFolderKey = targetFolder ?? '__default__';
      return parsed;
    }
  } catch {
    // ignore
  }
  const empty = createEmptyAuthoringState();
  cachedState = empty;
  cachedFolderKey = targetFolder ?? '__default__';
  return empty;
}

export function getCachedAuthoringState(): AuthoringWorkspaceState {
  const currentKey = currentAuthoringFolder() ?? '__default__';
  if (cachedState !== null && cachedFolderKey === currentKey) {
    return cachedState;
  }
  return createEmptyAuthoringState();
}

export async function saveAuthoringState(
  folder: string | null,
  state: AuthoringWorkspaceState,
): Promise<void> {
  cachedState = state;
  cachedFolderKey = folder ?? '__default__';
  try {
    localStorage.setItem(stateStorageKey(folder), JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
  const inv = invokeAuthoringBridge();
  if (inv !== undefined) {
    try {
      await inv('authoring_state_save', { folder, state });
    } catch {
      // ignore if unsupported host
    }
  }
  window.dispatchEvent(new CustomEvent('markedit-authoring-state-changed', { detail: { state } }));
}

export async function loadSnapshots(folder?: string | null): Promise<AuthoringSnapshot[]> {
  const targetFolder = folder === undefined ? currentAuthoringFolder() : folder;
  const inv = invokeAuthoringBridge();
  if (inv !== undefined) {
    try {
      const res = await inv('authoring_snapshots_load', { folder: targetFolder }) as { snapshots?: unknown } | null;
      if (Array.isArray(res?.snapshots)) {
        return res.snapshots as AuthoringSnapshot[];
      }
    } catch {
      // fall through
    }
  }
  try {
    const raw = localStorage.getItem(snapshotStorageKey(targetFolder));
    if (raw !== null) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed as AuthoringSnapshot[];
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export async function saveSnapshots(
  folder: string | null,
  snapshots: AuthoringSnapshot[],
): Promise<void> {
  try {
    localStorage.setItem(snapshotStorageKey(folder), JSON.stringify(snapshots));
  } catch {
    // ignore
  }
  const inv = invokeAuthoringBridge();
  if (inv !== undefined) {
    try {
      await inv('authoring_snapshots_save', { folder, snapshots });
    } catch {
      // ignore
    }
  }
}
