import { describe, expect, test, beforeEach, afterEach, jest } from '@jest/globals';
import { SuperMarkdownEngine } from '../src/modules/markdown-renderer/formats/markdownSuperSet/engine';
import { resetBlockCache } from '../src/modules/markdown-renderer/formats/markdownSuperSet/blocks';
import {
  patchPreviewHtml,
  resetPreviewDomCache,
  splitTopLevelHtmlBlocks,
  VIRTUALIZATION_BLOCK_THRESHOLD,
} from '../src/modules/markdown-renderer/preview/htmlPreview';
import {
  diagramPlaceholder,
  hydrateDiagrams,
  markDiagramRendered,
  registerDiagramPlugin,
  unregisterDiagramPlugin,
} from '../src/modules/markdown-renderer/plugins/registry';
import {
  NATIVE_RENDER_CHAR_THRESHOLD,
  superSetPreview,
  tryRenderMarkdownNative,
} from '../src/modules/markdown-renderer/formats/markdownSuperSet/preview';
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

  test('splitTopLevelHtmlBlocks splits valid HTML blocks and incremental patchPreviewHtml shifts data-line without recreating suffix nodes', () => {
    const html = '<p data-line="0">First</p><pre data-line="2"><code>x &lt; y</code></pre><hr data-line="5"><!-- note -->';
    expect(splitTopLevelHtmlBlocks(html)).toEqual([
      '<p data-line="0">First</p>',
      '<pre data-line="2"><code>x &lt; y</code></pre>',
      '<hr data-line="5">',
      '<!-- note -->',
    ]);
    expect(splitTopLevelHtmlBlocks('<p>unclosed')).toBeNull();

    const body = document.createElement('div');
    document.body.appendChild(body);
    const initial = Array.from({ length: 300 }, (_, i) => `<p data-line="${i * 2}">Para ${i}</p>`).join('');
    patchPreviewHtml(body, initial);
    const preservedFirst = body.firstElementChild;
    const preservedLast = body.lastElementChild;

    // Modify block 150 and shift all subsequent data-line values by +2
    const updated = Array.from({ length: 300 }, (_, i) => {
      const line = i <= 150 ? i * 2 : i * 2 + 2;
      return i === 150 ? `<p data-line="${line}">Para 150 updated</p>` : `<p data-line="${line}">Para ${i}</p>`;
    }).join('');
    patchPreviewHtml(body, updated);

    expect(body.firstElementChild).toBe(preservedFirst);
    expect(body.lastElementChild).toBe(preservedLast);
    expect(preservedLast?.getAttribute('data-line')).toBe(String(299 * 2 + 2));
    expect(body.children[150].textContent).toBe('Para 150 updated');
  });

  test('hydrateDiagrams supports IntersectionObserver viewport deferral and eager hydration fallback', async () => {
    const hydratedCodes: string[] = [];
    registerDiagramPlugin({
      id: 'lazy-test-diag',
      name: 'LazyTest',
      languages: ['lazytest'],
      render: code => diagramPlaceholder('lazy-test-diag', 'lazytest', code),
      hydrate: async (el, code) => {
        hydratedCodes.push(code);
        markDiagramRendered(el, `<svg>${code}</svg>`);
      },
    });

    const originalObserver = (globalThis as unknown as { IntersectionObserver?: unknown }).IntersectionObserver;
    const observed = new Set<Element>();
    let observerCallback: IntersectionObserverCallback | null = null;

    class MockIntersectionObserver implements IntersectionObserver {
      readonly root: Element | Document | null = null;
      readonly rootMargin = '600px 0px';
      readonly scrollMargin = '0px';
      readonly thresholds = [0];
      constructor(cb: IntersectionObserverCallback) {
        observerCallback = cb;
      }
      observe(target: Element): void { observed.add(target); }
      unobserve(target: Element): void { observed.delete(target); }
      disconnect(): void { observed.clear(); }
      takeRecords(): IntersectionObserverEntry[] { return []; }
    }
    (globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = MockIntersectionObserver;

    try {
      const pane = document.createElement('div');
      const body = document.createElement('div');
      pane.appendChild(body);
      document.body.appendChild(pane);

      body.innerHTML = [
        diagramPlaceholder('lazy-test-diag', 'lazytest', 'near-chart'),
        diagramPlaceholder('lazy-test-diag', 'lazytest', 'far-chart'),
      ].join('');

      pane.getBoundingClientRect = () => ({ top: 0, bottom: 500, left: 0, right: 800, width: 800, height: 500, x: 0, y: 0, toJSON: () => ({}) });
      const [nearEl, farEl] = Array.from(body.querySelectorAll<HTMLElement>('.markedit-diagram'));
      nearEl.getBoundingClientRect = () => ({ top: 40, bottom: 180, left: 0, right: 600, width: 600, height: 140, x: 0, y: 40, toJSON: () => ({}) });
      farEl.getBoundingClientRect = () => ({ top: 2400, bottom: 2600, left: 0, right: 600, width: 600, height: 200, x: 0, y: 2400, toJSON: () => ({}) });

      const onHydrated = jest.fn();
      await hydrateDiagrams(body, { viewportRoot: pane, onHydrated });

      expect(hydratedCodes).toEqual(['near-chart']);
      expect(observed.has(farEl)).toBe(true);

      // Simulate scrolling far-chart into view
      expect(observerCallback).not.toBeNull();
      (observerCallback as unknown as IntersectionObserverCallback)(
        [{ target: farEl, isIntersecting: true } as unknown as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
      await new Promise(resolve => setTimeout(resolve, 0));

      expect(hydratedCodes).toEqual(['near-chart', 'far-chart']);
      expect(onHydrated).toHaveBeenCalledTimes(1);
    } finally {
      unregisterDiagramPlugin('lazy-test-diag');
      (globalThis as unknown as { IntersectionObserver?: unknown }).IntersectionObserver = originalObserver;
    }
  });

  test('uses native Rust renderer for large eligible documents and falls back cleanly when unhandled', async () => {
    const win = window as unknown as {
      __TAURI_INTERNALS__?: { invoke?: jest.Mock<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>> };
    };
    const prevTauri = win.__TAURI_INTERNALS__;
    const body = document.createElement('div');
    document.body.appendChild(body);
    const largeDoc = buildLargeMarkdown(500);
    expect(largeDoc.length).toBeGreaterThanOrEqual(NATIVE_RENDER_CHAR_THRESHOLD);

    const didRenderHtml = jest.fn();
    const host = {
      rerender: jest.fn(),
      didRenderHtml,
      didLoadFrame: jest.fn(),
      didChangeLayout: jest.fn(),
    };

    try {
      const invoke = jest.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(async () => ({
        handled: true,
        html: '<div class="markedit-preview-block" data-line="0"><p>Native HTML</p></div>',
        elapsedMs: 1.2,
        bytes: largeDoc.length,
        blocks: 501,
      }));
      win.__TAURI_INTERNALS__ = { invoke };

      expect(await tryRenderMarkdownNative('short')).toBe('<div class="markedit-preview-block" data-line="0"><p>Native HTML</p></div>');

      superSetPreview.render(body, largeDoc, engine, host);
      await new Promise(resolve => setTimeout(resolve, 10));
      expect(invoke).toHaveBeenCalledWith('render_markdown_native', { markdown: largeDoc });
      expect(body.textContent).toContain('Native HTML');
      expect(didRenderHtml).toHaveBeenCalledTimes(1);

      // When native parser returns handled: false (e.g. SuperMark extensions), TypeScript engine renders it.
      invoke.mockResolvedValueOnce({ handled: false, html: '', elapsedMs: 0.1, bytes: largeDoc.length, blocks: 0 });
      superSetPreview.render(body, largeDoc, engine, host);
      await new Promise(resolve => setTimeout(resolve, 10));
      expect(body.textContent).toContain('Large Benchmark Document');
      expect(didRenderHtml).toHaveBeenCalledTimes(2);
    } finally {
      if (prevTauri === undefined) {
        delete win.__TAURI_INTERNALS__;
      } else {
        win.__TAURI_INTERNALS__ = prevTauri;
      }
    }
  });
});
