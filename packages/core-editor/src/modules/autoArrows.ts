import { EditorSelection, EditorState, Prec, type Extension, type Text } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { EditorView } from '@codemirror/view';
import { getDocumentPath } from '../common/documentPath';
import { keyComboFromEvent, normalizeKeyCombo } from '../chrome/keybindings';

export type TextReplacementMode = 'instant' | 'boundary';
export type TextReplacementCategory = 'symbols' | 'snippets' | 'custom';

export interface TextReplacementRule {
  id: string;
  trigger: string;
  replacement: string;
  enabled: boolean;
  mode: TextReplacementMode;
  category: TextReplacementCategory;
  /** Optional normalized key combination (e.g. `Alt+Shift+R`, `Ctrl+Alt+D`). */
  shortcut?: string;
  description?: string;
}

export const DEFAULT_TEXT_REPLACEMENTS: readonly TextReplacementRule[] = [
  // Smart arrows & directional symbols
  { id: 'arrow-right', trigger: '->', replacement: '→', enabled: true, mode: 'instant', category: 'symbols', description: 'Right arrow' },
  { id: 'arrow-left', trigger: '<-', replacement: '←', enabled: true, mode: 'instant', category: 'symbols', description: 'Left arrow' },
  { id: 'arrow-both', trigger: '<->', replacement: '↔', enabled: true, mode: 'instant', category: 'symbols', description: 'Left-right arrow' },
  { id: 'darrow-right', trigger: '=>', replacement: '⇒', enabled: true, mode: 'instant', category: 'symbols', description: 'Double right arrow' },
  { id: 'darrow-both', trigger: '<=>', replacement: '⇔', enabled: true, mode: 'instant', category: 'symbols', description: 'Double equivalence arrow' },
  { id: 'long-arrow-right', trigger: '-->', replacement: '⟶', enabled: true, mode: 'instant', category: 'symbols', description: 'Long right arrow' },
  { id: 'long-arrow-left', trigger: '<--', replacement: '⟵', enabled: true, mode: 'instant', category: 'symbols', description: 'Long left arrow' },
  { id: 'arrow-up', trigger: ';up', replacement: '↑', enabled: true, mode: 'boundary', category: 'symbols', description: 'Up arrow' },
  { id: 'arrow-down', trigger: ';down', replacement: '↓', enabled: true, mode: 'boundary', category: 'symbols', description: 'Down arrow' },

  // Math, logic & science symbols (code blocks & URLs are automatically skipped)
  { id: 'math-neq', trigger: '!=', replacement: '≠', enabled: true, mode: 'instant', category: 'symbols', description: 'Not equal' },
  { id: 'math-pm', trigger: '+-', replacement: '±', enabled: true, mode: 'instant', category: 'symbols', description: 'Plus-minus' },
  { id: 'math-approx', trigger: '~=', replacement: '≈', enabled: true, mode: 'instant', category: 'symbols', description: 'Approximately equal' },
  { id: 'math-le', trigger: ';le', replacement: '≤', enabled: true, mode: 'boundary', category: 'symbols', description: 'Less than or equal' },
  { id: 'math-ge', trigger: ';ge', replacement: '≥', enabled: true, mode: 'boundary', category: 'symbols', description: 'Greater than or equal' },
  { id: 'math-mul', trigger: ';mul', replacement: '×', enabled: true, mode: 'boundary', category: 'symbols', description: 'Multiplication sign' },
  { id: 'math-div', trigger: ';div', replacement: '÷', enabled: true, mode: 'boundary', category: 'symbols', description: 'Division sign' },
  { id: 'math-inf', trigger: ';inf', replacement: '∞', enabled: true, mode: 'boundary', category: 'symbols', description: 'Infinity' },
  { id: 'math-deg', trigger: ';deg', replacement: '°', enabled: true, mode: 'boundary', category: 'symbols', description: 'Degree sign' },
  { id: 'math-sqrt', trigger: ';sqrt', replacement: '√', enabled: true, mode: 'boundary', category: 'symbols', description: 'Square root' },
  { id: 'math-sum', trigger: ';sum', replacement: '∑', enabled: true, mode: 'boundary', category: 'symbols', description: 'Summation' },

  // Typography & editorial symbols
  { id: 'typo-ellipsis', trigger: '...', replacement: '…', enabled: true, mode: 'instant', category: 'symbols', description: 'Ellipsis' },
  { id: 'sym-copyright', trigger: '(c)', replacement: '©', enabled: true, mode: 'instant', category: 'symbols', description: 'Copyright' },
  { id: 'sym-registered', trigger: '(r)', replacement: '®', enabled: true, mode: 'instant', category: 'symbols', description: 'Registered trademark' },
  { id: 'sym-trademark', trigger: '(tm)', replacement: '™', enabled: true, mode: 'instant', category: 'symbols', description: 'Trademark' },
  { id: 'sym-check', trigger: ';check', replacement: '✓', enabled: true, mode: 'boundary', category: 'symbols', description: 'Check mark' },
  { id: 'sym-cross', trigger: ';x', replacement: '✗', enabled: true, mode: 'boundary', category: 'symbols', description: 'Cross mark' },
  { id: 'sym-star', trigger: ';star', replacement: '★', enabled: true, mode: 'boundary', category: 'symbols', description: 'Star' },
  { id: 'sym-bullet', trigger: ';bul', replacement: '•', enabled: true, mode: 'boundary', category: 'symbols', description: 'Bullet point' },
  { id: 'sym-ref', trigger: ';ref', replacement: '※', enabled: true, mode: 'boundary', category: 'symbols', description: 'Reference mark' },
  { id: 'sym-sec', trigger: ';sec', replacement: '§', enabled: true, mode: 'boundary', category: 'symbols', description: 'Section sign' },
  { id: 'sym-warn', trigger: ';warn', replacement: '⚠', enabled: true, mode: 'boundary', category: 'symbols', description: 'Warning sign' },
  { id: 'typo-endash', trigger: '--', replacement: '–', enabled: false, mode: 'boundary', category: 'symbols', description: 'En dash (Space/Tab)' },

  // Writing snippets & dynamic shortcodes (boundary: Space / Tab / Enter, or assigned hotkey)
  { id: 'snip-date', trigger: '/date', replacement: '{{date}}', enabled: true, mode: 'boundary', category: 'snippets', description: 'Today (YYYY-MM-DD)' },
  { id: 'snip-time', trigger: '/time', replacement: '{{time}}', enabled: true, mode: 'boundary', category: 'snippets', description: 'Current time (HH:MM)' },
  { id: 'snip-datetime', trigger: '/dt', replacement: '{{datetime}}', enabled: true, mode: 'boundary', category: 'snippets', description: 'Date & time' },
  { id: 'snip-todo', trigger: '/todo', replacement: '- [ ] $0', enabled: true, mode: 'boundary', category: 'snippets', description: 'Task checkbox' },
  { id: 'snip-note', trigger: '/note', replacement: '> [!NOTE]\n> $0', enabled: true, mode: 'boundary', category: 'snippets', description: 'Note callout' },
  { id: 'snip-tip', trigger: '/tip', replacement: '> [!TIP]\n> $0', enabled: true, mode: 'boundary', category: 'snippets', description: 'Tip callout' },
  { id: 'snip-warn', trigger: '/warn', replacement: '> [!WARNING]\n> $0', enabled: true, mode: 'boundary', category: 'snippets', description: 'Warning callout' },
  { id: 'snip-table', trigger: '/table', replacement: '| $0 | |\n|---|---|\n| | |', enabled: true, mode: 'boundary', category: 'snippets', description: 'Markdown table' },
  { id: 'snip-code', trigger: '/code', replacement: '```$0\n\n```', enabled: true, mode: 'boundary', category: 'snippets', description: 'Fenced code block' },
  { id: 'snip-mermaid', trigger: '/mermaid', replacement: '```mermaid\ngraph TD;\n  $0A --> B;\n```', enabled: true, mode: 'boundary', category: 'snippets', description: 'Mermaid diagram' },
  { id: 'snip-puml', trigger: '/puml', replacement: '```plantuml\n@startuml\n$0\n@enduml\n```', enabled: true, mode: 'boundary', category: 'snippets', description: 'PlantUML diagram' },
  { id: 'snip-fig', trigger: '/fig', replacement: '![그림 제목]($0){caption=""}', enabled: true, mode: 'boundary', category: 'snippets', description: 'gMarkdown figure' },
];

