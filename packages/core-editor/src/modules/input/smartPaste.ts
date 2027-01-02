import { syntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { isMarkdownFilePath } from '../../common/documentKind';
import { getDocumentPath } from '../../common/documentPath';
import { formatMarkdownTable } from '../commands/tableCommands';
import { scrollCaretToVisible } from '../selection';
import { htmlTableToMarkdown, isShiftPasteBypassActive } from './pasteTable';

const BARE_URL_RE = /^(?:https?:\/\/|mailto:)[^\s<>()]+$/i;
const SAFE_LINK_HREF_RE = /^(?:https?:\/\/|mailto:|#|\/|\.\.?\/)/i;
const SEMANTIC_HTML_RE = /<(?:h[1-6]|strong|b|em|i|del|s|strike|mark|code|pre|a|img|ul|ol|li|blockquote|hr|table|input)\b/i;

function isInsideCodeContext(state: EditorState, pos: number): boolean {
  let node: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(state).resolveInner(pos, -1);
  while (node !== null) {
    if (node.name === 'FencedCode' || node.name === 'CodeBlock' || node.name === 'InlineCode') {
      return true;
    }
    node = node.parent;
  }
  return false;
}

/**
 * Wraps the selected text as a Markdown link when the pasted text is a bare URL.
 * Returns `null` when the selection is empty, already a link/URL, or clipboard is not a URL.
 */
export function smartPasteUrlOverSelection(selectedText: string, clipboardText: string): string | null {
  const url = clipboardText.trim();
  if (!BARE_URL_RE.test(url)) {
    return null;
  }
  if (selectedText.trim().length === 0) {
    return null;
  }
  if (selectedText.includes('\n')) {
    return null;
  }
  const lead = selectedText.slice(0, selectedText.length - selectedText.trimStart().length);
  const trail = selectedText.slice(selectedText.trimEnd().length);
  const inner = selectedText.trim();
  // Avoid double-wrapping an existing Markdown link or raw URL.
  if (BARE_URL_RE.test(inner) || /^\[[^\]]*\]\([^)]*\)$/.test(inner)) {
    return null;
  }
  return `${lead}[${inner}](${url})${trail}`;
}

/**
 * Parses a single RFC-4180 CSV line supporting double-quoted fields and escaped `""`.
 */
function parseCsvLine(line: string): string[] | null {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"') {
      if (current.length > 0) {
        return null;
      }
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current.trim().replace(/\|/g, '\\|'));
      current = '';
    } else {
      current += ch;
    }
  }
  if (inQuotes) {
    return null;
  }
  fields.push(current.trim().replace(/\|/g, '\\|'));
  return fields;
}

/**
 * Converts consistent multi-line CSV clipboard text (≥2 rows, ≥2 columns) into a Markdown table.
 */
export function csvToMarkdownTable(text: string): string | null {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized.includes(',') || normalized.includes('\t')) {
    return null;
  }
  const lines = normalized.split('\n').filter(line => line.trim().length > 0);
  if (lines.length < 2) {
    return null;
  }
  // Ignore existing Markdown pipe tables.
  if (lines.every(line => line.trim().startsWith('|') && line.trim().endsWith('|'))) {
    return null;
  }
  // Avoid converting regular prose paragraphs that happen to contain commas.
  if (lines.some(line => line.length > 240 && !line.includes('"'))) {
    return null;
  }

  const rows: string[][] = [];
  let expectedCols = -1;
  for (const line of lines) {
    const cols = parseCsvLine(line);
    if (cols === null || cols.length < 2) {
      return null;
    }
    if (expectedCols === -1) {
      expectedCols = cols.length;
    } else if (cols.length !== expectedCols) {
      return null;
    }
    rows.push(cols);
  }

  return formatMarkdownTable(rows).text;
}

function convertInlineChildren(node: Node, listDepth: number): string {
  let out = '';
  node.childNodes.forEach(child => {
    out += convertNodeToMarkdown(child, listDepth);
  });
  return out;
}

