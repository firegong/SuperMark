import SearchOptions from '../modules/search/options';
import SearchCounterInfo from '../modules/search/counterInfo';
import { SearchOperation } from '../modules/search/operations';
import { createButton, createElement, createToggle } from './utils';

export interface FindBarApi {
  element: HTMLElement;
  focus(): void;
  dispose(): void;
}

interface SearchModule {
  setState: (args: { enabled: boolean }) => void;
  updateQuery: (args: { options: SearchOptions }) => void;
  findNext: (args: { search: string }) => boolean;
  findPrevious: (args: { search: string }) => boolean;
  replaceNext: () => void;
  replaceAll: () => void;
  performOperation?: (args: { operation: SearchOperation }) => void;
  getCounterInfo: () => SearchCounterInfo;
}

export function createFindBar(withReplace: boolean, onClose: () => void): FindBarApi {
  const search = window.webModules.search as unknown as SearchModule;

  const state = {
    query: '',
    replace: '',
    caseSensitive: false,
    wholeWord: false,
    regexp: false,
    // Replace All works only inside the selection.
    inSelection: false,
  };

  let replaceVisible = withReplace;

  const root = createElement('div', 'markedit-chrome-panel markedit-chrome-findbar');

  const header = createElement('div', 'markedit-chrome-findbar-row', root);
  const replaceToggle = createButton(
    replaceVisible ? '▼' : '▶',
    () => {
      replaceVisible = !replaceVisible;
      replaceRow.classList.toggle('markedit-chrome-hidden', !replaceVisible);
      replaceToggle.textContent = replaceVisible ? '▼' : '▶';
      refreshQuery();
    },
    'markedit-chrome-button markedit-chrome-icon-button markedit-chrome-findbar-toggle',
  );
  replaceToggle.title = 'Toggle Replace (Ctrl+H)';
  header.appendChild(replaceToggle);

  const searchInput = createElement('input', 'markedit-chrome-input markedit-chrome-findbar-input');
  searchInput.type = 'text';
  searchInput.placeholder = 'Find';
  header.appendChild(searchInput);

  const headerControls = createElement('div', 'markedit-chrome-findbar-controls', header);
  const counter = createElement('span', 'markedit-chrome-counter', headerControls, '0 of 0');
  const previousButton = createButton('↑', () => find('previous'), 'markedit-chrome-button markedit-chrome-icon-button');
  previousButton.title = 'Previous Match (Shift+Enter)';
  const nextButton = createButton('↓', () => find('next'), 'markedit-chrome-button markedit-chrome-icon-button');
  nextButton.title = 'Next Match (Enter)';
  headerControls.appendChild(previousButton);
  headerControls.appendChild(nextButton);

  const closeButton = createButton('×', onClose, 'markedit-chrome-button markedit-chrome-icon-button markedit-chrome-close-button');
  closeButton.title = 'Close (Esc)';
  headerControls.appendChild(closeButton);

  // The replace row uses the same grid as the find row, so both text fields line up and
  // have the same width instead of the replace field being squeezed by its buttons.
  const replaceRow = createElement('div', 'markedit-chrome-findbar-row markedit-chrome-replace-row markedit-chrome-hidden');
  createElement('div', 'markedit-chrome-findbar-spacer', replaceRow);
  const replaceInput = createElement('input', 'markedit-chrome-input markedit-chrome-findbar-input');
  replaceInput.type = 'text';
  replaceInput.placeholder = 'Replace';
  replaceRow.appendChild(replaceInput);
  const replaceActions = createElement('div', 'markedit-chrome-replace-actions', replaceRow);
  const replaceButton = createButton('Replace', () => performReplace(false), 'markedit-chrome-button markedit-chrome-action-button');
  const replaceAllButton = createButton('Replace All', () => performReplace(true), 'markedit-chrome-button markedit-chrome-action-button');
  replaceActions.appendChild(replaceButton);
  replaceActions.appendChild(replaceAllButton);
  root.appendChild(replaceRow);

  replaceRow.classList.toggle('markedit-chrome-hidden', !replaceVisible);

  const optionsRow = createElement('div', 'markedit-chrome-findbar-row markedit-chrome-options-row', root);
  createElement('div', 'markedit-chrome-findbar-spacer', optionsRow);
  const options = createElement('div', 'markedit-chrome-findbar-options', optionsRow);
  const caseButton = createToggle('Aa', () => state.caseSensitive, () => { state.caseSensitive = !state.caseSensitive; refreshQuery(); refreshCounter(); });
  caseButton.title = 'Match Case';
  const wordButton = createToggle('ab', () => state.wholeWord, () => { state.wholeWord = !state.wholeWord; refreshQuery(); refreshCounter(); });
  wordButton.title = 'Match Whole Word';
  const regexButton = createToggle('.*', () => state.regexp, () => { state.regexp = !state.regexp; refreshQuery(); refreshCounter(); });
  regexButton.title = 'Use Regular Expression';
  const selectionButton = createToggle('⌶', () => state.inSelection, () => { state.inSelection = !state.inSelection; });
  selectionButton.title = 'Replace All in Selection';
  selectionButton.classList.add('markedit-chrome-findbar-in-selection');
  options.appendChild(caseButton);
  options.appendChild(wordButton);
  options.appendChild(regexButton);
  options.appendChild(selectionButton);

  search.setState({ enabled: true });

  function refreshQuery(refocus = true) {
    const options: SearchOptions = {
      search: state.query,
      caseSensitive: state.caseSensitive,
      diacriticInsensitive: false,
      wholeWord: state.wholeWord,
      literal: !state.regexp,
      regexp: state.regexp,
      refocus,
    };

    if (replaceVisible) {
      options.replace = state.replace;
    }

    search.setState({ enabled: true });
    search.updateQuery({ options });
  }

  function refreshCounter() {
    const { currentIndex, numberOfItems } = search.getCounterInfo();
    counter.textContent = numberOfItems === 0 ? '0 of 0' : `${currentIndex + 1} of ${numberOfItems}`;
  }

  function find(direction: 'next' | 'previous') {
    refreshQuery();
    if (direction === 'next') {
      search.findNext({ search: state.query });
    } else {
      search.findPrevious({ search: state.query });
    }
    refreshCounter();
  }

  function performReplace(all: boolean) {
    // Keep the match the user is on; refocusing here would replace the first visible match.
    refreshQuery(false);
    if (all && state.inSelection && search.performOperation !== undefined) {
      search.performOperation({ operation: SearchOperation.replaceAllInSelection });
    } else if (all) {
      search.replaceAll();
    } else {
      search.replaceNext();
    }
    refreshCounter();
  }

  searchInput.addEventListener('input', () => {
    state.query = searchInput.value;
    refreshQuery();
    refreshCounter();
  });

  searchInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      find(event.shiftKey ? 'previous' : 'next');
      event.preventDefault();
    }
  });

  replaceInput.addEventListener('input', () => {
    state.replace = replaceInput.value;
    // Keep the current match; refocusing would jump to the first match while typing.
    refreshQuery(false);
  });

  replaceInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      performReplace(false);
      event.preventDefault();
    }
  });

  // Keep Tab inside the widget and walk it in reading order (find, replace, actions,
  // options). Without this, Tab escapes the floating panel into the surrounding chrome.
  root.addEventListener('keydown', event => {
    if (event.key !== 'Tab') {
      return;
    }

    const controls: HTMLElement[] = [searchInput];
    if (replaceVisible) {
      controls.push(replaceInput, replaceButton, replaceAllButton);
    }
    controls.push(caseButton, wordButton, regexButton, selectionButton);

    const index = controls.indexOf(document.activeElement as HTMLElement);
    if (index === -1) {
      return;
    }

    const step = event.shiftKey ? -1 : 1;
    controls[(index + step + controls.length) % controls.length].focus();
    event.preventDefault();
  });

  return {
    element: root,
    focus() {
      searchInput.focus();
      searchInput.select();
    },
    dispose() {
      search.setState({ enabled: false });
    },
  };
}
