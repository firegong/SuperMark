/**
 * Theme extension manager for SuperMark.
 *
 * Supports two kinds of theme extensions:
 * 1. MarkEdit-compatible themes (`markedit-theme-*.js`) using `window.__markeditTheming__.customThemes`.
 * 2. SuperMark declarative themes (`supermark-theme-*.js` or `markedit-theme-*.js`) using
 *    `MarkEdit.registerTheme({ label, light, dark })` with full Light/Dark mode support for both
 *    the editor and Markdown Preview.
 *
 * Only the single theme extension selected in Settings (`editor.themeExtension`) applies; when none
 * is selected (`''`), only the built-in SuperMark theme applies.
 */

export interface CustomThemeHighlightRule {
  tags: string[];
  color?: string;
  fontStyle?: 'italic' | 'normal';
  fontWeight?: string;
}

export interface CustomThemeEditorColors {
  background: string;
  text: string;
  accent?: string;
  comment?: string;
  caret?: string;
  selection?: string;
  activeLine?: string;
  matchingBracket?: string;
  lineNumber?: string;
  searchMatch?: string;
  selectionHighlight?: string;
  visibleSpace?: string;
  lighterBackground?: string;
  lineBorder?: string;
  bracketBorder?: string;
}

export interface CustomThemePreviewColors {
  text?: string;
  secondaryText?: string;
  h1?: string;
  h2?: string;
  h3?: string;
  h4?: string;
  h5?: string;
  h6?: string;
  link?: string;
  strong?: string;
  em?: string;
  codeText?: string;
  codeBackground?: string;
  codeBlockBackground?: string;
  blockquoteText?: string;
  blockquoteBorder?: string;
  blockquoteBackground?: string;
  tableBorder?: string;
  tableHeaderBackground?: string;
  tableHeaderText?: string;
  tableStripe?: string;
  hr?: string;
  mark?: string;
}

export interface CustomThemeVariant {
  colors: CustomThemeEditorColors;
  highlights?: CustomThemeHighlightRule[];
  preview?: CustomThemePreviewColors;
}

export interface RegisterThemeOptions {
  label?: string;
  light?: CustomThemeVariant;
  dark?: CustomThemeVariant;
}

interface LegacyThemeContribution {
  light?: unknown;
  dark?: unknown;
}

interface ThemeContribution {
  legacy?: LegacyThemeContribution;
  custom?: RegisterThemeOptions;
}

interface ThemingLibrary {
  customThemes: LegacyThemeContribution;
}

const contributions = new Map<string, ThemeContribution>();
let selectedExtension = '';
let pendingCustomRegistration: RegisterThemeOptions | undefined;
let customWasActive = false;

function themingLibrary(): ThemingLibrary | undefined {
  const library = (window as unknown as { __markeditTheming__?: unknown }).__markeditTheming__;
  if (typeof library !== 'object' || library === null) {
    return undefined;
  }
  const { customThemes } = library as { customThemes?: unknown };
  return typeof customThemes === 'object' && customThemes !== null ? library as ThemingLibrary : undefined;
}

function buildVariantSwatch(variant: CustomThemeVariant | undefined, isDark: boolean): string | undefined {
  if (variant === undefined) {
    return undefined;
  }
  const c = variant.colors;
  const fallbackActive = isDark ? '#1c2433' : '#eaeef2';
  const fallbackAccent = c.accent ?? (isDark ? '#79c0ff' : '#0550ae');
  const firstHighlight = variant.highlights?.[0]?.color ?? fallbackAccent;
  const secondHighlight = variant.highlights?.[1]?.color ?? c.caret ?? fallbackAccent;
  const thirdHighlight = variant.highlights?.[2]?.color ?? c.comment ?? c.text;
  return [
    c.background,
    c.text,
    c.activeLine ?? c.selection ?? fallbackActive,
    firstHighlight,
    secondHighlight,
    thirdHighlight,
  ].join(',');
}

/** Called by user theme scripts (`MarkEdit.registerTheme(...)`) to contribute Light/Dark themes. */
export function registerTheme(options: RegisterThemeOptions): void {
  if (typeof options !== 'object') {
    return;
  }
  if (options.light === undefined && options.dark === undefined) {
    return;
  }
  pendingCustomRegistration = {
    label: typeof options.label === 'string' && options.label.trim().length > 0 ? options.label.trim() : undefined,
    light: options.light,
    dark: options.dark,
  };
}

