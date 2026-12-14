// Imagine this entire file as a front-end to the @codemirror/search module
import {
  selectNextOccurrence as selectNextOccurrenceCommand,
  SearchCursor,
} from '@codemirror/search';

import { EditorView } from '@codemirror/view';
import { EditorSelection, SelectionRange, ChangeDesc } from '@codemirror/state';
import { SearchQuery, openSearchPanel, closeSearchPanel, setSearchQuery, getSearchQuery } from '@codemirror/search';
import { isElementVisible, scrollIntoView, scrollSearchMatchToVisible, selectedMainText } from '../selection';

import SearchOptions, { SearchSelectionRange } from './options';
import SearchCounterInfo from './counterInfo';
import rangesFromQuery from './rangesFromQuery';
import searchOccurrences from './searchOccurrences';
import hasSelection from '../selection/hasSelection';
import searchMatchElement from '../selection/searchMatchElement';
import selectWithRanges from '../selection/selectWithRanges';
import { expandReplacement, QueryMatch } from './replacement';

// Search operations
import {
  SearchOperation,
  performReplaceAll,
  performReplaceAllInSelection,
  performSelectAll,
  performSelectAllInSelection,
} from './operations';

import {
  performPreviewSearch,
  setPreviewSearchMatchIndex,
  clearPreviewSearch,
  previewSearchCounterInfo,
  revealBuiltinPreviewMatch,
} from './previewSearch';

type Normalizer = (x: string) => string;
const normalizeDiacritics: Normalizer = x => x.normalize('NFD').replace(/\p{Diacritic}/gu, '');

// We use the default search panel (in a hidden way),
// it doesn't have an option to customize the normalize function.
//
// Here we overwrite it leveraging its property name.
Object.defineProperty(SearchCursor.prototype, 'normalize', {
  get(this: SearchCursor): Normalizer {
    return storage.normalizerProperties.get(this) ?? (x => x);
  },
  set(this: SearchCursor, normalize: Normalizer) {
    storage.normalizerProperties.set(this, x => {
      let result = normalize(x);
      if (storage.options?.diacriticInsensitive ?? false) {
        result = normalizeDiacritics(result);
      }

      // Initialize custom normalizers from the config, runs only once
      if (storage.customNormalizers === undefined && window.config.searchNormalizers !== undefined) {
        const entries = Object.entries(window.config.searchNormalizers);
        storage.customNormalizers = entries.map(([pattern, replacement]) => {
          const regex = new RegExp(pattern, 'g');
          return (x: string) => x.replace(regex, replacement);
        });
      }

      storage.customNormalizers?.forEach(normalize => {
        result = normalize(result);
      });

      return result;
    });
  },
});

export function setState(enabled: boolean) {
  const editor = window.editor;
  if (enabled) {
    // The panel state lives on the editor view. A new view (window reload, document reset)
    // needs it again even though search as a feature is still "enabled"; without the state
    // field the query effect is dropped and replace silently does nothing.
    if (storage.isEnabled && storage.activeEditor === editor) {
      return;
    }
    openSearchPanel(editor);
    storage.isEnabled = true;
    storage.activeEditor = editor;
    return;
  }

  if (!storage.isEnabled) {
    return;
  }
  closeSearchPanel(editor);
  clearPreviewSearch();
  storage.isEnabled = false;
  storage.activeEditor = null;
  storage.selectionScope = undefined;
}

export function captureSelectionRanges(): SearchSelectionRange[] {
  const ranges = window.editor.state.selection.ranges;
  return ranges.filter(range => !range.empty).map(range => ({ from: range.from, to: range.to }));
}

function activeSelectionScope(options?: SearchOptions): SearchSelectionRange[] | undefined {
  if (options?.inSelection !== true) {
    return undefined;
  }
  return storage.selectionScope ?? [];
}

function mapSelectionScope(changes: ChangeDesc): void {
  if (storage.selectionScope === undefined) {
    return;
  }
  storage.selectionScope = storage.selectionScope.map(({ from, to }) => ({
    from: changes.mapPos(from, -1),
    to: changes.mapPos(to, 1),
  }));
}

