import { Config, Dynamics } from '../config';
import { WebModule } from '../bridge/webModule';
import { NativeModuleCore } from '../bridge/native/core';
import { NativeModuleCompletion } from '../bridge/native/completion';
import { NativeModuleTokenizer } from '../bridge/native/tokenizer';
import { NativeModuleAPI } from '../bridge/native/api';
import { NativeModuleFoundationModels } from '../bridge/native/foundationModels';
import { NativeModuleTranslation } from '../bridge/native/translation';
import { NativeModuleSecretStorage } from '../bridge/native/secretStorage';
import { WebMenuItem } from './WebMenuItem';
import { WebPoint } from './WebPoint';

import type { EditorView } from '@codemirror/view';
import type { Extension } from '@codemirror/state';
import type { TagStyle } from '@codemirror/language';
import type { MarkdownRendererEngine } from '../modules/markdown-renderer/types';
import type { ExporterExtension } from '../modules/exporters';
import type { MarkEdit } from 'markedit-api';

declare global {
  const __ENABLE_MANUSCRIPT_COMPILE__: boolean;
  type CodeGen_Int = number & { _brand: never };
  type CodeGen_UInt64 = number & { _brand: never };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type CodeGen_Self = any & { _brand: never };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type CodeGen_Dict = any & { _brand: never };
}

interface WebKit {
  messageHandlers?: {
    bridge?: {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      postMessage: (object: any) => Promise<any>;
    };
  };
}

interface TauriInternals {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  invoke: (cmd: string, args?: Record<string, unknown>) => Promise<any>;
}

