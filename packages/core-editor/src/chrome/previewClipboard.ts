/**
 * Copying the preview as rich content.
 *
 * Copying the raw preview markup pastes broken images (diagram images point at the asset
 * protocol or a local diagram server) and unstyled code blocks (their look comes from the app's
 * stylesheet, which the target app does not have). This module builds a self-contained fragment:
 * diagrams and SVG images become PNG data URLs, hidden diagram source blocks are removed so
 * rendered diagrams do not paste as raw source code, and the computed look is written onto every
 * element as inline styles, so the pasted result matches the preview.
 */

const copiedStyleProperties = [
  'color',
  'background-color',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'font-variant',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-decoration-line',
  'text-decoration-color',
  'text-decoration-style',
  'white-space',
  'word-break',
  'overflow-wrap',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'border-top-width',
  'border-right-width',
  'border-bottom-width',
  'border-left-width',
  'border-top-style',
  'border-right-style',
  'border-bottom-style',
  'border-left-style',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'border-top-left-radius',
  'border-top-right-radius',
  'border-bottom-right-radius',
  'border-bottom-left-radius',
  'border-collapse',
  'border-spacing',
  'vertical-align',
  'list-style-type',
  'opacity',
];

const copyTokenAttribute = 'data-sm-copy-token';

const blockTagsForText = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'DD',
  'DIV',
  'DL',
  'DT',
  'FIGCAPTION',
  'FIGURE',
  'FOOTER',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HEADER',
  'HR',
  'LI',
  'MAIN',
  'NAV',
  'OL',
  'P',
  'PRE',
  'SECTION',
  'TABLE',
  'TR',
  'UL',
]);

interface CopySnapshot {
  style: CSSStyleDeclaration;
  width: number;
  height: number;
  display: string;
}

/** The preview root to copy from, and the selection when the user copied part of it. */
export interface PreviewCopySource {
  root: HTMLElement;
  doc: Document;
  range: Range | null;
}

export interface PreviewCopyResult {
  html: string;
  text: string;
  /** Populated when the copied selection contains only a single rasterized PNG image/diagram and no visible text. */
  pngDataUrl?: string;
}

function inlineStyleText(snapshot: CopySnapshot): string {
  const parts: string[] = [];
  for (const property of copiedStyleProperties) {
    const borderSide = /^border-(top|right|bottom|left)-(width|style|color)$/.exec(property);
    if (borderSide !== null) {
      const side = borderSide[1];
      const sideStyle = snapshot.style.getPropertyValue(`border-${side}-style`);
      const sideWidth = snapshot.style.getPropertyValue(`border-${side}-width`);
      if (sideStyle === '' || sideStyle === 'none' || sideWidth === '' || sideWidth === '0px') {
        continue;
      }
    }
    const value = snapshot.style.getPropertyValue(property);
    if (value === '' || value === 'transparent' || value === 'rgba(0, 0, 0, 0)') {
      continue;
    }
    parts.push(`${property}: ${value}`);
  }
  return parts.join('; ');
}

function isHidden(snapshot: CopySnapshot): boolean {
  return snapshot.display === 'none' || snapshot.style.getPropertyValue('visibility') === 'hidden';
}

function isTransparentColor(value: string | undefined | null): boolean {
  return value === undefined || value === null || value === '' || value === 'transparent' || value === 'rgba(0, 0, 0, 0)';
}

function tauriInvoke(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  const invoke = (window as unknown as { __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> } }).__TAURI_INTERNALS__?.invoke;
  return typeof invoke === 'function' ? invoke : undefined;
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function mimeTypeFor(path: string): string {
  const extension = (path.split('.').pop() ?? '').toLowerCase();
  switch (extension) {
    case 'png': return 'image/png';
    case 'jpg':
    case 'jpeg': return 'image/jpeg';
    case 'gif': return 'image/gif';
    case 'webp': return 'image/webp';
    case 'svg': return 'image/svg+xml';
    case 'bmp': return 'image/bmp';
    case 'avif': return 'image/avif';
    case 'ico': return 'image/x-icon';
    case 'tif':
    case 'tiff': return 'image/tiff';
    default: return 'application/octet-stream';
  }
}