function convertListToMarkdown(listEl: Element, ordered: boolean, depth: number): string {
  const indent = '  '.repeat(depth);
  const lines: string[] = [];
  let index = 1;

  for (const child of Array.from(listEl.children)) {
    if (child.tagName.toLowerCase() !== 'li') {
      continue;
    }
    const checkbox = child.querySelector(':scope > input[type="checkbox"]');
    let marker = ordered ? `${index}. ` : '- ';
    if (checkbox !== null) {
      marker = checkbox.hasAttribute('checked') ? '- [x] ' : '- [ ] ';
    }

    const nestedLists: Element[] = [];
    let body = '';
    child.childNodes.forEach(sub => {
      if (sub.nodeType === 1) {
        const el = sub as Element;
        const tag = el.tagName.toLowerCase();
        if (tag === 'input' && el.getAttribute('type') === 'checkbox') {
          return;
        }
        if (tag === 'ul' || tag === 'ol') {
          nestedLists.push(el);
          return;
        }
      }
      body += convertNodeToMarkdown(sub, depth + 1);
    });

    const trimmedBody = body.replace(/\s+/g, ' ').trim();
    lines.push(`${indent}${marker}${trimmedBody}`);
    for (const nested of nestedLists) {
      const nestedMd = convertListToMarkdown(nested, nested.tagName.toLowerCase() === 'ol', depth + 1);
      if (nestedMd.length > 0) {
        lines.push(nestedMd);
      }
    }
    index += 1;
  }

  return lines.join('\n');
}

function convertNodeToMarkdown(node: Node, listDepth: number): string {
  if (node.nodeType === 3) {
    return node.textContent ?? '';
  }
  if (node.nodeType !== 1) {
    return '';
  }

  const el = node as Element;
  const tag = el.tagName.toLowerCase();

  switch (tag) {
    case 'script':
    case 'style':
    case 'noscript':
    case 'meta':
    case 'link':
      return '';
    case 'br':
      return '\n';
    case 'hr':
      return '\n\n---\n\n';
    case 'h1':
    case 'h2':
    case 'h3':
    case 'h4':
    case 'h5':
    case 'h6': {
      const level = Number(tag.charAt(1));
      const text = convertInlineChildren(el, listDepth).replace(/\s+/g, ' ').trim();
      return text.length > 0 ? `\n\n${'#'.repeat(level)} ${text}\n\n` : '';
    }
    case 'p':
    case 'div':
    case 'section':
    case 'article': {
      const inner = convertInlineChildren(el, listDepth).trim();
      return inner.length > 0 ? `\n\n${inner}\n\n` : '';
    }
    case 'strong':
    case 'b': {
      const inner = convertInlineChildren(el, listDepth).trim();
      return inner.length > 0 ? `**${inner}**` : '';
    }
    case 'em':
    case 'i': {
      const inner = convertInlineChildren(el, listDepth).trim();
      return inner.length > 0 ? `*${inner}*` : '';
    }
    case 'del':
    case 's':
    case 'strike': {
      const inner = convertInlineChildren(el, listDepth).trim();
      return inner.length > 0 ? `~~${inner}~~` : '';
    }
    case 'mark': {
      const inner = convertInlineChildren(el, listDepth).trim();
      return inner.length > 0 ? `==${inner}==` : '';
    }
    case 'code': {
      if (el.parentElement?.tagName.toLowerCase() === 'pre') {
        return el.textContent;
      }
      const raw = el.textContent;
      if (raw.length === 0) {
        return '';
      }
      const tick = raw.includes('`') ? '``' : '`';
      return `${tick}${raw}${tick}`;
    }
    case 'pre': {
      const codeEl = el.querySelector('code');
      const className = codeEl?.getAttribute('class') ?? '';
      const langMatch = /(?:^|\s)(?:language|lang)-([a-zA-Z0-9_+-]+)/.exec(className);
      const lang = langMatch !== null ? langMatch[1] : '';
      const raw = (codeEl !== null ? codeEl.textContent : el.textContent).replace(/\n$/, '');
      const fence = raw.includes('```') ? '~~~~' : '```';
      return `\n\n${fence}${lang}\n${raw}\n${fence}\n\n`;
    }
    case 'a': {
      const href = (el.getAttribute('href') ?? '').trim();
      const text = convertInlineChildren(el, listDepth).replace(/\s+/g, ' ').trim();
      if (href.length === 0 || !SAFE_LINK_HREF_RE.test(href)) {
        return text;
      }
      if (text.length === 0) {
        return href;
      }
      if (text === href) {
        return href;
      }
      return `[${text}](${href})`;
    }
    case 'img': {
      const src = (el.getAttribute('src') ?? '').trim();
      if (src.length === 0 || src.startsWith('data:')) {
        return '';
      }
      const alt = (el.getAttribute('alt') ?? '').replace(/[[\]]/g, '').trim();
      return `![${alt}](${src})`;
    }
    case 'blockquote': {
      const inner = convertInlineChildren(el, listDepth).trim();
      if (inner.length === 0) {
        return '';
      }
      const quoted = inner
        .split('\n')
        .map(line => (line.trim().length > 0 ? `> ${line}` : '>'))
        .join('\n');
      return `\n\n${quoted}\n\n`;
    }
    case 'ul':
      return `\n\n${convertListToMarkdown(el, false, listDepth)}\n\n`;
    case 'ol':
      return `\n\n${convertListToMarkdown(el, true, listDepth)}\n\n`;
    case 'table': {
      const tableMd = htmlTableToMarkdown(el.outerHTML);
      return tableMd !== null ? `\n\n${tableMd}\n\n` : convertInlineChildren(el, listDepth);
    }
    default:
      return convertInlineChildren(el, listDepth);
  }
}

