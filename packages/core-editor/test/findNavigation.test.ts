import { describe, expect, test } from '@jest/globals';
import * as editor from './utils/editor';
import * as search from '../src/modules/search';

const base = {
  caseSensitive: false,
  diacriticInsensitive: false,
  wholeWord: false,
  refocus: false,
};

function setUpSearch(doc: string, term: string, extra: Partial<typeof base & { literal: boolean; regexp: boolean }> = {}) {
  editor.setUp(doc);
  search.updateQuery({ ...base, search: term, literal: true, regexp: false, ...extra });
}

function selectedFrom() {
  return window.editor.state.selection.main.from;
}

describe('Find navigation', () => {
  test('walks forward through matches and wraps around', () => {
    setUpSearch('one two one two one', 'one');

    expect(search.findNext('one')).toBe(true);
    expect(selectedFrom()).toBe(0);
    expect(search.findNext('one')).toBe(true);
    expect(selectedFrom()).toBe(8);
    expect(search.findNext('one')).toBe(true);
    expect(selectedFrom()).toBe(16);
    expect(search.findNext('one')).toBe(true);
    expect(selectedFrom()).toBe(0);
  });

  test('walks backward through matches and wraps around', () => {
    setUpSearch('one two one two one', 'one');

    expect(search.findPrevious('one')).toBe(true);
    // The cursor starts at 0, so going back wraps to the last match.
    expect(selectedFrom()).toBe(16);
    expect(search.findPrevious('one')).toBe(true);
    expect(selectedFrom()).toBe(8);
    expect(search.findPrevious('one')).toBe(true);
    expect(selectedFrom()).toBe(0);
    expect(search.findPrevious('one')).toBe(true);
    expect(selectedFrom()).toBe(16);
  });

  test('keeps moving while the query stays the same', () => {
    setUpSearch('one two one two one', 'one');

    const visited = [0, 1, 2, 3].map(() => {
      search.findNext('one');
      return selectedFrom();
    });

    expect(visited).toEqual([0, 8, 16, 0]);
  });

  test('starts after the caret instead of jumping to the first match', () => {
    setUpSearch('one two one two one', 'one');
    window.editor.dispatch({ selection: { anchor: 10 } });

    search.findNext('one');
    expect(selectedFrom()).toBe(16);
  });

  test('navigates regular expression matches', () => {
    setUpSearch('foo 1 bar 2 baz 3', '\\d', { literal: false, regexp: true });

    search.findNext('\\d');
    expect(selectedFrom()).toBe(4);
    search.findNext('\\d');
    expect(selectedFrom()).toBe(10);
    search.findNext('\\d');
    expect(selectedFrom()).toBe(16);
  });

  test('reports no match without moving the selection', () => {
    setUpSearch('one two one two one', 'one');
    window.editor.dispatch({ selection: { anchor: 8 } });

    expect(search.findNext('absent')).toBe(false);
    expect(selectedFrom()).toBe(8);
  });

  test('does not throw or move for an incomplete regular expression', () => {
    setUpSearch('one two one two one', 'one');
    window.editor.dispatch({ selection: { anchor: 8 } });

    expect(search.findNext('(')).toBe(false);
    expect(selectedFrom()).toBe(8);
  });

  test('updateQuery keeps the selected match while the query changes', () => {
    editor.setUp('one two one two one');
    search.updateQuery({ ...base, search: 'one', literal: true, regexp: false });
    search.findNext('one');
    search.findNext('one');
    expect(selectedFrom()).toBe(8);

    // Refining the query must not jump back to the first match.
    search.updateQuery({ ...base, search: 'one', literal: true, regexp: false, refocus: true });
    expect(selectedFrom()).toBe(8);
  });

  test('updateQuery picks the first match at or after the caret', () => {
    editor.setUp('one two one two one');
    window.editor.dispatch({ selection: { anchor: 10 } });

    search.updateQuery({ ...base, search: 'one', literal: true, regexp: false, refocus: true });
    expect(selectedFrom()).toBe(16);
  });

  test('the counter follows the selected match', () => {
    setUpSearch('one two one two one', 'one');

    search.findNext('one');
    expect(search.searchCounterInfo()).toEqual({ numberOfItems: 3, currentIndex: 0 });
    search.findNext('one');
    expect(search.searchCounterInfo()).toEqual({ numberOfItems: 3, currentIndex: 1 });
    search.findNext('one');
    expect(search.searchCounterInfo()).toEqual({ numberOfItems: 3, currentIndex: 2 });
    search.findNext('one');
    expect(search.searchCounterInfo()).toEqual({ numberOfItems: 3, currentIndex: 0 });
  });

  test('scopes navigation and counter to selectionRanges when inSelection is active', () => {
    editor.setUp('one two one two one');
    search.updateQuery({
      ...base,
      search: 'one',
      literal: true,
      regexp: false,
      inSelection: true,
      selectionRanges: [{ from: 4, to: 19 }],
    });

    expect(search.searchCounterInfo().numberOfItems).toBe(2);
    expect(search.findNext('one')).toBe(true);
    expect(selectedFrom()).toBe(8);
    expect(search.searchCounterInfo()).toEqual({ numberOfItems: 2, currentIndex: 0 });

    expect(search.findNext('one')).toBe(true);
    expect(selectedFrom()).toBe(16);
    expect(search.searchCounterInfo()).toEqual({ numberOfItems: 2, currentIndex: 1 });

    // Wraps within the captured selection rather than jumping to index 0 outside the scope.
    expect(search.findNext('one')).toBe(true);
    expect(selectedFrom()).toBe(8);
  });
});
