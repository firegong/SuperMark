import { getDocumentPath } from '../common/documentPath';
import { getEditorText } from '../core';
import { setCitations, type CitationEntry } from '../modules/completion/citationCompletion';
import { hydrateDiagrams, renderDiagramWithPlugin } from '../modules/markdown-renderer/plugins/registry';
import { getActiveMarkdownRenderer, type MarkdownRendererEngine } from '../modules/markdown-renderer';
import { getOpenTabTextMap } from './documentTabs';
import { getCachedAuthoringState } from './authoring/authoringStore';
import { normalizeCalloutLineForPandoc } from './pandocExport';
import { diagramMediaToPngBase64 } from './previewClipboard';
import {
  buildFb2Xml,
  buildMobiBytes,
  instrumentXhtmlForKepub,
  KEPUB_EXTRA_CSS,
  uint8ArrayToBase64,
} from './compileEbookFormats';

export type CompileFormat = 'epub' | 'epub2' | 'kepub' | 'fb2' | 'mobi' | 'pdf' | 'html' | 'markdown' | 'docx' | 'hwpx';
export type CompileStylePreset = 'novel' | 'technical' | 'academic' | 'minimal';
export type SectionType =
  | 'auto'
  | 'front-matter'
  | 'part'
  | 'chapter'
  | 'scene'
  | 'section'
  | 'appendix'
  | 'back-matter'
  | 'colophon'
  | 'as-is';
export type HeadingSource = 'use-first-h1' | 'use-frontmatter-title' | 'use-filename' | 'title-override' | 'none';
export type SeparatorKind = 'page-break' | 'empty-line' | 'ornamental-break' | 'custom';
export type PageBreakPolicy = 'auto' | 'always' | 'never';
export type ReadingDirection = 'default' | 'ltr' | 'rtl';
export type CompileGroup = 'frontMatter' | 'body' | 'backMatter';
export type StoreTarget = 'standard' | 'apple-books' | 'kdp' | 'kobo' | 'kr-store';
export type FootnoteMode = 'popup' | 'endnotes';

export interface EpubContributor {
  name: string;
  role: 'aut' | 'trl' | 'edt' | 'ill';
  fileAs?: string;
}

export interface EpubPreflightItem {
  severity: 'pass' | 'warning' | 'error';
  category: 'structure' | 'metadata' | 'accessibility' | 'media' | 'store';
  code: string;
  message: string;
  path?: string;
}

export interface EpubPreflightReport {
  score: number;
  passCount: number;
  warnCount: number;
  errorCount: number;
  items: EpubPreflightItem[];
}

export interface CollectedEndnote {
  id: string;
  backHref: string;
  html: string;
}

export interface CollectedBibliographyItem {
  id: string;
  html: string;
}

export interface ExtractedMediaRef {
  id: string;
  title: string;
  href: string;
}

export interface StoreTargetPreset {
  id: StoreTarget;
  label: string;
  format: CompileFormat;
  diagramFormat: 'png' | 'svg';
  footnoteMode: FootnoteMode;
  optimizeImages: boolean;
  imageMaxDimension: number;
  imageQuality: number;
  includeAccessibilityMetadata?: boolean;
  defaultLanguage?: string;
}

export const STORE_TARGET_PRESETS: StoreTargetPreset[] = [
  {
    id: 'standard',
    label: 'Standard EPUB 3.3',
    format: 'epub',
    diagramFormat: 'png',
    footnoteMode: 'popup',
    optimizeImages: true,
    imageMaxDimension: 1800,
    imageQuality: 0.86,
  },
  {
    id: 'apple-books',
    label: 'Apple Books',
    format: 'epub',
    diagramFormat: 'svg',
    footnoteMode: 'popup',
    optimizeImages: true,
    imageMaxDimension: 2048,
    imageQuality: 0.88,
    includeAccessibilityMetadata: true,
  },
  {
    id: 'kdp',
    label: 'Amazon KDP',
    format: 'epub',
    diagramFormat: 'png',
    footnoteMode: 'popup',
    optimizeImages: true,
    imageMaxDimension: 1600,
    imageQuality: 0.82,
    includeAccessibilityMetadata: true,
  },
  {
    id: 'kobo',
    label: 'Kobo (KEPUB)',
    format: 'kepub',
    diagramFormat: 'png',
    footnoteMode: 'popup',
    optimizeImages: true,
    imageMaxDimension: 1600,
    imageQuality: 0.84,
  },
  {
    id: 'kr-store',
    label: '한국 서점 (리디·교보·예스24)',
    format: 'epub',
    diagramFormat: 'png',
    footnoteMode: 'popup',
    optimizeImages: true,
    imageMaxDimension: 1400,
    imageQuality: 0.82,
    defaultLanguage: 'ko',
  },
];

export interface SectionLayout {
  headingSource: HeadingSource;
  numberingPattern: string;
  headingShift: number;
  separatorBefore: SeparatorKind;
  customSeparator?: string;
  newSpineFile: boolean;
}

export interface BookMetadata {
  title: string;
  subtitle: string;
  authors: string[];
  language: string;
  publisher: string;
  identifier: string;
  date: string;
  rights: string;
  description: string;
  subjects: string[];
  readingDirection: ReadingDirection;
  coverImage: string | null;
  seriesName?: string;
  seriesPosition?: number;
  contributors?: EpubContributor[];
  accessibilitySummary?: string;
  includeAccessibilityMetadata?: boolean;
}

export interface PdfCompileOptions {
  pageSize: 'A4' | 'Letter' | 'A5' | '6x9';
  orientation?: 'portrait' | 'landscape';
  marginMm: { top: number; right: number; bottom: number; left: number };
  runningHeader: string;
  runningFooter: string;
  headerAlign?: 'left' | 'center' | 'right';
  footerAlign?: 'left' | 'center' | 'right';
  skipHeaderFooterOnFirstPage?: boolean;
  watermarkText?: string;
  watermarkOpacity?: number;
}

const DEFAULT_PROFILE_NAMES: Record<CompileFormat, string> = {
  epub: 'EPUB 3 전자책',
  epub2: 'EPUB 2 전자책',
  kepub: 'KEPUB (Kobo) 전자책',
  fb2: 'FB2 전자책',
  mobi: 'MOBI 전자책',
  pdf: 'PDF 문서',
  html: 'HTML 전자책',
  markdown: '통합 마크다운',
  docx: 'Word 문서 (DOCX)',
  hwpx: '한글 문서 (HWPX)',
};

export function defaultProfileNameForFormat(format: CompileFormat): string {
  return DEFAULT_PROFILE_NAMES[format];
}

export function isDefaultProfileName(name: string): boolean {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return true;
  }
  return Object.values(DEFAULT_PROFILE_NAMES).includes(trimmed)
    || /^Profile \d+$/.test(trimmed);
}

export interface CompileReplacement {
  find: string;
  replace: string;
  regex?: boolean;
  enabled: boolean;
}

export type ChapterOpeningStyle = 'classic' | 'centered' | 'ornamental' | 'dropcap';

export interface CompileOptions {
  includeCoverPage: boolean;
  includeTitlePage: boolean;
  includeTocPage: boolean;
  tocDepth: 1 | 2 | 3;
  stripFrontmatter: boolean;
  stripHtmlComments: boolean;
  stripHighlights: boolean;
  stripDraftCallouts: boolean;
  resolveWikilinks: boolean;
  expandEmbeds: boolean;
  includeBibliography: boolean;
  embedFonts: boolean;
  diagramFormat: 'png' | 'svg';
  customCssPath: string | null;
  chapterStyle?: ChapterOpeningStyle;
  replacements?: CompileReplacement[];
  showRevisionMarks?: boolean;
  storeTarget?: StoreTarget;
  footnoteMode?: FootnoteMode;
  splitLevel?: 0 | 1 | 2;
  optimizeImages?: boolean;
  imageMaxDimension?: number;
  imageQuality?: number;
  fontPaths?: string[];
  writingMode?: 'horizontal-tb' | 'vertical-rl';
  includeLoiLot?: boolean;
  autoGenerateColophon?: boolean;
  dedicationText?: string;
  epigraphText?: string;
  epigraphAttribution?: string;
  pdf: PdfCompileOptions;
}

export interface CompileItem {
  path: string;
  include: boolean;
  sectionType: SectionType;
  pageBreakBefore: PageBreakPolicy;
  titleOverride?: string;
}

export interface CompileProfile {
  id: string;
  name: string;
  format: CompileFormat;
  stylePreset: CompileStylePreset;
  outputFileName: string;
  metadata: BookMetadata;
  options: CompileOptions;
  sectionLayouts: Partial<Record<Exclude<SectionType, 'auto'>, SectionLayout>>;
  frontMatter: CompileItem[];
  body: CompileItem[];
  backMatter: CompileItem[];
}

export interface CompileConfig {
  schemaVersion: 1;
  activeProfileId: string;
  profiles: CompileProfile[];
}

export interface CompileDiagnostic {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  path?: string;
}

export interface CompileTocEntry {
  id: string;
  title: string;
  level: number;
  sectionType: Exclude<SectionType, 'auto'>;
  path: string;
  href?: string;
  wordCount: number;
}

export interface EpubNavItem {
  id: string;
  title: string;
  href: string;
  level: number;
  children: EpubNavItem[];
}

export interface EpubSectionPayload {
  id: string;
  fileName: string;
  title: string;
  xhtmlBody: string;
  hasMathml: boolean;
  hasSvg: boolean;
  linear: boolean;
  epubType?: string;
}

export interface CompileAssetPayload {
  id: string;
  fileName: string;
  mimeType: string;
  base64Data: string;
  isCover?: boolean;
}

export interface EpubPackagePayload {
  epubVersion?: '3' | '2';
  metadata: BookMetadata;
  css: string;
  cover?: CompileAssetPayload | null;
  titlePageHtml?: string | null;
  tocTitle: string;
  includeCoverPage: boolean;
  includeTitlePage: boolean;
  includeTocPage: boolean;
  navItems: EpubNavItem[];
  sections: EpubSectionPayload[];
  assets: CompileAssetPayload[];
  fonts?: CompileAssetPayload[];
  hasSpecifiedFonts?: boolean;
  storeTarget?: StoreTarget;
  writingMode?: 'horizontal-tb' | 'vertical-rl';
  loiItems?: EpubNavItem[];
  lotItems?: EpubNavItem[];
  loiTitle?: string;
  lotTitle?: string;
  suggestedFileName: string;
}

export interface CompileProgressEvent {
  stage: 'collect' | 'transform' | 'render' | 'assets' | 'package' | 'done';
  percent: number;
  message: string;
}

export interface CompileResult {
  ok: boolean;
  outputPath?: string;
  byteSize?: number;
  warnings: string[];
  preflight?: EpubPreflightItem[];
  cancelled?: boolean;
}

export interface CompilePipelineOptions {
  folderPath: string | null;
  onProgress?: (event: CompileProgressEvent) => void;
  /** Pre-loaded cover image asset (supports single-document mode without a workspace folder). */
  coverOverride?: CompileAssetPayload | null;
  /** Optional overrides for unit testing without Tauri/Swift host bridge. */
  invokeOverride?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
  renderHtmlOverride?: (markdown: string) => Promise<string>;
  rasterizeDiagramOverride?: (lang: string, code: string) => Promise<string | null>;
  renderDiagramSvgOverride?: (lang: string, code: string) => Promise<string | null>;
}

const DIAGRAM_LANGS = new Set([
  'mermaid', 'mmd', 'plantuml', 'puml', 'uml',
  'graphviz', 'dot', 'd2', 'drawio', 'diagramsnet', 'mxgraph',
]);

const VOID_HTML_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const BOOLEAN_HTML_ATTRS = new Set([
  'allowfullscreen', 'async', 'autofocus', 'autoplay', 'checked', 'controls', 'default', 'defer',
  'disabled', 'formnovalidate', 'hidden', 'ismap', 'itemscope', 'loop', 'multiple', 'muted',
  'nomodule', 'novalidate', 'open', 'playsinline', 'readonly', 'required', 'reversed', 'selected',
]);

const DEFAULT_SECTION_LAYOUTS: Record<Exclude<SectionType, 'auto'>, SectionLayout> = {
  'front-matter': {
    headingSource: 'use-first-h1',
    numberingPattern: '',
    headingShift: 0,
    separatorBefore: 'page-break',
    newSpineFile: true,
  },
  part: {
    headingSource: 'use-first-h1',
    numberingPattern: 'Part {R}. {title}',
    headingShift: 0,
    separatorBefore: 'page-break',
    newSpineFile: true,
  },
  chapter: {
    headingSource: 'use-first-h1',
    numberingPattern: '제{n}장. {title}',
    headingShift: 0,
    separatorBefore: 'page-break',
    newSpineFile: true,
  },
  scene: {
    headingSource: 'none',
    numberingPattern: '',
    headingShift: 1,
    separatorBefore: 'ornamental-break',
    newSpineFile: false,
  },
  section: {
    headingSource: 'use-first-h1',
    numberingPattern: '{n}. {title}',
    headingShift: 1,
    separatorBefore: 'empty-line',
    newSpineFile: false,
  },
  appendix: {
    headingSource: 'use-first-h1',
    numberingPattern: '부록 {A}. {title}',
    headingShift: 0,
    separatorBefore: 'page-break',
    newSpineFile: true,
  },
  'back-matter': {
    headingSource: 'use-first-h1',
    numberingPattern: '',
    headingShift: 0,
    separatorBefore: 'page-break',
    newSpineFile: true,
  },
  colophon: {
    headingSource: 'use-first-h1',
    numberingPattern: '',
    headingShift: 0,
    separatorBefore: 'page-break',
    newSpineFile: true,
  },
  'as-is': {
    headingSource: 'use-first-h1',
    numberingPattern: '',
    headingShift: 0,
    separatorBefore: 'page-break',
    newSpineFile: true,
  },
};

export function cloneDefaultSectionLayouts(): Record<Exclude<SectionType, 'auto'>, SectionLayout> {
  return {
    'front-matter': { ...DEFAULT_SECTION_LAYOUTS['front-matter'] },
    part: { ...DEFAULT_SECTION_LAYOUTS.part },
    chapter: { ...DEFAULT_SECTION_LAYOUTS.chapter },
    scene: { ...DEFAULT_SECTION_LAYOUTS.scene },
    section: { ...DEFAULT_SECTION_LAYOUTS.section },
    appendix: { ...DEFAULT_SECTION_LAYOUTS.appendix },
    'back-matter': { ...DEFAULT_SECTION_LAYOUTS['back-matter'] },
    colophon: { ...DEFAULT_SECTION_LAYOUTS.colophon },
    'as-is': { ...DEFAULT_SECTION_LAYOUTS['as-is'] },
  };
}

export function getEffectiveSectionLayout(
  profile: CompileProfile,
  sectionType: Exclude<SectionType, 'auto'>,
): SectionLayout {
  const override = profile.sectionLayouts[sectionType];
  if (override !== undefined) {
    return override;
  }
  return DEFAULT_SECTION_LAYOUTS[sectionType];
}

function getInvoke(
  override?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>,
): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  if (override !== undefined) {
    return override;
  }
  return (window as unknown as {
    __TAURI_INTERNALS__?: {
      invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
    };
  }).__TAURI_INTERNALS__?.invoke;
}

export function normalizeRelPosix(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/');
}

function baseName(posixPath: string): string {
  const idx = posixPath.lastIndexOf('/');
  return idx >= 0 ? posixPath.slice(idx + 1) : posixPath;
}

function stemName(posixPath: string): string {
  return baseName(posixPath).replace(/\.[^.]+$/, '');
}

function dirName(posixPath: string): string {
  const idx = posixPath.lastIndexOf('/');
  return idx >= 0 ? posixPath.slice(0, idx) : '';
}

function resolveRelativePosix(fromFile: string, relTarget: string): string {
  const cleanTarget = relTarget.replace(/\\/g, '/').split('#')[0].split('?')[0];
  if (cleanTarget.startsWith('/')) {
    return normalizeRelPosix(cleanTarget);
  }
  const baseParts = dirName(normalizeRelPosix(fromFile)).split('/').filter(Boolean);
  for (const part of cleanTarget.split('/')) {
    if (part === '' || part === '.') {
      continue;
    }
    if (part === '..') {
      baseParts.pop();
    } else {
      baseParts.push(part);
    }
  }
  return baseParts.join('/');
}

function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function generateBookUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `urn:uuid:${crypto.randomUUID()}`;
  }
  const rand = () => Math.floor(Math.random() * 0xffff).toString(16).padStart(4, '0');
  return `urn:uuid:${rand()}${rand()}-${rand()}-4${rand().slice(1)}-8${rand().slice(1)}-${rand()}${rand()}${rand()}`;
}

