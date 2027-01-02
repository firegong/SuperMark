import type { BookMetadata, CompileAssetPayload } from './compileEngine';

export type CoverPresetId =
  | 'classic-navy'
  | 'editorial-cream'
  | 'obsidian-tech'
  | 'forest-botanical'
  | 'swiss-minimal'
  | 'hanji-ink'
  | 'terracotta-warm'
  | 'dawn-gradient';

export interface CoverPreset {
  id: CoverPresetId;
  label: string;
  bgTop: string;
  bgBottom: string;
  accent: string;
  titleColor: string;
  subtitleColor: string;
  metaColor: string;
  borderColor: string;
  fontFamily: string;
  layout: 'framed' | 'band' | 'minimal' | 'editorial';
}

export const COVER_PRESETS: ReadonlyArray<CoverPreset> = [
  {
    id: 'classic-navy',
    label: 'Classic Navy',
    bgTop: '#162447',
    bgBottom: '#0d152a',
    accent: '#d4af37',
    titleColor: '#f8f5ec',
    subtitleColor: '#d9d2c0',
    metaColor: '#b9c4d6',
    borderColor: '#d4af37',
    fontFamily: '"Noto Serif KR", Georgia, serif',
    layout: 'framed',
  },
  {
    id: 'editorial-cream',
    label: 'Editorial Cream',
    bgTop: '#f8f3e8',
    bgBottom: '#ece2ce',
    accent: '#8c2d19',
    titleColor: '#1f1b16',
    subtitleColor: '#4e4337',
    metaColor: '#6d5e4c',
    borderColor: '#cbbda2',
    fontFamily: '"Noto Serif KR", "KoPubWorldBatang", Georgia, serif',
    layout: 'editorial',
  },
  {
    id: 'obsidian-tech',
    label: 'Obsidian Tech',
    bgTop: '#111827',
    bgBottom: '#030712',
    accent: '#38bdf8',
    titleColor: '#f9fafb',
    subtitleColor: '#94a3b8',
    metaColor: '#cbd5e1',
    borderColor: '#1e293b',
    fontFamily: '"Pretendard", -apple-system, BlinkMacSystemFont, sans-serif',
    layout: 'band',
  },
  {
    id: 'forest-botanical',
    label: 'Forest Botanical',
    bgTop: '#1f3b2c',
    bgBottom: '#13251b',
    accent: '#d9b382',
    titleColor: '#f3efe6',
    subtitleColor: '#cfe0d4',
    metaColor: '#a8c2b0',
    borderColor: '#5c826b',
    fontFamily: '"Noto Serif KR", Georgia, serif',
    layout: 'framed',
  },
  {
    id: 'swiss-minimal',
    label: 'Swiss Minimal',
    bgTop: '#ffffff',
    bgBottom: '#f3f4f6',
    accent: '#dc2626',
    titleColor: '#111827',
    subtitleColor: '#374151',
    metaColor: '#4b5563',
    borderColor: '#e5e7eb',
    fontFamily: '"Pretendard", "Helvetica Neue", Arial, sans-serif',
    layout: 'minimal',
  },
  {
    id: 'hanji-ink',
    label: 'Hanji Ink',
    bgTop: '#efe9dc',
    bgBottom: '#e2d8c5',
    accent: '#9f2a2b',
    titleColor: '#1c1917',
    subtitleColor: '#44403c',
    metaColor: '#57534e',
    borderColor: '#a8a29e',
    fontFamily: '"Noto Serif KR", "KoPubWorldBatang", serif',
    layout: 'editorial',
  },
  {
    id: 'terracotta-warm',
    label: 'Terracotta Warm',
    bgTop: '#9a432d',
    bgBottom: '#5e2317',
    accent: '#f5d0a9',
    titleColor: '#fff7ed',
    subtitleColor: '#fed7aa',
    metaColor: '#fde68a',
    borderColor: '#f5d0a9',
    fontFamily: '"Noto Serif KR", Georgia, serif',
    layout: 'band',
  },
  {
    id: 'dawn-gradient',
    label: 'Dawn Gradient',
    bgTop: '#312e81',
    bgBottom: '#be185d',
    accent: '#fde68a',
    titleColor: '#ffffff',
    subtitleColor: '#f5d0fe',
    metaColor: '#e0e7ff',
    borderColor: 'rgba(255,255,255,0.45)',
    fontFamily: '"Pretendard", -apple-system, BlinkMacSystemFont, sans-serif',
    layout: 'minimal',
  },
];

function escapeSvgXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function charDisplayWeight(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  // Wide CJK / Hangul / Hiragana / Katakana / Fullwidth characters
  if (
    (code >= 0x1100 && code <= 0x11ff)
    || (code >= 0x2e80 && code <= 0x9fff)
    || (code >= 0xac00 && code <= 0xd7af)
    || (code >= 0xf900 && code <= 0xfaff)
    || (code >= 0xff00 && code <= 0xffef)
  ) {
    return 1.6;
  }
  return ch === ' ' ? 0.55 : 1.0;
}

function textDisplayWeight(text: string): number {
  let total = 0;
  for (const ch of text) {
    total += charDisplayWeight(ch);
  }
  return total;
}

/**
 * CJK-aware line wrapper for generated SVG covers.
 * Wide CJK characters are weighted ~1.6x relative to Latin characters so titles
 * fit comfortably inside the 1600×2560 cover frame without overflowing.
 */
export function wrapCoverTitleLines(
  text: string,
  maxCharsPerLine: number,
  maxLines = 4,
): string[] {
  const trimmed = text.trim().replace(/\s+/g, ' ');
  if (trimmed.length === 0) {
    return ['Untitled'];
  }
  const limit = Math.max(4, maxCharsPerLine);
  const tokens = trimmed.split(' ');
  const lines: string[] = [];
  let current = '';

  const pushWrappedLongToken = (token: string) => {
    let chunk = '';
    for (const ch of token) {
      if (chunk.length > 0 && textDisplayWeight(chunk + ch) > limit) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk += ch;
      }
    }
    current = chunk;
  };

  for (const token of tokens) {
    if (current.length === 0) {
      if (textDisplayWeight(token) > limit) {
        pushWrappedLongToken(token);
      } else {
        current = token;
      }
    } else if (textDisplayWeight(`${current} ${token}`) <= limit) {
      current = `${current} ${token}`;
    } else {
      lines.push(current);
      if (textDisplayWeight(token) > limit) {
        pushWrappedLongToken(token);
      } else {
        current = token;
      }
    }
  }
  if (current.length > 0) {
    lines.push(current);
  }

  if (lines.length > maxLines) {
    const truncated = lines.slice(0, maxLines);
    const last = truncated[maxLines - 1];
    truncated[maxLines - 1] = last.length > 1 ? `${last.slice(0, -1)}…` : `${last}…`;
    return truncated;
  }
  return lines;
}

