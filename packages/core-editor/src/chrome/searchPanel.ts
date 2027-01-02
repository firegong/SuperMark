import { getDocumentPath } from '../common/documentPath';
import { createElement } from './utils';
import { t, tf } from './i18n';

interface InvokeFn {
  (cmd: string, args?: Record<string, unknown>): Promise<unknown>;
}

interface SearchMatch {
  line_number: number;
  line_text: string;
  start: number;
  end: number;
}

interface FileMatches {
  path: string;
  matches: SearchMatch[];
}

interface SearchResult {
  files: FileMatches[];
  total_matches: number;
  files_searched: number;
}

function invoke(): InvokeFn | undefined {
  return (window as unknown as { __TAURI_INTERNALS__?: { invoke?: InvokeFn } }).__TAURI_INTERNALS__?.invoke;
}

function fileName(p: string): string {
  const idx = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  return idx >= 0 ? p.slice(idx + 1) : p;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function normalizeSearchPath(p: string | null): string | null {
  if (p === null || p.trim().length === 0) {
    return null;
  }
  return p.replace(/\\/g, '/').toLowerCase();
}

export function renderSearch(container: HTMLElement): void {
  container.innerHTML = '';
  let openRequestSeq = 0;
  let pendingGotoTimer: ReturnType<typeof setTimeout> | undefined;

  const root = createElement('div', 'markedit-search-panel', container);

  // Query row
  const queryRow = createElement('div', 'markedit-search-row', root);
  const queryInput = createElement('input', 'markedit-chrome-input markedit-search-input') as HTMLInputElement;
  queryInput.type = 'text';
  queryInput.placeholder = t('Search');
  queryRow.appendChild(queryInput);

  const toggles = createElement('div', 'markedit-search-toggles', queryRow);
  const caseToggle = createToggleBtn('Aa', t('Match Case'));
  const wordToggle = createToggleBtn('ab', t('Match Whole Word'));
  const regexToggle = createToggleBtn('.*', t('Use Regular Expression'));
  toggles.append(caseToggle.btn, wordToggle.btn, regexToggle.btn);

  // Replace row
  const replaceRow = createElement('div', 'markedit-search-row', root);
  const replaceInput = createElement('input', 'markedit-chrome-input markedit-search-input') as HTMLInputElement;
  replaceInput.type = 'text';
  replaceInput.placeholder = t('Replace');
  replaceRow.appendChild(replaceInput);
  const replaceAllBtn = createElement('button', 'markedit-chrome-button markedit-search-action') as HTMLButtonElement;
  replaceAllBtn.textContent = t('Replace All');
  replaceRow.appendChild(replaceAllBtn);

  // Status
  const status = createElement('div', 'markedit-search-status', root);
  status.textContent = t('Type to search…');

  // Results
  const results = createElement('div', 'markedit-search-results', root);

  let currentQuery = '';
  let caseSensitive = false;
  let wholeWord = false;
  let useRegex = false;

  function createToggleBtn(label: string, title: string): { btn: HTMLButtonElement; getState: () => boolean; setState: (v: boolean) => void } {
    const btn = createElement('button', 'markedit-chrome-button markedit-search-toggle') as HTMLButtonElement;
    btn.textContent = label;
    btn.title = title;
    let state = false;
    btn.addEventListener('click', () => {
      state = !state;
      btn.classList.toggle('markedit-search-toggle-active', state);
      runSearch();
    });
    return { btn, getState: () => state, setState: (v) => { state = v; btn.classList.toggle('markedit-search-toggle-active', v); } };
  }

  // redefine toggles state bindings (createToggleBtn defined above but called before? hoist issue)
  // We called createToggleBtn before definition is fine due to function hoisting? It's a function declaration, hoisted.
  // Rebind state variables to toggle states:
  caseToggle.btn.addEventListener('click', () => { caseSensitive = caseToggle.getState(); }, { once: false });
  // Actually state vars updated in runSearch via getState

  function highlightLine(text: string, start: number, end: number): string {
    const before = escapeHtml(text.slice(0, start));
    const mid = escapeHtml(text.slice(start, end));
    const after = escapeHtml(text.slice(end));
    return `${before}<mark class="markedit-search-match">${mid}</mark>${after}`;
  }

  async function runSearch(): Promise<void> {
    const q = queryInput.value;
    currentQuery = q;
    const inv = invoke();
    const folder = currentFolderPath();
    if (q === '') {
      results.innerHTML = '';
      status.textContent = t('Type to search…');
      return;
    }
    if (inv === undefined || folder === null) {
      status.textContent = t('Open a folder to search.');
      results.innerHTML = '';
      return;
    }
    caseSensitive = caseToggle.getState();
    wholeWord = wordToggle.getState();
    useRegex = regexToggle.getState();
    status.textContent = t('Searching…');
    try {
      const res = (await inv('search_in_folder', {
        folder,
        query: q,
        caseSensitive,
        wholeWord,
        useRegex,
      })) as Partial<SearchResult> | null | undefined;
      if (currentQuery !== q) return;
      const files = Array.isArray(res?.files) ? res.files : [];
      const totalMatches = typeof res?.total_matches === 'number'
        ? res.total_matches
        : files.reduce((sum, f) => sum + f.matches.length, 0);
      const filesSearched = typeof res?.files_searched === 'number' ? res.files_searched : files.length;
      renderResults({ files, total_matches: totalMatches, files_searched: filesSearched });
    } catch (err) {
      status.textContent = `Error: ${String(err)}`;
    }
  }

  function currentFolderPath(): string | null {
    // access module-level from sidebar via window
    const w = window as unknown as { __markeditCurrentFolderPath?: string | null };
    return w.__markeditCurrentFolderPath ?? null;
  }

  function renderResults(res: SearchResult): void {
    results.innerHTML = '';
    if (res.files.length === 0) {
      status.textContent = tf('No results ({files} files searched)', { files: res.files_searched });
      return;
    }
    status.textContent = tf('{matches} result(s) in {files} file(s)', { matches: res.total_matches, files: res.files.length });
    for (const f of res.files) {
      const fileHeader = createElement('div', 'markedit-search-file', results);
      fileHeader.textContent = fileName(f.path);
      fileHeader.title = f.path;
      const matchList = createElement('div', 'markedit-search-matches', results);
      for (const m of f.matches) {
        const item = createElement('div', 'markedit-search-match-item', matchList);
        const lineNo = createElement('span', 'markedit-search-lineno', item);
        lineNo.textContent = String(m.line_number);
        const line = createElement('span', 'markedit-search-line', item);
        const trimmed = m.line_text.trimStart();
        const leading = m.line_text.length - trimmed.length;
        const start = Math.max(0, m.start - leading);
        const end = Math.max(start, m.end - leading);
        line.innerHTML = highlightLine(trimmed, start, end);
        item.addEventListener('click', () => {
          void openFileAt(f.path, m.line_number);
        });
      }
    }
  }

  async function openFileAt(path: string, line: number): Promise<void> {
    const inv = invoke();
    if (inv === undefined) return;
    const reqSeq = ++openRequestSeq;
    if (pendingGotoTimer !== undefined) {
      clearTimeout(pendingGotoTimer);
      pendingGotoTimer = undefined;
    }
    const targetKey = normalizeSearchPath(path);
    try {
      await inv('open_document', { path });
      if (reqSeq !== openRequestSeq) {
        return;
      }
      let attempts = 0;
      const tryGoto = () => {
        pendingGotoTimer = undefined;
        if (reqSeq !== openRequestSeq) {
          return;
        }
        const activeKey = normalizeSearchPath(getDocumentPath());
        const sel = (window as unknown as { webModules?: { selection?: { gotoLine: (a: { lineNumber: number }) => void } } }).webModules?.selection;
        if (sel !== undefined && activeKey === targetKey) {
          sel.gotoLine({ lineNumber: line });
        } else if (attempts < 25) {
          attempts += 1;
          pendingGotoTimer = setTimeout(tryGoto, 40);
        }
      };
      pendingGotoTimer = setTimeout(tryGoto, 40);
    } catch (err) {
      console.error('[MarkEdit] open failed:', err);
    }
  }

  replaceAllBtn.addEventListener('click', async () => {
    const inv = invoke();
    const folder = currentFolderPath();
    const q = queryInput.value;
    const repl = replaceInput.value;
    if (inv === undefined || folder === null || q === '') return;
    caseSensitive = caseToggle.getState();
    wholeWord = wordToggle.getState();
    useRegex = regexToggle.getState();
    try {
      const count = (await inv('replace_in_files', {
        folder,
        query: q,
        replacement: repl,
        caseSensitive,
        wholeWord,
        useRegex,
        targetFile: null,
      })) as number;
      status.textContent = tf('Replaced {count} occurrence(s).', { count });
      void runSearch();
    } catch (err) {
      status.textContent = `Replace error: ${String(err)}`;
    }
  });

  queryInput.addEventListener('input', () => {
    void runSearch();
  });

  const onLangChange = () => {
    if (!container.isConnected) {
      window.removeEventListener('markedit-language-changed', onLangChange);
      return;
    }
    queryInput.placeholder = t('Search');
    replaceInput.placeholder = t('Replace');
    replaceAllBtn.textContent = t('Replace All');
    caseToggle.btn.title = t('Match Case');
    wordToggle.btn.title = t('Match Whole Word');
    regexToggle.btn.title = t('Use Regular Expression');
    if (queryInput.value === '') {
      status.textContent = t('Type to search…');
    } else {
      void runSearch();
    }
  };
  window.addEventListener('markedit-language-changed', onLangChange);
  queryInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      void runSearch();
    }
  });

  // expose current folder path global for sidebar to set
  // (sidebar sets window.__markeditCurrentFolderPath)
}

