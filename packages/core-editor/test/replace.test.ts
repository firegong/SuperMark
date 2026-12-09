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

  test('understands $&, $$ and escaped newlines in regular expressions', () => {
    editor.setUp('tag');
    search.updateQuery({ ...base, search: 'tag', literal: false, regexp: true, replace: '<$&>$$\\n' });
    search.replaceAll();
    expect(window.editor.state.doc.toString()).toBe('<tag>$\n');
  });

  test('replaces the match at the cursor and selects the next one', () => {
    editor.setUp('one two one');
    window.editor.dispatch({ selection: { anchor: 8 } });
    search.updateQuery({ ...base, search: 'one', literal: true, regexp: false, replace: 'X' });
    search.replaceNext();
    expect(window.editor.state.doc.toString()).toBe('one two X');
  });
});