function encodeSvgUtf8Base64(svg: string): string {
  if (typeof TextEncoder !== 'undefined') {
    const bytes = new TextEncoder().encode(svg);
    let binary = '';
    for (const b of bytes) {
      binary += String.fromCharCode(b);
    }
    return btoa(binary);
  }
  const encoded = encodeURIComponent(svg);
  let binary = '';
  for (let i = 0; i < encoded.length; i += 1) {
    if (encoded[i] === '%') {
      binary += String.fromCharCode(Number.parseInt(encoded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      binary += encoded[i];
    }
  }
  return btoa(binary);
}

export function generateBookCoverSvg(
  metadata: Pick<BookMetadata, 'title' | 'subtitle' | 'authors' | 'publisher' | 'seriesName' | 'seriesPosition'>,
  presetId: CoverPresetId,
): string {
  const preset = COVER_PRESETS.find(p => p.id === presetId) ?? COVER_PRESETS[0];
  const width = 1600;
  const height = 2560;
  const titleText = metadata.title.trim() || 'Untitled Book';
  const subtitleText = metadata.subtitle.trim();
  const authorsText = metadata.authors.map(a => a.trim()).filter(Boolean).join(' · ');
  const publisherText = metadata.publisher.trim();
  const seriesLabel = (metadata.seriesName?.trim() ?? '').length > 0
    ? `${metadata.seriesName?.trim()}${metadata.seriesPosition !== undefined && metadata.seriesPosition > 0 ? ` · Vol. ${metadata.seriesPosition}` : ''}`
    : '';

  const titleLines = wrapCoverTitleLines(titleText, 13, 4);
  const titleFontSize = titleLines.length >= 4 ? 112 : titleLines.length === 3 ? 128 : 148;
  const titleLineHeight = Math.round(titleFontSize * 1.24);
  const titleStartY = 920 - Math.round(((titleLines.length - 1) * titleLineHeight) / 2);

  let decor = '';
  if (preset.layout === 'framed') {
    decor = [
      `<rect x="88" y="88" width="${width - 176}" height="${height - 176}" fill="none" stroke="${escapeSvgXml(preset.borderColor)}" stroke-width="5" opacity="0.88" />`,
      `<rect x="122" y="122" width="${width - 244}" height="${height - 244}" fill="none" stroke="${escapeSvgXml(preset.borderColor)}" stroke-width="2" opacity="0.52" />`,
      `<line x1="620" y1="1380" x2="980" y2="1380" stroke="${escapeSvgXml(preset.accent)}" stroke-width="4" />`,
    ].join('\n  ');
  } else if (preset.layout === 'band') {
    decor = [
      `<rect x="0" y="0" width="${width}" height="48" fill="${escapeSvgXml(preset.accent)}" />`,
      `<rect x="0" y="1560" width="${width}" height="14" fill="${escapeSvgXml(preset.accent)}" opacity="0.85" />`,
      `<rect x="140" y="150" width="120" height="12" fill="${escapeSvgXml(preset.accent)}" />`,
    ].join('\n  ');
  } else if (preset.layout === 'editorial') {
    decor = [
      `<rect x="120" y="180" width="${width - 240}" height="${height - 360}" fill="none" stroke="${escapeSvgXml(preset.borderColor)}" stroke-width="3" />`,
      `<line x1="120" y1="420" x2="${width - 120}" y2="420" stroke="${escapeSvgXml(preset.accent)}" stroke-width="6" />`,
      `<line x1="560" y1="1420" x2="1040" y2="1420" stroke="${escapeSvgXml(preset.accent)}" stroke-width="3" />`,
    ].join('\n  ');
  } else {
    decor = [
      `<rect x="140" y="210" width="180" height="18" fill="${escapeSvgXml(preset.accent)}" />`,
      `<line x1="140" y1="2240" x2="${width - 140}" y2="2240" stroke="${escapeSvgXml(preset.borderColor)}" stroke-width="3" />`,
    ].join('\n  ');
  }

  const alignCenter = preset.layout === 'framed' || preset.layout === 'editorial';
  const textX = alignCenter ? width / 2 : 140;
  const textAnchor = alignCenter ? 'middle' : 'start';

  const seriesEl = seriesLabel.length > 0
    ? `<text x="${textX}" y="340" text-anchor="${textAnchor}" fill="${escapeSvgXml(preset.accent)}" font-family="${escapeSvgXml(preset.fontFamily)}" font-size="42" font-weight="600" letter-spacing="4">${escapeSvgXml(seriesLabel.toUpperCase())}</text>`
    : '';

  const titleTspans = titleLines
    .map((line, idx) => `<tspan x="${textX}" dy="${idx === 0 ? 0 : titleLineHeight}">${escapeSvgXml(line)}</tspan>`)
    .join('');
  const titleEl = `<text x="${textX}" y="${titleStartY}" text-anchor="${textAnchor}" fill="${escapeSvgXml(preset.titleColor)}" font-family="${escapeSvgXml(preset.fontFamily)}" font-size="${titleFontSize}" font-weight="700">${titleTspans}</text>`;

  const subtitleY = titleStartY + (titleLines.length - 1) * titleLineHeight + 135;
  const subtitleLines = subtitleText.length > 0 ? wrapCoverTitleLines(subtitleText, 24, 2) : [];
  const subtitleEl = subtitleLines.length > 0
    ? `<text x="${textX}" y="${subtitleY}" text-anchor="${textAnchor}" fill="${escapeSvgXml(preset.subtitleColor)}" font-family="${escapeSvgXml(preset.fontFamily)}" font-size="56" font-weight="400">${subtitleLines.map((line, idx) => `<tspan x="${textX}" dy="${idx === 0 ? 0 : 76}">${escapeSvgXml(line)}</tspan>`).join('')}</text>`
    : '';

  const authorsEl = authorsText.length > 0
    ? `<text x="${textX}" y="1900" text-anchor="${textAnchor}" fill="${escapeSvgXml(preset.metaColor)}" font-family="${escapeSvgXml(preset.fontFamily)}" font-size="60" font-weight="500" letter-spacing="2">${escapeSvgXml(authorsText)}</text>`
    : '';

  const publisherEl = publisherText.length > 0
    ? `<text x="${textX}" y="2330" text-anchor="${textAnchor}" fill="${escapeSvgXml(preset.metaColor)}" font-family="${escapeSvgXml(preset.fontFamily)}" font-size="40" font-weight="400" letter-spacing="3">${escapeSvgXml(publisherText)}</text>`
    : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeSvgXml(titleText)}">
  <defs>
    <linearGradient id="cover-bg" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${escapeSvgXml(preset.bgTop)}" />
      <stop offset="100%" stop-color="${escapeSvgXml(preset.bgBottom)}" />
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="${width}" height="${height}" fill="url(#cover-bg)" />
  ${decor}
  ${seriesEl}
  ${titleEl}
  ${subtitleEl}
  ${authorsEl}
  ${publisherEl}
</svg>`;
}

/**
 * Rasterizes the generated 1600×2560 cover SVG to a PNG `CompileAssetPayload`
 * in browser environments, falling back cleanly to `image/svg+xml` in headless/Jest runtimes.
 */
export async function rasterizeCoverSvgToAsset(
  svg: string,
  title = 'cover',
): Promise<CompileAssetPayload> {
  const svgFallback = (): CompileAssetPayload => ({
    id: 'cover-image',
    fileName: 'images/cover.svg',
    mimeType: 'image/svg+xml',
    base64Data: encodeSvgUtf8Base64(svg),
    isCover: true,
  });

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return svgFallback();
  }

  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 2560;
    const ctx = canvas.getContext('2d');
    if (ctx === null) {
      return svgFallback();
    }

    const svgDataUrl = `data:image/svg+xml;base64,${encodeSvgUtf8Base64(svg)}`;
    const loaded = await new Promise<HTMLImageElement | null>(resolve => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = svgDataUrl;
    });
    if (loaded === null) {
      return svgFallback();
    }
    ctx.drawImage(loaded, 0, 0, canvas.width, canvas.height);
    const pngDataUrl = canvas.toDataURL('image/png');
    const commaIdx = pngDataUrl.indexOf(',');
    if (commaIdx === -1) {
      return svgFallback();
    }
    const base64Data = pngDataUrl.slice(commaIdx + 1);
    if (base64Data.length === 0) {
      return svgFallback();
    }
    return {
      id: 'cover-image',
      fileName: 'images/cover.png',
      mimeType: 'image/png',
      base64Data,
      isCover: true,
    };
  } catch {
    void title;
    return svgFallback();
  }
}