export function sanitizeOutputFileName(title: string, format: CompileFormat): string {
  const ext = format === 'markdown'
    ? 'md'
    : format === 'epub2'
      ? 'epub'
      : format === 'kepub'
        ? 'kepub.epub'
        : format;
  const cleaned = [...title.trim()]
    .map(ch => (ch.charCodeAt(0) < 0x20 || '<>:"/\\|?*'.includes(ch) ? '-' : ch))
    .join('')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${cleaned.length > 0 ? cleaned : 'book'}.${ext}`;
}

function stripLeadingNumberPrefix(relPath: string): string {
  const normalized = relPath.replace(/\\/g, '/').toLowerCase();
  const slashIdx = normalized.lastIndexOf('/');
  const dir = slashIdx >= 0 ? normalized.slice(0, slashIdx + 1) : '';
  const base = slashIdx >= 0 ? normalized.slice(slashIdx + 1) : normalized;
  return dir + base.replace(/^\d+[-_.\s]+/, '');
}

function inferGroupForPath(relPath: string): CompileGroup {
  const lower = stripLeadingNumberPrefix(relPath);
  if (
    /(^|\/)(front[-_ ]?matter|preface|foreword|dedication|copyright|intro[-_ ]?note|서문|머리말|판권)/.test(lower)
  ) {
    return 'frontMatter';
  }
  if (
    /(^|\/)(back[-_ ]?matter|appendix|appendices|afterword|epilogue|colophon|glossary|bibliography|부록|후기|맺음말)/.test(lower)
  ) {
    return 'backMatter';
  }
  return 'body';
}

function inferSectionTypeForPath(relPath: string, group: CompileGroup): Exclude<SectionType, 'auto'> {
  const lower = stripLeadingNumberPrefix(relPath);
  if (/(^|\/)(colophon|copyright|imprint|판권)/.test(lower)) {
    return 'colophon';
  }
  if (group === 'frontMatter') {
    return 'front-matter';
  }
  if (group === 'backMatter') {
    if (/(^|\/)(appendix|appendices|부록)/.test(lower)) {
      return 'appendix';
    }
    return 'back-matter';
  }
  if (/(^|\/)(part|부)[-_/ ]?\d*/.test(lower)) {
    return 'part';
  }
  if (/(^|\/)(scene|장면)[-_/ ]?\d*/.test(lower)) {
    return 'scene';
  }
  return 'chapter';
}

export function resolveSectionType(
  item: CompileItem,
  group: CompileGroup,
  frontmatter?: Record<string, string>,
): Exclude<SectionType, 'auto'> {
  if (item.sectionType !== 'auto') {
    return item.sectionType;
  }
  const rawType = frontmatter?.compile_type;
  const fmType = typeof rawType === 'string' ? rawType.trim().toLowerCase() : undefined;
  if (
    fmType === 'front-matter'
    || fmType === 'part'
    || fmType === 'chapter'
    || fmType === 'scene'
    || fmType === 'section'
    || fmType === 'appendix'
    || fmType === 'back-matter'
    || fmType === 'colophon'
    || fmType === 'as-is'
  ) {
    return fmType;
  }
  return inferSectionTypeForPath(item.path, group);
}

export function createDefaultCompileConfig(
  workspaceName: string,
  workspaceMdPaths: string[],
  activeDocPath?: string | null,
  defaultIdentifier?: string,
): CompileConfig {
  const sortedPaths = [...new Set(
    workspaceMdPaths
      .map(normalizeRelPosix)
      .filter(p => p.length > 0 && /\.(md|markdown|mdown|mkd)$/i.test(p)),
  )].sort(naturalCompare);

  const frontMatter: CompileItem[] = [];
  const body: CompileItem[] = [];
  const backMatter: CompileItem[] = [];

  if (sortedPaths.length > 0) {
    for (const relPath of sortedPaths) {
      const group = inferGroupForPath(relPath);
      const item: CompileItem = {
        path: relPath,
        include: true,
        sectionType: inferSectionTypeForPath(relPath, group),
        pageBreakBefore: 'auto',
      };
      if (group === 'frontMatter') {
        frontMatter.push(item);
      } else if (group === 'backMatter') {
        backMatter.push(item);
      } else {
        body.push(item);
      }
    }
  } else if (typeof activeDocPath === 'string' && activeDocPath.trim().length > 0) {
    body.push({
      path: normalizeRelPosix(baseName(activeDocPath.replace(/\\/g, '/'))),
      include: true,
      sectionType: 'chapter',
      pageBreakBefore: 'auto',
    });
  }

  const title = workspaceName.trim() || 'My Book';
  const profile: CompileProfile = {
    id: 'epub-main',
    name: 'EPUB 3 전자책',
    format: 'epub',
    stylePreset: 'technical',
    outputFileName: sanitizeOutputFileName(title, 'epub'),
    metadata: {
      title,
      subtitle: '',
      authors: [],
      language: 'ko',
      publisher: '',
      identifier: typeof defaultIdentifier === 'string' && defaultIdentifier.trim().length > 0
        ? defaultIdentifier.trim()
        : generateBookUuid(),
      date: todayIsoDate(),
      rights: '',
      description: '',
      subjects: [],
      readingDirection: 'default',
      coverImage: null,
    },
    options: {
      includeCoverPage: true,
      includeTitlePage: true,
      includeTocPage: true,
      tocDepth: 3,
      stripFrontmatter: true,
      stripHtmlComments: true,
      stripHighlights: false,
      stripDraftCallouts: true,
      resolveWikilinks: true,
      expandEmbeds: true,
      includeBibliography: true,
      embedFonts: false,
      diagramFormat: 'png',
      customCssPath: null,
      storeTarget: 'standard',
      footnoteMode: 'popup',
      splitLevel: 0,
      optimizeImages: true,
      imageMaxDimension: 1600,
      imageQuality: 0.85,
      pdf: {
        pageSize: 'A5',
        orientation: 'portrait',
        marginMm: { top: 14, right: 12, bottom: 14, left: 12 },
        runningHeader: '{bookTitle}',
        runningFooter: '{page} / {pages}',
        headerAlign: 'center',
        footerAlign: 'center',
        skipHeaderFooterOnFirstPage: true,
        watermarkText: '',
        watermarkOpacity: 0.14,
      },
    },
    sectionLayouts: cloneDefaultSectionLayouts(),
    frontMatter,
    body,
    backMatter,
  };

  return {
    schemaVersion: 1,
    activeProfileId: profile.id,
    profiles: [profile],
  };
}

export function syncProfileWithWorkspaceFiles(
  profile: CompileProfile,
  workspaceMdPaths: string[],
): CompileProfile {
  const normalizedPaths = [...new Set(
    workspaceMdPaths
      .map(normalizeRelPosix)
      .filter(p => p.length > 0 && /\.(md|markdown|mdown|mkd)$/i.test(p)),
  )].sort(naturalCompare);

  const existingSet = new Set<string>();
  for (const item of [...profile.frontMatter, ...profile.body, ...profile.backMatter]) {
    existingSet.add(normalizeRelPosix(item.path));
  }

  const frontMatter = [...profile.frontMatter];
  const body = [...profile.body];
  const backMatter = [...profile.backMatter];

  for (const relPath of normalizedPaths) {
    if (existingSet.has(relPath)) {
      continue;
    }
    const group = inferGroupForPath(relPath);
    const nextItem: CompileItem = {
      path: relPath,
      include: true,
      sectionType: inferSectionTypeForPath(relPath, group),
      pageBreakBefore: 'auto',
    };
    if (group === 'frontMatter') {
      frontMatter.push(nextItem);
    } else if (group === 'backMatter') {
      backMatter.push(nextItem);
    } else {
      body.push(nextItem);
    }
  }

  return { ...profile, frontMatter, body, backMatter };
}

export function applyStoreTargetPreset(profile: CompileProfile, target: StoreTarget): void {
  const preset = STORE_TARGET_PRESETS.find(p => p.id === target);
  if (preset === undefined) {
    return;
  }
  profile.options.storeTarget = preset.id;
  if (isDefaultProfileName(profile.name)) {
    profile.name = defaultProfileNameForFormat(preset.format);
  }
  profile.format = preset.format;
  profile.outputFileName = sanitizeOutputFileName(profile.metadata.title, preset.format);
  profile.options.diagramFormat = preset.diagramFormat;
  profile.options.footnoteMode = preset.footnoteMode;
  profile.options.optimizeImages = preset.optimizeImages;
  profile.options.imageMaxDimension = preset.imageMaxDimension;
  profile.options.imageQuality = preset.imageQuality;
  if (preset.includeAccessibilityMetadata !== undefined) {
    profile.metadata.includeAccessibilityMetadata = preset.includeAccessibilityMetadata;
  }
  if (preset.defaultLanguage !== undefined && profile.metadata.language.trim().length === 0) {
    profile.metadata.language = preset.defaultLanguage;
  }
}

export function splitMarkdownByHeadingLevel(
  markdown: string,
  splitLevel: 1 | 2,
): { title: string; level: number; markdown: string }[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const chunks: { title: string; level: number; lines: string[] }[] = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (const line of lines) {
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence !== null) {
      if (!inFence) {
        inFence = true;
        fenceChar = fence[1][0];
        fenceLen = fence[1].length;
      } else if (fence[1][0] === fenceChar && fence[1].length >= fenceLen && line.trim().length === fence[1].length) {
        inFence = false;
      }
      if (chunks.length === 0) {
        chunks.push({ title: '', level: 1, lines: [] });
      }
      chunks[chunks.length - 1].lines.push(line);
      continue;
    }

    if (!inFence) {
      const heading = /^ {0,3}(#{1,6})\s+(.+?)\s*#*$/.exec(line);
      if (heading !== null && heading[1].length <= splitLevel) {
        const level = heading[1].length;
        const title = stripInlineMarkdownForToc(heading[2]);
        if (chunks.length === 1 && chunks[0].title.length === 0 && chunks[0].lines.join('').trim().length === 0) {
          chunks[0] = { title, level, lines: [line] };
        } else {
          chunks.push({ title, level, lines: [line] });
        }
        continue;
      }
    }

    if (chunks.length === 0) {
      chunks.push({ title: '', level: 1, lines: [] });
    }
    chunks[chunks.length - 1].lines.push(line);
  }

  return chunks
    .map(c => ({ title: c.title, level: c.level, markdown: c.lines.join('\n').trim() }))
    .filter(c => c.markdown.length > 0);
}

export function isValidIsbn(raw: string): boolean {
  const cleaned = raw
    .trim()
    .replace(/^urn:isbn:/i, '')
    .replace(/[\s-]+/g, '')
    .toUpperCase();
  if (/^\d{9}[\dX]$/.test(cleaned)) {
    let sum = 0;
    for (let i = 0; i < 10; i += 1) {
      const val = cleaned[i] === 'X' ? 10 : Number.parseInt(cleaned[i], 10);
      sum += val * (10 - i);
    }
    return sum % 11 === 0;
  }
  if (/^\d{13}$/.test(cleaned)) {
    let sum = 0;
    for (let i = 0; i < 12; i += 1) {
      sum += Number.parseInt(cleaned[i], 10) * (i % 2 === 0 ? 1 : 3);
    }
    const check = (10 - (sum % 10)) % 10;
    return check === Number.parseInt(cleaned[12], 10);
  }
  return false;
}

function looksLikeIsbn(raw: string): boolean {
  const trimmed = raw.trim();
  if (/^urn:isbn:/i.test(trimmed)) {
    return true;
  }
  if (/^urn:uuid:/i.test(trimmed)) {
    return false;
  }
  return /^[\dXx\s-]{10,17}$/.test(trimmed) && trimmed.replace(/\D/g, '').length >= 9;
}

function isInsideSkippedOrKobo(el: Element): boolean {
  return el.closest('pre, code, math, svg') !== null;
}

function scopeFootnoteId(rawId: string, sectionId: string): string {
  const clean = rawId.replace(/^fn(?:ref)?-/, '').trim();
  const safeSection = sectionId.replace(/[^A-Za-z0-9_-]/g, '');
  const safeClean = clean.replace(/[^A-Za-z0-9_-]/g, '') || 'note';
  return `${safeSection}-${safeClean}`;
}

export function upgradeFootnotesInDocument(
  doc: Document,
  opts: {
    epubVersion: '3' | '2';
    sectionId: string;
    sectionFileName?: string;
    mode: FootnoteMode;
  },
): CollectedEndnote[] {
  const collected: CollectedEndnote[] = [];
  const isEpub3 = opts.epubVersion === '3';
  const refLinks = Array.from(
    doc.body.querySelectorAll<HTMLAnchorElement>(
      'sup.markedit-preview-footnote-ref a[href^="#fn-"], sup.msm-fnref a[href^="#fn-"], a[href^="#fn-"]',
    ),
  );
  const idMap = new Map<string, string>();
  for (const link of refLinks) {
    if (isInsideSkippedOrKobo(link)) {
      continue;
    }
    const origHref = link.getAttribute('href') ?? '';
    const origId = origHref.slice(1);
    const scoped = scopeFootnoteId(origId, opts.sectionId);
    const newFnId = `fn-${scoped}`;
    const newRefId = `fnref-${scoped}`;
    idMap.set(origId, scoped);
    link.setAttribute('id', newRefId);
    if (opts.mode === 'endnotes') {
      link.setAttribute('href', `endnotes.xhtml#${newFnId}`);
    } else {
      link.setAttribute('href', `#${newFnId}`);
    }
    if (isEpub3) {
      link.setAttribute('epub:type', 'noteref');
      link.setAttribute('role', 'doc-noteref');
    }
  }

  const footnoteSections = Array.from(
    doc.body.querySelectorAll<HTMLElement>('section.markedit-preview-footnotes, section.msm-footnotes'),
  );
  for (const section of footnoteSections) {
    const items = Array.from(section.querySelectorAll<HTMLLIElement>('ol > li, ul > li'));
    if (items.length === 0) {
      continue;
    }
    if (opts.mode === 'endnotes') {
      const sourceFile = opts.sectionFileName ?? `${opts.sectionId}.xhtml`;
      for (const li of items) {
        const origId = li.getAttribute('id') ?? '';
        const scoped = idMap.get(origId) ?? scopeFootnoteId(origId, opts.sectionId);
        const newFnId = `fn-${scoped}`;
        const backHref = `${sourceFile}#fnref-${scoped}`;
        li.querySelectorAll<HTMLAnchorElement>('a.msm-footnote-back, a.markedit-preview-footnote-back').forEach(a => {
          a.setAttribute('href', backHref);
          a.setAttribute('class', 'sm-footnote-back');
          if (isEpub3) {
            a.setAttribute('role', 'doc-backlink');
          }
        });
        collected.push({ id: newFnId, backHref, html: li.innerHTML });
      }
      section.remove();
    } else {
      const upgradedSection = doc.createElement('section');
      upgradedSection.setAttribute('class', 'sm-epub-footnotes');
      if (isEpub3) {
        upgradedSection.setAttribute('epub:type', 'footnotes');
        upgradedSection.setAttribute('role', 'doc-endnotes');
      }
      const hr = doc.createElement('hr');
      upgradedSection.appendChild(hr);
      for (const li of items) {
        const origId = li.getAttribute('id') ?? '';
        const scoped = idMap.get(origId) ?? scopeFootnoteId(origId, opts.sectionId);
        const newFnId = `fn-${scoped}`;
        const newRefId = `fnref-${scoped}`;
        const aside = doc.createElement('aside');
        aside.setAttribute('id', newFnId);
        aside.setAttribute('class', 'sm-epub-footnote');
        if (isEpub3) {
          aside.setAttribute('epub:type', 'footnote');
          aside.setAttribute('role', 'doc-footnote');
        }
        aside.innerHTML = li.innerHTML;
        aside.querySelectorAll<HTMLAnchorElement>('a.msm-footnote-back, a.markedit-preview-footnote-back').forEach(a => {
          a.setAttribute('href', `#${newRefId}`);
          a.setAttribute('class', 'sm-footnote-back');
          if (isEpub3) {
            a.setAttribute('role', 'doc-backlink');
          }
        });
        upgradedSection.appendChild(aside);
      }
      section.replaceWith(upgradedSection);
    }
  }
  return collected;
}

export function runEpubPreflight(
  profile: CompileProfile,
  sourceMap: Map<string, string>,
  knownAssetPaths?: Set<string>,
  postBuildIssues?: EpubPreflightItem[],
): EpubPreflightReport {
  const items: EpubPreflightItem[] = [];
  const baseDiags = runCompileDiagnostics(profile, sourceMap, knownAssetPaths);
  for (const d of baseDiags) {
    let category: EpubPreflightItem['category'] = 'structure';
    if (d.code === 'missing-title' || d.code === 'missing-author' || d.code === 'missing-cover') {
      category = 'metadata';
    } else if (d.code === 'missing-image') {
      category = 'media';
    }
    items.push({ severity: d.severity, category, code: d.code, message: d.message, path: d.path });
  }

  const identifier = profile.metadata.identifier.trim();
  if (identifier.length > 0 && looksLikeIsbn(identifier)) {
    if (isValidIsbn(identifier)) {
      items.push({ severity: 'pass', category: 'metadata', code: 'valid-isbn', message: 'ISBN checksum is valid.' });
    } else {
      items.push({ severity: 'warning', category: 'metadata', code: 'invalid-isbn', message: `ISBN checksum looks invalid: ${identifier}` });
    }
  }

  if (profile.metadata.coverImage !== null && profile.metadata.coverImage.trim().length > 0) {
    items.push({ severity: 'pass', category: 'metadata', code: 'has-cover', message: 'Cover image configured.' });
  } else {
    items.push({ severity: 'warning', category: 'metadata', code: 'no-cover', message: 'No cover image configured (recommended for stores).' });
  }

  let missingAltCount = 0;
  let skippedHeadingCount = 0;
  let hasMathSyntax = false;
  const includedItems = [...profile.frontMatter, ...profile.body, ...profile.backMatter].filter(i => i.include);
  for (const item of includedItems) {
    const raw = sourceMap.get(normalizeRelPosix(item.path)) ?? '';
    const { body } = extractFrontmatter(raw);
    const lines = body.replace(/\r\n?/g, '\n').split('\n');
    let inFence = false;
    let fenceChar = '';
    let fenceLen = 0;
    let prevHeadingLevel = 0;
    for (const line of lines) {
      const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (fence !== null) {
        if (!inFence) {
          inFence = true;
          fenceChar = fence[1][0];
          fenceLen = fence[1].length;
        } else if (fence[1][0] === fenceChar && fence[1].length >= fenceLen && line.trim().length === fence[1].length) {
          inFence = false;
        }
        continue;
      }
      if (inFence) {
        continue;
      }
      if (/!\[\s*\]\([^)]+\)/.test(line)) {
        missingAltCount += 1;
        items.push({
          severity: 'warning',
          category: 'accessibility',
          code: 'missing-image-alt',
          message: `Image without alt text in ${item.path}`,
          path: item.path,
        });
      }
      const heading = /^ {0,3}(#{1,6})\s+/.exec(line);
      if (heading !== null) {
        const lvl = heading[1].length;
        if (prevHeadingLevel > 0 && lvl > prevHeadingLevel + 1) {
          skippedHeadingCount += 1;
          items.push({
            severity: 'warning',
            category: 'accessibility',
            code: 'skipped-heading-level',
            message: `Skipped heading level (H${prevHeadingLevel} → H${lvl}) in ${item.path}`,
            path: item.path,
          });
        }
        prevHeadingLevel = lvl;
      }
      if (/\$\$|\$[^$\n]+\$/.test(line)) {
        hasMathSyntax = true;
      }
    }
  }

  if (missingAltCount === 0 && includedItems.length > 0) {
    items.push({ severity: 'pass', category: 'accessibility', code: 'alt-text-ok', message: 'All checked images have alt text.' });
  }
  if (skippedHeadingCount === 0 && includedItems.length > 0) {
    items.push({ severity: 'pass', category: 'accessibility', code: 'headings-ok', message: 'Heading hierarchy is well-structured.' });
  }
  if (profile.metadata.includeAccessibilityMetadata !== false && profile.format !== 'epub2') {
    items.push({ severity: 'pass', category: 'accessibility', code: 'a11y-meta', message: 'EPUB 3.3 / KDP accessibility metadata enabled.' });
  }
  if (profile.format === 'epub2' && (hasMathSyntax || profile.options.diagramFormat === 'svg')) {
    items.push({
      severity: 'warning',
      category: 'store',
      code: 'epub2-feature-compat',
      message: 'EPUB 2 has limited support for MathML and SVG diagrams; consider EPUB 3.',
    });
  }
  if (profile.options.writingMode === 'vertical-rl') {
    if (profile.format === 'epub2') {
      items.push({
        severity: 'warning',
        category: 'store',
        code: 'epub2-vertical-compat',
        message: 'EPUB 2 has limited support for CJK vertical-rl writing mode; consider EPUB 3.',
      });
    } else {
      items.push({
        severity: 'pass',
        category: 'store',
        code: 'cjk-vertical-rl',
        message: 'CJK vertical-rl writing mode with RTL page progression enabled.',
      });
    }
  }

  if (postBuildIssues !== undefined && postBuildIssues.length > 0) {
    items.push(...postBuildIssues);
  }

  const errorCount = items.filter(i => i.severity === 'error').length;
  const warnCount = items.filter(i => i.severity === 'warning').length;
  const passCount = items.filter(i => i.severity === 'pass').length;
  const score = Math.max(0, Math.min(100, 100 - errorCount * 20 - warnCount * 6));
  return { score, passCount, warnCount, errorCount, items };
}

