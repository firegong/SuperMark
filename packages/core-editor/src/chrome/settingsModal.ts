import { createButton, createElement, setupModalTitleBar } from './utils';
import {
  LANGUAGE_OPTIONS,
  SUPPORTED_UI_LANGUAGES,
  setUiLanguage,
  t,
  tf,
  type UiLanguageSetting,
} from './i18n';
import {
  DEFAULT_TEXT_REPLACEMENTS,
  formatReplacementInput,
  parseReplacementInput,
  parseTextReplacements,
  serializeTextReplacements,
  type TextReplacementCategory,
  type TextReplacementMode,
  type TextReplacementRule,
} from '../modules/autoArrows';
import { listThemeExtensions, setThemeExtension } from './themeExtensions';
import { BUILTIN_THEME_PAIRS, findThemePair, isDarkThemeId } from './themePairs';
import { InvisiblesBehavior } from '../config';
import { TabKeyBehavior } from '../modules/indentation';
import { listMarkdownRenderers, setDiagramServer, setDiagramRendering, clearDiagramCache, superMarkdownEngine } from '../modules/markdown-renderer';
import {
  DEFAULT_LIVE_PREVIEW_ELEMENTS,
  normalizeLivePreviewElements,
  setEditorLivePreview,
  setLivePreviewElements,
  type LivePreviewElements,
} from './liveEditorPreview';
import {
  activePreviewThemeKey,
  applyPreviewThemeStyles,
  maxPreviewFontSize,
  minPreviewFontSize,
  normalizeElementStyle,
  normalizePreviewThemeStyles,
  previewStyleElements,
  setPreviewThemeStyles,
  PreviewElementStyle,
  PreviewStyleElement,
  PreviewThemeStyle,
  PreviewThemeStyles,
} from './previewThemeStyles';
import { buildPreviewPresetCss, previewThemePreset, PreviewThemePreset } from './previewThemePresets';
import {
  KEYBINDING_ACTIONS,
  actionForCombo,
  displayKeyCombo,
  effectiveKeybindings,
  keyComboFromEvent,
  normalizeKeyCombo,
  parseKeybindings,
  userComboForAction,
} from './keybindings';

export type SettingsTab = 'editor' | 'preview' | 'assistant' | 'general' | 'window';

export interface UserSettings {
  theme: string;
  /** Theme extension (script file name) applied over the theme; empty: the built-in theme only. */
  themeExtension: string;
  fontFamily: string;
  fontSize: number;
  showLineNumbers: boolean;
  showActiveLineIndicator: boolean;
  invisiblesBehavior: 'never' | 'selection' | 'trailing' | 'always';
  typewriterMode: boolean;
  focusMode: boolean;
  focusModeScope?: 'line' | 'sentence' | 'paragraph';
  livePreview: boolean;
  livePreviewElements: LivePreviewElements;
  lineWrapping: boolean;
  lineHeight: number;
  tabKeyBehavior: number;
  indentUnit: string;
  suggestWhileTyping: boolean;
  autoCharacterPairs: boolean;
  imagePasteFolder: string;
  autoArrows: boolean;
  arrowReplacements: string;
  smartQuotesEnabled: boolean;
  selectionToolbar: boolean;
  insertFinalNewline: boolean;
  trimTrailingWhitespace: boolean;
  appearance: 'system' | 'light' | 'dark';
  language?: UiLanguageSetting;
  newFilenameExtension: string;
  defaultTextEncoding: string;
  defaultLineBreak: string;
  startupBehavior: 'newDocument' | 'lastSession';
  /** Look for a new release at startup (desktop app, see src-tauri/src/updates.rs). */
  checkForUpdates: boolean;
  reduceTransparency: boolean;
  /** Custom UI chrome font size in px (`0` = follow OS system display font size). */
  uiFontSize: number;
  /** Custom UI chrome font family (`""` = OS system UI font). */
  uiFontFamily?: string;
  /** Custom Folder Tree / Sidebar font size in px (`0` = follow UI font size). */
  sidebarFontSize?: number;
  /** Custom Folder Tree / Sidebar font family (`""` = follow UI font family). */
  sidebarFontFamily?: string;
  keybindings: string;
  markdownRenderer: string;
  diagramServer: string;
  diagramRendering: 'auto' | 'local' | 'server';
  plantumlCommand: string;
  /** OpenJDK / Java directory or executable path (`""` = auto-detect). */
  javaHome: string;
  d2Command: string;
  /** Preview typography per theme, see previewThemeStyles.ts. */
  previewThemeStyles: PreviewThemeStyles;
  /** Apply SuperMark Caption Guidelines across diagrams, tables, code blocks, and figures. */
  supermarkCaptionGuidelines: boolean;
  /** Opt-in execution of `{lang run}` chunks when document frontmatter sets `execute: true`. */
  enableCodeExecution: boolean;
  /** Timeout in seconds before stopping an executable code chunk. */
  codeExecutionTimeoutSeconds: number;
  /** Executable path for local Graphviz `dot` (`""` = auto-detect). */
  graphvizCommand?: string;
  /** Executable path for Pandoc (`""` = auto-detect). */
  pandocCommand?: string;
  /** Executable path for Git (`""` = auto-detect). */
  gitCommand?: string;
}

interface SettingsModalController {
  readonly element: HTMLElement;
  focus(): void;
}

function pickValue<T>(raw: Record<string, unknown>, keys: string[], fallback: T): T {
  for (const key of keys) {
    const val = raw[key];
    if (val !== undefined && val !== null) {
      return val as T;
    }
  }
  return fallback;
}

function normalizeDiagramRendering(value: unknown): UserSettings['diagramRendering'] {
  return value === 'local' || value === 'server' ? value : 'auto';
}

/** `value` when it is one of `allowed`, else `fallback` (a damaged file may hold anything). */
function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? value as T : fallback;
}

/** A finite number within bounds, else `fallback`. */
function numberIn(value: unknown, min: number, max: number, fallback: number): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

export function getSystemDisplayFontSize(): number {
  const hostSize = (window as unknown as { __SUPERMARK_SYSTEM_FONT_SIZE__?: unknown }).__SUPERMARK_SYSTEM_FONT_SIZE__;
  if (typeof hostSize === 'number' && Number.isFinite(hostSize) && hostSize >= 8 && hostSize <= 48) {
    return hostSize;
  }
  return 13;
}

export const MIN_UI_FONT_SIZE = 10;
export const MAX_UI_FONT_SIZE = 28;
export const SYSTEM_UI_FONT_STACK = "-apple-system, BlinkMacSystemFont, 'Segoe UI Variable Text', 'Segoe UI', 'Apple SD Gothic Neo', 'Pretendard Variable', 'Malgun Gothic', system-ui, sans-serif";

const uiFontFamilies: { value: string; label: string }[] = [
  { value: '', label: 'System Font (Default)' },
  { value: "'Pretendard Variable', Pretendard", label: 'Pretendard' },
  { value: 'D2Coding', label: 'D2Coding' },
  { value: "'Noto Sans KR', 'Noto Sans'", label: 'Noto Sans' },
  { value: 'ui-serif, Georgia, serif', label: 'Serif' },
  { value: 'ui-monospace, Menlo, Consolas, monospace', label: 'System Monospace' },
];

const sidebarFontFamilies: { value: string; label: string }[] = [
  { value: '', label: 'Follow UI Font (Default)' },
  { value: 'system-ui', label: 'System Font' },
  { value: "'Pretendard Variable', Pretendard", label: 'Pretendard' },
  { value: 'D2Coding', label: 'D2Coding' },
  { value: "'Noto Sans KR', 'Noto Sans'", label: 'Noto Sans' },
  { value: 'ui-serif, Georgia, serif', label: 'Serif' },
  { value: 'ui-monospace, Menlo, Consolas, monospace', label: 'System Monospace' },
];

export function normalizeUiFontSize(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    return 0;
  }
  return Math.round(Math.min(MAX_UI_FONT_SIZE, Math.max(MIN_UI_FONT_SIZE, num)));
}

export function normalizeUiFontFamily(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  return value.replace(/[;:{}<>\\]/g, '').trim().slice(0, 200);
}

/**
 * Applies the UI chrome font scale CSS variables (`--chrome-ui-font-*`) to `:root`.
 * Passing `0` (or out-of-range) restores the OS system display font size.
 */
export function applyUiFontSize(uiFontSize: number): number {
  const normalized = normalizeUiFontSize(uiFontSize);
  const effective = normalized > 0 ? normalized : getSystemDisplayFontSize();
  const root = document.documentElement;
  root.style.setProperty('--chrome-ui-font-size', `${effective}px`);
  root.style.setProperty('--chrome-ui-font-sm', `${Math.max(10, Math.round(effective * 0.92))}px`);
  root.style.setProperty('--chrome-ui-font-xs', `${Math.max(10, Math.round(effective * 0.85))}px`);
  root.style.setProperty('--chrome-ui-font-caption', `${Math.max(9, Math.round(effective * 0.78))}px`);
  return effective;
}

/**
 * Applies `--chrome-ui-font-family` on `:root`. Empty string uses the OS system UI font.
 */
export function applyUiFontFamily(uiFontFamily: string): string {
  const cleaned = normalizeUiFontFamily(uiFontFamily);
  const resolved = cleaned.length > 0 ? `${cleaned}, ${SYSTEM_UI_FONT_STACK}` : SYSTEM_UI_FONT_STACK;
  document.documentElement.style.setProperty('--chrome-ui-font-family', resolved);
  return resolved;
}

/**
 * Applies `--chrome-sidebar-font-size` and `--chrome-sidebar-font-caption` on `:root`.
 * Passing `0` removes the override so the Folder Tree / Sidebar follows the UI font size.
 */
export function applySidebarFontSize(sidebarFontSize: number): number {
  const normalized = normalizeUiFontSize(sidebarFontSize);
  const root = document.documentElement;
  if (normalized > 0) {
    root.style.setProperty('--chrome-sidebar-font-size', `${normalized}px`);
    root.style.setProperty('--chrome-sidebar-font-caption', `${Math.max(9, Math.round(normalized * 0.82))}px`);
    return normalized;
  }
  root.style.removeProperty('--chrome-sidebar-font-size');
  root.style.removeProperty('--chrome-sidebar-font-caption');
  return 0;
}

/**
 * Applies `--chrome-sidebar-font-family` on `:root`.
 * Empty string removes the override so the Folder Tree / Sidebar inherits the UI font family.
 */
export function applySidebarFontFamily(sidebarFontFamily: string): string {
  const cleaned = normalizeUiFontFamily(sidebarFontFamily);
  const root = document.documentElement;
  if (cleaned.length === 0) {
    root.style.removeProperty('--chrome-sidebar-font-family');
    return '';
  }
  const resolved = cleaned === 'system-ui' ? SYSTEM_UI_FONT_STACK : `${cleaned}, ${SYSTEM_UI_FONT_STACK}`;
  root.style.setProperty('--chrome-sidebar-font-family', resolved);
  return resolved;
}

