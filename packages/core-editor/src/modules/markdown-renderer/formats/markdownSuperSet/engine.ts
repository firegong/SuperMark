import { escapeHtml } from '../../utils';
import { getCitation, type CitationEntry } from '../../../completion/citationCompletion';
import { imageExtensions, wikiHref } from './inline';
import { renderMathWithPlugin } from '../../plugins/registry';
import { registerBuiltinRendererPlugins } from '../../plugins/builtin';
import { renderMermaidToSvg } from '../../plugins/mermaidPlugin';
import { highlightCode } from '../../plugins/codeHighlightPlugin';
import type { MarkdownBlockPlugin, MarkdownRendererEngine, MarkdownRenderOptions } from '../../types';
import { blockAttributes, isFenceOpen, isBlank, renderBlocks, leadingSpaces } from './blocks';
import { parseInline } from './inline';
import { NATIVE_RENDER_CHAR_THRESHOLD, tryRenderMarkdownNative } from './preview';
import {
  defaultCrossRefLabels,
  group,
  normalizeLabel,
  placeholderEnd,
  placeholderStart,
  slugifyUnicode,
  type SourceLine,
  type SuperContext,
  type SuperMarkdownOptions,
} from './context';

/**
 * SuperMarkdown renderer: MultiMarkdown 6 as the base, extended with Pandoc, markdown-it (GFM)
 * and Obsidian syntax, plus the SuperMarkdown additions (merged table cells, executable and
 * diagram chunks, fenced divs, tabs, includes, variables, keyboard keys, extended task states).
 */

registerBuiltinRendererPlugins();

const placeholderPattern = new RegExp(`${placeholderStart}([XTE]):([^${placeholderEnd}]*)${placeholderEnd}`, 'g');
// Keys in any script (`title: …`), not only ASCII.
const metadataKeyPattern = /^([\p{L}\p{N}_][\p{L}\p{N} _.-]{0,40}?):(?:[ \t]+(.*))?$/u;

interface Metadata {
  entries: { key: string; value: string }[];
  remaining: SourceLine[];
}