/**
 * Converts `{base|reading}` ruby notation into `<ruby>base<rp>(</rp><rt>reading</rt><rp>)</rp></ruby>`,
 * ignoring fenced code blocks, inline code spans, math spans, and Pandoc `{#id .class}` attribute blocks.
 */
export function transformRubySyntax(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (const line of lines) {
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence !== null) {
      if (!inFence) {
        inFence = true;
        fenceChar = fence[1][0];
        fenceLen = fence[1].length;
      } else if (fence[1][0] === fenceChar && fence[1].length >= fenceLen && line.trim().length === fence[1].length) {
        inFence = false;
      }
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }
    // Split out inline code spans and math spans so we never rewrite their contents.
    const segments = line.split(/(`[^`]*`|\$\$[^$]+\$\$|\$[^$\n]+\$)/g);
    const transformed = segments
      .map((seg, idx) => {
        if (idx % 2 === 1) {
          return seg;
        }
        return seg.replace(/\{([^|{}\n=#.][^|{}\n=]*)\|([^|{}\n=]+)\}/g, (full, rawBase: string, rawReading: string) => {
          const base = rawBase.trim();
          const reading = rawReading.trim();
          if (base.length === 0 || reading.length === 0) {
            return full;
          }
          return `<ruby>${escapeXmlText(base)}<rp>(</rp><rt>${escapeXmlText(reading)}</rt><rp>)</rp></ruby>`;
        });
      })
      .join('');
    out.push(transformed);
  }
  return out.join('\n');
}

function parseYamlListValue(raw: string): string[] {
  const trimmed = raw.trim();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed
      .slice(1, -1)
      .split(',')
      .map(s => s.trim().replace(/^["']|["']$/g, ''))
      .filter(Boolean);
  }
  if (trimmed.length === 0) {
    return [];
  }
  return trimmed
    .split(',')
    .map(s => s.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean);
}

/**
 * Extracts structured `BookMetadata` fields from YAML frontmatter,
 * supporting inline arrays (`[A, B]`) and multi-line block lists (`- Item`).
 */
export function extractBookMetadataFromFrontmatter(markdown: string): Partial<BookMetadata> {
  const normalized = markdown.replace(/\r\n?/g, '\n');
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(normalized);
  if (match === null) {
    return {};
  }
  const map = new Map<string, string>();
  const listMap = new Map<string, string[]>();
  const lines = match[1].split('\n');
  let currentKey: string | null = null;

  for (const line of lines) {
    const listItem = /^\s+-\s+(.*)$/.exec(line);
    if (listItem !== null && currentKey !== null) {
      const val = listItem[1].trim().replace(/^["']|["']$/g, '');
      if (val.length > 0) {
        const arr = listMap.get(currentKey) ?? [];
        arr.push(val);
        listMap.set(currentKey, arr);
      }
      continue;
    }
    const kv = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (kv === null) {
      currentKey = null;
      continue;
    }
    const key = kv[1].toLowerCase();
    const rawVal = kv[2].trim();
    currentKey = key;
    if (rawVal.startsWith('[') && rawVal.endsWith(']')) {
      listMap.set(key, parseYamlListValue(rawVal));
    } else if (rawVal.length > 0) {
      map.set(key, rawVal.replace(/^["']|["']$/g, ''));
    }
  }

  const out: Partial<BookMetadata> = {};
  const title = map.get('title');
  if (title !== undefined) out.title = title;
  const subtitle = map.get('subtitle');
  if (subtitle !== undefined) out.subtitle = subtitle;

  const authorList = listMap.get('authors') ?? listMap.get('author');
  if (authorList !== undefined && authorList.length > 0) {
    out.authors = authorList;
  } else {
    const authorStr = map.get('authors') ?? map.get('author');
    if (authorStr !== undefined) {
      const parsed = parseYamlListValue(authorStr);
      if (parsed.length > 0) out.authors = parsed;
    }
  }

  const lang = map.get('lang') ?? map.get('language');
  if (lang !== undefined) out.language = lang;
  const publisher = map.get('publisher');
  if (publisher !== undefined) out.publisher = publisher;
  const identifier = map.get('isbn') ?? map.get('identifier');
  if (identifier !== undefined) out.identifier = identifier;
  const date = map.get('date');
  if (date !== undefined) out.date = date;
  const rights = map.get('rights') ?? map.get('copyright');
  if (rights !== undefined) out.rights = rights;
  const description = map.get('description') ?? map.get('abstract');
  if (description !== undefined) out.description = description;

  const subjectList = listMap.get('subjects') ?? listMap.get('subject') ?? listMap.get('keywords') ?? listMap.get('tags');
  if (subjectList !== undefined && subjectList.length > 0) {
    out.subjects = subjectList;
  } else {
    const subjStr = map.get('subjects') ?? map.get('subject') ?? map.get('keywords') ?? map.get('tags');
    if (subjStr !== undefined) {
      const parsed = parseYamlListValue(subjStr);
      if (parsed.length > 0) out.subjects = parsed;
    }
  }

  const series = map.get('series') ?? map.get('series_name') ?? map.get('collection');
  if (series !== undefined) out.seriesName = series;
  const volRaw = map.get('volume') ?? map.get('series_position') ?? map.get('group_position');
  if (volRaw !== undefined) {
    const vol = Number.parseInt(volRaw, 10);
    if (Number.isFinite(vol) && vol > 0) {
      out.seriesPosition = vol;
    }
  }
  const cover = map.get('cover') ?? map.get('cover-image') ?? map.get('cover_image');
  if (cover !== undefined) out.coverImage = cover;
  return out;
}

export function syncMetadataFromFrontmatter(
  profile: CompileProfile,
  sourceMap: Map<string, string>,
  overwriteExisting = false,
): { updatedFields: string[] } {
  const candidates = [...profile.frontMatter, ...profile.body, ...profile.backMatter].filter(i => i.include);
  let extracted: Partial<BookMetadata> = {};
  for (const item of candidates) {
    const raw = sourceMap.get(normalizeRelPosix(item.path));
    if (raw === undefined) continue;
    const partial = extractBookMetadataFromFrontmatter(raw);
    if (Object.keys(partial).length > 0) {
      extracted = partial;
      break;
    }
  }

  const updatedFields: string[] = [];
  const meta = profile.metadata;
  const applyStr = (key: keyof BookMetadata, next: string | undefined, curr: string) => {
    if (next !== undefined && next.trim().length > 0 && (overwriteExisting || curr.trim().length === 0)) {
      (meta as unknown as Record<string, unknown>)[key] = next.trim();
      updatedFields.push(String(key));
    }
  };

  applyStr('title', extracted.title, meta.title);
  applyStr('subtitle', extracted.subtitle, meta.subtitle);
  applyStr('language', extracted.language, meta.language);
  applyStr('publisher', extracted.publisher, meta.publisher);
  applyStr('identifier', extracted.identifier, meta.identifier);
  applyStr('date', extracted.date, meta.date);
  applyStr('rights', extracted.rights, meta.rights);
  applyStr('description', extracted.description, meta.description);

  if (extracted.authors !== undefined && extracted.authors.length > 0 && (overwriteExisting || meta.authors.length === 0)) {
    meta.authors = [...extracted.authors];
    updatedFields.push('authors');
  }
  if (extracted.subjects !== undefined && extracted.subjects.length > 0 && (overwriteExisting || meta.subjects.length === 0)) {
    meta.subjects = [...extracted.subjects];
    updatedFields.push('subjects');
  }
  if (extracted.seriesName !== undefined && extracted.seriesName.trim().length > 0 && (overwriteExisting || (meta.seriesName?.trim().length ?? 0) === 0)) {
    meta.seriesName = extracted.seriesName.trim();
    updatedFields.push('seriesName');
  }
  if (extracted.seriesPosition !== undefined && extracted.seriesPosition > 0 && (overwriteExisting || meta.seriesPosition === undefined)) {
    meta.seriesPosition = extracted.seriesPosition;
    updatedFields.push('seriesPosition');
  }
  if (extracted.coverImage !== undefined && extracted.coverImage !== null && extracted.coverImage.trim().length > 0 && (overwriteExisting || (meta.coverImage?.trim().length ?? 0) === 0)) {
    meta.coverImage = extracted.coverImage.trim();
    updatedFields.push('coverImage');
  }
  return { updatedFields };
}

export function buildColophonHtml(metadata: BookMetadata): string {
  const isKo = metadata.language.toLowerCase().startsWith('ko');
  const heading = isKo ? '판권지' : 'Colophon';
  const rows: string[] = [];
  const pushRow = (label: string, value: string) => {
    const clean = value.trim();
    if (clean.length > 0) {
      rows.push(`<p><strong>${escapeXmlText(label)}</strong>: ${escapeXmlText(clean)}</p>`);
    }
  };
  pushRow(isKo ? '도서명' : 'Title', metadata.subtitle.trim().length > 0 ? `${metadata.title} — ${metadata.subtitle}` : metadata.title);
  if (metadata.authors.length > 0) {
    pushRow(isKo ? '지은이' : 'Author', metadata.authors.join(', '));
  }
  if (metadata.contributors !== undefined && metadata.contributors.length > 0) {
    const roleMap: Record<string, string> = isKo
      ? { aut: '저자', trl: '옮긴이', edt: '편집', ill: '그림' }
      : { aut: 'Author', trl: 'Translator', edt: 'Editor', ill: 'Illustrator' };
    for (const c of metadata.contributors) {
      if (c.name.trim().length > 0) {
        pushRow(roleMap[c.role] ?? c.role, c.name);
      }
    }
  }
  pushRow(isKo ? '출판사' : 'Publisher', metadata.publisher);
  pushRow(isKo ? '발행일' : 'Date', metadata.date);
  pushRow('ISBN / ID', metadata.identifier);
  pushRow(isKo ? '저작권' : 'Rights', metadata.rights);
  return `<div class="compile-colophon"><h1 id="colophon-title">${escapeXmlText(heading)}</h1>${rows.join('\n')}</div>`;
}

export function buildDedicationHtml(
  dedicationText: string,
  epigraphText?: string,
  epigraphAttribution?: string,
): string {
  const parts: string[] = ['<div class="sm-dedication">'];
  const ded = dedicationText.trim();
  if (ded.length > 0) {
    parts.push(`<p class="sm-dedication-text">${escapeXmlText(ded).replace(/\n/g, '<br/>')}</p>`);
  }
  const epi = epigraphText?.trim() ?? '';
  if (epi.length > 0) {
    parts.push(`<blockquote class="sm-epigraph"><p>${escapeXmlText(epi).replace(/\n/g, '<br/>')}</p>`);
    const attr = epigraphAttribution?.trim() ?? '';
    if (attr.length > 0) {
      parts.push(`<p class="sm-epigraph-attr">— ${escapeXmlText(attr)}</p>`);
    }
    parts.push('</blockquote>');
  }
  parts.push('</div>');
  return parts.join('\n');
}

export function extractFrontmatter(markdown: string): {
  frontmatter: Record<string, string>;
  body: string;
} {
  const normalized = markdown.replace(/\r\n?/g, '\n');
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(normalized);
  if (match === null) {
    return { frontmatter: {}, body: normalized };
  }
  const frontmatter: Record<string, string> = {};
  for (const line of match[1].split('\n')) {
    const kv = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (kv === null) {
      continue;
    }
    const key = kv[1].toLowerCase();
    const val = kv[2].trim().replace(/^["']|["']$/g, '');
    frontmatter[key] = val;
  }
  return { frontmatter, body: normalized.slice(match[0].length) };
}

function toRoman(num: number): string {
  const pairs: [number, string][] = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
    [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
    [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ];
  let n = Math.max(1, Math.floor(num));
  let out = '';
  for (const [val, sym] of pairs) {
    while (n >= val) {
      out += sym;
      n -= val;
    }
  }
  return out;
}

function toAlpha(num: number): string {
  let n = Math.max(1, Math.floor(num));
  let out = '';
  while (n > 0) {
    n -= 1;
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26);
  }
  return out;
}

function toKoreanNumeral(num: number): string {
  const digits = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
  const n = Math.max(1, Math.floor(num));
  if (n < 10) {
    return digits[n];
  }
  if (n < 100) {
    const tens = Math.floor(n / 10);
    const ones = n % 10;
    return `${tens === 1 ? '' : digits[tens]}십${digits[ones]}`;
  }
  return String(n);
}

function hasExistingStructuralPrefix(title: string): boolean {
  const numbered = /^(?:제\s*\d+\s*(?:장|부|편|절)|\d+\s*(?:장|부|편)|chapter\s+\d+|ch\.?\s*\d+|part\s+(?:[ivxlcdm]+|\d+)|appendix\s+[a-z0-9]+|부록\s*[a-z0-9]*)(?:[\s.:：—–-]|$)/i;
  const matterLabel = /^(?:머리말|서문|들어가며|여는\s*글|프롤로그|에필로그|맺음말|후기|판권지?|부록|참고\s*문헌|용어\s*사전|감사의\s*글|preface|foreword|prologue|epilogue|afterword|colophon|appendix|appendices|glossary|bibliography|acknowledg(?:e)?ments?)(?:[\s.:：—–-]|$)/i;
  return numbered.test(title) || matterLabel.test(title);
}

export function formatNumberingPattern(pattern: string, index: number, title: string): string {
  const cleanTitle = title.trim();
  if (pattern.trim().length === 0) {
    return cleanTitle;
  }
  const hasTitleToken = pattern.includes('{title}');
  if (hasTitleToken && cleanTitle.length > 0 && hasExistingStructuralPrefix(cleanTitle)) {
    return cleanTitle;
  }
  const formatted = pattern
    .replace(/\{n\}/g, String(index))
    .replace(/\{N\}/g, String(index).padStart(2, '0'))
    .replace(/\{R\}/g, toRoman(index))
    .replace(/\{r\}/g, toRoman(index).toLowerCase())
    .replace(/\{A\}/g, toAlpha(index))
    .replace(/\{ko\}/g, toKoreanNumeral(index))
    .replace(/\{title\}/g, cleanTitle);

  if (hasTitleToken) {
    return formatted.replace(/\s*\.\s*$/, '').trim();
  }
  return cleanTitle.length > 0 ? `${formatted} — ${cleanTitle}` : formatted;
}

export function extractFirstH1(markdown: string): string | null {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (const line of lines) {
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence !== null) {
      if (!inFence) {
        inFence = true;
        fenceChar = fence[1][0];
        fenceLen = fence[1].length;
      } else if (fence[1][0] === fenceChar && fence[1].length >= fenceLen && line.trim().length === fence[1].length) {
        inFence = false;
      }
      continue;
    }
    if (inFence) {
      continue;
    }
    const h1 = /^ {0,3}#\s+(.+?)\s*#*$/.exec(line);
    if (h1 !== null) {
      return h1[1].trim();
    }
  }
  return null;
}

function stripFirstH1(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence !== null) {
      if (!inFence) {
        inFence = true;
        fenceChar = fence[1][0];
        fenceLen = fence[1].length;
      } else if (fence[1][0] === fenceChar && fence[1].length >= fenceLen && line.trim().length === fence[1].length) {
        inFence = false;
      }
      continue;
    }
    if (inFence) {
      continue;
    }
    if (/^ {0,3}#\s+/.test(line)) {
      lines.splice(i, 1);
      return lines.join('\n').replace(/^\n+/, '');
    }
  }
  return lines.join('\n');
}

export function shiftMarkdownHeadings(markdown: string, shift: number): string {
  if (shift === 0) {
    return markdown;
  }
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (const line of lines) {
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence !== null) {
      if (!inFence) {
        inFence = true;
        fenceChar = fence[1][0];
        fenceLen = fence[1].length;
      } else if (fence[1][0] === fenceChar && fence[1].length >= fenceLen && line.trim().length === fence[1].length) {
        inFence = false;
      }
      out.push(line);
      continue;
    }
    if (!inFence) {
      const heading = /^( {0,3})(#{1,6})(\s+.*)$/.exec(line);
      if (heading !== null) {
        const nextLevel = Math.min(6, Math.max(1, heading[2].length + shift));
        out.push(`${heading[1]}${'#'.repeat(nextLevel)}${heading[3]}`);
        continue;
      }
    }
    out.push(line);
  }
  return out.join('\n');
}

export function stripCompileArtifacts(
  markdown: string,
  options: Pick<CompileOptions, 'stripHtmlComments' | 'stripDraftCallouts' | 'stripHighlights'>,
): string {
  let result = markdown.replace(/\r\n?/g, '\n');

  if (options.stripDraftCallouts) {
    const lines = result.split('\n');
    const kept: string[] = [];
    let skippingDraft = false;
    for (const line of lines) {
      if (/^>\s*\[!DRAFT\](?:\s.*)?$/i.test(line)) {
        skippingDraft = true;
        continue;
      }
      if (skippingDraft) {
        if (/^>\s?/.test(line)) {
          continue;
        }
        skippingDraft = false;
      }
      kept.push(line);
    }
    result = kept.join('\n');
  }

  if (options.stripHtmlComments) {
    result = result.replace(/<!--([\s\S]*?)-->/g, (full, inner: string) => {
      // Preserve SuperMark caption/directive metadata comments needed by the renderer.
      if (/\b(?:title|caption|fig-cap|tbl-cap)\s*=/i.test(inner)) {
        return full;
      }
      return '';
    });
  }

  if (options.stripHighlights) {
    const lines = result.split('\n');
    const out: string[] = [];
    let inFence = false;
    let fenceChar = '';
    let fenceLen = 0;
    for (const line of lines) {
      const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (fence !== null) {
        if (!inFence) {
          inFence = true;
          fenceChar = fence[1][0];
          fenceLen = fence[1].length;
        } else if (fence[1][0] === fenceChar && fence[1].length >= fenceLen && line.trim().length === fence[1].length) {
          inFence = false;
        }
        out.push(line);
        continue;
      }
      if (!inFence) {
        out.push(line.replace(/==([^=\n]+)==/g, '$1'));
      } else {
        out.push(line);
      }
    }
    result = out.join('\n');
  }

  return result;
}

export function slugifyHeading(text: string): string {
  const cleaned = text
    .trim()
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^\p{L}\p{N}\s_-]+/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.length > 0 ? cleaned : 'section';
}

function findSourceByNoteKey(
  noteName: string,
  sourceMap: Map<string, string>,
): { path: string; content: string } | null {
  const target = noteName.trim().replace(/\\/g, '/').toLowerCase();
  const targetWithMd = target.endsWith('.md') ? target : `${target}.md`;

  for (const [path, content] of sourceMap.entries()) {
    const norm = normalizeRelPosix(path).toLowerCase();
    const stem = stemName(norm);
    const base = baseName(norm);
    if (norm === target || norm === targetWithMd || stem === target || base === targetWithMd) {
      return { path, content };
    }
  }
  return null;
}

function sliceSectionByHeading(markdown: string, headingText: string): string {
  const targetSlug = slugifyHeading(headingText);
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  let startIdx = -1;
  let startLevel = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const match = /^ {0,3}(#{1,6})\s+(.+?)\s*#*$/.exec(lines[i]);
    if (match === null) {
      continue;
    }
    const level = match[1].length;
    const title = match[2].trim();
    if (startIdx === -1) {
      if (slugifyHeading(title) === targetSlug || title.toLowerCase() === headingText.trim().toLowerCase()) {
        startIdx = i;
        startLevel = level;
      }
    } else if (level <= startLevel) {
      return lines.slice(startIdx, i).join('\n');
    }
  }
  return startIdx >= 0 ? lines.slice(startIdx).join('\n') : markdown;
}

export function expandCompileEmbeds(
  markdown: string,
  sourceMap: Map<string, string>,
  maxDepth = 4,
  stack: Set<string> = new Set(),
): string {
  if (maxDepth <= 0) {
    return markdown;
  }
  return markdown.replace(/!\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/g, (full, rawNote: string, rawHeading?: string) => {
    const note = rawNote.trim();
    // Skip image embeds like ![[cover.png]]
    if (/\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(note)) {
      return full;
    }
    const resolved = findSourceByNoteKey(note, sourceMap);
    if (resolved === null) {
      return full;
    }
    const key = resolved.path.toLowerCase();
    if (stack.has(key)) {
      return full;
    }
    const nextStack = new Set(stack);
    nextStack.add(key);
    const { body } = extractFrontmatter(resolved.content);
    const sliced = typeof rawHeading === 'string' && rawHeading.trim().length > 0
      ? sliceSectionByHeading(body, rawHeading.trim())
      : body;
    return expandCompileEmbeds(sliced, sourceMap, maxDepth - 1, nextStack);
  });
}

export function resolveCrossChapterWikilinks(
  markdown: string,
  noteToHref: Map<string, string>,
  mode: 'epub' | 'single-page',
): { markdown: string; unresolved: string[] } {
  const unresolved: string[] = [];
  const transformed = markdown.replace(/(?<!!)\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/g, (_full, rawNote: string, rawHeading?: string, rawAlias?: string) => {
    const note = rawNote.trim();
    const key = note.replace(/\\/g, '/').replace(/\.md$/i, '').toLowerCase();
    const baseKey = stemName(key);
    const baseHref = noteToHref.get(key) ?? noteToHref.get(baseKey);
    const label = (rawAlias?.trim().length ?? 0) > 0
      ? (rawAlias ?? '').trim()
      : (rawHeading?.trim().length ?? 0) > 0
        ? (rawHeading ?? '').trim()
        : note;
    if (baseHref === undefined) {
      unresolved.push(note);
      return label;
    }
    const headingAnchor = (rawHeading?.trim().length ?? 0) > 0 ? `#${slugifyHeading(rawHeading ?? '')}` : '';
    if (mode === 'single-page') {
      const target = headingAnchor.length > 0 ? headingAnchor : baseHref;
      return `[${label}](${target})`;
    }
    return `[${label}](${baseHref}${headingAnchor})`;
  });
  return { markdown: transformed, unresolved };
}

function escapeXmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isAsciiClassToken(token: string): boolean {
  if (token.length === 0) {
    return false;
  }
  for (let i = 0; i < token.length; i += 1) {
    const code = token.charCodeAt(i);
    if (code < 0x21 || code > 0x7e) {
      return false;
    }
  }
  return true;
}

const EPUB2_CONTAINER_TAGS = new Set([
  'section', 'article', 'aside', 'nav', 'header', 'footer', 'main', 'figure',
]);

function serializeXmlNode(
  node: Node,
  state: { hasMathml: boolean; hasSvg: boolean },
  epubVersion: '3' | '2',
): string {
  if (node.nodeType === 3) {
    return escapeXmlText(node.textContent ?? '');
  }
  if (node.nodeType === 8) {
    // Strip HTML comments for cleaner XHTML output.
    return '';
  }
  if (node.nodeType !== 1) {
    return '';
  }
  const el = node as Element;
  const rawTag = el.tagName.toLowerCase();
  if (rawTag === 'script' || rawTag === 'iframe' || rawTag === 'object' || rawTag === 'embed') {
    return '';
  }
  let tag = rawTag;
  let injectedClass: string | null = null;
  if (epubVersion === '2') {
    if (EPUB2_CONTAINER_TAGS.has(rawTag)) {
      tag = 'div';
    } else if (rawTag === 'figcaption') {
      tag = 'p';
      injectedClass = 'sm-figcaption';
    } else if (rawTag === 'mark') {
      tag = 'span';
      injectedClass = 'sm-mark';
    } else if (rawTag === 'time') {
      tag = 'span';
      injectedClass = 'sm-time';
    }
  }
  if (tag === 'math') {
    state.hasMathml = true;
  } else if (tag === 'svg') {
    state.hasSvg = true;
  }

  const attrs: string[] = [];
  let hasXmlns = false;
  let hasClass = false;
  for (let i = 0; i < el.attributes.length; i += 1) {
    const attr = el.attributes[i];
    const name = attr.name.toLowerCase();
    if (name.startsWith('on') || name === 'data-line') {
      continue;
    }
    if (epubVersion === '2' && (name.startsWith('data-') || name.startsWith('aria-') || name.startsWith('epub:'))) {
      continue;
    }
    if (name === 'xmlns') {
      hasXmlns = true;
    }
    const rawVal = attr.value;
    if (name === 'role' && epubVersion === '2') {
      continue;
    }
    if (BOOLEAN_HTML_ATTRS.has(name) && rawVal === '') {
      attrs.push(`${name}="${name}"`);
    } else if (name === 'class' || name === 'id' || name === 'style' || name === 'href' || name === 'src' || name === 'alt' || name === 'title' || name === 'role' || name === 'colspan' || name === 'rowspan' || name === 'scope' || name === 'lang' || name === 'dir' || name === 'type' || name === 'start' || name === 'value' || name === 'checked' || name === 'disabled' || name === 'xmlns' || name === 'xmlns:xlink' || name === 'xlink:href' || name === 'viewbox' || name === 'preserveaspectratio' || name === 'width' || name === 'height' || name === 'fill' || name === 'fill-opacity' || name === 'stroke' || name === 'stroke-width' || name === 'stroke-dasharray' || name === 'stroke-linecap' || name === 'stroke-linejoin' || name === 'stroke-opacity' || name === 'opacity' || name === 'd' || name === 'cx' || name === 'cy' || name === 'r' || name === 'rx' || name === 'ry' || name === 'x' || name === 'y' || name === 'x1' || name === 'y1' || name === 'x2' || name === 'y2' || name === 'points' || name === 'transform' || name === 'font-size' || name === 'font-family' || name === 'text-anchor' || name === 'dominant-baseline' || name === 'display' || name === 'mathvariant' || name === 'accent' || name === 'stretchy' || name === 'fence' || name === 'separator' || name === 'lspace' || name === 'rspace' || name === 'encoding' || name.startsWith('data-') || name.startsWith('aria-') || name.startsWith('epub:')) {
      // Preserve camelCase SVG attributes for strict XML/SVG renderers.
      const outName = name === 'viewbox'
        ? 'viewBox'
        : name === 'preserveaspectratio'
          ? 'preserveAspectRatio'
          : attr.name;
      if (name === 'class') {
        hasClass = true;
        const filteredClasses = rawVal.split(/\s+/).filter(isAsciiClassToken).join(' ');
        const merged = injectedClass !== null
          ? `${injectedClass} ${filteredClasses}`.trim()
          : filteredClasses;
        if (merged.length > 0) {
          attrs.push(`class="${escapeXmlAttr(merged)}"`);
        }
      } else {
        attrs.push(`${outName}="${escapeXmlAttr(rawVal)}"`);
      }
    }
  }
  if (injectedClass !== null && !hasClass) {
    attrs.push(`class="${injectedClass}"`);
  }
  if (tag === 'math' && !hasXmlns) {
    attrs.push('xmlns="http://www.w3.org/1998/Math/MathML"');
  } else if (tag === 'svg' && !hasXmlns) {
    attrs.push('xmlns="http://www.w3.org/2000/svg"');
  }

  const attrStr = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
  if (VOID_HTML_TAGS.has(tag)) {
    return `<${tag}${attrStr}/>`;
  }

  let inner = '';
  for (let i = 0; i < el.childNodes.length; i += 1) {
    inner += serializeXmlNode(el.childNodes[i], state, epubVersion);
  }
  if (tag === 'span' && attrs.length === 0) {
    return inner;
  }
  return `<${tag}${attrStr}>${inner}</${tag}>`;
}

export interface ExtractedHeading {
  level: number;
  id: string;
  text: string;
}

export function htmlToStrictXhtml(
  html: string,
  options?: {
    epubVersion?: '3' | '2';
    sectionId?: string;
    sectionFileName?: string;
    footnoteMode?: FootnoteMode;
    includeBibliography?: boolean;
    hrefMode?: 'epub' | 'single-page';
    usedIds?: Set<string>;
  },
): {
  xhtml: string;
  hasMathml: boolean;
  hasSvg: boolean;
  headings: ExtractedHeading[];
  endnotes: CollectedEndnote[];
  bibliographyItems: CollectedBibliographyItem[];
  illustrations: ExtractedMediaRef[];
  tables: ExtractedMediaRef[];
} {
  const epubVersion: '3' | '2' = options?.epubVersion === '2' ? '2' : '3';
  const hrefMode: 'epub' | 'single-page' = options?.hrefMode ?? 'epub';
  const includeBibliography = options?.includeBibliography !== false;
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<!DOCTYPE html><html><body>${html}</body></html>`, 'text/html');
  // Strip preview-only chrome (e.g. `#` heading anchor links, copy buttons, bookmark badges).
  doc.body
    .querySelectorAll(
      '.markedit-preview-anchor, .header-anchor, .markedit-diagram-status, .markedit-diagram-actions, .markedit-preview-image-copy, .markedit-preview-bookmark-badge, button',
    )
    .forEach(el => el.remove());

  const usedIds = options?.usedIds ?? new Set<string>();
  const prefix = options?.sectionId ?? 'sec';
  const sectionFile = options?.sectionFileName ?? `${prefix}.xhtml`;
  const endnotes = upgradeFootnotesInDocument(doc, {
    epubVersion,
    sectionId: prefix,
    sectionFileName: sectionFile,
    mode: options?.footnoteMode ?? 'popup',
  });

  // Consolidate bibliography sections and rewrite inline citation links.
  const bibliographyItems: CollectedBibliographyItem[] = [];
  doc.body
    .querySelectorAll<HTMLElement>('section.markedit-preview-bibliography, section.msm-bibliography')
    .forEach(bibSec => {
      bibSec.querySelectorAll<HTMLLIElement>('ol > li, ul > li').forEach(li => {
        const id = (li.getAttribute('id') ?? '').trim();
        if (id.length > 0 && includeBibliography) {
          bibliographyItems.push({ id, html: li.innerHTML });
        }
      });
      bibSec.remove();
    });
  doc.body.querySelectorAll<HTMLAnchorElement>('a[href^="#bib-"]').forEach(a => {
    const rawHref = a.getAttribute('href') ?? '';
    if (includeBibliography) {
      a.setAttribute('href', hrefMode === 'epub' ? `bibliography.xhtml${rawHref}` : rawHref);
      if (epubVersion === '3') {
        a.setAttribute('role', 'doc-biblioref');
      }
    } else {
      const span = doc.createElement('span');
      span.innerHTML = a.innerHTML;
      a.replaceWith(span);
    }
  });

  const makeUniqueId = (baseId: string): string => {
    let finalId = baseId;
    let suffix = 2;
    while (usedIds.has(finalId)) {
      finalId = `${baseId}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(finalId);
    return finalId;
  };

  // Extract figures for List of Illustrations (LOI).
  const illustrations: ExtractedMediaRef[] = [];
  doc.body.querySelectorAll<HTMLElement>('figure').forEach((fig, idx) => {
    const cap = fig.querySelector('figcaption')?.textContent.replace(/\s+/g, ' ').trim() ?? '';
    const imgAlt = fig.querySelector('img')?.getAttribute('alt')?.trim() ?? '';
    const title = cap.length > 0 ? cap : imgAlt;
    if (title.length === 0) {
      return;
    }
    const existingId = (fig.getAttribute('id') ?? '').trim();
    const id = existingId.length > 0 ? (usedIds.add(existingId), existingId) : makeUniqueId(`fig-${prefix}-${idx + 1}`);
    fig.setAttribute('id', id);
    illustrations.push({ id, title, href: hrefMode === 'epub' ? `${sectionFile}#${id}` : `#${id}` });
  });

  // Extract captioned tables for List of Tables (LOT).
  const tables: ExtractedMediaRef[] = [];
  doc.body.querySelectorAll<HTMLTableElement>('table').forEach((tbl, idx) => {
    if (tbl.closest('.markedit-preview-frontmatter') !== null) {
      return;
    }
    const cap = tbl.querySelector('caption')?.textContent.replace(/\s+/g, ' ').trim() ?? '';
    if (cap.length === 0) {
      return;
    }
    const existingId = (tbl.getAttribute('id') ?? '').trim();
    const id = existingId.length > 0 ? (usedIds.add(existingId), existingId) : makeUniqueId(`tbl-${prefix}-${idx + 1}`);
    tbl.setAttribute('id', id);
    tables.push({ id, title: cap, href: hrefMode === 'epub' ? `${sectionFile}#${id}` : `#${id}` });
  });

  const headings: ExtractedHeading[] = [];
  const headingEls = doc.body.querySelectorAll('h1, h2, h3, h4, h5, h6');
  headingEls.forEach((el, idx) => {
    const level = Number.parseInt(el.tagName.slice(1), 10);
    const text = el.textContent.replace(/\s+/g, ' ').trim();
    if (text.length === 0 || Number.isNaN(level)) {
      return;
    }
    const existingId = (el.getAttribute('id') ?? '').trim();
    const baseId = existingId.length > 0
      ? existingId
      : `${prefix}-${slugifyHeading(text) || String(idx + 1)}`;
    const finalId = makeUniqueId(baseId);
    el.setAttribute('id', finalId);
    headings.push({ level, id: finalId, text });
  });

  const state = { hasMathml: false, hasSvg: false };
  let xhtml = '';
  for (let i = 0; i < doc.body.childNodes.length; i += 1) {
    xhtml += serializeXmlNode(doc.body.childNodes[i], state, epubVersion);
  }
  return { xhtml, hasMathml: state.hasMathml, hasSvg: state.hasSvg, headings, endnotes, bibliographyItems, illustrations, tables };
}

export function buildNestedNavItems(
  headings: ExtractedHeading[],
  fileName: string,
  maxDepth: number,
  fallbackTitle: string,
  sectionId: string,
  hrefMode: 'epub' | 'single-page',
): EpubNavItem[] {
  const depthLimit = Math.max(1, Math.min(6, maxDepth));
  const filtered = headings.filter(h => h.level <= depthLimit && h.text.trim().length > 0);
  if (filtered.length === 0) {
    return [{
      id: sectionId,
      title: fallbackTitle,
      href: hrefMode === 'epub' ? fileName : `#${sectionId}`,
      level: 1,
      children: [],
    }];
  }

  const roots: EpubNavItem[] = [];
  const stack: EpubNavItem[] = [];
  for (const h of filtered) {
    const item: EpubNavItem = {
      id: h.id,
      title: h.text,
      href: hrefMode === 'epub' ? `${fileName}#${h.id}` : `#${h.id}`,
      level: h.level,
      children: [],
    };
    while (stack.length > 0 && stack[stack.length - 1].level >= item.level) {
      stack.pop();
    }
    if (stack.length === 0) {
      roots.push(item);
    } else {
      stack[stack.length - 1].children.push(item);
    }
    stack.push(item);
  }
  return roots;
}

