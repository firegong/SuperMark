import { SearchQuery } from '@codemirror/search';
import SearchOptions, { SearchSelectionRange } from '../options';
import selectedRanges from '../../selection/selectedRanges';
import { expandReplacement, QueryMatch } from '../replacement';

export default function replaceAllInSelection(
  options: SearchOptions,
  scopeOverride?: SearchSelectionRange[],
) {
  const query = new SearchQuery(options);
  if (!query.valid) {
    return undefined;
  }

  const editor = window.editor;
  const rawScopes = scopeOverride ?? selectedRanges().map(r => ({ from: r.from, to: r.to }));
  const scopes = rawScopes.filter(r => r.to > r.from);
  if (scopes.length === 0) {
    return undefined;
  }

  const seen = new Set<string>();
  const changes: { from: number; to: number; insert: string }[] = [];
  for (const scope of scopes) {
    const cursor = query.getCursor(editor.state, scope.from, scope.to);
    for (let next = cursor.next(); next.done !== true; next = cursor.next()) {
      const match = next.value as QueryMatch;
      const key = `${match.from}:${match.to}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      const matchedText = editor.state.sliceDoc(match.from, match.to);
      changes.push({
        from: match.from,
        to: match.to,
        insert: expandReplacement(query, match, matchedText, options.preserveCase),
      });
    }
  }

  if (changes.length === 0) {
    return undefined;
  }

  const changeSet = editor.state.changes(changes);
  editor.dispatch({
    changes: changeSet,
    userEvent: 'input.replace.all',
  });
  return changeSet;
}
