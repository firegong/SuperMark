export interface ThemePair {
  family: string;
  label: string;
  light: string;
  dark: string;
}

export const BUILTIN_THEME_PAIRS: ThemePair[] = [
  { family: 'supermark', label: 'SuperMark', light: 'supermark-light', dark: 'supermark-dark' },
];

const LEGACY_DARK_THEMES = new Set([
  'github-dark',
  'xcode-dark',
  'winter-is-coming-dark',
  'minimal-dark',
  'rose-pine',
  'solarized-dark',
  'dracula',
  'cobalt',
  'synthwave84',
  'night-owl',
]);

export function findThemePair(themeId: string): ThemePair | undefined {
  return BUILTIN_THEME_PAIRS.find(pair => pair.light === themeId || pair.dark === themeId);
}

export function isDarkThemeId(themeId: string): boolean {
  const pair = findThemePair(themeId);
  if (pair !== undefined) {
    return pair.dark === themeId;
  }
  if (LEGACY_DARK_THEMES.has(themeId)) {
    return true;
  }
  return /-dark$/i.test(themeId);
}

export function normalizePairedThemeId(themeId: string): string {
  if (findThemePair(themeId) !== undefined) {
    return themeId;
  }
  return isDarkThemeId(themeId) ? 'supermark-dark' : 'supermark-light';
}

export function setThemeModeInPair(
  currentThemeId: string,
  mode: 'light' | 'dark',
): {
  nextTheme: string;
  mode: 'light' | 'dark';
  pair: ThemePair;
} {
  const pair = findThemePair(currentThemeId) ?? BUILTIN_THEME_PAIRS[0];
  return {
    nextTheme: mode === 'dark' ? pair.dark : pair.light,
    mode,
    pair,
  };
}

export function toggleThemeInPair(currentThemeId: string): {
  nextTheme: string;
  mode: 'light' | 'dark';
  pair: ThemePair;
} {
  const pair = findThemePair(currentThemeId) ?? BUILTIN_THEME_PAIRS[0];
  const currentlyDark = currentThemeId === pair.dark || (findThemePair(currentThemeId) === undefined && isDarkThemeId(currentThemeId));
  return setThemeModeInPair(currentThemeId, currentlyDark ? 'light' : 'dark');
}