export function updateQuery(options: SearchOptions) {
  if (options.inSelection === true) {
    if (options.selectionRanges !== undefined) {
      storage.selectionScope = options.selectionRanges;
    } else if (storage.selectionScope === undefined) {
      storage.selectionScope = captureSelectionRanges();
    }
  } else {
    storage.selectionScope = undefined;
  }

  storage.options = options;
  setState(true);
  performPreviewSearch(options);

  const editor = window.editor;
  const query = new SearchQuery(options);
  editor.dispatch({
    effects: setSearchQuery.of(query),
  });

  const reselect = (selection: SelectionRange) => {
    if (!storage.hasSelection) {
      editor.dispatch({ selection });
    }
  };

  // Get ranges and refocus if needed
  const ranges = getScopedQueryRanges(query);
  if (!options.refocus) {
    return;
  }

  const selection = editor.state.selection.main;
  // Keep the current match while the query is being refined; only pick a new one when the
  // selection is not a match anymore.
  const isSelectedMatch = ranges.some(range => range.from === selection.from && range.to === selection.to);
  if (isSelectedMatch) {
    revealBuiltinPreviewMatch(selection.from, selection.to, editor.state.sliceDoc(selection.from, selection.to));
    return;
  }

  if (ranges.length > 0) {
    // Follow the caret: the first match at or after it, wrapping to the first match.
    const target = ranges.find(range => range.from >= selection.from) ?? ranges[0];
    const range = EditorSelection.range(target.from, target.to);
    reselect(range);
    scrollIntoView(range, 'center');
    revealBuiltinPreviewMatch(target.from, target.to, editor.state.sliceDoc(target.from, target.to));
    return;
  }

  // Cancel selection when nothing was found
  clearPreviewSearch();
  if (!storage.hasSelection && options.inSelection !== true) {
    reselect(EditorSelection.cursor(selection.to));
  }
}

export function updateHasSelection() {
  storage.hasSelection = hasSelection();
}

export function findNext(term: string) {
  return navigateToMatch(term, 'forward');
}

export function findPrevious(term: string) {
  return navigateToMatch(term, 'backward');
}

export function replaceNext() {
  const editor = window.editor;
  const query = getSearchQuery(editor.state);
  if (!query.valid) {
    return;
  }

  const matches = getScopedQueryMatches(query);
  if (matches.length === 0) {
    return;
  }

  const selection = editor.state.selection.main;
  let match = matches.find(m => m.from === selection.from && m.to === selection.to);
  if (match === undefined) {
    match = matches.find(m => m.from >= selection.from) ?? matches[0];
  }

  const matchedText = editor.state.sliceDoc(match.from, match.to);
  const replacement = expandReplacement(query, match, matchedText, storage.options?.preserveCase);
  const changes = editor.state.changes({ from: match.from, to: match.to, insert: replacement });
  mapSelectionScope(changes);

  const nextCandidate = matches.find(m => m.from >= match.to && (m.from !== match.from || m.to !== match.to))
    ?? matches.find(m => m.from !== match.from || m.to !== match.to);
  const selectionAfter = nextCandidate === undefined
    ? EditorSelection.cursor(changes.mapPos(match.from + replacement.length))
    : EditorSelection.range(changes.mapPos(nextCandidate.from), changes.mapPos(nextCandidate.to));

  editor.dispatch({
    changes,
    selection: selectionAfter,
    scrollIntoView: true,
    userEvent: 'input.replace',
  });
  scrollSearchMatchToVisible();
  setPreviewSearchMatchIndex();
  if (nextCandidate !== undefined) {
    const mappedFrom = changes.mapPos(nextCandidate.from);
    const mappedTo = changes.mapPos(nextCandidate.to);
    revealBuiltinPreviewMatch(mappedFrom, mappedTo, editor.state.sliceDoc(mappedFrom, mappedTo));
  } else {
    clearPreviewSearch();
  }
}

export function replaceAll() {
  if (storage.options?.inSelection === true) {
    performOperation(SearchOperation.replaceAllInSelection);
    return;
  }
  performReplaceAll(storage.options?.preserveCase);
  scrollSearchMatchToVisible();
}

export function selectAllOccurrences() {
  // doc.toString() always joins lines with "\n"; match the selection (CRLF in CRLF docs) to it.
  const doc = window.editor.state.doc.toString();
  const query = selectedMainText().replace(/\r\n?/g, '\n');
  if (query.length > 0) {
    selectWithRanges(searchOccurrences(doc, query));
  }
}

export function selectNextOccurrence() {
  const editor = window.editor;
  const oldRanges = editor.state.selection.ranges;
  const foundNext = selectNextOccurrenceCommand(editor);

  const newRanges = editor.state.selection.ranges;
  newRanges.forEach(range => {
    if (!oldRanges.includes(range)) {
      scrollIntoView(range, 'center');
    }
  });

  return foundNext;
}

export function searchCounterInfo(): SearchCounterInfo {
  // In overlay mode, preview search counter info is used instead
  const previewInfo = previewSearchCounterInfo();
  if (previewInfo !== undefined) {
    return {
      numberOfItems: previewInfo.numberOfItems as CodeGen_Int,
      currentIndex: previewInfo.currentIndex as CodeGen_Int,
    };
  }

  return {
    numberOfItems: getQueryRanges().length as CodeGen_Int,
    currentIndex: currentMatchIndex() as CodeGen_Int,
  };
}

export function hasVisibleSelectedMatch() {
  const element = searchMatchElement();
  return element !== null && isElementVisible(element);
}

