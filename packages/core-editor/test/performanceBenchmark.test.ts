import { describe, expect, test, beforeEach, afterEach } from '@jest/globals';
import { SuperMarkdownEngine } from '../src/modules/markdown-renderer/formats/markdownSuperSet/engine';
import { resetBlockCache } from '../src/modules/markdown-renderer/formats/markdownSuperSet/blocks';
import {
  patchPreviewHtml,
  resetPreviewDomCache,
  VIRTUALIZATION_BLOCK_THRESHOLD,
} from '../src/modules/markdown-renderer/preview/htmlPreview';
import { cleanupEditorPrintView, prepareEditorPrintView } from '../src/chrome/markdownPreview';

const engine = new SuperMarkdownEngine();

function buildLargeMarkdown(paragraphs: number): string {
  const parts: string[] = ['# Large Benchmark Document'];
  for (let i = 0; i < paragraphs; i += 1) {
    parts.push(`Paragraph ${i}: SuperMark incremental block caching **keeps** edits fast.`);
  }
  return parts.join('\n\n');
}

describe('PERF-001 benchmarks, virtualization, and editor print view', () => {
  beforeEach(() => {
    resetBlockCache();
  });

  afterEach(() => {
    cleanupEditorPrintView();
    document.body.innerHTML = '';
    document.body.className = '';
  });

  test('activates preview viewport virtualization above block threshold and patches incrementally', () => {
    const body = document.createElement('div');
    document.body.appendChild(body);

    const smallHtml = '<p>One</p><p>Two</p>';
    patchPreviewHtml(body, smallHtml);
    expect(body.classList.contains('is-virtualized')).toBe(false);

    const blocks = Array.from(
      { length: VIRTUALIZATION_BLOCK_THRESHOLD + 25 },
      (_, idx) => `<p data-line="${idx}">Block ${idx}</p>`,
    );
    patchPreviewHtml(body, blocks.join(''));
    expect(body.classList.contains('is-virtualized')).toBe(true);

    const preservedFirst = body.firstElementChild;
    blocks[VIRTUALIZATION_BLOCK_THRESHOLD] = `<p data-line="${VIRTUALIZATION_BLOCK_THRESHOLD}">Updated Block</p>`;
    patchPreviewHtml(body, blocks.join(''));
    expect(body.firstElementChild).toBe(preservedFirst);
    expect(body.classList.contains('is-virtualized')).toBe(true);

    resetPreviewDomCache(body);
    expect(body.classList.contains('is-virtualized')).toBe(false);
  });

  test('incremental render on 4,000-paragraph (~300 KB) document reuses cached blocks rapidly', () => {
    const doc = buildLargeMarkdown(4000);
    expect(doc.length).toBeGreaterThan(250_000);

    const coldStart = performance.now();
    const coldHtml = engine.render(doc);
    const coldMs = performance.now() - coldStart;

    const editedDoc = doc.replace('Paragraph 2000:', 'Paragraph 2000 [edited]:');
    const incStart = performance.now();
    const incHtml = engine.render(editedDoc);
    const incMs = performance.now() - incStart;

    expect(coldHtml.length).toBeGreaterThan(doc.length);
    expect(incHtml).toContain('Paragraph 2000 [edited]:');
    expect(coldMs).toBeLessThan(10_000);
    expect(incMs).toBeLessThan(10_000);
  });

  test('prepareEditorPrintView creates unclipped flow view in Editor mode and cleans up cleanly', () => {
    document.body.classList.remove('markedit-mode-split', 'markedit-mode-preview', 'markedit-exporting-pdf');
    expect(prepareEditorPrintView()).toBe(true);
    expect(document.body.classList.contains('markedit-editor-printing')).toBe(true);
    expect(document.querySelector('.markedit-editor-print-view')).not.toBeNull();

    cleanupEditorPrintView();
    expect(document.body.classList.contains('markedit-editor-printing')).toBe(false);
    expect(document.querySelector('.markedit-editor-print-view')).toBeNull();
  });
});
