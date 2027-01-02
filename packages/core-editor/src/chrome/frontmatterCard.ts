import { EditorView } from '@codemirror/view';
import { isMarkdownFilePath } from '../common/documentKind';
import { getDocumentPath } from '../common/documentPath';
import { tryGetEditor } from '../common/utils';
import { createButton, createElement, setupModalTitleBar } from './utils';
import { t } from './i18n';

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

export function removeFrontmatterBlock(view: EditorView): boolean {
  const docText = view.state.doc.toString();
  const parsed = parseFrontmatterBlock(docText);
  if (!parsed.hasFrontmatter) {
    return false;
  }
  let removeTo = parsed.to;
  while (removeTo < docText.length && (docText[removeTo] === '\r' || docText[removeTo] === '\n')) {
    removeTo += 1;
  }
  view.dispatch({
    changes: { from: parsed.from, to: removeTo, insert: '' },
  });
  return true;
}

export function hasActiveDocumentFrontmatter(): boolean {
  if (!isMarkdownFilePath(getDocumentPath())) {
    return false;
  }
  const editor = tryGetEditor();
  if (editor === null) {
    return false;
  }
  return parseFrontmatterBlock(editor.state.doc.toString()).hasFrontmatter;
}

export interface FrontmatterModalOptions {
  onClose: () => void;
}

export function createFrontmatterModal(options: FrontmatterModalOptions): {
  element: HTMLElement;
  focus(): void;
  close(): void;
} {
  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop markedit-frontmatter-modal-backdrop');
  const dialog = createElement('div', 'markedit-chrome-panel markedit-frontmatter-modal', backdrop);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', t('Document Properties (YAML)'));

  let closed = false;
  const close = () => {
    if (closed) {
      return;
    }
    closed = true;
    document.removeEventListener('keydown', onKeyDown, true);
    backdrop.remove();
    options.onClose();
  };

  const titleRow = createElement('div', 'markedit-chrome-modal-header markedit-frontmatter-modal-header', dialog);
  const titleEl = createElement('div', 'markedit-chrome-modal-title', titleRow, t('Document Properties (YAML)'));
  setupModalTitleBar(titleRow, titleEl, close);

  const bodyEl = createElement('div', 'markedit-frontmatter-modal-body', dialog);
  const grid = createElement('div', 'markedit-frontmatter-grid', bodyEl);

  const makeField = (labelText: string, inputEl: HTMLElement, parent: HTMLElement = grid) => {
    const wrap = createElement('label', 'markedit-frontmatter-field', parent);
    createElement('span', 'markedit-frontmatter-label', wrap, labelText);
    wrap.appendChild(inputEl);
    return wrap;
  };

  const titleInput = createElement('input', 'markedit-chrome-input markedit-frontmatter-input');
  titleInput.type = 'text';
  titleInput.placeholder = t('Document title');
  makeField(t('Title'), titleInput);

  const authorInput = createElement('input', 'markedit-chrome-input markedit-frontmatter-input');
  authorInput.type = 'text';
  authorInput.placeholder = t('Author name');
  makeField(t('Author'), authorInput);

  const dateWrap = createElement('div', 'markedit-frontmatter-date-row');
  const dateInput = createElement('input', 'markedit-chrome-input markedit-frontmatter-input', dateWrap);
  dateInput.type = 'text';
  dateInput.placeholder = t('YYYY-MM-DD');
  const todayBtn = createButton(t('Today'), () => {
    dateInput.value = new Date().toISOString().slice(0, 10);
    dateInput.focus();
  }, 'markedit-chrome-button markedit-frontmatter-today-btn');
  dateWrap.appendChild(todayBtn);
  makeField(t('Date'), dateWrap);

  const tagsInput = createElement('input', 'markedit-chrome-input markedit-frontmatter-input');
  tagsInput.type = 'text';
  tagsInput.placeholder = t('notes, spec, release');
  makeField(t('Tags'), tagsInput);

  const syntaxSelect = createElement('select', 'markedit-chrome-input markedit-frontmatter-input');
  for (const [val, label] of [
    ['', 'Default (App Setting)'],
    ['extended', 'Extended'],
    ['super', 'SuperMark Format'],
    ['gfm', 'GFM'],
    ['commonmark', 'CommonMark'],
  ]) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = t(label);
    syntaxSelect.appendChild(opt);
  }
  makeField(t('Syntax'), syntaxSelect);

  const extraTextarea = createElement('textarea', 'markedit-chrome-input markedit-frontmatter-input markedit-frontmatter-extra-textarea');
  extraTextarea.rows = 4;
  extraTextarea.placeholder = 'key: value\n# Additional YAML lines preserved at top';
  extraTextarea.spellcheck = false;
  makeField(t('Custom YAML'), extraTextarea, bodyEl);

  const editor = tryGetEditor();
  const parsed = editor !== null
    ? parseFrontmatterBlock(editor.state.doc.toString())
    : {
      hasFrontmatter: false,
      from: 0,
      to: 0,
      properties: { title: '', author: '', date: '', tags: [], syntax: '', extraLines: [] },
    };

  titleInput.value = parsed.properties.title;
  authorInput.value = parsed.properties.author;
  dateInput.value = parsed.properties.date;
  tagsInput.value = parsed.properties.tags.join(', ');
  syntaxSelect.value = parsed.properties.syntax;
  extraTextarea.value = parsed.properties.extraLines.join('\n');

  const applyChanges = () => {
    const activeEditor = tryGetEditor();
    if (activeEditor === null) {
      close();
      return;
    }
    const tags = tagsInput.value
      .split(',')
      .map(t => t.trim())
      .filter(t => t.length > 0);
    const rawExtra = extraTextarea.value.replace(/\r\n/g, '\n');
    const extraLines = rawExtra.length === 0 ? [] : rawExtra.split('\n');
    applyFrontmatterProperties(activeEditor, {
      title: titleInput.value,
      author: authorInput.value,
      date: dateInput.value,
      tags,
      syntax: syntaxSelect.value,
      extraLines,
    });
    window.dispatchEvent(new CustomEvent('markedit-frontmatter-changed'));
    close();
    activeEditor.focus();
  };

  const footer = createElement('div', 'markedit-frontmatter-modal-footer', dialog);
  const footerLeft = createElement('div', 'markedit-frontmatter-modal-footer-left', footer);
  if (parsed.hasFrontmatter) {
    const removeBtn = createButton(t('Remove YAML'), () => {
      const activeEditor = tryGetEditor();
      if (activeEditor !== null) {
        removeFrontmatterBlock(activeEditor);
        window.dispatchEvent(new CustomEvent('markedit-frontmatter-changed'));
      }
      close();
      activeEditor?.focus();
    }, 'markedit-chrome-button markedit-frontmatter-remove-btn');
    footerLeft.appendChild(removeBtn);
  }

  const footerRight = createElement('div', 'markedit-frontmatter-modal-footer-right', footer);
  const cancelBtn = createButton(t('Cancel'), close, 'markedit-chrome-button');
  const applyBtn = createButton(t('Apply'), applyChanges, 'markedit-chrome-button markedit-chrome-action-button');
  footerRight.append(cancelBtn, applyBtn);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      applyChanges();
    }
  };
  document.addEventListener('keydown', onKeyDown, true);

  backdrop.addEventListener('mousedown', event => {
    if (event.target === backdrop) {
      close();
    }
  });

  return {
    element: backdrop,
    focus() {
      titleInput.focus();
      titleInput.select();
    },
    close,
  };
}
