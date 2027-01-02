import { getDocumentPath } from '../common/documentPath';
import { getEditorText } from '../core';
import { getActiveMarkdownRenderer } from '../modules/markdown-renderer';
import {
  applyStoreTargetPreset,
  buildColophonHtml,
  buildCompileCss,
  buildDedicationHtml,
  buildTocPreview,
  cloneDefaultSectionLayouts,
  createDefaultCompileConfig,
  defaultProfileNameForFormat,
  extractFrontmatter,
  getEffectiveSectionLayout,
  htmlToStrictXhtml,
  isDefaultProfileName,
  normalizeRelPosix,
  runCompilePipeline,
  runEpubPreflight,
  sanitizeOutputFileName,
  splitMarkdownByHeadingLevel,
  STORE_TARGET_PRESETS,
  syncMetadataFromFrontmatter,
  syncProfileWithWorkspaceFiles,
  transformRubySyntax,
  type CompileAssetPayload,
  type CompileConfig,
  type CompileFormat,
  type CompileGroup,
  type CompileItem,
  type CompileProfile,
  type CompileResult,
  type CompileStylePreset,
  type EpubContributor,
  type FootnoteMode,
  type SectionType,
  type StoreTarget,
} from './compileEngine';
import {
  COVER_PRESETS,
  generateBookCoverSvg,
  rasterizeCoverSvgToAsset,
  type CoverPresetId,
} from './epubCoverStudio';
import {
  buildCompileFolderTree,
  collectFolderPaths,
  hasCompileSubfolders,
  selectOnlyCompileFolder,
  setAllCompileItemsIncluded,
  setCompileFolderIncluded,
  setCompileGroupIncluded,
  type CompileFileLeaf,
  type CompileFolderNode,
} from './compileTree';
import { getOpenTabTextMap } from './documentTabs';
import { getCurrentFolderPath } from './sidebar';
import { createButton, createElement, setupModalTitleBar } from './utils';
import { t } from './i18n';
import compileModalCss from './compileModal.css?inline';

const COMPILE_STYLE_ID = 'markedit-compile-modal-styles';

function ensureCompileModalStyles(): void {
  if (document.getElementById(COMPILE_STYLE_ID) !== null) {
    return;
  }
  const style = document.createElement('style');
  style.id = COMPILE_STYLE_ID;
  style.textContent = compileModalCss;
  (document.head as HTMLElement | null ?? document.documentElement).appendChild(style);
}

/** Margin presets (mm) matched to each paper size so changing paper rescales the layout. */
const PAPER_MARGINS_MM: Record<string, { top: number; right: number; bottom: number; left: number }> = {
  A4: { top: 20, right: 20, bottom: 20, left: 20 },
  Letter: { top: 20, right: 20, bottom: 20, left: 20 },
  A5: { top: 16, right: 14, bottom: 16, left: 14 },
  '6x9': { top: 16, right: 14, bottom: 16, left: 14 },
};

function applyPaperMargins(pdfOpts: CompileProfile['options']['pdf']): void {
  const preset = PAPER_MARGINS_MM[pdfOpts.pageSize];
  pdfOpts.marginMm = { ...preset };
}

interface CompileModalOptions {
  onClose: () => void;
  initialFolderPath?: string | null;
}

interface OutputTargetOption {
  value: string;
  label: string;
  format: CompileFormat;
  storeTarget?: StoreTarget;
  badge?: string;
}

const TARGET_GROUPS: { groupLabel: string; options: OutputTargetOption[] }[] = [
  {
    groupLabel: 'EPUB / E-Book Stores',
    options: [
      { value: 'epub:standard', label: 'EPUB 3 — Standard', format: 'epub', storeTarget: 'standard' },
      { value: 'epub:apple-books', label: 'EPUB 3 — Apple Books', format: 'epub', storeTarget: 'apple-books' },
      { value: 'epub:kdp', label: 'EPUB 3 — Amazon KDP', format: 'epub', storeTarget: 'kdp' },
      { value: 'kepub:kobo', label: 'KEPUB (Kobo)', format: 'kepub', storeTarget: 'kobo' },
      { value: 'epub:kr-store', label: 'EPUB 3 — Korean Stores (Ridi · Kyobo · Yes24)', format: 'epub', storeTarget: 'kr-store' },
      { value: 'epub2:legacy', label: 'EPUB 2 — Legacy E-Reader', format: 'epub2' },
    ],
  },
  {
    groupLabel: 'Other E-Book Formats',
    options: [
      { value: 'fb2', label: 'FB2 (FictionBook 2)', format: 'fb2' },
      { value: 'mobi', label: 'MOBI (Kindle)', format: 'mobi' },
    ],
  },
  {
    groupLabel: 'Print & Document',
    options: [
      { value: 'pdf', label: 'Export PDF', format: 'pdf' },
      { value: 'html', label: 'Standalone HTML', format: 'html' },
      { value: 'markdown', label: 'Merged Markdown (.md)', format: 'markdown' },
      { value: 'docx', label: 'Word (.docx)', format: 'docx', badge: 'Pandoc' },
      { value: 'hwpx', label: 'Hangul (.hwpx)', format: 'hwpx', badge: 'Pandoc' },
    ],
  },
];

function unifiedTargetValueForProfile(profile: CompileProfile): string {
  if (profile.format === 'kepub') {
    return 'kepub:kobo';
  }
  if (profile.format === 'epub2') {
    return 'epub2:legacy';
  }
  if (profile.format === 'epub') {
    const st = profile.options.storeTarget;
    if (st === 'apple-books' || st === 'kdp' || st === 'kr-store') {
      return `epub:${st}`;
    }
    return 'epub:standard';
  }
  return profile.format;
}

function badgeLabelForProfile(profile: CompileProfile): string {
  if (profile.format === 'epub') {
    switch (profile.options.storeTarget) {
      case 'apple-books': return 'APPLE';
      case 'kdp': return 'KDP';
      case 'kr-store': return 'KR';
      case 'kobo': return 'KEPUB';
      case 'standard':
      case undefined:
        return 'EPUB 3';
    }
  }
  if (profile.format === 'epub2') {
    return 'EPUB 2';
  }
  if (profile.format === 'kepub') {
    return 'KEPUB';
  }
  return profile.format.toUpperCase();
}

function isStorePresetCustomized(profile: CompileProfile): boolean {
  if (profile.format !== 'epub' && profile.format !== 'kepub') {
    return false;
  }
  const target: StoreTarget = profile.format === 'kepub'
    ? 'kobo'
    : (profile.options.storeTarget ?? 'standard');
  const preset = STORE_TARGET_PRESETS.find(p => p.id === target);
  if (preset === undefined) {
    return false;
  }
  const curOpt = profile.options;
  return curOpt.diagramFormat !== preset.diagramFormat
    || (curOpt.footnoteMode ?? 'popup') !== preset.footnoteMode
    || (curOpt.optimizeImages !== false) !== preset.optimizeImages
    || (curOpt.imageMaxDimension ?? 1600) !== preset.imageMaxDimension
    || Math.abs((curOpt.imageQuality ?? 0.85) - preset.imageQuality) > 0.02;
}

const PRESET_OPTIONS: { id: CompileStylePreset; label: string }[] = [
  { id: 'technical', label: 'Technical / SuperMark' },
  { id: 'novel', label: 'Novel / Literature' },
  { id: 'academic', label: 'Academic / Paper' },
  { id: 'minimal', label: 'Minimal (Reader-Native)' },
];

const SECTION_TYPE_OPTIONS: { id: SectionType; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'front-matter', label: 'Front Matter' },
  { id: 'part', label: 'Part' },
  { id: 'chapter', label: 'Chapter' },
  { id: 'scene', label: 'Scene' },
  { id: 'section', label: 'Section' },
  { id: 'appendix', label: 'Appendix' },
  { id: 'back-matter', label: 'Back Matter' },
  { id: 'colophon', label: 'Colophon' },
  { id: 'as-is', label: 'As-Is' },
];

function getInvoke(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  return (window as unknown as {
    __TAURI_INTERNALS__?: {
      invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
    };
  }).__TAURI_INTERNALS__?.invoke;
}

function isAppleMobileHost(): boolean {
  const w = window as unknown as {
    __SUPERMARK_IPAD__?: boolean;
    __SUPERMARK_IPHONE__?: boolean;
  };
  return w.__SUPERMARK_IPAD__ === true || w.__SUPERMARK_IPHONE__ === true;
}

