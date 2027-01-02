/**
 * @jest-environment jsdom
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import * as codemirrorLanguage from '@codemirror/language';
import * as codemirrorState from '@codemirror/state';
import * as codemirrorView from '@codemirror/view';
import * as lezerHighlight from '@lezer/highlight';
import {
  buildActiveDocumentPrintHtml as buildCompilePrintHtml,
  createDefaultCompileConfig,
  runCompilePipeline,
  type CompileFormat,
  type EpubPackagePayload,
} from '../src/chrome/compileEngine';
import { buildActiveDocumentPrintHtml as buildSinglePrintHtml } from '../src/chrome/printableHtml';
import {
  applyPreviewThemeStyles,
  setPreviewThemeStyles,
} from '../src/chrome/previewThemeStyles';
import {
  beginExtensionScript,
  endExtensionScript,
  getActiveCustomThemeVariant,
  listThemeExtensions,
  registerTheme,
  resetThemeContributions,
  setThemeExtension,
} from '../src/chrome/themeExtensions';
import { setDocumentPath } from '../src/common/documentPath';
import {
  getActiveMarkdownRenderer,
  listMarkdownRenderers,
  registerMarkdownRenderer,
  resetExtensionMarkdownRenderers,
  setActiveMarkdownRenderer,
  type MarkdownRendererEngine,
} from '../src/modules/markdown-renderer';
import { loadTheme } from '../src/styling/themes';

const FIXTURES_DIR = path.resolve(__dirname, '../../../test/fixtures/extensions');

const PARSER_FIXTURES = [
  'supermark-parser-commonmark.js',
  'supermark-parser-extended.js',
  'supermark-parser-gfm.js',
  'supermark-parser-gmarkdown.js',
  'supermark-parser-micromark.js',
  'supermark-plain-parser.js',
];

const THEME_FIXTURES = fs.existsSync(FIXTURES_DIR)
  ? fs.readdirSync(FIXTURES_DIR).filter(f => /^markedit-theme-.*\.js$/.test(f)).sort()
  : [];

const SAMPLE_BOOK_MARKDOWN = [
  '# 제1장 테스트 시작',
  '',
  '한국어 **굵은 글씨**와 *기울임*, ~~취소선~~, `인라인 코드`, 그리고 [링크](https://example.com)를 포함합니다.',
  '',
  '## 1.1 표와 목록',
  '',
  '| 항목 | 값 |',
  '| --- | --- |',
  '| 하나 | 1 |',
  '| 둘 | 2 |',
  '',
  '- [x] 완료 항목',
  '- [ ] 미완료 항목',
  '',
  '> 인용문 블록입니다.',
  '',
  '```ts',
  'const answer = 42;',
  '```',
  '',
  '### 1.2 소제목',
  '',
  '마지막 문단입니다.',
].join('\n');

function validateStrictXhtmlFragment(fragment: string): string | null {
  const xml = `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><body>${fragment}</body></html>`;
  const parsed = new DOMParser().parseFromString(xml, 'application/xml');
  const err = parsed.querySelector('parsererror');
  return err?.textContent ?? null;
}

function installMatchMediaStub(): void {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    }),
  });
}

function installCssStyleSheetPolyfill(): void {
  if (typeof CSSStyleSheet !== 'undefined' && typeof (CSSStyleSheet.prototype as unknown as { replaceSync?: unknown }).replaceSync === 'function') {
    return;
  }
  class MiniStyleSheet {
    cssRules: Array<{ selectorText: string; style: Record<string, string> }> = [];
    replaceSync(css: string): void {
      this.cssRules = [];
      const ruleRegex = /([^{}]+)\{([^{}]*)\}/g;
      let m: RegExpExecArray | null = ruleRegex.exec(css);
      while (m !== null) {
        const selectorText = m[1].trim();
        const style: Record<string, string> = {};
        for (const decl of m[2].split(';')) {
          const idx = decl.indexOf(':');
          if (idx > 0) {
            const prop = decl.slice(0, idx).trim();
            const val = decl.slice(idx + 1).trim();
            style[prop] = val;
            if (prop === 'background-color') {
              style.backgroundColor = val;
            }
          }
        }
        this.cssRules.push({ selectorText, style });
        m = ruleRegex.exec(css);
      }
    }
  }
  (globalThis as unknown as { CSSStyleSheet: unknown }).CSSStyleSheet = MiniStyleSheet;
}

function makeCompileMockInvoke(markdownByPath: Record<string, string>) {
  const captured: {
    epub?: EpubPackagePayload;
    fb2?: string;
    html?: string;
    pdfHtml?: string;
    mobiBase64?: string;
  } = {};

  const invoke = jest.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(async (cmd, args) => {
    if (cmd === 'compile_read_sources') {
      return { files: markdownByPath };
    }
    if (cmd === 'compile_package_epub') {
      captured.epub = args?.payload as EpubPackagePayload;
      return { ok: true, outputPath: '/tmp/out.epub', byteSize: 4096 };
    }
    if (cmd === 'compile_package_fb2') {
      captured.fb2 = String(args?.xml ?? '');
      return { ok: true, outputPath: '/tmp/out.fb2', byteSize: 2048 };
    }
    if (cmd === 'compile_package_mobi') {
      captured.mobiBase64 = String(args?.base64Data ?? '');
      return { ok: true, outputPath: '/tmp/out.mobi', byteSize: 2048 };
    }
    if (cmd === 'compile_package_html') {
      captured.html = String(args?.html ?? '');
      return { ok: true, outputPath: '/tmp/out.html', byteSize: 2048 };
    }
    if (cmd === 'compile_package_pdf') {
      captured.pdfHtml = String(args?.html ?? '');
      return { ok: true, outputPath: '/tmp/out.pdf', byteSize: 4096 };
    }
    return { ok: true };
  });

  return { invoke, captured };
}

describe('Extension Parsers & Compile Integration', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    resetExtensionMarkdownRenderers();
    setActiveMarkdownRenderer('super');
    setDocumentPath('/books/ch1.md');
    (window as unknown as { config: Record<string, unknown> }).config = {
      theme: 'supermark-light',
      themeExtension: '',
      fontSize: 16,
    };
  });

  afterEach(() => {
    resetExtensionMarkdownRenderers();
    setActiveMarkdownRenderer('super');
    delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    delete (window as unknown as { MarkEdit?: unknown }).MarkEdit;
    delete (window as unknown as { __markeditTheming__?: unknown }).__markeditTheming__;
  });

  test.each(PARSER_FIXTURES)('real parser fixture %s registers and compiles valid EPUB 3 XHTML', async fixture => {
    const filePath = path.join(FIXTURES_DIR, fixture);
    expect(fs.existsSync(filePath)).toBe(true);
    const source = fs.readFileSync(filePath, 'utf8');

    const registered: MarkdownRendererEngine[] = [];
    const markEditApi = {
      userSettings: {},
      editorConfig: {},
      registerMarkdownRenderer: (engine: MarkdownRendererEngine) => {
        registered.push(engine);
        registerMarkdownRenderer(engine);
      },
      setMarkdownRenderer: (id: string) => {
        setActiveMarkdownRenderer(id);
      },
      registerExporter: jest.fn(),
      addExtension: jest.fn(),
      onEditorReady: jest.fn(),
    };
    (window as unknown as { MarkEdit: unknown }).MarkEdit = markEditApi;

    const run = new Function('MarkEdit', 'require', source) as (me: unknown, req: unknown) => void;
    run(markEditApi, () => ({}));

    expect(registered.length).toBeGreaterThanOrEqual(1);
    const engine = registered[0];
    expect(engine.id.length).toBeGreaterThan(0);
    expect(engine.name.length).toBeGreaterThan(0);
    expect(typeof engine.render).toBe('function');

    setActiveMarkdownRenderer(engine.id);
    expect(getActiveMarkdownRenderer().id).toBe(engine.id);

    const rendered = engine.render(SAMPLE_BOOK_MARKDOWN);
    expect(rendered.length).toBeGreaterThan(0);

    const { invoke, captured } = makeCompileMockInvoke({ 'ch1.md': SAMPLE_BOOK_MARKDOWN });
    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = { invoke };

    const cfg = createDefaultCompileConfig('Test Book', ['ch1.md'], '/books/ch1.md');
    const profile = cfg.profiles[0];
    profile.format = 'epub';

    const result = await runCompilePipeline(profile, { folderPath: '/books' });
    expect(result.ok).toBe(true);
    expect(captured.epub).toBeDefined();
    expect(captured.epub?.sections.length).toBeGreaterThanOrEqual(1);

    for (const sec of captured.epub?.sections ?? []) {
      expect(sec.xhtmlBody).not.toContain('<button');
      const parseErr = validateStrictXhtmlFragment(sec.xhtmlBody);
      expect(parseErr).toBeNull();
    }

    expect(listMarkdownRenderers().some(e => e.id === engine.id)).toBe(true);
    resetExtensionMarkdownRenderers();
    expect(listMarkdownRenderers().some(e => e.id === engine.id)).toBe(false);
    expect(getActiveMarkdownRenderer().id).toBe('super');
  });

  test('active extension parser is used by EPUB 3, EPUB 2, KEPUB, FB2, MOBI, HTML, PDF, and single-doc print HTML', async () => {
    const marker = 'EXT_PARSER_MARKER_OK';
    const spyEngine: MarkdownRendererEngine = {
      id: 'spy-ext-parser',
      name: 'Spy Extension Parser',
      standard: 'commonmark',
      render: md => `<div class="spy-ext" data-ext="1"><h1>${marker}</h1><p>${md.replace(/</g, '&lt;')}</p><button type="button">Copy</button></div>`,
    };
    registerMarkdownRenderer(spyEngine);
    setActiveMarkdownRenderer('spy-ext-parser');

    const { invoke, captured } = makeCompileMockInvoke({ 'ch1.md': '# Hello\n\nBody text.' });
    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = { invoke };

    const formats: CompileFormat[] = ['epub', 'epub2', 'kepub', 'fb2', 'mobi', 'html', 'pdf'];
    for (const fmt of formats) {
      const cfg = createDefaultCompileConfig('Spy Book', ['ch1.md'], '/books/ch1.md');
      const profile = cfg.profiles[0];
      profile.format = fmt;
      const res = await runCompilePipeline(profile, { folderPath: '/books' });
      expect(res.ok).toBe(true);
    }

    expect(captured.epub?.sections[0]?.xhtmlBody).toContain(marker);
    expect(captured.epub?.sections[0]?.xhtmlBody).not.toContain('<button');
    expect(captured.fb2).toContain(marker);
    expect(captured.html).toContain(marker);
    expect(captured.pdfHtml).toContain(marker);
    expect((captured.mobiBase64 ?? '').length).toBeGreaterThan(0);

    const view = new EditorView({
      state: EditorState.create({ doc: '# Print Test\n\nContent.' }),
    });
    (window as unknown as { editor: EditorView }).editor = view;
    (window as unknown as { webModules: unknown }).webModules = {
      core: { getEditorText: () => view.state.doc.toString() },
    };

    const compilePrint = await buildCompilePrintHtml({ language: 'ko' });
    expect(compilePrint.html).toContain(marker);
    const singlePrint = await buildSinglePrintHtml({ language: 'ko' });
    expect(singlePrint.html).toContain(marker);
    view.destroy();
  });
});

describe('Extension Themes (Legacy & Declarative)', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    installMatchMediaStub();
    installCssStyleSheetPolyfill();
    resetThemeContributions();
    setThemeExtension('');
    delete (window as unknown as { __markeditTheming__?: unknown }).__markeditTheming__;
    (window as unknown as { config: Record<string, unknown> }).config = {
      theme: 'supermark-light',
      themeExtension: '',
      fontSize: 16,
    };
  });

  afterEach(() => {
    resetThemeContributions();
    setThemeExtension('');
    delete (window as unknown as { __markeditTheming__?: unknown }).__markeditTheming__;
    delete (window as unknown as { MarkEdit?: unknown }).MarkEdit;
  });

  test('all 13 real legacy markedit-theme-*.js fixtures load, register, activate, and reset cleanly', () => {
    expect(THEME_FIXTURES.length).toBeGreaterThanOrEqual(10);

    const markEditObj = {
      userSettings: {},
      addExtension: jest.fn(),
      onEditorReady: jest.fn(),
      registerTheme,
    };
    (window as unknown as { MarkEdit: unknown }).MarkEdit = markEditObj;

    const req = (spec: string): unknown => {
      if (spec === '@codemirror/state') return codemirrorState;
      if (spec === '@codemirror/view') return codemirrorView;
      if (spec === '@codemirror/language') return codemirrorLanguage;
      if (spec === '@lezer/highlight') return lezerHighlight;
      if (spec === 'markedit-api') return { MarkEdit: markEditObj };
      throw new Error(`Unexpected require in theme fixture: ${spec}`);
    };

    for (const file of THEME_FIXTURES) {
      const source = fs.readFileSync(path.join(FIXTURES_DIR, file), 'utf8');
      beginExtensionScript();
      const fn = new Function('require', source) as (r: typeof req) => void;
      expect(() => fn(req)).not.toThrow();
      endExtensionScript(file);
    }

    const listed = listThemeExtensions();
    expect(listed.length).toBe(THEME_FIXTURES.length);
    for (const entry of listed) {
      expect(entry.label.length).toBeGreaterThan(0);
      expect(entry.light || entry.dark).toBe(true);
      expect(() => setThemeExtension(entry.capability)).not.toThrow();
    }

    setThemeExtension('');
    const theming = (window as unknown as { __markeditTheming__?: { customThemes?: Record<string, unknown> } }).__markeditTheming__;
    expect(theming?.customThemes ?? {}).toEqual({});
  });

  test('declarative MarkEdit.registerTheme handles light/dark, fallback, invalid input, and preview overrides', () => {
    // Invalid / empty registration is ignored
    beginExtensionScript();
    registerTheme({ label: 'Empty' });
    endExtensionScript('supermark-theme-empty.js');
    expect(listThemeExtensions().length).toBe(0);

    // Valid dual-mode theme
    beginExtensionScript();
    registerTheme({
      label: 'Test Studio',
      light: {
        colors: { background: '#faf7f0', text: '#222222', accent: '#aa3300' },
        highlights: [{ tags: ['heading'], color: '#aa3300', fontWeight: '700' }],
        preview: { h1: '#aa3300', link: '#0055aa' },
      },
      dark: {
        colors: { background: '#12151f', text: '#e5e9f0', accent: '#88c0d0' },
        highlights: [{ tags: ['heading'], color: '#88c0d0' }],
        preview: { h1: '#88c0d0', link: '#81a1c1' },
      },
    });
    endExtensionScript('supermark-theme-test-studio.js');

    // Light-only fallback when queried in dark mode
    beginExtensionScript();
    registerTheme({
      label: 'Light Only',
      light: { colors: { background: '#fffaf0', text: '#111111' } },
    });
    endExtensionScript('supermark-theme-light-only.js');

    const config = (window as unknown as { config: Record<string, unknown> }).config;
    config.themeExtension = 'supermark-theme-test-studio.js';
    config.theme = 'supermark-light';
    setThemeExtension('supermark-theme-test-studio.js');

    const lightLoaded = loadTheme('supermark-light');
    expect(lightLoaded.colors.background).toBe('#faf7f0');
    expect(lightLoaded.colors.accent).toBe('#aa3300');

    config.theme = 'supermark-dark';
    const darkLoaded = loadTheme('supermark-dark');
    expect(darkLoaded.colors.background).toBe('#12151f');
    expect(darkLoaded.colors.accent).toBe('#88c0d0');

    // Preview CSS follows active custom theme and strips unsafe fontFamily injection
    setPreviewThemeStyles({
      'extension:supermark-theme-test-studio.js': {
        h1: { fontFamily: 'Serif; } body { display: none; }', color: '#ff0055', fontSize: 30 },
      },
    });
    applyPreviewThemeStyles();
    const presetCss = document.getElementById('markedit-preview-theme-preset')?.textContent ?? '';
    const customCss = document.getElementById('markedit-preview-theme-styles')?.textContent ?? '';
    expect(presetCss).toContain('--pv-h1: #88c0d0');
    expect(customCss).toContain('#ff0055');
    expect(customCss).not.toContain('display: none');

    // Light-only theme falls back cleanly in dark mode
    config.themeExtension = 'supermark-theme-light-only.js';
    setThemeExtension('supermark-theme-light-only.js');
    expect(getActiveCustomThemeVariant('dark')?.colors.background).toBe('#fffaf0');

    // Clearing extension restores built-in SuperMark palette
    config.themeExtension = '';
    setThemeExtension('');
    expect(getActiveCustomThemeVariant('dark')).toBeUndefined();
  });
});
