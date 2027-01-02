import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import {
  SUPPORTED_UI_LANGUAGES,
  getUiLanguage,
  setUiLanguage,
  t,
  type UiLanguage,
} from '../src/chrome/i18n';
import * as editor from './utils/editor';
import { setDocumentPath } from '../src/common/documentPath';
import { initDocumentTabs, openToolsMenu, resetTabsForTesting } from '../src/chrome/documentTabs';
import { installSuperbookSidebar } from '../src/chrome/superbookSidebar';
import { showImageViewerForPath } from '../src/chrome/imageViewerPane';
import { renderBookmarksPanel } from '../src/chrome/bookmarksPanel';
import { renderLinks } from '../src/chrome/linksPanel';
import { renderSearch } from '../src/chrome/searchPanel';
import { createFindBar } from '../src/chrome/findBar';
import { initStatusBar, updateStatusBar } from '../src/chrome/statusBar';
import { createSettingsModal } from '../src/chrome/settingsModal';
import { createExtensionsModal } from '../src/chrome/extensionsModal';
import { createCommandPalette } from '../src/chrome/commandPalette';
import { createTocPopover } from '../src/chrome/tocPopover';
import { createStatisticsPopover } from '../src/chrome/statisticsPopover';
import { createGotoLinePrompt } from '../src/chrome/gotoLine';
import { createAlertModal } from '../src/chrome/alertModal';
import { createPromptModal } from '../src/chrome/promptModal';
import { createAboutModal, createLicensesModal } from '../src/chrome/aboutModal';
import { createFrontmatterModal } from '../src/chrome/frontmatterCard';
import { createDiagnosticsModal } from '../src/chrome/diagnosticsModal';
import { createGraphModal } from '../src/chrome/graphModal';
import { createVersionHistoryModal } from '../src/chrome/versionHistoryModal';
import { createTemplateModal } from '../src/chrome/templateModal';
import { createExternalChangeModal } from '../src/chrome/externalChangeModal';
import { createSlideDeckOverlay } from '../src/chrome/slidePreview';
import { createPdfExportModal } from '../src/chrome/pdfExportModal';
import { createImageExportModal } from '../src/chrome/imageExportModal';
import { renderGit } from '../src/chrome/gitPanel';
import { createGitCloneModal, parseAndNormalizeGitRepoInput } from '../src/chrome/gitCloneModal';
import { createGitSettingsModal } from '../src/chrome/gitSettingsModal';
import { createCorkboardModal } from '../src/chrome/authoring/corkboardModal';
import { toggleWritingInspector } from '../src/chrome/authoring/inspectorPanel';
import { createManuscriptReportModal } from '../src/chrome/authoring/manuscriptReportModal';
import { createRevisionModal } from '../src/chrome/authoring/revisionModal';
import { createScriveningsModal } from '../src/chrome/authoring/scriveningsModal';
import { createSnapshotsModal } from '../src/chrome/authoring/snapshotsModal';
import { createTargetsSprintModal } from '../src/chrome/authoring/targetsAndSprint';
import { stopReadAloud, toggleReadAloudBar } from '../src/chrome/authoring/readAloudBar';

const ALL_LANGS: readonly UiLanguage[] = [...SUPPORTED_UI_LANGUAGES];
const HANGUL_RE = /[가-힣]/;

async function flushUi(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 25));
}

function normalizeUiText(el: Element | Document | null | undefined): string {
  if (el === null || el === undefined) return '';
  const target = el instanceof Document ? el.body : el;
  return target.textContent.replace(/\s+/g, ' ').trim();
}

function assertLocalizedSurface(
  lang: UiLanguage,
  text: string,
  enBaseline: string,
  label: string,
): void {
  expect({ label, lang, empty: text.length === 0 }).toEqual({ label, lang, empty: false });
  if (lang !== 'ko') {
    const match = HANGUL_RE.exec(text);
    expect({ label, lang, leakedHangul: match?.[0] ?? null, snippet: text.slice(0, 120) }).toEqual({
      label,
      lang,
      leakedHangul: null,
      snippet: text.slice(0, 120),
    });
  }
  if (lang !== 'en') {
    expect({ label, lang, sameAsEnglish: text === enBaseline }).toEqual({
      label,
      lang,
      sameAsEnglish: false,
    });
  }
}

