import { getSearchQuery } from '@codemirror/search';
import { expandReplacement, QueryMatch } from '../replacement';

export default function replaceAll(preserveCase = false) {
  const editor = window.editor;
  const query = getSearchQuery(editor.state);
  if (!query.valid) {
    return;
  }

  const cursor = query.getCursor(editor.state);
  const changes: { from: number; to: number; insert: string }[] = [];
  for (let next = cursor.next(); next.done !== true; next = cursor.next()) {
    const match = next.value as QueryMatch;
    const matchedText = editor.state.sliceDoc(match.from, match.to);
    changes.push({
      from: match.from,
      to: match.to,
      insert: expandReplacement(query, match, matchedText, preserveCase),
    });
  }

  if (changes.length > 0) {
    editor.dispatch({
      changes,
      userEvent: 'input.replace.all',
    });
  }
}
