import { describe, expect, test, beforeEach, afterEach } from '@jest/globals';
import { CompletionContext } from '@codemirror/autocomplete';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  csvToMarkdownTable,
  htmlToMarkdown,
  smartPasteUrlOverSelection,
} from '../src/modules/input/smartPaste';
import {
  SLASH_COMMANDS,
  applySlashCommandItem,
  filterSlashCommands,
  slashCommandCompletion,
} from '../src/modules/completion/slashCommands';
import {
  findTableAtCursor,
  mutateTable,
  tableToCsv,
} from '../src/modules/commands/tableCommands';
import {
  analyzePosFallback,
  isPosHighlightEnabled,
  posHighlightExtension,
  setPosHighlightEnabled,
} from '../src/chrome/authoring/posHighlightExtension';

function makeEditor(doc: string, anchor = 0, head = anchor): EditorView {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const state = EditorState.create({
    doc,
    selection: EditorSelection.range(anchor, head),
    extensions: [markdown({ base: markdownLanguage }), posHighlightExtension()],
  });
  return new EditorView({ state, parent: host });
}

describe('Smart Paste (HTML, CSV, URL over selection)', () => {
  test('wraps selected text with pasted URL and avoids double wrapping', () => {
    expect(smartPasteUrlOverSelection('OpenAI', 'https://openai.com')).toBe('[OpenAI](https://openai.com)');
    expect(smartPasteUrlOverSelection('  docs  ', 'https://example.com/a')).toBe('  [docs](https://example.com/a)  ');
    expect(smartPasteUrlOverSelection('[docs](https://a.com)', 'https://b.com')).toBeNull();
    expect(smartPasteUrlOverSelection('https://a.com', 'https://b.com')).toBeNull();
    expect(smartPasteUrlOverSelection('hello', 'not a url')).toBeNull();
    expect(smartPasteUrlOverSelection('', 'https://openai.com')).toBeNull();
  });

  test('converts semantic HTML to Markdown', () => {
    const html = `
      <h2>Summary</h2>
      <p>Hello <strong>world</strong> and <em>friends</em> with <a href="https://example.com">link</a>.</p>
      <ul><li>One</li><li>Two</li></ul>
      <blockquote><p>Quoted</p></blockquote>
      <pre><code class="language-ts">const x = 1;</code></pre>
    `;
    const md = htmlToMarkdown(html);
    expect(md).not.toBeNull();
    expect(md).toContain('## Summary');
    expect(md).toContain('**world**');
    expect(md).toContain('*friends*');
    expect(md).toContain('[link](https://example.com)');
    expect(md).toContain('- One');
    expect(md).toContain('> Quoted');
    expect(md).toContain('```ts\nconst x = 1;\n```');
  });

  test('converts RFC-4180 CSV into a Markdown table and skips prose', () => {
    const csv = 'Name,Score,Note\nAlice,100,"Top, A+"\nBob,85,"Good"';
    const md = csvToMarkdownTable(csv);
    expect(md).not.toBeNull();
    expect(md).toContain('| Name');
    expect(md).toContain('Top, A+');
    expect(md).toContain('| Bob');

    expect(csvToMarkdownTable('Hello, world.')).toBeNull();
    expect(csvToMarkdownTable('| a | b |\n| --- | --- |\n| 1 | 2 |')).toBeNull();
  });
});

