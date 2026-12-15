import { EditorView } from '@codemirror/view';
import { isMarkdownFilePath } from '../common/documentKind';
import { getDocumentPath, onDocumentPathChange } from '../common/documentPath';
import { tryGetEditor } from '../common/utils';
import { createElement } from './utils';

export interface FrontmatterProperties {
  title: string;
  author: string;
  date: string;
  tags: string[];
  syntax: string;
  extraLines: string[];
}

export interface ParsedFrontmatter {
  hasFrontmatter: boolean;
  from: number;
  to: number;
  properties: FrontmatterProperties;
}

const KNOWN_KEYS = new Set(['title', 'author', 'date', 'tags', 'syntax']);
const CARD_ID = 'markedit-frontmatter-card';
const COLLAPSED_STORAGE_KEY = 'markedit-frontmatter-collapsed';

function unquoteYamlScalar(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
      return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\'/g, "'");
    }
  }
  return trimmed;
}

function formatYamlScalar(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return '""';
  }
  if (/[:#[\]{}&*!|>'"]/.test(trimmed) || /^\s|\s$/.test(value)) {
    return `"${trimmed.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return trimmed;
}

function parseTagsValue(raw: string): string[] {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return [];
  }
  const inner = trimmed.startsWith('[') && trimmed.endsWith(']')
    ? trimmed.slice(1, -1)
    : trimmed;
  return inner
    .split(',')
    .map(part => unquoteYamlScalar(part).trim())
    .filter(part => part.length > 0);
}

function findFrontmatterRange(docText: string): { from: number; to: number } | undefined {
  if (!docText.startsWith('---\n') && !docText.startsWith('---\r\n')) {
    return undefined;
  }
  const firstBreak = docText.indexOf('\n');
  if (firstBreak === -1) {
    return undefined;
  }
  let pos = firstBreak + 1;
  while (pos <= docText.length) {
    const nextBreak = docText.indexOf('\n', pos);
    const lineEnd = nextBreak === -1 ? docText.length : nextBreak;
    const rawLine = docText.slice(pos, lineEnd).replace(/\r$/, '');
    if (rawLine === '---' || rawLine === '...') {
      return { from: 0, to: lineEnd };
    }
    if (nextBreak === -1) {
      break;
    }
    pos = nextBreak + 1;
  }
  return undefined;
}

export function parseFrontmatterBlock(docText: string): ParsedFrontmatter {
  const range = findFrontmatterRange(docText);
  const emptyProps: FrontmatterProperties = {
    title: '',
    author: '',
    date: '',
    tags: [],
    syntax: '',
    extraLines: [],
  };

  if (range === undefined) {
    return {
      hasFrontmatter: false,
      from: 0,
      to: 0,
      properties: emptyProps,
    };
  }

  const blockText = docText.slice(range.from, range.to);
  const lines = blockText.split(/\r?\n/);
  // Strip opening `---` and closing `---` lines.
  const bodyLines = lines.slice(1, lines.length >= 2 && lines[lines.length - 1].trim() === '---' ? lines.length - 1 : lines.length);

  const props: FrontmatterProperties = {
    title: '',
    author: '',
    date: '',
    tags: [],
    syntax: '',
    extraLines: [],
  };

  for (let i = 0; i < bodyLines.length; i++) {
    const line = bodyLines[i];
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) {
      props.extraLines.push(line);
      continue;
    }

    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (match === null) {
      props.extraLines.push(line);
      continue;
    }

    const key = match[1];
    const rawVal = match[2];

    if (!KNOWN_KEYS.has(key)) {
      props.extraLines.push(line);
      // Preserve indented multiline block belonging to unknown keys cleanly.
      while (i + 1 < bodyLines.length && (/^\s+/.test(bodyLines[i + 1]) || bodyLines[i + 1].trim().startsWith('- '))) {
        i += 1;
        props.extraLines.push(bodyLines[i]);
      }
      continue;
    }

    if (key === 'tags') {
      if (rawVal.trim().length > 0) {
        props.tags = parseTagsValue(rawVal);
      } else {
        const listTags: string[] = [];
        while (i + 1 < bodyLines.length) {
          const nextLine = bodyLines[i + 1];
          const itemMatch = /^\s*-\s+(.+)$/.exec(nextLine);
          if (itemMatch === null) {
            break;
          }
          i += 1;
          const cleaned = unquoteYamlScalar(itemMatch[1]);
          if (cleaned.length > 0) {
            listTags.push(cleaned);
          }
        }
        props.tags = listTags;
      }
      continue;
    }

    const scalar = unquoteYamlScalar(rawVal);
    if (key === 'title') props.title = scalar;
    else if (key === 'author') props.author = scalar;
    else if (key === 'date') props.date = scalar;
    else if (key === 'syntax') props.syntax = scalar;
  }

  return {
    hasFrontmatter: true,
    from: range.from,
    to: range.to,
    properties: props,
  };
}

export function serializeFrontmatterBlock(props: FrontmatterProperties): string {
  const lines: string[] = [];
  if (props.title.trim().length > 0) {
    lines.push(`title: ${formatYamlScalar(props.title)}`);
  }
  if (props.author.trim().length > 0) {
    lines.push(`author: ${formatYamlScalar(props.author)}`);
  }
  if (props.date.trim().length > 0) {
    lines.push(`date: ${formatYamlScalar(props.date)}`);
  }
  if (props.tags.length > 0) {
    lines.push(`tags: [${props.tags.map(t => formatYamlScalar(t)).join(', ')}]`);
  }
  if (props.syntax.trim().length > 0) {
    lines.push(`syntax: ${formatYamlScalar(props.syntax)}`);
  }
  for (const extra of props.extraLines) {
    lines.push(extra);
  }
  return `---\n${lines.join('\n')}${lines.length > 0 ? '\n' : ''}---`;
}

export function applyFrontmatterProperties(view: EditorView, nextProps: FrontmatterProperties): void {
  const docText = view.state.doc.toString();
  const parsed = parseFrontmatterBlock(docText);
  const block = serializeFrontmatterBlock(nextProps);

  if (parsed.hasFrontmatter) {
    view.dispatch({
      changes: { from: parsed.from, to: parsed.to, insert: block },
    });
  } else {
    const suffix = docText.startsWith('\n') ? '\n' : '\n\n';
    view.dispatch({
      changes: { from: 0, to: 0, insert: `${block}${suffix}` },
    });
  }
}

function readCollapsedPreference(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

function writeCollapsedPreference(collapsed: boolean): void {
  try {
    localStorage.setItem(COLLAPSED_STORAGE_KEY, String(collapsed));
  } catch {
    // ignore
  }
}

let cardRoot: HTMLElement | null = null;
let cardToggleBtn: HTMLButtonElement | null = null;
let cardSummaryEl: HTMLElement | null = null;
let cardBodyEl: HTMLElement | null = null;
let cardAddBtn: HTMLButtonElement | null = null;
let titleInput: HTMLInputElement | null = null;
let authorInput: HTMLInputElement | null = null;
let dateInput: HTMLInputElement | null = null;
let tagsInput: HTMLInputElement | null = null;
let syntaxSelect: HTMLSelectElement | null = null;
let extraNoteEl: HTMLElement | null = null;
let collapsedState = true;
let latestExtraLines: string[] = [];
let syncingDom = false;
let cardListenersAttached = false;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;

export function updateFrontmatterCard(): void {
  if (cardRoot === null || cardRoot.isConnected === false) {
    return;
  }

  const isMarkdown = isMarkdownFilePath(getDocumentPath());
  cardRoot.hidden = !isMarkdown;
  if (!isMarkdown) {
    return;
  }

  const editor = tryGetEditor();
  if (editor === null) {
    return;
  }

  const parsed = parseFrontmatterBlock(editor.state.doc.toString());
  const { properties, hasFrontmatter } = parsed;
  latestExtraLines = properties.extraLines;

  syncingDom = true;
  if (titleInput !== null && document.activeElement !== titleInput) titleInput.value = properties.title;
  if (authorInput !== null && document.activeElement !== authorInput) authorInput.value = properties.author;
  if (dateInput !== null && document.activeElement !== dateInput) dateInput.value = properties.date;
  if (tagsInput !== null && document.activeElement !== tagsInput) tagsInput.value = properties.tags.join(', ');
  if (syntaxSelect !== null && document.activeElement !== syntaxSelect) syntaxSelect.value = properties.syntax;
  syncingDom = false;

  const populatedCount = [
    properties.title,
    properties.author,
    properties.date,
    properties.tags.length > 0 ? 'tags' : '',
    properties.syntax,
  ].filter(v => v.trim().length > 0).length;

  if (cardToggleBtn !== null) {
    cardToggleBtn.textContent = collapsedState ? '▸ Properties' : '▾ Properties';
    cardToggleBtn.setAttribute('aria-expanded', String(!collapsedState));
  }

  if (cardAddBtn !== null) {
    cardAddBtn.hidden = hasFrontmatter;
  }

  if (cardSummaryEl !== null) {
    if (!hasFrontmatter) {
      cardSummaryEl.textContent = 'No YAML frontmatter';
    } else if (properties.title.length > 0) {
      const extraTags = properties.tags.length > 0 ? ` · ${properties.tags.map(t => `#${t}`).join(' ')}` : '';
      cardSummaryEl.textContent = `${properties.title}${extraTags}`;
    } else {
      cardSummaryEl.textContent = `${populatedCount} ${populatedCount === 1 ? 'field' : 'fields'}`;
    }
  }

  if (cardBodyEl !== null) {
    cardBodyEl.hidden = collapsedState || !hasFrontmatter;
  }

  if (extraNoteEl !== null) {
    const nonEmptyExtras = properties.extraLines.filter(l => l.trim().length > 0).length;
    extraNoteEl.hidden = nonEmptyExtras === 0;
    extraNoteEl.textContent = nonEmptyExtras > 0
      ? `${nonEmptyExtras} custom YAML line(s) preserved`
      : '';
  }
}

function scheduleFrontmatterRefresh(): void {
  if (refreshTimer !== undefined) {
    clearTimeout(refreshTimer);
  }
  refreshTimer = setTimeout(() => {
    refreshTimer = undefined;
    updateFrontmatterCard();
  }, 80);
}

export function initFrontmatterCard(container?: HTMLElement | null): HTMLElement {
  const workspaceCol = container ?? document.getElementById('markedit-workspace-column');
  const mainArea = document.getElementById('markedit-main-area');
  const host = workspaceCol ?? document.body;

  const existing = document.getElementById(CARD_ID);
  if (existing !== null) {
    cardRoot = existing;
    updateFrontmatterCard();
    return existing;
  }

  collapsedState = readCollapsedPreference();

  const card = createElement('section', 'markedit-frontmatter-card');
  card.id = CARD_ID;
  card.setAttribute('aria-label', 'Document Properties');

  const header = createElement('div', 'markedit-frontmatter-header', card);
  cardToggleBtn = createElement('button', 'markedit-frontmatter-toggle', header, '▸ Properties');
  cardToggleBtn.type = 'button';

  cardSummaryEl = createElement('span', 'markedit-frontmatter-summary', header, '');
  cardAddBtn = createElement('button', 'markedit-frontmatter-add-btn', header, '+ Add Properties');
  cardAddBtn.type = 'button';

  cardBodyEl = createElement('div', 'markedit-frontmatter-body', card);
  cardBodyEl.hidden = true;

  const grid = createElement('div', 'markedit-frontmatter-grid', cardBodyEl);

  const makeField = (labelText: string, inputEl: HTMLInputElement | HTMLSelectElement) => {
    const wrap = createElement('label', 'markedit-frontmatter-field', grid);
    createElement('span', 'markedit-frontmatter-label', wrap, labelText);
    wrap.appendChild(inputEl);
  };

  titleInput = createElement('input', 'markedit-chrome-input markedit-frontmatter-input');
  titleInput.type = 'text';
  titleInput.placeholder = 'Document title';
  makeField('Title', titleInput);

  authorInput = createElement('input', 'markedit-chrome-input markedit-frontmatter-input');
  authorInput.type = 'text';
  authorInput.placeholder = 'Author name';
  makeField('Author', authorInput);

  dateInput = createElement('input', 'markedit-chrome-input markedit-frontmatter-input');
  dateInput.type = 'text';
  dateInput.placeholder = 'YYYY-MM-DD';
  makeField('Date', dateInput);

  tagsInput = createElement('input', 'markedit-chrome-input markedit-frontmatter-input');
  tagsInput.type = 'text';
  tagsInput.placeholder = 'notes, spec, release';
  makeField('Tags', tagsInput);

  syntaxSelect = createElement('select', 'markedit-chrome-input markedit-frontmatter-input');
  for (const [val, label] of [
    ['', 'Default (App Setting)'],
    ['extended', 'Extended'],
    ['super', 'SuperMark Format'],
    ['gfm', 'GFM'],
    ['commonmark', 'CommonMark'],
  ]) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = label;
    syntaxSelect.appendChild(opt);
  }
  makeField('Syntax', syntaxSelect);

  extraNoteEl = createElement('div', 'markedit-frontmatter-extra-note', cardBodyEl, '');
  extraNoteEl.hidden = true;

  const commitFromFields = () => {
    if (syncingDom) {
      return;
    }
    const editor = tryGetEditor();
    if (editor === null) {
      return;
    }
    const tags = (tagsInput?.value ?? '')
      .split(',')
      .map(t => t.trim())
      .filter(t => t.length > 0);
    applyFrontmatterProperties(editor, {
      title: titleInput?.value ?? '',
      author: authorInput?.value ?? '',
      date: dateInput?.value ?? '',
      tags,
      syntax: syntaxSelect?.value ?? '',
      extraLines: latestExtraLines,
    });
    updateFrontmatterCard();
  };

  for (const el of [titleInput, authorInput, dateInput, tagsInput]) {
    el.addEventListener('change', commitFromFields);
  }
  syntaxSelect.addEventListener('change', commitFromFields);

  cardToggleBtn.addEventListener('click', () => {
    const editor = tryGetEditor();
    if (editor !== null && !parseFrontmatterBlock(editor.state.doc.toString()).hasFrontmatter) {
      collapsedState = false;
      writeCollapsedPreference(false);
      applyFrontmatterProperties(editor, {
        title: '',
        author: '',
        date: new Date().toISOString().slice(0, 10),
        tags: [],
        syntax: '',
        extraLines: [],
      });
    } else {
      collapsedState = !collapsedState;
      writeCollapsedPreference(collapsedState);
    }
    updateFrontmatterCard();
  });

  cardAddBtn.addEventListener('click', () => {
    const editor = tryGetEditor();
    if (editor === null) {
      return;
    }
    collapsedState = false;
    writeCollapsedPreference(false);
    applyFrontmatterProperties(editor, {
      title: '',
      author: '',
      date: new Date().toISOString().slice(0, 10),
      tags: [],
      syntax: '',
      extraLines: [],
    });
    updateFrontmatterCard();
    titleInput?.focus();
  });

  if (mainArea !== null && mainArea.parentElement === host) {
    host.insertBefore(card, mainArea);
  } else {
    host.appendChild(card);
  }
  cardRoot = card;

  if (!cardListenersAttached) {
    cardListenersAttached = true;
    window.addEventListener('markedit-selection-change', scheduleFrontmatterRefresh);
    window.addEventListener('markedit-editor-reset', () => updateFrontmatterCard());
    onDocumentPathChange(() => updateFrontmatterCard());
  }

  updateFrontmatterCard();
  return card;
}
