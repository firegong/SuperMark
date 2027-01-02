import { getDocumentPath } from '../common/documentPath';
import { getEditorText } from '../core';
import { hydrateDiagrams, renderDiagramWithPlugin } from '../modules/markdown-renderer/plugins/registry';
import { diagramMediaToPngBase64 } from './previewClipboard';
import { t, tf } from './i18n';

export type PandocExportFormat = 'docx' | 'epub' | 'hwpx' | 'pages' | 'html';

export interface PandocAssetPayload {
  relativePath: string;
  base64Data: string;
}

interface PandocStatusResponse {
  available: boolean;
  command: string;
  version?: string | null;
  error?: string | null;
}

const DIAGRAM_LANGS = new Set([
  'mermaid', 'mmd', 'plantuml', 'puml', 'uml',
  'graphviz', 'dot', 'd2', 'drawio', 'diagramsnet', 'mxgraph',
]);

function invoke(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  return (window as unknown as { __TAURI_INTERNALS__?: { invoke?: InvokeFn } }).__TAURI_INTERNALS__?.invoke;
}

interface InvokeFn {
  (cmd: string, args?: Record<string, unknown>): Promise<unknown>;
}

function showAlert(title: string, message: string): void {
  const ui = window.chromeUI;
  if (ui !== undefined) {
    void ui.showAlert({ title, message });
  } else {
    console.info(`[MarkEdit] ${title}: ${message}`);
  }
}

export function normalizeCalloutLineForPandoc(line: string): string {
  const match = /^(>\s*)\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\s+(.*))?$/i.exec(line);
  if (match === null) {
    return line;
  }
  const prefix = match[1];
  const kind = match[2].toUpperCase();
  const title = (match[3] as string | undefined)?.trim() ?? '';
  return title.length > 0 ? `${prefix}**${kind}: ${title}**` : `${prefix}**${kind}**`;
}

function extractCaptionFromInfo(info: string, bodyLines: string[]): string {
  const infoCap = /caption\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(info);
  const rawInfoCap = infoCap?.[1] ?? infoCap?.[2];
  if (rawInfoCap !== undefined && rawInfoCap.trim().length > 0) {
    return rawInfoCap.trim();
  }
  for (const line of bodyLines) {
    const chunkCap = /^#\|\s*(?:fig-cap|caption)\s*:\s*(?:"([^"]*)"|'([^']*)'|(.+?))\s*$/.exec(line.trim());
    const found = chunkCap?.[1] ?? chunkCap?.[2] ?? chunkCap?.[3];
    if (found !== undefined && found.trim().length > 0) {
      return found.trim();
    }
  }
  return 'Diagram';
}

function parseDiagramBlockLang(info: string): string | null {
  const trimmed = info.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const braceMatch = /^\{([^}\s,]+)(?:[\s,}].*)?\}$/.exec(trimmed);
  const rawLang = (braceMatch !== null ? braceMatch[1] : trimmed.split(/\s+/)[0]).toLowerCase();
  return DIAGRAM_LANGS.has(rawLang) ? rawLang : null;
}

/**
 * Replaces fenced diagram blocks with pre-rendered PNG image links and normalizes SuperMark
 * callouts so Pandoc exports clean DOCX, EPUB, HWPX, and standalone HTML documents.
 */
export async function preprocessMarkdownForPandoc(
  markdown: string,
  resolveDiagramPng: (lang: string, code: string, index: number) => Promise<string | null>,
): Promise<{ stagedMarkdown: string; assets: PandocAssetPayload[] }> {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  const assets: PandocAssetPayload[] = [];
  let diagramIndex = 0;

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})[ \t]*(.*)$/.exec(line);
    if (fenceMatch !== null) {
      const fence = fenceMatch[1];
      const fenceChar = fence[0];
      const info = fenceMatch[2];
      const closeIndex = lines.findIndex((candidate, idx) => {
        if (idx <= i) {
          return false;
        }
        const t = candidate.trim();
        return t.length >= fence.length && t[0] === fenceChar && [...t].every(ch => ch === fenceChar);
      });

      if (closeIndex !== -1) {
        const blockLines = lines.slice(i + 1, closeIndex);
        const diagramLang = parseDiagramBlockLang(info);
        if (diagramLang !== null) {
          diagramIndex += 1;
          const code = blockLines.filter(l => !/^\s*#\|\s*/.test(l)).join('\n');
          const b64 = await resolveDiagramPng(diagramLang, code, diagramIndex);
          if (b64 !== null) {
            const relPath = `__supermark_assets__/diagram-${diagramIndex}.png`;
            assets.push({ relativePath: relPath, base64Data: b64 });
            const caption = extractCaptionFromInfo(info, blockLines);
            out.push(`![${caption}](${relPath})`);
            i = closeIndex + 1;
            continue;
          }
        }
        out.push(line, ...blockLines, lines[closeIndex]);
        i = closeIndex + 1;
        continue;
      }
    }

    out.push(normalizeCalloutLineForPandoc(line));
    i += 1;
  }

  return { stagedMarkdown: out.join('\n'), assets };
}