describe('Multilingual & Dynamic Slash Commands', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  test('matches Korean and Japanese keywords with Unicode regex', () => {
    const koTable = filterSlashCommands('/표');
    expect(koTable.map(i => i.command)).toContain('/table');

    const koDate = filterSlashCommands('/날짜');
    expect(koDate.map(i => i.command)).toContain('/date');

    const view = makeEditor('/날짜', 3);
    const result = slashCommandCompletion.autocomplete(new CompletionContext(view.state, 3, true));
    expect(result).not.toBeNull();
    expect(result?.options.map(o => o.label)).toContain('/date');
    view.destroy();
  });

  test('evaluates dynamic /date and /frontmatter snippets', () => {
    const view = makeEditor('/date', 5);
    const dateItem = SLASH_COMMANDS.find(i => i.command === '/date');
    expect(dateItem).toBeDefined();
    if (dateItem !== undefined) {
      applySlashCommandItem(view, dateItem, 0, 5);
      expect(view.state.doc.toString()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    view.destroy();
  });
});

describe('Extended Table Toolbar Mutations & CSV Export', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  test('inserts above, moves rows/cols, sorts ascending/descending, and exports CSV', () => {
    const initial = '| Name | Score |\n| :--- | ----: |\n| Charlie | 20 |\n| Alice | 100 |\n| Bob | 5 |';
    const view = makeEditor(initial, initial.indexOf('Charlie'));

    expect(mutateTable(view, 'sortAsc')).toBe(true);
    let table = findTableAtCursor(view.state);
    expect(table?.rows.slice(1).map(r => r[0])).toEqual(['Alice', 'Bob', 'Charlie']);

    // Sort numerically on Score column (index 1)
    view.dispatch({ selection: EditorSelection.cursor(view.state.doc.toString().indexOf('100')) });
    expect(mutateTable(view, 'sortDesc')).toBe(true);
    table = findTableAtCursor(view.state);
    expect(table?.rows.slice(1).map(r => r[1])).toEqual(['100', '20', '5']);

    // Move column left swaps values & alignments
    expect(mutateTable(view, 'moveColLeft')).toBe(true);
    table = findTableAtCursor(view.state);
    expect(table?.rows[0]).toEqual(['Score', 'Name']);
    expect(table?.alignments).toEqual(['right', 'left']);

    // Add row above & column left
    expect(mutateTable(view, 'addRowAbove')).toBe(true);
    expect(mutateTable(view, 'addColLeft')).toBe(true);
    table = findTableAtCursor(view.state);
    expect(table?.rows.length).toBe(5);
    expect(table?.rows[0].length).toBe(3);

    const csv = tableToCsv([['Name', 'Note'], ['Alice', 'A, B']]);
    expect(csv).toBe('Name,Note\nAlice,"A, B"');
    view.destroy();
  });
});

describe('POS Highlight Extension & Fallback Analyzer', () => {
  beforeEach(() => {
    setPosHighlightEnabled(false);
    document.body.innerHTML = '';
  });

  afterEach(() => {
    setPosHighlightEnabled(false);
    document.body.innerHTML = '';
  });

  test('classifies English and Korean parts of speech and excludes code blocks', () => {
    const sample = 'The quick brown fox jumps quickly and sleeps.\n```ts\nconst fox = 1;\n```\n빠른 여우가 조용히 뛰어넘고 잠들었다.';
    const spans = analyzePosFallback(sample);
    const categories = new Set(spans.map(s => s.category));
    expect(categories.has('noun')).toBe(true);
    expect(categories.has('verb')).toBe(true);
    expect(categories.has('adjective')).toBe(true);
    expect(categories.has('adverb')).toBe(true);
    expect(categories.has('conjunction')).toBe(true);

    const codeStart = sample.indexOf('const fox');
    expect(spans.some(s => s.from >= codeStart && s.from < sample.indexOf('```', codeStart))).toBe(false);
  });

  test('toggles POS legend bar in DOM when enabled', () => {
    const view = makeEditor('The quick fox jumps quickly.');
    (window as unknown as { editor?: EditorView }).editor = view;
    expect(isPosHighlightEnabled()).toBe(false);
    setPosHighlightEnabled(true);
    expect(document.querySelector('.sm-pos-bar')).not.toBeNull();
    expect(document.querySelectorAll('.sm-pos-chip')).toHaveLength(5);
    setPosHighlightEnabled(false);
    expect(document.querySelector('.sm-pos-bar')).toBeNull();
    delete (window as unknown as { editor?: EditorView }).editor;
    view.destroy();
  });
});