export function normalizeUserSettings(
  source: unknown,
  fallback?: UserSettings,
): UserSettings {
  const raw = (typeof source === 'object' && source !== null ? source : {}) as Record<string, unknown>;
  const fontFace = (typeof raw.fontFace === 'object' && raw.fontFace !== null ? raw.fontFace : {}) as Record<string, unknown>;

  const base: UserSettings = fallback ?? {
    theme: 'supermark-light',
    themeExtension: '',
    fontFamily: 'D2Coding',
    fontSize: getSystemDisplayFontSize(),
    showLineNumbers: true,
    showActiveLineIndicator: true,
    invisiblesBehavior: 'selection',
    typewriterMode: false,
    focusMode: false,
    focusModeScope: 'line',
    livePreview: false,
    livePreviewElements: { ...DEFAULT_LIVE_PREVIEW_ELEMENTS },
    lineWrapping: true,
    lineHeight: 1.5,
    tabKeyBehavior: 2,
    indentUnit: '    ',
    suggestWhileTyping: false,
    autoCharacterPairs: true,
    imagePasteFolder: 'assets',
    autoArrows: true,
    arrowReplacements: '{"->":"→","=>":"⇒"}',
    smartQuotesEnabled: true,
    selectionToolbar: true,
    insertFinalNewline: true,
    trimTrailingWhitespace: false,
    appearance: 'system',
    language: 'system',
    newFilenameExtension: 'md',
    defaultTextEncoding: 'UTF-8',
    defaultLineBreak: '\n',
    startupBehavior: 'newDocument',
    checkForUpdates: true,
    reduceTransparency: true,
    uiFontSize: 0,
    uiFontFamily: '',
    sidebarFontSize: 0,
    sidebarFontFamily: '',
    keybindings: '{}',
    markdownRenderer: 'super',
    diagramServer: 'https://kroki.io',
    diagramRendering: 'auto',
    plantumlCommand: 'plantuml',
    javaHome: '',
    d2Command: 'd2',
    graphvizCommand: '',
    pandocCommand: '',
    gitCommand: '',
    previewThemeStyles: {},
    supermarkCaptionGuidelines: true,
    enableCodeExecution: false,
    codeExecutionTimeoutSeconds: 5,
  };

  const rawFontFamily = pickValue<string>(
    raw,
    ['fontFamily', 'editor.fontFamily'],
    typeof fontFace.family === 'string' ? fontFace.family : base.fontFamily,
  );
  const normalizedFontFamily = rawFontFamily.startsWith('ui-monospace,')
    ? 'ui-monospace'
    : rawFontFamily;

  return {
    theme: String(pickValue(raw, ['theme', 'lightTheme', 'editor.lightTheme'], base.theme)),
    themeExtension: String(pickValue(raw, ['themeExtension', 'editor.themeExtension'], base.themeExtension)),
    fontFamily: normalizedFontFamily,
    fontSize: numberIn(pickValue(raw, ['fontSize', 'editor.fontSize'], base.fontSize), 8, 72, base.fontSize),
    showLineNumbers: Boolean(pickValue(raw, ['showLineNumbers', 'editor.showLineNumbers'], base.showLineNumbers)),
    showActiveLineIndicator: Boolean(
      pickValue(raw, ['showActiveLineIndicator', 'editor.showActiveLineIndicator'], base.showActiveLineIndicator),
    ),
    invisiblesBehavior: oneOf(
      pickValue(raw, ['invisiblesBehavior', 'editor.invisiblesBehavior'], base.invisiblesBehavior),
      ['never', 'selection', 'trailing', 'always'],
      base.invisiblesBehavior,
    ),
    typewriterMode: Boolean(pickValue(raw, ['typewriterMode', 'editor.typewriterMode'], base.typewriterMode)),
    focusMode: Boolean(pickValue(raw, ['focusMode', 'editor.focusMode'], base.focusMode)),
    focusModeScope: oneOf(
      pickValue(raw, ['focusModeScope', 'editor.focusModeScope'], base.focusModeScope ?? 'line'),
      ['line', 'sentence', 'paragraph'] as const,
      base.focusModeScope ?? 'line',
    ),
    livePreview: Boolean(pickValue(raw, ['livePreview', 'editor.livePreview'], base.livePreview)),
    livePreviewElements: normalizeLivePreviewElements(
      pickValue(raw, ['livePreviewElements', 'editor.livePreviewElements'], base.livePreviewElements),
    ),
    lineWrapping: Boolean(pickValue(raw, ['lineWrapping', 'editor.lineWrapping'], base.lineWrapping)),
    lineHeight: numberIn(pickValue(raw, ['lineHeight', 'editor.lineHeight'], base.lineHeight), 1, 3, base.lineHeight),
    tabKeyBehavior: Math.round(numberIn(pickValue(raw, ['tabKeyBehavior', 'editor.tabKeyBehavior'], base.tabKeyBehavior), 0, 99, base.tabKeyBehavior)),
    indentUnit: String(pickValue(raw, ['indentUnit', 'editor.indentUnit'], base.indentUnit)),
    suggestWhileTyping: Boolean(
      pickValue(raw, ['suggestWhileTyping', 'assistant.wordsInDocument'], base.suggestWhileTyping),
    ),
    autoCharacterPairs: Boolean(
      pickValue(raw, ['autoCharacterPairs', 'assistant.autoCharacterPairs'], base.autoCharacterPairs),
    ),
    imagePasteFolder: String(
      pickValue(raw, ['imagePasteFolder', 'editor.imagePasteFolder'], base.imagePasteFolder),
    ),
    autoArrows: Boolean(
      pickValue(raw, ['autoArrows', 'editor.autoArrows'], base.autoArrows),
    ),
    arrowReplacements: String(
      pickValue(raw, ['arrowReplacements', 'editor.arrowReplacements'], base.arrowReplacements),
    ),
    smartQuotesEnabled: Boolean(
      pickValue(raw, ['smartQuotesEnabled', 'assistant.smartQuotes'], base.smartQuotesEnabled),
    ),
    selectionToolbar: Boolean(
      pickValue(raw, ['selectionToolbar', 'assistant.selectionToolbar'], base.selectionToolbar),
    ),
    insertFinalNewline: Boolean(
      pickValue(raw, ['insertFinalNewline', 'assistant.insertFinalNewline'], base.insertFinalNewline),
    ),
    trimTrailingWhitespace: Boolean(
      pickValue(raw, ['trimTrailingWhitespace', 'assistant.trimTrailingWhitespace'], base.trimTrailingWhitespace),
    ),
    appearance: oneOf(pickValue(raw, ['appearance', 'general.appearance'], base.appearance), ['system', 'light', 'dark'], base.appearance),
    language: oneOf(pickValue(raw, ['language', 'general.language'], base.language ?? 'system'), ['system', ...SUPPORTED_UI_LANGUAGES] as const, 'system'),
    newFilenameExtension: String(
      pickValue(raw, ['newFilenameExtension', 'general.newFilenameExtension'], base.newFilenameExtension),
    ),
    defaultTextEncoding: String(
      pickValue(raw, ['defaultTextEncoding', 'general.defaultTextEncoding'], base.defaultTextEncoding),
    ),
    defaultLineBreak: String(
      pickValue(raw, ['defaultLineBreak', 'general.defaultLineBreak'], base.defaultLineBreak),
    ),
    startupBehavior: pickValue(raw, ['startupBehavior', 'general.startupBehavior'], base.startupBehavior) === 'lastSession'
      ? 'lastSession'
      : 'newDocument',
    checkForUpdates: Boolean(pickValue(raw, ['checkForUpdates', 'general.checkForUpdates'], base.checkForUpdates)),
    reduceTransparency: Boolean(
      pickValue(raw, ['reduceTransparency', 'window.reduceTransparency'], base.reduceTransparency),
    ),
    uiFontSize: normalizeUiFontSize(
      pickValue(raw, ['uiFontSize', 'window.uiFontSize'], base.uiFontSize),
    ),
    uiFontFamily: normalizeUiFontFamily(
      pickValue(raw, ['uiFontFamily', 'window.uiFontFamily'], base.uiFontFamily ?? ''),
    ),
    sidebarFontSize: normalizeUiFontSize(
      pickValue(raw, ['sidebarFontSize', 'window.sidebarFontSize'], base.sidebarFontSize ?? 0),
    ),
    sidebarFontFamily: normalizeUiFontFamily(
      pickValue(raw, ['sidebarFontFamily', 'window.sidebarFontFamily'], base.sidebarFontFamily ?? ''),
    ),
    keybindings: String(
      pickValue(raw, ['keybindings', 'keyboard.keybindings'], base.keybindings),
    ),
    markdownRenderer: String(
      pickValue(raw, ['markdownRenderer', 'preview.markdownRenderer'], base.markdownRenderer),
    ),
    diagramServer: String(
      pickValue(raw, ['diagramServer', 'preview.diagramServer'], base.diagramServer),
    ),
    diagramRendering: normalizeDiagramRendering(pickValue(raw, ['diagramRendering', 'preview.diagramRendering'], base.diagramRendering)),
    plantumlCommand: String(pickValue(raw, ['plantumlCommand', 'preview.plantumlCommand'], base.plantumlCommand)),
    javaHome: String(pickValue(raw, ['javaHome', 'preview.javaHome'], base.javaHome)),
    d2Command: String(pickValue(raw, ['d2Command', 'preview.d2Command'], base.d2Command)),
    graphvizCommand: String(pickValue(raw, ['graphvizCommand', 'preview.graphvizCommand'], base.graphvizCommand ?? '')),
    pandocCommand: String(pickValue(raw, ['pandocCommand', 'tools.pandocCommand'], base.pandocCommand ?? '')),
    gitCommand: String(pickValue(raw, ['gitCommand', 'general.gitCommand'], base.gitCommand ?? '')),
    previewThemeStyles: normalizePreviewThemeStyles(pickValue<unknown>(raw, ['previewThemeStyles', 'preview.themeStyles'], base.previewThemeStyles)),
    supermarkCaptionGuidelines: Boolean(
      pickValue(
        raw,
        ['supermarkCaptionGuidelines', 'preview.supermarkCaptionGuidelines'],
        base.supermarkCaptionGuidelines,
      ),
    ),
    enableCodeExecution: Boolean(
      pickValue(
        raw,
        ['enableCodeExecution', 'preview.enableCodeExecution'],
        base.enableCodeExecution,
      ),
    ),
    codeExecutionTimeoutSeconds: numberIn(
      pickValue(
        raw,
        ['codeExecutionTimeoutSeconds', 'preview.codeExecutionTimeoutSeconds'],
        base.codeExecutionTimeoutSeconds,
      ),
      1,
      60,
      base.codeExecutionTimeoutSeconds,
    ),
  };
}

const builtInThemes: { id: string; label: string; colors: string }[] = [
  { id: 'supermark-light', label: 'SuperMark (Light)', colors: '#ffffff,#24292e,#f2f8fa,#d73a49,#005cc5,#6f42c1' },
  { id: 'supermark-dark', label: 'SuperMark (Dark)', colors: '#0d1117,#c9d1d9,#131d2e,#ff7b72,#79c0ff,#d2a8ff' },
];

const previewFontWeights: { value: string; label: string }[] = [
  { value: '', label: 'Default' },
  { value: '300', label: 'Light' },
  { value: '400', label: 'Regular' },
  { value: '500', label: 'Medium' },
  { value: '600', label: 'Semibold' },
  { value: '700', label: 'Bold' },
  { value: '900', label: 'Black' },
];

/** Suggestions for the preview font fields; any installed font name works. */
const previewFontSuggestions = [
  'system-ui',
  'serif',
  'sans-serif',
  'monospace',
  "'Segoe UI'",
  "'Malgun Gothic'",
  "'Noto Sans KR'",
  "'Nanum Gothic'",
  "'Nanum Myeongjo'",
  'Georgia',
  "'Times New Roman'",
  'Arial',
  'Verdana',
  "'Cascadia Code'",
  'Consolas',
  "'JetBrains Mono'",
];

/** The theme default an element's size field shows as its placeholder (headings and body text). */
function presetFontSize(preset: PreviewThemePreset | undefined, element: PreviewStyleElement): number | undefined {
  const sizes: Partial<Record<PreviewStyleElement, number>> = preset?.sizes ?? {};
  return sizes[element];
}

/** The theme default an unset color field shows. */
function presetColor(preset: PreviewThemePreset | undefined, element: PreviewStyleElement): string | undefined {
  if (preset === undefined) {
    return undefined;
  }
  const { colors } = preset;
  const byElement: Record<PreviewStyleElement, string> = {
    body: colors.text,
    h1: colors.h1,
    h2: colors.h2,
    h3: colors.h3,
    h4: colors.h4,
    h5: colors.h5,
    h6: colors.h6,
    link: colors.link,
    code: colors.codeText,
    blockquote: colors.blockquoteText,
  };
  return byElement[element];
}

/** Placeholder swatches for theme extensions (their colors are only known once applied). */
const extensionLightSwatch = '#fafafa,#383a42,#eef0f3,#a626a4,#4078f2,#50a14f';
const extensionDarkSwatch = '#282c34,#abb2bf,#2c313a,#c678dd,#61afef,#98c379';

interface ThemePickerItem {
  value: string;
  label: string;
  detail?: string;
  /** Comma-separated: background, text, line highlight, then token colors. */
  colors: string;
}

interface ThemePickerGroup {
  label?: string;
  items: ThemePickerItem[];
}

/** A small picture of the editor in the theme's colors: a few lines of colored tokens. */
function createThemeSwatch(colors: string): HTMLElement {
  const palette = colors.split(',').map(color => color.trim());
  const swatch = createElement('span', 'markedit-theme-swatch');
  swatch.style.backgroundColor = palette[0] ?? '#ffffff';
  swatch.style.borderColor = palette[2] ?? 'transparent';
  swatch.setAttribute('aria-hidden', 'true');

  const rows = [[3, 1], [4, 1, 5], [1, 3]];
  for (const columns of rows) {
    const row = createElement('span', 'markedit-theme-swatch-row', swatch);
    for (const index of columns) {
      const token = createElement('span', 'markedit-theme-swatch-token', row);
      token.style.backgroundColor = palette[index] ?? '#000000';
    }
  }
  return swatch;
}

let themePickerCount = 0;

/**
 * A drop-down (listbox) whose button and options show each theme's colors, which a native
 * <select> cannot. Keyboard: arrows / Home / End move, Enter or Space picks, Escape closes.
 */
function createThemePicker(
  label: string,
  groups: ThemePickerGroup[],
  value: string,
  onChange: (value: string) => void,
): HTMLElement {
  const listId = `markedit-theme-picker-list-${++themePickerCount}`;
  const items = groups.flatMap(group => group.items);
  const selected = items.find(item => item.value === value) ?? items[0];

  const wrapper = createElement('div', 'markedit-settings-field markedit-theme-picker');
  const labelElement = createElement('label', 'markedit-settings-field-label', wrapper, label);
  labelElement.id = `${listId}-label`;

  const button = createElement('button', 'markedit-chrome-input markedit-theme-picker-button', wrapper);
  button.type = 'button';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', listId);
  button.setAttribute('aria-labelledby', `${labelElement.id} ${listId}-value`);
  button.dataset.value = selected.value;
  button.appendChild(createThemeSwatch(selected.colors));
  const valueLabel = createElement('span', 'markedit-theme-picker-label', button, selected.label);
  valueLabel.id = `${listId}-value`;
  if (selected.detail !== undefined) {
    createElement('span', 'markedit-theme-picker-detail', button, selected.detail);
  }
  createElement('span', 'markedit-theme-picker-chevron', button).setAttribute('aria-hidden', 'true');

  const list = createElement('div', 'markedit-theme-picker-list', wrapper);
  list.id = listId;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-labelledby', labelElement.id);
  list.tabIndex = -1;
  list.hidden = true;

  const options: HTMLElement[] = [];
  for (const group of groups) {
    const container = group.label !== undefined ? createElement('div', 'markedit-theme-picker-group', list) : list;
    if (group.label !== undefined) {
      container.setAttribute('role', 'group');
      const heading = createElement('div', 'markedit-theme-picker-group-label', container, group.label);
      heading.id = `${listId}-group-${options.length}`;
      container.setAttribute('aria-labelledby', heading.id);
    }
    for (const item of group.items) {
      const option = createElement('div', 'markedit-theme-picker-option', container);
      option.id = `${listId}-option-${options.length}`;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', String(item.value === selected.value));
      option.dataset.value = item.value;
      option.appendChild(createThemeSwatch(item.colors));
      createElement('span', 'markedit-theme-picker-label', option, item.label);
      if (item.detail !== undefined) {
        createElement('span', 'markedit-theme-picker-detail', option, item.detail);
      }
      option.addEventListener('mousemove', () => setActive(options.indexOf(option)));
      option.addEventListener('click', () => choose(option));
      options.push(option);
    }
  }

  let activeIndex = -1;
  let isOpen = false;
  function setActive(index: number): void {
    if (index < 0 || index >= options.length) {
      return;
    }
    options[activeIndex]?.classList.remove('is-active');
    activeIndex = index;
    const option = options[index];
    option.classList.add('is-active');
    list.setAttribute('aria-activedescendant', option.id);
    // Not implemented by every DOM (e.g. jsdom).
    (option as Partial<HTMLElement>).scrollIntoView?.({ block: 'nearest' });
  }

  function onOutsidePointer(event: Event): void {
    if (!wrapper.contains(event.target as Node)) {
      close(false);
    }
  }

  function open(): void {
    if (isOpen) {
      return;
    }
    isOpen = true;
    list.hidden = false;
    wrapper.classList.add('is-open');
    button.setAttribute('aria-expanded', 'true');
    setActive(Math.max(0, options.findIndex(option => option.dataset.value === selected.value)));
    list.focus();
    document.addEventListener('mousedown', onOutsidePointer, true);
  }

  function close(restoreFocus: boolean): void {
    if (!isOpen) {
      return;
    }
    isOpen = false;
    list.hidden = true;
    wrapper.classList.remove('is-open');
    button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('mousedown', onOutsidePointer, true);
    if (restoreFocus) {
      button.focus();
    }
  }

  function choose(option: HTMLElement): void {
    close(true);
    const next = option.dataset.value ?? '';
    if (next !== selected.value) {
      onChange(next);
    }
  }

  button.addEventListener('click', () => {
    if (!isOpen) {
      open();
    } else {
      close(true);
    }
  });
  button.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      open();
    }
  });

  list.addEventListener('keydown', event => {
    const moves: Record<string, number> = {
      ArrowDown: activeIndex + 1,
      ArrowUp: activeIndex - 1,
      Home: 0,
      End: options.length - 1,
      PageDown: Math.min(options.length - 1, activeIndex + 5),
      PageUp: Math.max(0, activeIndex - 5),
    };
    if (event.key in moves) {
      event.preventDefault();
      setActive(moves[event.key]);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const option = options[activeIndex] as HTMLElement | undefined;
      if (option !== undefined) {
        choose(option);
      }
    } else if (event.key === 'Tab') {
      close(false);
    }
  });
  // Escape closes the list rather than Settings (see the global Escape handler in chrome/index.ts).
  wrapper.addEventListener('markedit-close-popup', () => close(true));

  return wrapper;
}

