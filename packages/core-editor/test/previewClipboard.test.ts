import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { renderedPreviewCopy } from '../src/chrome/previewClipboard';

function toBase64(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64');
}

describe('Preview clipboard', () => {
  const originalCreateElement = document.createElement.bind(document);
  const originalImage = globalThis.Image;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    jest.restoreAllMocks();
    document.createElement = originalCreateElement;
    globalThis.Image = originalImage;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    globalThis.fetch = originalFetch;
  });

  test('keeps the rendered look and makes pictures self-contained', async () => {
    document.body.innerHTML = `
      <div id="preview">
        <p style="color: rgb(1, 2, 3); font-size: 15px">Hello</p>
        <pre><code style="background-color: rgb(246, 248, 250); font-family: monospace">x = 1</code></pre>
        <img src="data:image/png;base64,AAAA" alt="picture" style="width: 10px; height: 10px">
        <div style="display: none">not copied</div>
      </div>
    `;
    const root = document.getElementById('preview') as HTMLElement;
    const { html, text } = await renderedPreviewCopy({ root, doc: document, range: null });

    expect(html).toContain('color: rgb(1, 2, 3)');
    expect(html).toContain('background-color: rgb(246, 248, 250)');
    expect(html).toContain('src="data:image/png;base64,AAAA"');
    expect(html).not.toContain('not copied');
    expect(text).toContain('Hello');
    expect(text).not.toContain('not copied');
  });

  test('copies only the selection when there is one', async () => {
    document.body.innerHTML = '<div id="preview"><p id="first">First</p><p id="second">Second</p></div>';
    const root = document.getElementById('preview') as HTMLElement;
    const range = document.createRange();
    range.selectNodeContents(document.getElementById('second') as HTMLElement);

    const { html, text } = await renderedPreviewCopy({ root, doc: document, range });

    expect(text).toBe('Second');
    expect(html).toContain('Second');
    expect(html).not.toContain('First');
  });

  test('copies rendered PlantUML diagram as PNG image and strips hidden PlantUML source even when range includes it', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><rect width="200" height="100" fill="#fff"/></svg>';
    const svgDataUrl = `data:image/svg+xml;base64,${toBase64(svg)}`;

    const fillRect = jest.fn();
    const drawImage = jest.fn();
    document.createElement = ((tagName: string) => {
      const el = originalCreateElement(tagName);
      if (tagName.toLowerCase() === 'canvas') {
        Object.defineProperty(el, 'getContext', {
          value: () => ({ fillStyle: '', fillRect, drawImage }),
        });
        Object.defineProperty(el, 'toDataURL', {
          value: () => 'data:image/png;base64,PNG_RASTERIZED_PLANTUML',
        });
      }
      return el;
    }) as typeof document.createElement;

    URL.createObjectURL = jest.fn(() => 'blob:plantuml-svg');
    URL.revokeObjectURL = jest.fn();
    globalThis.Image = class MockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    } as unknown as typeof Image;

    document.body.innerHTML = `
      <div id="preview">
        <p id="before">Before diagram</p>
        <div class="markedit-preview-mermaid markedit-preview-diagram" data-diagram="plantuml">
          <div class="markedit-mermaid-diagram">
            <div class="markedit-diagram is-rendered">
              <div class="markedit-diagram-output" style="background-color: rgb(255, 255, 255)">
                <img class="markedit-diagram-image" alt="PlantUML diagram" src="${svgDataUrl}">
              </div>
            </div>
          </div>
          <div class="markedit-diagram-actions">
            <button type="button" class="markedit-mermaid-toggle">Source</button>
            <button type="button" class="markedit-diagram-copy">Copy Image</button>
          </div>
          <pre class="markedit-mermaid-source" style="display: none"><code>@startuml\nAlice -&gt; Bob\n@enduml</code></pre>
        </div>
        <p id="after">After diagram</p>
      </div>
    `;

    const root = document.getElementById('preview') as HTMLElement;
    const range = document.createRange();
    range.setStartBefore(document.getElementById('before') as HTMLElement);
    range.setEndAfter(document.getElementById('after') as HTMLElement);

    const { html, text, pngDataUrl } = await renderedPreviewCopy({ root, doc: document, range });

    expect(html).toContain('data-copied-diagram="png"');
    expect(html).toContain('src="data:image/png;base64,PNG_RASTERIZED_PLANTUML"');
    expect(html).not.toContain('markedit-preview-mermaid');
    expect(html).not.toContain('border-');
    expect(html).not.toContain('@startuml');
    expect(html).not.toContain('Alice -&gt; Bob');
    expect(html).not.toContain('Source');
    expect(html).not.toContain('Copy Image');
    expect(html).not.toContain('markedit-diagram-actions');
    expect(text).toContain('Before diagram');
    expect(text).toContain('After diagram');
    expect(text).not.toContain('@startuml');
    expect(text).not.toContain('Alice');
    expect(text).not.toContain('Source');
    expect(text).not.toContain('Copy Image');
    expect(pngDataUrl).toBeUndefined();
    expect(drawImage).toHaveBeenCalled();
  });

  test('strips orphaned PlantUML source even without CSS hiding and provides pngDataUrl when only diagram is selected', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 90"></svg>';
    const svgDataUrl = `data:image/svg+xml;base64,${toBase64(svg)}`;

    document.createElement = ((tagName: string) => {
      const el = originalCreateElement(tagName);
      if (tagName.toLowerCase() === 'canvas') {
        Object.defineProperty(el, 'getContext', {
          value: () => ({ fillStyle: '', fillRect: jest.fn(), drawImage: jest.fn() }),
        });
        Object.defineProperty(el, 'toDataURL', {
          value: () => 'data:image/png;base64,SINGLE_DIAGRAM_PNG',
        });
      }
      return el;
    }) as typeof document.createElement;

    URL.createObjectURL = jest.fn(() => 'blob:single-diagram');
    URL.revokeObjectURL = jest.fn();
    globalThis.Image = class MockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    } as unknown as typeof Image;

    // Deliberately omit inline `display: none` so tests without chrome CSS verify explicit stripping.
    document.body.innerHTML = `
      <div id="preview">
        <div id="wrapper" class="markedit-preview-mermaid markedit-preview-diagram" data-diagram="plantuml">
          <div class="markedit-mermaid-diagram">
            <div class="markedit-diagram is-rendered">
              <div class="markedit-diagram-output">
                <img class="markedit-diagram-image" alt="PlantUML diagram" src="${svgDataUrl}">
              </div>
            </div>
          </div>
          <div class="markedit-diagram-actions">
            <button type="button" class="markedit-mermaid-toggle">Source</button>
            <button type="button" class="markedit-diagram-copy">Copy Image</button>
          </div>
          <pre class="markedit-mermaid-source"><code>@startuml\nA -&gt; B\n@enduml</code></pre>
        </div>
      </div>
    `;

    const root = document.getElementById('preview') as HTMLElement;
    const range = document.createRange();
    range.selectNodeContents(document.getElementById('wrapper') as HTMLElement);

    const { html, text, pngDataUrl } = await renderedPreviewCopy({ root, doc: document, range });

    expect(html).toContain('src="data:image/png;base64,SINGLE_DIAGRAM_PNG"');
    expect(html).not.toContain('@startuml');
    expect(text).toBe('');
    expect(pngDataUrl).toBe('data:image/png;base64,SINGLE_DIAGRAM_PNG');
  });

  test('fetches remote Kroki SVG PlantUML diagram and converts it to PNG', async () => {
    const krokiSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="120pt" height="60pt" viewBox="0 0 160 80"></svg>';
    globalThis.fetch = (jest.fn(async () => ({
      ok: true,
      blob: async () => new Blob([krokiSvg], { type: 'image/svg+xml' }),
    })) as unknown) as typeof fetch;

    document.createElement = ((tagName: string) => {
      const el = originalCreateElement(tagName);
      if (tagName.toLowerCase() === 'canvas') {
        Object.defineProperty(el, 'getContext', {
          value: () => ({ fillStyle: '', fillRect: jest.fn(), drawImage: jest.fn() }),
        });
        Object.defineProperty(el, 'toDataURL', {
          value: () => 'data:image/png;base64,KROKI_PNG',
        });
      }
      return el;
    }) as typeof document.createElement;

    URL.createObjectURL = jest.fn(() => 'blob:kroki-svg');
    URL.revokeObjectURL = jest.fn();
    globalThis.Image = class MockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    } as unknown as typeof Image;

    document.body.innerHTML = `
      <div id="preview">
        <div class="markedit-diagram is-rendered">
          <div class="markedit-diagram-output">
            <img class="markedit-diagram-image" alt="PlantUML diagram" src="https://kroki.io/plantuml/svg/eNpLzkksLinKzQEA">
          </div>
          <pre class="markedit-diagram-source"><code>@startuml\nUser -> API\n@enduml</code></pre>
        </div>
      </div>
    `;

    const root = document.getElementById('preview') as HTMLElement;
    const { html, text, pngDataUrl } = await renderedPreviewCopy({ root, doc: document, range: null });

    expect(html).toContain('src="data:image/png;base64,KROKI_PNG"');
    expect(html).not.toContain('kroki.io');
    expect(html).not.toContain('@startuml');
    expect(text).toBe('');
    expect(pngDataUrl).toBe('data:image/png;base64,KROKI_PNG');
  });

  test('strips heading # anchor links and diagram card borders when copying mixed content', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" style="width:100px;height:131px;background:#FFFFFF;" width="100px" height="131px" viewBox="0 0 100 131"></svg>';
    const svgDataUrl = `data:image/svg+xml;base64,${toBase64(svg)}`;
    const loadedSrcs: string[] = [];

    document.createElement = ((tagName: string) => {
      const el = originalCreateElement(tagName);
      if (tagName.toLowerCase() === 'canvas') {
        Object.defineProperty(el, 'getContext', {
          value: () => ({ fillStyle: '', fillRect: jest.fn(), drawImage: jest.fn() }),
        });
        Object.defineProperty(el, 'toDataURL', {
          value: () => 'data:image/png;base64,MIXED_PLANTUML_PNG',
        });
      }
      return el;
    }) as typeof document.createElement;

    globalThis.Image = class MockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(value: string) {
        loadedSrcs.push(value);
        queueMicrotask(() => this.onload?.());
      }
    } as unknown as typeof Image;

    document.body.innerHTML = `
      <div id="preview">
        <h1 class="markedit-preview-heading"><a class="markedit-preview-anchor" href="#intro" aria-hidden="true">#</a>Overview</h1>
        <p style="border: 0px none canvastext">Details here</p>
        <div class="markedit-preview-mermaid" style="border: 1px solid rgb(208, 215, 222); padding: 16px; background: rgb(255, 255, 255)">
          <div class="markedit-diagram is-rendered">
            <img class="markedit-diagram-image" alt="PlantUML diagram" src="${svgDataUrl}">
          </div>
        </div>
      </div>
    `;

    const root = document.getElementById('preview') as HTMLElement;
    const { html, text, pngDataUrl } = await renderedPreviewCopy({ root, doc: document, range: null });

    expect(text).toBe('Overview\n\nDetails here');
    expect(text).not.toContain('#');
    expect(html).not.toContain('markedit-preview-anchor');
    expect(html).not.toContain('>#<');
    expect(html).not.toContain('border-');
    expect(html).not.toContain('markedit-preview-mermaid');
    expect(html).toContain('src="data:image/png;base64,MIXED_PLANTUML_PNG"');
    expect(pngDataUrl).toBeUndefined();
    expect(loadedSrcs[0]).toMatch(/^data:image\/svg\+xml;base64,/);
  });

  test('strips image-frame wrapper and copy buttons around preview pictures', async () => {
    document.body.innerHTML = `
      <div id="preview">
        <p>Caption</p>
        <p><span class="markedit-preview-image-frame"><img class="markedit-preview-image" alt="pic" src="data:image/png;base64,AAAA"><button type="button" class="markedit-preview-image-copy">Copy</button></span></p>
      </div>
    `;

    const root = document.getElementById('preview') as HTMLElement;
    const { html, text, pngDataUrl } = await renderedPreviewCopy({ root, doc: document, range: null });

    expect(text).toBe('Caption');
    expect(html).not.toContain('markedit-preview-image-frame');
    expect(html).not.toContain('markedit-preview-image-copy');
    expect(html).not.toContain('>Copy<');
    expect(html).toContain('src="data:image/png;base64,AAAA"');
    expect(pngDataUrl).toBeUndefined();
  });
});