/** Reads a local file through the host; custom-protocol URLs are not always fetchable. */
async function localImageDataUrl(path: string): Promise<string | null> {
  const invoke = tauriInvoke();
  if (invoke === undefined) {
    return null;
  }
  try {
    const base64 = await invoke('read_file_base64', { path });
    if (typeof base64 !== 'string' || base64 === '') {
      return null;
    }
    return `data:${mimeTypeFor(path)};base64,${base64}`;
  } catch {
    return null;
  }
}

async function remoteUrlDataUrlViaHost(src: string): Promise<string | null> {
  if (!/^https?:\/\//i.test(src)) {
    return null;
  }
  const invoke = tauriInvoke();
  if (invoke === undefined) {
    return null;
  }
  try {
    const result = await invoke('fetch_url_data_url', { url: src });
    return typeof result === 'string' && result.startsWith('data:') ? result : null;
  } catch {
    return null;
  }
}

async function imageSourceToDataUrl(src: string): Promise<string | null> {
  if (src === '' || src.startsWith('data:')) {
    return src === '' ? null : src;
  }
  try {
    const response = await fetch(src);
    if (response.ok) {
      return await blobToDataUrl(await response.blob());
    }
  } catch {
    // Fall through to host fetch (e.g. diagram server without permissive CORS headers).
  }
  return remoteUrlDataUrlViaHost(src);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('image could not be loaded'));
    image.src = src;
  });
}

function isSvgDataUrl(url: string): boolean {
  return /^data:image\/svg\+xml\b/i.test(url);
}

function bytesToUtf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder().decode(bytes);
  }
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += `%${bytes[i].toString(16).padStart(2, '0')}`;
  }
  return decodeURIComponent(hex);
}

function decodeSvgDataUrl(url: string): string | null {
  const commaIndex = url.indexOf(',');
  if (commaIndex === -1) {
    return null;
  }
  const header = url.slice(0, commaIndex).toLowerCase();
  const payload = url.slice(commaIndex + 1);
  try {
    if (header.includes(';base64')) {
      const binary = atob(payload);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      return bytesToUtf8(bytes);
    }
    return decodeURIComponent(payload);
  } catch {
    return null;
  }
}

function parseLengthAttr(raw: string | null | undefined): number {
  if (raw === null || raw === undefined) {
    return 0;
  }
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed.endsWith('%')) {
    return 0;
  }
  const value = parseFloat(trimmed);
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  // Convert pt to px (96/72 = 4/3) if explicitly given in points.
  if (trimmed.toLowerCase().endsWith('pt')) {
    return value * (4 / 3);
  }
  return value;
}

function dimensionsFromAttributes(
  widthAttr: string | null | undefined,
  heightAttr: string | null | undefined,
  viewBoxAttr: string | null | undefined,
): { width: number; height: number } {
  let width = parseLengthAttr(widthAttr);
  let height = parseLengthAttr(heightAttr);
  if ((width <= 0 || height <= 0) && viewBoxAttr !== null && viewBoxAttr !== undefined) {
    const parts = viewBoxAttr.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && Number.isFinite(parts[2]) && Number.isFinite(parts[3]) && parts[2] > 0 && parts[3] > 0) {
      if (width <= 0 && height <= 0) {
        width = parts[2];
        height = parts[3];
      } else if (width <= 0) {
        width = height * (parts[2] / parts[3]);
      } else if (height <= 0) {
        height = width * (parts[3] / parts[2]);
      }
    }
  }
  return { width, height };
}

function intrinsicSvgDimensions(svg: SVGElement): { width: number; height: number } {
  return dimensionsFromAttributes(
    svg.getAttribute('width'),
    svg.getAttribute('height'),
    svg.getAttribute('viewBox'),
  );
}

