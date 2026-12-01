import { detectWindowControlsPlatform } from './utils';
import type { WebModuleCore } from '../bridge/web/core';
import type { WebModuleSelection } from '../bridge/web/selection';
import type { WebModuleSearch } from '../bridge/web/search';
import type { WebModuleTableOfContents } from '../bridge/web/toc';

import { createFindBar, FindBarApi } from './findBar';
import { createTocPopover } from './tocPopover';
import { createStatisticsPopover } from './statisticsPopover';
import { createGotoLinePrompt } from './gotoLine';
import { createPromptModal } from './promptModal';
import { showContextMenu } from './contextMenu';
import { setupEditorContextMenu } from './editorContextMenu';
import { createExtensionsModal, ExtensionsManagerTab } from './extensionsModal';
import { createSettingsModal, SettingsTab } from './settingsModal';
import { createVersionHistoryModal } from './versionHistoryModal';
import { toggleSidebar, setActiveTab, isSidebarVisible } from './sidebar';
import {
  getMarkdownPreviewMode,
  setMarkdownPreviewMode,
  toggleMarkdownPreview,
  setMarkdownStandard,
  getMarkdownStandard,
  registerMarkdownRenderer,
  setMarkdownRenderer,
  refreshMarkdownPreview,
  publishViewState,
  togglePreviewSyncScroll,
  copyPreviewHtml,
  MarkdownPreviewMode,
} from './markdownPreview';
import { isEditorLivePreview, setEditorLivePreview } from './liveEditorPreview';
import { setThemeExtension } from './themeExtensions';
import { applyPreviewThemeStyles, initPreviewThemeStyles, setPreviewThemeStyles } from './previewThemeStyles';
import { setUserCodeLanguages } from '../modules/markdown-renderer/plugins/syntaxHighlight';
import { userCodeLanguages } from '../api/methods';

