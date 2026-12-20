import { describe, expect, test, afterEach } from '@jest/globals';
import { buildPreviewPresetCss, previewPresetVariables, previewThemePreset, previewThemePresets } from '../src/chrome/previewThemePresets';
import { applyPreviewThemeStyles, setPreviewThemeStyles } from '../src/chrome/previewThemeStyles';
import { beginExtensionScript, endExtensionScript, registerTheme, resetThemeContributions, setThemeExtension } from '../src/chrome/themeExtensions';

const builtInThemeIds = ['supermark-light', 'supermark-dark'];

describe('Preview theme presets', () => {
  afterEach(() => {
    setPreviewThemeStyles({});
    setThemeExtension('');
    resetThemeContributions();
    document.head.innerHTML = '';
  });

  test('SuperMark light and dark presets have valid colors', () => {
    expect(Object.keys(previewThemePresets).sort()).toEqual([...builtInThemeIds].sort());
    for (const id of builtInThemeIds) {
      const preset = previewThemePreset(id);
      expect(preset).toBeDefined();
      for (const [name, color] of Object.entries(preset?.colors ?? {})) {
        expect(`${id}.${name}: ${color}`).toMatch(/: (#[0-9a-f]{6}|transparent)$/);
      }
      expect(preset?.sizes.h1).toBeGreaterThan(preset?.sizes.h6 ?? Infinity);
    }
  });

  test('every table header has a background that stands out from the page', () => {
    const pageBackgrounds: Record<string, string> = {
      'supermark-light': '#ffffff',
      'supermark-dark': '#0d1117',
    };
    const luminance = (hex: string) => {
      const channel = (offset: number) => {
        const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
        return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
    };
    const contrast = (a: string, b: string) => {
      const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (high + 0.05) / (low + 0.05);
    };
    for (const id of builtInThemeIds) {
      const header = previewThemePreset(id)?.colors.tableHeaderBackground ?? '';
      expect(`${id}: ${contrast(header, pageBackgrounds[id]).toFixed(2)}`).not.toMatch(/: 1\.0\d$/);
    }
  });

  test('SuperMark presets keep expected layout and CSS rules', () => {
    const variables = (id: string) => previewPresetVariables(previewThemePreset(id) ?? previewThemePresets['supermark-light']);
    expect(variables('supermark-light')['--pv-heading-rule']).toBe('1px solid #d0d7de');
    expect(buildPreviewPresetCss(previewThemePreset('supermark-dark'), '.pane')).not.toContain('border-left: none');
    expect(variables('supermark-light')).toMatchObject({
      '--pv-table-display': 'block',
      '--pv-table-width': 'max-content',
      '--pv-table-font-size': '1em',
      '--pv-table-cell-padding': '6px 13px',
      '--pv-table-numbers': 'tabular-nums',
    });
    expect(variables('supermark-dark')['--pv-table-width']).toBe('max-content');
    expect(previewThemePreset('toString')).toBeUndefined();
    expect(buildPreviewPresetCss(undefined, '.pane')).toBe('');
  });

  test('the active theme preset and declarative dual-mode extension preview overrides apply cleanly', () => {
    const config: { theme?: string; themeExtension?: string } = { theme: 'supermark-light', themeExtension: '' };
    (window as unknown as { config: typeof config }).config = config;
    setPreviewThemeStyles({ 'supermark-light': { h1: { color: '#123456' } } });

    const preset = document.getElementById('markedit-preview-theme-preset');
    const user = document.getElementById('markedit-preview-theme-styles');
    expect(preset?.textContent).toContain('--pv-h1: #1f2328;');
    expect(user?.textContent).toContain('color: #123456');

    // Legacy markedit-theming extension brings its own CSS: no preset.
    config.themeExtension = 'markedit-theme-one-dark.js';
    applyPreviewThemeStyles();
    expect(document.getElementById('markedit-preview-theme-preset')).toBeNull();

    // SuperMark declarative theme extension merges Light/Dark preview colors cleanly.
    resetThemeContributions();
    beginExtensionScript();
    registerTheme({
      label: 'Sample Dual Theme',
      light: { colors: { background: '#faf8f2', text: '#111111' }, preview: { h1: '#2b4acb' } },
      dark: { colors: { background: '#111622', text: '#eeeeee' }, preview: { h1: '#74c0fc' } },
    });
    endExtensionScript('supermark-theme-sample.js');
    config.themeExtension = 'supermark-theme-sample.js';
    setThemeExtension('supermark-theme-sample.js');

    config.theme = 'supermark-light';
    applyPreviewThemeStyles();
    expect(document.getElementById('markedit-preview-theme-preset')?.textContent).toContain('--pv-h1: #2b4acb;');

    config.theme = 'supermark-dark';
    applyPreviewThemeStyles();
    expect(document.getElementById('markedit-preview-theme-preset')?.textContent).toContain('--pv-h1: #74c0fc;');
  });

  test('preview body and heading sizes scale dynamically with configured editor fontSize', () => {
    const preset = previewThemePreset('supermark-light') ?? previewThemePresets['supermark-light'];
    const scaled = previewPresetVariables(preset, 20);
    expect(scaled['--pv-size-body']).toBe('20px');
    expect(scaled['--pv-size-h1']).toBe('40px');
    expect(scaled['--pv-size-h2']).toBe('30px');
    expect(scaled['--pv-size-h3']).toBe('25px');

    const config: { theme?: string; themeExtension?: string; fontSize?: number } = {
      theme: 'supermark-light',
      themeExtension: '',
      fontSize: 22,
    };
    (window as unknown as { config: typeof config }).config = config;
    applyPreviewThemeStyles();
    expect(document.getElementById('markedit-preview-theme-preset')?.textContent).toContain('--pv-size-body: 22px;');
    expect(document.getElementById('markedit-preview-theme-preset')?.textContent).toContain('--pv-size-h1: 44px;');
  });
});
