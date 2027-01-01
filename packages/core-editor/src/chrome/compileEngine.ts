import { getDocumentPath } from '../common/documentPath';
import { getEditorText } from '../core';
import { hydrateDiagrams, renderDiagramWithPlugin } from '../modules/markdown-renderer/plugins/registry';
import { superMarkdownEngine, type MarkdownRendererEngine } from '../modules/markdown-renderer';
import { getOpenTabTextMap } from './documentTabs';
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
  const transformed = markdown.replace(/(?<!!)\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/g, (full, rawNote: string, rawHeading?: string, rawAlias?: string) => {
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
    if (BOOLEAN_HTML_ATTRS.has(name) && rawVal === '') {
      attrs.push(`${name}="${name}"`);
    } else if (name === 'class' || name === 'id' || name === 'style' || name === 'href' || name === 'src' || name === 'alt' || name === 'title' || name === 'colspan' || name === 'rowspan' || name === 'scope' || name === 'lang' || name === 'dir' || name === 'type' || name === 'start' || name === 'value' || name === 'checked' || name === 'disabled' || name === 'xmlns' || name === 'viewbox' || name === 'width' || name === 'height' || name === 'fill' || name === 'stroke' || name === 'd' || name === 'cx' || name === 'cy' || name === 'r' || name === 'x' || name === 'y' || name === 'x1' || name === 'y1' || name === 'x2' || name === 'y2' || name === 'points' || name === 'transform' || name === 'display' || name === 'mathvariant' || name === 'accent' || name === 'stretchy' || name === 'fence' || name === 'separator' || name === 'lspace' || name === 'rspace' || name === 'encoding' || name.startsWith('data-') || name.startsWith('aria-') || name.startsWith('epub:')) {
      // Preserve camelCase SVG viewBox for strict XML/SVG renderers.
      const outName = name === 'viewbox' ? 'viewBox' : attr.name;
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
  options?: { epubVersion?: '3' | '2'; sectionId?: string; usedIds?: Set<string> },
): {
  xhtml: string;
  hasMathml: boolean;
  hasSvg: boolean;
  headings: ExtractedHeading[];
} {
  const epubVersion: '3' | '2' = options?.epubVersion === '2' ? '2' : '3';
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
    let finalId = baseId;
    let suffix = 2;
    while (usedIds.has(finalId)) {
      finalId = `${baseId}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(finalId);
    el.setAttribute('id', finalId);
    headings.push({ level, id: finalId, text });
  });

  const state = { hasMathml: false, hasSvg: false };
  let xhtml = '';
  for (let i = 0; i < doc.body.childNodes.length; i += 1) {
    xhtml += serializeXmlNode(doc.body.childNodes[i], state, epubVersion);
  }
  return { xhtml, hasMathml: state.hasMathml, hasSvg: state.hasSvg, headings };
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
export function buildCompileCss(
  preset: CompileStylePreset,
  options: { language?: string; customCss?: string } = {},
): string {
  const isKorean = (options.language ?? 'ko').toLowerCase().startsWith('ko');
  const wordBreakRule = isKorean ? 'word-break: keep-all; overflow-wrap: break-word;' : 'overflow-wrap: break-word;';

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
p { margin: 0 0 0.85em 0; }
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

  const custom = options.customCss?.trim() ?? '';
  return custom.length > 0 ? `${base}${presetCss}\n/* Custom CSS */\n${custom}\n` : `${base}${presetCss}`;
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

async function preprocessDiagrams(
  markdown: string,
  assets: CompileAssetPayload[],
  seenHashes: Map<string, CompileAssetPayload>,
  rasterize: (lang: string, code: string) => Promise<string | null>,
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
            const capMatch = /caption\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(info);
            const cap = capMatch?.[1] ?? capMatch?.[2] ?? `${lang} diagram`;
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
  const engine: MarkdownRendererEngine = superMarkdownEngine;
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

    if (isUnitFirst) {
      targetUnit.title = finalTitle.length > 0 ? finalTitle : stemName(p.normPath);
      targetUnit.markdown = md;
    } else {
      targetUnit.markdown += `${buildSeparatorMarkdown(p.layout)}${md}`;
    }
  }

  emit('assets', 50, 'Collecting images & diagrams…');

  const assets: CompileAssetPayload[] = [];
  const seenAssetData = new Map<string, CompileAssetPayload>();
  let coverAsset: CompileAssetPayload | null = options.coverOverride ?? null;
  const rasterize = options.rasterizeDiagramOverride ?? defaultRasterizeDiagram;

  // Rasterize diagrams across compiled units.
  for (const unit of units) {
    unit.markdown = await preprocessDiagrams(unit.markdown, assets, seenAssetData, rasterize);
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
      })) as {
        assets?: Record<string, { mime: string; base64: string }>;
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
          const rawExt = normRel.split('.').pop()?.toLowerCase() ?? '';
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

  const engine: MarkdownRendererEngine = superMarkdownEngine;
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

  for (const unit of units) {
    const rawHtml = await renderHtml(unit.markdown);
    const { xhtml, hasMathml, hasSvg, headings } = htmlToStrictXhtml(rawHtml, {
      epubVersion,
      sectionId: unit.id,
      usedIds,
    });
    const rawBody = isKepub ? instrumentXhtmlForKepub(xhtml) : xhtml;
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

  const baseCss = buildCompileCss(profile.stylePreset, {
    language: profile.metadata.language,
    customCss,
  });
  const css = isKepub ? `${baseCss}${KEPUB_EXTRA_CSS}` : baseCss;

  emit('package', 88, `Packaging ${profile.format.toUpperCase()}…`);

  if (isEpub) {
    const payload: EpubPackagePayload = {
      epubVersion,
      metadata: profile.metadata,
      css,
      cover: coverAsset,
      titlePageHtml: profile.options.includeTitlePage ? buildTitlePageHtml(profile.metadata) : null,
      tocTitle: profile.metadata.language.toLowerCase().startsWith('ko') ? '목차' : 'Contents',
      includeCoverPage: profile.options.includeCoverPage && coverAsset !== null,
      includeTitlePage: profile.options.includeTitlePage,
      includeTocPage: profile.options.includeTocPage,
      navItems,
      sections,
      assets,
      suggestedFileName,
    };
    const res = (await inv('compile_package_epub', { payload })) as {
      ok?: boolean;
      outputPath?: string;
      byteSize?: number;
      warnings?: string[];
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
