/**
 * Fallback image rasterization (for platforms without native WebKit PDF->image capture)
 * and self-contained HTML export builder.
 */

import { renderedPreviewCopy } from './previewClipboard';

interface BundledFontFace {
  family: string;
  url: string;
  weight: string;
}

const bundledFontFaces: BundledFontFace[] = [
  { family: 'Pretendard Variable', url: 'fonts/PretendardVariable.woff2', weight: '45 920' },
  { family: 'D2Coding', url: 'fonts/D2Coding-Regular.woff2', weight: '400' },
  { family: 'D2Coding', url: 'fonts/D2Coding-Bold.woff2', weight: '700' },
];

const fontDataCache = new Map<string, Promise<string | null>>();

async function fontData(url: string): Promise<string | null> {
  const existing = fontDataCache.get(url);
  if (existing !== undefined) {
    return existing;
  }
  const pending = (async () => {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        return null;
      }
      return await blobToBase64(await response.blob());
    } catch {
      return null;
    }
  })();
  fontDataCache.set(url, pending);
  return pending;
}

async function embeddedFontCss(html: string): Promise<string> {
  const matching = bundledFontFaces.filter(face => html.includes(face.family));
  if (matching.length === 0) {
    return '';
  }
  const resolved = await Promise.all(matching.map(async face => {
    const data = await fontData(face.url);
    if (data === null) {
      return '';
    }
    return `@font-face{font-family:'${face.family}';src:url(data:font/woff2;base64,${data}) format('woff2');font-weight:${face.weight};font-style:normal;}`;
  }));
  return resolved.filter(rule => rule !== '').join('\n');
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result);
      const comma = result.indexOf(',');
      resolve(comma === -1 ? result : result.slice(comma + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function utf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('The rendered document could not be rasterized.'));
    image.src = src;
  });
}

function escapeHtmlText(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export type FallbackImageFormat = 'png' | 'jpg';

export interface PreviewImageOptions {
  width: number;
  height: number;
  padding: string;
  background: string;
  format?: FallbackImageFormat;
  /** Requested pixel density; clamped automatically for tall documents. */
  scale?: number;
  /** JPEG compression quality in `0.1..1.0` (ignored for PNG). */
  quality?: number;
}

/** Maximum canvas area and side, staying inside WebKit and Chromium limits. */
const maxCanvasArea = 64_000_000;
const maxCanvasSide = 16_384;

/** Computes clamped pixel dimensions and scale factor for canvas rasterization. */
export function clampExportDimensions(
  width: number,
  height: number,
  requestedScale = 1,
): { pixelWidth: number; pixelHeight: number; effectiveScale: number } {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const maxScaleSide = Math.min(maxCanvasSide / safeW, maxCanvasSide / safeH);
  const maxScaleArea = Math.sqrt(maxCanvasArea / (safeW * safeH));
  const effectiveScale = Math.max(0.1, Math.min(Math.max(0.25, requestedScale), maxScaleSide, maxScaleArea));
  return {
    pixelWidth: Math.max(1, Math.round(safeW * effectiveScale)),
    pixelHeight: Math.max(1, Math.round(safeH * effectiveScale)),
    effectiveScale,
  };
}

/** Renders the laid-out preview `root` to a PNG or JPG Blob using SVG `foreignObject` + canvas. */
export async function capturePreviewImage(root: HTMLElement, options: PreviewImageOptions): Promise<Blob> {
  const width = Math.max(1, Math.round(options.width));
  const height = Math.max(1, Math.round(options.height));
  const format = options.format ?? 'png';
  const quality = Math.min(1, Math.max(0.1, options.quality ?? 0.9));
  const { pixelWidth, pixelHeight, effectiveScale } = clampExportDimensions(width, height, options.scale ?? 1);
  if (!Number.isFinite(effectiveScale) || pixelWidth < 1 || pixelHeight < 1) {
    throw new Error('The document is too large to export as a single image; use paginated PDF or page images instead.');
  }

  const { html } = await renderedPreviewCopy({ root, doc: root.ownerDocument, range: null });
  const fontCss = await embeddedFontCss(html);
  const content = `<div xmlns="http://www.w3.org/1999/xhtml" style="box-sizing:border-box;width:${width}px;height:${height}px;padding:${options.padding};background:${options.background};overflow:hidden">${fontCss === '' ? '' : `<style>${fontCss}</style>`}${html}</div>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><foreignObject width="100%" height="100%">${content}</foreignObject></svg>`;
  const image = await loadImage(`data:image/svg+xml;base64,${utf8Base64(svg)}`);

  const canvas = document.createElement('canvas');
  canvas.width = pixelWidth;
  canvas.height = pixelHeight;
  const context = canvas.getContext('2d');
  if (context === null) {
    throw new Error('Canvas context is not available.');
  }
  context.fillStyle = options.background;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  const mimeType = format === 'jpg' ? 'image/jpeg' : 'image/png';
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, mimeType, quality));
  if (blob === null) {
    throw new Error(`The ${format.toUpperCase()} image could not be encoded.`);
  }
  return blob;
}

/** Backwards-compatible wrapper for PNG capture. */
export async function capturePreviewPng(root: HTMLElement, options: PreviewImageOptions): Promise<Blob> {
  return capturePreviewImage(root, { ...options, format: 'png' });
}

export interface StandaloneHtmlOptions {
  title: string;
  background: string;
  color: string;
  maxWidth?: number;
}

/** Builds a self-contained HTML5 document from the rendered preview root. */
export async function buildStandalonePreviewHtml(
  root: HTMLElement,
  options: StandaloneHtmlOptions,
): Promise<string> {
  const { html } = await renderedPreviewCopy({ root, doc: root.ownerDocument, range: null });
  const maxWidth = options.maxWidth ?? 860;
  const title = escapeHtmlText(options.title.replace(/\.html?$/i, '') || 'Document');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: ${options.background};
    color: ${options.color};
  }
  body {
    padding: 36px 24px 64px;
  }
  main {
    max-width: ${maxWidth}px;
    margin: 0 auto;
  }
  img {
    max-width: 100%;
    height: auto;
  }
  pre {
    overflow-x: auto;
  }
  @media print {
    body { padding: 0; }
    main { max-width: none; }
  }
</style>
</head>
<body>
<main>${html}</main>
</body>
</html>
`;
}
