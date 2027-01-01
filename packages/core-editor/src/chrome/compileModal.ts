import { getDocumentPath } from '../common/documentPath';
import { getEditorText } from '../core';
import {
  buildTocPreview,
  cloneDefaultSectionLayouts,
  createDefaultCompileConfig,
  defaultProfileNameForFormat,
  getEffectiveSectionLayout,
  isDefaultProfileName,
  normalizeRelPosix,
  runCompileDiagnostics,
  runCompilePipeline,
  sanitizeOutputFileName,
  syncProfileWithWorkspaceFiles,
  type CompileAssetPayload,
  type CompileConfig,
  type CompileFormat,
  type CompileGroup,
  type CompileItem,
  type CompileProfile,
  type CompileResult,
  type CompileStylePreset,
  type SectionType,
} from './compileEngine';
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

const FORMAT_OPTIONS: { id: CompileFormat; label: string; badge?: string }[] = [
  { id: 'epub', label: 'EPUB 3' },
  { id: 'epub2', label: 'EPUB 2' },
  { id: 'kepub', label: 'KEPUB (Kobo)' },
  { id: 'fb2', label: 'FB2 (FictionBook 2)' },
  { id: 'mobi', label: 'MOBI (Kindle)' },
  { id: 'pdf', label: 'Export PDF' },
  { id: 'html', label: 'Standalone HTML' },
  { id: 'markdown', label: 'Merged Markdown (.md)' },
  { id: 'docx', label: 'Word (.docx)', badge: 'Pandoc' },
  { id: 'hwpx', label: 'Hangul (.hwpx)', badge: 'Pandoc' },
];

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
    backdrop.remove();
    options.onClose();
  };

  const titleRow = createElement('div', 'markedit-compile-header', dialog);
  const titleEl = createElement(
    'div',
    'markedit-compile-title',
    titleRow,
    `Compile Book — ${folderBaseName(folderPath)}`,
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
  for (const t of mobileTabs) {
    const btn = createButton(t.label, () => {
      activeMobileTab = t.id;
      syncMobileTabState();
    }, 'markedit-compile-mobile-tab');
    mobileTabBar.appendChild(btn);
    mobileTabButtons.set(t.id, btn);
  }

  const body = createElement('div', 'markedit-compile-body', dialog);
  const leftPane = createElement('aside', 'markedit-compile-pane markedit-compile-left', body);
  const centerPane = createElement('section', 'markedit-compile-pane markedit-compile-center', body);
  const rightPane = createElement('aside', 'markedit-compile-pane markedit-compile-right', body);

  const footer = createElement('div', 'markedit-compile-footer', dialog);
  const footerLeft = createElement('div', 'markedit-compile-footer-left', footer);
  const statusEl = createElement('div', 'markedit-compile-status', footerLeft, 'Loading compile profile…');
  const progressBar = createElement('div', 'markedit-compile-progress', footerLeft);
  const progressFill = createElement('div', 'markedit-compile-progress-fill', progressBar);
  progressBar.style.display = 'none';

  const footerActions = createElement('div', 'markedit-compile-footer-actions', footer);
  const saveBtn = createButton('Save Profile', () => {
    void persistConfig();
  }, 'markedit-chrome-button');
  const cancelBtn = createButton('Cancel', close, 'markedit-chrome-button');
  const compileBtn = createButton('Compile…', () => {
    void runCompileAction();
  }, 'markedit-chrome-button markedit-compile-primary-btn');
  footerActions.append(saveBtn, cancelBtn, compileBtn);

  const resultBanner = createElement('div', 'markedit-compile-result', dialog);
  resultBanner.style.display = 'none';

  let config: CompileConfig = createDefaultCompileConfig(folderBaseName(folderPath), [], getDocumentPath());
  let rightTab: 'metadata' | 'layout' | 'check' = 'metadata';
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
        btns.appendChild(createButton('Share / Books', () => {
          void inv?.('compile_open_output', { path: targetPath, action: 'share' });
        }, 'markedit-chrome-button'));
      } else {
        btns.appendChild(createButton('Open', () => {
          void inv?.('compile_open_output', { path: targetPath, action: 'open' });
        }, 'markedit-chrome-button'));
        btns.appendChild(createButton('Reveal', () => {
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
        ? 'Cancelled'
        : res.ok
          ? (res.warnings.length > 0 ? `Done (${res.warnings.length} warning(s))` : 'Compile complete')
          : 'Compile failed';
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      showResultBanner({ ok: false, warnings: [message] });
      statusEl.textContent = 'Compile failed';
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
    createElement('span', '', profHeader, 'Profiles');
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
      createElement('span', 'markedit-compile-badge', row, p.format.toUpperCase());
      row.addEventListener('click', () => {
        config.activeProfileId = p.id;
        initializedCollapsedForProfileId = null;
        centerViewMode = hasCompileSubfolders(p) ? 'tree' : 'binder';
        renderAll();
      });
    }

    if (config.profiles.length > 1) {
      const delRow = createElement('div', 'markedit-compile-field', leftPane);
      const delBtn = createButton('Delete Active Profile', () => {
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
    createElement('span', 'markedit-compile-label', nameField, 'Profile Name');
    const nameInput = createElement('input', 'markedit-chrome-input', nameField);
    nameInput.type = 'text';
    nameInput.value = profile.name;
    nameInput.addEventListener('input', () => {
      profile.name = nameInput.value;
    });

    // Format selector
    const fmtField = createElement('label', 'markedit-compile-field', leftPane);
    createElement('span', 'markedit-compile-label', fmtField, 'Output Format');
    const fmtSelect = createElement('select', 'markedit-chrome-input', fmtField);
    for (const opt of FORMAT_OPTIONS) {
      const o = document.createElement('option');
      o.value = opt.id;
      const mobilePandoc = (opt.id === 'docx' || opt.id === 'hwpx') && isAppleMobileHost();
      o.textContent = mobilePandoc ? `${opt.label} (Desktop Only)` : opt.badge !== undefined ? `${opt.label} · ${opt.badge}` : opt.label;
      o.selected = opt.id === profile.format;
      fmtSelect.appendChild(o);
    }
    fmtSelect.addEventListener('change', () => {
      const nextFormat = fmtSelect.value as CompileFormat;
      if (isDefaultProfileName(profile.name)) {
        profile.name = defaultProfileNameForFormat(nextFormat);
      }
      profile.format = nextFormat;
      profile.outputFileName = sanitizeOutputFileName(profile.metadata.title, nextFormat);
      renderAll();
    });

    // Preset selector
    const presetField = createElement('label', 'markedit-compile-field', leftPane);
    createElement('span', 'markedit-compile-label', presetField, 'Style Preset');
    const presetSelect = createElement('select', 'markedit-chrome-input', presetField);
    for (const opt of PRESET_OPTIONS) {
      const o = document.createElement('option');
      o.value = opt.id;
      o.textContent = opt.label;
      o.selected = opt.id === profile.stylePreset;
      presetSelect.appendChild(o);
    }
    presetSelect.addEventListener('change', () => {
      profile.stylePreset = presetSelect.value as CompileStylePreset;
    });

    if (profile.format === 'pdf') {
      const pdfBox = createElement('div', 'markedit-compile-pdf-box', leftPane);
      createElement('div', 'markedit-compile-section-head', pdfBox, 'PDF 머리글 · 바닥글 · 워터마크');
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
      for (const oDef of [{ id: 'portrait', label: '세로' }, { id: 'landscape', label: '가로' }] as const) {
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
      createElement('span', 'markedit-compile-label', hField, '머리글 (Header)');
      const hRow = createElement('div', 'markedit-compile-pdf-align-row', hField);
      const hInput = createElement('input', 'markedit-chrome-input', hRow);
      hInput.type = 'text';
      hInput.value = pdfOpts.runningHeader;
      hInput.placeholder = '{bookTitle}';
      hInput.addEventListener('input', () => {
        pdfOpts.runningHeader = hInput.value;
      });
      const hAlign = createElement('select', 'markedit-chrome-input markedit-compile-align-select', hRow);
      for (const a of [{ id: 'left', label: '좌' }, { id: 'center', label: '중' }, { id: 'right', label: '우' }] as const) {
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
      createElement('span', 'markedit-compile-label', fField, '바닥글 (Footer)');
      const fRow = createElement('div', 'markedit-compile-pdf-align-row', fField);
      const fInput = createElement('input', 'markedit-chrome-input', fRow);
      fInput.type = 'text';
      fInput.value = pdfOpts.runningFooter;
      fInput.placeholder = '{page} / {pages}';
      fInput.addEventListener('input', () => {
        pdfOpts.runningFooter = fInput.value;
      });
      const fAlign = createElement('select', 'markedit-chrome-input markedit-compile-align-select', fRow);
      for (const a of [{ id: 'left', label: '좌' }, { id: 'center', label: '중' }, { id: 'right', label: '우' }] as const) {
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
      createElement('span', '', skipRow, '첫 페이지 머리글/바닥글 숨김');

      const wmField = createElement('label', 'markedit-compile-field', pdfBox);
      createElement('span', 'markedit-compile-label', wmField, '워터마크 (Watermark)');
      const wmInput = createElement('input', 'markedit-chrome-input', wmField);
      wmInput.type = 'text';
      wmInput.value = pdfOpts.watermarkText ?? '';
      wmInput.placeholder = '예: DRAFT, 대외비';
      wmInput.addEventListener('input', () => {
        pdfOpts.watermarkText = wmInput.value;
      });

      createElement('div', 'markedit-compile-pdf-hint', pdfBox, '토큰: {bookTitle}, {title}, {page}, {pages}, {date}');
    }

    // Quick Cover selector (always visible in Format/Left pane)
    const miniCoverField = createElement('div', 'markedit-compile-field', leftPane);
    createElement('span', 'markedit-compile-label', miniCoverField, '표지 이미지 (Cover)');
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
        ? '표지 변경…'
        : '표지 선택…',
      openCoverPicker,
      'markedit-chrome-button markedit-compile-small-btn',
    ));
    if (pickedCoverAsset !== null || (profile.metadata.coverImage ?? '').length > 0) {
      miniCoverRow.appendChild(createButton('제거', removeCoverImage, 'markedit-chrome-button markedit-compile-small-btn'));
    }

    // Output filename
    const fileField = createElement('label', 'markedit-compile-field', leftPane);
    createElement('span', 'markedit-compile-label', fileField, 'Output File');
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
      o.textContent = opt.label;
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

    const onlyBtn = createButton('이 폴더만', () => {
      selectOnlyCompileFolder(profile, node.path);
      expandFolderAndAncestors(node.path);
      renderCenterPane();
      renderRightPane();
    }, 'markedit-compile-only-btn');
    onlyBtn.title = '이 폴더의 파일만 선택하고 나머지 해제';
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
      createElement('div', 'markedit-compile-empty', container, 'No files in this project.');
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
      createElement('div', 'markedit-compile-empty', list, 'No files in this section.');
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
        o.textContent = opt.label;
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
    const diags = runCompileDiagnostics(profile, sourceMap);
    const errors = diags.filter(d => d.severity === 'error').length;
    const warnings = diags.filter(d => d.severity === 'warning').length;
    centerSummaryEl.textContent = `${toc.chapterCount} chapter(s) · ${toc.totalWords.toLocaleString()} words · ~${toc.estPages}p · ${errors} err / ${warnings} warn`;
  };

  const renderCenterPane = () => {
    const prevScroll = centerPane.querySelector<HTMLElement>('.markedit-compile-center-scroll');
    const savedScrollTop = prevScroll?.scrollTop ?? 0;

    centerPane.innerHTML = '';
    const profile = getActiveProfile(config);
    const head = createElement('div', 'markedit-compile-section-head', centerPane);
    createElement('span', '', head, 'Contents (Binder)');
    const syncBtn = createButton('Sync Folder', () => {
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
    const treeBtn = createButton('폴더 트리', () => {
      centerViewMode = 'tree';
      renderCenterPane();
    }, `markedit-compile-view-btn${centerViewMode === 'tree' ? ' is-active' : ''}`);
    treeBtn.dataset.view = 'tree';
    const binderBtn = createButton('그룹 순서', () => {
      centerViewMode = 'binder';
      renderCenterPane();
    }, `markedit-compile-view-btn${centerViewMode === 'binder' ? ' is-active' : ''}`);
    binderBtn.dataset.view = 'binder';
    viewToggle.append(treeBtn, binderBtn);

    const bulkActions = createElement('div', 'markedit-compile-bulk-actions', toolbar);
    bulkActions.appendChild(createButton('전체 선택', () => {
      setAllCompileItemsIncluded(profile, true);
      renderCenterPane();
      renderRightPane();
    }, 'markedit-chrome-button markedit-compile-small-btn'));
    bulkActions.appendChild(createButton('전체 해제', () => {
      setAllCompileItemsIncluded(profile, false);
      renderCenterPane();
      renderRightPane();
    }, 'markedit-chrome-button markedit-compile-small-btn'));

    if (centerViewMode === 'tree') {
      const root = buildCompileFolderTree(profile);
      const allPaths = collectFolderPaths(root);
      if (allPaths.length > 0) {
        const anyExpanded = allPaths.some(p => !collapsedFolders.has(p));
        bulkActions.appendChild(createButton(anyExpanded ? '모두 접기' : '모두 펼침', () => {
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
      renderGroupSection('frontMatter', 'Front Matter', scroll);
      renderGroupSection('body', 'Body', scroll);
      renderGroupSection('backMatter', 'Back Matter', scroll);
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
    const rTabs: { id: 'metadata' | 'layout' | 'check'; label: string }[] = [
      { id: 'metadata', label: 'Metadata' },
      { id: 'layout', label: 'Layout' },
      { id: 'check', label: 'Check & TOC' },
    ];
    for (const rt of rTabs) {
      const btn = createButton(rt.label, () => {
        rightTab = rt.id;
        renderRightPane();
      }, `markedit-compile-right-tab${rightTab === rt.id ? ' is-active' : ''}`);
      tabBar.appendChild(btn);
    }

    const scroll = createElement('div', 'markedit-compile-right-scroll', rightPane);
    if (rightTab === 'metadata') {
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
        createElement('span', 'markedit-compile-cover-empty-text', coverThumb, '표지 선택');
      }
      coverThumb.addEventListener('click', openCoverPicker);

      const coverControls = createElement('div', 'markedit-compile-cover-controls', coverSection);
      createElement('div', 'markedit-compile-label', coverControls, '표지 이미지 (Book Cover)');
      const coverBtnRow = createElement('div', 'markedit-compile-cover-row', coverControls);
      coverBtnRow.appendChild(createButton(
        pickedCoverAsset !== null || (profile.metadata.coverImage ?? '').length > 0
          ? '표지 변경…'
          : '표지 이미지 선택…',
        openCoverPicker,
        'markedit-chrome-button markedit-compile-small-btn markedit-compile-primary-btn',
      ));
      if (pickedCoverAsset !== null || (profile.metadata.coverImage ?? '').length > 0) {
        coverBtnRow.appendChild(createButton('제거', removeCoverImage, 'markedit-chrome-button markedit-compile-small-btn'));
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

      addTextField(scroll, 'Title', profile.metadata.title, val => {
        profile.metadata.title = val;
      });
      addTextField(scroll, 'Subtitle', profile.metadata.subtitle, val => {
        profile.metadata.subtitle = val;
      });
      addTextField(
        scroll,
        'Authors (comma-separated)',
        profile.metadata.authors.join(', '),
        val => {
          profile.metadata.authors = val.split(',').map(s => s.trim()).filter(Boolean);
        },
        '홍길동, Jane Doe',
      );
      addTextField(scroll, 'Language (BCP-47)', profile.metadata.language, val => {
        profile.metadata.language = val;
      }, 'ko');
      addTextField(scroll, 'Publisher', profile.metadata.publisher, val => {
        profile.metadata.publisher = val;
      });
      addTextField(scroll, 'ISBN / UUID', profile.metadata.identifier, val => {
        profile.metadata.identifier = val;
      });
      addTextField(scroll, 'Rights / Copyright', profile.metadata.rights, val => {
        profile.metadata.rights = val;
      });
    } else if (rightTab === 'layout') {
      const chLayout = getEffectiveSectionLayout(profile, 'chapter');
      addTextField(scroll, 'Chapter Numbering', chLayout.numberingPattern, val => {
        profile.sectionLayouts.chapter = { ...chLayout, numberingPattern: val };
        renderCenterSummary();
      }, '제{n}장. {title}');
      addCheckboxField(scroll, 'Include Cover Page', profile.options.includeCoverPage, v => {
        profile.options.includeCoverPage = v;
      });
      addCheckboxField(scroll, 'Include Title Page', profile.options.includeTitlePage, v => {
        profile.options.includeTitlePage = v;
      });
      addCheckboxField(scroll, 'Include Table of Contents', profile.options.includeTocPage, v => {
        profile.options.includeTocPage = v;
      });
      const tocDepthField = createElement('label', 'markedit-compile-field', scroll);
      createElement('span', 'markedit-compile-label', tocDepthField, 'TOC Depth (목차 깊이)');
      const tocDepthSelect = createElement('select', 'markedit-chrome-input', tocDepthField);
      for (const opt of [
        { val: 1, label: 'H1 (장 제목만)' },
        { val: 2, label: 'H1 – H2' },
        { val: 3, label: 'H1 – H3 (권장)' },
      ] as const) {
        const o = document.createElement('option');
        o.value = String(opt.val);
        o.textContent = opt.label;
        o.selected = profile.options.tocDepth === opt.val;
        tocDepthSelect.appendChild(o);
      }
      tocDepthSelect.addEventListener('change', () => {
        profile.options.tocDepth = Number(tocDepthSelect.value) as 1 | 2 | 3;
        renderCenterSummary();
      });
      addCheckboxField(scroll, 'Strip YAML Frontmatter', profile.options.stripFrontmatter, v => {
        profile.options.stripFrontmatter = v;
      });
      addCheckboxField(scroll, 'Strip HTML Comments', profile.options.stripHtmlComments, v => {
        profile.options.stripHtmlComments = v;
      });
      addCheckboxField(scroll, 'Strip [!DRAFT] Callouts', profile.options.stripDraftCallouts, v => {
        profile.options.stripDraftCallouts = v;
      });
      addCheckboxField(scroll, 'Strip ==highlight== Markers', profile.options.stripHighlights, v => {
        profile.options.stripHighlights = v;
      });
      addCheckboxField(scroll, 'Resolve [[wikilinks]] Internally', profile.options.resolveWikilinks, v => {
        profile.options.resolveWikilinks = v;
      });
      addCheckboxField(scroll, 'Expand ![[note]] Embeds', profile.options.expandEmbeds, v => {
        profile.options.expandEmbeds = v;
      });

      const pdfPageField = createElement('label', 'markedit-compile-field', scroll);
      createElement('span', 'markedit-compile-label', pdfPageField, 'PDF Page Size');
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
      addTextField(scroll, 'PDF 머리글 (Header)', profile.options.pdf.runningHeader, val => {
        profile.options.pdf.runningHeader = val;
      }, '{bookTitle}');
      addTextField(scroll, 'PDF 바닥글 (Footer)', profile.options.pdf.runningFooter, val => {
        profile.options.pdf.runningFooter = val;
      }, '{page} / {pages}');
      addTextField(scroll, 'PDF 워터마크 (Watermark)', profile.options.pdf.watermarkText ?? '', val => {
        profile.options.pdf.watermarkText = val;
      }, '예: DRAFT, 대외비');
    } else {
      const diags = runCompileDiagnostics(profile, sourceMap);
      createElement('div', 'markedit-compile-subhead', scroll, `Diagnostics (${diags.length})`);
      if (diags.length === 0) {
        createElement('div', 'markedit-compile-empty', scroll, 'No errors or warnings found.');
      } else {
        for (const d of diags) {
          const item = createElement(
            'div',
            `markedit-compile-diag is-${d.severity}`,
            scroll,
            `[${d.severity.toUpperCase()}] ${d.message}`,
          );
          item.dataset.code = d.code;
        }
      }

      const toc = buildTocPreview(profile, sourceMap);
      createElement('div', 'markedit-compile-subhead', scroll, `TOC Preview (${toc.entries.length})`);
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
          lastResult.ok ? `Last build: ${lastResult.outputPath ?? 'ok'}` : 'Last build failed.',
        );
      }
    }
  };

  const renderAll = () => {
    renderLeftPane();
    renderCenterPane();
    renderRightPane();
  };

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
    renderAll();
    statusEl.textContent = folderPath !== null
      ? 'Ready to compile.'
      : 'Single-document mode (open a folder for multi-chapter books).';
  })();

  return {
    element: backdrop,
    focus() {
      compileBtn.focus();
    },
    close,
  };
}