const EXCLUDED_SYNTAX_NODES = new Set([
  'InlineCode',
  'CodeBlock',
  'FencedCode',
  'CodeText',
  'CodeInfo',
  'CodeMark',
  'URL',
  'Comment',
  'CommentBlock',
  'Frontmatter',
]);

function cloneDefaults(): TextReplacementRule[] {
  return DEFAULT_TEXT_REPLACEMENTS.map(rule => ({ ...rule }));
}

function isLegacyDefaultObject(obj: Record<string, unknown>): boolean {
  const keys = Object.keys(obj);
  return keys.length === 2 && obj['->'] === '→' && obj['=>'] === '⇒';
}

function normalizeShortcut(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return undefined;
  }
  const normalized = normalizeKeyCombo(value);
  return normalized.length > 0 ? normalized : undefined;
}

function normalizeRule(candidate: unknown, index: number): TextReplacementRule | null {
  if (typeof candidate !== 'object' || candidate === null) {
    return null;
  }
  const obj = candidate as Record<string, unknown>;
  const trigger = typeof obj.trigger === 'string' ? obj.trigger : '';
  const replacement = typeof obj.replacement === 'string' ? obj.replacement : '';
  const shortcut = normalizeShortcut(obj.shortcut);
  if ((trigger.length === 0 && shortcut === undefined) || replacement.length === 0) {
    return null;
  }
  const mode: TextReplacementMode = obj.mode === 'instant' || obj.mode === 'boundary'
    ? obj.mode
    : trigger.length > 0 && trigger.length <= 4 && !trigger.startsWith('/') && !trigger.startsWith(';')
      ? 'instant'
      : 'boundary';
  const category: TextReplacementCategory = obj.category === 'symbols' || obj.category === 'snippets' || obj.category === 'custom'
    ? obj.category
    : 'custom';
  const rule: TextReplacementRule = {
    id: typeof obj.id === 'string' && obj.id.length > 0 ? obj.id : `rule-${index}-${trigger || shortcut}`,
    trigger,
    replacement,
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
    mode,
    category,
  };
  if (shortcut !== undefined) {
    rule.shortcut = shortcut;
  }
  if (typeof obj.description === 'string' && obj.description.length > 0) {
    rule.description = obj.description;
  }
  return rule;
}