/** Extension scripts are about to (re)run: forget what they contributed before. */
export function resetThemeContributions(): void {
  contributions.clear();
  pendingCustomRegistration = undefined;
}

/** Before an extension script runs: start from no custom theme, so its own shows up. */
export function beginExtensionScript(): void {
  pendingCustomRegistration = undefined;
  const library = themingLibrary();
  if (library !== undefined) {
    library.customThemes = {};
  }
}

/** After an extension script ran: remember the theme it contributed, if any. */
export function endExtensionScript(capability: string): void {
  const custom = pendingCustomRegistration;
  pendingCustomRegistration = undefined;

  const library = themingLibrary();
  const legacyLight = library?.customThemes.light;
  const legacyDark = library?.customThemes.dark;
  const hasLegacy = legacyLight !== undefined || legacyDark !== undefined;

  if (custom !== undefined || hasLegacy) {
    contributions.set(capability, {
      legacy: hasLegacy ? { light: legacyLight, dark: legacyDark } : undefined,
      custom,
    });
  }
}

/** Display name of a theme extension, e.g. `markedit-theme-one-dark.js` -> "One Dark". */
export function themeExtensionLabel(capability: string): string {
  const contributedLabel = contributions.get(capability)?.custom?.label;
  if (contributedLabel !== undefined && contributedLabel.length > 0) {
    return contributedLabel;
  }
  const name = capability
    .replace(/\.js$/i, '')
    .replace(/^(?:markedit|supermark)-theme-/i, '');
  if (name.toLowerCase() === 'vscode') {
    return 'VS Code';
  }
  return name.split(/[-_ ]+/).filter(word => word.length > 0)
    .map(word => word[0].toUpperCase() + word.slice(1)).join(' ');
}

/** Installed theme extensions that contributed a theme, in load order. */
export function listThemeExtensions(): {
  capability: string;
  label: string;
  light: boolean;
  dark: boolean;
  lightColors?: string;
  darkColors?: string;
}[] {
  return [...contributions.entries()].map(([capability, theme]) => ({
    capability,
    label: themeExtensionLabel(capability),
    light: theme.custom?.light !== undefined || theme.legacy?.light !== undefined,
    dark: theme.custom?.dark !== undefined || theme.legacy?.dark !== undefined,
    lightColors: buildVariantSwatch(theme.custom?.light, false),
    darkColors: buildVariantSwatch(theme.custom?.dark, true),
  }));
}

export function getThemeExtension(): string {
  return selectedExtension;
}

/** Returns the active declarative `MarkEdit.registerTheme` variant for `scheme`, if any. */
export function getActiveCustomThemeVariant(scheme: 'light' | 'dark'): CustomThemeVariant | undefined {
  if (selectedExtension === '') {
    return undefined;
  }
  const chosen = contributions.get(selectedExtension)?.custom;
  if (chosen === undefined) {
    return undefined;
  }
  return scheme === 'dark' ? (chosen.dark ?? chosen.light) : (chosen.light ?? chosen.dark);
}

/** Selects a theme extension by capability (file name), or none (`''`) for the built-in SuperMark theme. */
export function setThemeExtension(capability: string): void {
  selectedExtension = capability;
  applyThemeSelection();
}

/** Puts the selected theme extension's colors (or none) in place and lets the editor re-apply them. */
export function applyThemeSelection(): void {
  const chosen = contributions.get(selectedExtension);
  const library = themingLibrary();
  if (library !== undefined) {
    library.customThemes = chosen?.legacy === undefined ? {} : { ...chosen.legacy };
  }

  const config = window.config as { theme?: string } | undefined;
  const hasCustom = chosen?.custom !== undefined;

  if (
    library !== undefined
    && config !== undefined
    && Object.getOwnPropertyDescriptor(config, 'theme')?.set !== undefined
  ) {
    // Legacy `markedit-theming` hooks `config.theme`; assigning it re-applies customThemes.
    // eslint-disable-next-line no-self-assign
    config.theme = config.theme;
  }

  if (hasCustom || customWasActive) {
    customWasActive = hasCustom;
    const setThemeFn = (window.webModules as { config?: { setTheme?: (args: { name: string }) => void } } | undefined)
      ?.config?.setTheme;
    const themeName = config?.theme ?? 'supermark-light';
    setThemeFn?.({ name: themeName });
  } else {
    customWasActive = false;
  }
}