const fontFamilies: { value: string; label: string }[] = [
  { value: 'D2Coding', label: 'D2Coding (Default)' },
  { value: 'ui-monospace', label: 'System Mono' },
  { value: 'system-ui', label: 'System UI' },
  { value: "'Cascadia Code', monospace", label: 'Cascadia Code' },
  { value: "'Consolas', monospace", label: 'Consolas' },
  { value: "'JetBrains Mono', monospace", label: 'JetBrains Mono' },
  { value: "'Fira Code', monospace", label: 'Fira Code' },
  { value: "'SF Mono', Menlo, monospace", label: 'SF Mono' },
];

const lineHeightOptions: { value: number; label: string }[] = [
  { value: 1.2, label: 'Tight' },
  { value: 1.5, label: 'Normal' },
  { value: 1.8, label: 'Relaxed' },
];

const tabKeyBehaviorOptions: { value: number; label: string }[] = [
  { value: 0, label: 'Insert Tab' },
  { value: 1, label: 'Insert 2 Spaces' },
  { value: 2, label: 'Insert 4 Spaces' },
  { value: 3, label: 'Indent More' },
];

const indentUnitOptions: { value: string; label: string }[] = [
  { value: '  ', label: '2 Spaces' },
  { value: '    ', label: '4 Spaces' },
  { value: '\t', label: '1 Tab' },
  { value: '\t\t', label: '2 Tabs' },
];

const diagramRenderingOptions: { value: UserSettings['diagramRendering']; label: string }[] = [
  { value: 'auto', label: 'Local tools, then server' },
  { value: 'local', label: 'Local tools only' },
  { value: 'server', label: 'Diagram server only' },
];

const diagramServerOptions: { value: string; label: string }[] = [
  { value: 'https://kroki.io', label: 'kroki.io (online)' },
  { value: '', label: 'Off (offline diagrams only)' },
];

const startupOptions: { value: UserSettings['startupBehavior']; label: string }[] = [
  { value: 'newDocument', label: 'Open a new document' },
  { value: 'lastSession', label: 'Reopen last session' },
];

const appearanceOptions: { value: UserSettings['appearance']; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const languageOptions = LANGUAGE_OPTIONS;

const extensionOptions: { value: string; label: string }[] = [
  { value: 'md', label: '.md' },
  { value: 'markdown', label: '.markdown' },
  { value: 'mdown', label: '.mdown' },
  { value: 'txt', label: '.txt' },
];

const encodingOptions: { value: string; label: string }[] = [
  { value: 'UTF-8', label: 'UTF-8' },
  { value: 'UTF-8-BOM', label: 'UTF-8 with BOM' },
  { value: 'UTF-16LE', label: 'UTF-16 LE' },
  { value: 'UTF-16BE', label: 'UTF-16 BE' },
  { value: 'EUC-KR', label: 'EUC-KR' },
];

const lineBreakOptions: { value: string; label: string }[] = [
  { value: '\r\n', label: 'Windows (CRLF)' },
  { value: '\n', label: 'Unix / macOS (LF)' },
  { value: '\r', label: 'Classic Mac (CR)' },
];

const invisiblesOptions: { value: UserSettings['invisiblesBehavior']; label: string }[] = [
  { value: 'never', label: 'Never' },
  { value: 'selection', label: 'Selection' },
  { value: 'trailing', label: 'Trailing' },
  { value: 'always', label: 'Always' },
];

async function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const invoke = window.__TAURI_INTERNALS__?.invoke;
  if (invoke === undefined) {
    return undefined as T;
  }

  return await invoke(cmd, args) as T;
}

function createToggle(
  label: string,
  checked: boolean,
  onChange: (value: boolean) => void,
  disabled = false,
): HTMLElement {
  const wrapper = createElement('label', 'markedit-settings-toggle');
  const input = createElement('input', '') as HTMLInputElement;
  input.type = 'checkbox';
  input.checked = checked;
  input.disabled = disabled;
  input.addEventListener('change', () => onChange(input.checked));
  wrapper.appendChild(input);
  createElement('span', 'markedit-settings-toggle-slider', wrapper);
  createElement('span', 'markedit-settings-toggle-label', wrapper, label);
  return wrapper;
}

function createTextField(label: string, value: string, placeholder: string, onCommit: (value: string) => void): HTMLElement {
  const wrapper = createElement('div', 'markedit-settings-field');
  createElement('label', 'markedit-settings-field-label', wrapper, label);
  const input = createElement('input', 'markedit-chrome-input markedit-settings-text') as HTMLInputElement;
  input.type = 'text';
  input.value = value;
  input.placeholder = placeholder;
  input.spellcheck = false;
  // Commit on blur / Enter rather than on every keystroke.
  input.addEventListener('change', () => {
    const next = input.value.trim();
    if (next !== value) {
      onCommit(next);
    }
  });
  wrapper.appendChild(input);
  return wrapper;
}

function createSelect<T extends string | number>(
  label: string,
  options: { value: T; label: string }[],
  value: T,
  onChange: (value: T) => void,
): HTMLElement {
  const wrapper = createElement('div', 'markedit-settings-field');
  createElement('label', 'markedit-settings-field-label', wrapper, label);
  const select = createElement('select', 'markedit-chrome-input markedit-settings-select') as HTMLSelectElement;

  const hasCurrent = options.some(opt => String(opt.value) === String(value));
  const effectiveOptions = hasCurrent
    ? options
    : [{ value, label: String(value) }, ...options];

  for (const option of effectiveOptions) {
    const opt = createElement('option', '', select, option.label);
    opt.value = String(option.value);
  }
  select.value = String(value);
  select.addEventListener('change', () => {
    const raw = select.value;
    const parsed = typeof value === 'number' ? (Number(raw) as T) : (raw as T);
    onChange(parsed);
  });
  wrapper.appendChild(select);
  return wrapper;
}

function createNumberStepper(
  label: string,
  value: number,
  min: number,
  max: number,
  onChange: (value: number) => void,
): HTMLElement {
  const wrapper = createElement('div', 'markedit-settings-field');
  createElement('label', 'markedit-settings-field-label', wrapper, label);

  const controls = createElement('div', 'markedit-settings-stepper', wrapper);
  const decBtn = createButton('−', () => {
    const current = parseInt(input.value, 10) || value;
    const next = Math.max(min, Math.min(current - 1, max));
    if (next !== current) {
      input.value = String(next);
      onChange(next);
    }
  }, 'markedit-chrome-button markedit-settings-stepper-btn');
  decBtn.title = tf('Decrease {label}', { label });
  controls.appendChild(decBtn);

  const input = createElement('input', 'markedit-chrome-input markedit-settings-number') as HTMLInputElement;
  input.type = 'number';
  input.min = String(min);
  input.max = String(max);
  input.value = String(value);
  input.addEventListener('change', () => {
    const parsed = parseInt(input.value, 10);
    if (!Number.isNaN(parsed)) {
      const clamped = Math.max(min, Math.min(parsed, max));
      input.value = String(clamped);
      onChange(clamped);
    }
  });
  controls.appendChild(input);

  const incBtn = createButton('+', () => {
    const current = parseInt(input.value, 10) || value;
    const next = Math.max(min, Math.min(current + 1, max));
    if (next !== current) {
      input.value = String(next);
      onChange(next);
    }
  }, 'markedit-chrome-button markedit-settings-stepper-btn');
  incBtn.title = tf('Increase {label}', { label });
  controls.appendChild(incBtn);

  return wrapper;
}

