import { removePreviewFrame } from './framePreview';
import { resolvePreviewImages } from '../../../common/documentPath';
import type { PreviewRenderer } from '../types';

interface NodeSignature {
  shapeHash: string;
  baseLine: number | null;
}

const nodeSignatures = new WeakMap<Node, NodeSignature>();
const lastBodyHtml = new WeakMap<HTMLElement, string>();
const cachedBodyBlocks = new WeakMap<HTMLElement, NodeSignature[]>();

const VOID_HTML_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);
const RAW_TEXT_TAGS = new Set(['script', 'style', 'textarea']);

function hashString(text: string): string {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second + code, 0x85ebca6b) ^ (second >>> 13);
  }
  return `${(first >>> 0).toString(36)}${(second >>> 0).toString(36)}`;
}

/**
 * Hashes an HTML block slice while masking out `data-line="<digits>"` values in a single pass
 * without allocating normalized strings or reading DOM `.outerHTML`.
 */
function computeHtmlSliceSignature(chunk: string): NodeSignature {
  const firstChar = chunk.charCodeAt(0);
  if (firstChar !== 60 /* '<' */) {
    return { shapeHash: `3:${hashString(chunk)}`, baseLine: null };
  }
  if (chunk.startsWith('<!--')) {
    return { shapeHash: `8:${hashString(chunk)}`, baseLine: null };
  }

  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  let baseLine: number | null = null;
  let i = 0;
  const len = chunk.length;

  while (i < len) {
    if (
      chunk.charCodeAt(i) === 100 /* 'd' */
      && chunk.startsWith('data-line="', i)
    ) {
      const prefix = 'data-line="';
      for (let k = 0; k < prefix.length; k += 1) {
        const code = prefix.charCodeAt(k);
        first = Math.imul(first ^ code, 0x01000193);
        second = Math.imul(second + code, 0x85ebca6b) ^ (second >>> 13);
      }
      i += prefix.length;
      const digitStart = i;
      let value = 0;
      let hasDigit = false;
      while (i < len) {
        const code = chunk.charCodeAt(i);
        if (code >= 48 && code <= 57) {
          value = value * 10 + (code - 48);
          hasDigit = true;
          i += 1;
        } else {
          break;
        }
      }
      if (hasDigit && chunk.charCodeAt(i) === 34 /* '"' */) {
        if (baseLine === null) {
          baseLine = value;
        }
        // Feed fixed `#` placeholder instead of digits
        first = Math.imul(first ^ 35, 0x01000193);
        second = Math.imul(second + 35, 0x85ebca6b) ^ (second >>> 13);
        continue;
      }
      // Malformed/non-numeric attribute value: hash literally from digitStart
      for (let j = digitStart; j < i; j += 1) {
        const code = chunk.charCodeAt(j);
        first = Math.imul(first ^ code, 0x01000193);
        second = Math.imul(second + code, 0x85ebca6b) ^ (second >>> 13);
      }
      continue;
    }
    const code = chunk.charCodeAt(i);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second + code, 0x85ebca6b) ^ (second >>> 13);
    i += 1;
  }

  return {
    shapeHash: `E:${(first >>> 0).toString(36)}${(second >>> 0).toString(36)}`,
    baseLine,
  };
}

/**
 * Splits an HTML fragment into top-level node slices in a single linear scan without allocating DOM.
 * Returns `null` if tags are unbalanced so callers can fall back cleanly to `template.innerHTML`.
 */
