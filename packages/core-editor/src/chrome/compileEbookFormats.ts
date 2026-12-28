import type {
  CompileAssetPayload,
  CompileProfile,
  EpubNavItem,
  EpubSectionPayload,
} from './compileEngine';

export const KEPUB_EXTRA_CSS = '\nspan.koboSpan { display: inline; }\n';

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const KEPUB_BLOCK_TAGS = new Set([
  'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'dt', 'dd', 'td', 'th',
]);

const KEPUB_SKIP_TAGS = new Set([
  'pre', 'code', 'math', 'svg', 'script', 'style',
]);

function stripIllegalXmlChars(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (
      code === 0x09
      || code === 0x0a
      || code === 0x0d
      || (code >= 0x20 && code <= 0xd7ff)
      || (code >= 0xe000 && code <= 0xfffd)
    ) {
      out += input[i];
    }
  }
  return out;
}

function escapeXml(input: string): string {
  return stripIllegalXmlChars(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtmlAttr(input: string): string {
  return stripIllegalXmlChars(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function serializeNodeToXhtml(node: Node): string {
  if (node.nodeType === 3) {
    return stripIllegalXmlChars(node.nodeValue ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
  if (node.nodeType === 8) {
    return '';
  }
  if (node.nodeType !== 1) {
    return '';
  }
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  let attrs = '';
  for (const attr of Array.from(el.attributes)) {
    attrs += ` ${attr.name}="${escapeHtmlAttr(attr.value)}"`;
  }
  if (VOID_TAGS.has(tag)) {
    return `<${tag}${attrs} />`;
  }
  let inner = '';
  for (const child of Array.from(el.childNodes)) {
    inner += serializeNodeToXhtml(child);
  }
  return `<${tag}${attrs}>${inner}</${tag}>`;
}

function isInsideSkippedOrKoboSpan(el: Element): boolean {
  let cur: Element | null = el;
  while (cur !== null) {
    const tag = cur.tagName.toLowerCase();
    if (KEPUB_SKIP_TAGS.has(tag)) {
      return true;
    }
    if (cur.classList.contains('koboSpan')) {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

/**
 * Instruments XHTML block elements with Kobo `koboSpan` markers required by KEPUB readers
 * for accurate reading position tracking, highlighting, and page counts.
 */
export function instrumentXhtmlForKepub(xhtml: string): string {
  if (typeof DOMParser === 'undefined') {
    return xhtml;
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div id="__kepub_root__">${xhtml}</div>`, 'text/html');
  const root = doc.getElementById('__kepub_root__');
  if (root === null) {
    return xhtml;
  }

  let blockIndex = 0;
  const walk = (parent: Element) => {
    for (const child of Array.from(parent.children)) {
      const tag = child.tagName.toLowerCase();
      if (KEPUB_SKIP_TAGS.has(tag) || child.classList.contains('koboSpan')) {
        continue;
      }
      if (KEPUB_BLOCK_TAGS.has(tag) && !isInsideSkippedOrKoboSpan(child)) {
        blockIndex += 1;
        let segIndex = 0;
        const wrapInlineText = (container: Element) => {
          for (const node of Array.from(container.childNodes)) {
            if (node.nodeType === 3) {
              const text = node.nodeValue ?? '';
              if (text.trim().length === 0) {
                continue;
              }
              segIndex += 1;
              const span = doc.createElement('span');
              span.setAttribute('class', 'koboSpan');
              span.setAttribute('id', `kobo.${blockIndex}.${segIndex}`);
              span.textContent = text;
              container.replaceChild(span, node);
            } else if (node.nodeType === 1) {
              const el = node as Element;
              const childTag = el.tagName.toLowerCase();
              if (KEPUB_SKIP_TAGS.has(childTag) || KEPUB_BLOCK_TAGS.has(childTag) || el.classList.contains('koboSpan')) {
                continue;
              }
              wrapInlineText(el);
            }
          }
        };
        wrapInlineText(child);
      }
      walk(child);
    }
  };

  walk(root);
  let out = '';
  for (const child of Array.from(root.childNodes)) {
    out += serializeNodeToXhtml(child);
  }
  return out;
}

function wrapBase64(b64: string, width = 76): string {
  const clean = b64.replace(/\s+/g, '');
  const lines: string[] = [];
  for (let i = 0; i < clean.length; i += width) {
    lines.push(clean.slice(i, i + width));
  }
  return lines.join('\n');
}

function buildAssetLookupMap(
  assets: CompileAssetPayload[],
  coverAsset: CompileAssetPayload | null,
): Map<string, CompileAssetPayload> {
  const map = new Map<string, CompileAssetPayload>();
  const register = (asset: CompileAssetPayload) => {
    map.set(asset.fileName, asset);
    const base = asset.fileName.split('/').pop();
    if (base !== undefined && base.length > 0) {
      map.set(base, asset);
    }
  };
  if (coverAsset !== null) {
    register(coverAsset);
  }
  for (const a of assets) {
    register(a);
  }
  return map;
}

function resolveAssetBySrc(
  src: string,
  lookup: Map<string, CompileAssetPayload>,
): CompileAssetPayload | undefined {
  const clean = src.replace(/^\.\//, '');
  const exact = lookup.get(clean);
  if (exact !== undefined) {
    return exact;
  }
  const base = clean.split('/').pop();
  return base !== undefined ? lookup.get(base) : undefined;
}

function formatFb2AuthorXml(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return '<author><nickname>Unknown</nickname></author>';
  }
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    const first = escapeXml(parts[0]);
    const last = escapeXml(parts.slice(1).join(' '));
    return `<author><first-name>${first}</first-name><last-name>${last}</last-name></author>`;
  }
  return `<author><nickname>${escapeXml(trimmed)}</nickname></author>`;
}

function renderFb2Inline(node: Node, lookup: Map<string, CompileAssetPayload>): string {
  if (node.nodeType === 3) {
    return escapeXml(node.nodeValue ?? '');
  }
  if (node.nodeType !== 1) {
    return '';
  }
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (tag === 'script' || tag === 'style') {
    return '';
  }
  if (tag === 'br') {
    return '\n';
  }
  if (tag === 'img') {
    const src = el.getAttribute('src') ?? '';
    const asset = resolveAssetBySrc(src, lookup);
    if (asset !== undefined) {
      return `<image l:href="#${escapeXml(asset.id)}"/>`;
    }
    const alt = el.getAttribute('alt') ?? '';
    return escapeXml(alt);
  }
  let inner = '';
  for (const child of Array.from(el.childNodes)) {
    inner += renderFb2Inline(child, lookup);
  }
  if (tag === 'strong' || tag === 'b') {
    return `<strong>${inner}</strong>`;
  }
  if (tag === 'em' || tag === 'i') {
    return `<emphasis>${inner}</emphasis>`;
  }
  if (tag === 'del' || tag === 's' || tag === 'strike') {
    return `<strikethrough>${inner}</strikethrough>`;
  }
  if (tag === 'code' || tag === 'kbd' || tag === 'samp') {
    return `<code>${inner}</code>`;
  }
  if (tag === 'sup') {
    return `<sup>${inner}</sup>`;
  }
  if (tag === 'sub') {
    return `<sub>${inner}</sub>`;
  }
  if (tag === 'a') {
    const href = el.getAttribute('href') ?? '';
    if (href.length > 0) {
      return `<a l:href="${escapeXml(href)}">${inner}</a>`;
    }
    return inner;
  }
  return inner;
}

function renderFb2Blocks(container: Element, lookup: Map<string, CompileAssetPayload>): string {
  const out: string[] = [];
  let pendingInline = '';

  const flushInline = () => {
    const trimmed = pendingInline.trim();
    if (trimmed.length > 0) {
      out.push(`<p>${trimmed}</p>`);
    }
    pendingInline = '';
  };

  for (const node of Array.from(container.childNodes)) {
    if (node.nodeType === 3) {
      pendingInline += escapeXml(node.nodeValue ?? '');
      continue;
    }
    if (node.nodeType !== 1) {
      continue;
    }
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style') {
      continue;
    }
    if (tag === 'h1') {
      flushInline();
      const text = Array.from(el.childNodes).map(n => renderFb2Inline(n, lookup)).join('').trim();
      if (text.length > 0) {
        out.push(`<title><p>${text}</p></title>`);
      }
      continue;
    }
    if (tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
      flushInline();
      const text = Array.from(el.childNodes).map(n => renderFb2Inline(n, lookup)).join('').trim();
      if (text.length > 0) {
        out.push(`<subtitle>${text}</subtitle>`);
      }
      continue;
    }
    if (tag === 'p') {
      flushInline();
      const imgOnly = el.children.length === 1 && el.children[0].tagName.toLowerCase() === 'img' && el.textContent.trim().length === 0;
      if (imgOnly) {
        const src = el.children[0].getAttribute('src') ?? '';
        const asset = resolveAssetBySrc(src, lookup);
        if (asset !== undefined) {
          out.push(`<image l:href="#${escapeXml(asset.id)}"/>`);
          continue;
        }
      }
      const content = Array.from(el.childNodes).map(n => renderFb2Inline(n, lookup)).join('').trim();
      if (content.length > 0) {
        out.push(`<p>${content}</p>`);
      }
      continue;
    }
    if (tag === 'hr') {
      flushInline();
      out.push('<empty-line/>');
      continue;
    }
    if (tag === 'blockquote') {
      flushInline();
      const inner = renderFb2Blocks(el, lookup);
      if (inner.length > 0) {
        out.push(`<cite>${inner}</cite>`);
      }
      continue;
    }
    if (tag === 'pre') {
      flushInline();
      const lines = el.textContent.replace(/\r\n/g, '\n').split('\n');
      for (const line of lines) {
        if (line.length === 0) {
          out.push('<empty-line/>');
        } else {
          out.push(`<p><code>${escapeXml(line)}</code></p>`);
        }
      }
      continue;
    }
    if (tag === 'ul' || tag === 'ol') {
      flushInline();
      const items = Array.from(el.children).filter(c => c.tagName.toLowerCase() === 'li');
      items.forEach((li, idx) => {
        const prefix = tag === 'ol' ? `${idx + 1}. ` : '• ';
        const content = Array.from(li.childNodes).map(n => renderFb2Inline(n, lookup)).join('').trim();
        out.push(`<p>${escapeXml(prefix)}${content}</p>`);
      });
      continue;
    }
    if (tag === 'table') {
      flushInline();
      const rows = Array.from(el.querySelectorAll('tr'));
      const rowXml: string[] = [];
      for (const tr of rows) {
        const cells = Array.from(tr.children).filter(c => {
          const ct = c.tagName.toLowerCase();
          return ct === 'th' || ct === 'td';
        });
        const cellsXml = cells.map(cell => {
          const ct = cell.tagName.toLowerCase();
          const content = Array.from(cell.childNodes).map(n => renderFb2Inline(n, lookup)).join('').trim();
          return `<${ct}>${content}</${ct}>`;
        }).join('');
        rowXml.push(`<tr>${cellsXml}</tr>`);
      }
      if (rowXml.length > 0) {
        out.push(`<table>${rowXml.join('')}</table>`);
      }
      continue;
    }
    if (tag === 'figure' || tag === 'div' || tag === 'section' || tag === 'article' || tag === 'main') {
      flushInline();
      const nested = renderFb2Blocks(el, lookup);
      if (nested.length > 0) {
        out.push(nested);
      }
      continue;
    }
    if (tag === 'img') {
      flushInline();
      const src = el.getAttribute('src') ?? '';
      const asset = resolveAssetBySrc(src, lookup);
      if (asset !== undefined) {
        out.push(`<image l:href="#${escapeXml(asset.id)}"/>`);
      }
      continue;
    }
    pendingInline += renderFb2Inline(el, lookup);
  }

  flushInline();
  return out.join('\n');
}

/**
 * Generates a FictionBook 2.0 (`.fb2`) UTF-8 XML document from compiled sections and assets.
 */
export function buildFb2Xml(
  profile: CompileProfile,
  _navItems: EpubNavItem[],
  sections: EpubSectionPayload[],
  assets: CompileAssetPayload[],
  coverAsset: CompileAssetPayload | null,
): string {
  const lookup = buildAssetLookupMap(assets, coverAsset);
  const meta = profile.metadata;
  const lang = meta.language.trim().length > 0 ? meta.language.trim() : 'en';
  const title = meta.title.trim().length > 0 ? meta.title.trim() : 'Untitled Book';
  const authors = meta.authors.length > 0 ? meta.authors : ['Unknown'];
  const dateStr = meta.date.trim().length > 0 ? meta.date.trim() : new Date().toISOString().slice(0, 10);
  const yearMatch = dateStr.match(/\d{4}/);
  const year = yearMatch !== null ? yearMatch[0] : '';

  const authorsXml = authors.map(formatFb2AuthorXml).join('');
  const coverXml = coverAsset !== null && profile.options.includeCoverPage
    ? `<coverpage><image l:href="#${escapeXml(coverAsset.id)}"/></coverpage>`
    : '';
  const annotationXml = meta.description.trim().length > 0
    ? `<annotation><p>${escapeXml(meta.description.trim())}</p></annotation>`
    : '';
  const keywordsXml = meta.subjects.length > 0
    ? `<keywords>${escapeXml(meta.subjects.join(', '))}</keywords>`
    : '';

  const sectionXmlList: string[] = [];
  for (const sec of sections) {
    let bodyXml = '';
    if (typeof DOMParser !== 'undefined') {
      const parser = new DOMParser();
      const doc = parser.parseFromString(`<div id="__fb2_root__">${sec.xhtmlBody}</div>`, 'text/html');
      const root = doc.getElementById('__fb2_root__');
      if (root !== null) {
        bodyXml = renderFb2Blocks(root, lookup);
      }
    } else {
      const stripped = sec.xhtmlBody.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      bodyXml = stripped.length > 0 ? `<p>${escapeXml(stripped)}</p>` : '';
    }
    if (!bodyXml.includes('<title>')) {
      bodyXml = `<title><p>${escapeXml(sec.title)}</p></title>\n${bodyXml}`;
    }
    sectionXmlList.push(`<section id="${escapeXml(sec.id)}">\n${bodyXml}\n</section>`);
  }

  const allAssets: CompileAssetPayload[] = [];
  const seenIds = new Set<string>();
  if (coverAsset !== null && profile.options.includeCoverPage) {
    seenIds.add(coverAsset.id);
    allAssets.push(coverAsset);
  }
  for (const a of assets) {
    if (!seenIds.has(a.id)) {
      seenIds.add(a.id);
      allAssets.push(a);
    }
  }
  const binariesXml = allAssets.map(a => (
    `<binary id="${escapeXml(a.id)}" content-type="${escapeXml(a.mimeType)}">\n${wrapBase64(a.base64Data)}\n</binary>`
  )).join('\n');

  const publishInfoParts: string[] = [`<book-name>${escapeXml(title)}</book-name>`];
  if (meta.publisher.trim().length > 0) {
    publishInfoParts.push(`<publisher>${escapeXml(meta.publisher.trim())}</publisher>`);
  }
  if (year.length > 0) {
    publishInfoParts.push(`<year>${escapeXml(year)}</year>`);
  }

  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">',
    '<description>',
    '<title-info>',
    '<genre>literature</genre>',
    authorsXml,
    `<book-title>${escapeXml(title)}</book-title>`,
    annotationXml,
    keywordsXml,
    `<date value="${escapeXml(dateStr)}">${escapeXml(dateStr)}</date>`,
    coverXml,
    `<lang>${escapeXml(lang)}</lang>`,
    '</title-info>',
    '<document-info>',
    authorsXml,
    '<program-used>SuperMark</program-used>',
    `<date value="${escapeXml(dateStr)}">${escapeXml(dateStr)}</date>`,
    `<id>${escapeXml(meta.identifier)}</id>`,
    '<version>1.0</version>',
    '</document-info>',
    `<publish-info>${publishInfoParts.join('')}</publish-info>`,
    '</description>',
    '<body>',
    `<title><p>${escapeXml(title)}</p></title>`,
    ...sectionXmlList,
    '</body>',
    binariesXml,
    '</FictionBook>',
  ].filter(line => line.length > 0).join('\n');
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  const buf = (globalThis as unknown as { Buffer?: { from: (s: string, enc: string) => Uint8Array } }).Buffer;
  if (buf !== undefined) {
    return new Uint8Array(buf.from(clean, 'base64'));
  }
  return new Uint8Array(0);
}

/**
 * Encodes arbitrarily large binary arrays to base64 in safe chunks to avoid call-stack limits.
 */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length));
    let part = '';
    for (let j = 0; j < slice.length; j += 1) {
      part += String.fromCharCode(slice[j]);
    }
    binary += part;
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  const buf = (globalThis as unknown as { Buffer?: { from: (b: Uint8Array) => { toString: (enc: string) => string } } }).Buffer;
  if (buf !== undefined) {
    return buf.from(bytes).toString('base64');
  }
  return '';
}

function utf8Encode(text: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text);
  }
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    let code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const low = text.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
        i += 1;
      }
    }
    if (code <= 0x7f) {
      bytes.push(code);
    } else if (code <= 0x7ff) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code <= 0xffff) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return new Uint8Array(bytes);
}

function splitUtf8Records(data: Uint8Array, maxRecordSize = 4096): Uint8Array[] {
  if (data.length === 0) {
    return [new Uint8Array(0)];
  }
  const records: Uint8Array[] = [];
  let start = 0;
  while (start < data.length) {
    let end = Math.min(start + maxRecordSize, data.length);
    if (end < data.length) {
      while (end > start && (data[end] & 0xc0) === 0x80) {
        end -= 1;
      }
      if (end === start) {
        end = Math.min(start + maxRecordSize, data.length);
      }
    }
    records.push(data.slice(start, end));
    start = end;
  }
  return records;
}

function writeAscii(target: Uint8Array, offset: number, text: string, maxLen: number): void {
  const len = Math.min(text.length, maxLen);
  for (let i = 0; i < len; i += 1) {
    target[offset + i] = text.charCodeAt(i) & 0x7f;
  }
}

function mobiLocaleForLanguage(language: string): number {
  const lower = language.toLowerCase();
  if (lower.startsWith('ko')) return 0x0412;
  if (lower.startsWith('ja')) return 0x0411;
  if (lower.startsWith('zh-tw') || lower.startsWith('zh-hant')) return 0x0404;
  if (lower.startsWith('zh')) return 0x0804;
  if (lower.startsWith('de')) return 0x0407;
  if (lower.startsWith('fr')) return 0x040c;
  if (lower.startsWith('es')) return 0x040a;
  return 0x0409;
}

function makeExthRecord(type: number, payload: Uint8Array): Uint8Array {
  const totalLen = 8 + payload.length;
  const out = new Uint8Array(totalLen);
  const view = new DataView(out.buffer);
  view.setUint32(0, type, false);
  view.setUint32(4, totalLen, false);
  out.set(payload, 8);
  return out;
}

function makeExthUint32(type: number, value: number): Uint8Array {
  const payload = new Uint8Array(4);
  new DataView(payload.buffer).setUint32(0, value, false);
  return makeExthRecord(type, payload);
}

function buildExthHeader(
  profile: CompileProfile,
  hasCover: boolean,
): Uint8Array {
  const meta = profile.metadata;
  const records: Uint8Array[] = [];
  for (const author of meta.authors) {
    if (author.trim().length > 0) {
      records.push(makeExthRecord(100, utf8Encode(author.trim())));
    }
  }
  if (meta.publisher.trim().length > 0) {
    records.push(makeExthRecord(101, utf8Encode(meta.publisher.trim())));
  }
  if (meta.description.trim().length > 0) {
    records.push(makeExthRecord(103, utf8Encode(meta.description.trim())));
  }
  if (meta.identifier.trim().length > 0) {
    records.push(makeExthRecord(104, utf8Encode(meta.identifier.trim())));
  }
  for (const subject of meta.subjects) {
    if (subject.trim().length > 0) {
      records.push(makeExthRecord(105, utf8Encode(subject.trim())));
    }
  }
  if (meta.date.trim().length > 0) {
    records.push(makeExthRecord(106, utf8Encode(meta.date.trim())));
  }
  if (meta.rights.trim().length > 0) {
    records.push(makeExthRecord(109, utf8Encode(meta.rights.trim())));
  }
  if (hasCover) {
    records.push(makeExthUint32(201, 0));
    records.push(makeExthUint32(202, 0));
    records.push(makeExthUint32(203, 0));
  }
  records.push(makeExthRecord(501, utf8Encode('EBOK')));
  const title = meta.title.trim().length > 0 ? meta.title.trim() : 'Untitled Book';
  records.push(makeExthRecord(503, utf8Encode(title)));
  const lang = meta.language.trim().length > 0 ? meta.language.trim() : 'en';
  records.push(makeExthRecord(524, utf8Encode(lang)));

  const bodyLen = records.reduce((acc, r) => acc + r.length, 0);
  const rawLen = 12 + bodyLen;
  const paddedLen = (rawLen + 3) & ~3;
  const out = new Uint8Array(paddedLen);
  writeAscii(out, 0, 'EXTH', 4);
  const view = new DataView(out.buffer);
  view.setUint32(4, rawLen, false);
  view.setUint32(8, records.length, false);
  let cursor = 12;
  for (const r of records) {
    out.set(r, cursor);
    cursor += r.length;
  }
  return out;
}

function buildFlisRecord(): Uint8Array {
  const out = new Uint8Array(36);
  const view = new DataView(out.buffer);
  writeAscii(out, 0, 'FLIS', 4);
  view.setUint32(4, 8, false);
  view.setUint16(8, 0x0041, false);
  view.setUint16(10, 0, false);
  view.setUint32(12, 0, false);
  view.setUint32(16, 0xffffffff, false);
  view.setUint16(20, 1, false);
  view.setUint16(22, 0x0003, false);
  view.setUint32(24, 0x0003, false);
  view.setUint32(28, 1, false);
  view.setUint32(32, 0xffffffff, false);
  return out;
}

function buildFcisRecord(textLength: number): Uint8Array {
  const out = new Uint8Array(44);
  const view = new DataView(out.buffer);
  writeAscii(out, 0, 'FCIS', 4);
  view.setUint32(4, 20, false);
  view.setUint32(8, 16, false);
  view.setUint32(12, 1, false);
  view.setUint32(16, 0, false);
  view.setUint32(20, textLength, false);
  view.setUint32(24, 0, false);
  view.setUint32(28, 32, false);
  view.setUint32(32, 8, false);
  view.setUint16(36, 1, false);
  view.setUint16(38, 1, false);
  view.setUint32(40, 0, false);
  return out;
}

function findUtf8SubstringOffset(haystack: Uint8Array, needle: Uint8Array): number {
  if (needle.length === 0 || needle.length > haystack.length) {
    return -1;
  }
  outer: for (let i = 0; i <= haystack.length - needle.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) {
        continue outer;
      }
    }
    return i;
  }
  return -1;
}

function rewriteMobiSectionHtml(
  xhtml: string,
  imageRecIndexMap: Map<string, number>,
): string {
  const cleaned = xhtml
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');
  return cleaned.replace(/<img\b([^>]*?)src="([^"]+)"([^>]*)>/gi, (full, pre: string, src: string, post: string) => {
    const norm = src.replace(/^\.\//, '');
    const base = norm.split('/').pop() ?? norm;
    const recIdx = imageRecIndexMap.get(norm) ?? imageRecIndexMap.get(base);
    if (recIdx === undefined) {
      return full;
    }
    const recStr = String(recIdx).padStart(5, '0');
    return `<img${pre}recindex="${recStr}"${post}>`;
  });
}

function renderMobiTocList(items: EpubNavItem[], placeholders: string[]): string {
  if (items.length === 0) {
    return '';
  }
  const parts: string[] = ['<ul>'];
  for (const item of items) {
    const anchorMatch = item.href.match(/#(.+)$/);
    const fileStemMatch = item.href.match(/([^/#]+)\.xhtml$/i);
    const secId = anchorMatch !== null
      ? anchorMatch[1]
      : fileStemMatch !== null
        ? fileStemMatch[1]
        : item.id;
    placeholders.push(secId);
    const placeholder = 'filepos="0000000000"';
    parts.push(`<li><a ${placeholder} data-sm-target="${escapeHtmlAttr(secId)}">${escapeXml(item.title)}</a>`);
    if (item.children.length > 0) {
      parts.push(renderMobiTocList(item.children, placeholders));
    }
    parts.push('</li>');
  }
  parts.push('</ul>');
  return parts.join('');
}

function hashStringToUint32(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 1;
}

/**
 * Generates a PalmDOC / MOBI6 UTF-8 binary (`.mobi`) with EXTH metadata, optional cover/images,
 * UTF-8-safe 4096-byte text records, and exact 10-digit `filepos` TOC byte offsets.
 */
export function buildMobiBytes(
  profile: CompileProfile,
  navItems: EpubNavItem[],
  sections: EpubSectionPayload[],
  assets: CompileAssetPayload[],
  coverAsset: CompileAssetPayload | null,
): Uint8Array {
  const imageRecords: Uint8Array[] = [];
  const imageRecIndexMap = new Map<string, number>();
  const registerImage = (asset: CompileAssetPayload): number => {
    imageRecords.push(base64ToUint8Array(asset.base64Data));
    const recIdx = imageRecords.length; // 1-based `recindex`
    imageRecIndexMap.set(asset.fileName, recIdx);
    const base = asset.fileName.split('/').pop();
    if (base !== undefined && base.length > 0) {
      imageRecIndexMap.set(base, recIdx);
    }
    return recIdx;
  };

  const hasCover = coverAsset !== null && profile.options.includeCoverPage;
  let coverRecIdx: number | null = null;
  if (hasCover) {
    coverRecIdx = registerImage(coverAsset);
  }
  for (const asset of assets) {
    registerImage(asset);
  }

  const meta = profile.metadata;
  const title = meta.title.trim().length > 0 ? meta.title.trim() : 'Untitled Book';
  const tocTitle = meta.language.toLowerCase().startsWith('ko') ? '목차' : 'Contents';
  const bodyChunks: string[] = [];

  if (coverRecIdx !== null) {
    bodyChunks.push(`<p style="text-align:center;"><img recindex="${String(coverRecIdx).padStart(5, '0')}" alt="Cover" /></p><mbp:pagebreak/>`);
  }

  if (profile.options.includeTitlePage) {
    const authorsLine = meta.authors.length > 0 ? `<p>${escapeXml(meta.authors.join(', '))}</p>` : '';
    const subLine = meta.subtitle.trim().length > 0 ? `<p><em>${escapeXml(meta.subtitle.trim())}</em></p>` : '';
    const pubLine = meta.publisher.trim().length > 0 ? `<p>${escapeXml(meta.publisher.trim())}</p>` : '';
    bodyChunks.push(`<div style="text-align:center;"><h1>${escapeXml(title)}</h1>${subLine}${authorsLine}${pubLine}</div><mbp:pagebreak/>`);
  }

  const tocTargets: string[] = [];
  if (profile.options.includeTocPage && navItems.length > 0) {
    bodyChunks.push(`<div><h2>${escapeXml(tocTitle)}</h2>${renderMobiTocList(navItems, tocTargets)}</div><mbp:pagebreak/>`);
  }

  sections.forEach((sec, idx) => {
    const sectionHtml = rewriteMobiSectionHtml(sec.xhtmlBody, imageRecIndexMap);
    bodyChunks.push(`<a id="${escapeHtmlAttr(sec.id)}"></a>${sectionHtml}`);
    if (idx < sections.length - 1) {
      bodyChunks.push('<mbp:pagebreak/>');
    }
  });

  const htmlPass1 = `<html><head><title>${escapeXml(title)}</title></head><body>${bodyChunks.join('')}</body></html>`;
  // Resolve exact UTF-8 byte offsets for every `filepos="0000000000"` placeholder.
  // Replacement strings are fixed 10 ASCII digits, so byte offsets never shift.
  const finalBase = htmlPass1.replace(/ data-sm-target="[^"]+"/g, '');
  const finalBaseBytes = utf8Encode(finalBase);
  const finalAnchorMap = new Map<string, string>();
  for (const targetId of tocTargets) {
    const anchorNeedle = utf8Encode(`<a id="${targetId}"></a>`);
    let offset = findUtf8SubstringOffset(finalBaseBytes, anchorNeedle);
    if (offset < 0) {
      const altNeedle = utf8Encode(`id="${targetId}"`);
      offset = findUtf8SubstringOffset(finalBaseBytes, altNeedle);
    }
    finalAnchorMap.set(targetId, String(Math.max(0, offset)).padStart(10, '0'));
  }
  let targetIdx = 0;
  const finalHtml = finalBase.replace(/filepos="0000000000"/g, () => {
    const targetId = tocTargets[targetIdx] as string | undefined;
    targetIdx += 1;
    const pos = targetId !== undefined ? (finalAnchorMap.get(targetId) ?? '0000000000') : '0000000000';
    return `filepos="${pos}"`;
  });

  const finalHtmlBytes = utf8Encode(finalHtml);
  const textRecords = splitUtf8Records(finalHtmlBytes, 4096);
  const flisRecord = buildFlisRecord();
  const fcisRecord = buildFcisRecord(finalHtmlBytes.length);
  const eofRecord = new Uint8Array([0xe9, 0x8e, 0x0d, 0x0a]);

  const firstNonBookIndex = 1 + textRecords.length;
  const firstImageIndex = firstNonBookIndex;
  const flisRecordNumber = 1 + textRecords.length + imageRecords.length;
  const fcisRecordNumber = flisRecordNumber + 1;
  const lastContentRecord = Math.max(1, textRecords.length + imageRecords.length);

  const exth = buildExthHeader(profile, hasCover);
  const titleBytes = utf8Encode(title);
  const fullNameOffset = 16 + 232 + exth.length;
  const record0RawLen = fullNameOffset + titleBytes.length + 1;
  const record0Len = (record0RawLen + 3) & ~3;
  const record0 = new Uint8Array(record0Len);
  const r0View = new DataView(record0.buffer);

  // PalmDOC header (16 bytes)
  r0View.setUint16(0, 1, false); // no compression
  r0View.setUint16(2, 0, false);
  r0View.setUint32(4, finalHtmlBytes.length, false);
  r0View.setUint16(8, textRecords.length, false);
  r0View.setUint16(10, 4096, false);
  r0View.setUint16(12, 0, false);
  r0View.setUint16(14, 0, false);

  // MOBI6 header (232 bytes, starting at offset 16)
  writeAscii(record0, 16, 'MOBI', 4);
  r0View.setUint32(20, 232, false);
  r0View.setUint32(24, 2, false); // MOBI type: Book
  r0View.setUint32(28, 65001, false); // UTF-8
  r0View.setUint32(32, hashStringToUint32(meta.identifier || title), false);
  r0View.setUint32(36, 6, false); // file version
  for (let off = 40; off < 80; off += 4) {
    r0View.setUint32(off, 0xffffffff, false);
  }
  r0View.setUint32(80, firstNonBookIndex, false);
  r0View.setUint32(84, fullNameOffset, false);
  r0View.setUint32(88, titleBytes.length, false);
  r0View.setUint32(92, mobiLocaleForLanguage(meta.language), false);
  r0View.setUint32(104, 6, false); // min version
  r0View.setUint32(108, firstImageIndex, false);
  r0View.setUint32(128, 0x50, false); // EXTH present flag
  r0View.setUint32(168, 0xffffffff, false); // DRM offset: none
  r0View.setUint16(192, 1, false); // first content record
  r0View.setUint16(194, lastContentRecord, false); // last content record
  r0View.setUint32(196, 1, false);
  r0View.setUint32(200, fcisRecordNumber, false);
  r0View.setUint32(204, 1, false);
  r0View.setUint32(208, flisRecordNumber, false);
  r0View.setUint32(212, 1, false);
  r0View.setUint32(240, 0, false); // extra data flags
  r0View.setUint32(244, 0xffffffff, false); // INDX offset: none

  record0.set(exth, 16 + 232);
  record0.set(titleBytes, fullNameOffset);

  const allRecords: Uint8Array[] = [
    record0,
    ...textRecords,
    ...imageRecords,
    flisRecord,
    fcisRecord,
    eofRecord,
  ];

  const headerSize = 78 + allRecords.length * 8 + 2;
  const totalBytes = allRecords.reduce((acc, r) => acc + r.length, headerSize);
  const out = new Uint8Array(totalBytes);
  const outView = new DataView(out.buffer);

  const safeDbName = title.replace(/[^\x20-\x7e]/g, '_').slice(0, 31) || 'SuperMarkBook';
  writeAscii(out, 0, safeDbName, 31);
  outView.setUint16(32, 0, false);
  outView.setUint16(34, 0, false);
  outView.setUint32(36, 0, false);
  outView.setUint32(40, 0, false);
  writeAscii(out, 60, 'BOOK', 4);
  writeAscii(out, 64, 'MOBI', 4);
  outView.setUint32(68, allRecords.length * 2 + 1, false);
  outView.setUint16(76, allRecords.length, false);

  let dataOffset = headerSize;
  for (let i = 0; i < allRecords.length; i += 1) {
    const entryOffset = 78 + i * 8;
    outView.setUint32(entryOffset, dataOffset, false);
    const uid = i * 2;
    out[entryOffset + 4] = 0; // attributes
    out[entryOffset + 5] = (uid >> 16) & 0xff;
    out[entryOffset + 6] = (uid >> 8) & 0xff;
    out[entryOffset + 7] = uid & 0xff;
    out.set(allRecords[i], dataOffset);
    dataOffset += allRecords[i].length;
  }

  return out;
}
