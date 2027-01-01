export interface ExportDiagramAsset {
  relativePath: string;
  base64Data: string;
}

export type NativeExportFormat = 'docx' | 'epub' | 'hwpx' | 'pages' | 'html';

export interface ExportContext {
  markdown: string;
  html: string;
  title: string;
  documentPath: string | null;
  suggestedFileName: string;
  /** Converts fenced diagram blocks in `markdown` to PNG base64 image assets on demand. */
  prepareDiagrams: () => Promise<{ stagedMarkdown: string; assets: ExportDiagramAsset[] }>;
  /** Delegates to SuperMark's native host exporter (HWPX, DOCX, EPUB, Pages, Pandoc HTML). */
  exportNative?: (format: NativeExportFormat) => Promise<ExportOutput>;
}

export type ExportOutput =
  | string
  | Uint8Array
  | { handled: true }
  | {
    data: string | Uint8Array;
    encoding?: 'utf8' | 'base64';
    fileName?: string;
    extension?: string;
    filterName?: string;
  };

export interface ExporterExtension {
  id: string;
  name: string;
  extension: string;
  extensions?: string[];
  filterName?: string;
  description?: string;
  export: (context: ExportContext) => ExportOutput | Promise<ExportOutput>;
}

export interface ExporterMenuDescriptor {
  id: string;
  name: string;
  extension: string;
  filterName?: string;
}

const registeredExporters = new Map<string, ExporterExtension>();

function normalizeId(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
}

function normalizeExtension(raw: string): string {
  return raw.trim().replace(/^\.+/, '').toLowerCase();
}

export function registerExporter(exporter: ExporterExtension): ExporterExtension {
  const id = normalizeId(exporter.id);
  const name = exporter.name.trim();
  const extension = normalizeExtension(exporter.extension);
  if (id.length === 0) {
    throw new Error('Exporter id must not be empty');
  }
  if (name.length === 0) {
    throw new Error(`Exporter "${id}" must provide a non-empty name`);
  }
  if (extension.length === 0) {
    throw new Error(`Exporter "${id}" must provide a target file extension`);
  }

  const normalized: ExporterExtension = {
    ...exporter,
    id,
    name,
    extension,
    extensions: exporter.extensions?.map(normalizeExtension).filter(ext => ext.length > 0),
  };
  registeredExporters.set(id, normalized);
  return normalized;
}

export function unregisterExporter(id: string): boolean {
  return registeredExporters.delete(normalizeId(id));
}

export function resetExtensionExporters(): boolean {
  if (registeredExporters.size === 0) {
    return false;
  }
  registeredExporters.clear();
  return true;
}

export function listExporters(): ExporterExtension[] {
  return Array.from(registeredExporters.values());
}

export function getExporterById(id: string): ExporterExtension | undefined {
  return registeredExporters.get(normalizeId(id));
}

export function getExporterMenuDescriptors(): ExporterMenuDescriptor[] {
  return Array.from(registeredExporters.values()).map(exporter => ({
    id: exporter.id,
    name: exporter.name,
    extension: exporter.extension,
    filterName: exporter.filterName,
  }));
}