/**
 * Converts semantic HTML clipboard content (headings, emphasis, links, images, lists,
 * blockquotes, code blocks, horizontal rules, tables) into clean Markdown.
 * Returns `null` when the HTML contains no meaningful formatting beyond plain text.
 */
export function htmlToMarkdown(html: string): string | null {
  if (!SEMANTIC_HTML_RE.test(html) || typeof DOMParser === 'undefined') {
    return null;
  }

  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const raw = convertInlineChildren(parsed.body, 0);
  const cleaned = raw
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (cleaned.length === 0) {
    return null;
  }
  const plainText = parsed.body.textContent.replace(/\s+/g, ' ').trim();
  // Skip conversion if HTML produced identical output without adding Markdown syntax.
  if (cleaned === plainText) {
    return null;
  }
  return cleaned;
}

export const smartPasteHandler = EditorView.domEventHandlers({
  paste(event, view) {
    if (view.state.readOnly) {
      return false;
    }
    if (isShiftPasteBypassActive()) {
      return false;
    }
    if (!isMarkdownFilePath(getDocumentPath())) {
      return false;
    }

    const clipboard = event.clipboardData;
    if (clipboard === null) {
      return false;
    }

    const sel = view.state.selection.main;
    if (isInsideCodeContext(view.state, sel.from)) {
      return false;
    }

    const plain = clipboard.getData('text/plain');

    // 1. Wrap selected text with pasted URL -> [selected](url)
    if (!sel.empty && plain.length > 0) {
      const selected = view.state.sliceDoc(sel.from, sel.to);
      const linked = smartPasteUrlOverSelection(selected, plain);
      if (linked !== null) {
        event.preventDefault();
        view.dispatch({
          changes: { from: sel.from, to: sel.to, insert: linked },
          selection: EditorSelection.cursor(sel.from + linked.length),
          userEvent: 'input.paste',
        });
        scrollCaretToVisible();
        return true;
      }
    }

    // Do not intercept clipboard items carrying image files (let pasteImageHandler handle them).
    const hasImageFile = Array.from(clipboard.files).some(file => file.type.startsWith('image/'));
    if (hasImageFile) {
      return false;
    }

    // 2. Semantic HTML -> Markdown
    const html = clipboard.getData('text/html');
    if (html.length > 0) {
      const markdown = htmlToMarkdown(html);
      if (markdown !== null) {
        event.preventDefault();
        view.dispatch({
          changes: { from: sel.from, to: sel.to, insert: markdown },
          selection: EditorSelection.cursor(sel.from + markdown.length),
          userEvent: 'input.paste',
        });
        scrollCaretToVisible();
        return true;
      }
    }

    // 3. CSV -> Markdown table
    if (plain.length > 0) {
      const csvTable = csvToMarkdownTable(plain);
      if (csvTable !== null) {
        event.preventDefault();
        view.dispatch({
          changes: { from: sel.from, to: sel.to, insert: csvTable },
          selection: EditorSelection.cursor(sel.from + csvTable.length),
          userEvent: 'input.paste',
        });
        scrollCaretToVisible();
        return true;
      }
    }

    return false;
  },
});
