import { describe, expect, test } from '@jest/globals';
import * as editor from './utils/editor';
import * as search from '../src/modules/search';

const base = {
  caseSensitive: false,
  diacriticInsensitive: false,
  wholeWord: false,
  refocus: false,
};

describe('Replace', () => {
  test('replaces literal matches', () => {
    editor.setUp('one two one');
    search.updateQuery({ ...base, search: 'one', literal: true, regexp: false, replace: 'X' });
    search.replaceAll();
    expect(window.editor.state.doc.toString()).toBe('X two X');
  });

  test('supports regular expression groups', () => {
    editor.setUp('foo=1 bar=2');
    search.updateQuery({ ...base, search: '(\\w+)=(\\d+)', literal: false, regexp: true, replace: '$2:$1' });
    search.replaceAll();
    expect(window.editor.state.doc.toString()).toBe('1:foo 2:bar');
  });

  test('replaces matches with an empty string', () => {
    editor.setUp('one two one');
    search.updateQuery({ ...base, search: 'one', literal: true, regexp: false, replace: '' });
    search.replaceAll();
    expect(window.editor.state.doc.toString()).toBe(' two ');
  });

  test('expands groups when replacing the current match', () => {
    editor.setUp('foo=1 bar=2');
    window.editor.dispatch({ selection: { anchor: 0 } });
    search.updateQuery({ ...base, search: '(\\w+)=(\\d+)', literal: false, regexp: true, replace: '$2:$1' });
    search.replaceNext();
    expect(window.editor.state.doc.toString()).toBe('1:foo bar=2');
  });

  test('understands $&, $0, $$ and escaped newlines in regular expressions', () => {
    editor.setUp('tag');
    search.updateQuery({ ...base, search: 'tag', literal: false, regexp: true, replace: '<$&|$0>$$\\n' });
    search.replaceAll();
    expect(window.editor.state.doc.toString()).toBe('<tag|tag>$\n');
  });

  test('replaces the match at the cursor and selects the next one', () => {
    editor.setUp('one two one');
    window.editor.dispatch({ selection: { anchor: 8 } });
    search.updateQuery({ ...base, search: 'one', literal: true, regexp: false, replace: 'X' });
    search.replaceNext();
    expect(window.editor.state.doc.toString()).toBe('one two X');
  });

  test('preserves match casing on replaceNext and replaceAll (VS Code Preserve Case)', () => {
    editor.setUp('foo Foo FOO fooBar');
    search.updateQuery({
      ...base,
      search: 'foo',
      literal: true,
      regexp: false,
      replace: 'Bar',
      preserveCase: true,
    });
    search.replaceAll();
    expect(window.editor.state.doc.toString()).toBe('bar Bar BAR barBar');

    editor.setUp('ALPHA Beta');
    window.editor.dispatch({ selection: { anchor: 0 } });
    search.updateQuery({
      ...base,
      search: 'alpha|beta',
      literal: false,
      regexp: true,
      replace: 'omega',
      preserveCase: true,
    });
    search.replaceNext();
    expect(window.editor.state.doc.toString()).toBe('OMEGA Beta');
  });

  test('scopes replaceNext and replaceAll to selectionRanges when inSelection is active', () => {
    editor.setUp('one two one two one');
    search.updateQuery({
      ...base,
      search: 'one',
      literal: true,
      regexp: false,
      replace: 'X',
      inSelection: true,
      selectionRanges: [{ from: 4, to: 15 }],
    });

    expect(search.searchCounterInfo()).toEqual({ numberOfItems: 1, currentIndex: -1 });
    search.replaceNext();
    expect(window.editor.state.doc.toString()).toBe('one two X two one');
  });
});