export function createSettingsModal(
  initialTab: SettingsTab = 'general',
  onClose: () => void,
): SettingsModalController {
  let settings = normalizeUserSettings(window.config);
  let activeTab: SettingsTab = initialTab;
  let mutationVersion = 0;
  /** The theme whose preview styles the Preview tab edits; starts at the theme in use. */
  let previewStyleThemeKey = activePreviewThemeKey() || settings.theme;

  const core = window.webModules.core as unknown as { restoreFocus: () => void } | undefined;
  const configModule = window.webModules.config as unknown as {
    setTheme?: (args: { name: string }) => void;
    setFontFace?: (args: { fontFace: { family: string } }) => void;
    setFontSize?: (args: { fontSize: number }) => void;
    setShowLineNumbers?: (args: { enabled: boolean }) => void;
    setShowActiveLineIndicator?: (args: { enabled: boolean }) => void;
    setInvisiblesBehavior?: (args: { behavior: InvisiblesBehavior }) => void;
    setTypewriterMode?: (args: { enabled: boolean }) => void;
    setFocusMode?: (args: { enabled: boolean }) => void;
    setLineWrapping?: (args: { enabled: boolean }) => void;
    setLineHeight?: (args: { lineHeight: number }) => void;
    setTabKeyBehavior?: (args: { behavior: TabKeyBehavior }) => void;
    setIndentUnit?: (args: { unit: string }) => void;
    setSuggestWhileTyping?: (args: { enabled: boolean }) => void;
    setAutoCharacterPairs?: (args: { enabled: boolean }) => void;
    setSmartQuotesEnabled?: (args: { enabled: boolean }) => void;
    setDefaultLineBreak?: (args: { lineBreak?: string }) => void;
  } | undefined;

  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop markedit-chrome-settings-backdrop');
  backdrop.addEventListener('click', event => {
    if (event.target === backdrop) {
      close();
    }
  });

  const dialog = createElement('div', 'markedit-chrome-panel markedit-chrome-settings-modal', backdrop);

  const header = createElement('div', 'markedit-chrome-settings-header', dialog);
  const titleRow = createElement('div', 'markedit-chrome-settings-title-row', header);
  const titleEl = createElement('div', 'markedit-chrome-settings-title', titleRow, t('Settings'));
  setupModalTitleBar(titleRow, titleEl, close, { centeredTitle: true });

  const tabsRow = createElement('div', 'markedit-chrome-settings-tabs', header);
  const tabs: Record<SettingsTab, string> = {
    general: 'General',
    editor: 'Editor',
    assistant: 'Assistant',
    preview: 'Preview',
    window: 'Window',
  };
  const tabButtons = new Map<SettingsTab, HTMLButtonElement>();
  for (const key of Object.keys(tabs) as SettingsTab[]) {
    const button = createElement('button', 'markedit-chrome-settings-tab');
    button.type = 'button';
    button.textContent = t(tabs[key]);
    button.addEventListener('click', () => {
      activeTab = key;
      render();
    });
    tabButtons.set(key, button);
    tabsRow.appendChild(button);
  }

  const body = createElement('div', 'markedit-chrome-settings-body', dialog);

  /** Active shortcut recorder, cleared when the settings modal closes. */
  let endKeyboardRecording: (() => void) | undefined;
  let keyboardFilter = '';
  let replacementFilter = '';
  let replacementCategory: 'all' | TextReplacementCategory = 'all';

  async function refreshState(): Promise<void> {
    const versionAtStart = mutationVersion;
    try {
      const result = await invokeTauri<unknown>('settings_get_state');
      if (result !== undefined && mutationVersion === versionAtStart) {
        settings = normalizeUserSettings(result, settings);
        applyAllLocal(settings);
      }
    } catch (error) {
      console.error('Failed to load settings state:', error);
    }
    if (mutationVersion === versionAtStart) {
      render();
    }
  }

  async function updateSetting<K extends keyof UserSettings>(key: K, value: UserSettings[K]): Promise<void> {
    const currentVersion = ++mutationVersion;
    settings = { ...settings, [key]: value };
    applyLocalChange(key, value);
    render();

    try {
      const result = await invokeTauri<unknown>('settings_update', { patch: { [key]: value } });
      if (result !== undefined && mutationVersion === currentVersion) {
        settings = normalizeUserSettings(result, settings);
        render();
      }
    } catch (error) {
      console.error(`Failed to update setting ${String(key)}:`, error);
    }
  }

  async function resetSettings(): Promise<void> {
    const currentVersion = ++mutationVersion;
    try {
      const result = await invokeTauri<unknown>('settings_reset');
      if (result !== undefined && mutationVersion === currentVersion) {
        settings = normalizeUserSettings(result);
      } else if (result === undefined) {
        settings = normalizeUserSettings({});
      }
      applyAllLocal(settings);
    } catch (error) {
      console.error('Failed to reset settings:', error);
    }
    render();
  }

  async function openSettingsFile(): Promise<void> {
    await invokeTauri<void>('settings_open_file');
  }

  function applyLocalChange<K extends keyof UserSettings>(key: K, value: UserSettings[K]): void {
    // Update in place: theme extensions hook properties of this object (e.g. `theme`).
    Object.assign(window.config, { [key]: value });

    switch (key) {
      case 'theme':
        configModule?.setTheme?.({ name: value as string });
        break;
      case 'themeExtension':
        setThemeExtension(String(value));
        applyPreviewThemeStyles();
        break;
      case 'previewThemeStyles':
        setPreviewThemeStyles(value);
        break;
      case 'fontSize':
        configModule?.setFontSize?.({ fontSize: Number(value) });
        break;
      case 'showLineNumbers':
        configModule?.setShowLineNumbers?.({ enabled: Boolean(value) });
        window.dispatchEvent(new Event('markedit-settings-synced'));
        break;
      case 'showActiveLineIndicator':
        configModule?.setShowActiveLineIndicator?.({ enabled: Boolean(value) });
        break;
      case 'invisiblesBehavior':
        configModule?.setInvisiblesBehavior?.({ behavior: value as InvisiblesBehavior });
        break;
      case 'typewriterMode':
        configModule?.setTypewriterMode?.({ enabled: Boolean(value) });
        break;
      case 'focusMode':
        configModule?.setFocusMode?.({ enabled: Boolean(value) });
        break;
      case 'focusModeScope':
        window.chromeUI?.setFocusModeScope(oneOf(value, ['line', 'sentence', 'paragraph'], 'line'));
        break;
      case 'livePreview':
        if (window.chromeUI === undefined) {
          setEditorLivePreview(Boolean(value));
        } else {
          window.chromeUI.setEditorLivePreview(Boolean(value));
        }
        break;
      case 'livePreviewElements': {
        const nextElements = normalizeLivePreviewElements(value);
        if (window.chromeUI === undefined) {
          setLivePreviewElements(nextElements);
        } else {
          window.chromeUI.setLivePreviewElements(nextElements);
        }
        break;
      }
      case 'lineWrapping':
        configModule?.setLineWrapping?.({ enabled: Boolean(value) });
        break;
      case 'lineHeight':
        configModule?.setLineHeight?.({ lineHeight: Number(value) });
        break;
      case 'tabKeyBehavior':
        configModule?.setTabKeyBehavior?.({ behavior: Number(value) as TabKeyBehavior });
        break;
      case 'indentUnit':
        configModule?.setIndentUnit?.({ unit: String(value) });
        break;
      case 'suggestWhileTyping':
        configModule?.setSuggestWhileTyping?.({ enabled: Boolean(value) });
        break;
      case 'autoCharacterPairs':
        configModule?.setAutoCharacterPairs?.({ enabled: Boolean(value) });
        break;
      case 'imagePasteFolder': {
        const folder = String(value);
        settings = { ...settings, imagePasteFolder: folder };
        window.config.imagePasteFolder = folder;
        break;
      }
      case 'smartQuotesEnabled':
        configModule?.setSmartQuotesEnabled?.({ enabled: Boolean(value) });
        break;
      case 'selectionToolbar': {
        const enabled = Boolean(value);
        settings = { ...settings, selectionToolbar: enabled };
        const userSettings = (window as unknown as { MarkEdit?: { userSettings?: Record<string, unknown> } }).MarkEdit?.userSettings;
        if (userSettings !== undefined) {
          userSettings.selectionToolbar = enabled;
        }
        break;
      }
      case 'autoArrows': {
        const enabled = Boolean(value);
        settings = { ...settings, autoArrows: enabled };
        const userSettings = (window as unknown as { MarkEdit?: { userSettings?: Record<string, unknown> } }).MarkEdit?.userSettings;
        if (userSettings !== undefined) {
          userSettings.autoArrows = enabled;
        }
        break;
      }
      case 'arrowReplacements': {
        const serialized = String(value);
        settings = { ...settings, arrowReplacements: serialized };
        const userSettings = (window as unknown as { MarkEdit?: { userSettings?: Record<string, unknown> } }).MarkEdit?.userSettings;
        if (userSettings !== undefined) {
          userSettings.arrowReplacements = serialized;
        }
        break;
      }
      case 'defaultLineBreak':
        configModule?.setDefaultLineBreak?.({ lineBreak: String(value) });
        break;
      case 'fontFamily':
        window.config.fontFace = { ...window.config.fontFace, family: value as string };
        configModule?.setFontFace?.({ fontFace: { family: value as string } });
        break;
      case 'appearance': {
        const appearance = value as UserSettings['appearance'];
        document.documentElement.dataset.appearance = appearance;
        const pair = findThemePair(settings.theme);
        if (pair !== undefined && (appearance === 'dark' || appearance === 'light')) {
          const counterpart = appearance === 'dark' ? pair.dark : pair.light;
          if (counterpart !== settings.theme) {
            settings = { ...settings, theme: counterpart };
            window.config.theme = counterpart;
            configModule?.setTheme?.({ name: counterpart });
          }
          document.documentElement.dataset.themeMode = appearance;
        } else if (appearance === 'dark' && settings.theme.endsWith('-light')) {
          const darkCounterpart = settings.theme.replace(/-light$/, '-dark');
          settings = { ...settings, theme: darkCounterpart };
          window.config.theme = darkCounterpart;
          configModule?.setTheme?.({ name: darkCounterpart });
          document.documentElement.dataset.themeMode = 'dark';
        } else if (appearance === 'light' && settings.theme.endsWith('-dark')) {
          const lightCounterpart = settings.theme.replace(/-dark$/, '-light');
          settings = { ...settings, theme: lightCounterpart };
          window.config.theme = lightCounterpart;
          configModule?.setTheme?.({ name: lightCounterpart });
          document.documentElement.dataset.themeMode = 'light';
        }
        break;
      }
      case 'language': {
        const nextLang = oneOf(value, ['system', ...SUPPORTED_UI_LANGUAGES] as const, 'system');
        settings = { ...settings, language: nextLang };
        setUiLanguage(nextLang);
        render();
        break;
      }
      case 'keybindings':
        settings = { ...settings, keybindings: String(value) };
        break;
      case 'reduceTransparency': {
        const reduced = Boolean(value);
        document.documentElement.dataset.reduceTransparency = String(reduced);
        document.body.classList.toggle('markedit-reduce-transparency', reduced);
        break;
      }
      case 'uiFontSize': {
        const nextSize = normalizeUiFontSize(value);
        settings = { ...settings, uiFontSize: nextSize };
        applyUiFontSize(nextSize);
        break;
      }
      case 'uiFontFamily': {
        const nextFamily = normalizeUiFontFamily(value);
        settings = { ...settings, uiFontFamily: nextFamily };
        applyUiFontFamily(nextFamily);
        break;
      }
      case 'sidebarFontSize': {
        const nextSize = normalizeUiFontSize(value);
        settings = { ...settings, sidebarFontSize: nextSize };
        applySidebarFontSize(nextSize);
        break;
      }
      case 'sidebarFontFamily': {
        const nextFamily = normalizeUiFontFamily(value);
        settings = { ...settings, sidebarFontFamily: nextFamily };
        applySidebarFontFamily(nextFamily);
        break;
      }
      case 'markdownRenderer':
        window.chromeUI?.setMarkdownRenderer(String(value));
        break;
      case 'supermarkCaptionGuidelines':
        if (window.chromeUI === undefined) {
          superMarkdownEngine.setSupermarkCaptionGuidelines(Boolean(value));
        } else {
          window.chromeUI.setSupermarkCaptionGuidelines(Boolean(value));
        }
        break;
      case 'enableCodeExecution':
        window.chromeUI?.setCodeExecutionEnabled(Boolean(value));
        break;
      case 'codeExecutionTimeoutSeconds':
        break;
      case 'diagramServer':
        if (window.chromeUI === undefined) {
          setDiagramServer(String(value));
        } else {
          window.chromeUI.setDiagramServer(String(value));
        }
        break;
      case 'diagramRendering':
        if (window.chromeUI === undefined) {
          setDiagramRendering(String(value));
        } else {
          window.chromeUI.setDiagramRendering(String(value));
        }
        break;
      case 'plantumlCommand':
      case 'javaHome':
      case 'd2Command':
      case 'graphvizCommand':
        // Rendered results are cached by source; re-render with the new tool.
        clearDiagramCache();
        window.chromeUI?.setDiagramRendering(settings.diagramRendering);
        break;
      case 'pandocCommand':
      case 'gitCommand':
      case 'startupBehavior':
      case 'checkForUpdates':
      case 'defaultTextEncoding':
      case 'insertFinalNewline':
      case 'newFilenameExtension':
      case 'trimTrailingWhitespace':
        break;
    }
  }

  function applyAllLocal(next: UserSettings): void {
    applyLocalChange('theme', next.theme);
    applyLocalChange('themeExtension', next.themeExtension);
    applyLocalChange('fontFamily', next.fontFamily);
    applyLocalChange('fontSize', next.fontSize);
    applyLocalChange('showLineNumbers', next.showLineNumbers);
    applyLocalChange('showActiveLineIndicator', next.showActiveLineIndicator);
    applyLocalChange('invisiblesBehavior', next.invisiblesBehavior);
    applyLocalChange('typewriterMode', next.typewriterMode);
    applyLocalChange('focusMode', next.focusMode);
    applyLocalChange('focusModeScope', next.focusModeScope ?? 'line');
    applyLocalChange('livePreview', next.livePreview);
    applyLocalChange('livePreviewElements', next.livePreviewElements);
    applyLocalChange('lineWrapping', next.lineWrapping);
    applyLocalChange('lineHeight', next.lineHeight);
    applyLocalChange('tabKeyBehavior', next.tabKeyBehavior);
    applyLocalChange('indentUnit', next.indentUnit);
    applyLocalChange('suggestWhileTyping', next.suggestWhileTyping);
    applyLocalChange('autoCharacterPairs', next.autoCharacterPairs);
    applyLocalChange('imagePasteFolder', next.imagePasteFolder);
    applyLocalChange('smartQuotesEnabled', next.smartQuotesEnabled);
    applyLocalChange('selectionToolbar', next.selectionToolbar);
    applyLocalChange('defaultLineBreak', next.defaultLineBreak);
    applyLocalChange('reduceTransparency', next.reduceTransparency);
    applyLocalChange('uiFontSize', next.uiFontSize);
    applyLocalChange('uiFontFamily', next.uiFontFamily ?? '');
    applyLocalChange('sidebarFontSize', next.sidebarFontSize ?? 0);
    applyLocalChange('sidebarFontFamily', next.sidebarFontFamily ?? '');
    applyLocalChange('markdownRenderer', next.markdownRenderer);
    applyLocalChange('diagramServer', next.diagramServer);
    applyLocalChange('diagramRendering', next.diagramRendering);
    applyLocalChange('plantumlCommand', next.plantumlCommand);
    applyLocalChange('javaHome', next.javaHome);
    applyLocalChange('d2Command', next.d2Command);
    applyLocalChange('graphvizCommand', next.graphvizCommand ?? '');
    applyLocalChange('pandocCommand', next.pandocCommand ?? '');
    applyLocalChange('gitCommand', next.gitCommand ?? '');
    applyLocalChange('previewThemeStyles', next.previewThemeStyles);
    applyLocalChange('supermarkCaptionGuidelines', next.supermarkCaptionGuidelines);
    applyLocalChange('enableCodeExecution', next.enableCodeExecution);
    applyLocalChange('codeExecutionTimeoutSeconds', next.codeExecutionTimeoutSeconds);
    document.documentElement.dataset.appearance = next.appearance;
  }

  function close(): void {
    window.removeEventListener('markedit-language-changed', onExternalLanguageChanged);
    endKeyboardRecording?.();
    endKeyboardRecording = undefined;
    backdrop.remove();
    onClose();
    core?.restoreFocus();
  }

  function onExternalLanguageChanged(): void {
    if (!backdrop.isConnected) {
      window.removeEventListener('markedit-language-changed', onExternalLanguageChanged);
      return;
    }
    const nextLang = oneOf(
      (window as unknown as { MarkEdit?: { userSettings?: { language?: unknown } } }).MarkEdit?.userSettings?.language,
      ['system', ...SUPPORTED_UI_LANGUAGES] as const,
      settings.language ?? 'system',
    );
    settings = { ...settings, language: nextLang };
    render();
  }
  window.addEventListener('markedit-language-changed', onExternalLanguageChanged);

  function createSection(title: string): HTMLElement {
    const section = createElement('div', 'markedit-settings-section', body);
    createElement('div', 'markedit-settings-section-title', section, title);
    return section;
  }

  /** Theme drop-down: built-in themes, then installed theme extensions (as in MarkEdit's Theme pop-up). */
  /** Theme drop-down with a color preview of each theme: built-in themes, then installed theme extensions. */
  function createThemeSelect(): HTMLElement {
    const extensionPrefix = 'extension:';
    const currentDark = isDarkThemeId(settings.theme);
    const currentPair = findThemePair(settings.theme);
    const current = settings.themeExtension !== ''
      ? `${extensionPrefix}${settings.themeExtension}`
      : (currentPair?.family ?? settings.theme);

    const swatchById = new Map(builtInThemes.map(theme => [theme.id, theme.colors]));
    const groups: ThemePickerGroup[] = [{
      label: t('Built-in'),
      items: BUILTIN_THEME_PAIRS.map(pair => {
        const swatchThemeId = currentDark ? pair.dark : pair.light;
        return {
          value: pair.family,
          label: pair.label,
          colors: swatchById.get(swatchThemeId) ?? extensionLightSwatch,
        };
      }),
    }];
    const extensions = listThemeExtensions();
    if (extensions.length > 0) {
      groups.push({
        label: t('Extensions'),
        items: extensions.map(extension => {
          const modes = extension.light && extension.dark
            ? t('Light & Dark')
            : extension.dark
              ? t('Dark only')
              : t('Light only');
          const customSwatch = currentDark
            ? (extension.darkColors ?? extension.lightColors)
            : (extension.lightColors ?? extension.darkColors);
          return {
            value: `${extensionPrefix}${extension.capability}`,
            label: extension.label,
            detail: modes,
            colors: customSwatch ?? (extension.dark && !extension.light ? extensionDarkSwatch : extensionLightSwatch),
          };
        }),
      });
    }

    // Keep an unknown saved value (e.g. an uninstalled extension) visible instead of silently showing another theme.
    if (!groups.some(group => group.items.some(item => item.value === current))) {
      groups.unshift({ items: [{ value: current, label: settings.themeExtension || settings.theme, colors: extensionLightSwatch }] });
    }

    return createThemePicker(t('Theme'), groups, current, value => {
      if (value.startsWith(extensionPrefix)) {
        void updateSetting('themeExtension', value.slice(extensionPrefix.length));
        return;
      }

      // A built-in theme replaces any theme extension and keeps the active Light/Dark mode.
      const pair = BUILTIN_THEME_PAIRS.find(item => item.family === value);
      const nextTheme = pair === undefined
        ? value
        : (isDarkThemeId(settings.theme) ? pair.dark : pair.light);
      if (settings.themeExtension !== '') {
        void updateSetting('themeExtension', '');
      }
      void updateSetting('theme', nextTheme);
    });
  }

  function renderEditorTab(): void {
    const fontSection = createSection(t('Font'));
    const fontFamilyField = createSelect(
      t('Font Family'),
      fontFamilies.map(o => ({ ...o, label: o.value === 'D2Coding' || o.value === 'ui-monospace' || o.value === 'system-ui' ? t(o.label) : o.label })),
      settings.fontFamily,
      value => {
        void updateSetting('fontFamily', value);
      });
    fontSection.appendChild(fontFamilyField);
    const fontSizeField = createNumberStepper(t('Font Size'), settings.fontSize, 10, 36, value => {
      void updateSetting('fontSize', value);
    });
    fontSection.appendChild(fontSizeField);

    const themeSection = createSection(t('Theme'));
    themeSection.appendChild(createThemeSelect());
    createElement('div', 'markedit-settings-hint', themeSection,
      t('Select a theme family here. Switch between Light Mode and Dark Mode in the View menu.'));

    const themeActions = createElement('div', 'markedit-settings-theme-actions', themeSection);
    const moreThemesButton = createButton(t('Get More Themes...'), () => {
      window.chromeUI?.openExtensionsManager('discover');
    }, 'markedit-chrome-button markedit-settings-more-themes');
    themeActions.appendChild(moreThemesButton);

    const createSampleThemeButton = createButton(t('Create Sample Theme...'), () => {
      void (async () => {
        try {
          const result = await invokeTauri<{ path?: string }>('extensions_create_sample_theme', {});
          if (typeof result.path === 'string' && result.path.length > 0) {
            await invokeTauri('open_document', { path: result.path });
            close();
          }
        } catch (err) {
          console.error('[SuperMark] Failed to create sample theme:', err);
        }
      })();
    }, 'markedit-chrome-button');
    themeActions.appendChild(createSampleThemeButton);

    const displaySection = createSection(t('Display'));
    displaySection.appendChild(createToggle(t('Line Numbers'), settings.showLineNumbers, value => {
      void updateSetting('showLineNumbers', value);
    }));
    displaySection.appendChild(createToggle(t('Active Line Indicator'), settings.showActiveLineIndicator, value => {
      void updateSetting('showActiveLineIndicator', value);
    }));
    const invisiblesField = createSelect(t('Invisible Characters'), invisiblesOptions.map(o => ({ ...o, label: t(o.label) })), settings.invisiblesBehavior, value => {
      void updateSetting('invisiblesBehavior', value);
    });
    displaySection.appendChild(invisiblesField);

    const editSection = createSection(t('Edit Behavior'));
    editSection.appendChild(createToggle(t('Line Wrapping'), settings.lineWrapping, value => {
      void updateSetting('lineWrapping', value);
    }));
    editSection.appendChild(createToggle(t('Typewriter Mode'), settings.typewriterMode, value => {
      void updateSetting('typewriterMode', value);
    }));
    editSection.appendChild(createToggle(t('Focus Mode'), settings.focusMode, value => {
      void updateSetting('focusMode', value);
    }));
    editSection.appendChild(createSelect(
      t('Focus Mode Scope'),
      [
        { value: 'line', label: t('Line') },
        { value: 'sentence', label: t('Sentence') },
        { value: 'paragraph', label: t('Paragraph') },
      ],
      settings.focusModeScope ?? 'line',
      value => {
        void updateSetting('focusModeScope', value);
      },
    ));
    editSection.appendChild(createToggle(t('Live Preview in Editor (Hybrid View)'), settings.livePreview, value => {
      void updateSetting('livePreview', value);
    }));
    createElement('div', 'markedit-settings-hint', editSection,
      'Choose which Markdown elements render inline inside the editor when Live Preview in Editor is enabled:');

    const liveElementsGrid = createElement('div', 'markedit-settings-subtoggles', editSection);
    if (!settings.livePreview) {
      liveElementsGrid.classList.add('is-inactive');
    }
    const elementItems: Array<{ key: keyof LivePreviewElements; label: string }> = [
      { key: 'tables', label: t('Tables') },
      { key: 'images', label: t('Images') },
      { key: 'diagrams', label: t('Diagrams (Mermaid / PlantUML / D2 / Dot)') },
      { key: 'math', label: t('Math (LaTeX)') },
      { key: 'embeds', label: t('Note Embeds (![[note]])') },
      { key: 'callouts', label: t('Callouts, Blockquotes & Rules') },
      { key: 'tasks', label: t('Task Checkboxes') },
      { key: 'inlineSyntax', label: t('Hide Inactive Markdown Syntax') },
    ];
    for (const item of elementItems) {
      const checked = settings.livePreviewElements[item.key];
      liveElementsGrid.appendChild(createToggle(item.label, checked, value => {
        const nextElements: LivePreviewElements = {
          ...settings.livePreviewElements,
          [item.key]: value,
        };
        void updateSetting('livePreviewElements', nextElements);
      }));
    }
    const lineHeightField = createSelect(t('Line Height'), lineHeightOptions.map(o => ({ ...o, label: t(o.label) })), settings.lineHeight, value => {
      void updateSetting('lineHeight', value);
    });
    editSection.appendChild(lineHeightField);

    const indentSection = createSection(t('Indentation'));
    const tabBehaviorField = createSelect(t('Tab Key Behavior'), tabKeyBehaviorOptions.map(o => ({ ...o, label: t(o.label) })), settings.tabKeyBehavior, value => {
      void updateSetting('tabKeyBehavior', value);
    });
    indentSection.appendChild(tabBehaviorField);
    const indentUnitField = createSelect(t('Indent Unit'), indentUnitOptions.map(o => ({ ...o, label: t(o.label) })), settings.indentUnit, value => {
      void updateSetting('indentUnit', value);
    });
    indentSection.appendChild(indentUnitField);
  }

  function renderAssistantTab(): void {
    const formatSection = createSection(t('Format Files'));
    formatSection.appendChild(createToggle(t('Insert Final Newline'), settings.insertFinalNewline, value => {
      void updateSetting('insertFinalNewline', value);
    }));
    formatSection.appendChild(createToggle(t('Trim Trailing Whitespace'), settings.trimTrailingWhitespace, value => {
      void updateSetting('trimTrailingWhitespace', value);
    }));

    const wordsSection = createSection(t('Words & Characters'));
    wordsSection.appendChild(createToggle(t('Suggest While Typing'), settings.suggestWhileTyping, value => {
      void updateSetting('suggestWhileTyping', value);
    }));
    wordsSection.appendChild(createToggle(t('Auto Character Pairs'), settings.autoCharacterPairs, value => {
      void updateSetting('autoCharacterPairs', value);
    }));
    wordsSection.appendChild(createToggle(t('Smart Quotes'), settings.smartQuotesEnabled, value => {
      void updateSetting('smartQuotesEnabled', value);
    }));
    wordsSection.appendChild(createToggle(t('Selection Floating Toolbar'), settings.selectionToolbar, value => {
      void updateSetting('selectionToolbar', value);
    }));

    const imageSection = createSection(t('Image Paste'));
    imageSection.appendChild(createTextField(t('Image Folder'), settings.imagePasteFolder, 'assets or images/${documentBaseName}', value => {
      void updateSetting('imagePasteFolder', value);
    }));
    createElement(
      'div',
      'markedit-settings-note',
      imageSection,
      t('Relative to the document folder (e.g. assets, ., images/${documentBaseName}). Empty defaults to assets.'),
    );

    renderTextReplacementsSection();
    renderKeyboardSection();
  }

  function startComboRecorder(options: {
    button: HTMLButtonElement;
    note: HTMLElement;
    onCancel: () => void;
    onClear: () => void;
    onAssign: (combo: string) => void;
  }): void {
    endKeyboardRecording?.();
    endKeyboardRecording = undefined;

    const { button, note, onCancel, onClear, onAssign } = options;
    button.textContent = t('Press keys…');
    button.classList.add('markedit-keybindings-recording');
    note.textContent = t('Press a key combination. Esc cancels, Backspace clears.');

    const finish = () => {
      endKeyboardRecording?.();
      endKeyboardRecording = undefined;
    };

    const handler = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();

      if (event.key === 'Escape') {
        finish();
        button.classList.remove('markedit-keybindings-recording');
        onCancel();
        return;
      }
      if ((event.key === 'Backspace' || event.key === 'Delete')
        && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        finish();
        button.classList.remove('markedit-keybindings-recording');
        onClear();
        return;
      }
      if (event.key === 'Control' || event.key === 'Meta' || event.key === 'Alt' || event.key === 'Shift') {
        const held: string[] = [];
        if (event.ctrlKey || event.metaKey) {
          held.push(displayKeyCombo('Ctrl'));
        }
        if (event.altKey) {
          held.push(displayKeyCombo('Alt'));
        }
        if (event.shiftKey) {
          held.push(displayKeyCombo('Shift'));
        }
        button.textContent = held.length > 0 ? `${held.join('+')}+…` : t('Press keys…');
        return;
      }

      const combo = keyComboFromEvent(event);
      if (combo === null) {
        note.textContent = t('Add a modifier (Ctrl/Cmd, Alt or Shift) to the shortcut.');
        return;
      }
      finish();
      button.classList.remove('markedit-keybindings-recording');
      onAssign(combo);
    };

    endKeyboardRecording = () => {
      window.removeEventListener('keydown', handler, true);
    };
    window.addEventListener('keydown', handler, true);
  }

  function renderTextReplacementsSection(): void {
    const section = createSection(t('Text Replacements & Shortcuts'));
    section.appendChild(createToggle(t('Enable Text Replacements & Shortcuts'), settings.autoArrows, value => {
      void updateSetting('autoArrows', value);
    }));
    createElement(
      'p',
      'markedit-chrome-settings-help',
      section,
      t('Replace symbols as you type (-> →, != ≠, +- ±, ~= ≈, ... …, (c) ©), expand with Space/Tab/Enter (/date, /todo, /table, ;check, ;deg), or bind a keyboard shortcut to any symbol/snippet. Tokens: {{date}}, {{time}}, {{datetime}}, {{filename}}, $0 (cursor), \\n.'),
    );

    const toolbar = createElement('div', 'markedit-replacements-toolbar', section);
    const search = createElement('input', 'markedit-chrome-input markedit-replacements-search') as HTMLInputElement;
    search.type = 'search';
    search.placeholder = t('Filter replacements and shortcuts');
    search.value = replacementFilter;
    search.spellcheck = false;
    toolbar.appendChild(search);

    const catSelect = createElement('select', 'markedit-chrome-input markedit-replacements-filter') as HTMLSelectElement;
    for (const opt of [
      { value: 'all', label: t('All') },
      { value: 'symbols', label: t('Symbols') },
      { value: 'snippets', label: t('Snippets') },
      { value: 'custom', label: t('Custom') },
    ]) {
      const option = createElement('option', '', catSelect, opt.label) as HTMLOptionElement;
      option.value = opt.value;
      if (opt.value === replacementCategory) {
        option.selected = true;
      }
    }
    toolbar.appendChild(catSelect);

    const table = createElement('div', 'markedit-replacements', section);
    const header = createElement('div', 'markedit-replacements-header', table);
    createElement('div', '', header, t('On'));
    createElement('div', '', header, t('Trigger'));
    createElement('div', '', header, t('Mode'));
    createElement('div', '', header, t('Shortcut'));
    createElement('div', '', header, t('Replace With'));
    createElement('div', '', header, '');
    const listBody = createElement('div', 'markedit-replacements-body', table);
    const note = createElement('div', 'markedit-keybindings-note', section);

    const rules = parseTextReplacements(settings.arrowReplacements);
    const saveRules = (nextRules: TextReplacementRule[]) => {
      void updateSetting('arrowReplacements', serializeTextReplacements(nextRules));
    };

    const assignRuleShortcut = (targetRule: TextReplacementRule, combo: string) => {
      const normalized = normalizeKeyCombo(combo);
      if (normalized === '') {
        return;
      }
      for (const existing of rules) {
        if (existing !== targetRule && existing.shortcut !== undefined && normalizeKeyCombo(existing.shortcut) === normalized) {
          delete existing.shortcut;
        }
      }
      targetRule.shortcut = normalized;
      const appConflict = actionForCombo(settings.keybindings, normalized);
      const conflictAction = appConflict === undefined
        ? undefined
        : KEYBINDING_ACTIONS.find(candidate => candidate.id === appConflict);
      if (conflictAction !== undefined) {
        note.textContent = tf('Note: {combo} is also used by "{label}".', {
          combo: displayKeyCombo(normalized),
          label: t(conflictAction.label),
        });
      } else {
        note.textContent = tf('Shortcut {combo} assigned to {target}.', {
          combo: displayKeyCombo(normalized),
          target: targetRule.trigger || targetRule.replacement,
        });
      }
      saveRules(rules);
    };

    const renderRows = () => {
      listBody.replaceChildren();
      const query = replacementFilter.trim().toLowerCase();
      const visible = rules.filter(rule => {
        if (replacementCategory !== 'all' && rule.category !== replacementCategory) {
          return false;
        }
        if (query.length === 0) {
          return true;
        }
        return rule.trigger.toLowerCase().includes(query)
          || rule.replacement.toLowerCase().includes(query)
          || (rule.shortcut ?? '').toLowerCase().includes(query)
          || (rule.description ?? '').toLowerCase().includes(query);
      });

      if (visible.length === 0) {
        createElement('div', 'markedit-keybindings-empty', listBody, t('No matching shortcuts.'));
        return;
      }

      const ruleLabel = (rule: TextReplacementRule): string =>
        rule.trigger !== '' ? rule.trigger : (rule.shortcut ?? rule.replacement);

      for (const rule of visible) {
        const label = ruleLabel(rule);
        const row = createElement('div', 'markedit-replacements-row', listBody);
        if (rule.description !== undefined) {
          row.title = rule.description;
        }

        const enabledBox = createElement('input', 'markedit-replacements-enabled', row) as HTMLInputElement;
        enabledBox.type = 'checkbox';
        enabledBox.checked = rule.enabled;
        enabledBox.ariaLabel = tf('Enable {target}', { target: label });
        enabledBox.addEventListener('change', () => {
          rule.enabled = enabledBox.checked;
          saveRules(rules);
        });

        const triggerInput = createElement('input', 'markedit-chrome-input markedit-replacements-trigger', row) as HTMLInputElement;
        triggerInput.type = 'text';
        triggerInput.value = rule.trigger;
        triggerInput.placeholder = '-';
        triggerInput.spellcheck = false;
        triggerInput.ariaLabel = t('Trigger');
        triggerInput.addEventListener('change', () => {
          const next = triggerInput.value.trim();
          if (next.length === 0 && (rule.shortcut === undefined || rule.shortcut.length === 0)) {
            triggerInput.value = rule.trigger;
            return;
          }
          rule.trigger = next;
          saveRules(rules);
        });

        const modeSelect = createElement('select', 'markedit-chrome-input markedit-replacements-mode', row) as HTMLSelectElement;
        for (const modeOpt of [
          { value: 'instant', label: t('Instant') },
          { value: 'boundary', label: t('Space/Tab') },
        ]) {
          const option = createElement('option', '', modeSelect, modeOpt.label) as HTMLOptionElement;
          option.value = modeOpt.value;
          if (modeOpt.value === rule.mode) {
            option.selected = true;
          }
        }
        modeSelect.ariaLabel = tf('Mode for {target}', { target: rule.trigger || rule.replacement });
        modeSelect.addEventListener('change', () => {
          rule.mode = modeSelect.value as TextReplacementMode;
          saveRules(rules);
        });

        const shortcutBtn = createButton(
          rule.shortcut !== undefined ? displayKeyCombo(rule.shortcut) : t('Set key'),
          () => {
            startComboRecorder({
              button: shortcutBtn,
              note,
              onCancel: () => renderRows(),
              onClear: () => {
                delete rule.shortcut;
                saveRules(rules);
              },
              onAssign: combo => assignRuleShortcut(rule, combo),
            });
          },
          'markedit-chrome-button markedit-replacements-hotkey',
        ) as HTMLButtonElement;
        shortcutBtn.title = rule.shortcut !== undefined
          ? tf('Shortcut: {combo}', { combo: displayKeyCombo(rule.shortcut) })
          : t('Click to record a shortcut key');
        shortcutBtn.ariaLabel = tf('Shortcut for {target}', { target: rule.trigger || rule.replacement });
        row.appendChild(shortcutBtn);

        const outputInput = createElement('input', 'markedit-chrome-input markedit-replacements-output', row) as HTMLInputElement;
        outputInput.type = 'text';
        outputInput.value = formatReplacementInput(rule.replacement);
        outputInput.spellcheck = false;
        outputInput.ariaLabel = tf('Replacement for {target}', { target: rule.trigger || rule.replacement });
        outputInput.addEventListener('change', () => {
          const next = parseReplacementInput(outputInput.value);
          if (next.length === 0) {
            outputInput.value = formatReplacementInput(rule.replacement);
            return;
          }
          rule.replacement = next;
          saveRules(rules);
        });

        const delBtn = createButton('×', () => {
          const idx = rules.indexOf(rule);
          if (idx !== -1) {
            rules.splice(idx, 1);
            saveRules(rules);
          }
        }, 'markedit-chrome-button markedit-keybindings-reset') as HTMLButtonElement;
        delBtn.title = tf('Delete {target}', { target: rule.trigger || rule.replacement });
        delBtn.ariaLabel = tf('Delete {target}', { target: rule.trigger || rule.replacement });
        row.appendChild(delBtn);
      }
    };

    search.addEventListener('input', () => {
      replacementFilter = search.value;
      renderRows();
    });
    catSelect.addEventListener('change', () => {
      replacementCategory = catSelect.value as 'all' | TextReplacementCategory;
      renderRows();
    });

    const addBar = createElement('div', 'markedit-replacements-add', section);
    const newTrigger = createElement('input', 'markedit-chrome-input markedit-replacements-trigger', addBar) as HTMLInputElement;
    newTrigger.type = 'text';
    newTrigger.placeholder = t('Trigger (e.g. /sig)');
    newTrigger.spellcheck = false;

    const newMode = createElement('select', 'markedit-chrome-input markedit-replacements-mode', addBar) as HTMLSelectElement;
    for (const modeOpt of [
      { value: 'boundary', label: t('Space/Tab') },
      { value: 'instant', label: t('Instant') },
    ]) {
      const option = createElement('option', '', newMode, modeOpt.label) as HTMLOptionElement;
      option.value = modeOpt.value;
    }

    let pendingShortcut: string | undefined;
    const newShortcutBtn = createButton(t('Set key'), () => {
      startComboRecorder({
        button: newShortcutBtn,
        note,
        onCancel: () => {
          newShortcutBtn.textContent = pendingShortcut !== undefined ? displayKeyCombo(pendingShortcut) : t('Set key');
        },
        onClear: () => {
          pendingShortcut = undefined;
          newShortcutBtn.textContent = t('Set key');
        },
        onAssign: combo => {
          pendingShortcut = normalizeKeyCombo(combo) || undefined;
          newShortcutBtn.textContent = pendingShortcut !== undefined ? displayKeyCombo(pendingShortcut) : t('Set key');
        },
      });
    }, 'markedit-chrome-button markedit-replacements-hotkey') as HTMLButtonElement;
    addBar.appendChild(newShortcutBtn);

    const newOutput = createElement('input', 'markedit-chrome-input markedit-replacements-output', addBar) as HTMLInputElement;
    newOutput.type = 'text';
    newOutput.placeholder = t('Replace with ({{date}}, $0, \\n)');
    newOutput.spellcheck = false;

    const addAction = () => {
      const trigger = newTrigger.value.trim();
      const replacement = parseReplacementInput(newOutput.value);
      if ((trigger.length === 0 && pendingShortcut === undefined) || replacement.length === 0) {
        note.textContent = t('Enter a replacement and either a trigger or a shortcut key.');
        return;
      }
      const nextRules = rules.filter(existing =>
        (trigger.length === 0 || existing.trigger !== trigger)
        && (pendingShortcut === undefined || existing.shortcut !== pendingShortcut),
      );
      const idSuffix = trigger !== '' ? trigger : (pendingShortcut ?? 'rule');
      nextRules.unshift({
        id: `custom-${Date.now()}-${idSuffix}`,
        trigger,
        replacement,
        enabled: true,
        mode: newMode.value as TextReplacementMode,
        category: 'custom',
        ...(pendingShortcut !== undefined ? { shortcut: pendingShortcut } : {}),
      });
      saveRules(nextRules);
    };
    addBar.appendChild(createButton(t('Add'), addAction, 'markedit-chrome-button markedit-replacements-add-btn'));

    const actions = createElement('div', 'markedit-settings-actions', section);
    actions.appendChild(createButton(t('Restore Default Shortcuts'), () => {
      saveRules(DEFAULT_TEXT_REPLACEMENTS.map(rule => ({ ...rule })));
    }, 'markedit-chrome-button'));

    renderRows();
  }

  function renderGeneralTab(): void {
    const section = createSection(t('General'));
    section.appendChild(createSelect(t('On Startup'), startupOptions.map(o => ({ ...o, label: t(o.label) })), settings.startupBehavior, value => {
      void updateSetting('startupBehavior', value);
    }));
    section.appendChild(createToggle(t('Check for Updates Automatically'), settings.checkForUpdates, value => {
      void updateSetting('checkForUpdates', value);
    }));
    section.appendChild(createSelect(t('Appearance'), appearanceOptions.map(o => ({ ...o, label: t(o.label) })), settings.appearance, value => {
      void updateSetting('appearance', value);
    }));
    section.appendChild(createSelect(
      t('Language'),
      languageOptions.map(o => ({ ...o, label: o.value === 'system' ? t(o.label) : o.label })),
      settings.language ?? 'system',
      value => {
        void updateSetting('language', value);
      }));
    section.appendChild(createSelect(t('New Filename Extension'), extensionOptions, settings.newFilenameExtension, value => {
      void updateSetting('newFilenameExtension', value);
    }));
    section.appendChild(createSelect(t('Default Text Encoding'), encodingOptions, settings.defaultTextEncoding, value => {
      void updateSetting('defaultTextEncoding', value);
    }));
    section.appendChild(createSelect(t('Default Line Endings'), lineBreakOptions, settings.defaultLineBreak, value => {
      void updateSetting('defaultLineBreak', value);
    }));
    const rendererSelect = createSelect(
      t('Markdown Parser'),
      listMarkdownRenderers().map(engine => ({ value: engine.id, label: engine.name })),
      listMarkdownRenderers().some(e => e.id === settings.markdownRenderer) ? settings.markdownRenderer : 'super',
      value => {
        void updateSetting('markdownRenderer', value);
      },
    );
    section.appendChild(rendererSelect);

    const refreshParserOptions = () => {
      const sel = rendererSelect.querySelector<HTMLSelectElement>('select');
      if (sel === null) {
        if (!document.body.contains(rendererSelect)) {
          window.removeEventListener('markedit-renderers-changed', refreshParserOptions);
        }
        return;
      }
      const options = listMarkdownRenderers().map(engine => ({ value: engine.id, label: engine.name }));
      sel.innerHTML = '';
      for (const opt of options) {
        const o = createElement('option', '', sel, opt.label) as HTMLOptionElement;
        o.value = opt.value;
      }
      sel.value = options.some(o => o.value === settings.markdownRenderer) ? settings.markdownRenderer : 'super';
    };
    window.addEventListener('markedit-renderers-changed', refreshParserOptions);

    const parserActions = createElement('div', 'markedit-settings-actions', section);
    parserActions.appendChild(createButton(t('Manage Parsers…'), () => {
      window.chromeUI?.openExtensionsManager('discover', 'parser');
    }, 'markedit-chrome-button'));
    // PlantUML, D2 and advanced Mermaid diagrams are rendered by a Kroki server; their source
    // text is sent there. A self-hosted server can be set in settings.json.
    renderDiagramSection();

    const actions = createElement('div', 'markedit-settings-actions', section);
    actions.appendChild(createButton(t('Open settings.json'), () => { void openSettingsFile(); }, 'markedit-chrome-button'));
    actions.appendChild(createButton(t('Reset to Defaults'), () => { void resetSettings(); }, 'markedit-chrome-button markedit-chrome-action-button'));
  }

  function renderDiagramSection(): void {
    // PlantUML, D2 and Mermaid render locally (installed tools, bundled mermaid.js) and/or on a
    // Kroki server. With the server in use, diagram sources are sent there.
    const diagramSection = createSection(t('Diagrams'));
    diagramSection.appendChild(createSelect(t('Diagram Rendering'), diagramRenderingOptions.map(o => ({ ...o, label: t(o.label) })), settings.diagramRendering, value => {
      void updateSetting('diagramRendering', value);
    }));
    diagramSection.appendChild(createSelect(t('Diagram Server'), diagramServerOptions.map(o => ({ ...o, label: t(o.label) })), settings.diagramServer, value => {
      void updateSetting('diagramServer', value);
    }));

    const toolsSection = createSection(t('External Applications'));
    createElement(
      'p',
      'markedit-chrome-settings-help',
      toolsSection,
      t('SuperMark automatically locates non-embedded apps on your system. If an app is not found, enter its path or click Browse… to connect it manually.'),
    );

    interface ExternalToolSpec {
      tool: 'pandoc' | 'java' | 'plantuml' | 'd2' | 'graphviz' | 'git';
      label: string;
      purpose: string;
      settingKey: 'pandocCommand' | 'javaHome' | 'plantumlCommand' | 'd2Command' | 'graphvizCommand' | 'gitCommand';
      placeholder: string;
    }

    interface ExternalToolEntry {
      tool: string;
      settingKey: string;
      configuredPath: string;
      resolvedPath?: string | null;
      available: boolean;
      version?: string | null;
      error?: string | null;
      autoConnected?: boolean;
    }

    interface ExternalToolsSnapshot {
      tools: ExternalToolEntry[];
      settings?: unknown;
    }

    const toolSpecs: ExternalToolSpec[] = [
      {
        tool: 'pandoc',
        label: 'Pandoc',
        purpose: 'Export to Word (.docx), EPUB, and Standalone HTML',
        settingKey: 'pandocCommand',
        placeholder: 'Auto-detect pandoc executable',
      },
      {
        tool: 'java',
        label: 'OpenJDK Path (Java)',
        purpose: 'Required by local PlantUML diagrams',
        settingKey: 'javaHome',
        placeholder: 'Auto-detect OpenJDK (JAVA_HOME / system JDKs)',
      },
      {
        tool: 'plantuml',
        label: 'PlantUML Command',
        purpose: 'Local PlantUML diagrams (executable or plantuml.jar)',
        settingKey: 'plantumlCommand',
        placeholder: 'plantuml or C:\\tools\\plantuml.jar',
      },
      {
        tool: 'd2',
        label: 'D2 Command',
        purpose: 'Local D2 diagrams',
        settingKey: 'd2Command',
        placeholder: 'd2',
      },
      {
        tool: 'graphviz',
        label: 'Graphviz (dot)',
        purpose: 'Local DOT / Graphviz diagrams',
        settingKey: 'graphvizCommand',
        placeholder: 'dot or path to dot executable',
      },
      {
        tool: 'git',
        label: 'Git',
        purpose: 'Source Control sidebar and repository sync',
        settingKey: 'gitCommand',
        placeholder: 'git or path to git executable',
      },
    ];

    const toolRows = new Map<string, {
      input: HTMLInputElement;
      badge: HTMLElement;
    }>();

    const getSettingString = (key: ExternalToolSpec['settingKey']): string => {
      const val = settings[key];
      return typeof val === 'string' ? val : '';
    };

    const status = createElement('div', 'markedit-settings-tool-status');

    function commitToolSetting(
      settingKey: ExternalToolSpec['settingKey'],
      nextValue: string,
    ): void {
      void (async () => {
        await updateSetting(settingKey, nextValue);
        await refreshExternalTools(false, false);
      })();
    }

    function applyJavaHome(nextPath: string): void {
      const row = toolRows.get('java');
      if (row !== undefined) {
        row.input.value = nextPath;
      }
      commitToolSetting('javaHome', nextPath);
    }

    async function refreshExternalTools(autoConnect: boolean, forceRedetect: boolean): Promise<void> {
      try {
        const snapshot = await invokeTauri<ExternalToolsSnapshot | undefined>('inspect_external_tools', {
          autoConnect,
          forceRedetect,
        });
        if (snapshot === undefined) {
          return;
        }
        if (snapshot.settings !== undefined) {
          settings = normalizeUserSettings(snapshot.settings, settings);
        }
        for (const entry of snapshot.tools) {
          const refs = toolRows.get(entry.tool);
          if (refs === undefined) {
            continue;
          }
          if (entry.configuredPath.length > 0 || !entry.available) {
            refs.input.value = entry.configuredPath;
          } else if (entry.resolvedPath !== undefined && entry.resolvedPath !== null && entry.resolvedPath.length > 0) {
            refs.input.value = entry.resolvedPath;
          }
          refs.badge.className = `markedit-settings-ext-badge ${entry.available ? 'is-available' : 'is-missing'}`;
          if (entry.available) {
            const ver = entry.version !== undefined && entry.version !== null && entry.version.trim().length > 0
              ? entry.version.trim()
              : t('installed');
            refs.badge.textContent = tf('✓ Connected — {version}', { version: ver });
          } else {
            const errMsg = (entry.error ?? t('not found')).replace(/^(not-installed|failed):\s*/, '');
            refs.badge.textContent = tf('✗ Not Found — {error}', { error: errMsg });
          }
        }
      } catch (error) {
        status.textContent = tf('Could not inspect external tools: {error}', { error: String(error) });
      }
    }

    async function browseExternalTool(spec: ExternalToolSpec): Promise<void> {
      try {
        let selected = await invokeTauri<string | null | undefined>('pick_tool_executable', { tool: spec.tool });
        if (selected === undefined && spec.tool === 'java') {
          selected = await invokeTauri<string | null | undefined>('pick_folder');
        }
        if (typeof selected === 'string' && selected.trim().length > 0) {
          const cleaned = selected.trim();
          const refs = toolRows.get(spec.tool);
          if (refs !== undefined) {
            refs.input.value = cleaned;
          }
          await updateSetting(spec.settingKey, cleaned);
          await refreshExternalTools(false, false);
        }
      } catch (error) {
        status.textContent = tf('Could not select {label}: {error}', { label: spec.label, error: String(error) });
      }
    }

    for (const spec of toolSpecs) {
      const card = createElement('div', 'markedit-settings-ext-tool', toolsSection);
      const header = createElement('div', 'markedit-settings-ext-header', card);
      const titleGroup = createElement('div', 'markedit-settings-ext-titles', header);
      createElement('label', 'markedit-settings-field-label', titleGroup, spec.label);
      createElement('span', 'markedit-settings-ext-purpose', titleGroup, t(spec.purpose));

      const controls = createElement('div', 'markedit-settings-ext-controls', card);
      const input = createElement('input', 'markedit-chrome-input markedit-settings-text markedit-settings-ext-input', controls) as HTMLInputElement;
      input.type = 'text';
      input.value = getSettingString(spec.settingKey);
      input.placeholder = spec.placeholder;
      input.spellcheck = false;
      input.dataset.externalTool = spec.tool;
      input.addEventListener('change', () => {
        commitToolSetting(spec.settingKey, input.value.trim());
      });

      const browseBtn = createButton(
        spec.tool === 'java' ? t('Browse OpenJDK…') : t('Browse…'),
        () => {
          void browseExternalTool(spec);
        },
        'markedit-chrome-button markedit-settings-ext-browse',
      );
      controls.appendChild(browseBtn);
      const badge = createElement('div', 'markedit-settings-ext-badge', card, '');
      toolRows.set(spec.tool, { input, badge });
    }

    const actions = createElement('div', 'markedit-settings-actions', toolsSection);
    actions.appendChild(createButton(t('Auto-Detect Tools'), () => {
      void refreshExternalTools(true, true);
    }, 'markedit-chrome-button'));
    actions.appendChild(createButton(t('Check Local Tools'), () => { void checkLocalTools(status); }, 'markedit-chrome-button'));
    actions.appendChild(createButton(t('Find OpenJDK'), () => {
      void findOpenJdkInstallations(status, applyJavaHome);
    }, 'markedit-chrome-button'));
    toolsSection.appendChild(status);

    void refreshExternalTools(true, false);
  }

  async function findOpenJdkInstallations(status: HTMLElement, onSelect: (path: string) => void): Promise<void> {
    status.textContent = t('Searching for OpenJDK installations…');
    try {
      const result = await invokeTauri<{
        javaHome: string;
        executable: string;
        version?: string | null;
        source: string;
      }[] | undefined>('find_java_installations');
      status.replaceChildren();
      if (result === undefined) {
        status.textContent = t('OpenJDK discovery is only available in the desktop app.');
        return;
      }
      if (result.length === 0) {
        const emptyRow = createElement('div', 'is-missing', status);
        emptyRow.textContent = t('✗ No OpenJDK / Java installation found. Install OpenJDK (e.g. brew install openjdk) or use Browse OpenJDK….');
        return;
      }

      for (const item of result) {
        const row = createElement('div', 'markedit-settings-java-item is-available', status);
        const label = createElement('span', 'markedit-settings-java-label', row);
        const ver = item.version ?? 'OpenJDK';
        label.textContent = `✓ ${ver} [${item.source}] — ${item.javaHome}`;
        const useBtn = createButton(
          settings.javaHome === item.javaHome ? t('In Use') : t('Use'),
          () => {
            onSelect(item.javaHome);
            void findOpenJdkInstallations(status, onSelect);
          },
          'markedit-chrome-button markedit-settings-java-use',
        ) as HTMLButtonElement;
        if (settings.javaHome === item.javaHome) {
          useBtn.disabled = true;
        }
        row.appendChild(useBtn);
      }

      if (settings.javaHome.trim().length > 0) {
        const autoBtn = createButton(t('Reset to Auto-detect'), () => {
          onSelect('');
          void findOpenJdkInstallations(status, onSelect);
        }, 'markedit-chrome-button markedit-settings-java-use');
        status.appendChild(autoBtn);
      }
    } catch (error) {
      status.textContent = tf('Could not search for OpenJDK: {error}', { error: String(error) });
    }
  }

  async function checkLocalTools(status: HTMLElement): Promise<void> {
    status.textContent = t('Checking…');
    try {
      const result = await invokeTauri<{ tool: string; available: boolean; version?: string | null; error?: string | null }[] | undefined>('diagram_tools_status');
      status.replaceChildren();
      for (const tool of result ?? []) {
        const row = createElement('div', tool.available ? 'is-available' : 'is-missing', status);
        const name = tool.tool === 'java'
          ? 'Java (OpenJDK)'
          : tool.tool === 'plantuml'
            ? 'PlantUML'
            : tool.tool === 'd2'
              ? 'D2'
              : tool.tool === 'graphviz'
                ? 'Graphviz'
                : tool.tool;
        row.textContent = tool.available
          ? `✓ ${name}: ${tool.version ?? t('installed')}`
          : `✗ ${name}: ${(tool.error ?? t('not found')).replace(/^(not-installed|failed):\s*/, '')}`;
      }
      createElement('div', 'is-available', status, '✓ Mermaid: bundled mermaid.js');
      if ((result ?? []).length === 0) {
        status.textContent = t('Local tools can only be checked in the desktop app.');
      }
    } catch (error) {
      status.textContent = tf('Could not check local tools: {error}', { error: String(error) });
    }
  }

  /**
   * VS Code-style shortcut editor: one row per command with a click-to-record key field.
   * The values still live in settings.json (`editor.keybindings`), so editing the file by hand
   * and using this table are interchangeable.
   */
  function renderKeyboardSection(): void {
    const section = createSection(t('Keyboard Shortcuts'));
    createElement(
      'p',
      'markedit-chrome-settings-help',
      section,
      t('Click a shortcut and press the new keys. Esc cancels, Backspace clears. Shortcuts are saved as JSON in settings.json.'),
    );

    const search = createElement('input', 'markedit-chrome-input markedit-keybindings-search') as HTMLInputElement;
    search.type = 'search';
    search.placeholder = t('Filter commands');
    search.value = keyboardFilter;
    search.spellcheck = false;
    section.appendChild(search);

    const table = createElement('div', 'markedit-keybindings', section);
    const note = createElement('div', 'markedit-keybindings-note', section);

    function assignBinding(actionId: string, combo: string): void {
      const normalized = normalizeKeyCombo(combo);
      const action = KEYBINDING_ACTIONS.find(candidate => candidate.id === actionId);
      if (normalized === '' || action === undefined) {
        return;
      }

      const map = parseKeybindings(settings.keybindings);
      // One shortcut per action: drop whatever this action had before.
      for (const [existingCombo, existingAction] of Object.entries(map)) {
        if (existingAction === actionId) {
          delete map[existingCombo];
        }
      }

      const conflict = actionForCombo(settings.keybindings, normalized);
      delete map[normalized];

      // Storing the default is unnecessary; the build-time default already covers it.
      if (normalizeKeyCombo(action.defaultCombo) !== normalized) {
        map[normalized] = actionId;
      }

      const conflictAction = conflict !== undefined && conflict !== actionId
        ? KEYBINDING_ACTIONS.find(candidate => candidate.id === conflict)
        : undefined;
      if (conflictAction !== undefined) {
        note.textContent = tf('{combo} was reassigned from {label}.', {
          combo: displayKeyCombo(normalized),
          label: t(conflictAction.label),
        });
      } else {
        note.textContent = tf('{label} is now {combo}.', {
          label: t(action.label),
          combo: displayKeyCombo(normalized),
        });
      }
      void updateSetting('keybindings', JSON.stringify(map, null, 2));
    }

    function clearBinding(actionId: string): void {
      const map = parseKeybindings(settings.keybindings);
      let changed = false;
      for (const [combo, action] of Object.entries(map)) {
        if (action === actionId) {
          delete map[combo];
          changed = true;
        }
      }
      if (!changed) {
        return;
      }
      note.textContent = t('Shortcut reset to its default.');
      void updateSetting('keybindings', JSON.stringify(map, null, 2));
    }

    function startRecording(actionId: string, button: HTMLButtonElement): void {
      startComboRecorder({
        button,
        note,
        onCancel: () => renderRows(),
        onClear: () => clearBinding(actionId),
        onAssign: combo => assignBinding(actionId, combo),
      });
    }

    function renderRows(): void {
      table.replaceChildren();
      const header = createElement('div', 'markedit-keybindings-header', table);
      createElement('span', '', header, t('Command'));
      createElement('span', '', header, t('Keybinding'));
      createElement('span', '', header, '');

      const effective = effectiveKeybindings(settings.keybindings);
      const filter = keyboardFilter.trim().toLowerCase();
      let shown = 0;

      for (const category of [...new Set(KEYBINDING_ACTIONS.map(action => action.category))]) {
        const actions = KEYBINDING_ACTIONS.filter(action => action.category === category && (
          filter === ''
          || action.label.toLowerCase().includes(filter)
          || t(action.label).toLowerCase().includes(filter)
          || action.id.toLowerCase().includes(filter)
        ));
        if (actions.length === 0) {
          continue;
        }

        createElement('div', 'markedit-keybindings-group', table, t(category));
        for (const action of actions) {
          shown += 1;
          const row = createElement('div', 'markedit-keybindings-row', table);
          createElement('span', 'markedit-keybindings-command', row, t(action.label));

          const combo = Object.keys(effective).find(key => effective[key] === action.id);
          const button = createElement('button', 'markedit-chrome-button markedit-keybindings-combo') as HTMLButtonElement;
          button.type = 'button';
          button.textContent = combo === undefined ? t('Unassigned') : displayKeyCombo(combo);
          button.title = t('Click, then press the new keys');
          button.addEventListener('click', () => startRecording(action.id, button));
          row.appendChild(button);

          const reset = createElement('button', 'markedit-chrome-button markedit-keybindings-reset', row, '↺') as HTMLButtonElement;
          reset.type = 'button';
          reset.title = t('Reset to default');
          reset.disabled = userComboForAction(settings.keybindings, action.id) === undefined;
          reset.addEventListener('click', () => clearBinding(action.id));
        }
      }

      if (shown === 0) {
        createElement('div', 'markedit-keybindings-empty', table, t('No matching commands.'));
      }
    }

    search.addEventListener('input', () => {
      keyboardFilter = search.value;
      renderRows();
    });

    renderRows();
  }

  function renderWindowTab(): void {
    const section = createSection(t('Window'));
    section.appendChild(createToggle(t('Reduce Transparency'), settings.reduceTransparency, value => {
      void updateSetting('reduceTransparency', value);
    }));

    const uiSection = createSection(t('Interface Typography'));
    const systemSize = Math.round(getSystemDisplayFontSize());
    const usingSystemDefault = settings.uiFontSize <= 0;
    const displayedSize = usingSystemDefault ? systemSize : settings.uiFontSize;
    const currentUiFamily = settings.uiFontFamily ?? '';

    const familyOptions = (uiFontFamilies.some(option => option.value === currentUiFamily)
      ? uiFontFamilies
      : [...uiFontFamilies, { value: currentUiFamily, label: currentUiFamily }]).map(option => ({
      ...option,
      label: option.value === '' || option.value.startsWith('ui-') ? t(option.label) : option.label,
    }));
    uiSection.appendChild(createSelect(t('UI Font'), familyOptions, currentUiFamily, value => {
      void updateSetting('uiFontFamily', value);
    }));

    uiSection.appendChild(createNumberStepper(
      t('UI Font Size (px)'),
      displayedSize,
      MIN_UI_FONT_SIZE,
      MAX_UI_FONT_SIZE,
      value => {
        void updateSetting('uiFontSize', normalizeUiFontSize(value));
      },
    ));

    createElement(
      'div',
      'markedit-settings-hint',
      uiSection,
      usingSystemDefault
        ? tf('Following system UI font and display size ({size}px). Adjust to customize sidebar, tabs, menus, and dialogs independently of editor font.', { size: systemSize })
        : tf('Custom UI font size ({size}px). System display default is {systemSize}px.', { size: settings.uiFontSize, systemSize }),
    );

    const actions = createElement('div', 'markedit-settings-actions', uiSection);
    const resetUiFontBtn = createButton(
      tf('Use System Default ({size}px)', { size: systemSize }),
      () => {
        void updateSetting('uiFontSize', 0);
        if (currentUiFamily !== '') {
          void updateSetting('uiFontFamily', '');
        }
      },
      'markedit-chrome-button',
    ) as HTMLButtonElement;
    resetUiFontBtn.disabled = usingSystemDefault && currentUiFamily === '';
    actions.appendChild(resetUiFontBtn);

    const sidebarSection = createSection(t('Folder Tree & Sidebar Typography'));
    const inheritedSidebarSize = Math.max(MIN_UI_FONT_SIZE, Math.round(displayedSize * 0.92));
    const currentSidebarSize = settings.sidebarFontSize ?? 0;
    const usingInheritedSidebarSize = currentSidebarSize <= 0;
    const displayedSidebarSize = usingInheritedSidebarSize ? inheritedSidebarSize : currentSidebarSize;
    const currentSidebarFamily = settings.sidebarFontFamily ?? '';

    const sidebarFamilyOptions = (sidebarFontFamilies.some(option => option.value === currentSidebarFamily)
      ? sidebarFontFamilies
      : [...sidebarFontFamilies, { value: currentSidebarFamily, label: currentSidebarFamily }]).map(option => ({
      ...option,
      label: option.value === '' || option.value === 'system-ui' || option.value.startsWith('ui-') ? t(option.label) : option.label,
    }));
    sidebarSection.appendChild(createSelect(t('Folder Tree Font'), sidebarFamilyOptions, currentSidebarFamily, value => {
      void updateSetting('sidebarFontFamily', value);
    }));

    sidebarSection.appendChild(createNumberStepper(
      t('Folder Tree Font Size (px)'),
      displayedSidebarSize,
      MIN_UI_FONT_SIZE,
      MAX_UI_FONT_SIZE,
      value => {
        void updateSetting('sidebarFontSize', normalizeUiFontSize(value));
      },
    ));

    createElement(
      'div',
      'markedit-settings-hint',
      sidebarSection,
      usingInheritedSidebarSize
        ? tf('Following UI font size ({size}px). Customize Folder Tree, Outline, Git, and Sidebar fonts independently.', { size: inheritedSidebarSize })
        : tf('Custom Folder Tree font size ({size}px).', { size: currentSidebarSize }),
    );

    const sidebarActions = createElement('div', 'markedit-settings-actions', sidebarSection);
    const resetSidebarFontBtn = createButton(
      tf('Follow UI Font ({size}px)', { size: inheritedSidebarSize }),
      () => {
        void updateSetting('sidebarFontSize', 0);
        if (currentSidebarFamily !== '') {
          void updateSetting('sidebarFontFamily', '');
        }
      },
      'markedit-chrome-button',
    ) as HTMLButtonElement;
    resetSidebarFontBtn.disabled = usingInheritedSidebarSize && currentSidebarFamily === '';
    sidebarActions.appendChild(resetSidebarFontBtn);
  }

  /** Themes the Preview tab can style: built-in themes, installed extensions, then any other saved key. */
  function previewStyleThemeOptions(): { value: string; label: string; colors?: string[] }[] {
    const options: { value: string; label: string; colors?: string[] }[] = builtInThemes.map(theme => ({
      value: theme.id,
      label: theme.label,
      colors: theme.colors.split(','),
    }));
    const currentDark = isDarkThemeId(settings.theme);
    for (const extension of listThemeExtensions()) {
      const swatch = currentDark
        ? (extension.darkColors ?? extension.lightColors)
        : (extension.lightColors ?? extension.darkColors);
      options.push({
        value: `extension:${extension.capability}`,
        label: tf('{label} (Extension)', { label: extension.label }),
        colors: swatch?.split(','),
      });
    }
    for (const key of Object.keys(settings.previewThemeStyles)) {
      if (!options.some(option => option.value === key)) {
        options.push({ value: key, label: key });
      }
    }
    if (!options.some(option => option.value === previewStyleThemeKey)) {
      options.unshift({ value: previewStyleThemeKey, label: previewStyleThemeKey });
    }
    const active = activePreviewThemeKey();
    return options.map(option => option.value === active ? { ...option, label: tf('{label} — Current', { label: option.label }) } : option);
  }

  /** Background and text colors for the sample: the theme's swatch, or the editor's colors for the theme in use. */
  function previewSampleColors(colors: string[] | undefined): { background: string; text: string } {
    if (colors !== undefined && colors.length > 1) {
      return { background: colors[0], text: colors[1] };
    }
    const pane = document.querySelector<HTMLElement>('.markedit-markdown-preview-pane');
    const style = getComputedStyle(pane ?? document.body);
    return {
      background: style.getPropertyValue('--preview-bg').trim() || style.backgroundColor,
      text: style.getPropertyValue('--preview-fg').trim() || style.color,
    };
  }

  function toHexColor(color: string): string {
    if (/^#[0-9a-f]{6}$/i.test(color)) {
      return color.toLowerCase();
    }
    const match = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(color);
    if (match === null) {
      return '#808080';
    }
    return `#${match.slice(1, 4).map(part => Number(part).toString(16).padStart(2, '0')).join('')}`;
  }

  function renderPreviewTab(): void {
    const guidelinesSection = createSection(t('SuperMark Format'));
    guidelinesSection.appendChild(createToggle(t('SuperMark Caption Guidelines'), settings.supermarkCaptionGuidelines, value => {
      void updateSetting('supermarkCaptionGuidelines', value);
    }));
    createElement('div', 'markedit-settings-hint', guidelinesSection,
      t('Applies SuperMark Caption Guideline conventions for diagrams, tables, code blocks, and figures.'));

    guidelinesSection.appendChild(createToggle(t('Execute Code Chunks'), settings.enableCodeExecution, value => {
      void updateSetting('enableCodeExecution', value);
    }));
    guidelinesSection.appendChild(createNumberStepper(t('Code Execution Timeout (s)'), settings.codeExecutionTimeoutSeconds, 1, 60, value => {
      void updateSetting('codeExecutionTimeoutSeconds', value);
    }));
    createElement('div', 'markedit-settings-hint', guidelinesSection,
      t('Allows running {python run}, {js run}, and {sh run} chunks only in documents with execute: true in frontmatter. Only enable for trusted documents.'));

    const options = previewStyleThemeOptions();
    const current = options.find(option => option.value === previewStyleThemeKey);
    const sampleColors = previewSampleColors(current?.colors);
    // Edited in place while a control is being dragged; saved on change.
    let draft: PreviewThemeStyle = { ...(settings.previewThemeStyles[previewStyleThemeKey] ?? {}) };

    const themeSection = createSection(t('Theme'));
    themeSection.appendChild(createSelect(t('Customize Preview For'), options, previewStyleThemeKey, value => {
      previewStyleThemeKey = value;
      render();
    }));
    createElement('div', 'markedit-settings-hint', themeSection,
      t("Each theme keeps its own preview styles. Empty fields use the theme's defaults."));

    const preset = previewThemePreset(previewStyleThemeKey);
    const sample = createElement('div', 'markedit-settings-preview-sample', themeSection);
    sample.style.backgroundColor = sampleColors.background;
    sample.style.color = sampleColors.text;
    // The theme's preview defaults, as in the preview itself.
    createElement('style', '', sample, buildPreviewPresetCss(preset, '.markedit-chrome-settings-body .markedit-settings-preview-sample'));
    const sampleNodes: Partial<Record<PreviewStyleElement, HTMLElement[]>> = {};
    const addSample = (id: PreviewStyleElement, tag: keyof HTMLElementTagNameMap, text: string, parent: HTMLElement = sample) => {
      const node = createElement(tag, `markedit-settings-preview-sample-${id}`, parent, text);
      (sampleNodes[id] ??= []).push(node);
      return node;
    };
    addSample('h1', 'div', t('Heading 1'));
    addSample('h2', 'div', t('Heading 2'));
    addSample('h3', 'div', t('Heading 3'));
    const paragraph = addSample('body', 'div', t('Body text with a '));
    addSample('link', 'span', t('link') || t('Link'), paragraph);
    paragraph.appendChild(document.createTextNode(t(' and ')));
    addSample('code', 'span', t('inline code'), paragraph);
    paragraph.appendChild(document.createTextNode('.'));
    addSample('h4', 'div', t('Heading 4'));
    addSample('h5', 'div', t('Heading 5'));
    addSample('h6', 'div', t('Heading 6'));
    addSample('blockquote', 'div', t('A blockquote.'));
    const table = createElement('table', 'markedit-preview-table', sample);
    const headerRow = createElement('tr', '', createElement('thead', '', table));
    createElement('th', '', headerRow, t('Table'));
    createElement('th', '', headerRow, t('Header'));
    const tableBody = createElement('tbody', '', table);
    for (const row of [[t('Row'), t('One')], [t('Row'), t('Two')]]) {
      const tableRow = createElement('tr', '', tableBody);
      for (const cell of row) {
        createElement('td', '', tableRow, cell);
      }
    }

    const updateSample = () => {
      for (const { id } of previewStyleElements) {
        for (const node of sampleNodes[id] ?? []) {
          const style = draft[id];
          node.style.fontFamily = style?.fontFamily ?? '';
          node.style.fontSize = style?.fontSize !== undefined ? `${style.fontSize}px` : '';
          node.style.fontWeight = style?.fontWeight !== undefined ? String(style.fontWeight) : '';
          node.style.color = style?.color ?? '';
        }
      }
    };

    const applyDraft = (persist: boolean) => {
      updateSample();
      const next: PreviewThemeStyles = { ...settings.previewThemeStyles };
      if (Object.keys(draft).length > 0) {
        next[previewStyleThemeKey] = draft;
      } else {
        delete next[previewStyleThemeKey];
      }
      if (persist) {
        void updateSetting('previewThemeStyles', next);
      } else {
        setPreviewThemeStyles(next);
      }
    };

    const updateElement = (id: PreviewStyleElement, patch: Partial<PreviewElementStyle>, persist: boolean) => {
      const merged: Record<string, unknown> = { ...(draft[id] ?? {}), ...patch };
      const style = normalizeElementStyle(merged);
      draft = { ...draft };
      if (style === undefined) {
        delete draft[id];
      } else {
        draft[id] = style;
      }
      applyDraft(persist);
    };

    const styleSection = createSection(t('Typography'));
    const grid = createElement('div', 'markedit-settings-preview-styles', styleSection);
    for (const heading of ['', t('Font'), t('Size'), t('Weight'), t('Color'), '']) {
      createElement('div', 'markedit-settings-preview-styles-header', grid, heading);
    }

    for (const element of previewStyleElements) {
      const style = draft[element.id] ?? {};
      const elemLabel = t(element.label);
      createElement('div', 'markedit-settings-preview-styles-label', grid, elemLabel);

      const font = createElement('input', 'markedit-chrome-input markedit-settings-text');
      font.type = 'text';
      font.value = style.fontFamily ?? '';
      font.placeholder = t('Default');
      font.spellcheck = false;
      font.setAttribute('list', 'markedit-settings-preview-fonts');
      font.setAttribute('aria-label', tf('{label} font', { label: elemLabel }));
      font.dataset.element = element.id;
      font.dataset.property = 'fontFamily';
      font.addEventListener('change', () => {
        updateElement(element.id, { fontFamily: font.value.trim() || undefined }, true);
      });
      grid.appendChild(font);

      const size = createElement('input', 'markedit-chrome-input markedit-settings-number');
      size.type = 'number';
      size.min = String(minPreviewFontSize);
      size.max = String(maxPreviewFontSize);
      size.value = style.fontSize !== undefined ? String(style.fontSize) : '';
      const defaultSize = presetFontSize(preset, element.id);
      size.placeholder = defaultSize !== undefined ? String(defaultSize) : t('Auto');
      size.setAttribute('aria-label', tf('{label} size', { label: elemLabel }));
      size.dataset.element = element.id;
      size.dataset.property = 'fontSize';
      size.addEventListener('change', () => {
        const parsed = size.value.trim() === '' ? undefined : Number(size.value);
        updateElement(element.id, { fontSize: parsed }, true);
      });
      grid.appendChild(size);

      const weight = createElement('select', 'markedit-chrome-input markedit-settings-select');
      for (const option of previewFontWeights) {
        const node = createElement('option', '', weight, t(option.label));
        node.value = option.value;
      }
      weight.value = style.fontWeight !== undefined ? String(style.fontWeight) : '';
      weight.setAttribute('aria-label', tf('{label} weight', { label: elemLabel }));
      weight.dataset.element = element.id;
      weight.dataset.property = 'fontWeight';
      weight.addEventListener('change', () => {
        updateElement(element.id, { fontWeight: weight.value === '' ? undefined : Number(weight.value) }, true);
      });
      grid.appendChild(weight);

      const color = createElement('input', 'markedit-settings-preview-color');
      color.type = 'color';
      color.value = style.color ?? presetColor(preset, element.id) ?? toHexColor(sampleColors.text);
      color.classList.toggle('is-unset', style.color === undefined);
      color.title = style.color === undefined ? t('Theme default') : style.color;
      color.setAttribute('aria-label', tf('{label} color', { label: elemLabel }));
      color.dataset.element = element.id;
      color.dataset.property = 'color';
      color.addEventListener('input', () => {
        color.classList.remove('is-unset');
        updateElement(element.id, { color: color.value }, false);
      });
      color.addEventListener('change', () => {
        updateElement(element.id, { color: color.value }, true);
      });
      grid.appendChild(color);

      const reset = createButton('↺', () => {
        updateElement(element.id, { fontFamily: undefined, fontSize: undefined, fontWeight: undefined, color: undefined }, true);
      }, 'markedit-chrome-button markedit-settings-preview-reset');
      reset.title = tf('Reset {label}', { label: elemLabel });
      reset.disabled = draft[element.id] === undefined;
      grid.appendChild(reset);
    }

    const fonts = createElement('datalist', '', styleSection);
    fonts.id = 'markedit-settings-preview-fonts';
    for (const family of previewFontSuggestions) {
      createElement('option', '', fonts).value = family;
    }

    const actions = createElement('div', 'markedit-settings-actions', styleSection);
    const resetAll = createButton(t('Reset This Theme'), () => {
      draft = {};
      applyDraft(true);
    }, 'markedit-chrome-button markedit-settings-preview-reset-all');
    resetAll.disabled = Object.keys(draft).length === 0;
    actions.appendChild(resetAll);

    updateSample();
  }

  function renderTabs(): void {
    titleEl.textContent = t('Settings');
    for (const key of Object.keys(tabs) as SettingsTab[]) {
      const button = tabButtons.get(key);
      if (button !== undefined) {
        button.textContent = t(tabs[key]);
        button.classList.toggle('markedit-chrome-active', activeTab === key);
      }
    }
  }

  function render(): void {
    renderTabs();
    body.innerHTML = '';

    switch (activeTab) {
      case 'editor':
        renderEditorTab();
        break;
      case 'preview':
        renderPreviewTab();
        break;
      case 'assistant':
        renderAssistantTab();
        break;
      case 'general':
        renderGeneralTab();
        break;
      case 'window':
        renderWindowTab();
        break;
    }
  }

  const focus = () => {
    tabButtons.get(activeTab)?.focus();
  };

  render();
  void refreshState();

  return { element: backdrop, focus };
}
