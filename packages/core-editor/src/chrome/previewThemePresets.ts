/**
 * Default look of the Markdown preview for the built-in SuperMark theme (Light & Dark):
 * fonts, sizes, heading, link, code, blockquote and table colors taken from SuperMark's
 * own palette, so the preview matches the editor.
 *
 * Custom theme extensions installed by users can override these variables via
 * `MarkEdit.registerTheme({ light: { preview }, dark: { preview } })` or
 * `preview.themeStyles`.
 */

import { withHangulFallbacks } from '../styling/fonts';

export interface PreviewThemePreset {
  fonts: {
    body: string;
    code: string;
    heading?: string;
  };
  /** Pixels. */
  sizes: {
    body: number;
    h1: number;
    h2: number;
    h3: number;
    h4: number;
    h5: number;
    h6: number;
  };
  headingWeight: number;
  /** A rule under h1 and h2. */
  headingRule: boolean;
  /** `grid`: every cell bordered; `lines`: horizontal rules only. */
  tableStyle: 'grid' | 'lines';
  /** Table layout; omitted: full width, 14px text, 8px 12px cells. */
  tableLayout?: {
    /** `content`: as wide as the content (scrolls when wider than the column), `full`: full width. */
    width: 'content' | 'full';
    /** Pixels; omitted: the body text size. */
    fontSize?: number;
    cellPadding: string;
    /** Tabular (same-width) digits, so numbers line up in columns. */
    tabularNumbers?: boolean;
  };
  colors: {
    text: string;
    secondaryText: string;
    h1: string;
    h2: string;
    h3: string;
    h4: string;
    h5: string;
    h6: string;
    link: string;
    strong: string;
    em: string;
    codeText: string;
    codeBackground: string;
    codeBlockBackground: string;
    blockquoteText: string;
    blockquoteBorder: string;
    blockquoteBackground: string;
    tableBorder: string;
    tableHeaderBackground: string;
    tableHeaderText: string;
    tableStripe: string;
    hr: string;
    mark: string;
  };
}

const supermarkSans = withHangulFallbacks("-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji'");
const supermarkMono = withHangulFallbacks("ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace");

const supermarkSizes = { body: 16, h1: 32, h2: 24, h3: 20, h4: 16, h5: 14, h6: 13.6 };

const supermarkTableLayout: PreviewThemePreset['tableLayout'] = {
  width: 'content',
  cellPadding: '6px 13px',
  tabularNumbers: true,
};

export const previewThemePresets: Record<string, PreviewThemePreset> = {
  'supermark-light': {
    fonts: {
      body: supermarkSans,
      code: supermarkMono,
    },
    sizes: supermarkSizes,
    headingWeight: 600,
    headingRule: true,
    tableStyle: 'grid',
    tableLayout: supermarkTableLayout,
    colors: {
      text: '#1f2328',
      secondaryText: '#656d76',
      h1: '#1f2328',
      h2: '#1f2328',
      h3: '#1f2328',
      h4: '#1f2328',
      h5: '#1f2328',
      h6: '#656d76',
      link: '#0969da',
      strong: '#1f2328',
      em: '#1f2328',
      codeText: '#1f2328',
      codeBackground: '#eff1f3',
      codeBlockBackground: '#f6f8fa',
      blockquoteText: '#656d76',
      blockquoteBorder: '#d0d7de',
      blockquoteBackground: 'transparent',
      tableBorder: '#d0d7de',
      tableHeaderBackground: '#eff2f5',
      tableHeaderText: '#1f2328',
      tableStripe: '#f6f8fa',
      hr: '#d0d7de',
      mark: '#fff8c5',
    },
  },
  'supermark-dark': {
    fonts: {
      body: supermarkSans,
      code: supermarkMono,
    },
    sizes: supermarkSizes,
    headingWeight: 600,
    headingRule: true,
    tableStyle: 'grid',
    tableLayout: supermarkTableLayout,
    colors: {
      text: '#e6edf3',
      secondaryText: '#848d97',
      h1: '#e6edf3',
      h2: '#e6edf3',
      h3: '#e6edf3',
      h4: '#e6edf3',
      h5: '#e6edf3',
      h6: '#848d97',
      link: '#58a6ff',
      strong: '#e6edf3',
      em: '#e6edf3',
      codeText: '#e6edf3',
      codeBackground: '#343941',
      codeBlockBackground: '#161b22',
      blockquoteText: '#848d97',
      blockquoteBorder: '#30363d',
      blockquoteBackground: 'transparent',
      tableBorder: '#3d444d',
      tableHeaderBackground: '#21262d',
      tableHeaderText: '#e6edf3',
      tableStripe: '#161b22',
      hr: '#30363d',
      mark: '#272215',
    },
  },
};