function stripInlineMarkdownForToc(raw: string): string {
  return raw
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/(\*\*|__|~~|==|`|\*|_)/g, '')
    .replace(/\s+#+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractMarkdownHeadings(
  markdown: string,
  maxDepth: number,
): { level: number; text: string }[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const results: { level: number; text: string }[] = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (const line of lines) {
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence !== null) {
      if (!inFence) {
        inFence = true;
        fenceChar = fence[1][0];
        fenceLen = fence[1].length;
      } else if (fence[1][0] === fenceChar && fence[1].length >= fenceLen && line.trim().length === fence[1].length) {
        inFence = false;
      }
      continue;
    }
    if (inFence) {
      continue;
    }
    const match = /^ {0,3}(#{1,6})\s+(.+?)\s*#*$/.exec(line);
    if (match === null) {
      continue;
    }
    const level = match[1].length;
    if (level > maxDepth) {
      continue;
    }
    const cleanText = stripInlineMarkdownForToc(match[2]);
    if (cleanText.length > 0) {
      results.push({ level, text: cleanText });
    }
  }
  return results;
}

export function countWordsInMarkdown(markdown: string): number {
  const clean = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]+`/g, ' ')
    .replace(/[#>*_~[\]()!|]/g, ' ')
    .trim();
  if (clean.length === 0) {
    return 0;
  }
  // Count CJK syllables individually or whitespace-separated Latin words reasonably.
  const parts = clean.split(/\s+/).filter(Boolean);
  return parts.length;
}

function resolveItemTitle(
  item: CompileItem,
  layout: SectionLayout,
  frontmatter: Record<string, string>,
  body: string,
): string {
  if (typeof item.titleOverride === 'string' && item.titleOverride.trim().length > 0) {
    return item.titleOverride.trim();
  }
  const fmTitle = typeof frontmatter.title === 'string' ? frontmatter.title.trim() : '';
  const overrideTitle = typeof item.titleOverride === 'string' ? item.titleOverride.trim() : '';
  switch (layout.headingSource) {
    case 'title-override':
      return overrideTitle.length > 0 ? overrideTitle : stemName(item.path);
    case 'use-frontmatter-title':
      return fmTitle.length > 0 ? fmTitle : (extractFirstH1(body) ?? stemName(item.path));
    case 'use-filename':
      return stemName(item.path);
    case 'none':
      return '';
    case 'use-first-h1':
    default:
      return extractFirstH1(body) ?? (fmTitle.length > 0 ? fmTitle : stemName(item.path));
  }
}

export function buildTocPreview(
  profile: CompileProfile,
  sourceMap: Map<string, string>,
): { entries: CompileTocEntry[]; totalWords: number; chapterCount: number; estPages: number } {
  const entries: CompileTocEntry[] = [];
  let totalWords = 0;
  let chapterCount = 0;
  let partIdx = 0;
  let chapterIdx = 0;
  let appendixIdx = 0;

  const groups: CompileGroup[] = ['frontMatter', 'body', 'backMatter'];
  for (const group of groups) {
    for (const item of profile[group]) {
      if (!item.include) {
        continue;
      }
      const raw = sourceMap.get(normalizeRelPosix(item.path)) ?? '';
      const { frontmatter, body } = extractFrontmatter(raw);
      const secType = resolveSectionType(item, group, frontmatter);
      const layout = getEffectiveSectionLayout(profile, secType);
      const wordCount = countWordsInMarkdown(body);
      totalWords += wordCount;

      const baseTitle = resolveItemTitle(item, layout, frontmatter, body);
      let displayTitle = baseTitle;
      if (secType === 'part') {
        partIdx += 1;
        displayTitle = formatNumberingPattern(layout.numberingPattern, partIdx, baseTitle);
      } else if (secType === 'chapter') {
        chapterIdx += 1;
        chapterCount += 1;
        displayTitle = formatNumberingPattern(layout.numberingPattern, chapterIdx, baseTitle);
      } else if (secType === 'appendix') {
        appendixIdx += 1;
        displayTitle = formatNumberingPattern(layout.numberingPattern, appendixIdx, baseTitle);
      }

      const splitLevel = profile.options.splitLevel ?? 0;
      if (splitLevel === 1 || splitLevel === 2) {
        const chunks = splitMarkdownByHeadingLevel(body, splitLevel);
        if (chunks.length > 1) {
          chapterCount += chunks.filter(c => c.level === 1 && c.title.length > 0).length - (secType === 'chapter' ? 1 : 0);
        }
      }

      if (secType !== 'scene' && displayTitle.length > 0) {
        entries.push({
          id: `toc-${entries.length + 1}`,
          title: displayTitle,
          level: secType === 'section' ? 2 : 1,
          sectionType: secType,
          path: item.path,
          wordCount,
        });
      }

      const mdHeadings = extractMarkdownHeadings(body, profile.options.tocDepth);
      let skippedFirstH1 = false;
      for (const h of mdHeadings) {
        if (!skippedFirstH1 && h.level === 1 && layout.headingSource !== 'none' && displayTitle.length > 0) {
          skippedFirstH1 = true;
          continue;
        }
        const adjustedLevel = Math.min(3, Math.max(1, h.level + (secType === 'section' ? 1 : 0)));
        if (adjustedLevel <= profile.options.tocDepth) {
          entries.push({
            id: `toc-${entries.length + 1}`,
            title: h.text,
            level: adjustedLevel,
            sectionType: secType,
            path: item.path,
            wordCount: 0,
          });
        }
      }
    }
  }

  return {
    entries,
    totalWords,
    chapterCount,
    estPages: Math.max(1, Math.ceil(totalWords / 250)),
  };
}

export function runCompileDiagnostics(
  profile: CompileProfile,
  sourceMap: Map<string, string>,
  knownAssetPaths?: Set<string>,
): CompileDiagnostic[] {
  const diagnostics: CompileDiagnostic[] = [];
  const included: { item: CompileItem; group: CompileGroup }[] = [];
  for (const group of ['frontMatter', 'body', 'backMatter'] as CompileGroup[]) {
    for (const item of profile[group]) {
      if (item.include) {
        included.push({ item, group });
      }
    }
  }

  if (included.length === 0) {
    diagnostics.push({
      severity: 'error',
      code: 'no-included-files',
      message: 'No Markdown files are selected for compilation.',
    });
    return diagnostics;
  }

  if (profile.metadata.title.trim().length === 0) {
    diagnostics.push({
      severity: 'warning',
      code: 'missing-title',
      message: 'Book title is empty.',
    });
  }
  if (profile.metadata.authors.filter(a => a.trim().length > 0).length === 0) {
    diagnostics.push({
      severity: 'warning',
      code: 'missing-author',
      message: 'Author metadata is empty.',
    });
  }

  if (
    typeof profile.metadata.coverImage === 'string'
    && profile.metadata.coverImage.trim().length > 0
    && knownAssetPaths !== undefined
  ) {
    const normCover = normalizeRelPosix(profile.metadata.coverImage);
    if (!knownAssetPaths.has(normCover)) {
      diagnostics.push({
        severity: 'warning',
        code: 'missing-cover',
        message: `Cover image not found: ${profile.metadata.coverImage}`,
        path: profile.metadata.coverImage,
      });
    }
  }

  const noteSlugs = new Set<string>();
  for (const { item } of included) {
    const norm = normalizeRelPosix(item.path).replace(/\.md$/i, '').toLowerCase();
    noteSlugs.add(norm);
    noteSlugs.add(stemName(norm));
  }

  for (const { item } of included) {
    const normPath = normalizeRelPosix(item.path);
    const raw = sourceMap.get(normPath);
    if (raw === undefined) {
      diagnostics.push({
        severity: 'error',
        code: 'missing-source',
        message: `Source file could not be read: ${item.path}`,
        path: item.path,
      });
      continue;
    }
    const { body } = extractFrontmatter(raw);
    if (body.trim().length === 0) {
      diagnostics.push({
        severity: 'warning',
        code: 'empty-section',
        message: `File is empty: ${item.path}`,
        path: item.path,
      });
    }

    if (knownAssetPaths !== undefined) {
      const imgRegex = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
      let imgMatch = imgRegex.exec(body);
      while (imgMatch !== null) {
        const rawTarget = imgMatch[1].replace(/^<|>$/g, '');
        if (!/^(?:https?:|data:|supermark-asset:|asset:)/i.test(rawTarget)) {
          const resolved = resolveRelativePosix(normPath, rawTarget);
          if (!knownAssetPaths.has(resolved)) {
            diagnostics.push({
              severity: 'warning',
              code: 'missing-image',
              message: `Missing image "${rawTarget}" referenced in ${item.path}`,
              path: item.path,
            });
          }
        }
        imgMatch = imgRegex.exec(body);
      }
    }

    if (profile.options.resolveWikilinks) {
      const wikiRegex = /(?<!!)\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]/g;
      let wikiMatch = wikiRegex.exec(body);
      while (wikiMatch !== null) {
        const note = wikiMatch[1].trim().replace(/\\/g, '/').replace(/\.md$/i, '').toLowerCase();
        if (!noteSlugs.has(note) && !noteSlugs.has(stemName(note))) {
          diagnostics.push({
            severity: 'warning',
            code: 'unresolved-wikilink',
            message: `Unresolved wikilink "[[${wikiMatch[1].trim()}]]" in ${item.path}`,
            path: item.path,
          });
        }
        wikiMatch = wikiRegex.exec(body);
      }
    }
  }

  return diagnostics;
}

/**
 * Generates reader-dark-mode-safe CSS (never hardcodes white backgrounds or black text on body).
 */
export function applyCompileReplacements(
  markdown: string,
  replacements?: ReadonlyArray<CompileReplacement>,
): string {
  if (replacements === undefined || replacements.length === 0) {
    return markdown;
  }
  const active = replacements.filter(r => r.enabled && r.find.length > 0);
  if (active.length === 0) {
    return markdown;
  }
  const segments = markdown.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g);
  return segments
    .map((seg, idx) => {
      if (idx % 2 === 1) {
        return seg;
      }
      let out = seg;
      for (const rule of active) {
        if (rule.regex === true) {
          try {
            out = out.replace(new RegExp(rule.find, 'g'), rule.replace);
          } catch {
            // ignore invalid regex
          }
        } else {
          out = out.split(rule.find).join(rule.replace);
        }
      }
      return out;
    })
    .join('');
}

export function buildCompileCss(
  preset: CompileStylePreset,
  options: {
    language?: string;
    customCss?: string;
    chapterStyle?: ChapterOpeningStyle;
    storeTarget?: StoreTarget;
    writingMode?: 'horizontal-tb' | 'vertical-rl';
  } = {},
): string {
  const langLower = (options.language ?? 'ko').toLowerCase();
  const isKorean = langLower.startsWith('ko');
  const isCjk = isKorean || langLower.startsWith('ja') || langLower.startsWith('zh');
  const wordBreakRule = isKorean
    ? 'word-break: keep-all; overflow-wrap: break-word; line-break: strict;'
    : isCjk
      ? 'overflow-wrap: break-word; line-break: strict;'
      : 'overflow-wrap: break-word;';

  const base = `/* SuperMark Compiled Book Stylesheet (Dark-Mode Safe) */
html, body {
  margin: 0;
  padding: 0;
  line-height: 1.7;
  ${wordBreakRule}
}
body {
  padding: 0.4em 0.6em;
}
h1, h2, h3, h4, h5, h6 {
  line-height: 1.3;
  margin-top: 1.4em;
  margin-bottom: 0.55em;
  break-after: avoid;
  page-break-after: avoid;
}
h1 { font-size: 1.75em; }
h2 { font-size: 1.38em; }
h3 { font-size: 1.15em; }
p { margin: 0 0 0.85em 0; orphans: 2; widows: 2; }
img, svg { max-width: 100%; height: auto; }
figure {
  margin: 1.2em auto;
  text-align: center;
  break-inside: avoid;
  page-break-inside: avoid;
}
figcaption {
  font-size: 0.88em;
  opacity: 0.78;
  margin-top: 0.35em;
}
.msm-caption-label {
  font-weight: 600;
}
caption.msm-caption {
  caption-side: top;
  text-align: left;
  font-size: 0.9em;
  margin-bottom: 0.4em;
  opacity: 0.85;
}
table {
  width: 100%;
  border-collapse: collapse;
  margin: 1.1em 0;
  font-size: 0.92em;
}
thead {
  display: table-header-group;
}
tr {
  break-inside: avoid;
  page-break-inside: avoid;
}
th, td {
  border: 1px solid rgba(128, 128, 128, 0.35);
  padding: 0.45em 0.6em;
  text-align: left;
  vertical-align: top;
}
th {
  background-color: rgba(128, 128, 128, 0.12);
  font-weight: 600;
}
pre, code {
  font-family: "D2Coding", "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace;
}
code {
  font-size: 0.88em;
  padding: 0.1em 0.32em;
  border-radius: 3px;
  background-color: rgba(128, 128, 128, 0.13);
}
.markedit-preview-code-block {
  margin: 1em 0;
}
.markedit-preview-code-lang {
  display: inline-block;
  font-family: "D2Coding", "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace;
  font-size: 0.72em;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  padding: 0.18em 0.55em;
  margin-bottom: 0.25em;
  border-radius: 4px;
  opacity: 0.78;
  background-color: rgba(128, 128, 128, 0.16);
}
pre {
  font-size: 0.84em;
  line-height: 1.5;
  padding: 0.8em 0.95em;
  border-radius: 6px;
  background-color: rgba(128, 128, 128, 0.1);
  border: 1px solid rgba(128, 128, 128, 0.22);
  overflow-x: auto;
  white-space: pre-wrap;
}
.markedit-preview-code-block > pre {
  margin-top: 0;
}
pre code {
  padding: 0;
  background: transparent;
}
blockquote {
  margin: 1em 0;
  padding: 0.35em 0.9em;
  border-left: 3px solid rgba(128, 128, 128, 0.5);
  background-color: rgba(128, 128, 128, 0.06);
  opacity: 0.95;
}
.msm-alert, .markdown-alert, .markedit-preview-alert, .msm-callout {
  margin: 1em 0;
  padding: 0.65em 0.95em;
  border-left: 3.5px solid #2563eb;
  border-radius: 4px;
  background-color: rgba(37, 99, 235, 0.08);
}
.markedit-preview-alert.is-tip, .msm-callout-tip {
  border-left-color: #16a34a;
  background-color: rgba(22, 163, 74, 0.08);
}
.markedit-preview-alert.is-important, .msm-callout-important {
  border-left-color: #7c3aed;
  background-color: rgba(124, 58, 237, 0.08);
}
.markedit-preview-alert.is-warning, .msm-callout-warning {
  border-left-color: #d97706;
  background-color: rgba(217, 119, 6, 0.08);
}
.markedit-preview-alert.is-caution, .msm-callout-caution {
  border-left-color: #dc2626;
  background-color: rgba(220, 38, 38, 0.08);
}
.markedit-preview-alert-title {
  font-weight: 600;
  margin-bottom: 0.35em;
  display: flex;
  align-items: center;
  gap: 0.35em;
}
.markedit-preview-alert-icon {
  font-style: normal;
  line-height: 1;
}
.markedit-preview-alert-content > :last-child {
  margin-bottom: 0;
}
nav#toc ol, #toc ol {
  list-style: none;
  padding-left: 0;
  margin: 0.35em 0;
}
nav#toc ol ol, #toc ol ol {
  padding-left: 1.25em;
}
nav#toc li, #toc li {
  margin: 0.28em 0;
  line-height: 1.45;
}
nav#toc a, #toc a {
  color: inherit;
  text-decoration: none;
}
math[display="block"] {
  display: block;
  text-align: center;
  margin: 0.9em auto;
  overflow-x: auto;
  max-width: 100%;
}
.msm-ornamental-break {
  text-align: center;
  margin: 1.8em 0;
  letter-spacing: 0.45em;
  opacity: 0.65;
}
.msm-page-break {
  break-before: page;
  page-break-before: always;
}
.compile-colophon {
  margin-top: 2em;
  padding-top: 1.2em;
  border-top: 1px solid rgba(128, 128, 128, 0.35);
  font-size: 0.88em;
  line-height: 1.65;
  text-align: left;
}
.compile-colophon h1,
.compile-colophon h2 {
  font-size: 1.15em;
  margin-top: 0;
  margin-bottom: 0.8em;
  text-align: left;
}
.compile-colophon p {
  text-indent: 0;
  margin: 0.35em 0;
}
.sm-cover {
  text-align: center;
  margin: 0;
  padding: 0;
}
.sm-cover img {
  max-width: 100%;
  max-height: 94vh;
  width: auto;
  height: auto;
  object-fit: contain;
  display: block;
  margin: 0 auto;
}
.sm-cover-svg {
  width: 100%;
  height: 100vh;
  margin: 0;
  padding: 0;
  text-align: center;
}
.sm-cover-svg svg {
  width: 100%;
  height: 100%;
  display: block;
}
.sm-epub-footnotes {
  margin-top: 2em;
  font-size: 0.9em;
  line-height: 1.55;
}
.sm-epub-footnote {
  margin: 0.55em 0;
}
.sm-footnote-back {
  margin-left: 0.35em;
  text-decoration: none;
  opacity: 0.72;
}
sup a[epub|type="noteref"] {
  text-decoration: none;
  padding: 0 0.12em;
}
.sm-titlepage {
  text-align: center;
  padding: 18% 8% 10%;
}
.sm-titlepage .sm-book-title { font-size: 2.1em; font-weight: 700; margin-bottom: 0.35em; }
.sm-titlepage .sm-book-subtitle { font-size: 1.2em; opacity: 0.8; margin-bottom: 1.8em; }
.sm-titlepage .sm-book-authors { font-size: 1.1em; margin-bottom: 2em; }
.sm-titlepage .sm-book-meta { font-size: 0.88em; opacity: 0.72; }
`;

  let presetCss = '';
  if (preset === 'novel') {
    presetCss = `
body { font-family: "Noto Serif KR", "KoPubWorldBatang", Georgia, serif; line-height: 1.82; }
p { text-indent: 1em; margin-bottom: 0.35em; }
h1, h2 { text-align: center; margin-top: 2em; margin-bottom: 1.2em; }
h1 + p, h2 + p, .msm-ornamental-break + p { text-indent: 0; }
`;
  } else if (preset === 'technical') {
    presetCss = `
body { font-family: "Pretendard", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; line-height: 1.66; }
h1 { border-bottom: 1px solid rgba(128, 128, 128, 0.25); padding-bottom: 0.28em; }
`;
  } else if (preset === 'academic') {
    presetCss = `
body { font-family: "Noto Serif KR", "Times New Roman", Georgia, serif; line-height: 1.72; }
p { text-align: justify; }
`;
  } else {
    presetCss = `
/* Minimal preset: defers font/color choices directly to the e-reader */
`;
  }

  let chapterCss = '';
  const chStyle = options.chapterStyle ?? 'classic';
  if (chStyle === 'centered') {
    chapterCss = '\nh1 { text-align: center; border-bottom: none; margin-top: 2.4em; margin-bottom: 1.4em; }\n';
  } else if (chStyle === 'ornamental') {
    chapterCss = '\nh1 { text-align: center; border-bottom: none; margin-top: 2.2em; }\nh1::after { content: "✦"; display: block; margin-top: 0.5em; font-size: 0.72em; opacity: 0.55; letter-spacing: 0.4em; }\n';
  } else if (chStyle === 'dropcap') {
    chapterCss = '\nh1 { margin-top: 2em; }\nh1 + p::first-letter { float: left; font-size: 3.1em; line-height: 0.9; padding-right: 0.14em; font-weight: 700; }\n';
  }

  const storeCss = options.storeTarget === 'kdp'
    ? '\n/* Amazon KDP / KF8 compatibility overrides */\n.markedit-preview-alert-title { display: block; }\n.markedit-preview-alert, .msm-callout { border-radius: 0; }\n'
    : '';
  const bookMatterCss = `
ruby rt { font-size: 0.55em; }
.sm-dedication { text-align: center; padding: 24% 12% 12%; }
.sm-dedication-text { font-style: italic; font-size: 1.08em; line-height: 1.8; margin-bottom: 2em; }
.sm-epigraph { border-left: none; background: transparent; margin: 1.6em auto; max-width: 82%; text-align: center; font-style: italic; }
.sm-epigraph-attr { font-style: normal; opacity: 0.78; font-size: 0.92em; margin-top: 0.6em; }
.sm-epub-bibliography { margin-top: 1.4em; }
.sm-epub-bibliography ol { padding-left: 1.5em; }
.sm-epub-bibliography li { margin: 0.55em 0; line-height: 1.55; }
`;
  const verticalCss = options.writingMode === 'vertical-rl'
    ? `
/* CJK Vertical Writing Mode */
html {
  writing-mode: vertical-rl;
  -webkit-writing-mode: vertical-rl;
  -epub-writing-mode: vertical-rl;
}
body {
  text-combine-upright: digits 2;
}
.tcy {
  text-combine-upright: all;
  -webkit-text-combine: horizontal;
  -epub-text-combine: horizontal;
}
blockquote {
  border-left: none;
  border-top: 3px solid rgba(128, 128, 128, 0.5);
  padding: 0.8em 0.35em;
}
`
    : '';
  const revCss = '\n.sm-rev-changed { border-left: 3px solid var(--sm-rev-color, #2563eb); padding-left: 10px; }\n';
  const custom = options.customCss?.trim() ?? '';
  return custom.length > 0
    ? `${base}${presetCss}${chapterCss}${storeCss}${bookMatterCss}${verticalCss}${revCss}\n/* Custom CSS */\n${custom}\n`
    : `${base}${presetCss}${chapterCss}${storeCss}${bookMatterCss}${verticalCss}${revCss}`;
}