describe('Per-UI 8-Language Localization Verification', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    setUiLanguage('en');
    resetTabsForTesting();

    const editorHost = document.createElement('div');
    editorHost.id = 'editor';
    document.body.appendChild(editorHost);
    editor.setUp('---\ntitle: Sample Story\nstatus: draft\n---\n\n# Chapter One\n\nParagraph text with a word.');
    setDocumentPath('/workspace/chapter1.md');

    if (typeof HTMLElement.prototype.scrollIntoView !== 'function') {
      HTMLElement.prototype.scrollIntoView = jest.fn();
    }

    const mockInvoke = jest.fn(async (cmd: string) => {
      switch (cmd) {
        case 'extensions_get_state':
          return {
            catalog: [
              {
                id: 'theme-sample',
                name: 'Nord Duo',
                description: 'Paired light & dark theme',
                category: 'theme',
                colorScheme: 'both',
                author: 'SuperMark',
                latest: { version: '1.0.0', url: 'https://github.com/firegong/SuperMark-extensions/raw/main/a.js', sha256: 'abc' },
              },
              {
                id: 'supermark-parser-gfm',
                name: 'GitHub Flavored Markdown',
                description: 'GFM parser',
                category: 'extension',
                latest: { version: '1.0.0', url: 'https://github.com/firegong/SuperMark-extensions/raw/main/b.js', sha256: 'def' },
              },
              {
                id: 'supermark-export-obsidian',
                name: 'Obsidian Markdown',
                description: 'Export clean Obsidian markdown',
                category: 'extension',
                latest: { version: '1.0.0', url: 'https://github.com/firegong/SuperMark-extensions/raw/main/c.js', sha256: 'ghi' },
              },
            ],
            installed: [],
            updates: [],
            autoUpdateEnabled: true,
            lastCheckedAt: null,
            registryUrl: 'https://raw.githubusercontent.com/firegong/SuperMark-extensions/main/index.json',
          };
        case 'discover_external_tools':
          return { pandoc: '/usr/bin/pandoc', typst: null, chrome: null, java: '/usr/bin/java' };
        case 'read_image_asset':
          return { mimeType: 'image/png', base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+lmfsAAAAASUVORK5CYII=' };
        case 'workspace_file_index':
          return [{ path: '/workspace/chapter1.md', relativePath: 'chapter1.md', name: 'chapter1.md', folder: '' }];
        case 'workspace_search':
        case 'backlinks_for_path':
        case 'workspace_graph':
        case 'diagnostics_check':
        case 'list_version_history':
        case 'versions_list':
          return { filePath: '/workspace/chapter1.md', versions: [] };
        case 'list_templates':
        case 'list_fonts':
        case 'git_list_tokens':
          return [];
        case 'git_is_repo':
          return true;
        case 'git_status':
          return {
            is_repo: true,
            branch: 'main',
            upstream: 'origin/main',
            ahead: 1,
            behind: 0,
            changes: [
              { path: 'chapter1.md', index_status: 'M', worktree_status: '.', untracked: false, conflicted: false },
              { path: 'draft.md', index_status: '.', worktree_status: '?', untracked: true, conflicted: false },
            ],
            unpushed_changes: [],
          };
        case 'git_identity_get':
          return { name: 'Author', email: 'author@example.com', globalName: '', globalEmail: '' };
        case 'git_remotes':
          return [{ name: 'origin', url: 'https://github.com/firegong/SuperMark.git', host: 'github.com' }];
        case 'git_stash_list':
        case 'git_log':
          return [];
        case 'git_graph_log':
          return { commits: [], hasMore: false };
        case 'git_recent_repos':
          return [];
        case 'compile_read_sources':
          return { files: { 'chapter1.md': '# Chapter One\n\nParagraph text.' } };
        case 'authoring_load_state':
        case 'authoring_load_snapshots':
          return null;
        default:
          return null;
      }
    });

    const w = window as unknown as Record<string, unknown>;
    w.__TAURI_INTERNALS__ = { invoke: mockInvoke };
    w.__markeditCurrentFolderPath = '/workspace';
    w.config = {
      theme: 'supermark-light',
      language: 'en',
      fontFamily: 'system-ui',
      fontSize: 15,
      autoSave: false,
      keybindings: {},
      textReplacements: [],
    };
    w.webModules = {
      core: {
        getEditorText: () => '# Chapter One\n\nParagraph text.',
        restoreFocus: jest.fn(),
        insertText: jest.fn(),
      },
      selection: {
        getText: () => 'Paragraph',
        gotoLine: jest.fn(),
      },
      toc: {
        getTableOfContents: () => [{ title: 'Chapter One', level: 1, from: 0, to: 13, selected: true, lineNumber: 6 }],
        gotoHeader: jest.fn(),
      },
      search: {
        setState: jest.fn(),
        updateQuery: jest.fn(),
        findNext: jest.fn(),
        findPrevious: jest.fn(),
        replaceNext: jest.fn(),
        replaceAll: jest.fn(),
        getCounterInfo: () => ({ currentIndex: 1, numberOfItems: 3 }),
      },
      config: {
        setTheme: jest.fn(),
        setFontFamily: jest.fn(),
        setFontSize: jest.fn(),
        setShowLineNumbers: jest.fn(),
        setShowInvisibles: jest.fn(),
        setTypewriterMode: jest.fn(),
        setFocusMode: jest.fn(),
        setLineWrapping: jest.fn(),
        setTabKeyBehavior: jest.fn(),
        setIndentUnit: jest.fn(),
        setSuggestOnType: jest.fn(),
        setAutoCharacterPairs: jest.fn(),
      },
      api: {
        getMenuItemState: jest.fn(),
        handleContextMenuAction: jest.fn(),
      },
    };
    w.chromeUI = {
      openQuickOpen: jest.fn(),
      openSettings: jest.fn(),
      openGitCloneModal: jest.fn(),
      setMarkdownPreviewMode: jest.fn(),
      openDocumentProperties: jest.fn(),
      markReadingPosition: jest.fn(),
      openBookmarkPicker: jest.fn(),
      openBookmarksPanel: jest.fn(),
      toggleEditorLivePreview: jest.fn(),
      setUiLanguage: (lang: string) => setUiLanguage(lang),
      setFocusModeScope: jest.fn(),
      setTypewriterMode: jest.fn(),
      setFocusMode: jest.fn(),
      setEditorLivePreview: jest.fn(),
      setLivePreviewElements: jest.fn(),
      setMarkdownRenderer: jest.fn(),
      setSupermarkCaptionGuidelines: jest.fn(),
      setCodeExecutionEnabled: jest.fn(),
      setDiagramServer: jest.fn(),
      setDiagramRendering: jest.fn(),
      openExtensionsManager: jest.fn(),
      setSuggestOnType: jest.fn(),
      setAutoCharacterPairs: jest.fn(),
      applyPreviewSettings: jest.fn(),
      showAlert: jest.fn(async () => 0),
      showTextBox: jest.fn(async () => undefined),
    };
  });

  afterEach(() => {
    stopReadAloud();
    setUiLanguage('en');
    document.body.innerHTML = '';
    jest.restoreAllMocks();
  });

  test('SuperBook Top Toolbar & Mode Switcher translates and updates live across all 8 languages', () => {
    installSuperbookSidebar();
    const toolbar = document.getElementById('supermark-top-toolbar');
    expect(toolbar).not.toBeNull();
    if (toolbar === null) return;

    setUiLanguage('en');
    const enTitle = Array.from(toolbar.querySelectorAll<HTMLElement>('button'))
      .map((b) => `${b.textContent}|${b.title}`)
      .join(' ; ');

    for (const lang of ALL_LANGS) {
      setUiLanguage(lang);
      const snapshot = Array.from(toolbar.querySelectorAll<HTMLElement>('button'))
        .map((b) => `${b.textContent}|${b.title}`)
        .join(' ; ');
      assertLocalizedSurface(lang, snapshot, enTitle, 'SuperBook Top Toolbar');
    }
    expect(getUiLanguage()).toBe('de');
  });

  test('Document Tabs, Tools Menu & Image Viewer translate across all 8 languages', async () => {
    initDocumentTabs();
    const strip = document.querySelector('.markedit-doc-tab-strip');
    expect(strip).not.toBeNull();
    if (strip === null) return;

    setUiLanguage('en');
    const enStrip = Array.from(strip.querySelectorAll('button')).map((b) => b.title || b.textContent).join(' | ');
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    openToolsMenu(anchor);
    const enMenu = normalizeUiText(document.querySelector('.markedit-tools-dropdown'));
    openToolsMenu(anchor);

    for (const lang of ALL_LANGS) {
      setUiLanguage(lang);
      const text = Array.from(strip.querySelectorAll('button')).map((b) => b.title || b.textContent).join(' | ');
      assertLocalizedSurface(lang, text, enStrip, 'Document Tabs Strip');

      openToolsMenu(anchor);
      const menu = document.querySelector('.markedit-tools-dropdown');
      expect(menu).not.toBeNull();
      assertLocalizedSurface(lang, normalizeUiText(menu), enMenu, 'Tools Menu');
      // Calling openToolsMenu while open closes toolsMenuEl cleanly
      openToolsMenu(anchor);
    }
    anchor.remove();

    // Image Viewer Pane across all 8 languages
    setUiLanguage('en');
    await showImageViewerForPath('/workspace/photo.png');
    await flushUi();
    const imgToolbar = document.querySelector('.markedit-image-viewer-toolbar');
    expect(imgToolbar).not.toBeNull();
    if (imgToolbar === null) return;
    const enImg = Array.from(imgToolbar.querySelectorAll('button')).map((b) => b.title || b.textContent).join(' | ');
    for (const lang of ALL_LANGS) {
      setUiLanguage(lang);
      const imgSnap = Array.from(imgToolbar.querySelectorAll('button')).map((b) => b.title || b.textContent).join(' | ');
      assertLocalizedSurface(lang, imgSnap, enImg, 'Image Viewer Toolbar');
    }
  });

  test('Sidebar Panels, FindBar & StatusBar translate and update live across all 8 languages', () => {
    const bookmarksHost = document.createElement('div');
    const linksHost = document.createElement('div');
    const searchHost = document.createElement('div');
    document.body.append(bookmarksHost, linksHost, searchHost);

    renderBookmarksPanel(bookmarksHost);
    renderLinks(linksHost);
    renderSearch(searchHost);

    const findBar = createFindBar(true, jest.fn());
    document.body.appendChild(findBar.element);

    const statusBar = initStatusBar();
    updateStatusBar();

    const captureEn = () => ({
      bookmarks: normalizeUiText(bookmarksHost),
      links: normalizeUiText(linksHost),
      search: normalizeUiText(searchHost),
      find: Array.from(findBar.element.querySelectorAll<HTMLElement>('button, input'))
        .map((el) => (el instanceof HTMLInputElement ? el.placeholder : el.title || el.textContent))
        .join(' | '),
      status: `${normalizeUiText(statusBar)} | ${Array.from(statusBar.querySelectorAll<HTMLElement>('[title]')).map((el) => el.title).join(' | ')}`,
    });

    setUiLanguage('en');
    const en = captureEn();
    for (const lang of ALL_LANGS) {
      setUiLanguage(lang);
      const cur = captureEn();
      assertLocalizedSurface(lang, cur.bookmarks, en.bookmarks, 'Bookmarks Panel');
      assertLocalizedSurface(lang, cur.links, en.links, 'Links Panel');
      assertLocalizedSurface(lang, cur.search, en.search, 'Search Panel');
      assertLocalizedSurface(lang, cur.find, en.find, 'Find & Replace Bar');
      assertLocalizedSurface(lang, cur.status, en.status, 'Status Bar');
    }
    findBar.dispose();
  });

  test('Settings Modal (all 5 tabs) & Extensions Manager (theme/parser/exporter) translate across all 8 languages', async () => {
    const settingsCtrl = createSettingsModal('editor', jest.fn());
    document.body.appendChild(settingsCtrl.element);
    await flushUi();

    const readSettingsSnapshot = (): string => {
      const parts: string[] = [];
      const tabBtns = Array.from(settingsCtrl.element.querySelectorAll<HTMLButtonElement>('.markedit-chrome-settings-tab'));
      for (const btn of tabBtns) {
        btn.click();
        parts.push(normalizeUiText(settingsCtrl.element));
      }
      // Exclude native autonym option "한국어 (Korean)" in the Language selector
      return parts.join(' || ').replaceAll('한국어 (Korean)', 'KoreanAutonym');
    };

    setUiLanguage('en');
    const enSettings = readSettingsSnapshot();
    for (const lang of ALL_LANGS) {
      setUiLanguage(lang);
      await flushUi();
      assertLocalizedSurface(lang, readSettingsSnapshot(), enSettings, 'Settings Modal (5 tabs)');
    }
    settingsCtrl.element.remove();

    for (const mode of ['theme', 'parser', 'exporter'] as const) {
      setUiLanguage('en');
      const extCtrl = createExtensionsModal('discover', jest.fn(), mode);
      document.body.appendChild(extCtrl.element);
      await flushUi();
      const enExt = normalizeUiText(extCtrl.element);
      for (const lang of ALL_LANGS) {
        setUiLanguage(lang);
        await flushUi();
        assertLocalizedSurface(lang, normalizeUiText(extCtrl.element), enExt, `Extensions Modal (${mode})`);
      }
      extCtrl.element.remove();
    }
  });

  test('Command Palette, Popovers & Core Dialogs translate across all 8 languages', async () => {
    const renderDialogs = async (): Promise<{
      palette: string;
      toc: string;
      stats: string;
      goto: string;
      alert: string;
      prompt: string;
      about: string;
      licenses: string;
      frontmatter: string;
      diagnostics: string;
      graph: string;
      history: string;
      template: string;
      external: string;
      slide: string;
    }> => {
      const paletteCtrl = createCommandPalette({ initialValue: '>', onClose: jest.fn() });
      document.body.appendChild(paletteCtrl.element);
      await flushUi();
      const palette = normalizeUiText(paletteCtrl.element);
      paletteCtrl.close();

      const tocEl = createTocPopover(jest.fn());
      const toc = `${normalizeUiText(tocEl)} | ${tocEl.querySelector('input')?.placeholder ?? ''}`;
      tocEl.remove();

      const statsEl = createStatisticsPopover();
      const stats = normalizeUiText(statsEl);
      statsEl.remove();

      const gotoEl = createGotoLinePrompt(jest.fn());
      const goto = `${normalizeUiText(gotoEl)} | ${gotoEl.querySelector('input')?.placeholder ?? ''}`;
      gotoEl.remove();

      const alertCtrl = createAlertModal({ title: t('Error'), message: t('No results') }, jest.fn());
      const alert = normalizeUiText(alertCtrl.element);
      alertCtrl.close();

      const promptCtrl = createPromptModal({ title: t('Go to line') }, jest.fn());
      const prompt = normalizeUiText(promptCtrl.element);
      promptCtrl.close();

      const aboutCtrl = createAboutModal({ version: '1.0.0' }, jest.fn());
      document.body.appendChild(aboutCtrl.element);
      const about = normalizeUiText(aboutCtrl.element);
      aboutCtrl.close();

      const licCtrl = createLicensesModal({ version: '1.0.0' }, jest.fn());
      document.body.appendChild(licCtrl.element);
      const licenses = normalizeUiText(licCtrl.element);
      licCtrl.close();

      const fmCtrl = createFrontmatterModal({ onClose: jest.fn() });
      const frontmatter = normalizeUiText(fmCtrl.element);
      fmCtrl.close();

      const diagCtrl = createDiagnosticsModal(jest.fn());
      await flushUi();
      const diagnostics = normalizeUiText(diagCtrl.element);
      diagCtrl.close();

      const graphCtrl = createGraphModal(jest.fn());
      await flushUi();
      const graph = normalizeUiText(graphCtrl.element);
      graphCtrl.close();

      const histCtrl = createVersionHistoryModal(jest.fn());
      await flushUi();
      const history = normalizeUiText(histCtrl.element);
      histCtrl.element.remove();

      const tplCtrl = createTemplateModal(jest.fn());
      await flushUi();
      const template = normalizeUiText(tplCtrl.element);
      tplCtrl.close();

      const extCtrl = createExternalChangeModal(
        { filePath: '/workspace/chapter1.md', baseText: 'A', mineText: 'B', diskText: 'C' },
        jest.fn(),
      );
      const external = normalizeUiText(extCtrl.element);
      extCtrl.close();

      const slideHost = document.createElement('div');
      document.body.appendChild(slideHost);
      const slideCtrl = createSlideDeckOverlay(slideHost, jest.fn());
      const previewBody = document.createElement('div');
      previewBody.innerHTML = '<h1>Slide</h1><hr /><p>Two</p>';
      slideCtrl.updateFromPreviewBody(previewBody);
      const slide = Array.from(slideCtrl.element.querySelectorAll('button')).map((b) => b.title || b.textContent).join(' | ');
      slideCtrl.dispose();
      slideHost.remove();

      return {
        palette,
        toc,
        stats,
        goto,
        alert,
        prompt,
        about,
        licenses,
        frontmatter,
        diagnostics,
        graph,
        history,
        template,
        external,
        slide,
      };
    };

    setUiLanguage('en');
    const en = await renderDialogs();
    for (const lang of ALL_LANGS) {
      setUiLanguage(lang);
      const cur = await renderDialogs();
      for (const key of Object.keys(en) as Array<keyof typeof en>) {
        assertLocalizedSurface(lang, cur[key], en[key], `Dialog/${key}`);
      }
    }
  });

  test('PDF & Image Export Modals translate across all 8 languages', async () => {
    const renderExports = async () => {
      const pdfCtrl = createPdfExportModal({
        defaultDirectory: '/workspace',
        defaultFileName: 'chapter1.pdf',
        initialPrepare: { exportId: 'exp-1', pageCount: 2, thumbnails: [null, null] },
        prepareCapture: async () => ({ exportId: 'exp-1', pageCount: 2, thumbnails: [null, null] }),
        onClose: jest.fn(),
      });
      document.body.appendChild(pdfCtrl.element);
      const pdf = normalizeUiText(pdfCtrl.element);
      pdfCtrl.close();

      const imgCtrl = createImageExportModal({
        initialFormat: 'png',
        defaultDirectory: '/workspace',
        baseFileName: 'chapter1',
        initialPrepare: {
          supported: true,
          exportId: 'img-1',
          width: 800,
          height: 600,
          pixelWidth: 1600,
          pixelHeight: 1200,
          effectiveScale: 2,
          previewDataUrl: null,
        },
        prepareCapture: async () => ({
          supported: true,
          exportId: 'img-1',
          width: 800,
          height: 600,
          pixelWidth: 1600,
          pixelHeight: 1200,
          effectiveScale: 2,
          previewDataUrl: null,
        }),
        saveFallback: jest.fn(async () => undefined),
        onSwitchToPaginated: jest.fn(),
        onClose: jest.fn(),
      });
      document.body.appendChild(imgCtrl.element);
      const img = normalizeUiText(imgCtrl.element);
      imgCtrl.close();

      return { pdf, img };
    };

    setUiLanguage('en');
    const en = await renderExports();
    for (const lang of ALL_LANGS) {
      setUiLanguage(lang);
      const cur = await renderExports();
      assertLocalizedSurface(lang, cur.pdf, en.pdf, 'PDF Export Modal');
      assertLocalizedSurface(lang, cur.img, en.img, 'Image Export Modal');
    }
  });

  test('Git Panel, Git Clone Modal (including validation) & Git Settings Modal translate across all 8 languages', async () => {
    const gitHost = document.createElement('div');
    document.body.appendChild(gitHost);
    setUiLanguage('en');
    renderGit(gitHost);
    await flushUi();
    const enPanel = `${normalizeUiText(gitHost)} | ${Array.from(gitHost.querySelectorAll<HTMLElement>('[title]')).map((el) => el.title).join(' | ')}`;

    const cloneCtrlEn = createGitCloneModal();
    document.body.appendChild(cloneCtrlEn.element);
    await flushUi();
    const enCloneText = normalizeUiText(cloneCtrlEn.element);
    cloneCtrlEn.close();

    let enCloneErr = '';
    try {
      parseAndNormalizeGitRepoInput('', 'github');
    } catch (err) {
      enCloneErr = (err as Error).message;
    }

    const settingsCtrlEn = createGitSettingsModal({ folder: '/workspace', initialSection: 'identity' });
    document.body.appendChild(settingsCtrlEn.element);
    await flushUi();
    const enSettingsParts: string[] = [];
    for (const tabBtn of Array.from(settingsCtrlEn.element.querySelectorAll<HTMLButtonElement>('.markedit-git-settings-tab'))) {
      tabBtn.click();
      await flushUi();
      enSettingsParts.push(normalizeUiText(settingsCtrlEn.element));
    }
    settingsCtrlEn.close();
    const enSettingsText = enSettingsParts.join(' || ');

    for (const lang of ALL_LANGS) {
      setUiLanguage(lang);
      await flushUi();
      const panelText = `${normalizeUiText(gitHost)} | ${Array.from(gitHost.querySelectorAll<HTMLElement>('[title]')).map((el) => el.title).join(' | ')}`;
      assertLocalizedSurface(lang, panelText, enPanel, 'Git Panel (live)');

      const cloneCtrl = createGitCloneModal();
      document.body.appendChild(cloneCtrl.element);
      await flushUi();
      const cloneText = normalizeUiText(cloneCtrl.element);
      let cloneErr = '';
      try {
        parseAndNormalizeGitRepoInput('', 'github');
      } catch (err) {
        cloneErr = (err as Error).message;
      }
      cloneCtrl.close();

      const settingsCtrl = createGitSettingsModal({ folder: '/workspace', initialSection: 'identity' });
      document.body.appendChild(settingsCtrl.element);
      await flushUi();
      const settingsParts: string[] = [];
      for (const tabBtn of Array.from(settingsCtrl.element.querySelectorAll<HTMLButtonElement>('.markedit-git-settings-tab'))) {
        tabBtn.click();
        await flushUi();
        settingsParts.push(normalizeUiText(settingsCtrl.element));
      }
      settingsCtrl.close();

      assertLocalizedSurface(lang, cloneText, enCloneText, 'Git Clone Modal');
      assertLocalizedSurface(lang, cloneErr, enCloneErr, 'Git Clone Validation');
      assertLocalizedSurface(lang, settingsParts.join(' || '), enSettingsText, 'Git Settings Modal');
    }
  });

  test('All Authoring Studio Modals & Panels translate and update live across all 8 languages', async () => {
    setUiLanguage('en');
    const cork = createCorkboardModal({ onClose: jest.fn() });
    const report = createManuscriptReportModal({ onClose: jest.fn() });
    const rev = createRevisionModal({ onClose: jest.fn() });
    const scriv = createScriveningsModal({ onClose: jest.fn() });
    const snap = createSnapshotsModal({ onClose: jest.fn() });
    const targets = createTargetsSprintModal({ onClose: jest.fn() });
    document.body.append(cork.element, report.element, rev.element, scriv.element, snap.element, targets.element);
    toggleWritingInspector();
    toggleReadAloudBar();
    await flushUi();

    const snapshotAll = () => ({
      cork: normalizeUiText(cork.element),
      report: normalizeUiText(report.element),
      rev: normalizeUiText(rev.element),
      scriv: normalizeUiText(scriv.element),
      snap: normalizeUiText(snap.element),
      targets: normalizeUiText(targets.element),
      inspector: normalizeUiText(document.getElementById('markedit-writing-inspector')),
      readAloud: normalizeUiText(document.getElementById('markedit-read-aloud-bar')),
    });

    const en = snapshotAll();
    for (const lang of ALL_LANGS) {
      setUiLanguage(lang);
      await flushUi();
      const cur = snapshotAll();
      for (const key of Object.keys(en) as Array<keyof typeof en>) {
        assertLocalizedSurface(lang, cur[key], en[key], `Authoring/${key}`);
      }
    }

    cork.close();
    report.close();
    rev.close();
    scriv.close();
    snap.close();
    targets.close();
    toggleWritingInspector();
    toggleReadAloudBar();
  });
});