export function previewThemePreset(themeKey: string): PreviewThemePreset | undefined {
  return Object.prototype.hasOwnProperty.call(previewThemePresets, themeKey) ? previewThemePresets[themeKey] : undefined;
}

/** The `--pv-*` custom properties for a preset, optionally scaled to `baseFontSize` (px). */
export function previewPresetVariables(
  preset: PreviewThemePreset,
  baseFontSize?: number,
): Record<string, string> {
  const { colors, fonts, sizes } = preset;
  const hasBase = typeof baseFontSize === 'number' && Number.isFinite(baseFontSize) && baseFontSize > 0;
  const bodySize = hasBase ? baseFontSize : sizes.body;
  const scale = hasBase ? baseFontSize / Math.max(1, sizes.body) : 1;
  const formatPx = (value: number): string => {
    const rounded = Math.round(value * 10) / 10;
    return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded}px`;
  };

  const variables: Record<string, string> = {
    '--pv-font-body': fonts.body,
    '--pv-font-code': fonts.code,
    '--pv-font-heading': fonts.heading ?? fonts.body,
    '--pv-heading-weight': String(preset.headingWeight),
    '--pv-heading-rule': preset.headingRule ? `1px solid ${colors.hr}` : 'none',
    '--pv-heading-rule-gap': preset.headingRule ? '0.3em' : '0',
    '--pv-text': colors.text,
    '--pv-secondary': colors.secondaryText,
    '--pv-link': colors.link,
    '--pv-strong': colors.strong,
    '--pv-em': colors.em,
    '--pv-code-text': colors.codeText,
    '--pv-code-bg': colors.codeBackground,
    '--pv-pre-bg': colors.codeBlockBackground,
    '--pv-quote-text': colors.blockquoteText,
    '--pv-quote-border': colors.blockquoteBorder,
    '--pv-quote-bg': colors.blockquoteBackground,
    '--pv-table-border': colors.tableBorder,
    '--pv-table-header-bg': colors.tableHeaderBackground,
    '--pv-table-header-text': colors.tableHeaderText,
    '--pv-table-stripe': colors.tableStripe,
    '--pv-hr': colors.hr,
    '--pv-mark-bg': colors.mark,
  };
  for (const level of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const) {
    variables[`--pv-${level}`] = colors[level];
    variables[`--pv-size-${level}`] = formatPx(sizes[level] * scale);
  }
  variables['--pv-size-body'] = formatPx(bodySize);

  const layout = preset.tableLayout;
  if (layout !== undefined) {
    variables['--pv-table-display'] = layout.width === 'content' ? 'block' : 'table';
    variables['--pv-table-width'] = layout.width === 'content' ? 'max-content' : '100%';
    // Not `inherit`: as a custom property value it makes the variable itself inherit.
    variables['--pv-table-font-size'] = layout.fontSize !== undefined ? formatPx(layout.fontSize * scale) : '1em';
    variables['--pv-table-cell-padding'] = layout.cellPadding;
    variables['--pv-table-numbers'] = layout.tabularNumbers === true ? 'tabular-nums' : 'normal';
  }
  return variables;
}

/** CSS for a preset, scoped to `scope` (the preview pane, or the sample in Settings). */
export function buildPreviewPresetCss(
  preset: PreviewThemePreset | undefined,
  scope: string,
  baseFontSize?: number,
): string {
  if (preset === undefined) {
    return '';
  }

  const declarations = Object.entries(previewPresetVariables(preset, baseFontSize))
    .map(([name, value]) => `${name}: ${value};`)
    .join(' ');
  const rules = [`${scope} { ${declarations} }`];
  if (preset.tableStyle === 'lines') {
    rules.push(
      `${scope} .markedit-preview-table th, ${scope} .markedit-preview-table td { border-left: none; border-right: none; }`,
      `${scope} .markedit-preview-table th { border-top: none; border-bottom-width: 2px; }`,
    );
  }
  return rules.join('\n');
}
