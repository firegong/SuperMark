import SearchOptions from '../modules/search/options';
import SearchCounterInfo from '../modules/search/counterInfo';
import { SearchOperation } from '../modules/search/operations';
import { createButton, createElement, createToggle } from './utils';

// VS Code-style swap arrows for the replace actions.
const REPLACE_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="M2 5h10.2M9.9 2.7 12.2 5l-2.3 2.3M14 11H3.8M6.1 8.7 3.8 11l2.3 2.3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const REPLACE_ALL_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="M2 8h8.4M8.1 5.7 10.4 8l-2.3 2.3M12.6 12.7H4.2M6.5 10.4 4.2 12.7l2.3 2.3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/><rect x="10.4" y="1.4" width="4" height="4" rx="0.8" fill="none" stroke="currentColor" stroke-width="1"/></svg>';

function createIconButton(icon: string, title: string, onClick: () => void): HTMLButtonElement {
  const button = createButton('', onClick, 'markedit-chrome-button markedit-chrome-icon-button');
  button.innerHTML = icon;
  button.title = title;
  button.setAttribute('aria-label', title);
  return button;
}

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

  // Three columns shared by both rows: the text field, the control icons (options, counter,
  // navigation), and the third-column actions (close for Find, replace actions for Replace).
  const header = createElement('div', 'markedit-chrome-findbar-row markedit-chrome-findbar-find-row', root);
  const field = createElement('div', 'markedit-chrome-findbar-field', header);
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
  field.appendChild(replaceToggle);

  const searchInput = createElement('input', 'markedit-chrome-input markedit-chrome-findbar-input');
  searchInput.type = 'text';
  searchInput.placeholder = 'Find';
  field.appendChild(searchInput);

  const headerControls = createElement('div', 'markedit-chrome-findbar-controls', header);
  const caseButton = createToggle('Aa', () => state.caseSensitive, () => { state.caseSensitive = !state.caseSensitive; refreshQuery(); refreshCounter(); });
  caseButton.title = 'Match Case';
  const wordButton = createToggle('ab', () => state.wholeWord, () => { state.wholeWord = !state.wholeWord; refreshQuery(); refreshCounter(); });
  wordButton.title = 'Match Whole Word';
  const regexButton = createToggle('.*', () => state.regexp, () => { state.regexp = !state.regexp; refreshQuery(); refreshCounter(); });
  regexButton.title = 'Use Regular Expression';
  const selectionButton = createToggle('⌶', () => state.inSelection, () => { state.inSelection = !state.inSelection; });
  selectionButton.title = 'Replace All in Selection';
  selectionButton.classList.add('markedit-chrome-findbar-in-selection');
  headerControls.appendChild(caseButton);
  headerControls.appendChild(wordButton);
  headerControls.appendChild(regexButton);
  headerControls.appendChild(selectionButton);

  const counter = createElement('span', 'markedit-chrome-counter', headerControls, '0 of 0');
  const previousButton = createButton('↑', () => find('previous'), 'markedit-chrome-button markedit-chrome-icon-button');
  previousButton.title = 'Previous Match (Shift+Enter)';
  const nextButton = createButton('↓', () => find('next'), 'markedit-chrome-button markedit-chrome-icon-button');
  nextButton.title = 'Next Match (Enter)';
  headerControls.appendChild(previousButton);
  headerControls.appendChild(nextButton);

  const closeButton = createButton('×', onClose, 'markedit-chrome-button markedit-chrome-icon-button markedit-chrome-close-button');
  closeButton.title = 'Close (Esc)';
  header.appendChild(closeButton);

  // Replace row: the tall gutter keeps the Replace field lined up with the Find field, and the
  // actions sit in the same third column as the close button.
  const replaceRow = createElement('div', 'markedit-chrome-findbar-row markedit-chrome-replace-row markedit-chrome-hidden');
  const replaceField = createElement('div', 'markedit-chrome-findbar-field', replaceRow);
  createElement('div', 'markedit-chrome-findbar-gutter', replaceField);
  const replaceInput = createElement('input', 'markedit-chrome-input markedit-chrome-findbar-input');
  replaceInput.type = 'text';
  replaceInput.placeholder = 'Replace';
  replaceField.appendChild(replaceInput);
  const replaceActions = createElement('div', 'markedit-chrome-replace-actions', replaceRow);
  const replaceButton = createIconButton(REPLACE_ICON, 'Replace', () => performReplace(false));
  const replaceAllButton = createIconButton(REPLACE_ALL_ICON, 'Replace All', () => performReplace(true));
  replaceActions.appendChild(replaceButton);
  replaceActions.appendChild(replaceAllButton);
  root.appendChild(replaceRow);

  replaceRow.classList.toggle('markedit-chrome-hidden', !replaceVisible);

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
    // Do not refocus: that reselects the first match and makes every next/previous click
    // start over from the same match.
    refreshQuery(false);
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
      return;
    }

    // Up/Down move through matches like the arrow buttons next to the counter.
    if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !event.isComposing) {
      find(event.key === 'ArrowUp' ? 'previous' : 'next');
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

  // Keep the caret in the text field while clicking the panel's buttons (VS Code does the
  // same); otherwise the first click moves focus out of the input and typing stops working.
  root.addEventListener('mousedown', event => {
    if ((event.target as Element).closest('button') !== null) {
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
      // Focus now, and once more on the next tick: when the bar is opened from a menu command
      // the editor grabs the focus back right after the panel is attached, so typing would land
      // in the document instead of the Find field.
      searchInput.focus();
      searchInput.select();
      setTimeout(() => {
        searchInput.focus();
      }, 0);
    },
    dispose() {
      search.setState({ enabled: false });
    },
  };
}
