import { removePreviewFrame } from './framePreview';
import { resolvePreviewImages } from '../../../common/documentPath';
import type { PreviewRenderer } from '../types';

interface NodeSignature {
  shapeHash: string;
  baseLine: number | null;
}

const nodeSignatures = new WeakMap<Node, NodeSignature>();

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
  }
}

/**
 * Updates `body` with `html` while keeping unchanged prefix/suffix blocks intact in the DOM
 * (preserving hydrated diagrams, loaded images, and layout across incremental edits).
 */
export function patchPreviewHtml(body: HTMLElement, html: string): void {
  if (body.childNodes.length === 0) {
    body.innerHTML = html;
    for (let node = body.firstChild; node !== null; node = node.nextSibling) {
      nodeSignatures.set(node, computeSignature(node));
    }
    syncVirtualizationState(body);
    return;
  }

  const template = body.ownerDocument.createElement('template');
  template.innerHTML = html;
  const nextNodes = Array.from(template.content.childNodes);
  if (nextNodes.length === 0) {
    body.replaceChildren();
    body.classList.remove('is-virtualized');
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