/**
 * Parses `editor.arrowReplacements` from either the modern structured rule list or a legacy
 * `{ "trigger": "replacement" }` JSON object, falling back to `DEFAULT_TEXT_REPLACEMENTS`.
 */
export function parseTextReplacements(raw: string | undefined): TextReplacementRule[] {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return cloneDefaults();
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      const rules: TextReplacementRule[] = [];
      for (let i = 0; i < parsed.length; i += 1) {
        const normalized = normalizeRule(parsed[i], i);
        if (normalized !== null) {
          rules.push(normalized);
        }
      }
      return rules;
    }

    if (typeof parsed === 'object' && parsed !== null) {
      const obj = parsed as Record<string, unknown>;
      if (isLegacyDefaultObject(obj)) {
        return cloneDefaults();
      }
      const merged = cloneDefaults();
      const byTrigger = new Map(merged.map(rule => [rule.trigger, rule]));
      for (const [trigger, value] of Object.entries(obj)) {
        if (typeof value !== 'string' || trigger.length === 0 || value.length === 0) {
          continue;
        }
        const existing = byTrigger.get(trigger);
        if (existing !== undefined) {
          existing.replacement = value;
          existing.enabled = true;
        } else {
          merged.push({
            id: `legacy-${trigger}`,
            trigger,
            replacement: value,
            enabled: true,
            mode: trigger.startsWith('/') || trigger.startsWith(';') ? 'boundary' : 'instant',
            category: 'custom',
          });
        }
      }
      return merged;
    }
  } catch {
    // ignore malformed settings
  }

  return cloneDefaults();
}

export function serializeTextReplacements(rules: readonly TextReplacementRule[]): string {
  return JSON.stringify(rules);
}

/** Formats escaped `\n` sequences for single-line UI display and converts back on save. */
export function formatReplacementInput(value: string): string {
  return value.replace(/\n/g, '\\n');
}

export function parseReplacementInput(value: string): string {
  return value.replace(/\\n/g, '\n');
}

