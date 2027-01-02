import { describe, expect, test } from '@jest/globals';
import {
  applyStoreTargetPreset,
  createDefaultCompileConfig,
  htmlToStrictXhtml,
  isValidIsbn,
  runCompilePipeline,
  runEpubPreflight,
  splitMarkdownByHeadingLevel,
  type EpubPackagePayload,
} from '../src/chrome/compileEngine';

describe('EPUB Phase 1 Enhancements', () => {
  test('upgradeFootnotes converts EPUB 3 popup footnotes to aside[epub:type=footnote] and noteref links', () => {
    const html = [
      '<p>Hello<sup class="markedit-preview-footnote-ref msm-fnref"><a href="#fn-1" id="fnref-1">1</a></sup> world.</p>',
      '<section class="markedit-preview-footnotes msm-footnotes"><hr><ol>',
      '<li id="fn-1"><p>Footnote body.</p><a href="#fnref-1" class="msm-footnote-back">↩</a></li>',
      '</ol></section>',
    ].join('');
    const result = htmlToStrictXhtml(html, {
      epubVersion: '3',
      sectionId: 'sec-001',
      sectionFileName: 'sec-001.xhtml',
      footnoteMode: 'popup',
    });
    expect(result.endnotes).toHaveLength(0);
    expect(result.xhtml).toContain('epub:type="noteref"');
    expect(result.xhtml).toContain('role="doc-noteref"');
    expect(result.xhtml).toContain('href="#fn-sec-001-1"');
    expect(result.xhtml).toContain('id="fnref-sec-001-1"');
    expect(result.xhtml).toContain('<aside id="fn-sec-001-1"');
    expect(result.xhtml).toContain('epub:type="footnote"');
    expect(result.xhtml).toContain('role="doc-footnote"');
    expect(result.xhtml).toContain('role="doc-backlink"');
    expect(result.xhtml).toContain('href="#fnref-sec-001-1"');
  });

  test('upgradeFootnotes extracts collected endnotes when mode is endnotes', () => {
    const html = [
      '<p>Ref<sup class="markedit-preview-footnote-ref"><a href="#fn-note" id="fnref-note">1</a></sup>.</p>',
      '<section class="markedit-preview-footnotes"><hr><ol>',
      '<li id="fn-note"><p>Collected note text.</p><a href="#fnref-note" class="markedit-preview-footnote-back">↩</a></li>',
      '</ol></section>',
    ].join('');
    const result = htmlToStrictXhtml(html, {
      epubVersion: '3',
      sectionId: 'sec-002',
      sectionFileName: 'sec-002.xhtml',
      footnoteMode: 'endnotes',
    });
    expect(result.xhtml).toContain('href="endnotes.xhtml#fn-sec-002-note"');
    expect(result.xhtml).not.toContain('sm-epub-footnotes');
    expect(result.endnotes).toHaveLength(1);
    expect(result.endnotes[0].id).toBe('fn-sec-002-note');
    expect(result.endnotes[0].backHref).toBe('sec-002.xhtml#fnref-sec-002-note');
    expect(result.endnotes[0].html).toContain('Collected note text.');
  });

  test('splitMarkdownByHeadingLevel splits at H1 and H2 while ignoring fenced code blocks', () => {
    const md = [
      '# Chapter One',
      'Intro text.',
      '```md',
      '# Not a heading inside fence',
      '```',
      '## Section 1.1',
      'Details here.',
      '# Chapter Two',
      'Second chapter.',
    ].join('\n');

    const h1Parts = splitMarkdownByHeadingLevel(md, 1);
    expect(h1Parts).toHaveLength(2);
    expect(h1Parts[0].title).toBe('Chapter One');
    expect(h1Parts[0].markdown).toContain('# Not a heading inside fence');
    expect(h1Parts[1].title).toBe('Chapter Two');

    const h2Parts = splitMarkdownByHeadingLevel(md, 2);
    expect(h2Parts).toHaveLength(3);
    expect(h2Parts[1].title).toBe('Section 1.1');
    expect(h2Parts[1].level).toBe(2);
  });

  test('applyStoreTargetPreset configures Apple Books, KDP, Kobo, and KR store targets', () => {
    const cfg = createDefaultCompileConfig('My Book', ['ch1.md']);
    const profile = cfg.profiles[0];

    applyStoreTargetPreset(profile, 'apple-books');
    expect(profile.format).toBe('epub');
    expect(profile.options.diagramFormat).toBe('svg');
    expect(profile.options.imageMaxDimension).toBe(2048);
    expect(profile.metadata.includeAccessibilityMetadata).toBe(true);

    applyStoreTargetPreset(profile, 'kobo');
    expect(profile.format).toBe('kepub');
    expect(profile.outputFileName.endsWith('.kepub.epub')).toBe(true);

    applyStoreTargetPreset(profile, 'kdp');
    expect(profile.format).toBe('epub');
    expect(profile.options.diagramFormat).toBe('png');
    expect(profile.options.imageMaxDimension).toBe(1600);

    applyStoreTargetPreset(profile, 'kr-store');
    expect(profile.options.imageMaxDimension).toBe(1400);
    expect(profile.options.storeTarget).toBe('kr-store');
  });

  test('isValidIsbn and runEpubPreflight detect accessibility issues, skipped headings, and ISBN validity', () => {
    expect(isValidIsbn('978-0-306-40615-7')).toBe(true);
    expect(isValidIsbn('urn:isbn:9780306406157')).toBe(true);
    expect(isValidIsbn('0-306-40615-2')).toBe(true);
    expect(isValidIsbn('978-0-306-40615-8')).toBe(false);

    const cfg = createDefaultCompileConfig('Test', ['ch1.md']);
    const profile = cfg.profiles[0];
    profile.metadata.authors = ['Author'];
    profile.metadata.identifier = '978-0-306-40615-8';
    const sources = new Map<string, string>([
      ['ch1.md', '# Title\n\n### Skipped\n\n![](img.png)\n'],
    ]);
    const report = runEpubPreflight(profile, sources);
    const codes = report.items.map(i => i.code);
    expect(codes).toContain('invalid-isbn');
    expect(codes).toContain('missing-image-alt');
    expect(codes).toContain('skipped-heading-level');
    expect(codes).toContain('no-cover');
    expect(report.score).toBeLessThan(100);
    expect(report.warnCount).toBeGreaterThanOrEqual(4);
  });

  test('runCompilePipeline supports SVG diagrams, font embedding, endnotes, and post-build preflight', async () => {
    const cfg = createDefaultCompileConfig('Vector Book', ['book.md']);
    const profile = cfg.profiles[0];
    profile.options.diagramFormat = 'svg';
    profile.options.embedFonts = true;
    profile.options.fontPaths = ['fonts/NotoSerif-Regular.woff2'];
    profile.options.footnoteMode = 'endnotes';
    profile.options.splitLevel = 1;

    let capturedPayload: EpubPackagePayload | null = null;
    const invokeMock = async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'compile_read_sources') {
        return {
          files: {
            'book.md': '# Ch 1\n\n```mermaid\ngraph TD; A-->B;\n```\n\nNote[^1].\n\n[^1]: Endnote text.\n\n# Ch 2\n\nBody two.',
          },
          missing: [],
        };
      }
      if (cmd === 'compile_read_asset_bytes') {
        return {
          assets: {
            'fonts/NotoSerif-Regular.woff2': {
              mime: 'font/woff2',
              base64: 'd09GMgABAAAA',
            },
          },
          missing: [],
        };
      }
      if (cmd === 'compile_package_epub') {
        capturedPayload = args?.payload as EpubPackagePayload;
        return {
          ok: true,
          outputPath: '/tmp/vector.epub',
          byteSize: 4096,
          warnings: [],
          preflight: [],
          cancelled: false,
        };
      }
      return {};
    };

    const result = await runCompilePipeline(profile, {
      folderPath: '/mock',
      invokeOverride: invokeMock,
      renderDiagramSvgOverride: async () => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><rect width="100" height="50"/></svg>',
      renderHtmlOverride: async (md: string) => {
        if (md.includes('images/diagram-1.svg')) {
          return '<h1>Ch 1</h1><p><img src="images/diagram-1.svg" alt="diagram"/></p><p>Note<sup class="markedit-preview-footnote-ref"><a href="#fn-1" id="fnref-1">1</a></sup>.</p><section class="markedit-preview-footnotes"><hr><ol><li id="fn-1"><p>Endnote text.</p><a href="#fnref-1" class="msm-footnote-back">↩</a></li></ol></section>';
        }
        return '<h1>Ch 2</h1><p>Body two.</p>';
      },
    });

    expect(result.ok).toBe(true);
    expect(capturedPayload).not.toBeNull();
    const payload = capturedPayload as unknown as EpubPackagePayload;
    // 2 split chapters + 1 collected endnotes section
    expect(payload.sections).toHaveLength(3);
    expect(payload.sections[2].fileName).toBe('endnotes.xhtml');
    expect(payload.sections[2].epubType).toBe('endnotes');
    expect(payload.assets.some(a => a.mimeType === 'image/svg+xml' && a.fileName.endsWith('.svg'))).toBe(true);
    expect(payload.hasSpecifiedFonts).toBe(true);
    expect(payload.fonts).toHaveLength(1);
    expect(payload.css).toContain('@font-face');
  });
});
