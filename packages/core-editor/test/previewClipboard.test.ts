import { describe, expect, test } from '@jest/globals';
import { renderedPreviewCopy } from '../src/chrome/previewClipboard';

describe('Preview clipboard', () => {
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
});
