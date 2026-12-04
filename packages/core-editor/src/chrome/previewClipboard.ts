/**
 * Copying the preview as rich content.
 *
 * Copying the raw preview markup pastes broken images (diagram images point at the asset
 * protocol or a local diagram server) and unstyled code blocks (their look comes from the app's
 * stylesheet, which the target app does not have). This module builds a self-contained fragment:
 * diagrams and images become data URLs, and the computed look is written onto every element as
 * inline styles, so the pasted result matches the preview.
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

function inlineStyleText(snapshot: CopySnapshot): string {
  const parts: string[] = [];
  for (const property of copiedStyleProperties) {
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
  const invoke = (window as unknown as { __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> } }).__TAURI_INTERNALS__?.invoke;
  if (typeof invoke !== 'function') {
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

async function imageSourceToDataUrl(src: string): Promise<string | null> {
  if (src === '' || src.startsWith('data:')) {
    return src === '' ? null : src;
  }
  try {
    const response = await fetch(src);
    if (!response.ok) {
      return null;
    }
    return await blobToDataUrl(await response.blob());
  } catch {
    return null;
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('image could not be loaded'));
    image.src = src;
  });
}

/** An SVG image that is self-contained (data URL), used when rasterizing is not possible. */
function svgDataUrl(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const markup = new XMLSerializer().serializeToString(clone);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
}

async function rasterizeSvg(
  svg: SVGSVGElement,
  width: number,
  height: number,
  background: string,
): Promise<string | null> {
  if (width <= 0 || height <= 0) {
    return null;
  }
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));

  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = await loadImage(url);
    const scale = Math.min(2, 4096 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (context === null) {
      return null;
    }
    if (background !== '' && background !== 'transparent' && background !== 'rgba(0, 0, 0, 0)') {
      context.fillStyle = background;
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Makes every image in `fragment` self-contained, and turns SVG diagrams into PNG images. */
async function embedPictures(fragment: DocumentFragment, doc: Document): Promise<void> {
  const images = Array.from(fragment.querySelectorAll('img'));
  for (const image of images) {
    const snapshotToken = image.getAttribute(copyTokenAttribute);
    const snapshot = snapshotToken === null ? undefined : snapshots.get(snapshotToken);
    await inlinePicture(image, snapshot);
  }

  const svgs = Array.from(fragment.querySelectorAll('svg'))
    .filter(svg => svg.parentElement?.closest('svg') === null);
  for (const svg of svgs) {
    const token = svg.getAttribute(copyTokenAttribute);
    const snapshot = token === null ? undefined : snapshots.get(token);
    const width = snapshot?.width ?? svg.clientWidth;
    const height = snapshot?.height ?? svg.clientHeight;
    const holder = svg.parentElement;
    const holderStyle = holder === null ? null : doc.defaultView?.getComputedStyle(holder) ?? null;
    const background = holderStyle?.backgroundColor ?? 'transparent';
    const png = await rasterizeSvg(svg as SVGSVGElement, width, height, background);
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
): Promise<void> {
  const src = image.currentSrc !== '' ? image.currentSrc : image.src;
  const assetPath = image.getAttribute('data-sm-asset-path');
  const dataUrl = (assetPath === null ? null : await localImageDataUrl(assetPath))
    ?? await imageSourceToDataUrl(src);
  if (dataUrl !== null) {
    image.setAttribute('src', dataUrl);
  }
  if (snapshot !== undefined) {
    if (snapshot.width > 0) {
      image.setAttribute('width', String(Math.round(snapshot.width)));
    }
    if (snapshot.height > 0) {
      image.setAttribute('height', String(Math.round(snapshot.height)));
    }
    image.style.width = `${Math.round(snapshot.width)}px`;
    image.style.height = `${Math.round(snapshot.height)}px`;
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

/** Applies the recorded look and drops interactive or invisible leftovers. */
function applySnapshots(fragment: DocumentFragment): void {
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

  // Controls and diagram status lines are app chrome, not document content.
  fragment.querySelectorAll('.markedit-diagram-status, button, [contenteditable], style').forEach(element => element.remove());
  fragment.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
  fragment.querySelectorAll('[data-sm-asset-path]').forEach(element => element.removeAttribute('data-sm-asset-path'));
}

/** The rendered HTML and plain text for the clipboard. */
export async function renderedPreviewCopy(
  source: PreviewCopySource,
): Promise<{ html: string; text: string }> {
  const { root, doc, range } = source;
  captureSnapshots(root, doc);
  let fragment: DocumentFragment;
  let text: string;
  try {
    if (range !== null) {
      fragment = range.cloneContents();
      text = range.toString();
    } else {
      fragment = doc.createDocumentFragment();
      for (const child of Array.from(root.childNodes)) {
        fragment.appendChild(child.cloneNode(true));
      }
      text = root.innerText || root.textContent || '';
    }
    applySnapshots(fragment);
    await embedPictures(fragment, doc);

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
    return { html: wrapper.outerHTML, text };
  } finally {
    clearSnapshots(root);
  }
}
