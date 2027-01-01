import { replaceText, resetEditor, ReplaceGranularity, getEditorText } from './core';
import { isContentDirty, markContentClean } from './modules/history';
import { setDocumentPath } from './common/documentPath';
import { isImageFilePath } from './common/documentKind';
import { notifyAppReady } from './api/methods';
import { createExternalChangeModal, ExternalChangeAction } from './chrome/externalChangeModal';
import { showAlert } from './api/ui';
import { resetThemeContributions, setThemeExtension, applyThemeSelection, beginExtensionScript, endExtensionScript } from './chrome/themeExtensions';
import {
  setMarkdownRendererAvailable,
  setActiveMarkdownRenderer,
  listMarkdownRenderers,
  getActiveMarkdownRenderer,
  resetExtensionMarkdownRenderers,
} from './modules/markdown-renderer';
import { setStatusBarDocumentMeta } from './chrome/statusBar';
import { openImageInTab, restoreSessionTabs } from './chrome/documentTabs';
import { resetExtensionExporters } from './modules/exporters';
import { syncExportersToHost } from './chrome/exporterRunner';

/**
 * Loads the document and installed extensions that the desktop host returns from
 * `core.notifyWindowDidLoad` (and later through `document_content` / `extensions_bootstrap`).
 *
 * Everything arrives as data over IPC and is applied here, instead of being injected as one
 * large script: a multi-megabyte `eval` (e.g. with a big extension installed) can fail in
 * WebView2, which left windows empty. Each extension runs on its own, so one broken extension
 * cannot keep the document from loading.
 */

export interface ExtensionStyle {
  name: string;
  css: string;
}

export interface ExtensionScript {
  path: string;
  capability: string;
  source: string;
}

export interface ExtensionBootstrap {
  styles: ExtensionStyle[];
  scripts: ExtensionScript[];
  /** Built-in extensions the user turned off (e.g. `supermarkdown`). */
  disabledBuiltins?: string[];
}

/** Built-in extension id → the Markdown renderer it provides. */
const builtinRenderers: Record<string, string> = {};

/** Applies the on/off state of built-in extensions (their renderers come and go). */
export function applyBuiltinExtensions(disabled: string[]): void {
  let activeChanged = false;
  for (const [builtin, renderer] of Object.entries(builtinRenderers)) {
    activeChanged = setMarkdownRendererAvailable(renderer, !disabled.includes(builtin)) || activeChanged;
  }

  if (activeChanged) {
    switchRenderer('super');
  }
}

export interface HostDocument {
  text?: string;
  /** Unsaved text recovered from a backup, applied as an undoable edit. */
  restoreText?: string | null;
  extensions?: ExtensionBootstrap;
  /** Absolute path of the document on disk, if it has been saved. */
  filePath?: string | null;
  /** Absolute path of a folder passed via OS context menu / CLI to open in the sidebar. */
  folderPath?: string | null;
  encoding?: string;
  lineEndings?: string;
}

interface ScriptHooks {
  __prepareScriptContexts__?: (scripts: { path: string; capability: string }[]) => void;
  __runScriptWithContext__?: (key: string, execute: (...args: unknown[]) => void) => void;
}

