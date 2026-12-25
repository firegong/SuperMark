import { afterEach, beforeEach, describe, expect, test } from '@jest/globals';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  applyMarkdownInlineFormat,
  buildMarkdownPlainMap,
  extractPreviewSelectionQuery,
  findMarkdownRangeForPreviewSelection,
  type PreviewFormatKind,
} from '../src/chrome/previewFormatting';
import { formatPreviewSelection, setMarkdownPreviewMode } from '../src/chrome/markdownPreview';

function applyEdit(doc: string, edit: { from: number; to: number; insert: string } | null): string {
  if (edit === null) {
    return doc;
  }
  return doc.slice(0, edit.from) + edit.insert + doc.slice(edit.to);
}

function formatRange(
  doc: string,
  selectedText: string,
  kind: PreviewFormatKind,
  options: { startLine?: number; plainOffsetInBlock?: number } = {},
): string {
  const range = findMarkdownRangeForPreviewSelection(doc, {
    selectedText,
    startLine: options.startLine ?? 0,
    endLineExclusive: null,
    plainOffsetInBlock: options.plainOffsetInBlock ?? 0,
  });
  expect(range).not.toBeNull();
  if (range === null) {
    throw new Error(`Could not locate "${selectedText}" in doc`);
  }
  return applyEdit(doc, applyMarkdownInlineFormat(doc, range.from, range.to, kind));
}

describe('previewFormatting helpers', () => {
  test('buildMarkdownPlainMap strips inline and block markers while preserving offsets', () => {
    const source = '## Hello **world** and [link text](https://example.com)';
    const map = buildMarkdownPlainMap(source);
    expect(map.plain).toBe('Hello world and link text');

    const worldStart = map.plain.indexOf('world');
    expect(source.slice(map.sourceStarts[worldStart], map.sourceEnds[worldStart + 4])).toBe('world');

    const linkStart = map.plain.indexOf('link text');
    expect(source.slice(map.sourceStarts[linkStart], map.sourceEnds[linkStart + 8])).toBe('link text');
  });

  test('applies and toggles highlight, bold, and italic on plain text', () => {
    const doc = 'Alpha beta gamma';

    const highlighted = formatRange(doc, 'beta', 'highlight', { plainOffsetInBlock: 6 });
    expect(highlighted).toBe('Alpha ==beta== gamma');
    expect(formatRange(highlighted, 'beta', 'highlight', { plainOffsetInBlock: 6 })).toBe(doc);

    const bolded = formatRange(doc, 'beta', 'bold', { plainOffsetInBlock: 6 });
    expect(bolded).toBe('Alpha **beta** gamma');
    expect(formatRange(bolded, 'beta', 'bold', { plainOffsetInBlock: 6 })).toBe(doc);

    const italicized = formatRange(doc, 'beta', 'italic', { plainOffsetInBlock: 6 });
    expect(italicized).toBe('Alpha *beta* gamma');
    expect(formatRange(italicized, 'beta', 'italic', { plainOffsetInBlock: 6 })).toBe(doc);
  });

  test('handles bold + italic and bold + highlight nesting cleanly', () => {
    const boldDoc = 'Start **word** end';

    const boldItalic = formatRange(boldDoc, 'word', 'italic', { plainOffsetInBlock: 6 });
    expect(boldItalic).toBe('Start ***word*** end');
    expect(formatRange(boldItalic, 'word', 'italic', { plainOffsetInBlock: 6 })).toBe(boldDoc);

    const boldHighlight = formatRange(boldDoc, 'word', 'highlight', { plainOffsetInBlock: 6 });
    expect(boldHighlight).toBe('Start **==word==** end');
    expect(formatRange(boldHighlight, 'word', 'highlight', { plainOffsetInBlock: 6 })).toBe(boldDoc);
  });

  test('disambiguates duplicate words using plainOffsetInBlock', () => {
    const doc = 'repeat one repeat two repeat';
    expect(formatRange(doc, 'repeat', 'highlight', { plainOffsetInBlock: 11 })).toBe(
      'repeat one ==repeat== two repeat',
    );
  });

  test('supports Korean text, headings, lists, tasks, blockquotes, tables, and inline links', () => {
    const cases: Array<{ doc: string; selected: string; startLine: number; expected: string }> = [
      { doc: '안녕하세요 세계', selected: '세계', startLine: 0, expected: '안녕하세요 ==세계==' },
      { doc: '## 중요 제목', selected: '중요 제목', startLine: 0, expected: '## ==중요 제목==' },
      { doc: '- 첫 번째 항목', selected: '첫 번째', startLine: 0, expected: '- ==첫 번째== 항목' },
      { doc: '- [ ] 할 일 완료하기', selected: '할 일', startLine: 0, expected: '- [ ] ==할 일== 완료하기' },
      { doc: '> 인용된 문장입니다', selected: '인용된 문장', startLine: 0, expected: '> ==인용된 문장==입니다' },
      { doc: '| 열1 | 열2 |\n| --- | --- |\n| 데이터 셀 | 값 |', selected: '데이터 셀', startLine: 2, expected: '| 열1 | 열2 |\n| --- | --- |\n| ==데이터 셀== | 값 |' },
      { doc: '참고 [문서 링크](https://example.com) 확인', selected: '문서 링크', startLine: 0, expected: '참고 [==문서 링크==](https://example.com) 확인' },
    ];

    for (const c of cases) {
      expect(formatRange(c.doc, c.selected, 'highlight', { startLine: c.startLine })).toBe(c.expected);
    }
  });

  test('formats multi-line selections while preserving block prefixes', () => {
    const doc = '- first item\n- second item\n> quote line';
    expect(formatRange(doc, 'first item second item quote line', 'highlight')).toBe(
      '- ==first item==\n- ==second item==\n> ==quote line==',
    );
  });

  test('extractPreviewSelectionQuery rejects selections inside <pre> code blocks', () => {
    document.body.innerHTML = '<div id="root"><div data-line="0"><pre><code>const x = 1;</code></pre></div></div>';
    const root = document.getElementById('root');
    const codeText = root?.querySelector('code')?.firstChild ?? null;
    if (root === null || codeText === null) {
      throw new Error('Missing test DOM nodes');
    }
    const range = document.createRange();
    range.setStart(codeText, 0);
    range.setEnd(codeText, 5);

    expect(extractPreviewSelectionQuery(range, root)).toBeNull();
  });
});