export function markRevisionBlocksInHtml(
  html: string,
  baselineMarkdown: string,
  currentMarkdown: string,
  color: string,
): string {
  const norm = (s: string) => s
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[#*_`>~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const baseSet = new Set(
    baselineMarkdown
      .split(/\r?\n/)
      .map(l => norm(l))
      .filter(l => l.length > 0),
  );
  const currLines = currentMarkdown
    .split(/\r?\n/)
    .map(l => norm(l))
    .filter(l => l.length > 0);
  const hasAnyChange = currLines.some(l => !baseSet.has(l));
  if (!hasAnyChange) {
    return html;
  }

  return html.replace(/<(p|li|blockquote)(\s[^>]*)?>([\s\S]*?)<\/\1>/gi, (full, tag: string, attrs: string | undefined, inner: string) => {
    const plain = norm(inner);
    if (plain.length === 0 || baseSet.has(plain)) {
      return full;
    }
    const baseAttrs = attrs ?? '';
    const withClass = /class="([^"]*)"/i.test(baseAttrs)
      ? baseAttrs.replace(/class="([^"]*)"/i, 'class="$1 sm-rev-changed"')
      : `${baseAttrs} class="sm-rev-changed"`;
    return `<${tag}${withClass} style="--sm-rev-color:${escapeXmlAttr(color)}">${inner}</${tag}>`;
  });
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

async function defaultRasterizeDiagram(lang: string, code: string): Promise<string | null> {
  if (typeof document === 'undefined') {
    return null;
  }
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
    if (media === null) {
      return null;
    }
    return await diagramMediaToPngBase64(media, document);
  } finally {
    host.remove();
  }
}

function encodeUtf8Base64(text: string): string {
  if (typeof TextEncoder !== 'undefined') {
    return uint8ArrayToBase64(new TextEncoder().encode(text));
  }
  const encoded = encodeURIComponent(text);
  const bytes: number[] = [];
  for (let i = 0; i < encoded.length; i += 1) {
    if (encoded[i] === '%') {
      bytes.push(Number.parseInt(encoded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(encoded.charCodeAt(i));
    }
  }
  return uint8ArrayToBase64(new Uint8Array(bytes));
}

async function defaultRenderDiagramSvg(lang: string, code: string): Promise<string | null> {
  if (typeof document === 'undefined' || typeof XMLSerializer === 'undefined') {
    return null;
  }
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
    const svg = host.querySelector('svg');
    if (svg === null) {
      return null;
    }
    svg.querySelectorAll('script').forEach(el => el.remove());
    if (!svg.hasAttribute('xmlns')) {
      svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
    if (!svg.hasAttribute('viewBox')) {
      const rect = svg.getBoundingClientRect();
      const w = Math.max(100, Math.round(rect.width || 600));
      const h = Math.max(60, Math.round(rect.height || 300));
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    }
    return new XMLSerializer().serializeToString(svg);
  } finally {
    host.remove();
  }
}

async function preprocessDiagrams(
  markdown: string,
  assets: CompileAssetPayload[],
  seenHashes: Map<string, CompileAssetPayload>,
  rasterize: (lang: string, code: string) => Promise<string | null>,
  diagramFormat: 'png' | 'svg' = 'png',
  renderSvg?: (lang: string, code: string) => Promise<string | null>,
): Promise<string> {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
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
        const lang = parseDiagramBlockLang(info);
        if (lang !== null) {
          const code = blockLines.filter(l => !/^\s*#\|\s*/.test(l)).join('\n');
          const capMatch = /caption\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(info);
          const cap = capMatch?.[1] ?? capMatch?.[2] ?? `${lang} diagram`;
          if (diagramFormat === 'svg' && renderSvg !== undefined) {
            const svgText = await renderSvg(lang, code);
            if (svgText?.includes('<svg') === true) {
              const svgB64 = encodeUtf8Base64(svgText);
              const existingSvg = seenHashes.get(svgB64);
              let asset: CompileAssetPayload;
              if (existingSvg !== undefined) {
                asset = existingSvg;
              } else {
                const id = `diagram-${assets.length + 1}`;
                asset = {
                  id,
                  fileName: `images/${id}.svg`,
                  mimeType: 'image/svg+xml',
                  base64Data: svgB64,
                };
                seenHashes.set(svgB64, asset);
                assets.push(asset);
              }
              out.push(`![${cap}](${asset.fileName})`);
              i = closeIndex + 1;
              continue;
            }
          }
          const b64 = await rasterize(lang, code);
          if (b64 !== null) {
            const existing = seenHashes.get(b64);
            let asset: CompileAssetPayload;
            if (existing !== undefined) {
              asset = existing;
            } else {
              const id = `diagram-${assets.length + 1}`;
              asset = {
                id,
                fileName: `images/${id}.png`,
                mimeType: 'image/png',
                base64Data: b64,
              };
              seenHashes.set(b64, asset);
              assets.push(asset);
            }
            out.push(`![${cap}](${asset.fileName})`);
            i = closeIndex + 1;
            continue;
          }
        }
        out.push(line, ...blockLines, lines[closeIndex]);
        i = closeIndex + 1;
        continue;
      }
    }
    out.push(line);
    i += 1;
  }

  return out.join('\n');
}

function buildTitlePageHtml(metadata: BookMetadata): string {
  const esc = (s: string) => escapeXmlText(s);
  const parts: string[] = ['<div class="sm-titlepage">'];
  parts.push(`<h1 class="sm-book-title">${esc(metadata.title)}</h1>`);
  if (metadata.subtitle.trim().length > 0) {
    parts.push(`<p class="sm-book-subtitle">${esc(metadata.subtitle)}</p>`);
  }
  if (metadata.authors.length > 0) {
    parts.push(`<p class="sm-book-authors">${esc(metadata.authors.join(', '))}</p>`);
  }
  const metaLines: string[] = [];
  if (metadata.publisher.trim().length > 0) {
    metaLines.push(esc(metadata.publisher));
  }
  if (metadata.date.trim().length > 0) {
    metaLines.push(esc(metadata.date));
  }
  if (metadata.rights.trim().length > 0) {
    metaLines.push(esc(metadata.rights));
  }
  if (metaLines.length > 0) {
    parts.push(`<p class="sm-book-meta">${metaLines.join('<br/>')}</p>`);
  }
  parts.push('</div>');
  return parts.join('\n');
}

function buildSeparatorMarkdown(layout: SectionLayout): string {
  switch (layout.separatorBefore) {
    case 'ornamental-break':
      return '\n\n<p class="msm-ornamental-break">* * *</p>\n\n';
    case 'custom':
      return `\n\n<p class="msm-ornamental-break">${escapeXmlText(layout.customSeparator ?? '* * *')}</p>\n\n`;
    case 'empty-line':
      return '\n\n';
    case 'page-break':
    default:
      return '\n\n';
  }
}

interface CompiledUnit {
  id: string;
  fileName: string;
  title: string;
  level: number;
  markdown: string;
  sourcePaths: string[];
  epubType?: string;
}

function renderNestedTocHtml(items: EpubNavItem[]): string {
  if (items.length === 0) {
    return '';
  }
  return items
    .map(item => {
      const targetHref = item.href.startsWith('#') ? item.href : `#${item.id}`;
      const childrenHtml = item.children.length > 0
        ? `<ul>${renderNestedTocHtml(item.children)}</ul>`
        : '';
      return `<li><a href="${escapeXmlAttr(targetHref)}">${escapeXmlText(item.title)}</a>${childrenHtml}</li>`;
    })
    .join('\n');
}

function buildStandaloneHtmlDocument(
  profile: CompileProfile,
  css: string,
  navItems: EpubNavItem[],
  sections: EpubSectionPayload[],
  assets: CompileAssetPayload[],
  cover: CompileAssetPayload | null,
): string {
  const assetByName = new Map<string, string>();
  for (const asset of assets) {
    assetByName.set(asset.fileName, `data:${asset.mimeType};base64,${asset.base64Data}`);
  }
  const replaceImages = (html: string) => html.replace(/src="([^"]+)"/g, (full, src: string) => {
    const dataUri = assetByName.get(src);
    return dataUri !== undefined ? `src="${dataUri}"` : full;
  });

  const tocHtml = renderNestedTocHtml(navItems);

  const bodyParts: string[] = [];
  if (profile.options.includeCoverPage && cover !== null) {
    bodyParts.push(
      `<section class="sm-cover"><img src="data:${escapeXmlAttr(cover.mimeType)};base64,${cover.base64Data}" alt="${escapeXmlAttr(profile.metadata.title)}" /></section>`,
    );
  }
  if (profile.options.includeTitlePage) {
    bodyParts.push(`<section class="sm-compile-unit">${buildTitlePageHtml(profile.metadata)}</section>`);
  }
  for (const sec of sections) {
    bodyParts.push(
      `<section class="sm-compile-unit" id="${escapeXmlAttr(sec.id)}">\n${replaceImages(sec.xhtmlBody)}\n</section>`,
    );
  }

  return `<!DOCTYPE html>
<html lang="${escapeXmlAttr(profile.metadata.language || 'ko')}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeXmlText(profile.metadata.title)}</title>
  <style>
${css}
:root { color-scheme: light dark; }
.sm-shell { display: flex; min-height: 100vh; }
.sm-toc-sidebar {
  width: 260px; flex-shrink: 0; padding: 1.2em; border-right: 1px solid rgba(128,128,128,0.22);
  position: sticky; top: 0; height: 100vh; overflow-y: auto; box-sizing: border-box;
}
.sm-toc-sidebar h2 { margin-top: 0; font-size: 1em; text-transform: uppercase; letter-spacing: 0.04em; opacity: 0.72; }
.sm-toc-sidebar ul { list-style: none; padding: 0; margin: 0; }
.sm-toc-sidebar li { margin: 0.35em 0; }
.sm-toc-sidebar a { color: inherit; text-decoration: none; font-size: 0.92em; opacity: 0.85; }
.sm-toc-sidebar a:hover { opacity: 1; text-decoration: underline; }
.sm-content { flex: 1; max-width: 780px; margin: 0 auto; padding: 2em 2.4em; }
.sm-compile-unit { margin-bottom: 3em; }
@media (max-width: 820px) {
  .sm-shell { display: block; }
  .sm-toc-sidebar { position: static; width: auto; height: auto; border-right: none; border-bottom: 1px solid rgba(128,128,128,0.22); }
  .sm-content { padding: 1.2em; }
}
  </style>
</head>
<body>
  <div class="sm-shell">
    ${profile.options.includeTocPage && tocHtml.length > 0 ? `<nav class="sm-toc-sidebar"><h2>Contents</h2><ul>${tocHtml}</ul></nav>` : ''}
    <main class="sm-content">
      ${bodyParts.join('\n')}
    </main>
  </div>
</body>
</html>`;
}

function buildPrintablePdfHtml(
  profile: CompileProfile,
  css: string,
  navItems: EpubNavItem[],
  sections: EpubSectionPayload[],
  assets: CompileAssetPayload[],
  cover: CompileAssetPayload | null,
): string {
  const assetByName = new Map<string, string>();
  for (const asset of assets) {
    assetByName.set(asset.fileName, `data:${asset.mimeType};base64,${asset.base64Data}`);
  }
  const replaceImages = (html: string) => html.replace(/src="([^"]+)"/g, (full, src: string) => {
    const dataUri = assetByName.get(src);
    return dataUri !== undefined ? `src="${dataUri}"` : full;
  });

  const pdfOpts = profile.options.pdf;
  const basePageSizeCss = pdfOpts.pageSize === '6x9' ? '6in 9in' : pdfOpts.pageSize;
  const pageSizeCss = pdfOpts.orientation === 'landscape'
    ? `${basePageSizeCss} landscape`
    : basePageSizeCss;
  const tocItemsHtml = renderNestedTocHtml(navItems);

  const parts: string[] = [];
  const pushSection = (contentHtml: string) => {
    const breakClass = parts.length > 0 ? 'msm-page-break ' : '';
    parts.push(`<section class="${breakClass}sm-pdf-section">${contentHtml}</section>`);
  };
  if (profile.options.includeCoverPage && cover !== null) {
    parts.push(
      `<section class="sm-cover sm-pdf-cover"><img src="data:${escapeXmlAttr(cover.mimeType)};base64,${cover.base64Data}" alt="${escapeXmlAttr(profile.metadata.title)}" /></section>`,
    );
  }
  if (profile.options.includeTitlePage) {
    pushSection(buildTitlePageHtml(profile.metadata));
  }
  if (profile.options.includeTocPage && tocItemsHtml.length > 0) {
    const breakClass = parts.length > 0 ? 'msm-page-break ' : '';
    parts.push(
      `<nav class="${breakClass}sm-pdf-toc"><h1>${escapeXmlText(profile.metadata.language.startsWith('ko') ? '목차' : 'Contents')}</h1><ul>${tocItemsHtml}</ul></nav>`,
    );
  }
  for (const sec of sections) {
    const breakClass = parts.length > 0 ? 'msm-page-break ' : '';
    parts.push(
      `<section class="${breakClass}sm-pdf-section" id="${escapeXmlAttr(sec.id)}">\n${replaceImages(sec.xhtmlBody)}\n</section>`,
    );
  }

  return `<!DOCTYPE html>
<html lang="${escapeXmlAttr(profile.metadata.language || 'ko')}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeXmlText(profile.metadata.title)}</title>
  <style>
@page {
  size: ${pageSizeCss};
  margin: ${pdfOpts.marginMm.top}mm ${pdfOpts.marginMm.right}mm ${pdfOpts.marginMm.bottom}mm ${pdfOpts.marginMm.left}mm;
}
${css}
html, body { margin: 0; padding: 0; width: 100%; max-width: none; box-sizing: border-box; height: auto !important; overflow: visible !important; background: #ffffff; color: #111827; }
pre, table, img, svg { max-width: 100%; box-sizing: border-box; }
.sm-pdf-cover {
  page-break-after: always;
  break-after: page;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 85%;
  padding: 12mm 0;
}
.sm-pdf-cover img {
  max-width: 100%;
  max-height: 82vh;
  width: auto;
  height: auto;
  object-fit: contain;
}
.sm-pdf-section {
  display: block;
}
.sm-pdf-toc ul { list-style: none; padding: 0; }
.sm-pdf-toc ul ul { padding-left: 1.2em; margin-top: 0.25em; }
.sm-pdf-toc li { margin: 0.4em 0; border-bottom: 1px dotted rgba(128,128,128,0.35); padding-bottom: 0.2em; }
.sm-pdf-toc a { color: inherit; text-decoration: none; }
  </style>
</head>
<body>
${parts.join('\n')}
</body>
</html>`;
}