function toLines(text: string, lineOffset: number | null): SourceLine[] {
  return text
    .replace(/[]/g, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((raw, index) => ({
      // Expand leading tabs to 4 spaces so indentation rules work on spaces only.
      text: raw.replace(/^[ \t]+/, ws => ws.replace(/\t/g, '    ')),
      line: lineOffset ?? index,
    }));
}

function metadataKey(key: string): string {
  return key.toLowerCase().replace(/\s+/g, '');
}

/** Pandoc YAML (`---` … `---`/`...`) or MultiMarkdown `Key: Value` metadata at the top. */
function extractMetadata(lines: SourceLine[]): Metadata {
  const entries: { key: string; value: string }[] = [];

  if (lines.length > 0 && lines[0].text.trim() === '---') {
    const end = lines.findIndex((line, index) => index > 0 && /^(---|\.\.\.)\s*$/.test(line.text));
    if (end === -1) {
      return { entries, remaining: lines };
    }

    for (const line of lines.slice(1, end)) {
      // Top-level scalar keys only; nested YAML is shown but not used for variables.
      const match = /^([\p{L}\p{N}_.-][\p{L}\p{N}_ .-]*?):[ \t]*(.*)$/u.exec(line.text);
      if (match !== null && !/^\s/.test(line.text)) {
        entries.push({ key: match[1], value: match[2].trim().replace(/^(["'])(.*)\1$/, '$2') });
      }
    }

    return { entries, remaining: lines.slice(end + 1) };
  }

  let cursor = 0;
  while (cursor < lines.length && !isBlank(lines[cursor].text)) {
    const match = metadataKeyPattern.exec(lines[cursor].text);
    if (match !== null) {
      entries.push({ key: match[1].trim(), value: (group(match, 2) ?? '').trim() });
    } else if (entries.length > 0 && /^\s+\S/.test(lines[cursor].text)) {
      const last = entries[entries.length - 1];
      last.value = `${last.value} ${lines[cursor].text.trim()}`.trim();
    } else {
      return { entries: [], remaining: lines };
    }
    cursor += 1;
  }

  if (entries.length === 0) {
    return { entries: [], remaining: lines };
  }

  return { entries, remaining: lines.slice(cursor) };
}

function joinPath(from: string | null, path: string): string {
  if (/^([A-Za-z]:[\\/]|\/)/.test(path) || from === null) {
    return path;
  }

  const base = from.replace(/[\\/][^\\/]*$/, '');
  const parts = `${base === from ? '' : `${base}/`}${path}`.split(/[\\/]+/);
  const resolved: string[] = [];
  for (const part of parts) {
    if (part === '..' && resolved.length > 0 && resolved[resolved.length - 1] !== '..') {
      resolved.pop();
    } else if (part !== '.') {
      resolved.push(part);
    }
  }
  return resolved.join('/');
}

const importDirectivePattern = /^@(include|import)[ \t]+(.+?)[ \t]*$/;

const IMPORT_IMAGE_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico',
]);

const IMPORT_DIAGRAM_EXTENSIONS: Record<string, string | undefined> = {
  mmd: 'mermaid',
  mermaid: 'mermaid',
  puml: 'plantuml',
  plantuml: 'plantuml',
  d2: 'd2',
  dot: 'dot',
  gv: 'dot',
};

const IMPORT_MARKDOWN_EXTENSIONS = new Set([
  'md', 'markdown', 'mdown', 'mkd', 'mkdn',
]);

const IMPORT_CODE_LANGUAGE_MAP: Record<string, string | undefined> = {
  rs: 'rust',
  ts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  py: 'python',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  go: 'go',
  java: 'java',
  kt: 'kotlin',
  swift: 'swift',
  dart: 'dart',
  rb: 'ruby',
  php: 'php',
  sh: 'bash',
  bash: 'bash',
  zsh: 'zsh',
  sql: 'sql',
  json: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  xml: 'xml',
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'scss',
  txt: 'text',
  log: 'text',
  ini: 'ini',
  conf: 'text',
  diff: 'diff',
  patch: 'diff',
};

interface ParsedImportDirective {
  kind: 'include' | 'import';
  path: string;
  attrs: Record<string, string | undefined>;
}

function parseImportAttributes(raw: string): Record<string, string | undefined> {
  const attrs: Record<string, string | undefined> = {};
  const attrRegex = /([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s,}]+))/g;
  let match: RegExpExecArray | null = attrRegex.exec(raw);
  while (match !== null) {
    const groups = match as unknown as (string | undefined)[];
    const val = groups[2] ?? groups[3] ?? groups[4];
    attrs[match[1].toLowerCase()] = val;
    match = attrRegex.exec(raw);
  }
  return attrs;
}

function parseIncludeOrImportLine(text: string): ParsedImportDirective | null {
  const match = importDirectivePattern.exec(text);
  if (match === null) {
    return null;
  }
  const kind = match[1] as 'include' | 'import';
  let remainder = match[2].trim();
  let attrs: Record<string, string | undefined> = {};

  if (kind === 'import') {
    const braced = /^(.*?)[ \t]+\{([^}]*)\}[ \t]*$/.exec(remainder);
    if (braced !== null) {
      remainder = braced[1].trim();
      attrs = parseImportAttributes(braced[2]);
    }
  }

  const path = remainder.replace(/^(["'])(.*)\1$/, '$2').trim();
  if (path.length === 0) {
    return null;
  }
  return { kind, path, attrs };
}

function sliceImportedLines(content: string, attrs: Record<string, string | undefined>): string {
  const beginRaw = attrs.line_begin ?? attrs.linebegin ?? attrs.from;
  const endRaw = attrs.line_end ?? attrs.lineend ?? attrs.to;
  if (beginRaw === undefined && endRaw === undefined) {
    return content;
  }
  const allLines = content.split(/\r?\n/);
  const startLine = beginRaw !== undefined ? Math.max(1, parseInt(beginRaw, 10) || 1) : 1;
  const endLine = endRaw !== undefined ? Math.min(allLines.length, parseInt(endRaw, 10) || allLines.length) : allLines.length;
  if (startLine > endLine) {
    return '';
  }
  return allLines.slice(startLine - 1, endLine).join('\n');
}

function parseCsvLine(line: string, delimiter: string): string[] {
  if (delimiter === '\t') {
    return line.split('\t').map(cell => cell.trim());
  }
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function delimitedToMarkdownTable(content: string, delimiter: ',' | '\t'): string {
  const rawLines = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter(l => l.trim().length > 0);
  if (rawLines.length === 0) {
    return '';
  }
  const rows = rawLines.map(line => parseCsvLine(line, delimiter).map(cell => cell.replace(/\|/g, '\\|')));
  const colCount = Math.max(1, ...rows.map(r => r.length));
  const normalize = (row: string[]) => Array.from({ length: colCount }, (_, i) => row[i] ?? '');
  const header = normalize(rows[0]);
  const separator = Array.from({ length: colCount }, () => '---');
  const body = rows.slice(1).map(normalize);
  return [
    `| ${header.join(' | ')} |`,
    `| ${separator.join(' | ')} |`,
    ...body.map(r => `| ${r.join(' | ')} |`),
  ].join('\n');
}

function wrapFencedBlock(content: string, lang: string): string {
  let maxBackticks = 2;
  const matches = content.match(/`+/g);
  if (matches !== null) {
    for (const run of matches) {
      maxBackticks = Math.max(maxBackticks, run.length);
    }
  }
  const fence = '`'.repeat(maxBackticks + 1);
  return `${fence}${lang}\n${content.replace(/\n$/, '')}\n${fence}`;
}

/** Expands `@include path` and `@import "path"` lines outside code blocks (§27). */
function expandIncludes(lines: SourceLine[], fromPath: string | null, stack: string[], context: SuperContext): SourceLine[] {
  const result: SourceLine[] = [];
  let fence: string | null = null;

  for (const line of lines) {
    if (fence !== null) {
      if (new RegExp(`^ {0,3}${fence[0] === '`' ? '`' : '~'}{${fence.length},}\\s*$`).test(line.text)) {
        fence = null;
      }
      result.push(line);
      continue;
    }

    const open = isFenceOpen(line.text);
    if (open !== null) {
      fence = open.fence;
      result.push(line);
      continue;
    }

    const parsed = parseIncludeOrImportLine(line.text);
    if (parsed === null) {
      result.push(line);
      continue;
    }

    const { kind, path, attrs } = parsed;
    const ext = path.includes('.') ? (path.split('.').pop() ?? '').toLowerCase() : '';

    // Images imported via `@import "diagram.png"` render as Markdown image links without host text reads.
    if (kind === 'import' && IMPORT_IMAGE_EXTENSIONS.has(ext) && attrs.as === undefined) {
      const alt = attrs.alt ?? (path.split(/[\\/]/).pop() ?? path);
      result.push({ text: `![${alt}](${path})`, line: line.line });
      continue;
    }

    const resolver = context.options.includeResolver;
    if (resolver === undefined) {
      result.push({ ...line, includeError: 'file includes are not available in this preview' });
      continue;
    }

    const fullPath = joinPath(fromPath, path);
    if (stack.includes(fullPath)) {
      result.push({ ...line, includeError: 'circular include' });
      continue;
    }

    const content = resolver(path, fromPath);
    if (content === null) {
      result.push({ ...line, includeError: 'file not found' });
      continue;
    }

    // While host file read is pending (`includeLoader` loading placeholder), render as italic loading text.
    if (/^\*Loading .+…\*$/.test(content.trim())) {
      result.push({ text: content, line: line.line });
      continue;
    }

    if (kind === 'import') {
      const sliced = sliceImportedLines(content, attrs);
      const forcedLang = attrs.as;
      if (forcedLang !== undefined) {
        result.push(...toLines(wrapFencedBlock(sliced, forcedLang), line.line));
        continue;
      }
      const diagramLang: string | undefined = IMPORT_DIAGRAM_EXTENSIONS[ext];
      if (diagramLang !== undefined) {
        result.push(...toLines(wrapFencedBlock(sliced, diagramLang), line.line));
        continue;
      }
      if (ext === 'csv' || ext === 'tsv') {
        const tableMd = delimitedToMarkdownTable(sliced, ext === 'tsv' ? '\t' : ',');
        result.push(...toLines(tableMd, line.line));
        continue;
      }
      if (ext.length > 0 && !IMPORT_MARKDOWN_EXTENSIONS.has(ext)) {
        const codeLang = IMPORT_CODE_LANGUAGE_MAP[ext] ?? ext;
        result.push(...toLines(wrapFencedBlock(sliced, codeLang), line.line));
        continue;
      }
      const included = extractMetadata(toLines(sliced, line.line));
      for (const entry of included.entries) {
        if (!context.metadata.has(metadataKey(entry.key))) {
          context.metadata.set(metadataKey(entry.key), entry.value);
        }
      }
      result.push(...expandIncludes(included.remaining, fullPath, [...stack, fullPath], context));
      continue;
    }

    // `@include path`: included Markdown files keep the include line's number so sync points somewhere sensible.
    const included = extractMetadata(toLines(content, line.line));
    for (const entry of included.entries) {
      if (!context.metadata.has(metadataKey(entry.key))) {
        context.metadata.set(metadataKey(entry.key), entry.value);
      }
    }
    result.push(...expandIncludes(included.remaining, fullPath, [...stack, fullPath], context));
  }

  return result;
}

/** Collects `[ref]: url` and `[^note]: text` definitions so later inline parsing can resolve them. */
function collectDefinitions(lines: SourceLine[], context: SuperContext): void {
  let fence: string | null = null;

  for (let index = 0; index < lines.length; index += 1) {
    const { text } = lines[index];
    if (fence !== null) {
      if (/^ {0,3}(`{3,}|~{3,})\s*$/.test(text) && text.trim()[0] === fence[0] && text.trim().length >= fence.length) {
        fence = null;
      }
      continue;
    }

    const open = isFenceOpen(text);
    if (open !== null) {
      fence = open.fence;
      continue;
    }

    const footnote = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]?(.*)$/.exec(text);
    if (footnote !== null) {
      const body: SourceLine[] = [{ text: footnote[2], line: lines[index].line }];
      lines[index].isDefinition = true;
      let cursor = index + 1;
      let lastBlank = false;
      while (cursor < lines.length) {
        const next = lines[cursor].text;
        if (isBlank(next)) {
          lastBlank = true;
        } else if (leadingSpaces(next) >= 4) {
          lastBlank = false;
        } else if (lastBlank || /^ {0,3}\[\^[^\]\s]+\]:/.test(next)) {
          break;
        }
        // §23: continuation paragraphs are indented by 4 spaces (or a tab).
        body.push({ text: leadingSpaces(next) >= 4 ? next.slice(4) : next, line: lines[cursor].line });
        lines[cursor].isDefinition = true;
        cursor += 1;
      }

      while (body.length > 1 && isBlank(body[body.length - 1].text)) {
        body.pop();
      }
      // Blank lines after a footnote belong to the document again.
      for (let i = cursor - 1; i > index && isBlank(lines[i].text); i -= 1) {
        lines[i].isDefinition = false;
      }

      if (!context.footnoteDefinitions.has(footnote[1])) {
        context.footnoteDefinitions.set(footnote[1], body);
      }
      index = cursor - 1;
      continue;
    }

    const reference = /^ {0,3}\[([^\]^#@][^\]]*)\]:[ \t]*(<[^>]*>|\S+)(?:[ \t]+("[^"]*"|'[^']*'|\([^)]*\)))?[ \t]*$/.exec(text);
    if (reference !== null) {
      const key = normalizeLabel(reference[1]);
      if (!context.references.has(key)) {
        const href = reference[2].startsWith('<') ? reference[2].slice(1, -1) : reference[2];
        context.references.set(key, { href, title: group(reference, 3)?.slice(1, -1) ?? '' });
      }
      lines[index].isDefinition = true;
    }
  }
}

function renderMetadata(entries: { key: string; value: string }[]): string {
  if (entries.length === 0) {
    return '';
  }
  const rows = entries.map(entry => `<tr><th>${escapeHtml(entry.key)}</th><td>${escapeHtml(entry.value)}</td></tr>`).join('');
  return `<div class="markedit-preview-frontmatter"><table>${rows}</table></div>`;
}

function renderBibliography(context: SuperContext): string {
  if (context.citationOrder.length === 0) {
    return '';
  }

  const items = context.citationOrder
    .map(key => {
      const entry = context.citationsMap.get(key) ?? getCitation(key);
      if (entry === undefined) {
        return '';
      }
      const safeKey = escapeHtml(key);
      const authors = entry.authors !== '' ? `${escapeHtml(entry.authors)}. ` : '';
      const year = entry.year !== '' ? `(${escapeHtml(entry.year)}). ` : '';
      const title = entry.title !== '' ? `${escapeHtml(entry.title)}. ` : '';
      const venue = entry.venue !== '' ? `<em>${escapeHtml(entry.venue)}</em>.` : '';
      return `<li id="bib-${safeKey}">${authors}${year}${title}${venue}</li>`;
    })
    .filter(Boolean)
    .join('');

  if (items === '') {
    return '';
  }
  return `<section class="markedit-preview-bibliography msm-bibliography"><hr><h2>References</h2><ol class="msm-bibliography-list">${items}</ol></section>`;
}

function renderFootnotes(context: SuperContext): string {
  if (context.footnoteOrder.length === 0) {
    return '';
  }

  let items = '';
  // Footnotes may reference further footnotes, so the order list can grow while rendering.
  for (let index = 0; index < context.footnoteOrder.length; index += 1) {
    const id = context.footnoteOrder[index];
    const body = context.footnoteDefinitions.get(id) ?? [];
    const safeId = escapeHtml(id);
    items += `<li id="fn-${safeId}" ${blockAttributes(body[0]?.line ?? 0)}>${renderBlocks(body, context)}<a href="#fnref-${safeId}" class="msm-footnote-back" aria-label="Back to reference">↩</a></li>`;
  }

  return `<section class="markedit-preview-footnotes msm-footnotes"><hr><ol>${items}</ol></section>`;
}

/** Hierarchical section numbers (`3.2`) relative to the shallowest heading level used. */
function sectionNumbers(context: SuperContext): string[] {
  const minLevel = Math.min(...context.headings.map(heading => heading.level), 6);
  const counters = [0, 0, 0, 0, 0, 0];
  return context.headings.map(heading => {
    const depth = heading.level - minLevel;
    counters[depth] += 1;
    for (let i = depth + 1; i < counters.length; i += 1) {
      counters[i] = 0;
    }
    return counters.slice(0, depth + 1).map(count => Math.max(count, 1)).join('.');
  });
}

function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, '');
}

function renderToc(context: SuperContext, depth: number): string {
  const headings = context.headings.filter(heading => heading.level <= depth);
  if (headings.length === 0) {
    return '';
  }

  const base = Math.min(...headings.map(heading => heading.level));
  let html = '<nav class="msm-toc-nav"><ul>';
  let level = base;
  let first = true;

  for (const heading of headings) {
    if (heading.level > level) {
      while (level < heading.level) {
        html += '<ul>';
        level += 1;
      }
    } else {
      if (!first) {
        html += '</li>';
      }
      while (level > heading.level) {
        html += '</ul></li>';
        level -= 1;
      }
    }
    html += `<li><a href="#${escapeHtml(heading.id)}">${stripTags(heading.html)}</a>`;
    first = false;
  }

  html += '</li>';
  while (level > base) {
    html += '</ul></li>';
    level -= 1;
  }
  return `${html}</ul></nav>`;
}

/**
 * "Eq. [#eq:energy]" should read "Eq. (1)", not "Eq. Eq. (1)": when the text right before a
 * reference already ends with the label's leading word (Eq., Fig., Table, List, …), drop it.
 */
function omitRepeatedWord(label: string, before: string): string {
  const space = label.indexOf(' ');
  if (space <= 0) {
    return label;
  }

  const word = label.slice(0, space);
  const plainBefore = before.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ');
  return plainBefore.trimEnd().endsWith(word) && /\s$/.test(plainBefore) ? label.slice(space + 1) : label;
}

function resolvePlaceholders(html: string, context: SuperContext): string {
  const numbers = sectionNumbers(context);

  return html.replace(placeholderPattern, (_match, type: string, value: string, offset: number, whole: string) => {
    if (type === 'T') {
      return renderToc(context, parseInt(value, 10) || 3);
    }

    if (type === 'E') {
      const number = context.exampleLabels.get(value);
      return number === undefined
        ? `<span class="msm-error" title="Undefined example">(@${escapeHtml(value)})</span>`
        : `<span class="msm-example-ref">(${number})</span>`;
    }

    const label = context.labels.get(value);
    const safe = escapeHtml(value);
    if (label !== undefined) {
      let text: string;
      switch (label.kind) {
        case 'sec': text = context.crossRefLabels.sec(numbers[label.index] ?? '?'); break;
        case 'heading': text = stripTags((context.headings[label.index] as { html: string } | undefined)?.html ?? value); break;
        case 'fig':
        case 'tbl':
        case 'eq':
        case 'lst':
          text = omitRepeatedWord(context.crossRefLabels[label.kind](label.index), whole.slice(Math.max(0, offset - 80), offset));
      }
      return `<a class="msm-xref" href="#${escapeHtml(label.id)}">${escapeHtml(text)}</a>`;
    }

    const heading = context.headings.find(item => item.id === value);
    if (heading !== undefined) {
      return `<a class="msm-xref" href="#${safe}">${stripTags(heading.html)}</a>`;
    }

    return `<span class="msm-error" title="Undefined reference">[#${safe}]</span>`;
  });
}

export class SuperMarkdownEngine implements MarkdownRendererEngine {
  readonly id = 'super';
  readonly name = 'SuperMark Format';
  readonly standard = 'super';
  private readonly blockPlugins: MarkdownBlockPlugin[] = [];
  private captionGuidelinesEnabled = true;

  setSupermarkCaptionGuidelines(enabled: boolean): void {
    this.captionGuidelinesEnabled = enabled;
  }

  isSupermarkCaptionGuidelinesEnabled(): boolean {
    return this.captionGuidelinesEnabled;
  }

  registerBlockPlugin(plugin: MarkdownBlockPlugin): void {
    this.blockPlugins.push(plugin);
  }

  private createContext(options?: SuperMarkdownOptions): SuperContext {
    const merged: SuperMarkdownOptions = {
      // Front matter is metadata, not content: use its values but keep the block out of the preview.
      enableFrontmatter: false,
      enableTables: true,
      enableTaskLists: true,
      enableStrikethrough: true,
      enableAutolinks: true,
      enableFootnotes: true,
      enableMath: true,
      enableMermaid: true,
      enableCallouts: true,
      enableCodeHighlight: true,
      enableSupermarkCaptionGuidelines: this.captionGuidelinesEnabled,
      outputFormat: 'html',
      ...options,
    };

    const citationsMap = new Map<string, CitationEntry>();
    for (const entry of merged.citations ?? []) {
      citationsMap.set(entry.key, entry);
    }

    return {
      options: merged,
      crossRefLabels: { ...defaultCrossRefLabels, ...merged.crossRefLabels },
      metadata: new Map(),
      execute: false,
      references: new Map(),
      footnoteDefinitions: new Map(),
      footnoteOrder: [],
      citationOrder: [],
      citationsMap,
      headings: [],
      labels: new Map(),
      duplicateLabels: new Set(),
      usedIds: new Map(),
      counters: { fig: 0, tbl: 0, eq: 0, lst: 0, example: 0 },
      exampleLabels: new Map(),
      blockPlugins: [...this.blockPlugins, ...(merged.blockPlugins ?? [])],
      renderMath: (latex, displayMode) => this.renderMath(latex, displayMode),
      renderMermaid: code => this.renderMermaid(code),
      renderNoteEmbed: target => this.renderNoteEmbed(target, merged),
      highlightCode: (code, lang) => highlightCode(code, lang),
    };
  }

  render(markdown: string, options?: MarkdownRenderOptions & SuperMarkdownOptions): string {
    const context = this.createContext(options);
    const metadata = extractMetadata(toLines(markdown, null));
    for (const entry of metadata.entries) {
      context.metadata.set(metadataKey(entry.key), entry.value);
    }

    const documentPath = context.options.documentPath ?? null;
    const lines = expandIncludes(metadata.remaining, documentPath, documentPath === null ? [] : [documentPath], context);
    context.execute = (context.metadata.get('execute') ?? '').toLowerCase() === 'true';
    collectDefinitions(lines, context);

    const header = context.options.enableFrontmatter === false ? '' : renderMetadata(metadata.entries);
    const body = renderBlocks(lines, context);
    const footnotes = renderFootnotes(context);
    const bibliography = renderBibliography(context);
    return resolvePlaceholders(header + body + footnotes + bibliography, context);
  }

  async renderAsync(markdown: string): Promise<string> {
    if (markdown.length >= NATIVE_RENDER_CHAR_THRESHOLD) {
      const nativeHtml = await tryRenderMarkdownNative(markdown);
      if (nativeHtml !== null) {
        return nativeHtml;
      }
    }
    return this.render(markdown);
  }

  renderInline(markdown: string, options?: MarkdownRenderOptions & SuperMarkdownOptions): string {
    const context = this.createContext(options);
    return resolvePlaceholders(parseInline(markdown.replace(/[]/g, ''), context), context);
  }

  renderMath(latex: string, displayMode: boolean): string {
    return renderMathWithPlugin(latex, displayMode);
  }

  renderMermaid(code: string): string {
    return renderMermaidToSvg(code);
  }

  private renderNoteEmbed(rawTarget: string, options: MarkdownRenderOptions & SuperMarkdownOptions): string | null {
    const [rawPathAndSection, ...aliasParts] = rawTarget.split('|');
    const trimmedTarget = rawPathAndSection.trim();
    const hashIdx = trimmedTarget.indexOf('#');
    const rawNotePath = (hashIdx === -1 ? trimmedTarget : trimmedTarget.slice(0, hashIdx)).trim();
    const sectionQuery = hashIdx === -1 ? undefined : trimmedTarget.slice(hashIdx + 1).trim();
    if (rawNotePath.length === 0 || imageExtensions.test(rawNotePath)) {
      return null;
    }

    const resolver = options.includeResolver;
    if (resolver === undefined) {
      return null;
    }

    const fromPath = options.documentPath ?? null;
    const fileCandidate = /\.[A-Za-z0-9]{1,10}$/.test(rawNotePath) ? rawNotePath : `${rawNotePath}.md`;
    const fullPath = joinPath(fromPath, fileCandidate);
    const stack = options.embedStack ?? (fromPath !== null ? [fromPath] : []);

    if (stack.length >= 4 || stack.includes(fullPath)) {
      return `<aside class="msm-note-embed is-error">Circular note embed blocked: <code>${escapeHtml(rawTarget)}</code></aside>`;
    }

    const content = resolver(fileCandidate, fromPath);
    if (content === null) {
      return null;
    }
    if (/^\*Loading .+…\*$/.test(content.trim())) {
      return `<aside class="msm-note-embed is-loading">Loading <code>${escapeHtml(rawNotePath)}</code>…</aside>`;
    }

    const stripped = extractMetadata(toLines(content, null)).remaining.map(line => line.text).join('\n');
    const sliced = sliceMarkdownSection(stripped, sectionQuery);
    const innerHtml = this.render(sliced, {
      ...options,
      documentPath: fullPath,
      embedStack: [...stack, fullPath],
      enableFrontmatter: false,
    });
    const label = aliasParts.length > 0 ? aliasParts.join('|').trim() : trimmedTarget;
    return `<aside class="msm-note-embed"><div class="msm-note-embed-header"><a href="${escapeHtml(wikiHref(trimmedTarget))}" class="msm-wikilink" data-wikilink="${escapeHtml(trimmedTarget)}">${escapeHtml(label)}</a></div><div class="msm-note-embed-body">${innerHtml}</div></aside>`;
  }
}

function sliceMarkdownSection(markdown: string, headingQuery?: string): string {
  if (headingQuery === undefined || headingQuery.length === 0) {
    return markdown;
  }
  const normalizedQuery = headingQuery.replace(/^#/, '').trim().toLowerCase();
  const querySlug = slugifyUnicode(normalizedQuery);
  const lines = markdown.split('\n');
  let startIndex = -1;
  let sectionLevel = 7;
  let fence: string | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (fence !== null) {
      if (/^(?:`{3,}|~{3,})\s*$/.test(trimmed) && trimmed[0] === fence[0] && trimmed.length >= fence.length) {
        fence = null;
      }
      continue;
    }
    const open = isFenceOpen(line);
    if (open !== null) {
      fence = open.fence;
      continue;
    }
    const heading = /^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/.exec(line);
    if (heading === null) {
      continue;
    }
    const level = heading[1].length;
    const title = heading[2].trim();
    if (startIndex === -1) {
      if (title.toLowerCase() === normalizedQuery || slugifyUnicode(title) === querySlug) {
        startIndex = i;
        sectionLevel = level;
      }
    } else if (level <= sectionLevel) {
      return lines.slice(startIndex, i).join('\n');
    }
  }

  return startIndex === -1 ? markdown : lines.slice(startIndex).join('\n');
}
