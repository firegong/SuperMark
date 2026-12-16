import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test, beforeEach, afterEach, jest } from '@jest/globals';
import {
  BUILTIN_THEME_PAIRS,
  findThemePair,
  toggleThemeInPair,
} from '../src/chrome/themePairs';
import { previewThemePreset } from '../src/chrome/previewThemePresets';
import { setTheme } from '../src/styling/config';
import { loadTheme } from '../src/styling/themes';
import { initChromeUI } from '../src/chrome';
import { showFileTreeContextMenu } from '../src/chrome/sidebar';
import { setUp } from './utils/editor';

describe('Theme pairs, dark context menus, blockquote tables, and file-tree menu', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    delete document.documentElement.dataset.appearance;
    delete document.documentElement.dataset.themeMode;
    setUp('# Heading');
    window.dynamics = {
      theme: { reconfigure: jest.fn(() => []) },
    } as unknown as typeof window.dynamics;
    (window as unknown as { webModules: Record<string, unknown> }).webModules = {
      core: { restoreFocus: jest.fn() },
      selection: {},
      search: {},
      toc: {},
      config: {
        setTheme: ({ name }: { name: string }) => setTheme(loadTheme(name)),
      },
      api: {
        getMenuItemState: () => ({ isEnabled: true }),
        handleContextMenuAction: jest.fn(),
      },
    };
  });

  afterEach(() => {
    document.body.innerHTML = '';
    delete document.documentElement.dataset.appearance;
    delete document.documentElement.dataset.themeMode;
    delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  test('toggles dark/light strictly within the selected theme pair including Rose Pine', () => {
    expect(BUILTIN_THEME_PAIRS.length).toBe(7);
    expect(findThemePair('rose-pine')?.light).toBe('rose-pine-dawn');

    expect(toggleThemeInPair('github-light')).toEqual({
      nextTheme: 'github-dark',
      mode: 'dark',
      pair: BUILTIN_THEME_PAIRS[1],
    });
    expect(toggleThemeInPair('rose-pine')).toEqual({
      nextTheme: 'rose-pine-dawn',
      mode: 'light',
      pair: BUILTIN_THEME_PAIRS[5],
    });
    expect(toggleThemeInPair('solarized-dark').nextTheme).toBe('solarized-light');
  });

  test('chromeUI.toggleDarkLightTheme preserves chosen family and sets data-theme-mode', () => {
    window.config.theme = 'xcode-light';
    const invoke = jest.fn<(cmd: string, args?: Record<string, unknown>) => Promise<undefined>>(async () => undefined);
    (window as unknown as { __TAURI_INTERNALS__?: { invoke?: typeof invoke } }).__TAURI_INTERNALS__ = { invoke };

    initChromeUI();
    window.chromeUI?.toggleDarkLightTheme();

    expect(window.config.theme).toBe('xcode-dark');
    expect(document.documentElement.dataset.themeMode).toBe('dark');
    expect(document.documentElement.dataset.appearance).toBe('dark');
    expect(invoke).toHaveBeenCalledWith('settings_update', {
      patch: {
        theme: 'xcode-dark',
        lightTheme: 'xcode-light',
        darkTheme: 'xcode-dark',
        appearance: 'dark',
      },
    });

    window.config.theme = 'rose-pine';
    window.chromeUI?.setThemeMode('light');
    expect(window.config.theme).toBe('rose-pine-dawn');
    expect(document.documentElement.dataset.themeMode).toBe('light');
    expect(document.documentElement.dataset.appearance).toBe('light');
    expect(invoke).toHaveBeenCalledWith('settings_update', {
      patch: {
        theme: 'rose-pine-dawn',
        lightTheme: 'rose-pine-dawn',
        darkTheme: 'rose-pine',
        appearance: 'light',
      },
    });

    window.chromeUI?.setThemeMode('dark');
    expect(window.config.theme).toBe('rose-pine');
    expect(document.documentElement.dataset.themeMode).toBe('dark');
  });

  test('CSS enforces dark-mode context menu contrast and blockquote-matched table backgrounds', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../src/chrome/index.css'), 'utf8');
    expect(css).toContain(':root[data-theme-mode="dark"]');
    expect(css).toContain('.markedit-chrome-context-menu');
    expect(css).toContain('color: var(--chrome-text);');
    expect(css).toContain('.markedit-preview-body blockquote .markedit-preview-table');
    expect(css).toContain('--pv-table-header-bg: color-mix(in srgb, currentColor 12%, transparent);');
  });

  test('markdownPreview context menu does not hardcode light #ffffff background', () => {
    const previewTs = fs.readFileSync(path.resolve(__dirname, '../src/chrome/markdownPreview.ts'), 'utf8');
    expect(previewTs).toContain("menu.className = 'markedit-chrome-panel markedit-chrome-context-menu markedit-preview-context-menu'");
    expect(previewTs).not.toContain("menu.style.background = '#ffffff'");
  });

  test('file tree context menu renders VS Code actions for files and folders and invokes native file ops', async () => {
    const revealFile = jest.fn<(args: { path: string }) => Promise<boolean>>(async () => true);
    const createFile = jest.fn<(args: unknown) => Promise<boolean>>(async () => true);
    (window as unknown as { nativeModules: unknown }).nativeModules = {
      api: {
        revealFile,
        createFile,
      },
    };

    showFileTreeContextMenu(40, 60, { kind: 'file', path: '/repo/notes.md', supported: true });
    const fileLabels = Array.from(document.querySelectorAll('.markedit-filetree-context-backdrop .markedit-chrome-context-label'))
      .map(el => el.textContent);
    expect(fileLabels).toContain('Open');
    expect(fileLabels).toContain('Copy Path');
    expect(fileLabels).toContain('Duplicate');
    expect(fileLabels).toContain('Rename');
    expect(fileLabels).toContain('Delete');

    const revealBtn = Array.from(document.querySelectorAll('.markedit-filetree-context-backdrop .markedit-chrome-context-item'))
      .find(el => el.textContent.includes('Reveal in'));
    expect(revealBtn).toBeDefined();
    revealBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(revealFile).toHaveBeenCalledWith({ path: '/repo/notes.md' });

    showFileTreeContextMenu(50, 80, { kind: 'dir', path: '/repo/.github' });
    const dirLabels = Array.from(document.querySelectorAll('.markedit-filetree-context-backdrop .markedit-chrome-context-label'))
      .map(el => el.textContent);
    expect(dirLabels).toContain('New File...');
    expect(dirLabels).toContain('New Folder...');
    expect(dirLabels).toContain('Rename');
    expect(dirLabels).toContain('Delete');
  });

  test('every paired dark theme meets >= 4.5:1 contrast across rendered preview text and inline/block surfaces', () => {
    const luminance = (hex: string) => {
      const normalized = hex.slice(0, 7);
      const channel = (offset: number) => {
        const v = parseInt(normalized.slice(offset, offset + 2), 16) / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
    };
    const contrast = (a: string, b: string) => {
      const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (high + 0.05) / (low + 0.05);
    };

    for (const pair of BUILTIN_THEME_PAIRS) {
      const theme = loadTheme(pair.dark);
      const preset = previewThemePreset(pair.dark);
      expect(preset).toBeDefined();
      if (preset === undefined) {
        continue;
      }

      const bg = theme.colors.background;
      const fgKeys = [
        'text', 'secondaryText', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
        'link', 'strong', 'em', 'blockquoteText',
      ] as const;
      for (const key of fgKeys) {
        const ratio = contrast(preset.colors[key], bg);
        expect(`${pair.dark}.${key} (${ratio.toFixed(2)})`).not.toMatch(/\([0-3]\.|4\.[0-4]/);
        expect(ratio).toBeGreaterThanOrEqual(4.5);
      }

      expect(contrast(preset.colors.codeText, preset.colors.codeBackground)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(preset.colors.codeText, preset.colors.codeBlockBackground)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(preset.colors.tableHeaderText, preset.colors.tableHeaderBackground)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(preset.colors.text, preset.colors.tableStripe)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(preset.colors.text, preset.colors.mark)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.colors.text, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.colors.accent, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.colors.comment, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('CSS switches preview syntax tokens, alerts, errors, and find highlight in forced dark mode', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../src/chrome/index.css'), 'utf8');
    expect(css).toContain('--preview-tok-string: #a5d6ff;');
    expect(css).toContain('--preview-alert-note-fg: #79c0ff;');
    expect(css).toContain('--preview-error-fg: #ffa198;');
    expect(css).toContain('--preview-find-fg: #ffffff;');
    expect(css).toContain(':root[data-theme-mode="dark"] {');
    expect(css).toContain('.markedit-preview-image-copy {\n  position: absolute;\n  top: 6px;\n  right: 6px;\n  appearance: none;\n  background: var(--chrome-bg-solid);');
  });
});