/**
 * Renders the active editor document into clean, anchor-free printable HTML for single-document
 * PDF export (used by Apple `ExportPdfSheetView` so Edit, Hybrid, Preview, and Split all work).
 */
export async function buildActiveDocumentPrintHtml(
  options: { pageSize?: string; orientation?: string; language?: string } = {},
): Promise<{ html: string; title: string; suggestedFileName: string }> {
  const docPath = getDocumentPath();
  const title = docPath !== null && docPath.trim().length > 0
    ? stemName(docPath.replace(/\\/g, '/'))
    : 'Untitled';
  const rawMd = getEditorText();
  const { body } = extractFrontmatter(rawMd);
  const engine: MarkdownRendererEngine = getActiveMarkdownRenderer();
  const rawHtml = engine.renderAsync !== undefined
    ? await engine.renderAsync(body)
    : engine.render(body);
  const { xhtml } = htmlToStrictXhtml(rawHtml, { epubVersion: '3', sectionId: 'doc' });
  const css = buildCompileCss('technical', { language: options.language ?? 'ko' });
  const sizeKey = (options.pageSize ?? 'A4').toUpperCase();
  const pageBase = sizeKey === 'LETTER' ? 'Letter' : sizeKey === 'A5' ? 'A5' : sizeKey === '6X9' ? '6in 9in' : 'A4';
  const pageSizeCss = options.orientation === 'landscape' ? `${pageBase} landscape` : pageBase;
  const html = `<!DOCTYPE html>
<html lang="${escapeXmlAttr(options.language ?? 'ko')}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeXmlText(title)}</title>
  <style>
@page { size: ${pageSizeCss}; margin: 14mm 12mm 14mm 12mm; }
${css}
html, body { margin: 0; padding: 0; width: 100%; max-width: none; box-sizing: border-box; height: auto !important; overflow: visible !important; background: #ffffff; color: #111827; }
pre, table, img, svg { max-width: 100%; box-sizing: border-box; }
  </style>
</head>
<body>
${xhtml}
</body>
</html>`;
  return {
    html,
    title,
    suggestedFileName: sanitizeOutputFileName(title, 'pdf'),
  };
}

function buildYamlHeader(metadata: BookMetadata): string {
  const lines = ['---'];
  lines.push(`title: "${metadata.title.replace(/"/g, '\\"')}"`);
  if (metadata.subtitle.trim().length > 0) {
    lines.push(`subtitle: "${metadata.subtitle.replace(/"/g, '\\"')}"`);
  }
  if (metadata.authors.length > 0) {
    lines.push(`author: [${metadata.authors.map(a => `"${a.replace(/"/g, '\\"')}"`).join(', ')}]`);
  }
  if (metadata.language.trim().length > 0) {
    lines.push(`lang: "${metadata.language.replace(/"/g, '\\"')}"`);
  }
  if (metadata.date.trim().length > 0) {
    lines.push(`date: "${metadata.date.replace(/"/g, '\\"')}"`);
  }
  if (metadata.publisher.trim().length > 0) {
    lines.push(`publisher: "${metadata.publisher.replace(/"/g, '\\"')}"`);
  }
  if (metadata.rights.trim().length > 0) {
    lines.push(`rights: "${metadata.rights.replace(/"/g, '\\"')}"`);
  }
  lines.push('---', '');
  return lines.join('\n');
}

function extToMime(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'image/png';
}