function getActiveRules(): TextReplacementRule[] {
  const settings = (window as unknown as { MarkEdit?: { userSettings?: { arrowReplacements?: string } } }).MarkEdit?.userSettings;
  return parseTextReplacements(settings?.arrowReplacements);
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

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function currentDocumentName(): string {
  const path = getDocumentPath();
  if (path === null) {
    return 'Untitled';
  }
  const base = path.split(/[\\/]/).pop() ?? '';
  return base.length > 0 ? base : 'Untitled';
}

/**
 * Expands dynamic snippet tokens (`{{date}}`, `{{time}}`, `{{datetime}}`, `{{filename}}`, …)
 * and extracts the optional `$0` cursor placement offset.
 */
export function expandDynamicTokens(
  template: string,
  now: Date = new Date(),
  filename: string = currentDocumentName(),
): { text: string; cursorOffset: number | null } {
  const year = String(now.getFullYear());
  const month = pad2(now.getMonth() + 1);
  const day = pad2(now.getDate());
  const date = `${year}-${month}-${day}`;
  const time = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  const datetime = `${date} ${time}`;
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][now.getDay()] ?? '';

  const expanded = template
    .replace(/\{\{date\}\}/gi, date)
    .replace(/\{\{time\}\}/gi, time)
    .replace(/\{\{datetime\}\}/gi, datetime)
    .replace(/\{\{year\}\}/gi, year)
    .replace(/\{\{month\}\}/gi, month)
    .replace(/\{\{day\}\}/gi, day)
    .replace(/\{\{weekday\}\}/gi, weekday)
    .replace(/\{\{filename\}\}/gi, filename);

  const cursorIndex = expanded.indexOf('$0');
  if (cursorIndex === -1) {
    return { text: expanded, cursorOffset: null };
  }

  return {
    text: expanded.slice(0, cursorIndex) + expanded.slice(cursorIndex + 2),
    cursorOffset: cursorIndex,
  };
}

function isExcludedContext(state: EditorState, pos: number): boolean {
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1);
  while (node !== null) {
    if (EXCLUDED_SYNTAX_NODES.has(node.name)) {
      return true;
    }
    node = node.parent;
  }
  return false;
}

function hasUnclosedHtmlComment(doc: Text, beforePos: number, trigger: string): boolean {
  if (!trigger.includes('>') && !trigger.includes('-')) {
    return false;
  }
  const line = doc.lineAt(beforePos);
  const prefix = line.text.slice(0, Math.max(0, beforePos - line.from));
  const openIdx = prefix.lastIndexOf('<!--');
  if (openIdx === -1) {
    return false;
  }
  const closeIdx = prefix.lastIndexOf('-->');
  return closeIdx < openIdx;
}

interface InstantMatch {
  pattern: string;
  replacement: string;
}

function buildInstantMatchers(rules: readonly TextReplacementRule[]): InstantMatch[] {
  const instant = rules.filter(rule => rule.enabled && rule.mode === 'instant' && rule.trigger.length > 0);
  const matchers: InstantMatch[] = [];
  const seen = new Set<string>();

  for (const rule of instant) {
    if (!seen.has(rule.trigger)) {
      seen.add(rule.trigger);
      matchers.push({ pattern: rule.trigger, replacement: rule.replacement });
    }
    // Chain prefixes seamlessly: e.g. `<-` -> `←` followed by `>` matches `<->` -> `↔` via `←>`.
    for (const longer of instant) {
      if (longer.trigger.length > rule.trigger.length && longer.trigger.startsWith(rule.trigger)) {
        const chained = rule.replacement + longer.trigger.slice(rule.trigger.length);
        if (!seen.has(chained)) {
          seen.add(chained);
          matchers.push({ pattern: chained, replacement: longer.replacement });
        }
      }
    }
  }

  matchers.sort((a, b) => b.pattern.length - a.pattern.length);
  return matchers;
}

function findBoundaryMatch(
  doc: Text,
  beforeDelimiterPos: number,
  rules: readonly TextReplacementRule[],
): { from: number; rule: TextReplacementRule } | null {
  const boundary = rules
    .filter(rule => rule.enabled && rule.mode === 'boundary' && rule.trigger.length > 0)
    .sort((a, b) => b.trigger.length - a.trigger.length);

  for (const rule of boundary) {
    const start = beforeDelimiterPos - rule.trigger.length;
    if (start < 0) {
      continue;
    }
    if (doc.sliceString(start, beforeDelimiterPos) !== rule.trigger) {
      continue;
    }
    if (start > 0) {
      const charBefore = doc.sliceString(start - 1, start);
      if (!/\s/.test(charBefore)) {
        continue;
      }
    }
    return { from: start, rule };
  }
  return null;
}