export function splitTopLevelHtmlBlocks(html: string): string[] | null {
  if (html.length === 0) {
    return [];
  }
  const blocks: string[] = [];
  const stack: string[] = [];
  const len = html.length;
  let blockStart = 0;
  let i = 0;

  while (i < len) {
    const ch = html.charCodeAt(i);
    if (ch !== 60 /* '<' */) {
      if (stack.length === 0) {
        const nextLt = html.indexOf('<', i);
        if (nextLt === -1) {
          blocks.push(html.slice(blockStart));
          return blocks;
        }
        blocks.push(html.slice(blockStart, nextLt));
        blockStart = nextLt;
        i = nextLt;
        continue;
      }
      i += 1;
      continue;
    }

    // Comment <!-- ... -->
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4);
      if (end === -1) {
        return null;
      }
      i = end + 3;
      if (stack.length === 0) {
        blocks.push(html.slice(blockStart, i));
        blockStart = i;
      }
      continue;
    }

    // Doctype / CDATA / processing instruction
    const nextChar = html.charCodeAt(i + 1);
    if (nextChar === 33 /* '!' */ || nextChar === 63 /* '?' */) {
      const end = html.indexOf('>', i + 2);
      if (end === -1) {
        return null;
      }
      i = end + 1;
      if (stack.length === 0) {
        blocks.push(html.slice(blockStart, i));
        blockStart = i;
      }
      continue;
    }

    // Closing tag </tag>
    if (nextChar === 47 /* '/' */) {
      const end = html.indexOf('>', i + 2);
      if (end === -1) {
        return null;
      }
      const closeName = html.slice(i + 2, end).trim().toLowerCase();
      if (stack.length === 0) {
        return null;
      }
      const top = stack[stack.length - 1];
      if (top !== closeName) {
        return null;
      }
      stack.pop();
      i = end + 1;
      if (stack.length === 0) {
        blocks.push(html.slice(blockStart, i));
        blockStart = i;
      }
      continue;
    }

    // Opening tag <tag ...>
    if (!((nextChar >= 65 && nextChar <= 90) || (nextChar >= 97 && nextChar <= 122))) {
      return null;
    }
    let nameEnd = i + 2;
    while (nameEnd < len) {
      const c = html.charCodeAt(nameEnd);
      if (
        (c >= 65 && c <= 90)
        || (c >= 97 && c <= 122)
        || (c >= 48 && c <= 57)
        || c === 45 /* '-' */
        || c === 58 /* ':' */
      ) {
        nameEnd += 1;
      } else {
        break;
      }
    }
    const tagName = html.slice(i + 1, nameEnd).toLowerCase();

    // Scan tag attributes respecting quotes to find closing `>`
    let j = nameEnd;
    let quote = 0;
    let tagEnd = -1;
    while (j < len) {
      const c = html.charCodeAt(j);
      if (quote !== 0) {
        if (c === quote) {
          quote = 0;
        }
      } else if (c === 34 || c === 39) {
        quote = c;
      } else if (c === 62 /* '>' */) {
        tagEnd = j;
        break;
      }
      j += 1;
    }
    if (tagEnd === -1) {
      return null;
    }

    const selfClosing = html.charCodeAt(tagEnd - 1) === 47 /* '/' */ || VOID_HTML_TAGS.has(tagName);
    i = tagEnd + 1;

    if (selfClosing) {
      if (stack.length === 0) {
        blocks.push(html.slice(blockStart, i));
        blockStart = i;
      }
      continue;
    }

    if (RAW_TEXT_TAGS.has(tagName)) {
      const closePattern = `</${tagName}`;
      let searchIdx = i;
      let matchedEnd = -1;
      while (searchIdx < len) {
        const candidate = html.toLowerCase().indexOf(closePattern, searchIdx);
        if (candidate === -1) {
          return null;
        }
        const after = html.charCodeAt(candidate + closePattern.length);
        if (after === 62 || after === 32 || after === 9 || after === 10 || after === 13) {
          const gt = html.indexOf('>', candidate + closePattern.length);
          if (gt === -1) {
            return null;
          }
          matchedEnd = gt + 1;
          break;
        }
        searchIdx = candidate + closePattern.length;
      }
      if (matchedEnd === -1) {
        return null;
      }
      i = matchedEnd;
      if (stack.length === 0) {
        blocks.push(html.slice(blockStart, i));
        blockStart = i;
      }
      continue;
    }

    stack.push(tagName);
  }

  if (stack.length !== 0) {
    return null;
  }
  return blocks;
}

function computeSignature(node: Node): NodeSignature {
  if (node instanceof Element) {
    const rawLine = node.getAttribute('data-line');
    const parsedLine = rawLine === null ? null : Number(rawLine);
    const baseLine = parsedLine !== null && Number.isFinite(parsedLine) ? parsedLine : null;
    const normalized = node.outerHTML.replace(/data-line="\d+"/g, 'data-line="#"');
    return { shapeHash: `E:${hashString(normalized)}`, baseLine };
  }
  return { shapeHash: `${node.nodeType}:${hashString(node.textContent ?? '')}`, baseLine: null };
}