function invokeHost(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  return window.__TAURI_INTERNALS__?.invoke;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Replaces the user stylesheets and runs the enabled scripts in their script contexts. */
function switchRenderer(id: string): void {
  if (window.chromeUI === undefined) {
    setActiveMarkdownRenderer(id);
  } else {
    window.chromeUI.setMarkdownRenderer(id);
  }
}

/** The parser saved in settings (`preview.markdownRenderer`). */
function savedRenderer(): string | undefined {
  const settings = (globalThis as { MarkEdit?: { userSettings?: Record<string, unknown> } }).MarkEdit?.userSettings;
  const value = settings?.markdownRenderer ?? settings?.['preview.markdownRenderer'];
  return typeof value === 'string' ? value : undefined;
}

/** The theme extension chosen in Settings (`editor.themeExtension`); none uses the built-in theme. */
function configuredThemeExtension(): string {
  const value = (window.config as { themeExtension?: unknown } | undefined)?.themeExtension;
  return typeof value === 'string' ? value : '';
}

export function applyExtensions(bootstrap: ExtensionBootstrap): void {
  applyBuiltinExtensions(bootstrap.disabledBuiltins ?? []);
  document.querySelectorAll('style[data-markedit-user-style]').forEach(element => element.remove());
  for (const style of bootstrap.styles) {
    const element = document.createElement('style');
    element.setAttribute('data-markedit-user-style', style.name);
    element.textContent = style.css;
    document.head.appendChild(element);
  }

  // Reset extension-registered parsers and themes before running active scripts so disabled or
  // uninstalled extensions vanish cleanly without requiring an app restart.
  const previousParserId = getActiveMarkdownRenderer().id;
  const activeParserWasExtension = resetExtensionMarkdownRenderers();
  resetExtensionExporters();
  resetThemeContributions();
  setThemeExtension(configuredThemeExtension());

  if (bootstrap.scripts.length === 0) {
    applyThemeSelection();
    if (activeParserWasExtension && getActiveMarkdownRenderer().id !== previousParserId) {
      switchRenderer('super');
    }
    syncExportersToHost();
    window.dispatchEvent(new Event('markedit-renderers-changed'));
    window.dispatchEvent(new Event('markedit-exporters-changed'));
    return;
  }

  const hooks = window as unknown as ScriptHooks;
  try {
    hooks.__prepareScriptContexts__?.(bootstrap.scripts.map(({ path, capability }) => ({ path, capability })));
  } catch (error) {
    console.error('[MarkEdit] Failed to prepare extension contexts:', error);
  }

  for (const script of bootstrap.scripts) {
    beginExtensionScript();
    try {
      // Compiling here turns a syntax error into an exception for this script only.
      const run = new Function('MarkEdit', 'require', `${script.source}\n//# sourceURL=${script.capability}`) as (...args: unknown[]) => void;
      hooks.__runScriptWithContext__?.(script.capability, run);
    } catch (error) {
      console.error(`[MarkEdit] Failed to run extension ${script.capability}:`, error);
    } finally {
      endExtensionScript(script.capability);
    }
  }
  applyThemeSelection();

  const desired = savedRenderer();
  if (desired !== undefined && desired !== getActiveMarkdownRenderer().id && listMarkdownRenderers().some(e => e.id === desired)) {
    switchRenderer(desired);
  } else if (activeParserWasExtension && !listMarkdownRenderers().some(e => e.id === previousParserId)) {
    switchRenderer('super');
  }
  syncExportersToHost();
  window.dispatchEvent(new Event('markedit-renderers-changed'));
  window.dispatchEvent(new Event('markedit-exporters-changed'));
}

/** Applies a `notifyWindowDidLoad` reply: extensions first, then the document, then app-ready. */
export async function loadHostDocument(reply: unknown): Promise<void> {
  if (!isObject(reply)) {
    return;
  }

  const document = reply as HostDocument;
  if (typeof document.filePath === 'string' || document.filePath === null) {
    setDocumentPath(document.filePath ?? null);
  }
  setStatusBarDocumentMeta({
    encoding: document.encoding,
    lineEndings: document.lineEndings,
  });
  if (isObject(document.extensions)) {
    applyExtensions({
      styles: Array.isArray(document.extensions.styles) ? document.extensions.styles : [],
      scripts: Array.isArray(document.extensions.scripts) ? document.extensions.scripts : [],
      disabledBuiltins: Array.isArray(document.extensions.disabledBuiltins) ? document.extensions.disabledBuiltins : [],
    });
  }

  if (typeof document.text === 'string') {
    try {
      await resetEditor(document.text);
      if (typeof document.restoreText === 'string' && document.restoreText !== document.text) {
        replaceText(document.restoreText, ReplaceGranularity.wholeDocument);
      }
    } catch (error) {
      console.error('[MarkEdit] Failed to load the document:', error);
    }
  }

  await restoreSessionTabs();

  if (typeof document.filePath === 'string' && isImageFilePath(document.filePath)) {
    await openImageInTab({ filePath: document.filePath });
  }

  if (typeof document.folderPath === 'string' && document.folderPath.length > 0) {
    const openFolderHook = (window as unknown as { __markeditOpenFolder?: (path: string) => void }).__markeditOpenFolder;
    openFolderHook?.(document.folderPath);
  }

  try {
    notifyAppReady();
  } catch (error) {
    console.error('[MarkEdit] notifyAppReady failed:', error);
  }
}

// Reload / 3-way merge prompt when the open file changes, moves, or is deleted on disk
// (triggered by the Rust file watcher). Debounce bursts of change events into a single prompt.
let externalChangeTimer: ReturnType<typeof setTimeout> | undefined;
let externalChangePromptOpen = false;
let externalMissingPromptOpen = false;

async function showExternalMergeDialog(
  filePath: string,
  baseText: string,
  mineText: string,
  diskText: string,
): Promise<ExternalChangeAction> {
  const hostRoot = document.querySelector('.markedit-chrome-root') ?? document.body;
  const controller = createExternalChangeModal(
    { filePath, baseText, mineText, diskText },
    () => {},
  );
  hostRoot.appendChild(controller.element);
  controller.focus();
  return controller.promise;
}

(window as unknown as { __markeditExternalFileChanged?: (path: string) => void }).__markeditExternalFileChanged = (path: string) => {
  if (externalChangePromptOpen) {
    return;
  }
  if (externalChangeTimer !== undefined) {
    clearTimeout(externalChangeTimer);
  }
  externalChangeTimer = setTimeout(async () => {
    externalChangeTimer = undefined;
    externalChangePromptOpen = true;
    try {
      const dirty = isContentDirty();
      if (!dirty) {
        // No unsaved changes: silently apply the external version.
        await reloadDocumentFromHost();
        return;
      }

      const invoke = invokeHost();
      if (invoke !== undefined) {
        try {
          const diffPayload = await invoke('external_change_diff') as {
            base?: unknown;
            disk?: unknown;
            filePath?: unknown;
          } | undefined;
          if (
            isObject(diffPayload)
            && typeof diffPayload.base === 'string'
            && typeof diffPayload.disk === 'string'
          ) {
            const action = await showExternalMergeDialog(
              typeof diffPayload.filePath === 'string' ? diffPayload.filePath : path,
              diffPayload.base,
              getEditorText(),
              diffPayload.disk,
            );
            if (action.type === 'apply-merge') {
              replaceText(action.text, ReplaceGranularity.wholeDocument);
              return;
            }
            if (action.type === 'reload-disk') {
              await invoke('save_idle_backup', { text: getEditorText() });
              await reloadDocumentFromHost();
              return;
            }
            return;
          }
        } catch (error) {
          console.error('[MarkEdit] Failed to load external diff:', error);
        }
      }

      // Fallback alert prompt when diff payload could not be loaded.
      const reloadResult = await showAlert({
        title: 'SuperMark',
        message: 'The file changed on disk while you have unsaved changes. Back up your changes and reload from disk? (Cancel keeps your changes.)',
        buttons: ['Reload', 'Cancel'],
      });
      if (reloadResult === 0) {
        if (invoke !== undefined) {
          await invoke('save_idle_backup', { text: getEditorText() });
        }
        await reloadDocumentFromHost();
      }
    } finally {
      externalChangePromptOpen = false;
    }
  }, 500);
};

(window as unknown as { __markeditExternalFileMissing?: (path: string) => void }).__markeditExternalFileMissing = (path: string) => {
  if (externalMissingPromptOpen) {
    return;
  }
  externalMissingPromptOpen = true;
  void (async () => {
    try {
      const fileName = path.split(/[\\/]/).pop() ?? path;
      const choice = await showAlert({
        title: 'File Removed or Renamed',
        message: `"${fileName}" was moved or deleted outside SuperMark. Your current text is still in memory.`,
        buttons: ['Save As...', 'Keep Open', 'Close Window'],
      });
      if (choice === 0) {
        const invoke = invokeHost();
        if (invoke !== undefined) {
          await invoke('save_document_content', { text: getEditorText(), saveAs: true, silent: false });
        }
      } else if (choice === 2) {
        window.close();
      }
    } finally {
      externalMissingPromptOpen = false;
    }
  })();
};

(window as unknown as { __markeditDocumentMetaChanged?: (meta: { encoding?: string; lineEndings?: string }) => void }).__markeditDocumentMetaChanged = (meta) => {
  if (isObject(meta)) {
    setStatusBarDocumentMeta({
      encoding: typeof meta.encoding === 'string' ? meta.encoding : undefined,
      lineEndings: typeof meta.lineEndings === 'string' ? meta.lineEndings : undefined,
    });
  }
};

/** Fetches the window's document again (after File > Open, Reopen with Encoding, …). */
export async function reloadDocumentFromHost(): Promise<void> {
  const invoke = invokeHost();
  if (invoke === undefined) {
    return;
  }

  // Prefer reading the (possibly externally changed) file from disk.
  let reply: unknown;
  try {
    reply = await invoke('reload_document_from_disk');
  } catch {
    reply = await invoke('document_content');
  }
  if (isObject(reply)) {
    if (typeof reply.filePath === 'string' || reply.filePath === null) {
      setDocumentPath((reply.filePath as string | null) ?? null);
    }
    setStatusBarDocumentMeta({
      encoding: typeof reply.encoding === 'string' ? reply.encoding : undefined,
      lineEndings: typeof reply.lineEndings === 'string' ? reply.lineEndings : undefined,
    });
    if (typeof reply.text === 'string') {
      await resetEditor(reply.text, undefined, false);
      markContentClean();
    }
  }
}

/** Fetches and re-applies the installed extensions (after install, enable, reload, …). */
export async function reloadExtensionsFromHost(): Promise<void> {
  const invoke = invokeHost();
  if (invoke === undefined) {
    return;
  }

  const reply = await invoke('extensions_bootstrap');
  if (isObject(reply)) {
    applyExtensions({
      styles: Array.isArray(reply.styles) ? reply.styles as ExtensionStyle[] : [],
      scripts: Array.isArray(reply.scripts) ? reply.scripts as ExtensionScript[] : [],
      disabledBuiltins: Array.isArray(reply.disabledBuiltins) ? reply.disabledBuiltins as string[] : [],
    });
  }
}

(window as unknown as { __markeditReloadExtensions__?: () => Promise<void> }).__markeditReloadExtensions__ = () => reloadExtensionsFromHost();
