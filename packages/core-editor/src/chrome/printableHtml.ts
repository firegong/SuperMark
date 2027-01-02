import { getDocumentPath } from '../common/documentPath';
import { getActiveMarkdownRenderer } from '../modules/markdown-renderer';
import type { MarkdownRendererEngine } from '../modules/markdown-renderer';

function getEditorText(): string {
  const editor = window.editor as typeof window.editor | undefined;
  return editor?.state.doc.toString() ?? '';
}

function stripFrontmatter(markdown: string): string {
  const normalized = markdown.replace(/\r\n?/g, '\n');
  const match = /^---\n[\s\S]*?\n---(?:\n|$)/.exec(normalized);
  return match === null ? normalized : normalized.slice(match[0].length);
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlAttr(text: string): string {
  return escapeHtmlText(text).replace(/"/g, '&quot;');
}

function stemName(path: string): string {
  const base = path.replace(/\\/g, '/').split('/').pop() ?? '';
  return base.replace(/\.[^.]+$/, '');
}

function sanitizePdfFileName(title: string): string {
  const cleaned = [...title.trim()]
    .map(ch => (ch.charCodeAt(0) < 0x20 || '<>:"/\\|?*'.includes(ch) ? '-' : ch))
    .join('')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${cleaned.length > 0 ? cleaned : 'Untitled'}.pdf`;
}

/**
 * Renders the active editor document into standalone printable HTML for single-document PDF export.
 */
export async function buildActiveDocumentPrintHtml(
  options: { pageSize?: string; orientation?: string; language?: string } = {},
): Promise<{ html: string; title: string; suggestedFileName: string }> {
  const docPath = getDocumentPath();
  const title = docPath !== null && docPath.trim().length > 0
    ? stemName(docPath)
    : 'Untitled';
  const body = stripFrontmatter(getEditorText());
  const engine: MarkdownRendererEngine = getActiveMarkdownRenderer();
  const renderedHtml = engine.renderAsync !== undefined
    ? await engine.renderAsync(body)
    : engine.render(body);
  const lang = options.language ?? 'ko';
  const wordBreak = lang.toLowerCase().startsWith('ko')
    ? 'word-break: keep-all; overflow-wrap: break-word;'
    : 'overflow-wrap: break-word;';
  const sizeKey = (options.pageSize ?? 'A4').toUpperCase();
  const pageBase = sizeKey === 'LETTER' ? 'Letter' : sizeKey === 'A5' ? 'A5' : sizeKey === '6X9' ? '6in 9in' : 'A4';
  const pageSizeCss = options.orientation === 'landscape' ? `${pageBase} landscape` : pageBase;
  const html = `<!DOCTYPE html>
<html lang="${escapeHtmlAttr(lang)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtmlText(title)}</title>
  <style>
@page { size: ${pageSizeCss}; margin: 14mm 12mm 14mm 12mm; }
html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  max-width: none;
  box-sizing: border-box;
  height: auto !important;
  overflow: visible !important;
  background: #ffffff;
  color: #111827;
  line-height: 1.7;
  ${wordBreak}
}
h1, h2, h3, h4, h5, h6 { line-height: 1.3; margin: 1.2em 0 0.5em; break-after: avoid; }
p { margin: 0 0 0.85em 0; }
pre, table, img, svg { max-width: 100%; box-sizing: border-box; }
table { border-collapse: collapse; width: 100%; margin: 1em 0; }
th, td { border: 1px solid #d1d5db; padding: 6px 10px; text-align: left; }
blockquote { margin: 1em 0; padding: 0.4em 1em; border-left: 3px solid #9ca3af; color: #374151; }
  </style>
</head>
<body>
${renderedHtml}
</body>
</html>`;
  return {
    html,
    title,
    suggestedFileName: sanitizePdfFileName(title),
  };
}