function shiftNodeLines(node: Node, delta: number): void {
  if (delta === 0 || !(node instanceof Element)) {
    return;
  }
  const shiftOne = (el: Element) => {
    const attr = el.getAttribute('data-line');
    if (attr !== null) {
      const n = Number(attr);
      if (Number.isFinite(n)) {
        el.setAttribute('data-line', String(n + delta));
      }
    }
  };
  shiftOne(node);
  node.querySelectorAll('[data-line]').forEach(shiftOne);
}

function canReuseNode(prev: Node, nextSig: NodeSignature): boolean {
  const prevSig = nodeSignatures.get(prev);
  if (prevSig?.shapeHash !== nextSig.shapeHash) {
    return false;
  }
  if (prevSig.baseLine !== null && nextSig.baseLine !== null && prevSig.baseLine !== nextSig.baseLine) {
    shiftNodeLines(prev, nextSig.baseLine - prevSig.baseLine);
    prevSig.baseLine = nextSig.baseLine;
  }
  return true;
}

/** Number of top-level blocks above which preview enables CSS viewport virtualization. */
export const VIRTUALIZATION_BLOCK_THRESHOLD = 200;

function syncVirtualizationState(body: HTMLElement): void {
  body.classList.toggle('is-virtualized', body.childElementCount >= VIRTUALIZATION_BLOCK_THRESHOLD);
}

/** Drops cached block signatures on `body` so the next render replaces everything cleanly. */
export function resetPreviewDomCache(body: HTMLElement | null): void {
  if (body !== null) {
    body.replaceChildren();
    body.classList.remove('is-virtualized');
    lastBodyHtml.delete(body);
    cachedBodyBlocks.delete(body);
  }
}

/**
 * Updates `body` with `html` while keeping unchanged prefix/suffix blocks intact in the DOM
 * (preserving hydrated diagrams, loaded images, and layout across incremental edits).
 */