async function renderDiagramToPngBase64(lang: string, code: string): Promise<string | null> {
  const html = renderDiagramWithPlugin(lang, code);
  if (html === null) {
    return null;
  }
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-99999px';
  host.style.top = '0';
  host.style.width = '900px';
  host.innerHTML = html;
  document.body.appendChild(host);
  let timeoutCleanup: (() => void) | undefined;
  const timeout = new Promise<null>(resolve => {
    const timer = setTimeout(() => resolve(null), 4000);
    timeoutCleanup = () => clearTimeout(timer);
  });
  try {
    const work = (async (): Promise<string | null> => {
      await hydrateDiagrams(host);
      const media = host.querySelector('img.markedit-diagram-image, svg');
      if (media === null) {
        return null;
      }
      return diagramMediaToPngBase64(media, document);
    })();
    const result = await Promise.race([work, timeout]);
    return result;
  } catch (error) {
    console.warn(`[MarkEdit] Diagram rasterization skipped for ${lang}:`, error);
    return null;
  } finally {
    timeoutCleanup?.();
    host.remove();
  }
}

function defaultFileName(docPath: string | null, format: PandocExportFormat): string {
  const ext = format === 'html' ? 'html' : format;
  if (docPath === null) {
    return `Untitled.${ext}`;
  }
  const base = docPath.split(/[\\/]/).pop() ?? 'Untitled';
  const stem = base.replace(/\.[^.]+$/, '') || 'Untitled';
  return `${stem}.${ext}`;
}

function formatDisplayName(format: PandocExportFormat): { filter: string; ext: string; title: string } {
  switch (format) {
    case 'docx':
      return { filter: t('Word Document'), ext: 'docx', title: t('Word (DOCX)') };
    case 'epub':
      return { filter: t('EPUB Book'), ext: 'epub', title: t('EPUB') };
    case 'hwpx':
      return { filter: t('Hangul HWPX Document'), ext: 'hwpx', title: t('HWPX') };
    case 'pages':
      return { filter: t('Apple Pages Document'), ext: 'pages', title: t('Apple Pages') };
    case 'html':
      return { filter: t('HTML Document'), ext: 'html', title: t('Standalone HTML (Pandoc)') };
  }
}

export async function exportDocumentWithPandoc(format: PandocExportFormat): Promise<void> {
  const inv = invoke();
  if (inv === undefined) {
    showAlert(t('Pandoc Export'), t('Pandoc export is available only in the desktop app.'));
    return;
  }

  try {
    if (format !== 'hwpx' && format !== 'pages') {
      const status = (await inv('pandoc_status')) as PandocStatusResponse;
      if (!status.available) {
        const fallbackMsg = t('Install Pandoc (https://pandoc.org) or configure its path in Settings → General → External Applications.');
        showAlert(t('Pandoc Not Installed'), status.error ?? fallbackMsg);
        return;
      }
    }

    const docPath = getDocumentPath();
    const { filter, ext, title } = formatDisplayName(format);
    const defaultDir = docPath === null ? null : docPath.replace(/[\\/][^\\/]+$/, '');
    const outputPath = (await inv('choose_export_path', {
      filterName: filter,
      extensions: [ext],
      defaultDirectory: defaultDir,
      fileName: defaultFileName(docPath, format),
    })) as string | null;

    if (outputPath === null || outputPath.length === 0) {
      return;
    }

    const { stagedMarkdown, assets } = await preprocessMarkdownForPandoc(
      getEditorText(),
      (lang, code) => renderDiagramToPngBase64(lang, code),
    );

    await inv('pandoc_export', {
      sourcePath: docPath,
      stagedMarkdown,
      outputPath,
      format,
      assets,
    });

    const successTitle = format === 'hwpx'
      ? t('HWPX Export Complete')
      : format === 'pages'
        ? t('Apple Pages Export Complete')
        : t('Pandoc Export Complete');
    showAlert(
      successTitle,
      tf('Exported {title} to:\n{path}', { title, path: outputPath }),
    );
  } catch (error) {
    const errorTitle = format === 'hwpx'
      ? t('HWPX Export Failed')
      : format === 'pages'
        ? t('Apple Pages Export Failed')
        : t('Pandoc Export Failed');
    showAlert(
      errorTitle,
      error instanceof Error ? error.message : String(error),
    );
  }
}
