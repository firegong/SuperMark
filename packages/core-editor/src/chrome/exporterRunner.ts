import { getDocumentPath } from '../common/documentPath';
import { getEditorText } from '../core';
import {
  getExporterById,
  getExporterMenuDescriptors,
  listExporters,
  type ExportContext,
  type ExportOutput,
  type NativeExportFormat,
} from '../modules/exporters';
import { renderMarkdownAsync } from '../modules/markdown-renderer';
import { hydrateDiagrams } from '../modules/markdown-renderer/plugins/registry';
import { exportDocumentWithPandoc, preprocessMarkdownForPandoc } from './pandocExport';
import { diagramMediaToPngBase64 } from './previewClipboard';

const NATIVE_EXPORTER_IDS: Record<NativeExportFormat, string[]> = {
  hwpx: ['hwpx', 'supermark-export-hwpx'],
  docx: ['docx', 'supermark-export-docx'],
  epub: ['epub', 'supermark-export-epub'],
  pages: ['pages', 'supermark-export-pages'],
  html: ['pandoc-html', 'supermark-export-pandoc-html'],
};

export function isNativeExporterInstalled(format: NativeExportFormat): boolean {
  const candidates = NATIVE_EXPORTER_IDS[format];
  const installed = listExporters();
  return candidates.some(id => installed.some(exp => exp.id === id));
}

interface TauriInvoke {
  (cmd: string, args?: Record<string, unknown>): Promise<unknown>;
}

let lastSyncedExportersJson: string | null = null;

function invokeHost(): TauriInvoke | undefined {
  return (window as unknown as { __TAURI_INTERNALS__?: { invoke?: TauriInvoke } }).__TAURI_INTERNALS__?.invoke;
}

function showAlert(title: string, message: string): void {
  const ui = window.chromeUI;
  if (ui !== undefined) {
    void ui.showAlert({ title, message });
  } else {
    console.info(`[SuperMark] ${title}: ${message}`);
  }
}

function deriveTitle(documentPath: string | null, markdown: string): string {
  if (documentPath !== null && documentPath.trim().length > 0) {
    const fileName = documentPath.split(/[\\/]/).pop() ?? '';
    const stem = fileName.replace(/\.[^.]+$/, '').trim();
    if (stem.length > 0) {
      return stem;
    }
  }
  const heading = /^\s*#\s+(.+)$/m.exec(markdown)?.[1]?.trim();
  if (heading !== undefined && heading.length > 0) {
    return heading.replace(/[\\/:*?"<>|]/g, '').slice(0, 64).trim() || 'Untitled';
  }
  return 'Untitled';
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function utf8TextToBase64(text: string): string {
  if (typeof TextEncoder === 'function') {
    return uint8ArrayToBase64(new TextEncoder().encode(text));
  }
  return btoa(unescape(encodeURIComponent(text)));
}

async function prepareDiagramAssets(markdown: string) {
  return preprocessMarkdownForPandoc(markdown, async (lang, code) => {
    const { renderDiagramWithPlugin } = await import('../modules/markdown-renderer/plugins/registry');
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
    try {
      await hydrateDiagrams(host);
      const media = host.querySelector('img.markedit-diagram-image, svg');
      return media === null ? null : await diagramMediaToPngBase64(media, document);
    } finally {
      host.remove();
    }
  });
}

function normalizeExportOutput(
  output: ExportOutput,
  defaultFileName: string,
  defaultExtension: string,
  defaultFilterName?: string,
): {
  base64Data: string;
  fileName: string;
  extension: string;
  filterName?: string;
} {
  if (typeof output === 'string') {
    return {
      base64Data: utf8TextToBase64(output),
      fileName: defaultFileName,
      extension: defaultExtension,
      filterName: defaultFilterName,
    };
  }
  if (output instanceof Uint8Array) {
    return {
      base64Data: uint8ArrayToBase64(output),
      fileName: defaultFileName,
      extension: defaultExtension,
      filterName: defaultFilterName,
    };
  }

  if (!('data' in output)) {
    throw new Error('Exporter returned an invalid payload.');
  }

  const ext = (output.extension ?? defaultExtension).replace(/^\.+/, '').toLowerCase() || defaultExtension;
  const fileName = output.fileName ?? defaultFileName;
  const filterName = output.filterName ?? defaultFilterName;

  if (output.data instanceof Uint8Array) {
    return {
      base64Data: uint8ArrayToBase64(output.data),
      fileName,
      extension: ext,
      filterName,
    };
  }
  if (output.encoding === 'base64') {
    return {
      base64Data: output.data,
      fileName,
      extension: ext,
      filterName,
    };
  }
  return {
    base64Data: utf8TextToBase64(output.data),
    fileName,
    extension: ext,
    filterName,
  };
}

export function syncExportersToHost(force = false): void {
  const exporters = getExporterMenuDescriptors();
  const serialized = JSON.stringify(exporters);
  if (!force && serialized === lastSyncedExportersJson) {
    return;
  }
  lastSyncedExportersJson = serialized;

  const invoke = invokeHost();
  if (invoke === undefined) {
    return;
  }
  void (async () => {
    try {
      await invoke('sync_window_exporters', { exporters });
    } catch {
      // Ignore when backend command isn't registered (e.g. standalone web/tests)
    }
  })();
}

export async function runExporterExtension(id: string): Promise<boolean> {
  const exporter = getExporterById(id);
  if (exporter === undefined) {
    showAlert('Exporter Not Available', `Exporter extension "${id}" is not loaded.`);
    return false;
  }

  const invoke = invokeHost();
  if (invoke === undefined) {
    showAlert('Export Unavailable', 'Host save dialog is unavailable in this environment.');
    return false;
  }

  try {
    const markdown = getEditorText();
    const documentPath = getDocumentPath();
    const title = deriveTitle(documentPath, markdown);
    const html = await renderMarkdownAsync(markdown);
    const defaultFileName = `${title}.${exporter.extension}`;

    const context: ExportContext = {
      markdown,
      html,
      title,
      documentPath,
      suggestedFileName: defaultFileName,
      prepareDiagrams: () => prepareDiagramAssets(markdown),
      exportNative: async (format: NativeExportFormat) => {
        await exportDocumentWithPandoc(format);
        return { handled: true };
      },
    };

    const output = await exporter.export(context);
    if (typeof output === 'object' && !(output instanceof Uint8Array) && 'handled' in output) {
      return true;
    }
    const normalized = normalizeExportOutput(
      output,
      defaultFileName,
      exporter.extension,
      exporter.filterName ?? exporter.name,
    );

    const saved = await invoke('save_exported_file', {
      defaultFileName: normalized.fileName,
      extension: normalized.extension,
      filterName: normalized.filterName ?? null,
      base64Data: normalized.base64Data,
    });

    if (typeof saved === 'string' && saved.length > 0) {
      showAlert('Export Complete', `Exported to:\n${saved}`);
      return true;
    }
    return false;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    showAlert('Export Failed', reason);
    return false;
  }
}

export function resetExporterSyncCacheForTesting(): void {
  lastSyncedExportersJson = null;
}
