import { describe, expect, test, beforeEach, afterEach } from '@jest/globals';
import { EditorSelection, Transaction } from '@codemirror/state';
import * as editor from './utils/editor';
import {
  DEFAULT_TEXT_REPLACEMENTS,
  autoArrowsHandler,
  expandDynamicTokens,
  parseTextReplacements,
  serializeTextReplacements,
  tryExpandReplacementOnTab,
} from '../src/modules/autoArrows';
import { setDocumentPath } from '../src/common/documentPath';

function typeChars(text: string): void {
  for (const ch of text) {
    const pos = window.editor.state.selection.main.head;
    window.editor.dispatch({
      changes: { from: pos, to: pos, insert: ch },
      selection: EditorSelection.cursor(pos + ch.length),
      annotations: Transaction.userEvent.of('input.type'),
    });
  }
}

describe('Text Replacements & Shortcuts', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    setDocumentPath('/Users/alice/Notes/Design.md');
    (window as unknown as { MarkEdit?: { userSettings?: Record<string, unknown> } }).MarkEdit = {
      userSettings: { autoArrows: true, arrowReplacements: '' },
    };
    editor.setUp('', [autoArrowsHandler]);
  });

  afterEach(() => {
    setDocumentPath(null);
    delete (window as unknown as { MarkEdit?: unknown }).MarkEdit;
  });

  test('parses defaults, legacy maps, and structured rule arrays', () => {
    expect(parseTextReplacements('').length).toBe(DEFAULT_TEXT_REPLACEMENTS.length);
    expect(parseTextReplacements('{"->":"→","=>":"⇒"}').some(r => r.trigger === '/date')).toBe(true);

    const legacyCustom = parseTextReplacements('{"->":"⟶","brb":"be right back"}');
    expect(legacyCustom.find(r => r.trigger === '->')?.replacement).toBe('⟶');
    expect(legacyCustom.find(r => r.trigger === 'brb')?.replacement).toBe('be right back');

    const serialized = serializeTextReplacements([
      { id: '1', trigger: 'btw', replacement: 'by the way', enabled: true, mode: 'boundary', category: 'custom' },
    ]);
    expect(parseTextReplacements(serialized)).toEqual([
      { id: '1', trigger: 'btw', replacement: 'by the way', enabled: true, mode: 'boundary', category: 'custom' },
    ]);
  });

  test('expands dynamic tokens and extracts cursor placeholder $0', () => {
    const fixedDate = new Date(2026, 11, 4, 9, 5);
    const expanded = expandDynamicTokens('{{filename}} @ {{date}} {{time}} -> $0!', fixedDate, 'Design.md');
    expect(expanded).toEqual({
      text: 'Design.md @ 2026-12-04 09:05 -> !',
      cursorOffset: 'Design.md @ 2026-12-04 09:05 -> '.length,
    });
  });

  test('converts instant arrows, math/typography symbols, and chained bidirectional arrows in prose', () => {
    typeChars('A -> B, C <-> D, E => F, G <=> H != 0 +- 1 ~= 2 ... (c)');
    expect(editor.getText()).toBe('A → B, C ↔ D, E ⇒ F, G ⇔ H ≠ 0 ± 1 ≈ 2 … ©');
  });

  test('expands symbol shortcodes for science, logic, and editorial marks', () => {
    typeChars(';deg ;inf ;ref ;le ;ge ;mul ;div ;check ');
    expect(editor.getText()).toBe('° ∞ ※ ≤ ≥ × ÷ ✓ ');
  });

  test('inserts symbols and snippets via configured keyboard shortcut combos', () => {
    const rules = [
      { id: 'hk-1', trigger: '', replacement: '→', enabled: true, mode: 'instant' as const, category: 'symbols' as const, shortcut: 'Alt+Shift+R' },
      { id: 'hk-2', trigger: '/note', replacement: '> [!NOTE]\n> $0', enabled: true, mode: 'boundary' as const, category: 'snippets' as const, shortcut: 'Ctrl+Alt+N' },
    ];
    (window as unknown as { MarkEdit: { userSettings: Record<string, unknown> } }).MarkEdit.userSettings.arrowReplacements = serializeTextReplacements(rules);

    const arrowEvent = new KeyboardEvent('keydown', { key: 'R', altKey: true, shiftKey: true, bubbles: true, cancelable: true });
    window.editor.contentDOM.dispatchEvent(arrowEvent);
    expect(editor.getText()).toBe('→');

    editor.setUp('Prefix ', [autoArrowsHandler]);
    window.editor.dispatch({ selection: EditorSelection.cursor(7) });
    const noteEvent = new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, altKey: true, bubbles: true, cancelable: true });
    window.editor.contentDOM.dispatchEvent(noteEvent);
    expect(editor.getText()).toBe('Prefix > [!NOTE]\n> ');
    expect(window.editor.state.selection.main.head).toBe('Prefix > [!NOTE]\n> '.length);
  });

  test('skips replacements inside inline code, fenced code blocks, and HTML comments', () => {
    editor.setUp('`a`', [autoArrowsHandler]);
    window.editor.dispatch({ selection: EditorSelection.cursor(2) });
    typeChars('->b');
    expect(editor.getText()).toBe('`a->b`');

    editor.setUp('```js\n\n```', [autoArrowsHandler]);
    window.editor.dispatch({ selection: EditorSelection.cursor(6) });
    typeChars('const fn = () => {}');
    expect(editor.getText()).toBe('```js\nconst fn = () => {}\n```');

    editor.setUp('', [autoArrowsHandler]);
    typeChars('<!-- keep comment -->');
    expect(editor.getText()).toBe('<!-- keep comment -->');
  });

  test('expands boundary snippets on Space and Tab with cursor placement', () => {
    typeChars('/todo ');
    expect(editor.getText()).toBe('- [ ] ');
    expect(window.editor.state.selection.main.head).toBe(6);

    editor.setUp('/table', [autoArrowsHandler]);
    window.editor.dispatch({ selection: EditorSelection.cursor(6) });
    expect(tryExpandReplacementOnTab(window.editor)).toBe(true);
    expect(editor.getText()).toBe('|  | |\n|---|---|\n| | |');
    expect(window.editor.state.selection.main.head).toBe(2);

    editor.setUp('path/date', [autoArrowsHandler]);
    window.editor.dispatch({ selection: EditorSelection.cursor(9) });
    typeChars(' ');
    expect(editor.getText()).toBe('path/date ');
  });

  test('respects master disable toggle', () => {
    const userSettings = (window as unknown as { MarkEdit: { userSettings: Record<string, unknown> } }).MarkEdit.userSettings;
    userSettings.autoArrows = false;
    typeChars('->');
    expect(editor.getText()).toBe('->');
  });
});
