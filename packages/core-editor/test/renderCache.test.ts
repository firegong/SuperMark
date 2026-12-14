import * as fs from 'fs';
import * as path from 'path';
import { beforeEach, describe, expect, test } from '@jest/globals';
import { SuperMarkdownEngine } from '../src/modules/markdown-renderer/formats/markdownSuperSet/engine';
import { blockCacheStats, resetBlockCache } from '../src/modules/markdown-renderer/formats/markdownSuperSet/blocks';
import { patchPreviewHtml, resetPreviewDomCache } from '../src/modules/markdown-renderer/preview/htmlPreview';

const engine = new SuperMarkdownEngine();
const render = (markdown: string) => engine.render(markdown);

beforeEach(() => {
  resetBlockCache();
});

describe('Block cache: incremental rendering', () => {
  const document = [
    '# Title',
    '',
    'First paragraph with **bold** text.',
    '',
    'Second paragraph with a [link][ref].',
    '',
    '```js',
    'const value = 1;',
    '```',
    '',
    'Third paragraph.',
    '',
    '[ref]: https://example.com "Example"',
  ].join('\n');

  test('serves unchanged blocks from the cache', () => {
    const first = render(document);
    const statsAfterFirst = blockCacheStats();
    // The heading is not cached (it registers a slug and a section number), paragraphs and the
    // fenced code block are. The reference definition line is skipped, never rendered.
    expect(statsAfterFirst.entries).toBeGreaterThanOrEqual(2);

    const second = render(document);
    expect(second).toBe(first);

    const statsAfterSecond = blockCacheStats();
    expect(statsAfterSecond.hits).toBeGreaterThanOrEqual(2);
    expect(statsAfterSecond.lookups).toBeGreaterThan(statsAfterFirst.lookups);
  });

  test('re-renders only the edited block and matches a cold render', () => {
    render(document);
    const edited = document.replace('Third paragraph.', 'Third paragraph, edited.');
    const incremental = render(edited);

    resetBlockCache();
    const cold = render(edited);
    expect(incremental).toBe(cold);
  });

  test('cache hit keeps the edited paragraph in place', () => {
    render(document);
    const incremental = render(document.replace('First paragraph with **bold** text.', 'First paragraph now says something else.'));
    expect(incremental).toContain('First paragraph now says something else.');
    expect(incremental).toContain('Second paragraph with a <a');
  });

  test('shifts the recorded line numbers of reused blocks', () => {
    const first = render(document);
    const shifted = `# Inserted\n\nA brand new first paragraph.\n\n${document}`;
    const incremental = render(shifted);

    resetBlockCache();
    const cold = render(shifted);
    expect(incremental).toBe(cold);
    expect(first).not.toBe(incremental);
  });

  test('falls back when a reference definition changes', () => {
    const first = render(document);
    expect(first).toContain('https://example.com');

    const changed = document.replace('https://example.com', 'https://example.org');
    const incremental = render(changed);
    resetBlockCache();
    const cold = render(changed);

    expect(incremental).toBe(cold);
    expect(incremental).toContain('https://example.org');
    expect(incremental).not.toContain('https://example.com');
  });

  test('falls back when front matter changes', () => {
    const source = '---\ntitle: First\n---\n\nA paragraph using {{title}}.\n\nAnother paragraph.';
    expect(render(source)).toContain('First');

    const incremental = render(source.replace('title: First', 'title: Second'));
    resetBlockCache();
    expect(incremental).toBe(render(source.replace('title: First', 'title: Second')));
    expect(incremental).toContain('Second');
  });
});

describe('Block cache: document-wide numbering', () => {
  const numbered = [
    '# Intro',
    '',
    'A labeled figure:',
    '',
    '![Caption](image.png){#fig:one}',
    '',
    'See @fig:one and @fig:two.',
    '',
    '![Another](two.png){#fig:two}',
    '',
    '## Details',
    '',
    '| a | b |',
    '| - | - |',
    '| 1 | 2 |',
    '',
    'Closing paragraph with a footnote.[^1]',
    '',
    '[^1]: Footnote text.',
  ].join('\n');

  test('keeps figure numbers and heading ids stable across renders', () => {
    const first = render(numbered);
    const second = render(numbered);

    expect(second).toBe(first);
    expect(first).toContain('그림 1');
    expect(first).toContain('그림 2');
    expect(first).toContain('id="details"');
  });

  test('a figure added earlier renumbers later blocks instead of reusing stale HTML', () => {
    render(numbered);
    const changed = numbered.replace('A labeled figure:', 'An introduction.\n\n![Prelude](zero.png){#fig:zero}\n\nA labeled figure:');
    const incremental = render(changed);

    resetBlockCache();
    const cold = render(changed);
    expect(incremental).toBe(cold);
    expect(incremental).toContain('그림 1');
  });

  test('does not cache footnote references, whose number is fixed at render time', () => {
    const source = 'One.[^a]\n\nTwo.[^b]\n\n[^a]: First note.\n\n[^b]: Second note.';
    const first = render(source);
    const second = render(source);

    expect(second).toBe(first);
    expect(first).toContain('fn-a');
    expect(first).toContain('fn-b');
  });
});

describe('Block cache: real documents', () => {
  const sample = fs.readFileSync(path.join(__dirname, '../../../docs/05-testing/samples/supermarkdown-sample.md'), 'utf8');
  // Diagram renderers number their SVG internals with a process-wide counter, so two renders of
  // the same document never produce byte-identical draw.io markup.
  const normalize = (html: string) => html.replace(/drawio-\d+/g, 'drawio-N');

  test('editing a large sample matches a cold render', () => {
    render(sample);
    const edited = `${sample}\n\nA paragraph appended by the block cache test.\n`;
    const incremental = render(edited);

    resetBlockCache();
    const cold = render(edited);
    expect(normalize(incremental)).toBe(normalize(cold));
  });
});

describe('Preview DOM patching: preserves untouched nodes and shifts data-line', () => {
  test('reuses unchanged prefix/suffix DOM nodes across block edits and line shifts', () => {
    const body = document.createElement('div');
    patchPreviewHtml(body, '<p class="markedit-preview-block" data-line="0">First</p><p class="markedit-preview-block" data-line="2">Middle</p><p class="markedit-preview-block" data-line="4">Last</p>');

    const firstNode = body.children[0];
    const lastNode = body.children[2];

    patchPreviewHtml(body, '<p class="markedit-preview-block" data-line="0">First</p><p class="markedit-preview-block" data-line="2">Middle edited</p><p class="markedit-preview-block" data-line="5">Last</p>');

    expect(body.children[0]).toBe(firstNode);
    expect(body.children[2]).toBe(lastNode);
    expect(body.children[1].textContent).toBe('Middle edited');
    expect(lastNode.getAttribute('data-line')).toBe('5');

    resetPreviewDomCache(body);
    expect(body.childNodes.length).toBe(0);
  });
});