declare global {
  // https://github.com/MarkEdit-app/MarkEdit-api
  const MarkEdit: MarkEdit;

  interface Window {
    webkit?: WebKit;
    __TAURI_INTERNALS__?: TauriInternals;
    editor: EditorView;
    config: Config;
    dynamics: Dynamics;
    webModules: Record<string, WebModule>;
    nativeModules: {
      core: NativeModuleCore;
      completion: NativeModuleCompletion;
      tokenizer: NativeModuleTokenizer;
      api: NativeModuleAPI;
      foundationModels: NativeModuleFoundationModels;
      translation: NativeModuleTranslation;
      secretStorage: NativeModuleSecretStorage;
    };
    __extractStyleRules__: (theme: Extension) => string[] | undefined;
    __extractHighlightSpecs__: (theme: Extension) => TagStyle[] | undefined;
    __flattenThemeExtensions__: (theme: Extension) => Extension[];

    chromeUI?: ChromeUI;
  }

  interface ChromeUI {
    openFindBar(withReplace?: boolean): void;
    closeFindBar(): void;
    openQuickOpen(): void;
    openCommandPalette(): void;
    toggleToc(): void;
    toggleStatistics(): void;
    openGotoLine(): void;
    showAlert(options?: { title?: string; message?: string; buttons?: string[] }): Promise<number>;
    showTextBox(options?: { title?: string; defaultValue?: string; placeholder?: string }): Promise<string | undefined>;
    showContextMenu(options: { items: WebMenuItem[]; location?: WebPoint }): void;
    openExtensionsManager(initialTab?: 'discover' | 'installed' | 'updates', mode?: 'theme' | 'parser' | 'exporter'): void;
    openSettings(initialTab?: 'editor' | 'preview' | 'assistant' | 'general' | 'window'): void;
    openAbout(options?: { version?: string; author?: string }): void;
    openLicenses(options?: { version?: string; licensesText?: string }): void;
    openVersionHistory(): void;
    openTemplatesModal(): void;
    openGraphModal(initialMode?: 'workspace' | 'local'): void;
    openDiagnosticsModal(): void;
    openGitCloneModal(): void;
    openCompileModal?(options?: { folderPath?: string | null }): void;
    quickCompile?(): void;
    openCorkboardModal?(): void;
    openScriveningsModal?(): void;
    openDualEditorPane?(filePath?: string): void;
    openSnapshotsModal?(): void;
    toggleWritingInspector?(): void;
    openTargetsModal?(): void;
    toggleStyleCheck?(): void;
    togglePosHighlight?(): void;
    openManuscriptReportModal?(): void;
    toggleReadAloudBar?(): void;
    captureAlternateTake?(): void;
    openRevisionModal?(): void;
    openReferencePane(filePath?: string): Promise<void>;
    toggleReferencePane(): void;
    toggleSidebar(forceState?: boolean): void;
    isSidebarPinned(): boolean;
    setSidebarPinned(pinned: boolean): void;
    toggleSidebarPinned(): boolean;
    setWorkspaceFolder(path: string, options?: { revealSidebar?: boolean }): void;
    closeWorkspaceFolder?(): void;
    refreshFolder?(): Promise<void>;
    newTab(): void;
    setUiFontSize(size: number): void;
    setUiFontFamily(family: string): void;
    setSidebarFontSize(size: number): void;
    setSidebarFontFamily(family: string): void;
    setUiLanguage?(language: string): void;
    setFocusModeScope(scope: 'line' | 'sentence' | 'paragraph'): void;
    toggleMarkdownPreview(preferredMode?: 'split' | 'preview'): void;
    setMarkdownPreviewMode(mode: 'editor' | 'preview' | 'split'): void;
    formatPreviewSelection?(kind: 'highlight' | 'bold' | 'italic'): boolean;
    openBookmarkPicker?(options?: { fromPreviewSelection?: boolean; line?: number; anchorText?: string }): void;
    markReadingPosition?(): Promise<boolean>;
    jumpToNextReadPosition?(): Promise<boolean>;
    openBookmarksPanel?(): void;
    getActiveDocumentBookmarks?(): Array<{
      id: string;
      path: string;
      line: number;
      anchorText: string;
      tag: string;
      tagLabel: string;
      tagIcon: string;
      tagColor: string;
      note?: string;
    }>;
    refreshActiveDocumentBookmarks?(): Promise<Array<{
      id: string;
      path: string;
      line: number;
      anchorText: string;
      tag: string;
      tagLabel: string;
      tagIcon: string;
      tagColor: string;
      note?: string;
    }>>;
    addBookmarkAtCurrentPosition?(tag: string): Promise<boolean>;
    jumpToBookmarkById?(id: string): Promise<boolean>;
    deleteBookmarkById?(id: string): Promise<boolean>;
    getMarkdownPreviewMode(): 'editor' | 'preview' | 'split';
    toggleSlidePreview(): void;
    setMarkdownStandard(standard: string): void;
    getMarkdownStandard(): string;
    registerMarkdownRenderer(engine: MarkdownRendererEngine): void;
    setMarkdownRenderer(id: string): void;
    setDiagramServer(url: string): void;
    setDiagramRendering(mode: string): void;
    togglePreviewSyncScroll(): void;
    setEditorLivePreview(enabled: boolean): void;
    setLivePreviewElements(elements: Partial<Record<'tables' | 'images' | 'diagrams' | 'math' | 'embeds' | 'callouts' | 'tasks' | 'inlineSyntax', boolean>>): void;
    setThemeExtension(capability: string): void;
    setThemeMode(mode: 'light' | 'dark'): void;
    toggleDarkLightTheme(): void;
    /** Preview typography per theme (`preview.themeStyles`). */
    setPreviewThemeStyles(styles: unknown): void;
    setSupermarkCaptionGuidelines(enabled: boolean): void;
    setCodeExecutionEnabled(enabled: boolean): void;
    toggleEditorLivePreview(): void;
    copyPreviewHtml(): void;
    exportPdf(): void;
    exportPng(): void;
    exportJpg(): void;
    exportHtml(): void;
    exportWithPandoc(format: 'docx' | 'epub' | 'hwpx' | 'pages' | 'html'): void;
    registerExporter(exporter: ExporterExtension): void;
    runExporterExtension(id: string): Promise<boolean>;
    openDocumentProperties(): void;
    getPrintableDocumentHtml(options?: { pageSize?: string; orientation?: string; language?: string }): Promise<{ html: string; title: string; suggestedFileName: string }>;
    closeAll(): void;
  }
}

export {};
