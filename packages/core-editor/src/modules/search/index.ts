// Imagine this entire file as a front-end to the @codemirror/search module
import {
  findNext as findNextCommand,
  findPrevious as findPreviousCommand,
  selectNextOccurrence as selectNextOccurrenceCommand,
  SearchCursor,
} from '@codemirror/search';

import { Command, EditorView } from '@codemirror/view';
import { EditorSelection, SelectionRange } from '@codemirror/state';
import { SearchQuery, openSearchPanel, closeSearchPanel, setSearchQuery, getSearchQuery } from '@codemirror/search';
import { isElementVisible, isPositionVisible, scrollIntoView, scrollSearchMatchToVisible, selectedMainText } from '../selection';

import SearchOptions from './options';
import SearchCounterInfo from './counterInfo';
import matchFromQuery from './matchFromQuery';
import rangesFromQuery from './rangesFromQuery';
import searchOccurrences from './searchOccurrences';
import hasSelection from '../selection/hasSelection';
import searchMatchElement from '../selection/searchMatchElement';
import selectWithRanges from '../selection/selectWithRanges';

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
}

export function updateQuery(options: SearchOptions) {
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
  const ranges = rangesFromQuery(query);
  if (options.refocus) {
    // Try ranges in viewport
    for (const range of ranges) {
      if (isPositionVisible(range.from)) {
        reselect(EditorSelection.range(range.from, range.to));
        return;
      }
    }

    // Failed to get a range in viewport, try harder
    if (storage.hasSelection) {
      const anchor = matchFromQuery(query)?.from ?? (ranges.length > 0 ? ranges[0].from : undefined);
      if (anchor !== undefined) {
        scrollIntoView(anchor, 'center');
      }
    } else {
      const nextFound = findNext(options.search) || findPrevious(options.search);
      if (!nextFound && ranges.length === 0) {
        // Cancel selection when nothing was found
        const cursor = editor.state.selection.main.to;
        reselect(EditorSelection.cursor(cursor));
      }
    }
  }
}

export function updateHasSelection() {
  storage.hasSelection = hasSelection();
}

export function findNext(term: string) {
  return performFindCommand(findNextCommand, term, 'forward');
}

export function findPrevious(term: string) {
  return performFindCommand(findPreviousCommand, term, 'backward');
}

export function replaceNext() {
  const editor = window.editor;
  const query = getSearchQuery(editor.state);
  if (!query.valid) {
    return;
  }

  const selection = editor.state.selection.main;
  let match = firstQueryMatch(query, editor, selection.from);
  if (!selection.empty) {
    // Replace the selected match when it is exactly one; otherwise fall through to the
    // first match at or after the cursor, like VS Code.
    const cursor = query.getCursor(editor.state, selection.from, selection.to);
    const selected = cursor.next();
    if (selected.done !== true && selected.value.from === selection.from && selected.value.to === selection.to) {
      match = selected.value;
    }
  }
  if (match === undefined) {
    return;
  }

  const replacement = expandReplacement(query, match);
  const changes = editor.state.changes({ from: match.from, to: match.to, insert: replacement });
  const next = firstQueryMatch(query, editor, match.to);
  const selectionAfter = next === undefined
    ? EditorSelection.cursor(changes.mapPos(match.from + replacement.length))
    : EditorSelection.range(changes.mapPos(next.from), changes.mapPos(next.to));

  editor.dispatch({
    changes,
    selection: selectionAfter,
    scrollIntoView: true,
    userEvent: 'input.replace',
  });
  scrollSearchMatchToVisible();
}

export function replaceAll() {
  performReplaceAll();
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
      performReplaceAll();
      break;
    case SearchOperation.replaceAllInSelection:
      performReplaceAllInSelection(options);
      break;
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

function performFindCommand(command: Command, term: string, direction: 'forward' | 'backward') {
  prepareNavigation(term);
  const matches = [...document.querySelectorAll('.cm-searchMatch')].filter(node => isElementVisible(node));
  const index = matches.findIndex(node => node.classList.contains('cm-searchMatch-selected'));
  const boundary = direction === 'backward' ? 0 : (matches.length - 1);
  const result = command(window.editor);

  // We need to scroll when we don't have a visible match, or the next/previous one is not visible
  if (matches.length === 0 || (index === boundary && getQueryRanges().length > 1)) {
    scrollSearchMatchToVisible();
  }

  // In overlay mode the editor is hidden and the preview is the primary view;
  // sync its current-match indicator to the match the editor just landed on.
  setPreviewSearchMatchIndex();

  return result;
}

interface QueryMatch {
  from: number;
  to: number;
  match?: RegExpExecArray;
}

/** VS Code-style replacement: `$1`, `$&`, `$$`, and `\n`/`\t` in regular expression mode. */
function expandReplacement(query: SearchQuery, result: QueryMatch): string {
  let replacement = query.replace;
  if (!query.literal) {
    replacement = replacement.replace(/\\([nrt\\])/g, (_match, character: string) => {
      if (character === 'n') {
        return '\n';
      }
      if (character === 'r') {
        return '\r';
      }
      if (character === 't') {
        return '\t';
      }
      return '\\';
    });
  }
  if (!query.regexp) {
    return replacement;
  }
  return replacement.replace(/\$([$&]|\d+)/g, (whole, group: string) => {
    if (group === '&') {
      return result.match?.[0] ?? whole;
    }
    if (group === '$') {
      return '$';
    }
    for (let length = group.length; length > 0; length -= 1) {
      const index = Number(group.slice(0, length));
      if (index > 0 && index < (result.match?.length ?? 0)) {
        return (result.match?.[index] ?? '') + group.slice(length);
      }
    }
    return whole;
  });
}

function firstQueryMatch(query: SearchQuery, editor: EditorView, position: number): QueryMatch | undefined {
  const forward = query.getCursor(editor.state, position);
  const first = forward.next();
  if (first.done !== true) {
    return first.value;
  }
  // Wrap around to the beginning of the document.
  const wrapped = query.getCursor(editor.state, 0, position);
  const firstWrapped = wrapped.next();
  return firstWrapped.done === true ? undefined : firstWrapped.value;
}

function getQueryRanges(query?: SearchQuery) {
  return rangesFromQuery(query ?? getSearchQuery(window.editor.state));
}

function currentMatchIndex() {
  const element = searchMatchElement();
  if (element === null) {
    return -1; // Invalid result of Array.findIndex too
  }

  const position = window.editor.posAtDOM(element);
  const ranges = getQueryRanges();
  return ranges.findIndex(({ from }) => from === position);
}

const storage: {
  isEnabled: boolean;
  activeEditor: EditorView | null;
  hasSelection: boolean;
  options: SearchOptions | undefined;
  normalizerProperties: WeakMap<SearchCursor, Normalizer>;
  customNormalizers: Normalizer[] | undefined;
} = {
  isEnabled: false,
  activeEditor: null,
  hasSelection: false,
  options: undefined,
  normalizerProperties: new WeakMap<SearchCursor, Normalizer>(),
  customNormalizers: undefined,
};