export function performOperation(operation: SearchOperation) {
  const options: SearchOptions = storage.options ?? {
    search: '',
    caseSensitive: false,
    diacriticInsensitive: false,
    wholeWord: false,
    literal: false,
    regexp: false,
    refocus: false,
  };

  switch (operation) {
    case SearchOperation.selectAll:
      performSelectAll();
      break;
    case SearchOperation.selectAllInSelection:
      performSelectAllInSelection(options);
      break;
    case SearchOperation.replaceAll:
      performReplaceAll(options.preserveCase);
      break;
    case SearchOperation.replaceAllInSelection: {
      const changeSet = performReplaceAllInSelection(options, storage.selectionScope);
      if (changeSet !== undefined) {
        mapSelectionScope(changeSet);
      }
      break;
    }
  }

  scrollSearchMatchToVisible();
}

export type { SearchOperation, SearchOptions, SearchCounterInfo };

function prepareNavigation(search: string) {
  if (storage.options === undefined) {
    return;
  }

  setState(true);
  storage.options.search = search;

  const query = new SearchQuery(storage.options);
  window.editor.dispatch({ effects: setSearchQuery.of(query) });
}

/**
 * Move the selection to the next or previous match, wrapping around the document.
 *
 * Walks the query ranges directly instead of delegating to @codemirror/search's findNext:
 * that command decides where it is from DOM highlight nodes, which lag behind the query
 * while the user is typing, so repeated clicks could land on the same match again.
 */
function navigateToMatch(term: string, direction: 'forward' | 'backward') {
  prepareNavigation(term);

  const editor = window.editor;
  const query = getSearchQuery(editor.state);
  if (!query.valid) {
    return false;
  }

  const ranges = getScopedQueryRanges(query);
  if (ranges.length === 0) {
    return false;
  }

  const selection = editor.state.selection.main;
  // Start after the selection going forward (so Next moves off the selected match), and
  // before it going backward.
  const target = direction === 'forward'
    ? ranges.find(range => range.from >= (selection.empty ? selection.from : selection.to)) ?? ranges[0]
    : ranges.slice().reverse().find(range => range.to <= selection.from) ?? ranges[ranges.length - 1];

  const range = EditorSelection.range(target.from, target.to);
  editor.dispatch({
    selection: range,
    userEvent: 'select.search.match',
  });
  scrollIntoView(range, 'center');

  // In overlay mode the editor is hidden and the preview is the primary view;
  // sync its current-match indicator to the match the editor just landed on.
  setPreviewSearchMatchIndex();
  revealBuiltinPreviewMatch(target.from, target.to, editor.state.sliceDoc(target.from, target.to));

  return true;
}

function getScopedQueryMatches(query: SearchQuery): QueryMatch[] {
  if (!query.valid) {
    return [];
  }

  const editor = window.editor;
  const scope = activeSelectionScope(storage.options);
  if (scope === undefined) {
    const matches: QueryMatch[] = [];
    const cursor = query.getCursor(editor.state);
    for (let next = cursor.next(); next.done !== true; next = cursor.next()) {
      matches.push(next.value as QueryMatch);
    }
    return matches;
  }

  const matches: QueryMatch[] = [];
  const seen = new Set<string>();
  for (const range of scope) {
    if (range.to <= range.from) {
      continue;
    }
    const cursor = query.getCursor(editor.state, range.from, range.to);
    for (let next = cursor.next(); next.done !== true; next = cursor.next()) {
      const m = next.value as QueryMatch;
      const key = `${m.from}:${m.to}`;
      if (!seen.has(key)) {
        seen.add(key);
        matches.push(m);
      }
    }
  }
  return matches.sort((a, b) => a.from - b.from);
}

function getScopedQueryRanges(query: SearchQuery): SelectionRange[] {
  const scope = activeSelectionScope(storage.options);
  if (scope === undefined) {
    return rangesFromQuery(query);
  }
  return getScopedQueryMatches(query).map(m => EditorSelection.range(m.from, m.to));
}

function getQueryRanges(query?: SearchQuery) {
  return getScopedQueryRanges(query ?? getSearchQuery(window.editor.state));
}

function currentMatchIndex() {
  // Read the selection instead of the DOM: highlight nodes are only updated after the
  // editor renders, so reading them right after a navigation reports the previous match.
  const selection = window.editor.state.selection.main;
  const ranges = getQueryRanges();
  return ranges.findIndex(({ from, to }) => from === selection.from && to === selection.to);
}

const storage: {
  isEnabled: boolean;
  activeEditor: EditorView | null;
  hasSelection: boolean;
  options: SearchOptions | undefined;
  selectionScope: SearchSelectionRange[] | undefined;
  normalizerProperties: WeakMap<SearchCursor, Normalizer>;
  customNormalizers: Normalizer[] | undefined;
} = {
  isEnabled: false,
  activeEditor: null,
  hasSelection: false,
  options: undefined,
  selectionScope: undefined,
  normalizerProperties: new WeakMap<SearchCursor, Normalizer>(),
  customNormalizers: undefined,
};
