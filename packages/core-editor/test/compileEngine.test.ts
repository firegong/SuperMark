import { describe, expect, test } from '@jest/globals';
import { TextDecoder as NodeTextDecoder, TextEncoder as NodeTextEncoder } from 'node:util';
import {
  buildActiveDocumentPrintHtml,
  buildCompileCss,
  buildNestedNavItems,
  buildTocPreview,
  createDefaultCompileConfig,
  defaultProfileNameForFormat,
  expandCompileEmbeds,
  extractFrontmatter,
  extractMarkdownHeadings,
  formatNumberingPattern,
  htmlToStrictXhtml,
  isDefaultProfileName,
  resolveCrossChapterWikilinks,
  runCompileDiagnostics,
  runCompilePipeline,
  sanitizeOutputFileName,
  shiftMarkdownHeadings,
  stripCompileArtifacts,
  syncProfileWithWorkspaceFiles,
  type EpubPackagePayload,
} from '../src/chrome/compileEngine';
import {
  buildFb2Xml,
  buildMobiBytes,
  instrumentXhtmlForKepub,
  uint8ArrayToBase64,
} from '../src/chrome/compileEbookFormats';

describe('compileEngine', () => {
  test('createDefaultCompileConfig groups front/body/back matter and sorts naturally', () => {
    const config = createDefaultCompileConfig('My Novel', [
      'chapters/10-ending.md',
      'chapters/2-rise.md',
      'front-matter/preface.md',
      'back-matter/appendix-a.md',
      'notes/image.png',
    ]);
    const profile = config.profiles[0];
    expect(config.schemaVersion).toBe(1);
    expect(profile.frontMatter.map(i => i.path)).toEqual(['front-matter/preface.md']);
    expect(profile.body.map(i => i.path)).toEqual(['chapters/2-rise.md', 'chapters/10-ending.md']);
    expect(profile.backMatter.map(i => i.path)).toEqual(['back-matter/appendix-a.md']);
    expect(profile.backMatter[0].sectionType).toBe('appendix');
  });

  test('syncProfileWithWorkspaceFiles preserves existing order and appends new files', () => {
    const config = createDefaultCompileConfig('Book', ['b.md', 'a.md']);
    const profile = config.profiles[0];
    profile.body = [profile.body[1], profile.body[0]];
    const synced = syncProfileWithWorkspaceFiles(profile, ['a.md', 'b.md', 'c.md']);
    expect(synced.body.map(i => i.path)).toEqual(['b.md', 'a.md', 'c.md']);
  });

  test('formatNumberingPattern expands all supported tokens', () => {
    expect(formatNumberingPattern('제{n}장. {title}', 3, '도입')).toBe('제3장. 도입');
    expect(formatNumberingPattern('Chapter {N}: {title}', 4, 'Setup')).toBe('Chapter 04: Setup');
    expect(formatNumberingPattern('Part {R}', 4, 'Act')).toBe('Part IV — Act');
    expect(formatNumberingPattern('{r}. {title}', 2, 'sub')).toBe('ii. sub');
    expect(formatNumberingPattern('부록 {A}. {title}', 1, '참고')).toBe('부록 A. 참고');
    expect(formatNumberingPattern('제{ko}장', 12, '')).toBe('제십이장');
  });

  test('extractFrontmatter parses simple key/value pairs and strips block', () => {
    const { frontmatter, body } = extractFrontmatter('---\ntitle: "Hello"\ncompile_type: appendix\n---\n\n# Body');
    expect(frontmatter.title).toBe('Hello');
    expect(frontmatter.compile_type).toBe('appendix');
    expect(body.trim()).toBe('# Body');
  });

  test('shiftMarkdownHeadings shifts outside fenced code blocks and clamps at h6', () => {
    const md = '# Top\n\n##### Deep\n\n```bash\n# shell comment\n```\n';
    const shifted = shiftMarkdownHeadings(md, 2);
    expect(shifted).toContain('### Top');
    expect(shifted).toContain('###### Deep');
    expect(shifted).toContain('# shell comment');
  });

  test('stripCompileArtifacts preserves caption comments and removes drafts/highlights', () => {
    const md = [
      '<!-- remove me -->',
      '<!-- diagram title="Architecture" -->',
      '> [!DRAFT]',
      '> secret todo note',
      '',
      'Keep ==important== text.',
    ].join('\n');
    const stripped = stripCompileArtifacts(md, {
      stripHtmlComments: true,
      stripDraftCallouts: true,
      stripHighlights: true,
    });
    expect(stripped).not.toContain('remove me');
    expect(stripped).toContain('title="Architecture"');
    expect(stripped).not.toContain('secret todo note');
    expect(stripped).toContain('Keep important text.');
  });

  test('expandCompileEmbeds expands nested notes with cycle protection', () => {
    const sources = new Map<string, string>([
      ['a.md', 'Intro ![[b]]'],
      ['b.md', 'Middle ![[a]]'],
    ]);
    const expanded = expandCompileEmbeds('Start ![[a]]', sources);
    expect(expanded).toContain('Intro Middle');
    expect(expanded).toContain('![[a]]');
  });

  test('resolveCrossChapterWikilinks rewrites to EPUB section links and reports unresolved', () => {
    const map = new Map([['chapter-two', 'sec-002.xhtml']]);
    const res = resolveCrossChapterWikilinks(
      'See [[chapter-two#Details|details]] and [[missing-note]].',
      map,
      'epub',
    );
    expect(res.markdown).toContain('[details](sec-002.xhtml#details)');
    expect(res.markdown).toContain('missing-note');
    expect(res.unresolved).toEqual(['missing-note']);
  });

  test('htmlToStrictXhtml closes void tags, adds MathML xmlns, and strips scripts', () => {
    const raw = '<p>Hi<br>world</p><img src="a.png" alt="x"><math><mi>x</mi></math><script>alert(1)</script><hr>';
    const { xhtml, hasMathml, hasSvg } = htmlToStrictXhtml(raw);
    expect(hasMathml).toBe(true);
    expect(hasSvg).toBe(false);
    expect(xhtml).toContain('<br/>');
    expect(xhtml).toContain('<hr/>');
    expect(xhtml).toContain('<img src="a.png" alt="x"/>');
    expect(xhtml).toContain('xmlns="http://www.w3.org/1998/Math/MathML"');
    expect(xhtml).not.toContain('<script');
  });

  test('htmlToStrictXhtml strips # heading anchors and preview-only chrome', () => {
    const raw = '<h1 id="intro" class="markedit-preview-heading"><a class="markedit-preview-anchor" href="#intro" aria-hidden="true">#</a>Intro</h1><h2 id="sub"><a class="header-anchor" href="#sub">#</a>Sub<button>Copy</button></h2>';
    const { xhtml } = htmlToStrictXhtml(raw);
    expect(xhtml).toContain('>Intro</h1>');
    expect(xhtml).toContain('>Sub</h2>');
    expect(xhtml).not.toContain('>#</a>');
    expect(xhtml).not.toContain('markedit-preview-anchor');
    expect(xhtml).not.toContain('<button');
  });

  test('runCompilePipeline embeds coverOverride even without a workspace folder', async () => {
    const config = createDefaultCompileConfig('Solo Book', [], '/tmp/solo.md');
    const captured: { payload: EpubPackagePayload | null } = { payload: null };
    const coverAsset = {
      id: 'cover-image',
      fileName: 'images/cover.jpg',
      mimeType: 'image/jpeg',
      base64Data: 'AAAA',
      isCover: true,
    };
    const res = await runCompilePipeline(config.profiles[0], {
      folderPath: null,
      coverOverride: coverAsset,
      invokeOverride: async (cmd, args) => {
        if (cmd === 'compile_package_epub') {
          captured.payload = args?.payload as EpubPackagePayload;
          return { ok: true, outputPath: '/tmp/solo.epub', byteSize: 512, warnings: [] };
        }
        return {};
      },
      renderHtmlOverride: async () => '<h1><a class="markedit-preview-anchor" href="#s">#</a>Solo</h1>',
    });
    expect(res.ok).toBe(true);
    expect(captured.payload?.cover?.fileName).toBe('images/cover.jpg');
    expect(captured.payload?.includeCoverPage).toBe(true);
    expect(captured.payload?.sections[0].xhtmlBody).toContain('>Solo</h1>');
    expect(captured.payload?.sections[0].xhtmlBody).not.toContain('markedit-preview-anchor');
  });

  test('supports EPUB 2 format naming, XHTML 1.1 downgrade, and payload version', async () => {
    expect(sanitizeOutputFileName('My Guide', 'epub2')).toBe('My-Guide.epub');
    const downgraded = htmlToStrictXhtml(
      '<section data-line="1" aria-label="sec"><figure><img src="a.png" alt="x"><figcaption>Cap</figcaption></figure><mark>hi</mark></section>',
      { epubVersion: '2' },
    );
    expect(downgraded.xhtml).not.toContain('<section');
    expect(downgraded.xhtml).not.toContain('<figure');
    expect(downgraded.xhtml).not.toContain('<figcaption');
    expect(downgraded.xhtml).not.toContain('<mark');
    expect(downgraded.xhtml).not.toContain('data-line');
    expect(downgraded.xhtml).not.toContain('aria-label');
    expect(downgraded.xhtml).toContain('class="sm-figcaption"');
    expect(downgraded.xhtml).toContain('class="sm-mark"');

    const config = createDefaultCompileConfig('Legacy Book', ['ch1.md']);
    config.profiles[0].format = 'epub2';
    const captured: { payload: EpubPackagePayload | null } = { payload: null };
    const res = await runCompilePipeline(config.profiles[0], {
      folderPath: '/book',
      invokeOverride: async (cmd, args) => {
        if (cmd === 'compile_read_sources') {
          return { files: { 'ch1.md': '# One\n\nBody' }, missing: [] };
        }
        if (cmd === 'compile_package_epub') {
          captured.payload = args?.payload as EpubPackagePayload;
          return { ok: true, outputPath: '/tmp/legacy.epub', byteSize: 400, warnings: [] };
        }
        return {};
      },
      renderHtmlOverride: async () => '<section><h1>One</h1></section>',
    });
    expect(res.ok).toBe(true);
    expect(captured.payload?.epubVersion).toBe('2');
    expect(captured.payload?.sections[0].xhtmlBody).not.toContain('<section');
  });

  test('buildCompileCss avoids hardcoded light background on body and keeps Korean word-break', () => {
    const css = buildCompileCss('technical', { language: 'ko' });
    expect(css).toContain('word-break: keep-all');
    expect(css).not.toMatch(/body\s*\{[^}]*background\s*:\s*#fff/i);
  });

  test('runCompileDiagnostics detects missing cover, missing image, and unresolved wikilink', () => {
    const config = createDefaultCompileConfig('Guide', ['ch1.md']);
    const profile = config.profiles[0];
    profile.metadata.coverImage = 'assets/missing-cover.png';
    const sources = new Map([
      ['ch1.md', '# Ch 1\n\n![pic](assets/missing.png)\n\n[[unknown]]\n'],
    ]);
    const assets = new Set<string>();
    const diags = runCompileDiagnostics(profile, sources, assets);
    const codes = diags.map(d => d.code);
    expect(codes).toContain('missing-cover');
    expect(codes).toContain('missing-image');
    expect(codes).toContain('unresolved-wikilink');
  });

  test('buildTocPreview calculates chapter counts and word totals', () => {
    const config = createDefaultCompileConfig('Guide', ['ch1.md', 'ch2.md']);
    const sources = new Map([
      ['ch1.md', '# Intro\none two three'],
      ['ch2.md', '# End\nfour five'],
    ]);
    const preview = buildTocPreview(config.profiles[0], sources);
    expect(preview.chapterCount).toBe(2);
    expect(preview.entries[0].title).toBe('제1장. Intro');
    expect(preview.entries[1].title).toBe('제2장. End');
    expect(preview.totalWords).toBeGreaterThan(4);
  });

  test('extracts nested multi-level H1-H3 TOC and assigns unique heading IDs', async () => {
    const md = '# Chapter One\n\n## Section A\n\n### Sub A1\n\n## Section B\n\n```sh\n# not a heading\n```\n';
    expect(extractMarkdownHeadings(md, 3)).toEqual([
      { level: 1, text: 'Chapter One' },
      { level: 2, text: 'Section A' },
      { level: 3, text: 'Sub A1' },
      { level: 2, text: 'Section B' },
    ]);

    const { xhtml, headings } = htmlToStrictXhtml(
      '<h1><a class="markedit-preview-anchor" href="#ch">#</a>Chapter One</h1><h2>Section A</h2><h3>Sub A1</h3><h2>Section A</h2>',
      { sectionId: 'sec-001', usedIds: new Set<string>() },
    );
    expect(headings.length).toBe(4);
    expect(headings[1].id).not.toBe(headings[3].id);
    expect(xhtml).toContain(`id="${headings[1].id}"`);
    expect(xhtml).toContain(`id="${headings[3].id}"`);

    const nested3 = buildNestedNavItems(headings, 'sec-001.xhtml', 3, 'Fallback', 'sec-001', 'epub');
    expect(nested3.length).toBe(1);
    expect(nested3[0].children.length).toBe(2);
    expect(nested3[0].children[0].children[0].title).toBe('Sub A1');
    expect(nested3[0].children[0].children[0].href).toBe(`sec-001.xhtml#${headings[2].id}`);

    const nested1 = buildNestedNavItems(headings, 'sec-001.xhtml', 1, 'Fallback', 'sec-001', 'epub');
    expect(nested1[0].children.length).toBe(0);

    const cfg = createDefaultCompileConfig('Guide', ['ch1.md']);
    const preview = buildTocPreview(cfg.profiles[0], new Map([['ch1.md', md]]));
    expect(preview.entries.map(e => e.title)).toEqual([
      '제1장. Chapter One',
      'Section A',
      'Sub A1',
      'Section B',
    ]);
  });

  test('runCompilePipeline produces valid EpubPackagePayload for host packager', async () => {
    const config = createDefaultCompileConfig('Test Book', ['ch1.md']);
    const captured: { payload: EpubPackagePayload | null } = { payload: null };
    const res = await runCompilePipeline(config.profiles[0], {
      folderPath: '/book',
      invokeOverride: async (cmd, args) => {
        if (cmd === 'compile_read_sources') {
          return { files: { 'ch1.md': '# Hello\n\nBody text.' }, missing: [] };
        }
        if (cmd === 'compile_package_epub') {
          captured.payload = args?.payload as EpubPackagePayload;
          return { ok: true, outputPath: '/tmp/test.epub', byteSize: 1234, warnings: [] };
        }
        return {};
      },
      renderHtmlOverride: async md => `<h1>제1장. Hello</h1><p>${md.length} chars</p>`,
    });
    expect(res.ok).toBe(true);
    expect(res.outputPath).toBe('/tmp/test.epub');
    expect(captured.payload?.sections.length).toBe(1);
    expect(captured.payload?.navItems[0].title).toBe('제1장. Hello');
  });

  test('format default profile names and PDF header/footer/watermark options work', () => {
    expect(defaultProfileNameForFormat('pdf')).toBe('PDF 문서');
    expect(defaultProfileNameForFormat('epub')).toBe('EPUB 3 전자책');
    expect(defaultProfileNameForFormat('epub2')).toBe('EPUB 2 전자책');
    expect(defaultProfileNameForFormat('kepub')).toBe('KEPUB (Kobo) 전자책');
    expect(defaultProfileNameForFormat('fb2')).toBe('FB2 전자책');
    expect(defaultProfileNameForFormat('mobi')).toBe('MOBI 전자책');
    expect(isDefaultProfileName('EPUB 3 전자책')).toBe(true);
    expect(isDefaultProfileName('Profile 2')).toBe(true);
    expect(isDefaultProfileName('나의 출판 프로파일')).toBe(false);
    expect(sanitizeOutputFileName('My Book', 'epub2')).toBe('My-Book.epub');
    expect(sanitizeOutputFileName('My Book', 'kepub')).toBe('My-Book.kepub.epub');
    expect(sanitizeOutputFileName('My Book', 'fb2')).toBe('My-Book.fb2');
    expect(sanitizeOutputFileName('My Book', 'mobi')).toBe('My-Book.mobi');
    expect(typeof buildActiveDocumentPrintHtml).toBe('function');
  });

  test('instrumentXhtmlForKepub wraps block text in koboSpan while skipping code/svg', () => {
    const input = '<h1>Title</h1><p>Hello <strong>world</strong>!</p><pre><code>const x = 1;</code></pre><svg><text>keep</text></svg><br/>';
    const out = instrumentXhtmlForKepub(input);
    expect(out).toContain('class="koboSpan"');
    expect(out).toContain('id="kobo.1.1"');
    expect(out).toContain('id="kobo.2.1"');
    expect(out).toContain('const x = 1;');
    expect(out).not.toMatch(/<code[^>]*>[\s\S]*koboSpan[\s\S]*<\/code>/);
    expect(out).not.toMatch(/<svg[^>]*>[\s\S]*koboSpan[\s\S]*<\/svg>/);
    expect(out).toContain('<br />');
  });

  test('buildFb2Xml generates valid FictionBook 2.0 XML with cover and embedded binaries', () => {
    const cfg = createDefaultCompileConfig('한글 소설', ['ch1.md']);
    const profile = cfg.profiles[0];
    profile.format = 'fb2';
    profile.metadata.authors = ['홍 길동'];
    profile.metadata.description = '테스트 설명';
    profile.options.includeCoverPage = true;
    const cover = {
      id: 'cover-image',
      fileName: 'images/cover.png',
      mimeType: 'image/png',
      base64Data: 'iVBORw0KGgo=',
      isCover: true,
    };
    const img = {
      id: 'img-001',
      fileName: 'images/img-001.png',
      mimeType: 'image/png',
      base64Data: 'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
    };
    const xml = buildFb2Xml(
      profile,
      [],
      [
        {
          id: 'sec-001',
          fileName: 'sec-001.xhtml',
          title: '제1장',
          xhtmlBody: '<h1>제1장</h1><p>본문 <strong>강조</strong></p><p><img src="images/img-001.png" alt="그림"/></p>',
          hasMathml: false,
          hasSvg: false,
          linear: true,
        },
      ],
      [img],
      cover,
    );
    expect(xml).toContain('<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"');
    expect(xml).toContain('<book-title>한글 소설</book-title>');
    expect(xml).toContain('<coverpage><image l:href="#cover-image"/></coverpage>');
    expect(xml).toContain('<section id="sec-001">');
    expect(xml).toContain('<image l:href="#img-001"/>');
    expect(xml).toContain('<binary id="cover-image" content-type="image/png">');
    expect(xml).toContain('<binary id="img-001" content-type="image/png">');
  });

  test('buildMobiBytes generates valid PalmDB/MOBI6 UTF-8 binary with EXTH, cover, TOC filepos, and safe Korean splitting', () => {
    const cfg = createDefaultCompileConfig('한글 전자책', ['ch1.md']);
    const profile = cfg.profiles[0];
    profile.format = 'mobi';
    profile.metadata.language = 'ko';
    profile.metadata.authors = ['김작가'];
    profile.options.includeCoverPage = true;
    profile.options.includeTocPage = true;
    const cover = {
      id: 'cover-image',
      fileName: 'images/cover.png',
      mimeType: 'image/png',
      base64Data: 'iVBORw0KGgo=',
      isCover: true,
    };
    const longKorean = '가나다라마바사아자차카타파하'.repeat(450); // > 4096 UTF-8 bytes
    const bytes = buildMobiBytes(
      profile,
      [{ id: 'nav-1', title: '제1장', href: 'sec-001.xhtml', level: 1, children: [] }],
      [
        {
          id: 'sec-001',
          fileName: 'sec-001.xhtml',
          title: '제1장',
          xhtmlBody: `<h1>제1장</h1><p>${longKorean}</p>`,
          hasMathml: false,
          hasSvg: false,
          linear: true,
        },
      ],
      [],
      cover,
    );
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const ascii = (start: number, len: number) => String.fromCharCode(...bytes.slice(start, start + len));
    expect(ascii(60, 8)).toBe('BOOKMOBI');

    const numRecords = view.getUint16(76, false);
    expect(numRecords).toBeGreaterThanOrEqual(6);
    const rec0Offset = view.getUint32(78, false);
    expect(ascii(rec0Offset + 16, 4)).toBe('MOBI');
    expect(view.getUint32(rec0Offset + 28, false)).toBe(65001); // UTF-8
    expect(ascii(rec0Offset + 16 + 232, 4)).toBe('EXTH');

    const textRecordCount = view.getUint16(rec0Offset + 8, false);
    expect(textRecordCount).toBeGreaterThan(1);
    const decoder = new NodeTextDecoder('utf-8', { fatal: true });
    let combinedHtml = '';
    for (let r = 1; r <= textRecordCount; r += 1) {
      const start = view.getUint32(78 + r * 8, false);
      const end = view.getUint32(78 + (r + 1) * 8, false);
      const chunk = bytes.slice(start, end);
      expect(chunk.length).toBeLessThanOrEqual(4096);
      combinedHtml += decoder.decode(chunk);
    }
    const fileposMatch = combinedHtml.match(/filepos="(\d{10})"/);
    expect(fileposMatch).not.toBeNull();
    const pos = Number(fileposMatch?.[1] ?? '0');
    const htmlBytes = new NodeTextEncoder().encode(combinedHtml);
    const targetSnippet = new NodeTextDecoder().decode(htmlBytes.slice(pos, pos + 20));
    expect(targetSnippet).toContain('<a id="sec-001"></a>');
    expect(uint8ArrayToBase64(bytes.slice(0, 8)).length).toBeGreaterThan(0);
  });

  test('runCompilePipeline dispatches kepub, fb2, and mobi to host packagers', async () => {
    const called: { cmd: string; args?: Record<string, unknown> }[] = [];
    const runFor = async (format: 'kepub' | 'fb2' | 'mobi') => {
      const cfg = createDefaultCompileConfig('Multi Format', ['ch1.md']);
      const profile = cfg.profiles[0];
      profile.format = format;
      profile.outputFileName = sanitizeOutputFileName('Multi Format', format);
      return runCompilePipeline(profile, {
        folderPath: '/book',
        invokeOverride: async (cmd, args) => {
          called.push({ cmd, args });
          if (cmd === 'compile_read_sources') {
            return { files: { 'ch1.md': '# Ch 1\n\nParagraph text.' }, missing: [] };
          }
          return { ok: true, outputPath: `/tmp/out-${format}`, byteSize: 100, warnings: [] };
        },
        renderHtmlOverride: async () => '<h1>Ch 1</h1><p>Paragraph text.</p>',
      });
    };

    const rKepub = await runFor('kepub');
    const rFb2 = await runFor('fb2');
    const rMobi = await runFor('mobi');
    expect(rKepub.ok).toBe(true);
    expect(rFb2.ok).toBe(true);
    expect(rMobi.ok).toBe(true);

    const epubCall = called.find(c => c.cmd === 'compile_package_epub');
    expect((epubCall?.args?.payload as EpubPackagePayload | undefined)?.sections[0].xhtmlBody).toContain('koboSpan');
    expect((epubCall?.args?.payload as EpubPackagePayload | undefined)?.suggestedFileName).toBe('Multi-Format.kepub.epub');

    const fb2Call = called.find(c => c.cmd === 'compile_package_fb2');
    expect(String(fb2Call?.args?.xml ?? '')).toContain('<FictionBook');
    expect(fb2Call?.args?.suggestedFileName).toBe('Multi-Format.fb2');

    const mobiCall = called.find(c => c.cmd === 'compile_package_mobi');
    expect(String(mobiCall?.args?.base64Data ?? '').length).toBeGreaterThan(100);
    expect(mobiCall?.args?.suggestedFileName).toBe('Multi-Format.mobi');
  });

  test('classifies numbered front/back matter files properly', () => {
    const config = createDefaultCompileConfig('LIN Book', [
      'KR/00_preface.md',
      'KR/01_overview.md',
      'KR/19_appendix.md',
    ]);
    const profile = config.profiles[0];
    expect(profile.frontMatter.map(i => i.path)).toEqual(['KR/00_preface.md']);
    expect(profile.frontMatter[0].sectionType).toBe('front-matter');
    expect(profile.body.map(i => i.path)).toEqual(['KR/01_overview.md']);
    expect(profile.body[0].sectionType).toBe('chapter');
    expect(profile.backMatter.map(i => i.path)).toEqual(['KR/19_appendix.md']);
    expect(profile.backMatter[0].sectionType).toBe('appendix');
  });

  test('formatNumberingPattern avoids double-prefixing existing structural titles', () => {
    expect(formatNumberingPattern('제{n}장. {title}', 2, '1장. LIN의 탄생 배경과 위치')).toBe('1장. LIN의 탄생 배경과 위치');
    expect(formatNumberingPattern('제{n}장. {title}', 1, '머리말. 이 책의 구성')).toBe('머리말. 이 책의 구성');
    expect(formatNumberingPattern('제{n}장. {title}', 20, '부록. 용어 대응')).toBe('부록. 용어 대응');
    expect(formatNumberingPattern('제{n}장. {title}', 2, 'Chapter 2. Basics')).toBe('Chapter 2. Basics');
    expect(formatNumberingPattern('제{n}장. {title}', 3, '도입')).toBe('제3장. 도입');
    expect(formatNumberingPattern('Chapter {n}. {title}', 1, 'Setup')).toBe('Chapter 1. Setup');
  });

  test('htmlToStrictXhtml strips data-line, non-ASCII classes, and unwraps empty spans', () => {
    const raw = '<div class="markedit-preview-alert is-note" data-line="12"><pre><code><span class="\u037c17">void</span> <span class="\u037c18 kept">fn</span>()</code></pre></div>';
    const { xhtml } = htmlToStrictXhtml(raw);
    expect(xhtml).not.toContain('data-line');
    expect(xhtml).not.toContain('\u037c17');
    expect(xhtml).not.toContain('\u037c18');
    expect(xhtml).toContain('<code>void <span class="kept">fn</span>()</code>');
    expect(xhtml).toContain('class="markedit-preview-alert is-note"');
  });

  test('buildCompileCss styles callouts, code lang badge, TOC reset, MathML, and safe pagination', () => {
    const css = buildCompileCss('technical', { language: 'ko' });
    expect(css).toContain('.markedit-preview-alert');
    expect(css).toContain('.markedit-preview-code-lang');
    expect(css).toContain('nav#toc ol');
    expect(css).toContain('math[display="block"]');
    expect(css).toMatch(/tr\s*\{[^}]*break-inside:\s*avoid/);
    expect(css).not.toMatch(/table\s*\{[^}]*break-inside:\s*avoid/);
    expect(css).not.toMatch(/\bpre\s*\{[^}]*break-inside:\s*avoid/);
  });
});