describe('preview context menu & selection formatting integration', () => {
  let editor: EditorView;

  beforeEach(() => {
    document.body.innerHTML = '';
    const layout = document.createElement('div');
    layout.id = 'markedit-app-layout';
    const workspace = document.createElement('div');
    workspace.id = 'markedit-workspace-column';
    const main = document.createElement('div');
    main.id = 'markedit-main-area';
    const editorHost = document.createElement('div');
    editorHost.id = 'editor';
    main.appendChild(editorHost);
    workspace.appendChild(main);
    layout.appendChild(workspace);
    document.body.appendChild(layout);

    editor = new EditorView({
      state: EditorState.create({ doc: 'Select this sentence for formatting.' }),
      parent: editorHost,
    });

    (window as unknown as {
      editor: EditorView;
      webModules: Record<string, unknown>;
      config: Record<string, unknown>;
    }).editor = editor;
    (window as unknown as { webModules: Record<string, unknown> }).webModules = {
      core: {
        getEditorText: () => editor.state.doc.toString(),
      },
    };
    (window as unknown as { config: Record<string, unknown> }).config = {};
    setMarkdownPreviewMode('preview');
  });

  afterEach(() => {
    setMarkdownPreviewMode('editor');
    editor.destroy();
    document.getSelection()?.removeAllRanges();
    document.body.innerHTML = '';
  });

  test('shows Highlight, Bold, and Italic in context menu when preview text is selected and formats source', async () => {
    await new Promise(resolve => setTimeout(resolve, 20));
    const previewBody = document.querySelector<HTMLElement>('.markedit-preview-body');
    const textNode = previewBody?.querySelector('p')?.firstChild ?? null;
    const sel = document.getSelection();
    if (previewBody === null || textNode === null || sel === null) {
      throw new Error('Missing preview DOM nodes or selection');
    }

    const range = document.createRange();
    range.setStart(textNode, 7);
    range.setEnd(textNode, 20); // "this sentence"
    sel.removeAllRanges();
    sel.addRange(range);

    previewBody.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
    const labels = Array.from(document.querySelectorAll('.markedit-preview-context-menu .markedit-chrome-context-label'))
      .map(el => el.textContent);

    expect(labels.slice(0, 3)).toEqual(['Highlight', 'Bold', 'Italic']);

    const highlightItem = Array.from(document.querySelectorAll<HTMLElement>('.markedit-preview-context-menu .markedit-chrome-context-item'))
      .find(el => el.textContent === 'Highlight');
    expect(highlightItem).toBeDefined();
    highlightItem?.click();

    expect(editor.state.doc.toString()).toBe('Select ==this sentence== for formatting.');
  });

  test('formatPreviewSelection applies bold directly from an active preview selection', async () => {
    await new Promise(resolve => setTimeout(resolve, 20));
    const previewBody = document.querySelector<HTMLElement>('.markedit-preview-body');
    const textNode = previewBody?.querySelector('p')?.firstChild ?? null;
    const sel = document.getSelection();
    if (previewBody === null || textNode === null || sel === null) {
      throw new Error('Missing preview DOM nodes or selection');
    }

    const range = document.createRange();
    range.setStart(textNode, 7);
    range.setEnd(textNode, 11); // "this"
    sel.removeAllRanges();
    sel.addRange(range);

    expect(formatPreviewSelection('bold')).toBe(true);
    expect(editor.state.doc.toString()).toBe('Select **this** sentence for formatting.');
  });
});