export function patchPreviewHtml(body: HTMLElement, html: string): void {
  if (lastBodyHtml.get(body) === html) {
    return;
  }

  if (body.childNodes.length === 0) {
    body.innerHTML = html;
    const chunks = splitTopLevelHtmlBlocks(html);
    if (chunks !== null && chunks.length === body.childNodes.length) {
      const sigs = chunks.map(computeHtmlSliceSignature);
      cachedBodyBlocks.set(body, sigs);
      for (let i = 0; i < sigs.length; i += 1) {
        nodeSignatures.set(body.childNodes[i], sigs[i]);
      }
    } else {
      cachedBodyBlocks.delete(body);
      for (let node = body.firstChild; node !== null; node = node.nextSibling) {
        nodeSignatures.set(node, computeSignature(node));
      }
    }
    lastBodyHtml.set(body, html);
    syncVirtualizationState(body);
    return;
  }

  if (html.length === 0) {
    body.replaceChildren();
    body.classList.remove('is-virtualized');
    cachedBodyBlocks.set(body, []);
    lastBodyHtml.set(body, '');
    return;
  }

  // Fast string-level block diff: avoids parsing unchanged prefix/suffix DOM and `.outerHTML` calls.
  const prevSigs = cachedBodyBlocks.get(body);
  const nextChunks = prevSigs !== undefined ? splitTopLevelHtmlBlocks(html) : null;
  if (
    prevSigs !== undefined
    && nextChunks !== null
    && prevSigs.length === body.childNodes.length
    && nextChunks.length > 0
  ) {
    const prevNodes = Array.from(body.childNodes);
    const nextSigs = nextChunks.map(computeHtmlSliceSignature);

    let prefix = 0;
    while (
      prefix < prevSigs.length
      && prefix < nextSigs.length
      && prevSigs[prefix].shapeHash === nextSigs[prefix].shapeHash
    ) {
      const prevSig = prevSigs[prefix];
      const nextSig = nextSigs[prefix];
      if (prevSig.baseLine !== null && nextSig.baseLine !== null && prevSig.baseLine !== nextSig.baseLine) {
        shiftNodeLines(prevNodes[prefix], nextSig.baseLine - prevSig.baseLine);
      }
      prefix += 1;
    }

    let prevEnd = prevSigs.length;
    let nextEnd = nextSigs.length;
    while (
      prevEnd > prefix
      && nextEnd > prefix
      && prevSigs[prevEnd - 1].shapeHash === nextSigs[nextEnd - 1].shapeHash
    ) {
      const prevSig = prevSigs[prevEnd - 1];
      const nextSig = nextSigs[nextEnd - 1];
      if (prevSig.baseLine !== null && nextSig.baseLine !== null && prevSig.baseLine !== nextSig.baseLine) {
        shiftNodeLines(prevNodes[prevEnd - 1], nextSig.baseLine - prevSig.baseLine);
      }
      prevEnd -= 1;
      nextEnd -= 1;
    }

    if (prefix === prevEnd && prefix === nextEnd) {
      for (let i = 0; i < nextSigs.length; i += 1) {
        nodeSignatures.set(prevNodes[i], nextSigs[i]);
      }
      cachedBodyBlocks.set(body, nextSigs);
      lastBodyHtml.set(body, html);
      return;
    }

    const template = body.ownerDocument.createElement('template');
    template.innerHTML = nextChunks.slice(prefix, nextEnd).join('');
    const insertedNodes = Array.from(template.content.childNodes);

    if (insertedNodes.length === nextEnd - prefix) {
      const anchor = prevEnd < prevNodes.length ? prevNodes[prevEnd] : null;
      for (let i = prefix; i < prevEnd; i += 1) {
        body.removeChild(prevNodes[i]);
      }
      for (let i = 0; i < insertedNodes.length; i += 1) {
        const node = insertedNodes[i];
        nodeSignatures.set(node, nextSigs[prefix + i]);
        body.insertBefore(node, anchor);
      }
      const updatedSigs = nextSigs;
      const finalNodes = Array.from(body.childNodes);
      for (let i = 0; i < finalNodes.length && i < updatedSigs.length; i += 1) {
        nodeSignatures.set(finalNodes[i], updatedSigs[i]);
      }
      cachedBodyBlocks.set(body, updatedSigs);
      lastBodyHtml.set(body, html);
      syncVirtualizationState(body);
      return;
    }
  }

  // Fallback path for unusual HTML fragments or uncached DOM roots.
  const template = body.ownerDocument.createElement('template');
  template.innerHTML = html;
  const nextNodes = Array.from(template.content.childNodes);
  if (nextNodes.length === 0) {
    body.replaceChildren();
    body.classList.remove('is-virtualized');
    cachedBodyBlocks.set(body, []);
    lastBodyHtml.set(body, html);
    return;
  }

  const prevNodes = Array.from(body.childNodes);
  const nextSigs = nextNodes.map(computeSignature);

  let prefix = 0;
  while (
    prefix < prevNodes.length
    && prefix < nextNodes.length
    && canReuseNode(prevNodes[prefix], nextSigs[prefix])
  ) {
    prefix += 1;
  }

  let prevEnd = prevNodes.length;
  let nextEnd = nextNodes.length;
  while (
    prevEnd > prefix
    && nextEnd > prefix
    && canReuseNode(prevNodes[prevEnd - 1], nextSigs[nextEnd - 1])
  ) {
    prevEnd -= 1;
    nextEnd -= 1;
  }

  if (prefix === prevEnd && prefix === nextEnd) {
    lastBodyHtml.set(body, html);
    return;
  }

  const anchor = prevEnd < prevNodes.length ? prevNodes[prevEnd] : null;
  for (let i = prefix; i < prevEnd; i += 1) {
    body.removeChild(prevNodes[i]);
  }
  for (let i = prefix; i < nextEnd; i += 1) {
    const inserted = nextNodes[i];
    nodeSignatures.set(inserted, nextSigs[i]);
    body.insertBefore(inserted, anchor);
  }
  cachedBodyBlocks.delete(body);
  lastBodyHtml.set(body, html);
  syncVirtualizationState(body);
}

/**
 * Preview for parsers that produce an HTML fragment (CommonMark, GFM, Extended): the fragment is
 * patched into the preview body and styled by the app (chrome/index.css, theme presets).
 */
export const htmlPreview: PreviewRenderer = {
  id: 'html',
  render(body, text, engine, host) {
    removePreviewFrame(body);
    patchPreviewHtml(body, engine.render(text));
    resolvePreviewImages(body);
    host.didRenderHtml(body);
  },
};