function svgDimensionsFromMarkup(svgMarkup: string): { openTag: string; width: number; height: number } | null {
  const open = /<svg\b[^>]*>/i.exec(svgMarkup);
  if (open === null) {
    return null;
  }
  const tag = open[0];
  const widthAttr = /\bwidth\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
  const heightAttr = /\bheight\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
  const viewBoxAttr = /\bviewBox\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
  const dims = dimensionsFromAttributes(
    widthAttr?.[1] ?? widthAttr?.[2],
    heightAttr?.[1] ?? heightAttr?.[2],
    viewBoxAttr?.[1] ?? viewBoxAttr?.[2],
  );
  return { openTag: tag, ...dims };
}

function stripStyleDimensions(styleValue: string): string {
  return styleValue
    .replace(/(^|;)\s*(width|height)\s*:[^;]*/gi, '')
    .replace(/^\s*;+\s*/, '')
    .trim();
}

function withSvgPixelSize(svgMarkup: string, openTag: string, width: number, height: number): string {
  let updatedTag = openTag
    .replace(/\s+width\s*=\s*(?:"[^"]*"|'[^']*')/gi, '')
    .replace(/\s+height\s*=\s*(?:"[^"]*"|'[^']*')/gi, '')
    .replace(/\s+style\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, (_match, doubleQuoted: string | undefined, singleQuoted: string | undefined) => {
      const cleaned = stripStyleDimensions(doubleQuoted ?? singleQuoted ?? '');
      return cleaned === '' ? '' : ` style="${cleaned.replace(/"/g, '&quot;')}"`;
    });
  if (!/\sxmlns\s*=/i.test(updatedTag)) {
    updatedTag = updatedTag.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  updatedTag = updatedTag.replace(/^<svg/i, `<svg width="${Math.ceil(width)}" height="${Math.ceil(height)}"`);
  return svgMarkup.replace(openTag, updatedTag);
}

/** An SVG image that is self-contained (data URL), used when rasterizing is not possible. */
function svgDataUrl(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const markup = new XMLSerializer().serializeToString(clone);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
}

function utf8ToBase64(text: string): string {
  if (typeof TextEncoder !== 'undefined') {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    const chunkSize = 0x8000;
    for (let index = 0; index < bytes.length; index += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
    }
    return btoa(binary);
  }
  return btoa(unescape(encodeURIComponent(text)));
}

async function drawImageToPng(
  src: string,
  width: number,
  height: number,
  background: string,
  doc: Document,
): Promise<string | null> {
  const image = await loadImage(src);
  if (typeof image.decode === 'function') {
    await image.decode().catch(() => {});
  }
  if (typeof requestAnimationFrame === 'function') {
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  }
  const scale = Math.min(2, 4096 / Math.max(width, height));
  const canvas = doc.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (context === null) {
    return null;
  }
  if (!isTransparentColor(background)) {
    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

async function rasterizeSvgMarkup(
  svgMarkup: string,
  width: number,
  height: number,
  background: string,
  doc: Document,
): Promise<string | null> {
  if (width <= 0 || height <= 0) {
    return null;
  }
  try {
    const base64Url = `data:image/svg+xml;base64,${utf8ToBase64(svgMarkup)}`;
    const png = await drawImageToPng(base64Url, width, height, background, doc);
    if (png !== null) {
      return png;
    }
  } catch {
    // Fall back to a Blob URL below if base64 SVG loading fails.
  }

  const blobUrl = URL.createObjectURL(new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    return await drawImageToPng(blobUrl, width, height, background, doc);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

async function rasterizeSvg(
  svg: SVGSVGElement,
  width: number,
  height: number,
  background: string,
  doc: Document,
): Promise<string | null> {
  const intrinsic = intrinsicSvgDimensions(svg);
  const w = width > 0 ? width : intrinsic.width;
  const h = height > 0 ? height : intrinsic.height;
  if (w <= 0 || h <= 0) {
    return null;
  }
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(w));
  clone.setAttribute('height', String(h));
  const existingStyle = clone.getAttribute('style');
  if (existingStyle !== null) {
    const cleaned = stripStyleDimensions(existingStyle);
    if (cleaned === '') {
      clone.removeAttribute('style');
    } else {
      clone.setAttribute('style', cleaned);
    }
  }
  return rasterizeSvgMarkup(new XMLSerializer().serializeToString(clone), w, h, background, doc);
}

async function rasterizeSvgDataUrl(
  dataUrl: string,
  width: number,
  height: number,
  background: string,
  doc: Document,
): Promise<string | null> {
  const svgMarkup = decodeSvgDataUrl(dataUrl);
  if (svgMarkup !== null) {
    const info = svgDimensionsFromMarkup(svgMarkup);
    if (info !== null) {
      const w = width > 0 ? width : info.width;
      const h = height > 0 ? height : info.height;
      if (w > 0 && h > 0) {
        const sizedMarkup = withSvgPixelSize(svgMarkup, info.openTag, w, h);
        const png = await rasterizeSvgMarkup(sizedMarkup, w, h, background, doc);
        if (png !== null) {
          return png;
        }
      }
    }
  }

  if (width <= 0 || height <= 0) {
    return null;
  }
  try {
    return await drawImageToPng(dataUrl, width, height, background, doc);
  } catch {
    return null;
  }
}

function backgroundForPicture(
  element: Element,
  snapshot: CopySnapshot | undefined,
  doc: Document,
  defaultDiagramBackground: string,
): string {
  const candidates: (string | undefined | null)[] = [
    snapshot?.style.getPropertyValue('background-color'),
    element.parentElement instanceof HTMLElement ? element.parentElement.style.backgroundColor : null,
    element.parentElement === null ? null : doc.defaultView?.getComputedStyle(element.parentElement).backgroundColor,
  ];
  for (const candidate of candidates) {
    if (!isTransparentColor(candidate)) {
      return String(candidate);
    }
  }
  return defaultDiagramBackground;
}

/** Makes every image in `fragment` self-contained, and turns SVG diagrams into PNG images. */
async function embedPictures(fragment: DocumentFragment, doc: Document): Promise<void> {
  const images = Array.from(fragment.querySelectorAll('img'));
  for (const image of images) {
    const snapshotToken = image.getAttribute(copyTokenAttribute);
    const snapshot = snapshotToken === null ? undefined : snapshots.get(snapshotToken);
    await inlinePicture(image, snapshot, doc);
  }

  const svgs = Array.from(fragment.querySelectorAll('svg'))
    .filter(svg => svg.parentElement?.closest('svg') === null);
  for (const svg of svgs) {
    const token = svg.getAttribute(copyTokenAttribute);
    const snapshot = token === null ? undefined : snapshots.get(token);
    const width = snapshot !== undefined && snapshot.width > 0 ? snapshot.width : svg.clientWidth;
    const height = snapshot !== undefined && snapshot.height > 0 ? snapshot.height : svg.clientHeight;
    const background = backgroundForPicture(svg, snapshot, doc, '#ffffff');
    const png = await rasterizeSvg(svg as SVGSVGElement, width, height, background, doc);
    const replacement = doc.createElement('img');
    replacement.setAttribute('src', png ?? svgDataUrl(svg as SVGSVGElement));
    if (png !== null) {
      replacement.setAttribute('data-copied-diagram', 'png');
    } else {
      replacement.setAttribute('data-copied-diagram', 'svg');
    }
    if (width > 0) {
      replacement.setAttribute('width', String(Math.round(width)));
    }
    if (height > 0) {
      replacement.setAttribute('height', String(Math.round(height)));
    }
    replacement.style.maxWidth = '100%';
    svg.replaceWith(replacement);
  }
}

async function inlinePicture(
  image: HTMLImageElement,
  snapshot: CopySnapshot | undefined,
  doc: Document,
): Promise<void> {
  const src = image.currentSrc !== '' ? image.currentSrc : image.getAttribute('src') ?? image.src;
  const assetPath = image.getAttribute('data-sm-asset-path');
  const resolvedDataUrl = (assetPath === null ? null : await localImageDataUrl(assetPath))
    ?? await imageSourceToDataUrl(src);
  const effectiveSrc = resolvedDataUrl ?? src;

  const isDiagram = image.classList.contains('markedit-diagram-image')
    || image.closest('.markedit-diagram, .markedit-preview-diagram, .msm-diagram') !== null;

  const width = snapshot !== undefined && snapshot.width > 0 ? snapshot.width : image.naturalWidth;
  const height = snapshot !== undefined && snapshot.height > 0 ? snapshot.height : image.naturalHeight;

  let finalSrc = effectiveSrc;
  if (isSvgDataUrl(effectiveSrc)) {
    const background = backgroundForPicture(
      image,
      snapshot,
      doc,
      isDiagram ? '#ffffff' : 'transparent',
    );
    const png = await rasterizeSvgDataUrl(effectiveSrc, width, height, background, doc);
    if (png !== null) {
      finalSrc = png;
      image.setAttribute('data-copied-diagram', 'png');
    } else if (isDiagram) {
      image.setAttribute('data-copied-diagram', 'svg');
    }
  }

  if (finalSrc !== '') {
    image.setAttribute('src', finalSrc);
  }
  if (width > 0 && height > 0) {
    image.setAttribute('width', String(Math.round(width)));
    image.setAttribute('height', String(Math.round(height)));
    image.style.width = `${Math.round(width)}px`;
    image.style.height = `${Math.round(height)}px`;
  }
  image.style.maxWidth = '100%';
  // Alt text is still useful for readers; the element itself needs no other attributes.
  for (const attribute of ['srcset', 'loading', 'decoding', 'crossorigin', 'referrerpolicy']) {
    image.removeAttribute(attribute);
  }
}

/** Computed styles keyed by the temporary token stamped on the live elements. */
let snapshots = new Map<string, CopySnapshot>();

function captureSnapshots(root: HTMLElement, doc: Document): void {
  snapshots = new Map();
  const view = doc.defaultView;
  if (view === null) {
    return;
  }
  const elements = [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))];
  // Batch all geometry and style reads before mutating attributes to avoid layout thrashing.
  const measured = elements.map(element => {
    const style = view.getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return {
      element,
      snapshot: {
        style,
        width: rect.width,
        height: rect.height,
        display: style.display,
      },
    };
  });
  for (let index = 0; index < measured.length; index += 1) {
    const token = String(index);
    const { element, snapshot } = measured[index];
    element.setAttribute(copyTokenAttribute, token);
    snapshots.set(token, snapshot);
  }
}

function clearSnapshots(root: HTMLElement): void {
  root.querySelectorAll(`[${copyTokenAttribute}]`).forEach(element => element.removeAttribute(copyTokenAttribute));
  root.removeAttribute(copyTokenAttribute);
  snapshots = new Map();
}

/**
 * Drops fallback/toggle diagram source blocks when the rendered diagram itself is what the
 * preview displays (so selecting across a diagram never pastes raw PlantUML/Mermaid code).
 */
function stripHiddenDiagramSources(fragment: DocumentFragment, sourceContainer: Node | null): void {
  fragment.querySelectorAll<HTMLElement>('.markedit-diagram.is-rendered').forEach(diagram => {
    diagram.querySelectorAll('.markedit-diagram-source').forEach(el => el.remove());
  });

  fragment.querySelectorAll<HTMLElement>('.markedit-preview-mermaid, .markedit-preview-diagram').forEach(wrapper => {
    if (wrapper.classList.contains('is-source-visible')) {
      return;
    }
    const hasRenderedDiagram = wrapper.querySelector('.markedit-diagram.is-rendered, img.markedit-diagram-image, svg') !== null;
    if (hasRenderedDiagram) {
      wrapper.querySelectorAll('.markedit-mermaid-source, .markedit-diagram-source').forEach(el => el.remove());
    }
  });

  // If the selection started inside a diagram wrapper, the cloned fragment contains the diagram
  // children directly without the outer `.markedit-preview-mermaid` element.
  const inSourceVisible = sourceContainer instanceof Element
    ? sourceContainer.closest('.is-source-visible') !== null
    : sourceContainer?.parentElement?.closest('.is-source-visible') != null;
  if (!inSourceVisible) {
    const hasRenderedInFragment = fragment.querySelector('.markedit-diagram.is-rendered, .markedit-mermaid-diagram img.markedit-diagram-image, .markedit-mermaid-diagram svg') !== null;
    if (hasRenderedInFragment) {
      fragment.querySelectorAll('.markedit-mermaid-source, .markedit-diagram-source').forEach(el => {
        if (el.closest('.is-error, .is-source-visible') === null) {
          el.remove();
        }
      });
    }
  }
}

/** Applies the recorded look and drops interactive or invisible leftovers. */
function applySnapshots(fragment: DocumentFragment, sourceContainer: Node | null): void {
  fragment.querySelectorAll(`[${copyTokenAttribute}]`).forEach(element => {
    const token = element.getAttribute(copyTokenAttribute);
    element.removeAttribute(copyTokenAttribute);
    if (token === null) {
      return;
    }
    const snapshot = snapshots.get(token);
    if (snapshot === undefined) {
      return;
    }
    if (isHidden(snapshot)) {
      element.remove();
      return;
    }
    if (element.namespaceURI === 'http://www.w3.org/1999/xhtml' && element.tagName !== 'IMG') {
      const style = inlineStyleText(snapshot);
      if (style !== '') {
        element.setAttribute('style', style);
      }
    }
  });

  // Controls, heading anchor links, and diagram status lines are app chrome, not document content.
  fragment.querySelectorAll('.markedit-diagram-status, .markedit-diagram-actions, .markedit-preview-image-copy, .markedit-preview-anchor, .header-anchor, button, [contenteditable], style').forEach(element => element.remove());
  stripHiddenDiagramSources(fragment, sourceContainer);
  fragment.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
  fragment.querySelectorAll('[data-sm-asset-path]').forEach(element => element.removeAttribute('data-sm-asset-path'));
}

/**
 * Unwraps preview diagram card wrappers (which carry borders, backgrounds, and padding)
 * so pasted diagrams in Google Docs or rich editors do not turn into empty bordered rectangles.
 */
function unwrapRenderedDiagramCards(fragment: DocumentFragment): void {
  const cardSelector = [
    '.markedit-preview-mermaid',
    '.markedit-preview-diagram',
    '.markedit-mermaid-diagram',
    '.markedit-diagram.is-rendered',
    '.markedit-diagram-output',
    '.markedit-preview-image-frame',
  ].join(', ');
  // Unwrap innermost wrappers first so nested containers cleanly bubble up to the fragment root.
  const cards = Array.from(fragment.querySelectorAll<HTMLElement>(cardSelector)).reverse();
  for (const card of cards) {
    if (card.classList.contains('is-error') || card.classList.contains('is-source-visible')) {
      continue;
    }
    if (card.querySelector('img') === null) {
      continue;
    }
    card.replaceWith(...Array.from(card.childNodes));
  }
}

function collectPlainText(node: Node, chunks: string[]): void {
  if (node.nodeType === Node.TEXT_NODE) {
    chunks.push(node.nodeValue ?? '');
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) {
    return;
  }
  if (node.nodeType === Node.ELEMENT_NODE) {
    const el = node as Element;
    const tag = el.tagName.toUpperCase();
    if (tag === 'BR') {
      chunks.push('\n');
      return;
    }
    if (tag === 'HR') {
      chunks.push('\n---\n');
      return;
    }
    const isBlock = blockTagsForText.has(tag);
    if (isBlock && chunks.length > 0 && !chunks[chunks.length - 1].endsWith('\n')) {
      chunks.push('\n');
    }
    for (const child of Array.from(el.childNodes)) {
      collectPlainText(child, chunks);
    }
    if (tag === 'TD' || tag === 'TH') {
      chunks.push('\t');
    } else if (isBlock && chunks.length > 0 && !chunks[chunks.length - 1].endsWith('\n')) {
      chunks.push('\n');
    }
    return;
  }

  for (const child of Array.from(node.childNodes)) {
    collectPlainText(child, chunks);
  }
}

function extractCleanPlainText(fragment: DocumentFragment): string {
  const chunks: string[] = [];
  collectPlainText(fragment, chunks);
  return chunks
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractSinglePngDataUrl(fragment: DocumentFragment, visibleText: string): string | undefined {
  if (visibleText !== '') {
    return undefined;
  }
  const images = Array.from(fragment.querySelectorAll('img'));
  if (images.length !== 1) {
    return undefined;
  }
  const src = images[0].getAttribute('src') ?? '';
  return /^data:image\/png;base64,/i.test(src) ? src : undefined;
}

/** Converts a rendered SVG or `<img>` diagram node into base64 PNG bytes (without `data:` prefix). */
export async function diagramMediaToPngBase64(media: Element, doc: Document): Promise<string | null> {
  let pngUrl: string | null = null;
  if (media instanceof SVGSVGElement) {
    const rect = media.getBoundingClientRect();
    pngUrl = await rasterizeSvg(media, Math.round(rect.width), Math.round(rect.height), '#ffffff', doc);
  } else if (media instanceof HTMLImageElement) {
    const src = media.currentSrc.length > 0 ? media.currentSrc : (media.getAttribute('src') ?? '');
    const w = media.naturalWidth || Math.round(media.getBoundingClientRect().width) || 640;
    const h = media.naturalHeight || Math.round(media.getBoundingClientRect().height) || 360;
    if (/^data:image\/svg\+xml/i.test(src)) {
      pngUrl = await rasterizeSvgDataUrl(src, w, h, '#ffffff', doc);
    } else if (/^https?:|^data:/i.test(src)) {
      pngUrl = await drawImageToPng(src, w, h, '#ffffff', doc);
    }
  }
  if (pngUrl === null) {
    return null;
  }
  const idx = pngUrl.indexOf(',');
  return idx >= 0 ? pngUrl.slice(idx + 1) : null;
}

/** The rendered HTML and plain text for the clipboard. */
export async function renderedPreviewCopy(
  source: PreviewCopySource,
): Promise<PreviewCopyResult> {
  const { root, doc, range } = source;
  captureSnapshots(root, doc);
  let fragment: DocumentFragment;
  try {
    if (range !== null) {
      fragment = range.cloneContents();
    } else {
      fragment = doc.createDocumentFragment();
      for (const child of Array.from(root.childNodes)) {
        fragment.appendChild(child.cloneNode(true));
      }
    }
    applySnapshots(fragment, range?.commonAncestorContainer ?? null);
    const text = extractCleanPlainText(fragment);
    await embedPictures(fragment, doc);
    unwrapRenderedDiagramCards(fragment);
    const pngDataUrl = extractSinglePngDataUrl(fragment, text);

    const wrapper = doc.createElement('div');
    const bodyStyle = snapshots.get('0')?.style ?? doc.defaultView?.getComputedStyle(root);
    if (bodyStyle !== undefined) {
      wrapper.setAttribute(
        'style',
        [
          `color: ${bodyStyle.color}`,
          `font-family: ${bodyStyle.fontFamily}`,
          `font-size: ${bodyStyle.fontSize}`,
          `line-height: ${bodyStyle.lineHeight}`,
        ].join('; '),
      );
    }
    wrapper.appendChild(fragment);
    return pngDataUrl === undefined
      ? { html: wrapper.outerHTML, text }
      : { html: wrapper.outerHTML, text, pngDataUrl };
  } finally {
    clearSnapshots(root);
  }
}