function folderBaseName(folderPath: string | null): string {
  if (folderPath === null || folderPath.trim().length === 0) {
    return 'My Book';
  }
  const clean = folderPath.replace(/[\\/]+$/, '');
  const idx = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

function cloneProfile(profile: CompileProfile, nextId: string, nextName: string): CompileProfile {
  return {
    ...profile,
    id: nextId,
    name: nextName,
    metadata: {
      ...profile.metadata,
      authors: [...profile.metadata.authors],
      subjects: [...profile.metadata.subjects],
    },
    options: {
      ...profile.options,
      pdf: {
        ...profile.options.pdf,
        marginMm: { ...profile.options.pdf.marginMm },
      },
    },
    sectionLayouts: { ...cloneDefaultSectionLayouts(), ...profile.sectionLayouts },
    frontMatter: profile.frontMatter.map(i => ({ ...i })),
    body: profile.body.map(i => ({ ...i })),
    backMatter: profile.backMatter.map(i => ({ ...i })),
  };
}

async function fetchWorkspaceMarkdownFiles(folderPath: string | null): Promise<string[]> {
  if (folderPath === null || folderPath.trim().length === 0) {
    return [];
  }
  const inv = getInvoke();
  if (inv === undefined) {
    return [];
  }
  try {
    const entries = (await inv('workspace_file_index', {
      folder: folderPath,
      limit: 2000,
    })) as { relativePath?: string; relative_path?: string }[];
    if (!Array.isArray(entries)) {
      return [];
    }
    return entries
      .map(e => e.relativePath ?? e.relative_path ?? '')
      .filter(p => /\.(md|markdown|mdown|mkd)$/i.test(p))
      .map(normalizeRelPosix);
  } catch {
    return [];
  }
}

async function loadWorkspaceCompileConfig(folderPath: string | null): Promise<CompileConfig> {
  const mdFiles = await fetchWorkspaceMarkdownFiles(folderPath);
  const inv = getInvoke();
  if (inv !== undefined && folderPath !== null && folderPath.trim().length > 0) {
    try {
      const resp = (await inv('compile_config_load', { folder: folderPath })) as {
        config?: CompileConfig | null;
        defaultIdentifier?: string;
      };
      if (resp.config !== undefined && resp.config !== null && Array.isArray(resp.config.profiles) && resp.config.profiles.length > 0) {
        return resp.config;
      }
      return createDefaultCompileConfig(
        folderBaseName(folderPath),
        mdFiles,
        getDocumentPath(),
        resp.defaultIdentifier,
      );
    } catch {
      // Fall through to synthesized default config.
    }
  }
  return createDefaultCompileConfig(folderBaseName(folderPath), mdFiles, getDocumentPath());
}

function getActiveProfile(config: CompileConfig): CompileProfile {
  return config.profiles.find(p => p.id === config.activeProfileId) ?? config.profiles[0];
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function quickCompileActiveProfile(): Promise<void> {
  const folderPath = getCurrentFolderPath();
  const config = await loadWorkspaceCompileConfig(folderPath);
  const profile = getActiveProfile(config);
  const result = await runCompilePipeline(profile, { folderPath });
  const ui = window.chromeUI;
  if (result.cancelled === true) {
    return;
  }
  if (result.ok) {
    const detail = result.outputPath !== undefined
      ? `${result.outputPath}${result.byteSize !== undefined ? ` (${formatBytes(result.byteSize)})` : ''}`
      : 'Export finished.';
    void ui?.showAlert({ title: 'Compile Complete', message: detail });
  } else {
    void ui?.showAlert({
      title: 'Compile Failed',
      message: result.warnings.join('\n') || 'Failed to compile manuscript.',
    });
  }
}

export function createCompileModal(options: CompileModalOptions): {
  element: HTMLElement;
  focus(): void;
  close(): void;
} {
  ensureCompileModalStyles();
  const folderPath = options.initialFolderPath !== undefined && options.initialFolderPath !== null
    ? options.initialFolderPath
    : getCurrentFolderPath();

  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop markedit-compile-backdrop');
  const dialog = createElement('div', 'markedit-chrome-panel markedit-compile-modal', backdrop);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', 'Manuscript Compiler');

  const close = () => {
    window.removeEventListener('markedit-language-changed', onLanguageChanged);
    backdrop.remove();
    options.onClose();
  };

  const titleRow = createElement('div', 'markedit-compile-header', dialog);
  const titleEl = createElement(
    'div',
    'markedit-compile-title',
    titleRow,
    `${t('Compile Folder as Book')} — ${folderBaseName(folderPath)}`,
  );
  setupModalTitleBar(titleRow, titleEl, close);

  // Mobile 4-tab bar (hidden on wide desktop/iPad Regular via CSS).
  const mobileTabBar = createElement('div', 'markedit-compile-mobile-tabs', dialog);
  const mobileTabs: { id: 'contents' | 'metadata' | 'format' | 'build'; label: string }[] = [
    { id: 'contents', label: 'Contents' },
    { id: 'metadata', label: 'Metadata' },
    { id: 'format', label: 'Format' },
    { id: 'build', label: 'Build' },
  ];
  let activeMobileTab: 'contents' | 'metadata' | 'format' | 'build' = 'contents';
  const mobileTabButtons = new Map<string, HTMLButtonElement>();
  for (const mt of mobileTabs) {
    const btn = createButton(t(mt.label), () => {
      activeMobileTab = mt.id;
      syncMobileTabState();
    }, 'markedit-compile-mobile-tab');
    mobileTabBar.appendChild(btn);
    mobileTabButtons.set(mt.id, btn);
  }

  const body = createElement('div', 'markedit-compile-body', dialog);
  const leftPane = createElement('aside', 'markedit-compile-pane markedit-compile-left', body);
  const centerPane = createElement('section', 'markedit-compile-pane markedit-compile-center', body);
  const rightPane = createElement('aside', 'markedit-compile-pane markedit-compile-right', body);

  const footer = createElement('div', 'markedit-compile-footer', dialog);
  const footerLeft = createElement('div', 'markedit-compile-footer-left', footer);
  const statusEl = createElement('div', 'markedit-compile-status', footerLeft, t('Loading compile profile…'));
  const progressBar = createElement('div', 'markedit-compile-progress', footerLeft);
  const progressFill = createElement('div', 'markedit-compile-progress-fill', progressBar);
  progressBar.style.display = 'none';

  const footerActions = createElement('div', 'markedit-compile-footer-actions', footer);
  const saveBtn = createButton(t('Save Profile'), () => {
    void persistConfig();
  }, 'markedit-chrome-button');
  const cancelBtn = createButton(t('Cancel'), close, 'markedit-chrome-button');
  const compileBtn = createButton(t('Compile…'), () => {
    void runCompileAction();
  }, 'markedit-chrome-button markedit-compile-primary-btn');
  footerActions.append(saveBtn, cancelBtn, compileBtn);

  const resultBanner = createElement('div', 'markedit-compile-result', dialog);
  resultBanner.style.display = 'none';

  let config: CompileConfig = createDefaultCompileConfig(folderBaseName(folderPath), [], getDocumentPath());
  let rightTab: 'metadata' | 'layout' | 'check' | 'device' = 'metadata';
  let previewDevice: 'kindle' | 'ipad' | 'phone' | 'print6x9' = 'kindle';
  let previewTheme: 'light' | 'sepia' | 'dark' = 'light';
  let previewFontScale = 100;
  let previewChapterKey = 'first';
  let previewRenderSeq = 0;
  let showCoverStudio = false;
  let selectedCoverPreset: CoverPresetId = 'classic-navy';
  let centerViewMode: 'tree' | 'binder' = 'binder';
  const collapsedFolders = new Set<string>();
  let initializedCollapsedForProfileId: string | null = null;
  let sourceMap = new Map<string, string>();
  let dragState: { group: CompileGroup; index: number } | null = null;
  let lastResult: CompileResult | null = null;
  let pickedCoverAsset: CompileAssetPayload | null = null;
  let isCompiling = false;

  const guessExtFromMime = (mime: string): string => {
    const lower = mime.toLowerCase();
    if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg';
    if (lower.includes('webp')) return 'webp';
    if (lower.includes('gif')) return 'gif';
    return 'png';
  };

  const applyPickedCover = (path: string, mime?: string, base64?: string) => {
    const profile = getActiveProfile(config);
    profile.metadata.coverImage = path;
    profile.options.includeCoverPage = true;
    if (typeof base64 === 'string' && base64.length > 0) {
      const resolvedMime = typeof mime === 'string' && mime.length > 0 ? mime : 'image/png';
      const ext = path.split('.').pop()?.toLowerCase() ?? guessExtFromMime(resolvedMime);
      pickedCoverAsset = {
        id: 'cover-image',
        fileName: `images/cover.${ext === 'jpeg' ? 'jpg' : ext}`,
        mimeType: resolvedMime,
        base64Data: base64,
        isCover: true,
      };
    } else {
      pickedCoverAsset = null;
    }
    renderLeftPane();
    renderRightPane();
  };

  const removeCoverImage = () => {
    const profile = getActiveProfile(config);
    profile.metadata.coverImage = null;
    pickedCoverAsset = null;
    renderLeftPane();
    renderRightPane();
  };

  const loadExistingCoverPreview = async () => {
    const profile = getActiveProfile(config);
    const coverPath = profile.metadata.coverImage;
    if (coverPath === null || coverPath.trim().length === 0) {
      pickedCoverAsset = null;
      return;
    }
    const inv = getInvoke();
    if (inv === undefined || folderPath === null || folderPath.trim().length === 0) {
      return;
    }
    const norm = normalizeRelPosix(coverPath);
    try {
      const resp = (await inv('compile_read_asset_bytes', {
        folder: folderPath,
        paths: [norm],
      })) as { assets?: Record<string, { mime: string; base64: string }> };
      const entry = resp.assets?.[norm];
      if (entry !== undefined && entry.base64.length > 0) {
        const ext = norm.split('.').pop()?.toLowerCase() ?? guessExtFromMime(entry.mime);
        pickedCoverAsset = {
          id: 'cover-image',
          fileName: `images/cover.${ext === 'jpeg' ? 'jpg' : ext}`,
          mimeType: entry.mime,
          base64Data: entry.base64,
          isCover: true,
        };
      }
    } catch {
      // Ignore missing cover preview during load.
    }
  };

  const openCoverPicker = () => {
    void (async () => {
      const inv = getInvoke();
      if (inv !== undefined) {
        try {
          const picked = (await inv('compile_pick_cover_image', { folder: folderPath })) as
            | string
            | { path?: string; mime?: string; base64?: string }
            | null
            | undefined;
          if (picked === null || picked === undefined) {
            return;
          }
          if (typeof picked === 'string' && picked.trim().length > 0) {
            applyPickedCover(picked.trim());
            await loadExistingCoverPreview();
            renderLeftPane();
            renderRightPane();
            return;
          }
          if (typeof picked === 'object' && typeof picked.path === 'string' && picked.path.trim().length > 0) {
            applyPickedCover(picked.path.trim(), picked.mime, picked.base64);
            statusEl.textContent = `Cover selected: ${picked.path}`;
            return;
          }
        } catch (error) {
          statusEl.textContent = `Cover pick failed: ${error instanceof Error ? error.message : String(error)}`;
          return;
        }
      }
      // Browser fallback for testing without native host picker.
      const fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = 'image/*';
      fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        if (file === undefined) return;
        const reader = new FileReader();
        reader.addEventListener('load', () => {
          const result = typeof reader.result === 'string' ? reader.result : '';
          const comma = result.indexOf(',');
          if (comma >= 0) {
            applyPickedCover(`assets/${file.name}`, file.type || 'image/png', result.slice(comma + 1));
          }
        });
        reader.readAsDataURL(file);
      });
      fileInput.click();
    })();
  };

  const syncMobileTabState = () => {
    dialog.dataset.mobileTab = activeMobileTab;
    for (const [id, btn] of mobileTabButtons.entries()) {
      btn.classList.toggle('is-active', id === activeMobileTab);
    }
    if (activeMobileTab === 'metadata' && rightTab !== 'metadata') {
      rightTab = 'metadata';
      renderRightPane();
    } else if (activeMobileTab === 'build' && rightTab !== 'check') {
      rightTab = 'check';
      renderRightPane();
    }
  };
  syncMobileTabState();

  const persistConfig = async (silent = false): Promise<void> => {
    const inv = getInvoke();
    if (inv === undefined || folderPath === null || folderPath.trim().length === 0) {
      if (!silent) {
        statusEl.textContent = 'Open a workspace folder to save .supermark/compile.json.';
      }
      return;
    }
    try {
      await inv('compile_config_save', { folder: folderPath, config });
      if (!silent) {
        statusEl.textContent = 'Saved .supermark/compile.json';
      }
    } catch (error) {
      statusEl.textContent = `Save failed: ${error instanceof Error ? error.message : String(error)}`;
    }
  };

  const loadSourcesPreview = async () => {
    const profile = getActiveProfile(config);
    const allPaths = [...new Set(
      [...profile.frontMatter, ...profile.body, ...profile.backMatter].map(i => normalizeRelPosix(i.path)),
    )];
    const nextMap = new Map<string, string>();
    const inv = getInvoke();
    if (inv !== undefined && folderPath !== null && folderPath.trim().length > 0 && allPaths.length > 0) {
      try {
        const resp = (await inv('compile_read_sources', {
          folder: folderPath,
          paths: allPaths,
        })) as { files?: Record<string, string> };
        if (resp.files !== undefined) {
          for (const [k, v] of Object.entries(resp.files)) {
            nextMap.set(normalizeRelPosix(k), v);
          }
        }
      } catch {
        // Ignore preview read errors.
      }
    }
    // Overlay open tabs.
    const folderPrefix = folderPath !== null ? `${folderPath.replace(/\\/g, '/').replace(/\/$/, '')}/` : null;
    for (const [absPath, text] of getOpenTabTextMap().entries()) {
      if (folderPrefix !== null && absPath.startsWith(folderPrefix)) {
        nextMap.set(normalizeRelPosix(absPath.slice(folderPrefix.length)), text);
      }
    }
    if (nextMap.size === 0 && allPaths.length === 1 && getDocumentPath() !== null) {
      nextMap.set(allPaths[0], getEditorText());
    }
    sourceMap = nextMap;
  };

  const showResultBanner = (result: CompileResult) => {
    lastResult = result;
    resultBanner.innerHTML = '';
    if (result.cancelled === true) {
      resultBanner.style.display = 'none';
      return;
    }
    resultBanner.style.display = 'flex';
    resultBanner.classList.toggle('is-error', !result.ok);
    const text = createElement('div', 'markedit-compile-result-text', resultBanner);
    if (result.ok) {
      const sizeStr = result.byteSize !== undefined ? ` (${formatBytes(result.byteSize)})` : '';
      text.textContent = `Built: ${result.outputPath ?? 'output'}${sizeStr}`;
    } else {
      text.textContent = result.warnings.join(' · ') || 'Compile failed.';
    }
    const btns = createElement('div', 'markedit-compile-result-actions', resultBanner);
    if (result.ok && result.outputPath !== undefined) {
      const inv = getInvoke();
      const targetPath = result.outputPath;
      if (isAppleMobileHost()) {
        btns.appendChild(createButton(t('Share / Books'), () => {
          void inv?.('compile_open_output', { path: targetPath, action: 'share' });
        }, 'markedit-chrome-button'));
      } else {
        btns.appendChild(createButton(t('Open'), () => {
          void inv?.('compile_open_output', { path: targetPath, action: 'open' });
        }, 'markedit-chrome-button'));
        btns.appendChild(createButton(t('Reveal'), () => {
          void inv?.('compile_open_output', { path: targetPath, action: 'reveal' });
        }, 'markedit-chrome-button'));
      }
    }
  };

  const runCompileAction = async () => {
    if (isCompiling) {
      return;
    }
    isCompiling = true;
    compileBtn.disabled = true;
    saveBtn.disabled = true;
    progressBar.style.display = 'block';
    progressFill.style.width = '5%';
    resultBanner.style.display = 'none';
    const profile = getActiveProfile(config);
    await persistConfig(true);
    try {
      const res = await runCompilePipeline(profile, {
        folderPath,
        coverOverride: pickedCoverAsset,
        onProgress: ev => {
          progressFill.style.width = `${ev.percent}%`;
          statusEl.textContent = ev.message;
        },
      });
      showResultBanner(res);
      statusEl.textContent = res.cancelled === true
        ? t('Cancelled')
        : res.ok
          ? (res.warnings.length > 0 ? `${t('Compile complete')} (${res.warnings.length})` : t('Compile complete'))
          : t('Compile failed');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      showResultBanner({ ok: false, warnings: [message] });
      statusEl.textContent = t('Compile failed');
    } finally {
      isCompiling = false;
      compileBtn.disabled = false;
      saveBtn.disabled = false;
    }
  };

  const renderLeftPane = () => {
    leftPane.innerHTML = '';
    const profile = getActiveProfile(config);

    const profHeader = createElement('div', 'markedit-compile-section-head', leftPane);
    createElement('span', '', profHeader, t('Profiles'));
    const profActions = createElement('div', 'markedit-compile-mini-actions', profHeader);
    profActions.appendChild(createButton('+', () => {
      const id = `profile-${Date.now()}`;
      const cloned = cloneProfile(profile, id, `Profile ${config.profiles.length + 1}`);
      config.profiles.push(cloned);
      config.activeProfileId = id;
      initializedCollapsedForProfileId = null;
      centerViewMode = hasCompileSubfolders(cloned) ? 'tree' : 'binder';
      renderAll();
    }, 'markedit-compile-icon-btn'));

    const list = createElement('div', 'markedit-compile-profile-list', leftPane);
    for (const p of config.profiles) {
      const row = createElement(
        'button',
        `markedit-compile-profile-item${p.id === config.activeProfileId ? ' is-active' : ''}`,
        list,
      );
      row.type = 'button';
      createElement('span', 'markedit-compile-profile-name', row, p.name);
      createElement('span', 'markedit-compile-badge', row, badgeLabelForProfile(p));
      row.addEventListener('click', () => {
        config.activeProfileId = p.id;
        initializedCollapsedForProfileId = null;
        centerViewMode = hasCompileSubfolders(p) ? 'tree' : 'binder';
        renderAll();
      });
    }

    if (config.profiles.length > 1) {
      const delRow = createElement('div', 'markedit-compile-field', leftPane);
      const delBtn = createButton(t('Delete Active Profile'), () => {
        config.profiles = config.profiles.filter(p => p.id !== profile.id);
        config.activeProfileId = config.profiles[0].id;
        initializedCollapsedForProfileId = null;
        centerViewMode = hasCompileSubfolders(config.profiles[0]) ? 'tree' : 'binder';
        renderAll();
      }, 'markedit-chrome-button markedit-compile-danger-btn');
      delRow.appendChild(delBtn);
    }

    // Profile name
    const nameField = createElement('label', 'markedit-compile-field', leftPane);
    createElement('span', 'markedit-compile-label', nameField, t('Profile Name'));
    const nameInput = createElement('input', 'markedit-chrome-input', nameField);
    nameInput.type = 'text';
    nameInput.value = profile.name;
    nameInput.addEventListener('input', () => {
      profile.name = nameInput.value;
    });

    // Unified Output Format & Store Target selector
    const fmtField = createElement('label', 'markedit-compile-field', leftPane);
    createElement('span', 'markedit-compile-label', fmtField, t('Output Format & Store Target'));
    const fmtSelect = createElement('select', 'markedit-chrome-input', fmtField);
    fmtSelect.dataset.role = 'output-target';
    const currentUnified = unifiedTargetValueForProfile(profile);
    for (const grp of TARGET_GROUPS) {
      const optGroup = document.createElement('optgroup');
      optGroup.label = t(grp.groupLabel);
      for (const opt of grp.options) {
        const o = document.createElement('option');
        o.value = opt.value;
        const mobilePandoc = (opt.format === 'docx' || opt.format === 'hwpx') && isAppleMobileHost();
        o.textContent = mobilePandoc
          ? `${t(opt.label)} (Desktop Only)`
          : opt.badge !== undefined
            ? `${t(opt.label)} · ${opt.badge}`
            : t(opt.label);
        o.selected = opt.value === currentUnified;
        optGroup.appendChild(o);
      }
      fmtSelect.appendChild(optGroup);
    }
    fmtSelect.addEventListener('change', () => {
      const val = fmtSelect.value;
      const matched = TARGET_GROUPS.flatMap(g => g.options).find(o => o.value === val);
      if (matched === undefined) {
        return;
      }
      if (matched.storeTarget !== undefined) {
        applyStoreTargetPreset(profile, matched.storeTarget);
      } else if (val === 'epub2:legacy') {
        if (isDefaultProfileName(profile.name)) {
          profile.name = defaultProfileNameForFormat('epub2');
        }
        profile.format = 'epub2';
        profile.options.storeTarget = 'standard';
        profile.options.diagramFormat = 'png';
        profile.outputFileName = sanitizeOutputFileName(profile.metadata.title, 'epub2');
      } else {
        if (isDefaultProfileName(profile.name)) {
          profile.name = defaultProfileNameForFormat(matched.format);
        }
        profile.format = matched.format;
        profile.outputFileName = sanitizeOutputFileName(profile.metadata.title, matched.format);
      }
      renderAll();
    });

    // Live target spec summary card for EPUB / KEPUB outputs
    if (profile.format === 'epub' || profile.format === 'epub2' || profile.format === 'kepub') {
      const specCard = createElement('div', 'sm-target-spec-card', leftPane);
      const specHead = createElement('div', 'sm-target-spec-head', specCard);
      const fmtPillText = profile.format === 'epub2'
        ? 'EPUB 2.0'
        : profile.format === 'kepub'
          ? 'KEPUB'
          : 'EPUB 3.3';
      createElement('span', 'sm-target-spec-format', specHead, fmtPillText);
      const customized = isStorePresetCustomized(profile);
      if (customized) {
        const resetTarget: StoreTarget = profile.format === 'kepub'
          ? 'kobo'
          : (profile.options.storeTarget ?? 'standard');
        const rightWrap = createElement('div', 'sm-target-spec-actions', specHead);
        createElement('span', 'sm-target-spec-custom', rightWrap, t('Customized'));
        rightWrap.appendChild(createButton(t('Reset Preset'), () => {
          applyStoreTargetPreset(profile, resetTarget);
          renderAll();
        }, 'markedit-compile-icon-btn'));
      }

      const chips = createElement('div', 'sm-target-spec-chips', specCard);
      const addChip = (text: string) => {
        createElement('span', 'sm-target-spec-chip', chips, text);
      };
      addChip(profile.options.diagramFormat.toUpperCase());
      if (profile.options.optimizeImages !== false) {
        const maxPx = profile.options.imageMaxDimension ?? 1600;
        const qual = Math.round((profile.options.imageQuality ?? 0.85) * 100);
        addChip(`${maxPx}px · ${qual}%`);
      } else {
        addChip(t('Original'));
      }
      if (profile.format !== 'epub2') {
        addChip((profile.options.footnoteMode ?? 'popup') === 'endnotes' ? t('Endnotes') : t('Popup'));
      }
      if (profile.format === 'epub' && profile.options.storeTarget === 'kdp') {
        addChip('KFX CSS');
      }
      if (profile.format === 'kepub') {
        addChip('koboSpan');
      }
      if (profile.format === 'epub2') {
        addChip('XHTML 1.1');
      }
      if (profile.format !== 'epub2' && profile.metadata.includeAccessibilityMetadata !== false) {
        addChip('A11Y');
      }
      if (profile.options.writingMode === 'vertical-rl') {
        addChip(t('RTL Vertical'));
      }
    }

    // Preset selector
    const presetField = createElement('label', 'markedit-compile-field', leftPane);
    createElement('span', 'markedit-compile-label', presetField, t('Style Preset'));
    const presetSelect = createElement('select', 'markedit-chrome-input', presetField);
    for (const opt of PRESET_OPTIONS) {
      const o = document.createElement('option');
      o.value = opt.id;
      o.textContent = t(opt.label);
      o.selected = opt.id === profile.stylePreset;
      presetSelect.appendChild(o);
    }
    presetSelect.addEventListener('change', () => {
      profile.stylePreset = presetSelect.value as CompileStylePreset;
    });

    if (profile.format === 'pdf') {
      const pdfBox = createElement('div', 'markedit-compile-pdf-box', leftPane);
      createElement('div', 'markedit-compile-section-head', pdfBox, t('PDF Header · Footer · Watermark'));
      const pdfOpts = profile.options.pdf;

      const sizeRow = createElement('div', 'markedit-compile-pdf-pair', pdfBox);
      const szSelect = createElement('select', 'markedit-chrome-input', sizeRow);
      for (const sz of ['A5', 'A4', 'Letter', '6x9'] as const) {
        const o = document.createElement('option');
        o.value = sz;
        o.textContent = sz;
        o.selected = pdfOpts.pageSize === sz;
        szSelect.appendChild(o);
      }
      szSelect.addEventListener('change', () => {
        pdfOpts.pageSize = szSelect.value as 'A4' | 'Letter' | 'A5' | '6x9';
        applyPaperMargins(pdfOpts);
      });
      const orientSel = createElement('select', 'markedit-chrome-input', sizeRow);
      for (const oDef of [{ id: 'portrait', label: t('Portrait') }, { id: 'landscape', label: t('Landscape') }] as const) {
        const o = document.createElement('option');
        o.value = oDef.id;
        o.textContent = oDef.label;
        o.selected = (pdfOpts.orientation ?? 'portrait') === oDef.id;
        orientSel.appendChild(o);
      }
      orientSel.addEventListener('change', () => {
        pdfOpts.orientation = orientSel.value as 'portrait' | 'landscape';
      });

      const hField = createElement('label', 'markedit-compile-field', pdfBox);
      createElement('span', 'markedit-compile-label', hField, t('Header'));
      const hRow = createElement('div', 'markedit-compile-pdf-align-row', hField);
      const hInput = createElement('input', 'markedit-chrome-input', hRow);
      hInput.type = 'text';
      hInput.value = pdfOpts.runningHeader;
      hInput.placeholder = '{bookTitle}';
      hInput.addEventListener('input', () => {
        pdfOpts.runningHeader = hInput.value;
      });
      const hAlign = createElement('select', 'markedit-chrome-input markedit-compile-align-select', hRow);
      for (const a of [{ id: 'left', label: t('Left') }, { id: 'center', label: t('Center') }, { id: 'right', label: t('Right') }] as const) {
        const o = document.createElement('option');
        o.value = a.id;
        o.textContent = a.label;
        o.selected = (pdfOpts.headerAlign ?? 'center') === a.id;
        hAlign.appendChild(o);
      }
      hAlign.addEventListener('change', () => {
        pdfOpts.headerAlign = hAlign.value as 'left' | 'center' | 'right';
      });

      const fField = createElement('label', 'markedit-compile-field', pdfBox);
      createElement('span', 'markedit-compile-label', fField, t('Footer'));
      const fRow = createElement('div', 'markedit-compile-pdf-align-row', fField);
      const fInput = createElement('input', 'markedit-chrome-input', fRow);
      fInput.type = 'text';
      fInput.value = pdfOpts.runningFooter;
      fInput.placeholder = '{page} / {pages}';
      fInput.addEventListener('input', () => {
        pdfOpts.runningFooter = fInput.value;
      });
      const fAlign = createElement('select', 'markedit-chrome-input markedit-compile-align-select', fRow);
      for (const a of [{ id: 'left', label: t('Left') }, { id: 'center', label: t('Center') }, { id: 'right', label: t('Right') }] as const) {
        const o = document.createElement('option');
        o.value = a.id;
        o.textContent = a.label;
        o.selected = (pdfOpts.footerAlign ?? 'center') === a.id;
        fAlign.appendChild(o);
      }
      fAlign.addEventListener('change', () => {
        pdfOpts.footerAlign = fAlign.value as 'left' | 'center' | 'right';
      });

      const skipRow = createElement('label', 'markedit-compile-checkbox-row', pdfBox);
      const skipCb = createElement('input', '', skipRow);
      skipCb.type = 'checkbox';
      skipCb.checked = pdfOpts.skipHeaderFooterOnFirstPage !== false;
      skipCb.addEventListener('change', () => {
        pdfOpts.skipHeaderFooterOnFirstPage = skipCb.checked;
      });
      createElement('span', '', skipRow, t('Hide header/footer on first page'));

      const wmField = createElement('label', 'markedit-compile-field', pdfBox);
      createElement('span', 'markedit-compile-label', wmField, t('Watermark'));
      const wmInput = createElement('input', 'markedit-chrome-input', wmField);
      wmInput.type = 'text';
      wmInput.value = pdfOpts.watermarkText ?? '';
      wmInput.placeholder = t('e.g. DRAFT, CONFIDENTIAL');
      wmInput.addEventListener('input', () => {
        pdfOpts.watermarkText = wmInput.value;
      });

      createElement('div', 'markedit-compile-pdf-hint', pdfBox, t('Tokens: {bookTitle}, {title}, {page}, {pages}, {date}'));
    }

    // Quick Cover selector (always visible in Format/Left pane)
    const miniCoverField = createElement('div', 'markedit-compile-field', leftPane);
    createElement('span', 'markedit-compile-label', miniCoverField, t('Cover Image'));
    const miniCoverRow = createElement('div', 'markedit-compile-cover-mini', miniCoverField);
    if (pickedCoverAsset !== null) {
      const thumb = document.createElement('img');
      thumb.className = 'markedit-compile-cover-mini-thumb';
      thumb.src = `data:${pickedCoverAsset.mimeType};base64,${pickedCoverAsset.base64Data}`;
      thumb.alt = 'Cover preview';
      miniCoverRow.appendChild(thumb);
    }
    miniCoverRow.appendChild(createButton(
      pickedCoverAsset !== null || (profile.metadata.coverImage ?? '').length > 0
        ? t('Change Cover…')
        : t('Choose Cover…'),
      openCoverPicker,
      'markedit-chrome-button markedit-compile-small-btn',
    ));
    miniCoverRow.appendChild(createButton(
      t('Generate Cover…'),
      () => {
        showCoverStudio = true;
        rightTab = 'metadata';
        renderRightPane();
      },
      'markedit-chrome-button markedit-compile-small-btn',
    ));
    if (pickedCoverAsset !== null || (profile.metadata.coverImage ?? '').length > 0) {
      miniCoverRow.appendChild(createButton(t('Remove'), removeCoverImage, 'markedit-chrome-button markedit-compile-small-btn'));
    }

    // Output filename
    const fileField = createElement('label', 'markedit-compile-field', leftPane);
    createElement('span', 'markedit-compile-label', fileField, t('Output File'));
    const fileInput = createElement('input', 'markedit-chrome-input', fileField);
    fileInput.type = 'text';
    fileInput.value = profile.outputFileName;
    fileInput.addEventListener('input', () => {
      profile.outputFileName = fileInput.value;
    });
  };

  const moveItem = (group: CompileGroup, fromIdx: number, toIdx: number) => {
    const profile = getActiveProfile(config);
    const arr = profile[group];
    if (fromIdx < 0 || fromIdx >= arr.length || toIdx < 0 || toIdx >= arr.length || fromIdx === toIdx) {
      return;
    }
    const [moved] = arr.splice(fromIdx, 1);
    arr.splice(toIdx, 0, moved);
    renderCenterPane();
    renderRightPane();
  };

  const expandFolderAndAncestors = (folderRelPath: string) => {
    const parts = normalizeRelPosix(folderRelPath).split('/').filter(Boolean);
    let current = '';
    for (const seg of parts) {
      current = current.length > 0 ? `${current}/${seg}` : seg;
      collapsedFolders.delete(current);
    }
  };

  const renderTreeLeafRow = (leaf: CompileFileLeaf, depth: number, container: HTMLElement) => {
    const { item, group } = leaf;
    const row = createElement('div', `markedit-compile-binder-row is-tree-leaf${item.include ? '' : ' is-excluded'}`, container);
    row.dataset.itemPath = leaf.path;
    row.style.paddingLeft = `${depth * 16 + 24}px`;

    const cb = createElement('input', 'markedit-compile-check', row);
    cb.type = 'checkbox';
    cb.checked = item.include;
    cb.addEventListener('change', () => {
      item.include = cb.checked;
      renderCenterPane();
      renderRightPane();
    });

    const nameWrap = createElement('div', 'markedit-compile-item-info', row);
    const nameEl = createElement('div', 'markedit-compile-item-name', nameWrap, leaf.name);
    nameEl.title = leaf.path;

    if (group !== 'body') {
      const badgeLabel = group === 'frontMatter' ? 'Front' : 'Back';
      createElement('span', `markedit-compile-group-badge is-${group}`, row, badgeLabel);
    }

    const typeSelect = createElement('select', 'markedit-compile-type-select', row);
    for (const opt of SECTION_TYPE_OPTIONS) {
      const o = document.createElement('option');
      o.value = opt.id;
      o.textContent = t(opt.label);
      o.selected = opt.id === item.sectionType;
      typeSelect.appendChild(o);
    }
    typeSelect.addEventListener('change', () => {
      item.sectionType = typeSelect.value as SectionType;
      renderRightPane();
    });
  };

  const renderFolderNode = (node: CompileFolderNode, depth: number, container: HTMLElement) => {
    const profile = getActiveProfile(config);
    const isCollapsed = collapsedFolders.has(node.path);

    const row = createElement(
      'div',
      `markedit-compile-folder-row${node.state === 'none' ? ' is-excluded' : ''}`,
      container,
    );
    row.dataset.folderPath = node.path;
    row.style.paddingLeft = `${depth * 16 + 8}px`;

    const chevron = createButton(isCollapsed ? '▸' : '▾', () => {
      if (collapsedFolders.has(node.path)) {
        collapsedFolders.delete(node.path);
      } else {
        collapsedFolders.add(node.path);
      }
      renderCenterPane();
    }, 'markedit-compile-folder-chevron');
    chevron.setAttribute('aria-expanded', String(!isCollapsed));
    chevron.setAttribute('aria-label', isCollapsed ? `Expand ${node.name}` : `Collapse ${node.name}`);
    row.appendChild(chevron);

    const cb = createElement('input', 'markedit-compile-check markedit-compile-folder-check', row);
    cb.type = 'checkbox';
    cb.checked = node.state === 'all';
    cb.indeterminate = node.state === 'partial';
    cb.setAttribute('aria-label', `Toggle folder ${node.path}`);
    cb.addEventListener('change', () => {
      setCompileFolderIncluded(profile, node.path, cb.checked);
      renderCenterPane();
      renderRightPane();
    });

    const labelBtn = createElement('button', 'markedit-compile-folder-name', row);
    labelBtn.type = 'button';
    labelBtn.textContent = `📁 ${node.name}`;
    labelBtn.title = node.path;
    labelBtn.addEventListener('click', () => {
      if (collapsedFolders.has(node.path)) {
        collapsedFolders.delete(node.path);
      } else {
        collapsedFolders.add(node.path);
      }
      renderCenterPane();
    });

    createElement('span', 'markedit-compile-folder-count', row, `${node.includedCount}/${node.totalCount}`);

    const onlyBtn = createButton(t('Only This Folder'), () => {
      selectOnlyCompileFolder(profile, node.path);
      expandFolderAndAncestors(node.path);
      renderCenterPane();
      renderRightPane();
    }, 'markedit-compile-only-btn');
    onlyBtn.title = t('Select only files in this folder');
    row.appendChild(onlyBtn);

    if (!isCollapsed) {
      for (const childFolder of node.folders) {
        renderFolderNode(childFolder, depth + 1, container);
      }
      for (const fileLeaf of node.files) {
        renderTreeLeafRow(fileLeaf, depth + 1, container);
      }
    }
  };

  const renderFolderTreeView = (container: HTMLElement) => {
    const profile = getActiveProfile(config);
    const root = buildCompileFolderTree(profile);
    if (root.totalCount === 0) {
      createElement('div', 'markedit-compile-empty', container, t('No files in this project.'));
      return;
    }
    if (initializedCollapsedForProfileId !== profile.id) {
      initializedCollapsedForProfileId = profile.id;
      collapsedFolders.clear();
      if (root.totalCount > 20) {
        for (const topFolder of root.folders) {
          if (topFolder.includedCount === 0) {
            collapsedFolders.add(topFolder.path);
          }
        }
      }
    }

    const list = createElement('div', 'markedit-compile-binder-list markedit-compile-tree-list', container);
    for (const folderNode of root.folders) {
      renderFolderNode(folderNode, 0, list);
    }
    for (const fileLeaf of root.files) {
      renderTreeLeafRow(fileLeaf, 0, list);
    }
  };

  const renderGroupSection = (group: CompileGroup, label: string, container: HTMLElement) => {
    const profile = getActiveProfile(config);
    const items = profile[group];
    const includedCount = items.filter(i => i.include).length;
    const header = createElement('div', 'markedit-compile-group-head', container);
    const groupCb = createElement('input', 'markedit-compile-check', header);
    groupCb.type = 'checkbox';
    groupCb.disabled = items.length === 0;
    groupCb.checked = items.length > 0 && includedCount === items.length;
    groupCb.indeterminate = includedCount > 0 && includedCount < items.length;
    groupCb.setAttribute('aria-label', `Toggle ${label}`);
    groupCb.addEventListener('change', () => {
      setCompileGroupIncluded(profile, group, groupCb.checked);
      renderCenterPane();
      renderRightPane();
    });
    createElement('span', '', header, `${label} (${includedCount}/${items.length})`);

    const list = createElement('div', 'markedit-compile-binder-list', container);
    if (items.length === 0) {
      createElement('div', 'markedit-compile-empty', list, t('No files in this section.'));
      return;
    }

    items.forEach((item: CompileItem, idx: number) => {
      const row = createElement('div', `markedit-compile-binder-row${item.include ? '' : ' is-excluded'}`, list);
      row.draggable = true;
      row.addEventListener('dragstart', () => {
        dragState = { group, index: idx };
        row.classList.add('is-dragging');
      });
      row.addEventListener('dragend', () => {
        dragState = null;
        row.classList.remove('is-dragging');
      });
      row.addEventListener('dragover', ev => {
        if (dragState !== null && dragState.group === group) {
          ev.preventDefault();
        }
      });
      row.addEventListener('drop', ev => {
        ev.preventDefault();
        if (dragState !== null && dragState.group === group) {
          moveItem(group, dragState.index, idx);
        }
      });

      const cb = createElement('input', 'markedit-compile-check', row);
      cb.type = 'checkbox';
      cb.checked = item.include;
      cb.addEventListener('change', () => {
        item.include = cb.checked;
        renderCenterPane();
        renderRightPane();
      });

      const nameWrap = createElement('div', 'markedit-compile-item-info', row);
      createElement('div', 'markedit-compile-item-name', nameWrap, item.path);

      const typeSelect = createElement('select', 'markedit-compile-type-select', row);
      for (const opt of SECTION_TYPE_OPTIONS) {
        const o = document.createElement('option');
        o.value = opt.id;
        o.textContent = t(opt.label);
        o.selected = opt.id === item.sectionType;
        typeSelect.appendChild(o);
      }
      typeSelect.addEventListener('change', () => {
        item.sectionType = typeSelect.value as SectionType;
        renderRightPane();
      });

      const orderBtns = createElement('div', 'markedit-compile-order-btns', row);
      const upBtn = createButton('↑', () => moveItem(group, idx, idx - 1), 'markedit-compile-icon-btn');
      upBtn.disabled = idx === 0;
      const downBtn = createButton('↓', () => moveItem(group, idx, idx + 1), 'markedit-compile-icon-btn');
      downBtn.disabled = idx === items.length - 1;
      orderBtns.append(upBtn, downBtn);
    });
  };

  let centerSummaryEl: HTMLElement | null = null;
  const renderCenterSummary = () => {
    if (centerSummaryEl === null) {
      return;
    }
    const profile = getActiveProfile(config);
    const toc = buildTocPreview(profile, sourceMap);
    const report = runEpubPreflight(profile, sourceMap, undefined, lastResult?.preflight);
    centerSummaryEl.textContent = `${toc.chapterCount} chapter(s) · ${toc.totalWords.toLocaleString()} words · ~${toc.estPages}p · ${report.errorCount} err / ${report.warnCount} warn`;
  };

  const renderCenterPane = () => {
    const prevScroll = centerPane.querySelector<HTMLElement>('.markedit-compile-center-scroll');
    const savedScrollTop = prevScroll?.scrollTop ?? 0;

    centerPane.innerHTML = '';
    const profile = getActiveProfile(config);
    const head = createElement('div', 'markedit-compile-section-head', centerPane);
    createElement('span', '', head, t('Contents (Binder)'));
    const syncBtn = createButton(t('Sync Folder'), () => {
      void (async () => {
        const files = await fetchWorkspaceMarkdownFiles(folderPath);
        const active = getActiveProfile(config);
        const updated = syncProfileWithWorkspaceFiles(active, files);
        const idx = config.profiles.findIndex(p => p.id === active.id);
        if (idx >= 0) {
          config.profiles[idx] = updated;
        }
        await loadSourcesPreview();
        renderCenterPane();
        renderRightPane();
        statusEl.textContent = `Synced ${files.length} Markdown file(s).`;
      })();
    }, 'markedit-chrome-button markedit-compile-small-btn');
    head.appendChild(syncBtn);

    const toolbar = createElement('div', 'markedit-compile-center-toolbar', centerPane);
    const viewToggle = createElement('div', 'markedit-compile-view-toggle', toolbar);
    const treeBtn = createButton(t('Folder Tree'), () => {
      centerViewMode = 'tree';
      renderCenterPane();
    }, `markedit-compile-view-btn${centerViewMode === 'tree' ? ' is-active' : ''}`);
    treeBtn.dataset.view = 'tree';
    const binderBtn = createButton(t('Group Order'), () => {
      centerViewMode = 'binder';
      renderCenterPane();
    }, `markedit-compile-view-btn${centerViewMode === 'binder' ? ' is-active' : ''}`);
    binderBtn.dataset.view = 'binder';
    viewToggle.append(treeBtn, binderBtn);

    const bulkActions = createElement('div', 'markedit-compile-bulk-actions', toolbar);
    bulkActions.appendChild(createButton(t('Select All'), () => {
      setAllCompileItemsIncluded(profile, true);
      renderCenterPane();
      renderRightPane();
    }, 'markedit-chrome-button markedit-compile-small-btn'));
    bulkActions.appendChild(createButton(t('Deselect All'), () => {
      setAllCompileItemsIncluded(profile, false);
      renderCenterPane();
      renderRightPane();
    }, 'markedit-chrome-button markedit-compile-small-btn'));

    if (centerViewMode === 'tree') {
      const root = buildCompileFolderTree(profile);
      const allPaths = collectFolderPaths(root);
      if (allPaths.length > 0) {
        const anyExpanded = allPaths.some(p => !collapsedFolders.has(p));
        bulkActions.appendChild(createButton(anyExpanded ? t('Collapse All') : t('Expand All'), () => {
          if (anyExpanded) {
            for (const p of allPaths) {
              collapsedFolders.add(p);
            }
          } else {
            collapsedFolders.clear();
          }
          renderCenterPane();
        }, 'markedit-chrome-button markedit-compile-small-btn'));
      }
    }

    const scroll = createElement('div', 'markedit-compile-center-scroll', centerPane);
    if (centerViewMode === 'tree') {
      renderFolderTreeView(scroll);
    } else {
      renderGroupSection('frontMatter', t('Front Matter'), scroll);
      renderGroupSection('body', t('Body'), scroll);
      renderGroupSection('backMatter', t('Back Matter'), scroll);
    }

    if (savedScrollTop > 0) {
      scroll.scrollTop = savedScrollTop;
    }

    centerSummaryEl = createElement('div', 'markedit-compile-center-summary', centerPane);
    renderCenterSummary();
  };

  const addTextField = (
    parent: HTMLElement,
    label: string,
    value: string,
    onChange: (val: string) => void,
    placeholder = '',
  ) => {
    const field = createElement('label', 'markedit-compile-field', parent);
    createElement('span', 'markedit-compile-label', field, label);
    const input = createElement('input', 'markedit-chrome-input', field);
    input.type = 'text';
    input.value = value;
    input.placeholder = placeholder;
    input.addEventListener('input', () => onChange(input.value));
    return input;
  };

  const addCheckboxField = (
    parent: HTMLElement,
    label: string,
    checked: boolean,
    onChange: (val: boolean) => void,
  ) => {
    const row = createElement('label', 'markedit-compile-checkbox-row', parent);
    const input = createElement('input', '', row);
    input.type = 'checkbox';
    input.checked = checked;
    input.addEventListener('change', () => onChange(input.checked));
    createElement('span', '', row, label);
  };

  const renderRightPane = () => {
    rightPane.innerHTML = '';
    const profile = getActiveProfile(config);

    const tabBar = createElement('div', 'markedit-compile-right-tabs', rightPane);
    const rTabs: { id: 'metadata' | 'layout' | 'check' | 'device'; label: string }[] = [
      { id: 'metadata', label: 'Metadata' },
      { id: 'layout', label: 'Layout' },
      { id: 'check', label: 'Check & TOC' },
      { id: 'device', label: 'Device' },
    ];
    for (const rt of rTabs) {
      const btn = createButton(t(rt.label), () => {
        rightTab = rt.id;
        renderRightPane();
      }, `markedit-compile-right-tab${rightTab === rt.id ? ' is-active' : ''}`);
      tabBar.appendChild(btn);
    }

    const scroll = createElement('div', 'markedit-compile-right-scroll', rightPane);
    if (rightTab === 'metadata') {
      // Frontmatter sync toolbar at top of Metadata tab.
      const metaToolbar = createElement('div', 'sm-meta-toolbar', scroll);
      metaToolbar.appendChild(createButton(t('Sync from Frontmatter'), () => {
        const res = syncMetadataFromFrontmatter(profile, sourceMap, true);
        renderLeftPane();
        renderRightPane();
        statusEl.textContent = res.updatedFields.length > 0
          ? `Synced ${res.updatedFields.length} field(s) from YAML frontmatter.`
          : 'No YAML frontmatter metadata found.';
      }, 'markedit-chrome-button markedit-compile-small-btn'));

      // Prominent 2:3 book cover picker at the very top of Metadata tab.
      const coverSection = createElement('div', 'markedit-compile-cover-card', scroll);
      const coverThumb = createElement('button', 'markedit-compile-cover-thumb', coverSection);
      coverThumb.type = 'button';
      coverThumb.title = 'Click to choose book cover image';
      if (pickedCoverAsset !== null) {
        const img = document.createElement('img');
        img.src = `data:${pickedCoverAsset.mimeType};base64,${pickedCoverAsset.base64Data}`;
        img.alt = 'Book Cover Preview';
        coverThumb.appendChild(img);
      } else {
        coverThumb.classList.add('is-empty');
        createElement('span', 'markedit-compile-cover-empty-icon', coverThumb, '📕');
        createElement('span', 'markedit-compile-cover-empty-text', coverThumb, t('Choose Cover…'));
      }
      coverThumb.addEventListener('click', openCoverPicker);

      const coverControls = createElement('div', 'markedit-compile-cover-controls', coverSection);
      createElement('div', 'markedit-compile-label', coverControls, t('Cover Image'));
      const coverBtnRow = createElement('div', 'markedit-compile-cover-row', coverControls);
      coverBtnRow.appendChild(createButton(
        pickedCoverAsset !== null || (profile.metadata.coverImage ?? '').length > 0
          ? t('Change Cover…')
          : t('Choose Cover Image…'),
        openCoverPicker,
        'markedit-chrome-button markedit-compile-small-btn markedit-compile-primary-btn',
      ));
      coverBtnRow.appendChild(createButton(t('Generate Cover…'), () => {
        showCoverStudio = !showCoverStudio;
        renderRightPane();
      }, 'markedit-chrome-button markedit-compile-small-btn'));
      if (pickedCoverAsset !== null || (profile.metadata.coverImage ?? '').length > 0) {
        coverBtnRow.appendChild(createButton(t('Remove'), removeCoverImage, 'markedit-chrome-button markedit-compile-small-btn'));
      }
      const coverInput = createElement('input', 'markedit-chrome-input', coverControls);
      coverInput.type = 'text';
      coverInput.value = profile.metadata.coverImage ?? '';
      coverInput.placeholder = 'assets/cover.png';
      coverInput.addEventListener('input', () => {
        const trimmed = coverInput.value.trim();
        profile.metadata.coverImage = trimmed.length > 0 ? trimmed : null;
        if (trimmed.length === 0) {
          pickedCoverAsset = null;
        }
      });

      if (showCoverStudio) {
        const studio = createElement('div', 'sm-cover-studio', scroll);
        createElement('div', 'markedit-compile-label', studio, t('Mini Cover Studio'));
        const presetGrid = createElement('div', 'sm-cover-preset-grid', studio);
        for (const preset of COVER_PRESETS) {
          const cardBtn = createElement(
            'button',
            `sm-cover-preset-card${selectedCoverPreset === preset.id ? ' is-active' : ''}`,
            presetGrid,
          );
          cardBtn.type = 'button';
          cardBtn.title = preset.label;
          const svgWrap = createElement('div', 'sm-cover-preset-svg', cardBtn);
          svgWrap.innerHTML = generateBookCoverSvg(profile.metadata, preset.id);
          createElement('span', 'sm-cover-preset-label', cardBtn, preset.label);
          cardBtn.addEventListener('click', () => {
            selectedCoverPreset = preset.id;
            renderRightPane();
          });
        }
        const applyRow = createElement('div', 'markedit-compile-cover-row', studio);
        applyRow.appendChild(createButton(t('Apply Generated Cover'), () => {
          void (async () => {
            const svg = generateBookCoverSvg(profile.metadata, selectedCoverPreset);
            const asset = await rasterizeCoverSvgToAsset(svg, profile.metadata.title);
            pickedCoverAsset = asset;
            profile.metadata.coverImage = asset.fileName;
            profile.options.includeCoverPage = true;
            showCoverStudio = false;
            renderLeftPane();
            renderRightPane();
            statusEl.textContent = 'Generated cover applied.';
          })();
        }, 'markedit-chrome-button markedit-compile-small-btn markedit-compile-primary-btn'));
        applyRow.appendChild(createButton(t('Close'), () => {
          showCoverStudio = false;
          renderRightPane();
        }, 'markedit-chrome-button markedit-compile-small-btn'));
      }

      addTextField(scroll, t('Title'), profile.metadata.title, val => {
        profile.metadata.title = val;
      });
      addTextField(scroll, t('Subtitle'), profile.metadata.subtitle, val => {
        profile.metadata.subtitle = val;
      });
      addTextField(
        scroll,
        t('Authors (comma-separated)'),
        profile.metadata.authors.join(', '),
        val => {
          profile.metadata.authors = val.split(',').map(s => s.trim()).filter(Boolean);
        },
        'Jane Doe, Alex Kim',
      );
      addTextField(scroll, t('Language (BCP-47)'), profile.metadata.language, val => {
        profile.metadata.language = val;
      }, 'ko');
      addTextField(scroll, t('Publisher'), profile.metadata.publisher, val => {
        profile.metadata.publisher = val;
      });
      addTextField(scroll, t('ISBN / UUID'), profile.metadata.identifier, val => {
        profile.metadata.identifier = val;
      });
      addTextField(scroll, t('Rights / Copyright'), profile.metadata.rights, val => {
        profile.metadata.rights = val;
      });

      // Series & volume metadata
      const seriesPair = createElement('div', 'sm-inline-pair', scroll);
      const seriesNameWrap = createElement('label', 'markedit-compile-field', seriesPair);
      createElement('span', 'markedit-compile-label', seriesNameWrap, t('Series Name'));
      const seriesInput = createElement('input', 'markedit-chrome-input', seriesNameWrap);
      seriesInput.type = 'text';
      seriesInput.value = profile.metadata.seriesName ?? '';
      seriesInput.placeholder = t('Optional series');
      seriesInput.addEventListener('input', () => {
        const trimmed = seriesInput.value.trim();
        profile.metadata.seriesName = trimmed.length > 0 ? trimmed : undefined;
      });
      const seriesPosWrap = createElement('label', 'markedit-compile-field', seriesPair);
      createElement('span', 'markedit-compile-label', seriesPosWrap, t('Volume #'));
      const seriesPosInput = createElement('input', 'markedit-chrome-input', seriesPosWrap);
      seriesPosInput.type = 'number';
      seriesPosInput.min = '1';
      seriesPosInput.value = profile.metadata.seriesPosition !== undefined ? String(profile.metadata.seriesPosition) : '';
      seriesPosInput.addEventListener('input', () => {
        const parsed = Number.parseInt(seriesPosInput.value, 10);
        profile.metadata.seriesPosition = Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
      });

      // Contributors (Translator, Editor, Illustrator)
      const contribField = createElement('div', 'markedit-compile-field', scroll);
      const contribHead = createElement('div', 'markedit-compile-section-head', contribField);
      createElement('span', '', contribHead, t('Contributors'));
      contribHead.appendChild(createButton(t('+ Add Contributor'), () => {
        profile.metadata.contributors ??= [];
        profile.metadata.contributors.push({ name: '', role: 'trl' });
        renderRightPane();
      }, 'markedit-chrome-button markedit-compile-small-btn'));
      const contribList = createElement('div', 'sm-contrib-list', contribField);
      (profile.metadata.contributors ?? []).forEach((contrib: EpubContributor, idx: number) => {
        const row = createElement('div', 'sm-contrib-row', contribList);
        const roleSelect = createElement('select', 'markedit-chrome-input', row);
        for (const r of [
          { id: 'aut', label: t('Author') },
          { id: 'trl', label: t('Translator') },
          { id: 'edt', label: t('Editor') },
          { id: 'ill', label: t('Illustrator') },
        ] as const) {
          const o = document.createElement('option');
          o.value = r.id;
          o.textContent = r.label;
          o.selected = contrib.role === r.id;
          roleSelect.appendChild(o);
        }
        roleSelect.addEventListener('change', () => {
          contrib.role = roleSelect.value as EpubContributor['role'];
        });
        const nameInput = createElement('input', 'markedit-chrome-input', row);
        nameInput.type = 'text';
        nameInput.value = contrib.name;
        nameInput.placeholder = t('Name');
        nameInput.addEventListener('input', () => {
          contrib.name = nameInput.value;
        });
        row.appendChild(createButton('×', () => {
          profile.metadata.contributors?.splice(idx, 1);
          renderRightPane();
        }, 'markedit-chrome-button markedit-compile-small-btn'));
      });

      // Accessibility metadata (EPUB 3.3 / EAA / KDP)
      addCheckboxField(
        scroll,
        t('Include Accessibility Metadata (EPUB 3.3 / KDP)'),
        profile.metadata.includeAccessibilityMetadata !== false,
        v => {
          profile.metadata.includeAccessibilityMetadata = v;
        },
      );
      addTextField(scroll, t('Accessibility Summary'), profile.metadata.accessibilitySummary ?? '', val => {
        const trimmed = val.trim();
        profile.metadata.accessibilitySummary = trimmed.length > 0 ? trimmed : undefined;
      }, t('Optional summary for screen readers'));

      // Dedication & Epigraph fields
      const dedWrap = createElement('label', 'markedit-compile-field', scroll);
      createElement('span', 'markedit-compile-label', dedWrap, t('Dedication'));
      const dedArea = document.createElement('textarea');
      dedArea.className = 'markedit-chrome-input sm-compile-textarea';
      dedArea.rows = 2;
      dedArea.value = profile.options.dedicationText ?? '';
      dedArea.placeholder = t('Optional dedication message');
      dedArea.addEventListener('input', () => {
        profile.options.dedicationText = dedArea.value;
      });
      dedWrap.appendChild(dedArea);

      addTextField(scroll, t('Epigraph'), profile.options.epigraphText ?? '', val => {
        profile.options.epigraphText = val;
      }, t('Optional opening quote'));
      addTextField(scroll, t('Epigraph Attribution'), profile.options.epigraphAttribution ?? '', val => {
        profile.options.epigraphAttribution = val;
      }, t('Quote author'));
    } else if (rightTab === 'layout') {
      const chLayout = getEffectiveSectionLayout(profile, 'chapter');
      addTextField(scroll, t('Chapter Numbering'), chLayout.numberingPattern, val => {
        profile.sectionLayouts.chapter = { ...chLayout, numberingPattern: val };
        renderCenterSummary();
      }, 'Chapter {n}. {title}');
      const chStyleField = createElement('label', 'markedit-compile-field', scroll);
      createElement('span', 'markedit-compile-label', chStyleField, t('Chapter Opening Style'));
      const chStyleSelect = createElement('select', 'markedit-chrome-input', chStyleField);
      for (const opt of [
        { id: 'classic', label: 'Classic' },
        { id: 'centered', label: 'Centered' },
        { id: 'ornamental', label: 'Ornamental Rule (✦)' },
        { id: 'dropcap', label: 'Drop Cap' },
      ] as const) {
        const o = document.createElement('option');
        o.value = opt.id;
        o.textContent = t(opt.label);
        o.selected = (profile.options.chapterStyle ?? 'classic') === opt.id;
        chStyleSelect.appendChild(o);
      }
      chStyleSelect.addEventListener('change', () => {
        profile.options.chapterStyle = chStyleSelect.value as 'classic' | 'centered' | 'ornamental' | 'dropcap';
      });
      const wmField = createElement('label', 'markedit-compile-field', scroll);
      createElement('span', 'markedit-compile-label', wmField, t('Writing Mode'));
      const wmSelect = createElement('select', 'markedit-chrome-input', wmField);
      for (const opt of [
        { id: 'horizontal-tb', label: t('Horizontal (LTR)') },
        { id: 'vertical-rl', label: t('CJK Vertical (RTL)') },
      ] as const) {
        const o = document.createElement('option');
        o.value = opt.id;
        o.textContent = opt.label;
        o.selected = (profile.options.writingMode ?? 'horizontal-tb') === opt.id;
        wmSelect.appendChild(o);
      }
      wmSelect.addEventListener('change', () => {
        profile.options.writingMode = wmSelect.value as 'horizontal-tb' | 'vertical-rl';
      });
      addCheckboxField(scroll, t('Include Bibliography ([@citekey])'), profile.options.includeBibliography, v => {
        profile.options.includeBibliography = v;
      });
      addCheckboxField(scroll, t('Include List of Figures & Tables (LOI/LOT)'), profile.options.includeLoiLot !== false, v => {
        profile.options.includeLoiLot = v;
      });
      addCheckboxField(scroll, t('Auto-Generate Colophon Page'), profile.options.autoGenerateColophon === true, v => {
        profile.options.autoGenerateColophon = v;
      });
      const replHead = createElement('div', 'markedit-compile-field', scroll);
      createElement('span', 'markedit-compile-label', replHead, t('Compile Replacements'));
      const replPresets = createElement('div', 'markedit-compile-cover-row', replHead);
      const ensureReplacements = () => {
        profile.options.replacements ??= [];
        return profile.options.replacements;
      };
      replPresets.appendChild(createButton('... → …', () => {
        ensureReplacements().push({ find: '...', replace: '…', enabled: true });
        renderRightPane();
      }, 'markedit-chrome-button markedit-compile-small-btn'));
      replPresets.appendChild(createButton('-- → —', () => {
        ensureReplacements().push({ find: '--', replace: '—', enabled: true });
        renderRightPane();
      }, 'markedit-chrome-button markedit-compile-small-btn'));
      replPresets.appendChild(createButton(t('+ Add Rule'), () => {
        ensureReplacements().push({ find: '', replace: '', enabled: true });
        renderRightPane();
      }, 'markedit-chrome-button markedit-compile-small-btn'));
      const replList = createElement('div', 'sm-replacements-list', replHead);
      (profile.options.replacements ?? []).forEach((rule, idx) => {
        const row = createElement('div', 'sm-replacement-row', replList);
        const cb = createElement('input', '', row);
        cb.type = 'checkbox';
        cb.checked = rule.enabled;
        cb.addEventListener('change', () => { rule.enabled = cb.checked; });
        const findInput = createElement('input', '', row);
        findInput.type = 'text';
        findInput.placeholder = t('Find text');
        findInput.value = rule.find;
        findInput.addEventListener('input', () => { rule.find = findInput.value; });
        const repInput = createElement('input', '', row);
        repInput.type = 'text';
        repInput.placeholder = t('Replace with');
        repInput.value = rule.replace;
        repInput.addEventListener('input', () => { rule.replace = repInput.value; });
        row.appendChild(createButton('×', () => {
          profile.options.replacements?.splice(idx, 1);
          renderRightPane();
        }, 'markedit-chrome-button markedit-compile-small-btn'));
      });
      addCheckboxField(scroll, t('Include Cover Page'), profile.options.includeCoverPage, v => {
        profile.options.includeCoverPage = v;
      });
      addCheckboxField(scroll, t('Show Revision Marks (PDF/HTML)'), profile.options.showRevisionMarks === true, v => {
        profile.options.showRevisionMarks = v;
      });
      addCheckboxField(scroll, t('Include Title Page'), profile.options.includeTitlePage, v => {
        profile.options.includeTitlePage = v;
      });
      addCheckboxField(scroll, t('Include Table of Contents'), profile.options.includeTocPage, v => {
        profile.options.includeTocPage = v;
      });
      const tocDepthField = createElement('label', 'markedit-compile-field', scroll);
      createElement('span', 'markedit-compile-label', tocDepthField, t('TOC Depth'));
      const tocDepthSelect = createElement('select', 'markedit-chrome-input', tocDepthField);
      for (const opt of [
        { val: 1, label: 'H1 (Chapters only)' },
        { val: 2, label: 'H1 – H2' },
        { val: 3, label: 'H1 – H3 (Recommended)' },
      ] as const) {
        const o = document.createElement('option');
        o.value = String(opt.val);
        o.textContent = t(opt.label);
        o.selected = profile.options.tocDepth === opt.val;
        tocDepthSelect.appendChild(o);
      }
      tocDepthSelect.addEventListener('change', () => {
        profile.options.tocDepth = Number(tocDepthSelect.value) as 1 | 2 | 3;
        renderCenterSummary();
      });

      // Chapter split level
      const splitField = createElement('label', 'markedit-compile-field', scroll);
      createElement('span', 'markedit-compile-label', splitField, t('Chapter Split Level'));
      const splitSelect = createElement('select', 'markedit-chrome-input', splitField);
      for (const opt of [
        { val: 0, label: t('By File Only') },
        { val: 1, label: t('Split at H1 (#)') },
        { val: 2, label: t('Split at H1 & H2 (##)') },
      ] as const) {
        const o = document.createElement('option');
        o.value = String(opt.val);
        o.textContent = opt.label;
        o.selected = (profile.options.splitLevel ?? 0) === opt.val;
        splitSelect.appendChild(o);
      }
      splitSelect.addEventListener('change', () => {
        profile.options.splitLevel = Number(splitSelect.value) as 0 | 1 | 2;
        renderCenterSummary();
      });

      // Footnotes mode
      const fnField = createElement('label', 'markedit-compile-field', scroll);
      createElement('span', 'markedit-compile-label', fnField, t('Footnotes Mode'));
      const fnSelect = createElement('select', 'markedit-chrome-input', fnField);
      for (const opt of [
        { id: 'popup', label: t('EPUB 3 Popup Footnotes') },
        { id: 'endnotes', label: t('Collected Endnotes') },
      ] as const) {
        const o = document.createElement('option');
        o.value = opt.id;
        o.textContent = opt.label;
        o.selected = (profile.options.footnoteMode ?? 'popup') === opt.id;
        fnSelect.appendChild(o);
      }
      fnSelect.addEventListener('change', () => {
        profile.options.footnoteMode = fnSelect.value as FootnoteMode;
      });

      // Diagram format
      const diagField = createElement('label', 'markedit-compile-field', scroll);
      createElement('span', 'markedit-compile-label', diagField, t('Diagram Format'));
      const diagSelect = createElement('select', 'markedit-chrome-input', diagField);
      for (const opt of [
        { id: 'png', label: t('PNG (Universal)') },
        { id: 'svg', label: t('SVG (Vector / High-DPI)') },
      ] as const) {
        const o = document.createElement('option');
        o.value = opt.id;
        o.textContent = opt.label;
        o.selected = profile.options.diagramFormat === opt.id;
        diagSelect.appendChild(o);
      }
      diagSelect.addEventListener('change', () => {
        profile.options.diagramFormat = diagSelect.value as 'png' | 'svg';
      });

      // Image optimization controls
      addCheckboxField(scroll, t('Optimize Images for E-Readers'), profile.options.optimizeImages !== false, v => {
        profile.options.optimizeImages = v;
        renderRightPane();
      });
      if (profile.options.optimizeImages !== false) {
        const imgPair = createElement('div', 'sm-inline-pair', scroll);
        const resWrap = createElement('label', 'markedit-compile-field', imgPair);
        createElement('span', 'markedit-compile-label', resWrap, t('Max Resolution'));
        const resSelect = createElement('select', 'markedit-chrome-input', resWrap);
        for (const px of [1200, 1600, 2048] as const) {
          const o = document.createElement('option');
          o.value = String(px);
          o.textContent = `${px}px`;
          o.selected = (profile.options.imageMaxDimension ?? 1600) === px;
          resSelect.appendChild(o);
        }
        resSelect.addEventListener('change', () => {
          profile.options.imageMaxDimension = Number(resSelect.value);
        });
        const qWrap = createElement('label', 'markedit-compile-field', imgPair);
        createElement('span', 'markedit-compile-label', qWrap, t('JPEG Quality'));
        const qSelect = createElement('select', 'markedit-chrome-input', qWrap);
        for (const q of [0.75, 0.85, 0.92] as const) {
          const o = document.createElement('option');
          o.value = String(q);
          o.textContent = `${Math.round(q * 100)}%`;
          o.selected = Math.abs((profile.options.imageQuality ?? 0.85) - q) < 0.02;
          qSelect.appendChild(o);
        }
        qSelect.addEventListener('change', () => {
          profile.options.imageQuality = Number(qSelect.value);
        });
      }

      addCheckboxField(scroll, t('Embed Custom Fonts (fonts/)'), profile.options.embedFonts, v => {
        profile.options.embedFonts = v;
      });
      addCheckboxField(scroll, t('Strip YAML Frontmatter'), profile.options.stripFrontmatter, v => {
        profile.options.stripFrontmatter = v;
      });
      addCheckboxField(scroll, t('Strip HTML Comments'), profile.options.stripHtmlComments, v => {
        profile.options.stripHtmlComments = v;
      });
      addCheckboxField(scroll, t('Strip [!DRAFT] Callouts'), profile.options.stripDraftCallouts, v => {
        profile.options.stripDraftCallouts = v;
      });
      addCheckboxField(scroll, t('Strip ==highlight== Markers'), profile.options.stripHighlights, v => {
        profile.options.stripHighlights = v;
      });
      addCheckboxField(scroll, t('Resolve [[wikilinks]] Internally'), profile.options.resolveWikilinks, v => {
        profile.options.resolveWikilinks = v;
      });
      addCheckboxField(scroll, t('Expand ![[note]] Embeds'), profile.options.expandEmbeds, v => {
        profile.options.expandEmbeds = v;
      });

      const pdfPageField = createElement('label', 'markedit-compile-field', scroll);
      createElement('span', 'markedit-compile-label', pdfPageField, t('PDF Page Size'));
      const pdfSelect = createElement('select', 'markedit-chrome-input', pdfPageField);
      for (const sz of ['A5', 'A4', 'Letter', '6x9'] as const) {
        const o = document.createElement('option');
        o.value = sz;
        o.textContent = sz;
        o.selected = profile.options.pdf.pageSize === sz;
        pdfSelect.appendChild(o);
      }
      pdfSelect.addEventListener('change', () => {
        profile.options.pdf.pageSize = pdfSelect.value as 'A4' | 'Letter' | 'A5' | '6x9';
        applyPaperMargins(profile.options.pdf);
      });
      addTextField(scroll, t('PDF Header'), profile.options.pdf.runningHeader, val => {
        profile.options.pdf.runningHeader = val;
      }, '{bookTitle}');
      addTextField(scroll, t('PDF Footer'), profile.options.pdf.runningFooter, val => {
        profile.options.pdf.runningFooter = val;
      }, '{page} / {pages}');
      addTextField(scroll, t('PDF Watermark'), profile.options.pdf.watermarkText ?? '', val => {
        profile.options.pdf.watermarkText = val;
      }, t('e.g. DRAFT, CONFIDENTIAL'));
    } else if (rightTab === 'device') {
      const wrap = createElement('div', 'sm-device-preview-wrap', scroll);
      const controls = createElement('div', 'sm-device-controls', wrap);

      const seg = createElement('div', 'sm-authoring-seg', controls);
      const devices: Array<{ id: 'kindle' | 'ipad' | 'phone' | 'print6x9'; label: string; w: number; h: number; paper?: boolean }> = [
        { id: 'kindle', label: 'Kindle 6"', w: 320, h: 440 },
        { id: 'ipad', label: 'iPad', w: 390, h: 500 },
        { id: 'phone', label: 'Phone', w: 270, h: 470 },
        { id: 'print6x9', label: '6×9', w: 340, h: 500, paper: true },
      ];
      for (const dev of devices) {
        seg.appendChild(createButton(dev.label, () => {
          previewDevice = dev.id;
          renderRightPane();
        }, `sm-authoring-seg-btn${previewDevice === dev.id ? ' is-active' : ''}`));
      }

      const subBar = createElement('div', 'sm-device-subbar', controls);
      const themeSeg = createElement('div', 'sm-authoring-seg', subBar);
      for (const th of [
        { id: 'light', label: t('Light') },
        { id: 'sepia', label: t('Sepia') },
        { id: 'dark', label: t('Dark') },
      ] as const) {
        themeSeg.appendChild(createButton(th.label, () => {
          previewTheme = th.id;
          renderRightPane();
        }, `sm-authoring-seg-btn${previewTheme === th.id ? ' is-active' : ''}`));
      }
      const fontCtrl = createElement('div', 'sm-device-font-ctrl', subBar);
      fontCtrl.appendChild(createButton('A-', () => {
        previewFontScale = Math.max(80, previewFontScale - 10);
        renderRightPane();
      }, 'markedit-compile-icon-btn'));
      createElement('span', 'sm-device-font-label', fontCtrl, `${previewFontScale}%`);
      fontCtrl.appendChild(createButton('A+', () => {
        previewFontScale = Math.min(150, previewFontScale + 10);
        renderRightPane();
      }, 'markedit-compile-icon-btn'));

      // Build selectable preview targets (Cover, Title Page, Dedication, TOC, chapters/splits, and Colophon)
      interface PreviewOption { key: string; label: string; kind: 'cover' | 'title' | 'dedication' | 'toc' | 'colophon' | 'md'; markdown?: string }
      const optionsList: PreviewOption[] = [];
      if (pickedCoverAsset !== null) {
        optionsList.push({ key: 'cover', label: t('Cover Page'), kind: 'cover' });
      }
      if (profile.options.includeTitlePage) {
        optionsList.push({ key: 'title', label: t('Title Page'), kind: 'title' });
      }
      if ((profile.options.dedicationText?.trim() ?? '').length > 0 || (profile.options.epigraphText?.trim() ?? '').length > 0) {
        optionsList.push({ key: 'dedication', label: t('Dedication'), kind: 'dedication' });
      }
      if (profile.options.includeTocPage) {
        optionsList.push({ key: 'toc', label: t('Table of Contents'), kind: 'toc' });
      }
      const includedItems = [...profile.frontMatter, ...profile.body, ...profile.backMatter].filter(i => i.include);
      const splitLevel = profile.options.splitLevel ?? 0;
      includedItems.forEach((item, itemIdx) => {
        const raw = sourceMap.get(normalizeRelPosix(item.path)) ?? '';
        const { body } = extractFrontmatter(raw);
        if (splitLevel === 1 || splitLevel === 2) {
          const parts = splitMarkdownByHeadingLevel(body, splitLevel);
          parts.forEach((p, pIdx) => {
            optionsList.push({
              key: `ch-${itemIdx}-${pIdx}`,
              label: p.title.length > 0 ? p.title : `${item.path} (${pIdx + 1})`,
              kind: 'md',
              markdown: p.markdown,
            });
          });
        } else {
          const label = item.titleOverride ?? item.path.split('/').pop() ?? item.path;
          optionsList.push({ key: `ch-${itemIdx}`, label, kind: 'md', markdown: body });
        }
      });
      if (profile.options.autoGenerateColophon === true) {
        optionsList.push({ key: 'colophon', label: t('Colophon'), kind: 'colophon' });
      }

      const firstMd: PreviewOption | undefined = optionsList.find(o => o.kind === 'md') ?? (optionsList.length > 0 ? optionsList[0] : undefined);
      if (previewChapterKey === 'first' || !optionsList.some(o => o.key === previewChapterKey)) {
        previewChapterKey = firstMd !== undefined ? firstMd.key : 'empty';
      }
      const chapterSelect = createElement('select', 'markedit-chrome-input sm-device-chapter-select', controls);
      for (const opt of optionsList) {
        const o = document.createElement('option');
        o.value = opt.key;
        o.textContent = opt.label;
        o.selected = opt.key === previewChapterKey;
        chapterSelect.appendChild(o);
      }
      chapterSelect.addEventListener('change', () => {
        previewChapterKey = chapterSelect.value;
        renderRightPane();
      });

      const spec = devices.find(d => d.id === previewDevice) ?? devices[0];
      const frame = createElement('div', `sm-device-frame${spec.paper === true ? ' is-paper' : ''}`, wrap);
      frame.style.width = `${spec.w}px`;
      frame.style.height = `${spec.h}px`;
      const iframe = document.createElement('iframe');
      iframe.className = 'sm-device-iframe';
      iframe.setAttribute('sandbox', 'allow-same-origin');
      iframe.title = 'EPUB Device Preview';
      frame.appendChild(iframe);

      const themeBg = previewTheme === 'dark' ? '#17181c' : previewTheme === 'sepia' ? '#f4ecd8' : '#ffffff';
      const themeFg = previewTheme === 'dark' ? '#e4e6eb' : previewTheme === 'sepia' ? '#3d3122' : '#1a1a1a';
      const bookCss = buildCompileCss(profile.stylePreset, {
        language: profile.metadata.language,
        chapterStyle: profile.options.chapterStyle,
        storeTarget: profile.options.storeTarget,
        writingMode: profile.options.writingMode,
      });
      const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const selected = optionsList.find(o => o.key === previewChapterKey);

      const applySrcDoc = (innerHtml: string) => {
        iframe.srcdoc = `<!DOCTYPE html><html lang="${esc(profile.metadata.language || 'ko')}"><head><meta charset="utf-8"/><style>${bookCss}
html, body { background: ${themeBg}; color: ${themeFg}; font-size: ${previewFontScale}%; padding: 14px 16px; box-sizing: border-box; }
</style></head><body>${innerHtml}</body></html>`;
      };

      const mySeq = ++previewRenderSeq;
      if (selected === undefined) {
        applySrcDoc(`<p>${esc(t('Include at least one file to preview.'))}</p>`);
      } else if (selected.kind === 'cover' && pickedCoverAsset !== null) {
        applySrcDoc(`<div class="sm-cover-svg"><img src="data:${esc(pickedCoverAsset.mimeType)};base64,${pickedCoverAsset.base64Data}" alt="${esc(profile.metadata.title)}" style="max-width:100%;max-height:92vh;object-fit:contain;margin:0 auto;display:block;"/></div>`);
      } else if (selected.kind === 'title') {
        const metaLine = [profile.metadata.publisher, profile.metadata.date, profile.metadata.rights].filter(Boolean).map(esc).join('<br/>');
        applySrcDoc(`<div class="sm-titlepage"><h1 class="sm-book-title">${esc(profile.metadata.title)}</h1>${profile.metadata.subtitle ? `<p class="sm-book-subtitle">${esc(profile.metadata.subtitle)}</p>` : ''}${profile.metadata.authors.length > 0 ? `<p class="sm-book-authors">${esc(profile.metadata.authors.join(', '))}</p>` : ''}${metaLine ? `<p class="sm-book-meta">${metaLine}</p>` : ''}</div>`);
      } else if (selected.kind === 'dedication') {
        applySrcDoc(buildDedicationHtml(profile.options.dedicationText ?? '', profile.options.epigraphText, profile.options.epigraphAttribution));
      } else if (selected.kind === 'colophon') {
        applySrcDoc(buildColophonHtml(profile.metadata));
      } else if (selected.kind === 'toc') {
        const toc = buildTocPreview(profile, sourceMap);
        const listHtml = toc.entries.map(e => `<li style="margin-left:${(e.level - 1) * 1.1}em;">${esc(e.title)}</li>`).join('');
        applySrcDoc(`<nav id="toc"><h1>${profile.metadata.language.toLowerCase().startsWith('ko') ? '목차' : 'Contents'}</h1><ol>${listHtml}</ol></nav>`);
      } else {
        const md = transformRubySyntax(selected.markdown ?? '');
        void (async () => {
          try {
            const engine = getActiveMarkdownRenderer();
            const rawHtml = engine.renderAsync !== undefined
              ? await engine.renderAsync(md)
              : engine.render(md);
            if (mySeq !== previewRenderSeq) {
              return;
            }
            const { xhtml } = htmlToStrictXhtml(rawHtml, {
              epubVersion: profile.format === 'epub2' ? '2' : '3',
              sectionId: 'preview',
              footnoteMode: profile.options.footnoteMode ?? 'popup',
            });
            applySrcDoc(xhtml);
          } catch {
            if (mySeq === previewRenderSeq) {
              applySrcDoc(`<pre>${esc(md.slice(0, 1200))}</pre>`);
            }
          }
        })();
      }
    } else {
      const report = runEpubPreflight(profile, sourceMap, undefined, lastResult?.preflight);
      const scoreClass = report.score >= 85 ? 'is-good' : report.score >= 60 ? 'is-warn' : 'is-bad';
      const card = createElement('div', `sm-preflight-card ${scoreClass}`, scroll);
      createElement('div', 'sm-preflight-score', card, `${report.score}`);
      const cardMeta = createElement('div', 'sm-preflight-meta', card);
      createElement('div', 'sm-preflight-title', cardMeta, t('Preflight Score'));
      createElement('div', 'sm-preflight-counts', cardMeta, `${report.errorCount} err · ${report.warnCount} warn · ${report.passCount} pass`);
      if (lastResult?.ok === true) {
        const verifiedErr = (lastResult.preflight ?? []).filter(i => i.severity === 'error').length;
        createElement(
          'div',
          `sm-preflight-verified${verifiedErr > 0 ? ' is-err' : ''}`,
          cardMeta,
          verifiedErr === 0 ? t('EPUB XML & Links Verified ✓') : `${verifiedErr} XML error(s)`,
        );
      }

      const categoryLabel = (cat: string) => {
        if (cat === 'accessibility') return 'A11Y';
        return cat.toUpperCase();
      };
      const nonPass = report.items.filter(i => i.severity !== 'pass');
      const passItems = report.items.filter(i => i.severity === 'pass');
      createElement('div', 'markedit-compile-subhead', scroll, `${t('Preflight Checks')} (${nonPass.length} issues / ${passItems.length} ok)`);
      for (const item of [...nonPass, ...passItems]) {
        const row = createElement('div', `markedit-compile-diag is-${item.severity}`, scroll);
        row.dataset.code = item.code;
        createElement('span', `sm-preflight-badge is-${item.category}`, row, categoryLabel(item.category));
        createElement('span', 'sm-preflight-msg', row, item.message);
      }

      const toc = buildTocPreview(profile, sourceMap);
      createElement('div', 'markedit-compile-subhead', scroll, `${t('TOC Preview')} (${toc.entries.length})`);
      const tocList = createElement('ul', 'markedit-compile-toc-preview', scroll);
      for (const entry of toc.entries) {
        const li = createElement('li', `is-level-${entry.level}`, tocList, entry.title);
        li.title = entry.path;
      }

      if (lastResult !== null) {
        createElement(
          'div',
          'markedit-compile-empty',
          scroll,
          lastResult.ok ? `Last build: ${lastResult.outputPath ?? 'ok'}` : t('Last build failed.'),
        );
      }
    }
  };

  const renderStaticChromeText = () => {
    titleEl.textContent = `${t('Compile Folder as Book')} — ${folderBaseName(folderPath)}`;
    for (const mt of mobileTabs) {
      const btn = mobileTabButtons.get(mt.id);
      if (btn !== undefined) {
        btn.textContent = t(mt.label);
      }
    }
    saveBtn.textContent = t('Save Profile');
    cancelBtn.textContent = t('Cancel');
    compileBtn.textContent = t('Compile…');
  };

  const renderAll = () => {
    renderStaticChromeText();
    renderLeftPane();
    renderCenterPane();
    renderRightPane();
  };

  const onLanguageChanged = () => {
    renderAll();
  };
  window.addEventListener('markedit-language-changed', onLanguageChanged);

  backdrop.addEventListener('click', ev => {
    if (ev.target === backdrop) {
      close();
    }
  });

  renderAll();
  void (async () => {
    config = await loadWorkspaceCompileConfig(folderPath);
    initializedCollapsedForProfileId = null;
    centerViewMode = hasCompileSubfolders(getActiveProfile(config)) ? 'tree' : 'binder';
    await Promise.all([loadSourcesPreview(), loadExistingCoverPreview()]);
    syncMetadataFromFrontmatter(getActiveProfile(config), sourceMap, false);
    renderAll();
    statusEl.textContent = folderPath !== null
      ? t('Ready to compile.')
      : t('Single-document mode (open a folder for multi-chapter books).');
  })();

  return {
    element: backdrop,
    focus() {
      compileBtn.focus();
    },
    close,
  };
}