export async function runCompilePipeline(
  profile: CompileProfile,
  options: CompilePipelineOptions,
): Promise<CompileResult> {
  const emit = (stage: CompileProgressEvent['stage'], percent: number, message: string) => {
    options.onProgress?.({ stage, percent, message });
  };
  const inv = getInvoke(options.invokeOverride);
  if (inv === undefined) {
    return {
      ok: false,
      warnings: ['Native compile host is not available in this environment.'],
    };
  }

  const warnings: string[] = [];
  emit('collect', 10, 'Reading manuscript sources…');

  const allItems: { item: CompileItem; group: CompileGroup }[] = [];
  for (const group of ['frontMatter', 'body', 'backMatter'] as CompileGroup[]) {
    for (const item of profile[group]) {
      if (item.include) {
        allItems.push({ item, group });
      }
    }
  }
  if (allItems.length === 0) {
    return { ok: false, warnings: ['No files are selected for compilation.'] };
  }

  const sourceMap = new Map<string, string>();
  const uniquePaths = [...new Set(allItems.map(entry => normalizeRelPosix(entry.item.path)))];
  if (options.folderPath !== null && options.folderPath.trim().length > 0) {
    try {
      const resp = (await inv('compile_read_sources', {
        folder: options.folderPath,
        paths: uniquePaths,
      })) as { files?: Record<string, string>; missing?: string[] };
      if (resp.files !== undefined) {
        for (const [k, v] of Object.entries(resp.files)) {
          sourceMap.set(normalizeRelPosix(k), v);
        }
      }
      if (Array.isArray(resp.missing)) {
        for (const missingPath of resp.missing) {
          warnings.push(`Missing source file: ${missingPath}`);
        }
      }
    } catch (error) {
      warnings.push(`Source read warning: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // Overlay live unsaved editor buffers from open tabs so edits compile immediately.
  const folderPrefix = options.folderPath !== null
    ? `${options.folderPath.replace(/\\/g, '/').replace(/\/$/, '')}/`
    : null;
  const openTabs = getOpenTabTextMap();
  for (const [absPath, text] of openTabs.entries()) {
    const normAbs = absPath.replace(/\\/g, '/');
    if (folderPrefix !== null && normAbs.startsWith(folderPrefix)) {
      sourceMap.set(normalizeRelPosix(normAbs.slice(folderPrefix.length)), text);
    } else {
      const matched = uniquePaths.find(p => p === baseName(normAbs));
      if (matched !== undefined) {
        sourceMap.set(matched, text);
      }
    }
  }
  if (sourceMap.size === 0 && uniquePaths.length === 1) {
    const currentPath = getDocumentPath();
    if (currentPath !== null) {
      sourceMap.set(uniquePaths[0], getEditorText());
    }
  }

  emit('transform', 30, 'Transforming sections & resolving links…');

  const units: CompiledUnit[] = [];
  const noteToHref = new Map<string, string>();
  let partIdx = 0;
  let chapterIdx = 0;
  let appendixIdx = 0;
  let sectionSeq = 0;

  // First pass: assign output unit IDs/filenames so cross-chapter wikilinks resolve accurately.
  const preparedItems = allItems.map(({ item, group }) => {
    const normPath = normalizeRelPosix(item.path);
    const raw = sourceMap.get(normPath) ?? '';
    const { frontmatter, body } = extractFrontmatter(raw);
    const secType = resolveSectionType(item, group, frontmatter);
    const layout = getEffectiveSectionLayout(profile, secType);
    const startsNewFile = item.pageBreakBefore === 'always'
      || (item.pageBreakBefore === 'auto' && layout.newSpineFile);
    return { item, group, normPath, frontmatter, body, secType, layout, startsNewFile };
  });

  for (const p of preparedItems) {
    if (units.length === 0 || p.startsNewFile) {
      sectionSeq += 1;
      const id = `sec-${String(sectionSeq).padStart(3, '0')}`;
      const fileName = `${id}.xhtml`;
      const unit: CompiledUnit = {
        id,
        fileName,
        title: '',
        level: p.secType === 'section' ? 2 : 1,
        markdown: '',
        sourcePaths: [],
        epubType: p.secType === 'front-matter' ? 'frontmatter' : p.secType === 'appendix' ? 'appendix' : p.secType === 'colophon' ? 'colophon' : p.secType === 'back-matter' ? 'backmatter' : 'bodymatter',
      };
      units.push(unit);
    }
    const targetUnit = units[units.length - 1];
    targetUnit.sourcePaths.push(p.normPath);
    const slugFull = p.normPath.replace(/\.md$/i, '').toLowerCase();
    noteToHref.set(slugFull, targetUnit.fileName);
    noteToHref.set(stemName(slugFull), targetUnit.fileName);
  }

  // Second pass: apply numbering, heading shifts, embeds, wikilinks, and artifact stripping.
  let activeUnitIdx = -1;
  const seenUnitStart = new Set<string>();
  const isEpub = profile.format === 'epub' || profile.format === 'epub2' || profile.format === 'kepub';
  const isKepub = profile.format === 'kepub';
  const epubVersion: '3' | '2' = profile.format === 'epub2' ? '2' : '3';
  const linkMode: 'epub' | 'single-page' = isEpub ? 'epub' : 'single-page';

  for (const p of preparedItems) {
    const targetUnit = units.find(u => u.sourcePaths.includes(p.normPath));
    if (targetUnit === undefined) {
      continue;
    }
    const isUnitFirst = !seenUnitStart.has(targetUnit.id);
    seenUnitStart.add(targetUnit.id);
    if (isUnitFirst) {
      activeUnitIdx += 1;
    }

    let md = profile.options.stripFrontmatter ? p.body : (sourceMap.get(p.normPath) ?? p.body);
    if (profile.options.expandEmbeds) {
      md = expandCompileEmbeds(md, sourceMap);
    }
    md = stripCompileArtifacts(md, profile.options);
    md = applyCompileReplacements(md, profile.options.replacements);

    const rawTitle = resolveItemTitle(p.item, p.layout, p.frontmatter, md);
    let finalTitle = rawTitle;
    if (p.secType === 'part') {
      partIdx += 1;
      finalTitle = formatNumberingPattern(p.layout.numberingPattern, partIdx, rawTitle);
    } else if (p.secType === 'chapter') {
      chapterIdx += 1;
      finalTitle = formatNumberingPattern(p.layout.numberingPattern, chapterIdx, rawTitle);
    } else if (p.secType === 'appendix') {
      appendixIdx += 1;
      finalTitle = formatNumberingPattern(p.layout.numberingPattern, appendixIdx, rawTitle);
    } else if (p.secType === 'section') {
      finalTitle = formatNumberingPattern(p.layout.numberingPattern, activeUnitIdx + 1, rawTitle);
    }

    if (p.layout.headingSource !== 'none' && finalTitle.length > 0) {
      md = stripFirstH1(md);
    }
    md = shiftMarkdownHeadings(md, p.layout.headingShift);

    if (p.layout.headingSource !== 'none' && finalTitle.length > 0) {
      const headingHashes = p.secType === 'section' ? '##' : '#';
      md = `${headingHashes} ${finalTitle}\n\n${md}`;
    }

    if (profile.options.resolveWikilinks) {
      const resolved = resolveCrossChapterWikilinks(md, noteToHref, linkMode);
      md = resolved.markdown;
      for (const miss of resolved.unresolved) {
        warnings.push(`Unresolved wikilink [[${miss}]] in ${p.normPath}`);
      }
    }
    md = transformRubySyntax(md);

    if (isUnitFirst) {
      targetUnit.title = finalTitle.length > 0 ? finalTitle : stemName(p.normPath);
      targetUnit.markdown = md;
    } else {
      targetUnit.markdown += `${buildSeparatorMarkdown(p.layout)}${md}`;
    }
  }

  // Optional single-file heading split (e.g., H1 or H2 splits one long document into multiple Spine chapters).
  const splitLevel = profile.options.splitLevel ?? 0;
  if (splitLevel === 1 || splitLevel === 2) {
    const expandedUnits: CompiledUnit[] = [];
    let splitSeq = 0;
    for (const unit of units) {
      const parts = splitMarkdownByHeadingLevel(unit.markdown, splitLevel);
      if (parts.length <= 1) {
        splitSeq += 1;
        const id = `sec-${String(splitSeq).padStart(3, '0')}`;
        expandedUnits.push({ ...unit, id, fileName: `${id}.xhtml` });
      } else {
        for (const part of parts) {
          splitSeq += 1;
          const id = `sec-${String(splitSeq).padStart(3, '0')}`;
          expandedUnits.push({
            id,
            fileName: `${id}.xhtml`,
            title: part.title.length > 0 ? part.title : unit.title,
            level: part.level,
            markdown: part.markdown,
            sourcePaths: [...unit.sourcePaths],
            epubType: unit.epubType,
          });
        }
      }
    }
    units.length = 0;
    units.push(...expandedUnits);
  }

  emit('assets', 50, 'Collecting images & diagrams…');

  const assets: CompileAssetPayload[] = [];
  const seenAssetData = new Map<string, CompileAssetPayload>();
  let coverAsset: CompileAssetPayload | null = options.coverOverride ?? null;
  const rasterize = options.rasterizeDiagramOverride ?? defaultRasterizeDiagram;
  const renderSvg = options.renderDiagramSvgOverride ?? defaultRenderDiagramSvg;

  // Render diagrams (SVG vector or PNG raster) across compiled units.
  for (const unit of units) {
    unit.markdown = await preprocessDiagrams(
      unit.markdown,
      assets,
      seenAssetData,
      rasterize,
      profile.options.diagramFormat,
      renderSvg,
    );
  }

  // Gather referenced local image paths and optional cover image.
  const localImgRelPaths = new Set<string>();
  const coverRel = profile.metadata.coverImage !== null && profile.metadata.coverImage.trim().length > 0
    ? normalizeRelPosix(profile.metadata.coverImage)
    : null;
  if (coverAsset === null && coverRel !== null) {
    localImgRelPaths.add(coverRel);
  }
  const unitImageMap = new Map<string, string>();
  for (const unit of units) {
    const baseSource = unit.sourcePaths[0] ?? '';
    const imgRegex = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    let m = imgRegex.exec(unit.markdown);
    while (m !== null) {
      const rawTarget = m[1].replace(/^<|>$/g, '');
      if (
        !/^(?:https?:|data:|supermark-asset:|asset:|images\/diagram-)/i.test(rawTarget)
      ) {
        const resolved = resolveRelativePosix(baseSource, rawTarget);
        localImgRelPaths.add(resolved);
        unitImageMap.set(`${unit.id}::${rawTarget}`, resolved);
      }
      m = imgRegex.exec(unit.markdown);
    }
  }

  const assetPathByRel = new Map<string, CompileAssetPayload>();
  if (
    options.folderPath !== null
    && options.folderPath.trim().length > 0
    && localImgRelPaths.size > 0
  ) {
    try {
      const resp = (await inv('compile_read_asset_bytes', {
        folder: options.folderPath,
        paths: [...localImgRelPaths],
        optimize: {
          enabled: profile.options.optimizeImages !== false,
          maxDimensionPx: profile.options.imageMaxDimension ?? 1600,
          jpegQuality: profile.options.imageQuality ?? 0.85,
          convertOpaquePngToJpeg: true,
          coverPath: coverRel,
        },
      })) as {
        assets?: Record<string, { mime: string; base64: string; ext?: string }>;
        missing?: string[];
      };
      if (resp.assets !== undefined) {
        for (const [relPath, entry] of Object.entries(resp.assets)) {
          const normRel = normalizeRelPosix(relPath);
          const existing = seenAssetData.get(entry.base64);
          if (existing !== undefined) {
            assetPathByRel.set(normRel, existing);
            if (coverRel !== null && normRel === coverRel) {
              coverAsset = { ...existing, isCover: true };
            }
            continue;
          }
          const rawExt = (typeof entry.ext === 'string' && entry.ext.length > 0)
            ? entry.ext.toLowerCase()
            : (normRel.split('.').pop()?.toLowerCase() ?? '');
          const ext = rawExt.length > 0 ? rawExt : 'png';
          const isCover = coverRel !== null && normRel === coverRel;
          const id = isCover ? 'cover-image' : `img-${String(assets.length + 1).padStart(3, '0')}`;
          const fileName = isCover ? `images/cover.${ext}` : `images/${id}.${ext}`;
          const asset: CompileAssetPayload = {
            id,
            fileName,
            mimeType: entry.mime || extToMime(normRel),
            base64Data: entry.base64,
            isCover,
          };
          seenAssetData.set(entry.base64, asset);
          if (isCover) {
            coverAsset = asset;
          } else {
            assets.push(asset);
          }
          assetPathByRel.set(normRel, asset);
        }
      }
      if (Array.isArray(resp.missing)) {
        for (const miss of resp.missing) {
          warnings.push(`Missing asset: ${miss}`);
        }
      }
    } catch (error) {
      warnings.push(`Asset read warning: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // Rewrite local image URLs inside each unit to packaged relative names.
  for (const unit of units) {
    unit.markdown = unit.markdown.replace(/(!\[[^\]]*\]\()([^)\s]+)((?:\s+"[^"]*")?\))/g, (full, pre: string, rawTarget: string, post: string) => {
      const resolved = unitImageMap.get(`${unit.id}::${rawTarget}`);
      if (resolved === undefined) {
        return full;
      }
      const asset = assetPathByRel.get(resolved);
      if (asset === undefined) {
        return full;
      }
      return `${pre}${asset.fileName}${post}`;
    });
  }

  // Load optional custom CSS.
  let customCss = '';
  if (
    options.folderPath !== null
    && typeof profile.options.customCssPath === 'string'
    && profile.options.customCssPath.trim().length > 0
  ) {
    try {
      const cssResp = (await inv('compile_read_sources', {
        folder: options.folderPath,
        paths: [normalizeRelPosix(profile.options.customCssPath)],
      })) as { files?: Record<string, string> };
      const key = normalizeRelPosix(profile.options.customCssPath);
      customCss = cssResp.files?.[key] ?? '';
    } catch {
      warnings.push(`Could not load custom CSS: ${profile.options.customCssPath}`);
    }
  }

  const suggestedFileName = profile.outputFileName.trim().length > 0
    ? profile.outputFileName.trim()
    : sanitizeOutputFileName(profile.metadata.title, profile.format);

  // Merged Markdown and Pandoc formats skip XHTML conversion.
  if (profile.format === 'markdown') {
    emit('package', 85, 'Packaging merged Markdown…');
    const mergedMd = `${buildYamlHeader(profile.metadata)}${units.map(u => u.markdown).join('\n\n---\n\n')}`;
    const res = (await inv('compile_package_markdown', {
      markdown: mergedMd,
      suggestedFileName,
    })) as { ok?: boolean; outputPath?: string; byteSize?: number; cancelled?: boolean };
    emit('done', 100, res.cancelled === true ? 'Cancelled' : 'Compile complete');
    return {
      ok: res.ok === true,
      outputPath: res.outputPath,
      byteSize: res.byteSize,
      cancelled: res.cancelled,
      warnings,
    };
  }

  if (profile.format === 'docx' || profile.format === 'hwpx') {
    emit('package', 85, `Packaging ${profile.format.toUpperCase()} via Pandoc…`);
    const calloutNormalized = units
      .map(u => u.markdown.split('\n').map(normalizeCalloutLineForPandoc).join('\n'))
      .join('\n\n\\newpage\n\n');
    const mergedMd = `${buildYamlHeader(profile.metadata)}${calloutNormalized}`;
    const pandocAssets = [
      ...assets.map(a => ({ relativePath: a.fileName, base64Data: a.base64Data })),
      ...(coverAsset !== null ? [{ relativePath: coverAsset.fileName, base64Data: coverAsset.base64Data }] : []),
    ];
    const res = (await inv('compile_package_pandoc', {
      format: profile.format,
      markdown: mergedMd,
      metadata: profile.metadata,
      assets: pandocAssets,
      suggestedFileName,
    })) as { ok?: boolean; outputPath?: string; cancelled?: boolean; error?: string };
    if (typeof res.error === 'string' && res.error.length > 0) {
      warnings.push(res.error);
    }
    emit('done', 100, res.ok === true ? 'Compile complete' : 'Compile finished with errors');
    return {
      ok: res.ok === true,
      outputPath: res.outputPath,
      cancelled: res.cancelled,
      warnings,
    };
  }

  emit('render', 68, 'Rendering chapters to XHTML5…');

  const engine: MarkdownRendererEngine = getActiveMarkdownRenderer();
  const renderHtml: (md: string) => Promise<string> = options.renderHtmlOverride
    ?? (async (md: string): Promise<string> => (
      engine.renderAsync !== undefined
        ? engine.renderAsync(md)
        : engine.render(md)
    ));
  const sections: EpubSectionPayload[] = [];
  const navItems: EpubNavItem[] = [];
  const usedIds = new Set<string>();
  const hrefMode: 'epub' | 'single-page' = isEpub ? 'epub' : 'single-page';

  const activeRevision = profile.options.showRevisionMarks === true
    ? (() => {
      const st = getCachedAuthoringState();
      if (st.activeRevisionSetId === null) {
        return null;
      }
      return st.revisionSets.find(r => r.id === st.activeRevisionSetId) ?? null;
    })()
    : null;

  // Load optional embedded fonts when enabled for EPUB outputs.
  const fontAssets: CompileAssetPayload[] = [];
  let fontFaceCss = '';
  if (isEpub && profile.options.embedFonts) {
    let fontCandidates = (profile.options.fontPaths ?? []).map(normalizeRelPosix).filter(Boolean);
    if (fontCandidates.length === 0 && options.folderPath !== null && options.folderPath.trim().length > 0) {
      try {
        const idxEntries = (await inv('workspace_file_index', {
          folder: options.folderPath,
          limit: 2000,
        })) as { relativePath?: string; relative_path?: string }[];
        if (Array.isArray(idxEntries)) {
          fontCandidates = idxEntries
            .map(e => normalizeRelPosix(e.relativePath ?? e.relative_path ?? ''))
            .filter(p => /\.(woff2|woff|ttf|otf)$/i.test(p) && (/^fonts\//i.test(p) || !p.includes('/')));
        }
      } catch {
        // Ignore font discovery errors.
      }
    }
    if (fontCandidates.length > 0 && options.folderPath !== null && options.folderPath.trim().length > 0) {
      try {
        const fontResp = (await inv('compile_read_asset_bytes', {
          folder: options.folderPath,
          paths: fontCandidates,
        })) as { assets?: Record<string, { mime: string; base64: string }> };
        if (fontResp.assets !== undefined) {
          const rules: string[] = [];
          let primaryFamily: string | null = null;
          let fontSeq = 0;
          for (const [relPath, entry] of Object.entries(fontResp.assets)) {
            fontSeq += 1;
            const rawName = baseName(relPath).replace(/[^A-Za-z0-9._-]/g, '-');
            const stem = rawName.replace(/\.(woff2|woff|ttf|otf)$/i, '');
            const ext = rawName.split('.').pop()?.toLowerCase() ?? 'woff2';
            const format = ext === 'woff2' ? 'woff2' : ext === 'woff' ? 'woff' : ext === 'otf' ? 'opentype' : 'truetype';
            const lowerStem = stem.toLowerCase();
            const isBold = /(bold|semibold|700|600)/.test(lowerStem);
            const isItalic = /(italic|oblique)/.test(lowerStem);
            const family = stem.replace(/[-_ ]?(regular|bold|italic|oblique|medium|light|semibold|\d{3})/gi, '').replace(/[-_]+/g, ' ').trim() || 'EmbeddedBookFont';
            if (primaryFamily === null) {
              primaryFamily = family;
            }
            const id = `font-${String(fontSeq).padStart(2, '0')}`;
            const fileName = `fonts/${rawName}`;
            const mimeType = entry.mime || (ext === 'woff2' ? 'font/woff2' : ext === 'woff' ? 'font/woff' : ext === 'otf' ? 'font/otf' : 'font/ttf');
            fontAssets.push({ id, fileName, mimeType, base64Data: entry.base64 });
            rules.push(
              `@font-face {\n  font-family: "${family}";\n  src: url("../${fileName}") format("${format}");\n  font-weight: ${isBold ? '700' : '400'};\n  font-style: ${isItalic ? 'italic' : 'normal'};\n}`,
            );
          }
          if (rules.length > 0) {
            fontFaceCss = `${rules.join('\n')}\nbody { font-family: "${primaryFamily ?? 'EmbeddedBookFont'}", serif; }\n`;
          }
        }
      } catch {
        warnings.push('Could not load embedded font assets.');
      }
    }
  }

  // Load workspace citations for [@citekey] resolution when bibliography generation is enabled.
  if (profile.options.includeBibliography && options.folderPath !== null && options.folderPath.trim().length > 0) {
    try {
      const citResp = (await inv('workspace_citations', { folder: options.folderPath })) as { entries?: CitationEntry[] };
      if (Array.isArray(citResp.entries)) {
        setCitations(citResp.entries);
      }
    } catch {
      // Ignore missing citation index in workspaces without .bib files.
    }
  }

  const footnoteMode: FootnoteMode = profile.options.footnoteMode ?? 'popup';
  const collectedEndnotes: CollectedEndnote[] = [];
  const bibliographyMap = new Map<string, CollectedBibliographyItem>();
  const loiItems: EpubNavItem[] = [];
  const lotItems: EpubNavItem[] = [];
  const includeLoiLot = profile.options.includeLoiLot !== false;
  const isKo = profile.metadata.language.toLowerCase().startsWith('ko');

  const dedicationRaw = profile.options.dedicationText?.trim() ?? '';
  const epigraphRaw = profile.options.epigraphText?.trim() ?? '';
  if (dedicationRaw.length > 0 || epigraphRaw.length > 0) {
    const dedicationTitle = isKo ? '헌사' : 'Dedication';
    sections.push({
      id: 'dedication',
      fileName: 'dedication.xhtml',
      title: dedicationTitle,
      xhtmlBody: buildDedicationHtml(dedicationRaw, epigraphRaw, profile.options.epigraphAttribution),
      hasMathml: false,
      hasSvg: false,
      linear: true,
      epubType: 'dedication',
    });
  }

  for (const unit of units) {
    const rawHtml = await renderHtml(unit.markdown);
    const {
      xhtml,
      hasMathml,
      hasSvg,
      headings,
      endnotes,
      bibliographyItems,
      illustrations,
      tables,
    } = htmlToStrictXhtml(rawHtml, {
      epubVersion,
      sectionId: unit.id,
      sectionFileName: unit.fileName,
      footnoteMode,
      includeBibliography: profile.options.includeBibliography,
      hrefMode,
      usedIds,
    });
    if (endnotes.length > 0) {
      collectedEndnotes.push(...endnotes);
    }
    for (const bibItem of bibliographyItems) {
      if (!bibliographyMap.has(bibItem.id)) {
        bibliographyMap.set(bibItem.id, bibItem);
      }
    }
    if (includeLoiLot) {
      for (const fig of illustrations) {
        loiItems.push({ id: fig.id, title: fig.title, href: fig.href, level: 1, children: [] });
      }
      for (const tbl of tables) {
        lotItems.push({ id: tbl.id, title: tbl.title, href: tbl.href, level: 1, children: [] });
      }
    }
    let rawBody = isKepub ? instrumentXhtmlForKepub(xhtml) : xhtml;
    if (activeRevision !== null) {
      const baselineParts = unit.sourcePaths
        .map(sp => activeRevision.baselineByPath[sp] ?? '')
        .filter(s => s.length > 0);
      if (baselineParts.length > 0) {
        rawBody = markRevisionBlocksInHtml(rawBody, baselineParts.join('\n\n'), unit.markdown, activeRevision.color);
      }
    }
    const xhtmlBody = unit.epubType === 'colophon'
      ? `<div class="compile-colophon">${rawBody}</div>`
      : rawBody;
    sections.push({
      id: unit.id,
      fileName: unit.fileName,
      title: unit.title,
      xhtmlBody,
      hasMathml,
      hasSvg,
      linear: true,
      epubType: unit.epubType,
    });
    navItems.push(
      ...buildNestedNavItems(
        headings,
        unit.fileName,
        profile.options.tocDepth,
        unit.title,
        unit.id,
        hrefMode,
      ),
    );
  }

  if (footnoteMode === 'endnotes' && collectedEndnotes.length > 0) {
    const endnotesTitle = isKo ? '미주' : 'Endnotes';
    const endnotesBody = [
      '<section epub:type="endnotes" role="doc-endnotes" class="sm-epub-footnotes">',
      `  <h1 id="endnotes-title">${escapeXmlText(endnotesTitle)}</h1>`,
      ...collectedEndnotes.map(n => `  <aside id="${escapeXmlAttr(n.id)}" epub:type="endnote" role="doc-footnote" class="sm-epub-footnote">${n.html}</aside>`),
      '</section>',
    ].join('\n');
    sections.push({
      id: 'endnotes',
      fileName: 'endnotes.xhtml',
      title: endnotesTitle,
      xhtmlBody: endnotesBody,
      hasMathml: false,
      hasSvg: false,
      linear: true,
      epubType: 'endnotes',
    });
    navItems.push({
      id: 'endnotes-title',
      title: endnotesTitle,
      href: hrefMode === 'epub' ? 'endnotes.xhtml#endnotes-title' : '#endnotes-title',
      level: 1,
      children: [],
    });
  }

  if (profile.options.includeBibliography && bibliographyMap.size > 0) {
    const bibTitle = isKo ? '참고문헌' : 'Bibliography';
    const bibBody = [
      '<section epub:type="bibliography" role="doc-bibliography" class="sm-epub-bibliography">',
      `  <h1 id="bibliography-title">${escapeXmlText(bibTitle)}</h1>`,
      '  <ol>',
      ...Array.from(bibliographyMap.values()).map(item => `    <li id="${escapeXmlAttr(item.id)}">${item.html}</li>`),
      '  </ol>',
      '</section>',
    ].join('\n');
    sections.push({
      id: 'bibliography',
      fileName: 'bibliography.xhtml',
      title: bibTitle,
      xhtmlBody: bibBody,
      hasMathml: false,
      hasSvg: false,
      linear: true,
      epubType: 'bibliography',
    });
    navItems.push({
      id: 'bibliography-title',
      title: bibTitle,
      href: hrefMode === 'epub' ? 'bibliography.xhtml#bibliography-title' : '#bibliography-title',
      level: 1,
      children: [],
    });
  }

  if (profile.options.autoGenerateColophon === true && !sections.some(s => s.epubType === 'colophon')) {
    const colophonTitle = isKo ? '판권지' : 'Colophon';
    sections.push({
      id: 'colophon',
      fileName: 'colophon.xhtml',
      title: colophonTitle,
      xhtmlBody: buildColophonHtml(profile.metadata),
      hasMathml: false,
      hasSvg: false,
      linear: true,
      epubType: 'colophon',
    });
    navItems.push({
      id: 'colophon-title',
      title: colophonTitle,
      href: hrefMode === 'epub' ? 'colophon.xhtml#colophon-title' : '#colophon-title',
      level: 1,
      children: [],
    });
  }

  const baseCss = buildCompileCss(profile.stylePreset, {
    language: profile.metadata.language,
    customCss,
    chapterStyle: profile.options.chapterStyle,
    storeTarget: profile.options.storeTarget,
    writingMode: profile.options.writingMode,
  });
  const cssWithFonts = fontFaceCss.length > 0 ? `${fontFaceCss}\n${baseCss}` : baseCss;
  const css = isKepub ? `${cssWithFonts}${KEPUB_EXTRA_CSS}` : cssWithFonts;

  emit('package', 88, `Packaging ${profile.format.toUpperCase()}…`);

  if (isEpub) {
    const payload: EpubPackagePayload = {
      epubVersion,
      metadata: profile.metadata,
      css,
      cover: coverAsset,
      titlePageHtml: profile.options.includeTitlePage ? buildTitlePageHtml(profile.metadata) : null,
      tocTitle: isKo ? '목차' : 'Contents',
      includeCoverPage: profile.options.includeCoverPage && coverAsset !== null,
      includeTitlePage: profile.options.includeTitlePage,
      includeTocPage: profile.options.includeTocPage,
      navItems,
      sections,
      assets,
      fonts: fontAssets.length > 0 ? fontAssets : undefined,
      hasSpecifiedFonts: fontAssets.length > 0,
      storeTarget: profile.options.storeTarget,
      writingMode: profile.options.writingMode,
      loiItems: includeLoiLot && loiItems.length > 0 ? loiItems : undefined,
      lotItems: includeLoiLot && lotItems.length > 0 ? lotItems : undefined,
      loiTitle: isKo ? '그림 목록' : 'List of Illustrations',
      lotTitle: isKo ? '표 목록' : 'List of Tables',
      suggestedFileName,
    };
    const res = (await inv('compile_package_epub', { payload })) as {
      ok?: boolean;
      outputPath?: string;
      byteSize?: number;
      warnings?: string[];
      preflight?: EpubPreflightItem[];
      cancelled?: boolean;
    };
    const mergedWarnings = [...warnings, ...(Array.isArray(res.warnings) ? res.warnings : [])];
    const doneLabel = isKepub ? 'KEPUB' : `EPUB ${epubVersion}`;
    emit('done', 100, res.cancelled === true ? 'Cancelled' : `${doneLabel} compile complete`);
    return {
      ok: res.ok === true,
      outputPath: res.outputPath,
      byteSize: res.byteSize,
      cancelled: res.cancelled,
      warnings: mergedWarnings,
      preflight: Array.isArray(res.preflight) ? res.preflight : undefined,
    };
  }

  if (profile.format === 'fb2') {
    const xml = buildFb2Xml(profile, navItems, sections, assets, coverAsset);
    const res = (await inv('compile_package_fb2', {
      xml,
      suggestedFileName,
    })) as { ok?: boolean; outputPath?: string; byteSize?: number; cancelled?: boolean };
    emit('done', 100, res.cancelled === true ? 'Cancelled' : 'FB2 compile complete');
    return {
      ok: res.ok === true,
      outputPath: res.outputPath,
      byteSize: res.byteSize,
      cancelled: res.cancelled,
      warnings,
    };
  }

  if (profile.format === 'mobi') {
    const mobiBytes = buildMobiBytes(profile, navItems, sections, assets, coverAsset);
    const base64Data = uint8ArrayToBase64(mobiBytes);
    const res = (await inv('compile_package_mobi', {
      base64Data,
      suggestedFileName,
    })) as { ok?: boolean; outputPath?: string; byteSize?: number; cancelled?: boolean };
    emit('done', 100, res.cancelled === true ? 'Cancelled' : 'MOBI compile complete');
    return {
      ok: res.ok === true,
      outputPath: res.outputPath,
      byteSize: res.byteSize,
      cancelled: res.cancelled,
      warnings,
    };
  }

  if (profile.format === 'html') {
    const html = buildStandaloneHtmlDocument(profile, css, navItems, sections, assets, coverAsset);
    const res = (await inv('compile_package_html', {
      html,
      suggestedFileName,
    })) as { ok?: boolean; outputPath?: string; byteSize?: number; cancelled?: boolean };
    emit('done', 100, res.cancelled === true ? 'Cancelled' : 'HTML compile complete');
    return {
      ok: res.ok === true,
      outputPath: res.outputPath,
      byteSize: res.byteSize,
      cancelled: res.cancelled,
      warnings,
    };
  }

  // Printable multi-file PDF
  const pdfHtml = buildPrintablePdfHtml(profile, css, navItems, sections, assets, coverAsset);
  const res = (await inv('compile_package_pdf', {
    html: pdfHtml,
    pageOptions: {
      ...profile.options.pdf,
      bookTitle: profile.metadata.title,
      date: profile.metadata.date,
    },
    suggestedFileName,
  })) as { ok?: boolean; outputPath?: string; byteSize?: number; cancelled?: boolean };
  emit('done', 100, res.cancelled === true ? 'Cancelled' : 'PDF compile complete');
  return {
    ok: res.ok === true,
    outputPath: res.outputPath,
    byteSize: res.byteSize,
    cancelled: res.cancelled,
    warnings,
  };
}
