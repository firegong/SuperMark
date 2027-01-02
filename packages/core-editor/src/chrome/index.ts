import { detectWindowControlsPlatform } from './utils';
import { setUiLanguage as applyUiLanguageSetting } from './i18n';
import type { WebModuleCore } from '../bridge/web/core';
import type { WebModuleSelection } from '../bridge/web/selection';
import type { WebModuleSearch } from '../bridge/web/search';
import type { WebModuleTableOfContents } from '../bridge/web/toc';

import { createFindBar, FindBarApi, FindBarSessionState } from './findBar';
import { createCommandPalette, initQuickOpenTracking } from './commandPalette';
import { setupSelectionToolbar } from './selectionToolbar';
import { setupTableToolbar } from '../modules/commands/tableCommands';
import { createTocPopover } from './tocPopover';
import { createStatisticsPopover } from './statisticsPopover';
import { createGotoLinePrompt } from './gotoLine';
import { createAlertModal } from './alertModal';
import { createPromptModal } from './promptModal';
import { showContextMenu } from './contextMenu';
import { setupEditorContextMenu } from './editorContextMenu';
import { createExtensionsModal, ExtensionsManagerMode, ExtensionsManagerTab } from './extensionsModal';
import {
  applySidebarFontFamily,
  applySidebarFontSize,
  applyUiFontFamily,
  applyUiFontSize,
  createSettingsModal,
  SettingsTab,
} from './settingsModal';
import { createVersionHistoryModal } from './versionHistoryModal';
import { createTemplateModal } from './templateModal';
import { createAboutModal, createLicensesModal } from './aboutModal';
import { createGraphModal } from './graphModal';
import { createDiagnosticsModal } from './diagnosticsModal';
import { createGitCloneModal } from './gitCloneModal';
import { createFrontmatterModal } from './frontmatterCard';
import { buildActiveDocumentPrintHtml } from './printableHtml';
import { openReferencePane, toggleReferencePane } from './referencePane';
import { selectedLinesDecoration } from '../styling/nodes/selection';
import { exportDocumentWithPandoc, type PandocExportFormat } from './pandocExport';
import { isNativeExporterInstalled, runExporterExtension } from './exporterRunner';
import { registerExporter, type ExporterExtension } from '../modules/exporters';
import { resolveKeybinding } from './keybindings';
import {
  openFolder,
  closeFolder,
  refreshFolder,
  toggleSidebar,
  setActiveTab,
  isSidebarVisible,
  isSidebarPinned,
  setSidebarPinned,
  toggleSidebarPinned,
  getCurrentFolderPath,
} from './sidebar';
import {
  addBookmarkAtCurrentPosition,
  configureBookmarkPanelHooks,
  deleteBookmarkEntryById,
  getActiveDocumentBookmarkSummaries,
  jumpToBookmarkById,
  jumpToNextReadPosition,
  markCurrentAsNextRead,
  openBookmarkTagPicker,
  refreshActiveDocumentBookmarks,
} from './bookmarksPanel';
import { closeTab, createNewTab, getActiveTab, reopenLastClosedTab, stepAdjacentTab } from './documentTabs';
import {
  getMarkdownPreviewMode,
  setMarkdownPreviewMode,
  toggleMarkdownPreview,
  toggleSlidePreview,
  setMarkdownStandard,
  getMarkdownStandard,
  registerMarkdownRenderer,
  setMarkdownRenderer,
  setSupermarkCaptionGuidelines,
  setCodeExecutionEnabled,
  refreshMarkdownPreview,
  publishViewState,
  togglePreviewSyncScroll,
  copyPreviewHtml,
  exportMarkdownPdf,
  exportMarkdownPng,
  exportMarkdownJpg,
  exportMarkdownHtml,
  captureViewportCenterLine,
  scrollEditorToLine,
  scrollPreviewToLine,
  getPreviewSelectionAnchor,
  formatPreviewSelection,
  MarkdownPreviewMode,
} from './markdownPreview';
import { attachOverlayScrollIndicator } from './scrollIndicator';
import {
  isEditorLivePreview,
  reconfigureLivePreviewForDocument,
  setEditorLivePreview,
  setLivePreviewElements,
  type LivePreviewElements,
} from './liveEditorPreview';
import { setThemeExtension, registerTheme } from './themeExtensions';
import { setThemeModeInPair, toggleThemeInPair, type ThemePair } from './themePairs';
import { applyPreviewThemeStyles, initPreviewThemeStyles, setPreviewThemeStyles } from './previewThemeStyles';
import { setUserCodeLanguages } from '../modules/markdown-renderer/plugins/syntaxHighlight';
import { userCodeLanguages } from '../api/methods';

