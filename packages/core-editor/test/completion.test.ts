import { completionKeymap, CompletionContext } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { describe, expect, test, afterEach } from '@jest/globals';
import { collectDocumentWordSuggestions, wordCompletion } from '../src/modules/completion';

describe('Completion keymap', () => {
  afterEach(() => {
    delete (window as unknown as { config?: unknown }).config;
  });

  test('uses the expected navigation keys', () => {
    const navigationBindings = completionKeymap.filter(binding =>
      /^(Arrow|Page)(Up|Down)$/.test(binding.key ?? ''),
    );

    expect(navigationBindings.map(binding => binding.key).sort()).toEqual([
      'ArrowDown',
      'ArrowUp',
      'PageDown',
      'PageUp',
    ]);

    expect(navigationBindings.every(binding => binding.run !== undefined)).toBe(true);
  });

  test('collects frequent matching words for word completion (M7.5)', () => {
    const doc = 'SuperMark performance pipeline performance rendering preview-panel';
    const suggestions = collectDocumentWordSuggestions(doc, doc.length, 'per');
    expect(suggestions[0]).toBe('performance');
  });

  test('wordCompletion respects suggestWhileTyping and explicit triggers', () => {
    const state = EditorState.create({
      doc: 'architecture documentation\narch',
    });
    const autoCtx = new CompletionContext(state, state.doc.length, false);
    const explicitCtx = new CompletionContext(state, state.doc.length, true);

    (window as unknown as { config?: { suggestWhileTyping?: boolean } }).config = {
      suggestWhileTyping: false,
    };
    expect(wordCompletion.autocomplete(autoCtx)).toBeNull();
    expect(wordCompletion.autocomplete(explicitCtx)?.options.map(item => item.label)).toEqual([
      'architecture',
    ]);

    (window as unknown as { config?: { suggestWhileTyping?: boolean } }).config = {
      suggestWhileTyping: true,
    };
    expect(wordCompletion.autocomplete(autoCtx)?.options.map(item => item.label)).toEqual([
      'architecture',
    ]);
  });
});
