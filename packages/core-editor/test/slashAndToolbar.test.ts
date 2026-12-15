import { describe, expect, test, beforeEach, afterEach } from '@jest/globals';
import { CompletionContext } from '@codemirror/autocomplete';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  SLASH_COMMANDS,
  applySlashCommandItem,
  filterSlashCommands,
  slashCommandCompletion,
} from '../src/modules/completion/slashCommands';
import {
  applySelectionFormat,
  isSelectionToolbarEnabled,
  setupSelectionToolbar,
  shouldShowSelectionToolbar,
} from '../src/chrome/selectionToolbar';
import { editingState } from '../src/common/store';

function createMarkdownEditor(doc: string, anchor: number, head = anchor): EditorView {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const state = EditorState.create({
    doc,
    selection: EditorSelection.range(anchor, head),
    extensions: [markdown({ base: markdownLanguage })],
  });
  return new EditorView({ state, parent: host });
}

describe('Slash commands & Selection Toolbar (M8.2)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    editingState.compositionEnded = true;
    (globalThis as unknown as { MarkEdit?: { userSettings?: Record<string, unknown> } }).MarkEdit = {
      userSettings: { selectionToolbar: true },
    };
  });

  afterEach(() => {
    editingState.compositionEnded = true;
    document.body.innerHTML = '';
  });

  test('triggers slash completion at line start and after whitespace', () => {
    const view = createMarkdownEditor('/mer', 4);
    const context = new CompletionContext(view.state, 4, true);
    const result = slashCommandCompletion.autocomplete(context);

    expect(result).not.toBeNull();
    if (result !== null) {
      expect(result.from).toBe(0);
      expect(result.options.map(opt => opt.label)).toContain('/mermaid');
    }

    const spacedView = createMarkdownEditor('hello /ta', 9);
    const spacedResult = slashCommandCompletion.autocomplete(new CompletionContext(spacedView.state, 9, true));
    expect(spacedResult).not.toBeNull();
    if (spacedResult !== null) {
      expect(spacedResult.from).toBe(6);
      expect(spacedResult.options.map(opt => opt.label)).toContain('/table');
      expect(spacedResult.options.map(opt => opt.label)).toContain('/tabset');
    }

    view.destroy();
    spacedView.destroy();
  });

  test('suppresses slash completion inside code fences, inline code, and URLs', () => {
    const fencedView = createMarkdownEditor('```ts\n/mermaid\n```', 14);
    expect(slashCommandCompletion.autocomplete(new CompletionContext(fencedView.state, 14, true))).toBeNull();

    const inlineCodeView = createMarkdownEditor('use `/table`', 10);
    expect(slashCommandCompletion.autocomplete(new CompletionContext(inlineCodeView.state, 10, true))).toBeNull();

    const urlView = createMarkdownEditor('https://example.com/docs', 24);
    expect(slashCommandCompletion.autocomplete(new CompletionContext(urlView.state, 24, true))).toBeNull();

    fencedView.destroy();
    inlineCodeView.destroy();
    urlView.destroy();
  });

  test('applies slash snippet and positions selection cleanly', () => {
    const view = createMarkdownEditor('/table', 6);
    const tableItem = SLASH_COMMANDS.find(cmd => cmd.command === '/table');
    expect(tableItem).toBeDefined();
    if (tableItem !== undefined) {
      applySlashCommandItem(view, tableItem, 0, 6);
      expect(view.state.doc.toString()).toContain('| Column 1 | Column 2 | Column 3 |');
      const sel = view.state.selection.main;
      expect(view.state.sliceDoc(sel.from, sel.to)).toBe('Column 1');
    }
    expect(filterSlashCommands('/plant').map(c => c.command)).toContain('/plantuml');
    view.destroy();
  });

  test('applies selection formatting actions (bold, toggle unwrap, link, quote, callout)', () => {
    const view = createMarkdownEditor('Hello world', 6, 11);
    applySelectionFormat(view, 'bold');
    expect(view.state.doc.toString()).toBe('Hello **world**');

    applySelectionFormat(view, 'bold');
    expect(view.state.doc.toString()).toBe('Hello world');

    applySelectionFormat(view, 'link');
    expect(view.state.doc.toString()).toBe('Hello [world](url)');
    const sel = view.state.selection.main;
    expect(view.state.sliceDoc(sel.from, sel.to)).toBe('url');

    const quoteView = createMarkdownEditor('Line A\nLine B', 0, 13);
    applySelectionFormat(quoteView, 'callout');
    expect(quoteView.state.doc.toString()).toBe('> [!NOTE]\n> Line A\n> Line B');

    view.destroy();
    quoteView.destroy();
  });

  test('respects setting toggle, IME composing state, and empty selection', () => {
    const view = createMarkdownEditor('Hello world', 0, 5);
    expect(isSelectionToolbarEnabled()).toBe(true);
    expect(shouldShowSelectionToolbar(view)).toBe(true);

    editingState.compositionEnded = false;
    expect(shouldShowSelectionToolbar(view)).toBe(false);
    editingState.compositionEnded = true;

    (globalThis as unknown as { MarkEdit?: { userSettings?: Record<string, unknown> } }).MarkEdit = {
      userSettings: { selectionToolbar: false },
    };
    expect(isSelectionToolbarEnabled()).toBe(false);
    expect(shouldShowSelectionToolbar(view)).toBe(false);

    const handle = setupSelectionToolbar();
    expect(document.querySelector('.markedit-selection-toolbar')).not.toBeNull();
    handle.dispose();
    view.destroy();
  });
});