import type { MarkdownRendererEngine, DiagramPlugin, MathPlugin } from '../modules/markdown-renderer';
import {
  registerDiagramPlugin,
  registerMathPlugin,
  getActiveMarkdownRenderer,
  listDiagramPlugins,
  getDiagramServer,
  setDiagramServer,
  getDiagramRendering,
  setDiagramRendering,
  clearDiagramCache,
  diagramPlaceholder,
  markDiagramRendered,
  markDiagramFailed,
} from '../modules/markdown-renderer';

const rootId = 'markedit-chrome-root';

let chromeKeydownHandler: ((event: KeyboardEvent) => void) | undefined;

export function initChromeUI(): void {
  if (document.getElementById(rootId) !== null) {
    return;
  }

  // Platform-specific styling (scrollbars and such on Windows), see index.css.
  document.documentElement.dataset.platform = detectWindowControlsPlatform();

  const webModules = window.webModules as unknown as {
    core: WebModuleCore;
    selection: WebModuleSelection;
    search: WebModuleSearch;
    toc: WebModuleTableOfContents;
  };

  const root = document.createElement('div');
  root.id = rootId;
  root.className = 'markedit-chrome-root';
  document.body.appendChild(root);
  publishViewState();
  initQuickOpenTracking();
  setupSelectionToolbar();
  setupTableToolbar();
  configureBookmarkPanelHooks({
    getFolderPath: () => getCurrentFolderPath(),
    getPreviewMode: () => getMarkdownPreviewMode(),
    getPreviewCenterLine: () => captureViewportCenterLine(),
    getPreviewSelectionAnchor: () => getPreviewSelectionAnchor(),
    scrollEditorToLine: (line, align, options) => scrollEditorToLine(line, align, options),
    scrollPreviewToLine: (line, align) => scrollPreviewToLine(line, align),
    closeMobileSidebar: () => {
      if ((window as unknown as { __SUPERMARK_IPHONE__?: boolean }).__SUPERMARK_IPHONE__ === true && !isSidebarPinned()) {
        toggleSidebar(false);
      }
    },
    openBookmarksSidebarTab: () => {
      if (!isSidebarVisible()) {
        toggleSidebar(true);
      }
      setActiveTab('bookmarks', true);
    },
  });
  void refreshActiveDocumentBookmarks();

  let activePanel: HTMLElement | null = null;
  let activeFindBar: FindBarApi | null = null;
  let activeCloseHandler: (() => void) | null = null;
  let lastFindState: FindBarSessionState | undefined;

  const closeActive = () => {
    if (activeFindBar !== null) {
      lastFindState = activeFindBar.getStateSnapshot();
    }
    activeFindBar?.dispose();
    activeFindBar = null;
    activeCloseHandler?.();
    activeCloseHandler = null;
    activePanel?.remove();
    activePanel = null;
  };

  function applyThemePairResult({
    nextTheme,
    mode,
    pair,
  }: {
    nextTheme: string;
    mode: 'light' | 'dark';
    pair: ThemePair;
  }): void {
    (window.config as { theme?: string }).theme = nextTheme;
    document.documentElement.dataset.appearance = mode;
    document.documentElement.dataset.themeMode = mode;
    (window.webModules.config as unknown as { setTheme?: (args: { name: string }) => void }).setTheme?.({ name: nextTheme });
    const invoke = (window as unknown as {
      __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
    }).__TAURI_INTERNALS__?.invoke;
    if (typeof invoke === 'function') {
      void invoke('settings_update', {
        patch: {
          theme: nextTheme,
          lightTheme: pair.light,
          darkTheme: pair.dark,
          appearance: mode,
        },
      });
    }
  }

  const chromeUI: ChromeUI = {
    openFindBar(withReplace = false) {
      const selected = typeof webModules.selection.getText === 'function'
        ? webModules.selection.getText()
        : '';
      const hasSingleLineSelection = selected.length > 0 && !/[\r\n]/.test(selected) && selected.length <= 200;
      const hasMultiLineSelection = selected.includes('\n') || selected.includes('\r');

      if (activeFindBar !== null) {
        if (withReplace) {
          activeFindBar.setReplaceVisible(true);
          if (hasSingleLineSelection) {
            activeFindBar.seedQuery(selected);
          }
          activeFindBar.focus('replace');
        } else {
          if (hasSingleLineSelection) {
            activeFindBar.seedQuery(selected);
          }
          activeFindBar.focus('find');
        }
        return;
      }

      closeActive();
      const initialState: FindBarSessionState = {
        ...lastFindState,
        ...(hasSingleLineSelection ? { query: selected, inSelection: false } : {}),
        ...(hasMultiLineSelection ? { inSelection: true } : {}),
      };
      const findBar = createFindBar(withReplace, () => chromeUI.closeFindBar(), initialState);
      activeFindBar = findBar;
      activePanel = findBar.element;
      root.appendChild(activePanel);
      findBar.focus('find');
    },
    closeFindBar() {
      closeActive();
    },
    toggleToc() {
      if (activePanel?.classList.contains('markedit-chrome-toc') === true) {
        closeActive();
        return;
      }

      closeActive();
      activePanel = createTocPopover(() => {
        activePanel?.remove();
        activePanel = null;
      });
      root.appendChild(activePanel);
      activePanel.querySelector('input')?.focus();
    },
    toggleStatistics() {
      if (activePanel?.classList.contains('markedit-chrome-statistics') === true) {
        closeActive();
        return;
      }

      closeActive();
      activePanel = createStatisticsPopover();
      root.appendChild(activePanel);
    },
    openGotoLine() {
      closeActive();
      activePanel = createGotoLinePrompt(() => chromeUI.closeAll());
      root.appendChild(activePanel);
      activePanel.querySelector('input')?.focus();
    },
    openQuickOpen() {
      if (activePanel?.classList.contains('markedit-palette-backdrop') === true) {
        closeActive();
        return;
      }
      closeActive();
      const palette = createCommandPalette({
        onClose: () => {
          activePanel = null;
          activeCloseHandler = null;
        },
      });
      activePanel = palette.element;
      activeCloseHandler = palette.close;
      root.appendChild(activePanel);
      palette.focus();
    },
    openCommandPalette() {
      if (activePanel?.classList.contains('markedit-palette-backdrop') === true) {
        closeActive();
        return;
      }
      closeActive();
      const palette = createCommandPalette({
        initialValue: '>',
        onClose: () => {
          activePanel = null;
          activeCloseHandler = null;
        },
      });
      activePanel = palette.element;
      activeCloseHandler = palette.close;
      root.appendChild(activePanel);
      palette.focus();
    },
    showAlert(options) {
      closeActive();

      const modal = createAlertModal(options, () => {
        activePanel = null;
        activeCloseHandler = null;
      });

      activePanel = modal.element;
      activeCloseHandler = modal.close;
      root.appendChild(activePanel);
      modal.focus();

      return modal.promise;
    },
    showTextBox(options) {
      closeActive();

      const modal = createPromptModal(options, () => {
        activePanel = null;
        activeCloseHandler = null;
      });

      activePanel = modal.element;
      activeCloseHandler = modal.close;
      root.appendChild(activePanel);
      modal.focus();

      return modal.promise;
    },
    showContextMenu(options) {
      closeActive();

      const menu = showContextMenu({
        items: options.items,
        location: options.location,
      }, () => {
        activePanel = null;
        activeCloseHandler = null;
      });

      activePanel = menu;
      activeCloseHandler = () => menu.remove();
      root.appendChild(menu);
    },
    openExtensionsManager(initialTab = 'discover', mode: ExtensionsManagerMode = 'theme') {
      closeActive();

      const modal = createExtensionsModal(initialTab as ExtensionsManagerTab, () => {
        activePanel = null;
        activeCloseHandler = null;
      }, mode);

      activePanel = modal.element;
      activeCloseHandler = () => modal.element.remove();
      root.appendChild(activePanel);
      modal.focus();
    },
    openSettings(initialTab = 'general') {
      closeActive();

      const modal = createSettingsModal(initialTab as SettingsTab, () => {
        activePanel = null;
        activeCloseHandler = null;
      });

      activePanel = modal.element;
      activeCloseHandler = () => modal.element.remove();
      root.appendChild(activePanel);
      modal.focus();
    },
    openAbout(options) {
      closeActive();

      const modal = createAboutModal(options, () => {
        activePanel = null;
        activeCloseHandler = null;
      });

      activePanel = modal.element;
      activeCloseHandler = modal.close;
      root.appendChild(activePanel);
      modal.focus();
    },
    openLicenses(options) {
      closeActive();

      const modal = createLicensesModal(options, () => {
        activePanel = null;
        activeCloseHandler = null;
      });

      activePanel = modal.element;
      activeCloseHandler = modal.close;
      root.appendChild(activePanel);
      modal.focus();
    },
    openVersionHistory() {
      closeActive();

      const modal = createVersionHistoryModal(() => {
        activePanel = null;
        activeCloseHandler = null;
      });

      activePanel = modal.element;
      activeCloseHandler = () => modal.element.remove();
      root.appendChild(activePanel);
      modal.focus();
    },
    openTemplatesModal() {
      closeActive();

      const modal = createTemplateModal(() => {
        activePanel = null;
        activeCloseHandler = null;
      });

      activePanel = modal.element;
      activeCloseHandler = modal.close;
      root.appendChild(activePanel);
      modal.focus();
    },
    openGraphModal(initialMode) {
      closeActive();

      const modal = createGraphModal(() => {
        activePanel = null;
        activeCloseHandler = null;
      }, initialMode);

      activePanel = modal.element;
      activeCloseHandler = modal.close;
      root.appendChild(activePanel);
      modal.focus();
    },
    openDiagnosticsModal() {
      closeActive();

      const modal = createDiagnosticsModal(() => {
        activePanel = null;
        activeCloseHandler = null;
      });

      activePanel = modal.element;
      activeCloseHandler = modal.close;
      root.appendChild(activePanel);
      modal.focus();
    },
    openGitCloneModal() {
      closeActive();

      const modal = createGitCloneModal({
        onCloned: async (path, defaultFile) => {
          const sidebar = await import('./sidebar');
          await sidebar.openFolder(path);
          const inv = (window as unknown as {
            __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
          }).__TAURI_INTERNALS__?.invoke;
          if (typeof defaultFile === 'string' && defaultFile.length > 0 && inv !== undefined) {
            await inv('open_document', { path: defaultFile });
          }
        },
        onClose: () => {
          activePanel = null;
          activeCloseHandler = null;
        },
      });

      activePanel = modal.element;
      activeCloseHandler = modal.close;
      root.appendChild(activePanel);
      modal.focus();
    },
    ...(__ENABLE_MANUSCRIPT_COMPILE__ ? {
      openCompileModal(options?: { folderPath?: string | null }) {
        closeActive();
        void (async () => {
          const { createCompileModal } = await import('./compileModal');
          const modal = createCompileModal({
            onClose: () => {
              activePanel = null;
              activeCloseHandler = null;
            },
            initialFolderPath: options?.folderPath,
          });
          activePanel = modal.element;
          activeCloseHandler = modal.close;
          root.appendChild(activePanel);
          modal.focus();
        })();
      },
      quickCompile() {
        void (async () => {
          const { quickCompileActiveProfile } = await import('./compileModal');
          await quickCompileActiveProfile();
        })();
      },
      openCorkboardModal() {
        closeActive();
        void (async () => {
          const { createCorkboardModal } = await import('./authoring/corkboardModal');
          const modal = createCorkboardModal({
            onClose: () => {
              activePanel = null;
              activeCloseHandler = null;
            },
          });
          activePanel = modal.element;
          activeCloseHandler = modal.close;
          root.appendChild(activePanel);
          modal.focus();
        })();
      },
      openScriveningsModal() {
        closeActive();
        void (async () => {
          const { createScriveningsModal } = await import('./authoring/scriveningsModal');
          const modal = createScriveningsModal({
            onClose: () => {
              activePanel = null;
              activeCloseHandler = null;
            },
          });
          activePanel = modal.element;
          activeCloseHandler = modal.close;
          root.appendChild(activePanel);
          modal.focus();
        })();
      },
      openDualEditorPane(filePath?: string) {
        void (async () => {
          const { openDualEditorPane } = await import('./referencePane');
          await openDualEditorPane(filePath);
        })();
      },
      openSnapshotsModal() {
        closeActive();
        void (async () => {
          const { createSnapshotsModal } = await import('./authoring/snapshotsModal');
          const modal = createSnapshotsModal({
            onClose: () => {
              activePanel = null;
              activeCloseHandler = null;
            },
          });
          activePanel = modal.element;
          activeCloseHandler = modal.close;
          root.appendChild(activePanel);
          modal.focus();
        })();
      },
      toggleWritingInspector() {
        void (async () => {
          const { toggleWritingInspector } = await import('./authoring/inspectorPanel');
          toggleWritingInspector();
        })();
      },
      openTargetsModal() {
        closeActive();
        void (async () => {
          const { createTargetsSprintModal } = await import('./authoring/targetsAndSprint');
          const modal = createTargetsSprintModal({
            onClose: () => {
              activePanel = null;
              activeCloseHandler = null;
            },
          });
          activePanel = modal.element;
          activeCloseHandler = modal.close;
          root.appendChild(activePanel);
          modal.focus();
        })();
      },
      toggleStyleCheck() {
        void (async () => {
          const { toggleStyleCheck } = await import('./authoring/styleCheckExtension');
          toggleStyleCheck();
        })();
      },
      togglePosHighlight() {
        void (async () => {
          const { togglePosHighlight } = await import('./authoring/posHighlightExtension');
          togglePosHighlight();
        })();
      },
      openManuscriptReportModal() {
        closeActive();
        void (async () => {
          const { createManuscriptReportModal } = await import('./authoring/manuscriptReportModal');
          const modal = createManuscriptReportModal({
            onClose: () => {
              activePanel = null;
              activeCloseHandler = null;
            },
          });
          activePanel = modal.element;
          activeCloseHandler = modal.close;
          root.appendChild(activePanel);
          modal.focus();
        })();
      },
      toggleReadAloudBar() {
        void (async () => {
          const { toggleReadAloudBar } = await import('./authoring/readAloudBar');
          toggleReadAloudBar();
        })();
      },
      captureAlternateTake() {
        void (async () => {
          const { captureSelectionAsAlternateTake } = await import('./authoring/inspectorPanel');
          await captureSelectionAsAlternateTake();
        })();
      },
      openRevisionModal() {
        closeActive();
        void (async () => {
          const { createRevisionModal } = await import('./authoring/revisionModal');
          const modal = createRevisionModal({
            onClose: () => {
              activePanel = null;
              activeCloseHandler = null;
            },
          });
          activePanel = modal.element;
          activeCloseHandler = modal.close;
          root.appendChild(activePanel);
          modal.focus();
        })();
      },
    } : {}),
    openReferencePane(filePath) {
      return openReferencePane(filePath);
    },
    toggleReferencePane() {
      toggleReferencePane();
    },
    toggleSidebar(forceState) {
      toggleSidebar(forceState);
    },
    isSidebarPinned() {
      return isSidebarPinned();
    },
    setSidebarPinned(pinned) {
      setSidebarPinned(pinned);
    },
    toggleSidebarPinned() {
      return toggleSidebarPinned();
    },
    setWorkspaceFolder(path, options) {
      void openFolder(path, options);
    },
    closeWorkspaceFolder() {
      closeFolder();
    },
    refreshFolder() {
      return refreshFolder();
    },
    newTab() {
      createNewTab();
    },
    setFocusModeScope(scope) {
      (window.config as { focusModeScope?: string }).focusModeScope = scope;
      const editor = window.editor as typeof window.editor | undefined;
      const dynamics = (window as unknown as { dynamics?: { selectedLines?: { reconfigure: (ext: unknown) => unknown } } }).dynamics;
      if (editor !== undefined && typeof editor.dispatch === 'function' && dynamics?.selectedLines !== undefined && window.config.focusMode) {
        editor.dispatch({ effects: dynamics.selectedLines.reconfigure(selectedLinesDecoration) as never });
      }
    },
    toggleMarkdownPreview(preferredMode) {
      toggleMarkdownPreview(preferredMode as 'split' | 'preview' | undefined);
    },
    setMarkdownPreviewMode(mode) {
      setMarkdownPreviewMode(mode as MarkdownPreviewMode);
    },
    getMarkdownPreviewMode() {
      return getMarkdownPreviewMode();
    },
    formatPreviewSelection(kind) {
      return formatPreviewSelection(kind);
    },
    openBookmarkPicker(options) {
      openBookmarkTagPicker(options);
    },
    markReadingPosition() {
      return markCurrentAsNextRead();
    },
    jumpToNextReadPosition() {
      return jumpToNextReadPosition();
    },
    openBookmarksPanel() {
      if (!isSidebarVisible()) {
        toggleSidebar(true);
      }
      setActiveTab('bookmarks', true);
    },
    getActiveDocumentBookmarks() {
      return getActiveDocumentBookmarkSummaries();
    },
    refreshActiveDocumentBookmarks() {
      return refreshActiveDocumentBookmarks();
    },
    addBookmarkAtCurrentPosition(tag) {
      return addBookmarkAtCurrentPosition(tag);
    },
    jumpToBookmarkById(id) {
      return jumpToBookmarkById(id);
    },
    deleteBookmarkById(id) {
      return deleteBookmarkEntryById(id);
    },
    toggleSlidePreview() {
      toggleSlidePreview();
    },
    closeAll() {
      const previewMode = getMarkdownPreviewMode();
      closeActive();
      if (previewMode === 'preview') {
        setMarkdownPreviewMode('editor');
      }
    },
    setMarkdownStandard(standard) {
      setMarkdownStandard(standard);
      reconfigureLivePreviewForDocument();
    },
    getMarkdownStandard() {
      return getMarkdownStandard();
    },
    registerMarkdownRenderer(engine) {
      registerMarkdownRenderer(engine);
      // Honor a saved parser choice once the extension that provides it has loaded.
      const savedSettings = (MarkEdit as unknown as { userSettings?: Record<string, unknown> } | undefined)?.userSettings;
      const savedRenderer = savedSettings?.markdownRenderer ?? savedSettings?.['preview.markdownRenderer'];
      if (savedRenderer === engine.id && getActiveMarkdownRenderer().id !== engine.id) {
        setMarkdownRenderer(engine.id);
      }
      window.dispatchEvent(new Event('markedit-renderers-changed'));
    },
    setMarkdownRenderer(id) {
      setMarkdownRenderer(id);
    },
    setDiagramServer(url) {
      const prev = getDiagramServer();
      setDiagramServer(url);
      if (getDiagramServer() !== prev) {
        refreshMarkdownPreview();
      }
    },
    togglePreviewSyncScroll() {
      togglePreviewSyncScroll();
    },
    setEditorLivePreview(enabled) {
      const centerLine = captureViewportCenterLine();
      const changed = setEditorLivePreview(enabled);
      const userSettings = (MarkEdit as unknown as { userSettings?: Record<string, unknown> } | undefined)?.userSettings;
      if (userSettings !== undefined) {
        userSettings.livePreview = enabled;
      }
      document.body.classList.toggle('markedit-mode-hybrid', getMarkdownPreviewMode() === 'editor' && enabled);
      if (changed && getMarkdownPreviewMode() !== 'preview') {
        scrollEditorToLine(centerLine, 'center', { select: false, focus: false });
      }
      if (changed) {
        publishViewState();
      }
    },
    setLivePreviewElements(elements) {
      setLivePreviewElements(elements as Partial<LivePreviewElements>);
    },
    setThemeExtension(capability) {
      (window.config as { themeExtension?: string }).themeExtension = capability;
      setThemeExtension(capability);
      applyPreviewThemeStyles();
    },
    setThemeMode(mode) {
      const currentTheme = (window.config as { theme?: string }).theme ?? 'supermark-light';
      applyThemePairResult(setThemeModeInPair(currentTheme, mode));
    },
    toggleDarkLightTheme() {
      const currentTheme = (window.config as { theme?: string }).theme ?? 'supermark-light';
      applyThemePairResult(toggleThemeInPair(currentTheme));
    },
    setPreviewThemeStyles(styles) {
      setPreviewThemeStyles(styles);
    },
    setSupermarkCaptionGuidelines(enabled) {
      setSupermarkCaptionGuidelines(enabled);
    },
    setCodeExecutionEnabled(enabled) {
      setCodeExecutionEnabled(enabled);
    },
    toggleEditorLivePreview() {
      const centerLine = captureViewportCenterLine();
      const next = !isEditorLivePreview();
      if (next && getMarkdownPreviewMode() !== 'editor') {
        setMarkdownPreviewMode('editor');
      }
      setEditorLivePreview(next);
      const userSettings = (MarkEdit as unknown as { userSettings?: Record<string, unknown> } | undefined)?.userSettings;
      if (userSettings !== undefined) {
        userSettings.livePreview = next;
      }
      const invoke = (window as unknown as {
        __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
      }).__TAURI_INTERNALS__?.invoke;
      if (typeof invoke === 'function') {
        void (async () => {
          try {
            await invoke('settings_update', { patch: { livePreview: next } });
          } catch {
            // ignore hosts without settings persistence
          }
        })();
      }
      document.body.classList.toggle('markedit-mode-hybrid', getMarkdownPreviewMode() === 'editor' && next);
      if (getMarkdownPreviewMode() !== 'preview') {
        scrollEditorToLine(centerLine, 'center', { select: false, focus: false });
      }
      publishViewState();
    },
    copyPreviewHtml() {
      void copyPreviewHtml();
    },
    exportPdf() {
      void exportMarkdownPdf();
    },
    exportPng() {
      void exportMarkdownPng();
    },
    exportJpg() {
      void exportMarkdownJpg();
    },
    exportHtml() {
      void exportMarkdownHtml();
    },
    exportWithPandoc(format: PandocExportFormat) {
      if (!isNativeExporterInstalled(format)) {
        void chromeUI.showAlert({
          title: 'Export Extension Required',
          message: `The "${format.toUpperCase()}" exporter is not installed. Install it from Extensions → Manage Exporters...`,
        });
        return;
      }
      void exportDocumentWithPandoc(format);
    },
    registerExporter(exporter: ExporterExtension) {
      registerExporter(exporter);
      window.dispatchEvent(new Event('markedit-exporters-changed'));
    },
    runExporterExtension(id: string) {
      return runExporterExtension(id);
    },
    openDocumentProperties() {
      closeActive();
      const modal = createFrontmatterModal({
        onClose: () => {
          activePanel = null;
          activeCloseHandler = null;
        },
      });
      activePanel = modal.element;
      activeCloseHandler = modal.close;
      root.appendChild(activePanel);
      modal.focus();
    },
    getPrintableDocumentHtml(options) {
      return buildActiveDocumentPrintHtml(options);
    },
    setDiagramRendering(mode) {
      const prev = getDiagramRendering();
      setDiagramRendering(mode);
      if (getDiagramRendering() !== prev) {
        refreshMarkdownPreview();
      }
    },
    setUiFontSize(size) {
      applyUiFontSize(size);
    },
    setUiFontFamily(family) {
      applyUiFontFamily(family);
    },
    setSidebarFontSize(size) {
      applySidebarFontSize(size);
    },
    setSidebarFontFamily(family) {
      applySidebarFontFamily(family);
    },
    setUiLanguage(language) {
      applyUiLanguageSetting(language);
    },
  };

  window.chromeUI = chromeUI;
  setupEditorContextMenu();

  // Restore the saved parser choice (`preview.markdownRenderer`) injected with the user settings.
  const savedSettings = (MarkEdit as unknown as { userSettings?: Record<string, unknown> } | undefined)?.userSettings;
  const savedLanguage = savedSettings?.language ?? savedSettings?.['general.language'];
  applyUiLanguageSetting(savedLanguage);
  const savedRenderer = savedSettings?.markdownRenderer ?? savedSettings?.['preview.markdownRenderer'];
  const savedDiagramServer = savedSettings?.diagramServer ?? savedSettings?.['preview.diagramServer'];
  if (typeof savedDiagramServer === 'string') {
    setDiagramServer(savedDiagramServer);
  }
  const savedDiagramRendering = savedSettings?.diagramRendering ?? savedSettings?.['preview.diagramRendering'];
  if (typeof savedDiagramRendering === 'string') {
    setDiagramRendering(savedDiagramRendering);
  }
  if (typeof savedRenderer === 'string' && savedRenderer.length > 0) {
    setMarkdownRenderer(savedRenderer);
  }
  const savedCaptionGuidelines = savedSettings?.supermarkCaptionGuidelines
    ?? savedSettings?.['preview.supermarkCaptionGuidelines'];
  if (typeof savedCaptionGuidelines === 'boolean') {
    setSupermarkCaptionGuidelines(savedCaptionGuidelines);
  }
  const savedLivePreviewElements = savedSettings?.livePreviewElements ?? savedSettings?.['editor.livePreviewElements'];
  if (typeof savedLivePreviewElements === 'object' && savedLivePreviewElements !== null) {
    setLivePreviewElements(savedLivePreviewElements as Partial<LivePreviewElements>);
  }
  const savedLivePreview = savedSettings?.livePreview ?? savedSettings?.['editor.livePreview'];
  if (typeof savedLivePreview === 'boolean') {
    setEditorLivePreview(savedLivePreview);
    document.body.classList.toggle('markedit-mode-hybrid', getMarkdownPreviewMode() === 'editor' && savedLivePreview);
  }
  const savedCodeExecution = savedSettings?.enableCodeExecution
    ?? savedSettings?.['preview.enableCodeExecution'];
  if (typeof savedCodeExecution === 'boolean') {
    setCodeExecutionEnabled(savedCodeExecution);
  }
  const reducedTransparency = savedSettings?.reduceTransparency ?? savedSettings?.['window.reduceTransparency'];
  if (reducedTransparency !== undefined) {
    const reduced = Boolean(reducedTransparency);
    document.documentElement.dataset.reduceTransparency = String(reduced);
    document.body.classList.toggle('markedit-reduce-transparency', reduced);
  }
  const savedUiFontSize = savedSettings?.uiFontSize ?? savedSettings?.['window.uiFontSize'];
  if (typeof savedUiFontSize === 'number' && Number.isFinite(savedUiFontSize)) {
    applyUiFontSize(savedUiFontSize);
  }
  const savedUiFontFamily = savedSettings?.uiFontFamily ?? savedSettings?.['window.uiFontFamily'];
  applyUiFontFamily(typeof savedUiFontFamily === 'string' ? savedUiFontFamily : '');
  const savedSidebarFontSize = savedSettings?.sidebarFontSize ?? savedSettings?.['window.sidebarFontSize'];
  if (typeof savedSidebarFontSize === 'number' && Number.isFinite(savedSidebarFontSize)) {
    applySidebarFontSize(savedSidebarFontSize);
  }
  const savedSidebarFontFamily = savedSettings?.sidebarFontFamily ?? savedSettings?.['window.sidebarFontFamily'];
  applySidebarFontFamily(typeof savedSidebarFontFamily === 'string' ? savedSidebarFontFamily : '');
  initPreviewThemeStyles(savedSettings?.previewThemeStyles ?? savedSettings?.['preview.themeStyles']);
  // Preview code blocks use the code languages extensions add to the editor.
  setUserCodeLanguages(userCodeLanguages);

  const markEdit = MarkEdit as unknown as Record<string, unknown>;
  markEdit.setMarkdownStandard = (standard: string) => chromeUI.setMarkdownStandard(standard);
  markEdit.getMarkdownStandard = () => chromeUI.getMarkdownStandard();
  markEdit.registerMarkdownRenderer = (engine: MarkdownRendererEngine) => chromeUI.registerMarkdownRenderer(engine);
  // Renderer plugins for diagrams (```lang blocks) and LaTeX math, see modules/markdown-renderer/plugins.
  markEdit.registerDiagramPlugin = (plugin: DiagramPlugin) => {
    registerDiagramPlugin(plugin);
    refreshMarkdownPreview();
  };
  markEdit.registerMathPlugin = (plugin: MathPlugin, activate = true) => {
    registerMathPlugin(plugin, activate);
    refreshMarkdownPreview();
  };
  markEdit.listDiagramPlugins = () => listDiagramPlugins().map(plugin => ({ id: plugin.id, name: plugin.name, languages: [...plugin.languages] }));
  markEdit.diagramPlaceholder = diagramPlaceholder;
  markEdit.clearDiagramCache = () => {
    clearDiagramCache();
    refreshMarkdownPreview();
  };
  markEdit.markDiagramRendered = markDiagramRendered;
  markEdit.markDiagramFailed = markDiagramFailed;
  markEdit.setMarkdownRenderer = (id: string) => chromeUI.setMarkdownRenderer(id);
  markEdit.registerExporter = (exporter: ExporterExtension) => chromeUI.registerExporter(exporter);
  markEdit.registerTheme = registerTheme;

  const attachEditorScrollIndicator = () => {
    const scroller = (window as unknown as { editor?: { scrollDOM?: HTMLElement } }).editor?.scrollDOM;
    if (scroller !== undefined) {
      attachOverlayScrollIndicator(scroller);
    }
  };
  attachEditorScrollIndicator();
  window.addEventListener('markedit-editor-reset', attachEditorScrollIndicator);

  // Re-initialising (tests, editor resets) must not stack listeners: a toggle shortcut handled
  // twice would cancel itself.
  if (chromeKeydownHandler !== undefined) {
    window.removeEventListener('keydown', chromeKeydownHandler, true);
  }
  const keybindingActions: Record<string, () => void> = {
    openFind: () => chromeUI.openFindBar(false),
    openReplace: () => chromeUI.openFindBar(true),
    quickOpen: () => chromeUI.openQuickOpen(),
    commandPalette: () => chromeUI.openCommandPalette(),
    gotoLine: () => chromeUI.openGotoLine(),
    toggleToc: () => chromeUI.toggleToc(),
    toggleStatistics: () => chromeUI.toggleStatistics(),
    toggleSplitPreview: () => chromeUI.toggleMarkdownPreview('split'),
    togglePreview: () => chromeUI.toggleMarkdownPreview('preview'),
    searchInFiles: () => { if (!isSidebarVisible()) toggleSidebar(true); setActiveTab('search', true); },
    openFiles: () => { if (!isSidebarVisible()) toggleSidebar(true); setActiveTab('files', true); },
    toggleSidebar: () => toggleSidebar(),
    openGraph: () => chromeUI.openGraphModal(),
    toggleReferencePane: () => toggleReferencePane(),
    ...(__ENABLE_MANUSCRIPT_COMPILE__
      ? { openCompileModal: () => chromeUI.openCompileModal?.() }
      : {}),
    newTab: () => createNewTab(),
    closeTab: () => {
      const active = getActiveTab();
      if (active !== null) {
        void closeTab(active.id);
      }
    },
    reopenClosedTab: () => { void reopenLastClosedTab(); },
    nextTab: () => { stepAdjacentTab(1); },
    prevTab: () => { stepAdjacentTab(-1); },
  };

  chromeKeydownHandler = (event: KeyboardEvent) => {
    // One lookup for defaults and user overrides (Settings -> Assistant -> Keyboard Shortcuts).
    // The map never runs two actions for one combo, so no default path can fire alongside it.
    const settings = (MarkEdit as unknown as { userSettings?: { keybindings?: string } }).userSettings;
    const actionId = resolveKeybinding(settings?.keybindings, event);
    if (actionId !== undefined) {
      const run = keybindingActions[actionId];
      if (typeof run === 'function') {
        run();
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }

    if (event.key === 'Escape') {
      // An open drop-down inside a dialog closes first; the dialog stays.
      const popup = document.querySelector('.markedit-theme-picker.is-open');
      if (popup !== null) {
        popup.dispatchEvent(new Event('markedit-close-popup'));
        event.preventDefault();
        return;
      }
      chromeUI.closeAll();
      webModules.core.restoreFocus();
      event.preventDefault();
      return;
    }
  };
  window.addEventListener('keydown', chromeKeydownHandler, true);
}