async function saveLivePreview(enabled: boolean): Promise<void> {
  try {
    await window.__TAURI_INTERNALS__?.invoke('settings_update', { patch: { livePreview: enabled } });
  } catch (error) {
    console.error('Failed to save the live preview setting:', error);
  }
}
import type { MarkdownRendererEngine, DiagramPlugin, MathPlugin } from '../modules/markdown-renderer';
import {
  registerDiagramPlugin,
  registerMathPlugin,
  getActiveMarkdownRenderer,
  listDiagramPlugins,
  setDiagramServer,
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

  let activePanel: HTMLElement | null = null;
  let activeFindBar: FindBarApi | null = null;
  let activeCloseHandler: (() => void) | null = null;

  const closeActive = () => {
    activeFindBar?.dispose();
    activeFindBar = null;
    activeCloseHandler?.();
    activeCloseHandler = null;
    activePanel?.remove();
    activePanel = null;
  };

  const chromeUI: ChromeUI = {
    openFindBar(withReplace = false) {
      closeActive();
      const findBar = createFindBar(withReplace, () => chromeUI.closeFindBar());
      activeFindBar = findBar;
      activePanel = findBar.element;
      root.appendChild(activePanel);
      findBar.focus();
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
    openExtensionsManager(initialTab = 'discover') {
      closeActive();

      const modal = createExtensionsModal(initialTab as ExtensionsManagerTab, () => {
        activePanel = null;
        activeCloseHandler = null;
      });

      activePanel = modal.element;
      activeCloseHandler = () => modal.element.remove();
      root.appendChild(activePanel);
      modal.focus();
    },
    openSettings(initialTab = 'editor') {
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
    toggleMarkdownPreview(preferredMode) {
      toggleMarkdownPreview(preferredMode as 'split' | 'preview' | undefined);
    },
    setMarkdownPreviewMode(mode) {
      setMarkdownPreviewMode(mode as MarkdownPreviewMode);
    },
    getMarkdownPreviewMode() {
      return getMarkdownPreviewMode();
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
    },
    setMarkdownRenderer(id) {
      setMarkdownRenderer(id);
    },
    setDiagramServer(url) {
      setDiagramServer(url);
      refreshMarkdownPreview();
    },
    togglePreviewSyncScroll() {
      togglePreviewSyncScroll();
    },
    setEditorLivePreview(enabled) {
      if (setEditorLivePreview(enabled)) {
        publishViewState();
      }
    },
    setThemeExtension(capability) {
      (window.config as { themeExtension?: string }).themeExtension = capability;
      setThemeExtension(capability);
      applyPreviewThemeStyles();
    },
    setPreviewThemeStyles(styles) {
      setPreviewThemeStyles(styles);
    },
    toggleEditorLivePreview() {
      const enabled = !isEditorLivePreview();
      setEditorLivePreview(enabled);
      publishViewState();
      // Saved, and applied to the other windows by the settings live sync.
      void saveLivePreview(enabled);
    },
    copyPreviewHtml() {
      void copyPreviewHtml();
    },
    setDiagramRendering(mode) {
      setDiagramRendering(mode);
      refreshMarkdownPreview();
    },
  };

  window.chromeUI = chromeUI;
  setupEditorContextMenu();

  // Restore the saved parser choice (`preview.markdownRenderer`) injected with the user settings.
  const savedSettings = (MarkEdit as unknown as { userSettings?: Record<string, unknown> } | undefined)?.userSettings;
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
  const reducedTransparency = savedSettings?.reduceTransparency ?? savedSettings?.['window.reduceTransparency'];
  if (reducedTransparency !== undefined) {
    const reduced = Boolean(reducedTransparency);
    document.documentElement.dataset.reduceTransparency = String(reduced);
    document.body.classList.toggle('markedit-reduce-transparency', reduced);
  }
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

  // Re-initialising (tests, editor resets) must not stack listeners: a toggle shortcut handled
  // twice would cancel itself.
  if (chromeKeydownHandler !== undefined) {
    window.removeEventListener('keydown', chromeKeydownHandler, true);
  }
  const keybindingActions: Record<string, () => void> = {
    openFind: () => chromeUI.openFindBar(false),
    openReplace: () => chromeUI.openFindBar(true),
    gotoLine: () => chromeUI.openGotoLine(),
    toggleToc: () => chromeUI.toggleToc(),
    toggleStatistics: () => chromeUI.toggleStatistics(),
    toggleSplitPreview: () => chromeUI.toggleMarkdownPreview('split'),
    togglePreview: () => chromeUI.toggleMarkdownPreview('preview'),
    searchInFiles: () => { if (!isSidebarVisible()) toggleSidebar(true); setActiveTab('search', true); },
    openFiles: () => { if (!isSidebarVisible()) toggleSidebar(true); setActiveTab('files', true); },
    toggleSidebar: () => toggleSidebar(),
  };

  chromeKeydownHandler = (event: KeyboardEvent) => {
    const modifier = event.ctrlKey || event.metaKey;
    // User-configurable keybindings (Settings -> Keyboard) take priority.
    try {
      const settings = (MarkEdit as unknown as { userSettings?: { keybindings?: string } }).userSettings;
      const raw = settings?.keybindings;
      if (typeof raw === 'string' && raw.trim().length > 0 && modifier) {
        const parsed = JSON.parse(raw) as Record<string, string>;
        const keyName = event.key.length === 1 ? event.key.toUpperCase() : event.key;
        const combo = ['Ctrl', event.shiftKey ? 'Shift' : '', event.altKey ? 'Alt' : '', keyName].filter(Boolean).join('+');
        const actionId = parsed[combo];
        if (typeof actionId === 'string' && typeof keybindingActions[actionId] === 'function') {
          keybindingActions[actionId]();
          event.preventDefault();
          event.stopPropagation();
          return;
        }
      }
    } catch {
      // ignore malformed keybindings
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

    if (!modifier) {
      return;
    }

    if (!event.shiftKey && !event.altKey && event.key === 'f') {
      chromeUI.openFindBar(false);
      event.preventDefault();
    } else if (!event.shiftKey && !event.altKey && event.key === 'h') {
      chromeUI.openFindBar(true);
      event.preventDefault();
    } else if (!event.shiftKey && !event.altKey && event.key === 'g') {
      chromeUI.openGotoLine();
      event.preventDefault();
    } else if (event.shiftKey && !event.altKey && event.key === 'O') {
      chromeUI.toggleToc();
      event.preventDefault();
    } else if (event.shiftKey && !event.altKey && event.key === 'I') {
      chromeUI.toggleStatistics();
      event.preventDefault();
    } else if (event.shiftKey && !event.altKey && (event.key === 'P' || event.key === 'p')) {
      chromeUI.toggleMarkdownPreview('split');
      event.preventDefault();
      event.stopPropagation();
    } else if (event.shiftKey && !event.altKey && (event.key === 'V' || event.key === 'v')) {
      // Ctrl+Shift+V (as in VS Code). Ctrl+Alt+P was avoided: Ctrl+Alt is AltGr on many layouts.
      chromeUI.toggleMarkdownPreview('preview');
      event.preventDefault();
      event.stopPropagation();
    } else if (event.shiftKey && !event.altKey && (event.key === 'F' || event.key === 'f')) {
      // Ctrl+Shift+F: search in files sidebar.
      if (!isSidebarVisible()) toggleSidebar(true);
      setActiveTab('search', true);
      event.preventDefault();
    } else if (event.shiftKey && !event.altKey && (event.key === 'E' || event.key === 'e')) {
      if (!isSidebarVisible()) toggleSidebar(true);
      setActiveTab('files', true);
      event.preventDefault();
    }
  };
  window.addEventListener('keydown', chromeKeydownHandler, true);
}
