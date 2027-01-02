import { describe, expect, test } from '@jest/globals';
import {
  buildColophonHtml,
  buildDedicationHtml,
  createDefaultCompileConfig,
  extractBookMetadataFromFrontmatter,
  htmlToStrictXhtml,
  runCompilePipeline,
  runEpubPreflight,
  syncMetadataFromFrontmatter,
  transformRubySyntax,
  type EpubPackagePayload,
} from '../src/chrome/compileEngine';
import { createCompileModal } from '../src/chrome/compileModal';
import {
  COVER_PRESETS,
  generateBookCoverSvg,
  rasterizeCoverSvgToAsset,
  wrapCoverTitleLines,
} from '../src/chrome/epubCoverStudio';
import { getActiveMarkdownRenderer } from '../src/modules/markdown-renderer';

describe('EPUB Phase 2 Completion Bundle', () => {
  test('Mini Cover Studio generates valid 1600x2560 XML SVG across all 8 presets and wraps CJK/Latin titles', async () => {
    expect(COVER_PRESETS).toHaveLength(8);
    const wrappedKo = wrapCoverTitleLines('아주 긴 한국어 전자책 제목이 자동으로 깔끔하게 줄바꿈되는지 검증합니다', 12, 4);
    expect(wrappedKo.length).toBeGreaterThan(1);
    expect(wrappedKo.length).toBeLessThanOrEqual(4);

    const wrappedEn = wrapCoverTitleLines('A Comprehensive Guide to Building Modern EPUB 3.3 Books', 14, 4);
    expect(wrappedEn.length).toBeGreaterThan(1);
    expect(wrappedEn.length).toBeLessThanOrEqual(4);

    const parser = new DOMParser();
    for (const preset of COVER_PRESETS) {
      const svg = generateBookCoverSvg(
        {
          title: 'Rock & Roll <Edition>',
          subtitle: 'Subtitle "Test"',
          authors: ['홍길동', 'Jane Doe'],
          publisher: 'SuperMark Press',
          seriesName: 'Craft Series',
          seriesPosition: 3,
        },
        preset.id,
      );
      expect(svg).toContain('viewBox="0 0 1600 2560"');
      expect(svg).toContain('width="1600"');
      expect(svg).toContain('height="2560"');
      expect(svg).toContain('Rock &amp; Roll &lt;Edition&gt;');
      expect(svg).toContain('CRAFT SERIES · VOL. 3');
      expect(svg).toContain('SuperMark Press');
      const doc = parser.parseFromString(svg, 'image/svg+xml');
      expect(doc.querySelector('parsererror')).toBeNull();
    }

    const svg = generateBookCoverSvg(
      {
        title: 'Fallback Cover',
        subtitle: '',
        authors: ['Author'],
        publisher: '',
      },
      'obsidian-tech',
    );
    const asset = await rasterizeCoverSvgToAsset(svg, 'Fallback Cover');
    expect(asset.isCover).toBe(true);
    expect(['image/svg+xml', 'image/png']).toContain(asset.mimeType);
    expect(asset.base64Data.length).toBeGreaterThan(20);
  });

  test('transformRubySyntax and SuperSet renderer convert {base|reading} while ignoring code, math, and attributes', () => {
    const md = [
      '일본어 {漢字|かんじ} 및 한국어 {한글|韓글} 루비 테스트.',
      '인라인 코드 `{코드|code}` 와 수식 $a|b$ 그리고 `{#my-id .cls}` 속성은 유지.',
      '```txt',
      '{펜스|fence}',
      '```',
      '[표시]{#sec .lead}',
    ].join('\n');

    const transformed = transformRubySyntax(md);
    expect(transformed).toContain('<ruby>漢字<rp>(</rp><rt>かんじ</rt><rp>)</rp></ruby>');
    expect(transformed).toContain('<ruby>한글<rp>(</rp><rt>韓글</rt><rp>)</rp></ruby>');
    expect(transformed).toContain('`{코드|code}`');
    expect(transformed).toContain('$a|b$');
    expect(transformed).toContain('{펜스|fence}');
    expect(transformed).toContain('[표시]{#sec .lead}');

    const renderer = getActiveMarkdownRenderer();
    const html = renderer.render('본문 {東京|とうきょう} 테스트');
    expect(html).toContain('<ruby>東京<rp>(</rp><rt>とうきょう</rt><rp>)</rp></ruby>');
  });

  test('YAML frontmatter metadata extraction and sync parse inline/block arrays and respect overwrite flag', () => {
    const fmMd = [
      '---',
      'title: "슈퍼마크 전자책"',
      'subtitle: "2차 완성 가이드"',
      'authors:',
      '  - 홍길동',
      '  - 김철수',
      'tags: [EPUB, CJK, 출판]',
      'series: "SuperMark Collection"',
      'volume: 2',
      'isbn: "978-0-306-40615-7"',
      'lang: ko',
      'cover: assets/cover.jpg',
      '---',
      '',
      '# 본문 시작',
    ].join('\n');

    const extracted = extractBookMetadataFromFrontmatter(fmMd);
    expect(extracted.title).toBe('슈퍼마크 전자책');
    expect(extracted.subtitle).toBe('2차 완성 가이드');
    expect(extracted.authors).toEqual(['홍길동', '김철수']);
    expect(extracted.subjects).toEqual(['EPUB', 'CJK', '출판']);
    expect(extracted.seriesName).toBe('SuperMark Collection');
    expect(extracted.seriesPosition).toBe(2);
    expect(extracted.identifier).toBe('978-0-306-40615-7');
    expect(extracted.language).toBe('ko');
    expect(extracted.coverImage).toBe('assets/cover.jpg');

    const cfg = createDefaultCompileConfig('Old Title', ['01.md']);
    const profile = cfg.profiles[0];
    profile.metadata.title = 'Keep Title';
    profile.metadata.authors = [];
    const sourceMap = new Map<string, string>([['01.md', fmMd]]);

    const nonDestructive = syncMetadataFromFrontmatter(profile, sourceMap, false);
    expect(nonDestructive.updatedFields).toContain('authors');
    expect(profile.metadata.title).toBe('Keep Title');
    expect(profile.metadata.authors).toEqual(['홍길동', '김철수']);

    const overwrite = syncMetadataFromFrontmatter(profile, sourceMap, true);
    expect(overwrite.updatedFields).toContain('title');
    expect(profile.metadata.title).toBe('슈퍼마크 전자책');
  });

  test('runCompilePipeline consolidates bibliography, extracts LOI/LOT, adds dedication/colophon, and emits vertical-rl CSS', async () => {
    const cfg = createDefaultCompileConfig('Vertical Book', ['ch1.md', 'ch2.md']);
    const profile = cfg.profiles[0];
    profile.metadata.language = 'ko';
    profile.metadata.authors = ['홍길동'];
    profile.metadata.publisher = 'SuperMark 출판사';
    profile.options.writingMode = 'vertical-rl';
    profile.options.includeBibliography = true;
    profile.options.includeLoiLot = true;
    profile.options.autoGenerateColophon = true;
    profile.options.dedicationText = '독자들에게 바칩니다.';
    profile.options.epigraphText = '좋은 책은 좋은 도구에서 시작된다.';
    profile.options.epigraphAttribution = '저자';

    let capturedPayload: EpubPackagePayload | null = null;
    let citationsLoaded = false;

    const invokeMock = async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'workspace_citations') {
        citationsLoaded = true;
        return {
          entries: [
            {
              key: 'knuth1984',
              title: 'The TeXbook',
              authors: 'Donald E. Knuth',
              year: '1984',
              venue: 'Addison-Wesley',
              entryType: 'book',
              sourcePath: '/mock/refs.bib',
            },
          ],
        };
      }
      if (cmd === 'compile_read_sources') {
        return {
          files: {
            'ch1.md': '# 1장\n\n{漢字|かんじ} 인용 [@knuth1984].',
            'ch2.md': '# 2장\n\n재인용 [@knuth1984].',
          },
          missing: [],
        };
      }
      if (cmd === 'compile_package_epub') {
        capturedPayload = args?.payload as EpubPackagePayload;
        return {
          ok: true,
          outputPath: '/tmp/vertical.epub',
          byteSize: 8192,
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
      renderHtmlOverride: async (md: string) => {
        if (md.includes('1장')) {
          return '<h1>1장</h1><p>본문 <ruby>漢字<rp>(</rp><rt>かんじ</rt><rp>)</rp></ruby> <a href="#bib-knuth1984">Knuth, 1984</a></p><figure><img src="fig.png" alt="Architecture"/><figcaption>그림 1: 아키텍처</figcaption></figure><table><caption>표 1: 비교</caption><tr><th>항목</th></tr></table><section class="msm-bibliography"><ol><li id="bib-knuth1984">Knuth (1984). The TeXbook.</li></ol></section>';
        }
        return '<h1>2장</h1><p>재인용 <a href="#bib-knuth1984">Knuth, 1984</a></p><section class="msm-bibliography"><ol><li id="bib-knuth1984">Knuth (1984). The TeXbook.</li></ol></section>';
      },
    });

    expect(result.ok).toBe(true);
    expect(citationsLoaded).toBe(true);
    const payload = capturedPayload as unknown as EpubPackagePayload;
    expect(payload.writingMode).toBe('vertical-rl');
    expect(payload.css).toContain('writing-mode: vertical-rl');
    expect(payload.css).toContain('text-combine-upright');

    // dedication + ch1 + ch2 + bibliography + colophon
    expect(payload.sections.map(s => s.fileName)).toEqual([
      'dedication.xhtml',
      'sec-001.xhtml',
      'sec-002.xhtml',
      'bibliography.xhtml',
      'colophon.xhtml',
    ]);
    expect(payload.sections[0].epubType).toBe('dedication');
    expect(payload.sections[0].xhtmlBody).toContain('독자들에게 바칩니다.');
    expect(payload.sections[1].xhtmlBody).toContain('href="bibliography.xhtml#bib-knuth1984"');
    expect(payload.sections[1].xhtmlBody).toContain('role="doc-biblioref"');
    expect(payload.sections[1].xhtmlBody).not.toContain('msm-bibliography');

    // Deduplicated single bibliography entry across 2 chapters
    const bibMatches = payload.sections[3].xhtmlBody.match(/id="bib-knuth1984"/g) ?? [];
    expect(bibMatches).toHaveLength(1);
    expect(payload.sections[3].epubType).toBe('bibliography');
    expect(payload.sections[4].epubType).toBe('colophon');
    expect(payload.sections[4].xhtmlBody).toContain('SuperMark 출판사');

    // LOI / LOT extracted cleanly
    expect(payload.loiItems).toHaveLength(1);
    expect(payload.loiItems?.[0].title).toBe('그림 1: 아키텍처');
    expect(payload.lotItems).toHaveLength(1);
    expect(payload.lotItems?.[0].title).toBe('표 1: 비교');

    // Verify disabled bibliography strips #bib- hrefs cleanly
    const stripped = htmlToStrictXhtml(
      '<p><a href="#bib-knuth1984">Knuth</a></p><section class="msm-bibliography"><ol><li id="bib-knuth1984">Ref</li></ol></section>',
      { epubVersion: '3', sectionId: 'sec-x', includeBibliography: false },
    );
    expect(stripped.bibliographyItems).toHaveLength(0);
    expect(stripped.xhtml).not.toContain('#bib-knuth1984');
    expect(stripped.xhtml).toContain('Knuth');

    // Verify helpers directly
    expect(buildColophonHtml(profile.metadata)).toContain('판권지');
    expect(buildDedicationHtml('For all readers', 'Quote', 'Someone')).toContain('sm-epigraph');
  });

  test('runEpubPreflight warns on vertical-rl in EPUB 2 and passes in EPUB 3', () => {
    const cfg = createDefaultCompileConfig('Compat Test', ['ch1.md']);
    const profile = cfg.profiles[0];
    profile.options.writingMode = 'vertical-rl';
    const sources = new Map<string, string>([['ch1.md', '# 제목\n\n본문']]);

    const epub3Report = runEpubPreflight(profile, sources);
    expect(epub3Report.items.some(i => i.code === 'cjk-vertical-rl' && i.severity === 'pass')).toBe(true);

    profile.format = 'epub2';
    const epub2Report = runEpubPreflight(profile, sources);
    expect(epub2Report.items.some(i => i.code === 'epub2-vertical-compat' && i.severity === 'warning')).toBe(true);
  });

  test('createCompileModal unifies Output Format and Store Target into one grouped selector and widens right pane', () => {
    const modal = createCompileModal({ onClose: () => undefined, initialFolderPath: '/mock-ui' });
    document.body.appendChild(modal.element);

    const unifiedSelect = modal.element.querySelector<HTMLSelectElement>('select[data-role="output-target"]');
    expect(unifiedSelect).not.toBeNull();
    const optGroups = Array.from(unifiedSelect?.querySelectorAll('optgroup') ?? []);
    expect(optGroups).toHaveLength(3);

    // Ensure there is NO separate duplicate "Store Target Preset" label/select anymore
    expect(modal.element.textContent).not.toContain('Store Target Preset');

    const selectValue = (next: string) => {
      if (unifiedSelect === null) return;
      unifiedSelect.value = next;
      unifiedSelect.dispatchEvent(new Event('change'));
    };

    // Switch to Apple Books (EPUB 3 + SVG)
    selectValue('epub:apple-books');
    const appleSpec = modal.element.querySelector('.sm-target-spec-card')?.textContent ?? '';
    expect(appleSpec).toContain('EPUB 3.3');
    expect(appleSpec).toContain('SVG');
    expect(appleSpec).toContain('2048px');

    // Switch to Kobo (KEPUB + koboSpan)
    selectValue('kepub:kobo');
    const koboSpec = modal.element.querySelector('.sm-target-spec-card')?.textContent ?? '';
    expect(koboSpec).toContain('KEPUB');
    expect(koboSpec).toContain('koboSpan');

    // Switch to EPUB 2 legacy
    selectValue('epub2:legacy');
    const epub2Spec = modal.element.querySelector('.sm-target-spec-card')?.textContent ?? '';
    expect(epub2Spec).toContain('EPUB 2.0');
    expect(epub2Spec).toContain('XHTML 1.1');

    // Switch to PDF: spec card should disappear
    selectValue('pdf');
    expect(modal.element.querySelector('.sm-target-spec-card')).toBeNull();

    // Right pane CSS allocates >= 430px on desktop
    const styleText = document.getElementById('markedit-compile-modal-styles')?.textContent ?? '';
    expect(styleText).toContain('minmax(430px, 480px)');

    modal.close();
  });
});