/** Inserts an expanded symbol/snippet template at the current selection (supporting `$0` cursor). */
export function insertReplacementAtSelection(view: EditorView, template: string): boolean {
  const range = view.state.selection.main;
  const expanded = expandDynamicTokens(template);
  const cursor = range.from + (expanded.cursorOffset ?? expanded.text.length);
  view.dispatch({
    changes: { from: range.from, to: range.to, insert: expanded.text },
    selection: EditorSelection.cursor(cursor),
  });
  return true;
}

/** Finds an enabled replacement rule bound to a keyboard shortcut event. */
export function findShortcutRule(rules: readonly TextReplacementRule[], event: KeyboardEvent): TextReplacementRule | undefined {
  const combo = keyComboFromEvent(event);
  if (combo === null) {
    return undefined;
  }
  return rules.find(rule => rule.enabled && rule.shortcut !== undefined && normalizeKeyCombo(rule.shortcut) === combo);
}

/** Expands a boundary shortcut (`/date`, `/table`, etc.) when Tab is pressed immediately after it. */
export function tryExpandReplacementOnTab(view: EditorView): boolean {
  if (!isEnabled()) {
    return false;
  }
  const selection = view.state.selection;
  if (selection.ranges.length !== 1 || !selection.main.empty) {
    return false;
  }
  const head = selection.main.head;
  if (isExcludedContext(view.state, head)) {
    return false;
  }

  const matched = findBoundaryMatch(view.state.doc, head, getActiveRules());
  if (matched === null) {
    return false;
  }

  const expanded = expandDynamicTokens(matched.rule.replacement);
  const cursor = matched.from + (expanded.cursorOffset ?? expanded.text.length);
  view.dispatch({
    changes: { from: matched.from, to: head, insert: expanded.text },
    selection: EditorSelection.cursor(cursor),
  });
  return true;
}

const autoReplaceFilter = EditorState.transactionFilter.of(transaction => {
  if (!isEnabled()) {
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
  const isTypeInput = transaction.isUserEvent('input.type');
  const isNewlineInput = transaction.isUserEvent('input') && change.insert === '\n';
  if (!isTypeInput && !isNewlineInput) {
    return transaction;
  }
  if (change.insert.length !== 1 || isExcludedContext(state, change.from)) {
    return transaction;
  }

  const newPos = transaction.newSelection.main.head;
  const doc = transaction.newDoc;
  const rules = getActiveRules();

  if (isTypeInput) {
    const matchers = buildInstantMatchers(rules);
    for (const matcher of matchers) {
      const from = newPos - matcher.pattern.length;
      if (from < 0 || hasUnclosedHtmlComment(doc, from, matcher.pattern)) {
        continue;
      }
      if (doc.sliceString(from, newPos) !== matcher.pattern) {
        continue;
      }
      const expanded = expandDynamicTokens(matcher.replacement);
      const cursor = from + (expanded.cursorOffset ?? expanded.text.length);
      return [
        transaction,
        {
          changes: { from, to: newPos, insert: expanded.text },
          selection: EditorSelection.cursor(cursor),
          sequential: true,
        },
      ];
    }
  }

  if (change.insert === ' ' || change.insert === '\n') {
    const delPos = newPos - 1;
    const matched = findBoundaryMatch(doc, delPos, rules);
    if (matched !== null && !hasUnclosedHtmlComment(doc, matched.from, matched.rule.trigger)) {
      const expanded = expandDynamicTokens(matched.rule.replacement);
      // Keep the delimiter after single-line inline expansions unless the snippet manages its own cursor (`$0`) or lines.
      const keepDelimiter = expanded.cursorOffset === null && !expanded.text.includes('\n');
      const insert = keepDelimiter ? expanded.text + change.insert : expanded.text;
      const cursor = matched.from + (expanded.cursorOffset ?? insert.length);
      return [
        transaction,
        {
          changes: { from: matched.from, to: newPos, insert },
          selection: EditorSelection.cursor(cursor),
          sequential: true,
        },
      ];
    }
  }

  return transaction;
});

const symbolShortcutHandler = Prec.high(EditorView.domEventHandlers({
  keydown(event, view) {
    if (!isEnabled()) {
      return false;
    }
    const rule = findShortcutRule(getActiveRules(), event);
    if (rule === undefined) {
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    return insertReplacementAtSelection(view, rule.replacement);
  },
}));

export const autoArrowsHandler: Extension = [
  autoReplaceFilter,
  symbolShortcutHandler,
];
