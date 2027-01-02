import { EditorView } from '@codemirror/view';
import { mutateTable } from '../modules/commands/tableCommands';
import { isSupportedDocumentPath } from '../common/documentKind';
import { getDocumentPath, onDocumentPathChange } from '../common/documentPath';
import { HeadingInfo } from '../modules/toc/types';
import { displayKeyCombo, effectiveKeybindings } from './keybindings';
import { FolderNode, getCurrentFolderPath, getCurrentFolderTree, isSidebarVisible, setActiveTab, toggleSidebar } from './sidebar';
import { closeTab, createNewTab, getActiveTab, reopenLastClosedTab, stepAdjacentTab, togglePinTab } from './documentTabs';
import { getSupermarkCaptionGuidelines, isPreviewSyncScroll, setSupermarkCaptionGuidelines } from './markdownPreview';
import { executeGitCommand } from './gitPanel';
import { listExporters } from '../modules/exporters';
import { closeReferencePane } from './referencePane';
import { createAlertModal } from './alertModal';
import { createElement } from './utils';
import { t as tr, tf } from './i18n';

export type PaletteMode = 'file' | 'command' | 'heading' | 'line';

export interface WorkspaceFileItem {
  name: string;
  path: string;
  relativePath: string;
}

export interface PaletteCommand {
  id: string;
  category: string;
  label: string;
  keybindingActionId?: string;
  staticShortcut?: string;
  keywords?: string[];
  run: () => void | Promise<void>;
}

export interface FuzzyMatchResult {
  score: number;
  indices: number[];
}

export interface CommandPaletteOptions {
  initialValue?: string;
  onClose: () => void;
  filesLoader?: () => Promise<WorkspaceFileItem[]>;
  commands?: PaletteCommand[];
}

const RECENT_FILES_STORAGE_KEY = 'markedit-recent-files';
const MAX_RECENT_FILES = 30;
const MAX_RENDERED_ITEMS = 80;

let recentPathTrackerInitialized = false;

function getTauriInvoke(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  return (window as unknown as {
    __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
  }).__TAURI_INTERNALS__?.invoke;
}

function getUserSettings(): Record<string, unknown> | undefined {
  return (MarkEdit as unknown as { userSettings?: Record<string, unknown> } | undefined)?.userSettings;
}

export function resolvePaletteMode(rawInput: string): { mode: PaletteMode; query: string } {
  const trimmedStart = rawInput.trimStart();
  if (trimmedStart.startsWith('>')) {
    return { mode: 'command', query: trimmedStart.slice(1).trim() };
  }
  if (trimmedStart.startsWith('@')) {
    return { mode: 'heading', query: trimmedStart.slice(1).trim() };
  }
  if (trimmedStart.startsWith(':')) {
    return { mode: 'line', query: trimmedStart.slice(1).trim() };
  }
  return { mode: 'file', query: rawInput.trim() };
}

export function fuzzyMatchScore(query: string, text: string): FuzzyMatchResult | null {
  const normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery.length === 0) {
    return { score: 0, indices: [] };
  }

  const lowerText = text.toLowerCase();
  const indices: number[] = [];
  let qi = 0;
  let score = 0;
  let consecutive = 0;
  let prevMatchIndex = -2;

  for (let ti = 0; ti < lowerText.length && qi < normalizedQuery.length; ti++) {
    if (lowerText[ti] !== normalizedQuery[qi]) {
      continue;
    }

    indices.push(ti);
    let charScore = 10;

    if (ti === 0) {
      charScore += 25;
    } else {
      const prevChar = text[ti - 1];
      if (prevChar === '/' || prevChar === '\\' || prevChar === '-' || prevChar === '_' || prevChar === ' ' || prevChar === '.') {
        charScore += 20;
      } else if (prevChar === prevChar.toLowerCase() && text[ti] === text[ti].toUpperCase() && text[ti] !== text[ti].toLowerCase()) {
        charScore += 15;
      }
    }

    if (ti === prevMatchIndex + 1) {
      consecutive += 1;
      charScore += 12 + consecutive * 4;
    } else {
      consecutive = 0;
    }

    if (text[ti] === query.trim()[qi]) {
      charScore += 2;
    }

    score += charScore;
    prevMatchIndex = ti;
    qi += 1;
  }

  if (qi < normalizedQuery.length) {
    return null;
  }

  // Prefer shorter candidates slightly when scores tie.
  score -= Math.min(text.length, 100) * 0.1;
  return { score, indices };
}

export function getRecentQuickOpenFiles(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_FILES_STORAGE_KEY);
    if (raw === null) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
  } catch {
    return [];
  }
}

export function recordRecentQuickOpenFile(path: string | null | undefined): void {
  if (typeof path !== 'string' || path.trim() === '' || !isSupportedDocumentPath(path)) {
    return;
  }
  const normalized = path.trim();
  const existing = getRecentQuickOpenFiles().filter(entry => entry.toLowerCase() !== normalized.toLowerCase());
  const next = [normalized, ...existing].slice(0, MAX_RECENT_FILES);
  try {
    localStorage.setItem(RECENT_FILES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

export function initQuickOpenTracking(): void {
  if (recentPathTrackerInitialized) {
    return;
  }
  recentPathTrackerInitialized = true;
  recordRecentQuickOpenFile(getDocumentPath());
  onDocumentPathChange(path => {
    recordRecentQuickOpenFile(path);
  });
}

export function flattenFolderTree(root: FolderNode | null, basePath?: string): WorkspaceFileItem[] {
  if (root === null) {
    return [];
  }
  const rootPrefix = (basePath ?? root.path).replace(/[\\/]+$/, '');
  const results: WorkspaceFileItem[] = [];

  function walk(node: FolderNode): void {
    if (node.is_dir) {
      for (const child of node.children) {
        walk(child);
      }
      return;
    }
    if (!isSupportedDocumentPath(node.path)) {
      return;
    }
    const normalizedNodePath = node.path.replace(/\\/g, '/');
    const normalizedPrefix = rootPrefix.replace(/\\/g, '/');
    const relativePath = normalizedPrefix.length > 0 && normalizedNodePath.startsWith(`${normalizedPrefix}/`)
      ? normalizedNodePath.slice(normalizedPrefix.length + 1)
      : node.name;
    results.push({
      name: node.name,
      path: node.path,
      relativePath,
    });
  }

  walk(root);
  return results;
}

async function loadDefaultWorkspaceFiles(): Promise<WorkspaceFileItem[]> {
  const seen = new Set<string>();
  const collected: WorkspaceFileItem[] = [];

  const addEntry = (item: WorkspaceFileItem) => {
    const key = item.path.replace(/\\/g, '/').toLowerCase();
    if (seen.has(key) || !isSupportedDocumentPath(item.path)) {
      return;
    }
    seen.add(key);
    collected.push(item);
  };

  const folderPath = getCurrentFolderPath();
  const inv = getTauriInvoke();
  if (folderPath !== null && inv !== undefined) {
    try {
      const raw = await inv('workspace_file_index', { folder: folderPath });
      if (Array.isArray(raw)) {
        for (const row of raw) {
          if (typeof row === 'object' && row !== null) {
            const entry = row as { name?: unknown; path?: unknown; relative_path?: unknown; relativePath?: unknown };
            if (typeof entry.name === 'string' && typeof entry.path === 'string') {
              const rel = typeof entry.relative_path === 'string'
                ? entry.relative_path
                : typeof entry.relativePath === 'string'
                  ? entry.relativePath
                  : entry.name;
              addEntry({ name: entry.name, path: entry.path, relativePath: rel });
            }
          }
        }
      }
    } catch {
      // Fallback to in-memory tree below.
    }
  }

  if (collected.length === 0) {
    const treeFiles = flattenFolderTree(getCurrentFolderTree(), folderPath ?? undefined);
    for (const file of treeFiles) {
      addEntry(file);
    }
  }

  for (const recentPath of getRecentQuickOpenFiles()) {
    const name = recentPath.split(/[\\/]/).pop() ?? recentPath;
    addEntry({
      name,
      path: recentPath,
      relativePath: name,
    });
  }

  return collected;
}

function getInlineWrapCommand(symbol: string, placeholder: string): () => void {
  return () => {
    const view = window.editor as EditorView | undefined;
    if (view === undefined) {
      return;
    }
    const sel = view.state.selection.main;
    const selected = view.state.sliceDoc(sel.from, sel.to);
    const inner = selected.length > 0 ? selected : placeholder;
    const insert = `${symbol}${inner}${symbol}`;
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert },
      selection: {
        anchor: sel.from + symbol.length,
        head: sel.from + symbol.length + inner.length,
      },
    });
    view.focus();
  };
}

function getLinePrefixCommand(prefix: string): () => void {
  return () => {
    const view = window.editor as EditorView | undefined;
    if (view === undefined) {
      return;
    }
    const line = view.state.doc.lineAt(view.state.selection.main.head);
    const trimmed = line.text.trimStart();
    if (trimmed.startsWith(prefix)) {
      return;
    }
    const leadingLen = line.text.length - trimmed.length;
    view.dispatch({
      changes: { from: line.from + leadingLen, to: line.from + leadingLen, insert: prefix },
      selection: { anchor: line.from + leadingLen + prefix.length },
    });
    view.focus();
  };
}

function buildManuscriptCompileCommands(ui: () => ChromeUI | undefined): PaletteCommand[] {
  const writingCat = tr('Writing');
  const pubCat = tr('Publishing');
  return [
    {
      id: 'openCompileModal',
      category: pubCat,
      label: tr('Compile Book / Build EPUB…'),
      keybindingActionId: 'openCompileModal',
      keywords: ['compile', 'build', 'epub', 'book', '전자책', '컴파일', '빌드'],
      run: () => ui()?.openCompileModal?.(),
    },
    {
      id: 'quickCompileBook',
      category: pubCat,
      label: tr('Quick Compile Active Profile'),
      keywords: ['compile', 'build', 'epub', 'quick', '빠른 빌드'],
      run: () => ui()?.quickCompile?.(),
    },
    {
      id: 'openCorkboardModal',
      category: writingCat,
      label: tr('Corkboard & Outliner'),
      keywords: ['corkboard', 'outliner', 'synopsis', 'card', '코르크보드', '아웃라이너'],
      run: () => ui()?.openCorkboardModal?.(),
    },
    {
      id: 'openScriveningsModal',
      category: writingCat,
      label: tr('Continuous Folder View'),
      keywords: ['continuous', 'folder', 'chapters', '연속 보기', '통독'],
      run: () => ui()?.openScriveningsModal?.(),
    },
    {
      id: 'openDualEditorPane',
      category: writingCat,
      label: tr('Dual-File Split Editor'),
      keywords: ['split', 'dual', 'bilingual', 'side by side', '이중 편집', '번역'],
      run: () => ui()?.openDualEditorPane?.(),
    },
    {
      id: 'openSnapshotsModal',
      category: writingCat,
      label: tr('Snapshots & Diff'),
      keywords: ['snapshot', 'diff', 'compare', '스냅샷', '비교'],
      run: () => ui()?.openSnapshotsModal?.(),
    },
    {
      id: 'toggleWritingInspector',
      category: writingCat,
      label: tr('Toggle Writing Inspector'),
      keywords: ['inspector', 'notes', 'glossary', 'comments', '인스펙터', '메모', '용어집'],
      run: () => ui()?.toggleWritingInspector?.(),
    },
    {
      id: 'openTargetsModal',
      category: writingCat,
      label: tr('Writing Targets & Sprint Timer'),
      keywords: ['target', 'goal', 'sprint', 'timer', '목표', '스프린트'],
      run: () => ui()?.openTargetsModal?.(),
    },
    {
      id: 'toggleStyleCheck',
      category: writingCat,
      label: tr('Toggle Style & Repetition Check'),
      keywords: ['style', 'repetition', 'filler', 'long sentence', '문체', '반복'],
      run: () => ui()?.toggleStyleCheck?.(),
    },
    {
      id: 'togglePosHighlight',
      category: writingCat,
      label: tr('Parts of Speech Highlight'),
      keywords: ['pos', 'syntax', 'grammar', 'noun', 'verb', 'adjective', 'adverb', '품사', '문법', '하이라이트', '品詞'],
      run: () => ui()?.togglePosHighlight?.(),
    },
    {
      id: 'openManuscriptReportModal',
      category: writingCat,
      label: tr('Manuscript Report'),
      keywords: ['analytics', 'report', 'heatmap', 'balance', 'dialogue', '분석', '리포트', '히트맵'],
      run: () => ui()?.openManuscriptReportModal?.(),
    },
    {
      id: 'toggleReadAloudBar',
      category: writingCat,
      label: tr('Read Aloud'),
      keywords: ['read aloud', 'speech', 'tts', 'voice', 'listen', '낭독', '읽어주기', '음성'],
      run: () => ui()?.toggleReadAloudBar?.(),
    },
    {
      id: 'captureAlternateTake',
      category: writingCat,
      label: tr('Alternate Takes (Selection)'),
      keywords: ['alternate', 'takes', 'version', 'compare', 'paragraph', '대안', '문단', '비교'],
      run: () => ui()?.captureAlternateTake?.(),
    },
    {
      id: 'openRevisionModal',
      category: writingCat,
      label: tr('Revision Tracking'),
      keywords: ['revision', 'change bar', 'baseline', 'draft', '개정', '변경 표시'],
      run: () => ui()?.openRevisionModal?.(),
    },
  ];
}

function invokeOpenHelpLink(kind: 'manual' | 'homepage'): void {
  const invoke = (window as unknown as {
    __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
  }).__TAURI_INTERNALS__?.invoke;
  if (invoke !== undefined) {
    void invoke('open_help_link', { kind });
  }
}

export function buildDefaultPaletteCommands(): PaletteCommand[] {
  const ui = () => window.chromeUI;
  return [
    {
      id: 'quickOpen',
      category: 'File',
      label: 'Quick Open File',
      keybindingActionId: 'quickOpen',
      keywords: ['file', 'open', 'switch'],
      run: () => ui()?.openQuickOpen(),
    },
    {
      id: 'openFind',
      category: 'Edit',
      label: 'Find in Document',
      keybindingActionId: 'openFind',
      keywords: ['search'],
      run: () => ui()?.openFindBar(false),
    },
    {
      id: 'openReplace',
      category: 'Edit',
      label: 'Find and Replace',
      keybindingActionId: 'openReplace',
      keywords: ['replace'],
      run: () => ui()?.openFindBar(true),
    },
    {
      id: 'searchInFiles',
      category: 'Search',
      label: 'Search Across Workspace Files',
      keybindingActionId: 'searchInFiles',
      keywords: ['grep', 'folder', 'find'],
      run: () => {
        if (!isSidebarVisible()) toggleSidebar(true);
        setActiveTab('search', true);
      },
    },
    {
      id: 'gotoLine',
      category: 'Navigation',
      label: 'Go to Line',
      keybindingActionId: 'gotoLine',
      keywords: ['line', 'jump'],
      run: () => ui()?.openGotoLine(),
    },
    {
      id: 'toggleToc',
      category: 'Navigation',
      label: 'Toggle Table of Contents',
      keybindingActionId: 'toggleToc',
      keywords: ['headings', 'outline', 'toc'],
      run: () => ui()?.toggleToc(),
    },
    {
      id: 'toggleStatistics',
      category: 'Document',
      label: 'Toggle Document Statistics',
      keybindingActionId: 'toggleStatistics',
      keywords: ['word count', 'characters', 'stats'],
      run: () => ui()?.toggleStatistics(),
    },
    {
      id: 'openFiles',
      category: 'View',
      label: 'Show Files Sidebar',
      keybindingActionId: 'openFiles',
      keywords: ['explorer', 'tree'],
      run: () => {
        if (!isSidebarVisible()) toggleSidebar(true);
        setActiveTab('files', true);
      },
    },
    {
      id: 'openOutline',
      category: 'View',
      label: 'Show Outline Sidebar',
      keywords: ['headings', 'toc'],
      run: () => {
        if (!isSidebarVisible()) toggleSidebar(true);
        setActiveTab('outline', true);
      },
    },
    {
      id: 'toggleSidebar',
      category: 'View',
      label: 'Toggle Sidebar',
      keybindingActionId: 'toggleSidebar',
      staticShortcut: 'Ctrl+B',
      keywords: ['explorer', 'panel'],
      run: () => toggleSidebar(),
    },
    {
      id: 'toggleSplitPreview',
      category: 'View',
      label: 'Toggle Split View',
      keybindingActionId: 'toggleSplitPreview',
      keywords: ['split', 'split view', 'splitview', 'render', 'markdown'],
      run: () => ui()?.toggleMarkdownPreview('split'),
    },
    {
      id: 'togglePreview',
      category: 'View',
      label: 'Toggle Preview',
      keybindingActionId: 'togglePreview',
      keywords: ['preview', 'reader'],
      run: () => ui()?.toggleMarkdownPreview('preview'),
    },
    {
      id: 'toggleLivePreview',
      category: 'Editor',
      label: 'Toggle Live Preview in Editor (Hybrid View)',
      keywords: ['hybrid', 'hybrid view', 'hybridview', 'wysiwyg', 'inline', 'live preview'],
      run: () => ui()?.toggleEditorLivePreview(),
    },
    {
      id: 'openKnowledgeGraph',
      category: 'PKM',
      label: 'Open Knowledge Graph (Workspace)',
      keybindingActionId: 'openGraph',
      keywords: ['graph', 'network', 'backlinks', 'pkm'],
      run: () => ui()?.openGraphModal('workspace'),
    },
    {
      id: 'openLocalGraph',
      category: 'PKM',
      label: 'Open Local Note Graph',
      keywords: ['graph', 'local', 'neighbors'],
      run: () => ui()?.openGraphModal('local'),
    },
    {
      id: 'checkWorkspaceLinks',
      category: 'PKM',
      label: 'Check Broken Links & Orphan Assets',
      keywords: ['broken', 'links', 'missing', 'images', 'orphan', 'diagnostics'],
      run: () => ui()?.openDiagnosticsModal(),
    },
    {
      id: 'toggleReferencePane',
      category: 'View',
      label: 'Toggle Side-by-Side Reference Note',
      keybindingActionId: 'toggleReferencePane',
      keywords: ['split', 'reference', 'compare', 'pane'],
      run: () => ui()?.toggleReferencePane(),
    },
    {
      id: 'closeReferencePane',
      category: 'View',
      label: 'Close Reference Note Pane',
      keywords: ['close', 'reference', 'pane'],
      run: () => closeReferencePane(),
    },
    {
      id: 'cycleFocusModeScope',
      category: 'View',
      label: 'Cycle Focus Mode Scope (Line / Sentence / Paragraph)',
      keywords: ['focus', 'sentence', 'paragraph', 'dim'],
      run: () => {
        const cfg = window.config as { focusModeScope?: 'line' | 'sentence' | 'paragraph' };
        const order = ['line', 'sentence', 'paragraph'] as const;
        const curr = order.indexOf(cfg.focusModeScope ?? 'line');
        const next = order[(curr + 1) % order.length];
        ui()?.setFocusModeScope(next);
        void window.__TAURI_INTERNALS__?.invoke('settings_update', { patch: { focusModeScope: next } });
      },
    },
    {
      id: 'editorOnlyMode',
      category: 'View',
      label: 'Switch to Edit Mode',
      keywords: ['edit', 'markdown', 'close preview'],
      run: () => ui()?.setMarkdownPreviewMode('editor'),
    },
    {
      id: 'togglePreviewSyncScroll',
      category: 'View',
      label: isPreviewSyncScroll() ? tr('Disable Preview Sync Scroll') : tr('Enable Preview Sync Scroll'),
      keywords: ['scroll', 'sync'],
      run: () => ui()?.togglePreviewSyncScroll(),
    },
    {
      id: 'toggleCaptionGuidelines',
      category: 'Preview',
      label: getSupermarkCaptionGuidelines() === true
        ? tr('Disable SuperMark Caption Guidelines')
        : tr('Enable SuperMark Caption Guidelines'),
      keywords: ['caption', 'table', 'figure', 'diagram'],
      run: () => setSupermarkCaptionGuidelines(getSupermarkCaptionGuidelines() !== true),
    },
    {
      id: 'copyPreviewHtml',
      category: 'Export',
      label: 'Copy Rendered Preview HTML',
      keywords: ['clipboard', 'rich text', 'docs'],
      run: () => ui()?.copyPreviewHtml(),
    },
    {
      id: 'exportPdf',
      category: 'Export',
      label: 'Export Document to PDF',
      keywords: ['print', 'pdf'],
      run: () => ui()?.exportPdf(),
    },
    {
      id: 'exportPng',
      category: 'Export',
      label: 'Export Preview to PNG',
      keywords: ['image', 'png'],
      run: () => ui()?.exportPng(),
    },
    {
      id: 'exportJpg',
      category: 'Export',
      label: 'Export Preview to JPG',
      keywords: ['image', 'jpg'],
      run: () => ui()?.exportJpg(),
    },
    {
      id: 'exportHtml',
      category: 'Export',
      label: 'Export Standalone HTML',
      keywords: ['html', 'web'],
      run: () => {
        const api = ui() as unknown as { exportHtml?: () => void } | undefined;
        api?.exportHtml?.();
      },
    },
    ...(__ENABLE_MANUSCRIPT_COMPILE__ ? buildManuscriptCompileCommands(ui) : []),
    {
      id: 'formatBold',
      category: 'Format',
      label: 'Toggle Bold',
      staticShortcut: 'Ctrl+B',
      keywords: ['strong', 'markdown'],
      run: getInlineWrapCommand('**', 'bold'),
    },
    {
      id: 'formatItalic',
      category: 'Format',
      label: 'Toggle Italic',
      keywords: ['emphasis', 'markdown'],
      run: getInlineWrapCommand('*', 'italic'),
    },
    {
      id: 'formatStrikethrough',
      category: 'Format',
      label: 'Toggle Strikethrough',
      keywords: ['strike', 'markdown'],
      run: getInlineWrapCommand('~~', 'text'),
    },
    {
      id: 'formatInlineCode',
      category: 'Format',
      label: 'Format as Inline Code',
      keywords: ['code', 'backtick'],
      run: getInlineWrapCommand('`', 'code'),
    },
    {
      id: 'formatBlockquote',
      category: 'Format',
      label: 'Insert Blockquote',
      keywords: ['quote'],
      run: getLinePrefixCommand('> '),
    },
    {
      id: 'formatTaskList',
      category: 'Format',
      label: 'Insert Task List Item',
      keywords: ['checkbox', 'todo'],
      run: getLinePrefixCommand('- [ ] '),
    },
    {
      id: 'tableFormat',
      category: 'Table',
      label: 'Format and Align Current Table',
      keywords: ['table', 'align', 'cjk'],
      run: () => {
        const view = getOptionalEditor();
        if (view !== undefined) mutateTable(view, 'format');
      },
    },
    {
      id: 'tableAddRow',
      category: 'Table',
      label: 'Table: Insert Row Below',
      keywords: ['table', 'row'],
      run: () => {
        const view = getOptionalEditor();
        if (view !== undefined) mutateTable(view, 'addRowBelow');
      },
    },
    {
      id: 'tableAddCol',
      category: 'Table',
      label: 'Table: Insert Column Right',
      keywords: ['table', 'column'],
      run: () => {
        const view = getOptionalEditor();
        if (view !== undefined) mutateTable(view, 'addColRight');
      },
    },
    {
      id: 'newTab',
      category: 'Tabs',
      label: 'New Document Tab',
      keybindingActionId: 'newTab',
      keywords: ['tab', 'untitled'],
      run: () => createNewTab(),
    },
    {
      id: 'closeTab',
      category: 'Tabs',
      label: 'Close Active Tab',
      keybindingActionId: 'closeTab',
      keywords: ['tab', 'close'],
      run: () => {
        const active = getActiveTab();
        if (active !== null) void closeTab(active.id);
      },
    },
    {
      id: 'reopenClosedTab',
      category: 'Tabs',
      label: 'Reopen Closed Tab',
      keybindingActionId: 'reopenClosedTab',
      keywords: ['tab', 'undo', 'restore'],
      run: () => { void reopenLastClosedTab(); },
    },
    {
      id: 'togglePinTab',
      category: 'Tabs',
      label: 'Pin or Unpin Active Tab',
      keywords: ['tab', 'pin'],
      run: () => {
        const active = getActiveTab();
        if (active !== null) togglePinTab(active.id);
      },
    },
    {
      id: 'nextTab',
      category: 'Tabs',
      label: 'Switch to Next Tab',
      keybindingActionId: 'nextTab',
      keywords: ['tab', 'next'],
      run: () => { stepAdjacentTab(1); },
    },
    {
      id: 'toggleDarkLightTheme',
      category: 'View',
      label: 'Toggle Dark / Light Theme',
      keywords: ['theme', 'dark', 'light', 'appearance'],
      run: () => ui()?.toggleDarkLightTheme(),
    },
    {
      id: 'openSettings',
      category: 'App',
      label: 'Open Settings',
      keywords: ['preferences', 'config'],
      run: () => ui()?.openSettings('general'),
    },
    {
      id: 'openKeybindingsSettings',
      category: 'App',
      label: 'Customize Keyboard Shortcuts',
      keywords: ['hotkeys', 'keybindings'],
      run: () => ui()?.openSettings('assistant'),
    },
    {
      id: 'openExtensions',
      category: 'App',
      label: 'Manage Theme',
      keywords: ['plugins', 'themes'],
      run: () => ui()?.openExtensionsManager('discover', 'theme'),
    },
    {
      id: 'openParserExtensions',
      category: 'App',
      label: 'Manage Parsers',
      keywords: ['markdown', 'parser', 'extension', 'github', 'gfm', 'commonmark', 'micromark'],
      run: () => ui()?.openExtensionsManager('discover', 'parser'),
    },
    {
      id: 'openExporterExtensions',
      category: 'App',
      label: 'Manage Exporters',
      keywords: ['export', 'exporter', 'extension', 'github', 'slides', 'obsidian', 'asciidoc'],
      run: () => ui()?.openExtensionsManager('discover', 'exporter'),
    },
    {
      id: 'openVersionHistory',
      category: 'App',
      label: 'Open Version History',
      keywords: ['snapshots', 'backups', 'revert'],
      run: () => ui()?.openVersionHistory(),
    },
    {
      id: 'newFromTemplate',
      category: 'File',
      label: 'New Document from Template...',
      keywords: ['template', 'new', 'meeting', 'spec', 'daily'],
      run: () => ui()?.openTemplatesModal(),
    },
    {
      id: 'toggleSlidePreview',
      category: 'View',
      label: 'Toggle Slide Preview',
      keywords: ['slides', 'presentation', 'deck'],
      run: () => ui()?.toggleSlidePreview(),
    },
    {
      id: 'openLinksPanel',
      category: 'Sidebar',
      label: 'Show Backlinks & #tags',
      keywords: ['backlinks', 'tags', 'knowledge', 'graph'],
      run: () => {
        if (!isSidebarVisible()) {
          toggleSidebar();
        }
        setActiveTab('links', true);
      },
    },
    {
      id: 'openBookmarksPanel',
      category: 'Bookmarks',
      label: 'Show Bookmarks & Reading Tags',
      keywords: ['bookmark', 'tag', 'reading', 'revisit', '북마크', '태그'],
      run: () => {
        if (!isSidebarVisible()) {
          toggleSidebar();
        }
        setActiveTab('bookmarks', true);
      },
    },
    {
      id: 'bookmarkMarkNextRead',
      category: 'Bookmarks',
      label: tr('Mark as Next Read'),
      keywords: ['bookmark', 'reading', 'position', '다음 읽을 곳', '북마크'],
      run: () => {
        void ui()?.markReadingPosition?.();
      },
    },
    {
      id: 'bookmarkAddTag',
      category: 'Bookmarks',
      label: tr('Add Bookmark / Tag…'),
      keywords: ['bookmark', 'tag', 'note', 'revisit', '다시 보기', '북마크', '태그'],
      run: () => ui()?.openBookmarkPicker?.(),
    },
    {
      id: 'bookmarkJumpNextRead',
      category: 'Bookmarks',
      label: 'Jump to Next Read Position',
      keywords: ['bookmark', 'reading', 'jump', '다음 읽을 곳', '이동'],
      run: () => {
        void ui()?.jumpToNextReadPosition?.();
      },
    },
    {
      id: 'openDocumentProperties',
      category: 'Document',
      label: 'Document Properties (YAML)…',
      keywords: ['yaml', 'frontmatter', 'properties', 'metadata', '속성', '메타데이터'],
      run: () => ui()?.openDocumentProperties(),
    },
    ...listExporters().map(exporter => ({
      id: `exportExtension:${exporter.id}`,
      category: 'Export',
      label: tf('Export {name}', { name: exporter.name }),
      keywords: ['export', exporter.id, exporter.extension, exporter.name],
      run: () => ui()?.runExporterExtension(exporter.id),
    })),
    {
      id: 'gitShowPanel',
      category: 'Git',
      label: 'Git: Show Source Control View',
      keywords: ['git', 'source control', 'scm', 'sidebar'],
      run: () => window.dispatchEvent(new CustomEvent('markedit-open-git-panel')),
    },
    {
      id: 'gitStageAll',
      category: 'Git',
      label: 'Git: Stage All Changes',
      keywords: ['git', 'stage', 'add', 'all'],
      run: () => executeGitCommand('stageAll'),
    },
    {
      id: 'gitUnstageAll',
      category: 'Git',
      label: 'Git: Unstage All Changes',
      keywords: ['git', 'unstage', 'reset'],
      run: () => executeGitCommand('unstageAll'),
    },
    {
      id: 'gitCommit',
      category: 'Git',
      label: 'Git: Commit...',
      keywords: ['git', 'commit'],
      run: () => executeGitCommand('commit'),
    },
    {
      id: 'gitSync',
      category: 'Git',
      label: 'Git: Sync Changes',
      keywords: ['git', 'sync', 'pull', 'push'],
      run: () => executeGitCommand('sync'),
    },
    {
      id: 'gitPull',
      category: 'Git',
      label: 'Git: Pull',
      keywords: ['git', 'pull', 'fetch'],
      run: () => executeGitCommand('pull'),
    },
    {
      id: 'gitPush',
      category: 'Git',
      label: 'Git: Push',
      keywords: ['git', 'push', 'remote'],
      run: () => executeGitCommand('push'),
    },
    {
      id: 'gitFetch',
      category: 'Git',
      label: 'Git: Fetch',
      keywords: ['git', 'fetch', 'prune'],
      run: () => executeGitCommand('fetch'),
    },
    {
      id: 'gitBranchManager',
      category: 'Git',
      label: 'Git: Switch / Create Branch...',
      keywords: ['git', 'branch', 'checkout', 'merge'],
      run: () => executeGitCommand('branchManager'),
    },
    {
      id: 'gitStashPush',
      category: 'Git',
      label: 'Git: Stash Changes...',
      keywords: ['git', 'stash'],
      run: () => executeGitCommand('stashPush'),
    },
    {
      id: 'gitUndoLastCommit',
      category: 'Git',
      label: 'Git: Undo Last Commit',
      keywords: ['git', 'undo', 'reset', 'commit'],
      run: () => executeGitCommand('undoLastCommit'),
    },
    {
      id: 'gitInitRepo',
      category: 'Git',
      label: 'Git: Initialize Repository',
      keywords: ['git', 'init', 'repository'],
      run: () => executeGitCommand('initRepo'),
    },
    {
      id: 'git.cloneRepo',
      category: 'Git',
      label: 'Open from Git Server (Clone Repository)…',
      keywords: ['clone', 'github', 'gitlab', 'bitbucket', 'codeberg', 'remote', 'repo'],
      run: () => ui()?.openGitCloneModal(),
    },
    {
      id: 'help.manual',
      category: 'Help',
      label: 'User Manual…',
      keywords: ['manual', 'docs', 'guide', 'help', '매뉴얼', '사용법', '도움말'],
      run: () => invokeOpenHelpLink('manual'),
    },
    {
      id: 'help.homepage',
      category: 'Help',
      label: 'SuperMark-Edit Home Page',
      keywords: ['homepage', 'github', 'readme', 'website', '홈페이지'],
      run: () => invokeOpenHelpLink('homepage'),
    },
    {
      id: 'perf.diagnostics',
      category: 'Help',
      label: 'Performance & Startup Diagnostics',
      keywords: ['performance', 'benchmark', 'startup', 'speed', 'rust', 'timing'],
      run: async () => {
        const invoke = (window as unknown as {
          __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
        }).__TAURI_INTERNALS__?.invoke;
        let message = 'Performance diagnostics require the desktop host.';
        if (invoke !== undefined) {
          try {
            const report = await invoke('perf_diagnostics', { benchmarkLines: 50_000 }) as {
              startup?: {
                setupMs?: number;
                windowDidLoadMs?: number;
                lastNativeRenderMs?: number;
                lastNativeRenderBytes?: number;
                totalNativeRenders?: number;
              };
              benchmark?: {
                lines?: number;
                bytes?: number;
                elapsedMs?: number;
                throughputMbPerSec?: number;
              } | null;
              platform?: string;
            };
            const s = report.startup ?? {};
            const b = report.benchmark;
            const lines = [
              `Platform: ${report.platform ?? 'desktop'}`,
              `Rust setup: ${(s.setupMs ?? 0).toFixed(1)} ms`,
              `Window ready (cold start): ${(s.windowDidLoadMs ?? 0).toFixed(1)} ms`,
              `Native Markdown renders: ${s.totalNativeRenders ?? 0} (last: ${(s.lastNativeRenderMs ?? 0).toFixed(2)} ms / ${s.lastNativeRenderBytes ?? 0} B)`,
            ];
            if (b !== null && b !== undefined) {
              lines.push(
                `Rust 50k-line benchmark: ${(b.elapsedMs ?? 0).toFixed(2)} ms (${b.throughputMbPerSec ?? 0} MB/s, ${b.bytes ?? 0} B)`,
              );
            }
            message = lines.join('\n');
          } catch (error) {
            message = `Failed to collect performance diagnostics: ${String(error)}`;
          }
        }
        const host = document.querySelector('.markedit-chrome-root') ?? document.body;
        const alert = createAlertModal({ title: tr('Performance & Startup Diagnostics'), message }, () => {});
        host.appendChild(alert.element);
        alert.focus();
      },
    },
  ];
}

function getCommandShortcutLabel(command: PaletteCommand, keybindingsMap: Record<string, string>): string {
  if (command.keybindingActionId !== undefined) {
    for (const [combo, actionId] of Object.entries(keybindingsMap)) {
      if (actionId === command.keybindingActionId) {
        return displayKeyCombo(combo);
      }
    }
  }
  if (command.staticShortcut !== undefined && command.staticShortcut.length > 0) {
    return displayKeyCombo(command.staticShortcut);
  }
  return '';
}

function getOptionalEditor(): EditorView | undefined {
  return (window as unknown as { editor?: EditorView }).editor;
}

function getOptionalWebModules(): Record<string, unknown> | undefined {
  return (window as unknown as { webModules?: Record<string, unknown> }).webModules;
}

function collectDocumentHeadings(): HeadingInfo[] {
  const toc = getOptionalWebModules()?.toc as { getTableOfContents?: () => HeadingInfo[] } | undefined;
  if (typeof toc?.getTableOfContents === 'function') {
    const headings = toc.getTableOfContents();
    if (Array.isArray(headings)) {
      return headings;
    }
  }

  const docText = getOptionalEditor()?.state.doc.toString() ?? '';
  const headings: HeadingInfo[] = [];
  const lines = docText.split('\n');
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    const match = /^(#{1,6})\s+(.+)$/.exec(lines[i]);
    if (match !== null) {
      headings.push({
        level: match[1].length as CodeGen_Int,
        title: match[2].trim(),
        from: offset as CodeGen_Int,
        to: (offset + lines[i].length) as CodeGen_Int,
        lineNumber: (i + 1) as CodeGen_Int,
        selected: false,
      });
    }
    offset += lines[i].length + 1;
  }
  return headings;
}

function createHighlightedText(text: string, indices: number[], container: HTMLElement): void {
  if (indices.length === 0) {
    container.textContent = text;
    return;
  }
  const indexSet = new Set(indices);
  let buffer = '';
  let bufferedMatch = false;

  const flush = () => {
    if (buffer.length === 0) {
      return;
    }
    if (bufferedMatch) {
      const mark = document.createElement('mark');
      mark.className = 'markedit-palette-match';
      mark.textContent = buffer;
      container.appendChild(mark);
    } else {
      container.appendChild(document.createTextNode(buffer));
    }
    buffer = '';
  };

  for (let i = 0; i < text.length; i++) {
    const isMatch = indexSet.has(i);
    if (buffer.length === 0) {
      bufferedMatch = isMatch;
      buffer = text[i];
    } else if (isMatch === bufferedMatch) {
      buffer += text[i];
    } else {
      flush();
      bufferedMatch = isMatch;
      buffer = text[i];
    }
  }
  flush();
}

interface RenderedRow {
  execute: () => void;
  element: HTMLElement;
}

export function createCommandPalette(options: CommandPaletteOptions): {
  element: HTMLElement;
  focus: () => void;
  close: () => void;
} {
  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop markedit-palette-backdrop');
  const dialog = createElement('div', 'markedit-chrome-panel markedit-palette-dialog', backdrop);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-label', tr('Quick Open and Command Palette'));

  const inputRow = createElement('div', 'markedit-palette-input-row', dialog);
  const modePill = createElement('span', 'markedit-palette-mode-pill', inputRow);
  const input = createElement('input', 'markedit-chrome-input markedit-palette-input', inputRow);
  input.type = 'text';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.value = options.initialValue ?? '';

  const hints = createElement('div', 'markedit-palette-hints', dialog);
  hints.textContent = tr('Files  ·  > Commands  ·  @ Headings  ·  : Line');

  const list = createElement('div', 'markedit-palette-list', dialog);
  list.setAttribute('role', 'listbox');

  let workspaceFiles: WorkspaceFileItem[] = [];
  let filesLoaded = false;
  let renderedRows: RenderedRow[] = [];
  let selectedIndex = 0;
  let closed = false;

  const commands = options.commands ?? buildDefaultPaletteCommands();
  const keybindingsMap = effectiveKeybindings(
    typeof getUserSettings()?.keybindings === 'string'
      ? String(getUserSettings()?.keybindings)
      : undefined,
  );
  const isClosed = () => closed;

  const close = () => {
    if (closed) {
      return;
    }
    closed = true;
    backdrop.remove();
    options.onClose();
  };

  const setSelectedIndex = (nextIndex: number) => {
    if (renderedRows.length === 0) {
      selectedIndex = -1;
      return;
    }
    const clamped = ((nextIndex % renderedRows.length) + renderedRows.length) % renderedRows.length;
    renderedRows.forEach((row, idx) => {
      const isActive = idx === clamped;
      row.element.classList.toggle('is-selected', isActive);
      row.element.setAttribute('aria-selected', String(isActive));
      if (isActive && typeof row.element.scrollIntoView === 'function') {
        row.element.scrollIntoView({ block: 'nearest' });
      }
    });
    selectedIndex = clamped;
  };

  const openFileItem = async (file: WorkspaceFileItem) => {
    close();
    recordRecentQuickOpenFile(file.path);
    const inv = getTauriInvoke();
    if (inv !== undefined) {
      try {
        await inv('open_document', { path: file.path });
      } catch (error) {
        console.error('[SuperMark] Quick Open failed to open file:', error);
      }
    }
  };

  const renderEmpty = (message: string) => {
    const empty = createElement('div', 'markedit-palette-empty', list);
    empty.textContent = message;
  };

  const renderResults = () => {
    list.innerHTML = '';
    renderedRows = [];
    selectedIndex = 0;

    const { mode, query } = resolvePaletteMode(input.value);
    if (mode === 'command') {
      modePill.textContent = tr('Command');
      input.placeholder = tr('Type a command...');
      renderCommands(query);
    } else if (mode === 'heading') {
      modePill.textContent = tr('Heading');
      input.placeholder = tr('Filter headings in current document...');
      renderHeadings(query);
    } else if (mode === 'line') {
      modePill.textContent = tr('Line');
      input.placeholder = tr('Enter line number (e.g. :42)...');
      renderLineJump(query);
    } else {
      modePill.textContent = tr('File');
      input.placeholder = tr('Search files by name (or type >, @, :)...');
      renderFiles(query);
    }

    if (renderedRows.length > 0) {
      setSelectedIndex(0);
    }
  };

  const renderFiles = (query: string) => {
    if (!filesLoaded) {
      renderEmpty('Indexing workspace files...');
      return;
    }
    const recentOrder = getRecentQuickOpenFiles();
    const recentIndex = new Map<string, number>();
    recentOrder.forEach((path, idx) => recentIndex.set(path.replace(/\\/g, '/').toLowerCase(), idx));
    const currentPath = getDocumentPath()?.replace(/\\/g, '/').toLowerCase() ?? null;

    const scored: {
      item: WorkspaceFileItem;
      score: number;
      nameMatches: number[];
      relMatches: number[];
      isRecent: boolean;
    }[] = [];

    for (const item of workspaceFiles) {
      const normPath = item.path.replace(/\\/g, '/').toLowerCase();
      const recentRank = recentIndex.get(normPath);
      const isRecent = recentRank !== undefined;

      if (query.length === 0) {
        const recencyBoost = recentRank !== undefined ? 1000 - recentRank * 10 : 0;
        const currentPenalty = currentPath === normPath ? -20 : 0;
        scored.push({
          item,
          score: recencyBoost + currentPenalty,
          nameMatches: [],
          relMatches: [],
          isRecent,
        });
        continue;
      }

      const nameMatch = fuzzyMatchScore(query, item.name);
      const relMatch = fuzzyMatchScore(query, item.relativePath);
      if (nameMatch === null && relMatch === null) {
        continue;
      }
      const baseScore = nameMatch !== null
        ? nameMatch.score + 40
        : (relMatch?.score ?? 0);
      const recencyBonus = recentRank !== undefined ? Math.max(0, 25 - recentRank) : 0;
      scored.push({
        item,
        score: baseScore + recencyBonus,
        nameMatches: nameMatch?.indices ?? [],
        relMatches: nameMatch === null ? (relMatch?.indices ?? []) : [],
        isRecent,
      });
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      return a.item.relativePath.localeCompare(b.item.relativePath, undefined, { sensitivity: 'base' });
    });

    const visible = scored.slice(0, MAX_RENDERED_ITEMS);
    if (visible.length === 0) {
      renderEmpty(workspaceFiles.length === 0
        ? tr('No open folder or recent files yet.')
        : tf('No matching files for "{query}".', { query }));
      return;
    }

    for (const entry of visible) {
      const row = createElement('button', 'markedit-palette-item', list);
      row.type = 'button';
      row.setAttribute('role', 'option');

      const left = createElement('div', 'markedit-palette-item-main', row);
      const titleEl = createElement('span', 'markedit-palette-item-title', left);
      createHighlightedText(entry.item.name, entry.nameMatches, titleEl);

      const folderPart = entry.item.relativePath.includes('/')
        ? entry.item.relativePath.slice(0, entry.item.relativePath.lastIndexOf('/'))
        : '';
      if (folderPart.length > 0) {
        const subEl = createElement('span', 'markedit-palette-item-sub', left);
        if (entry.relMatches.length > 0) {
          createHighlightedText(entry.item.relativePath, entry.relMatches, subEl);
        } else {
          subEl.textContent = folderPart;
        }
      }

      if (entry.isRecent) {
        const badge = createElement('span', 'markedit-palette-tag', row);
        badge.textContent = tr('recent');
      }

      const execute = () => {
        void openFileItem(entry.item);
      };
      row.addEventListener('click', execute);
      row.addEventListener('mouseenter', () => {
        const idx = renderedRows.findIndex(r => r.element === row);
        if (idx >= 0) setSelectedIndex(idx);
      });
      renderedRows.push({ element: row, execute });
    }
  };

  const renderCommands = (query: string) => {
    const scored: { command: PaletteCommand; score: number; matches: number[] }[] = [];
    for (const cmd of commands) {
      if (query.length === 0) {
        scored.push({ command: cmd, score: 0, matches: [] });
        continue;
      }
      const localizedLabel = tr(cmd.label);
      const labelMatch = fuzzyMatchScore(query, localizedLabel);
      const englishMatch = localizedLabel !== cmd.label ? fuzzyMatchScore(query, cmd.label) : null;
      const combined = `${tr(cmd.category)} ${cmd.category} ${localizedLabel} ${cmd.label} ${(cmd.keywords ?? []).join(' ')}`;
      const fallbackMatch = labelMatch === null && englishMatch === null ? fuzzyMatchScore(query, combined) : null;
      if (labelMatch === null && englishMatch === null && fallbackMatch === null) {
        continue;
      }
      scored.push({
        command: cmd,
        score: labelMatch !== null
          ? labelMatch.score + 30
          : englishMatch !== null
            ? englishMatch.score + 20
            : (fallbackMatch?.score ?? 0),
        matches: labelMatch?.indices ?? [],
      });
    }

    if (query.length > 0) {
      scored.sort((a, b) => b.score - a.score);
    }

    if (scored.length === 0) {
      renderEmpty(tf('No matching commands for "{query}".', { query }));
      return;
    }

    for (const entry of scored.slice(0, MAX_RENDERED_ITEMS)) {
      const row = createElement('button', 'markedit-palette-item', list);
      row.type = 'button';
      row.setAttribute('role', 'option');

      const left = createElement('div', 'markedit-palette-item-main', row);
      const cat = createElement('span', 'markedit-palette-category', left);
      cat.textContent = tr(entry.command.category);

      const title = createElement('span', 'markedit-palette-item-title', left);
      createHighlightedText(tr(entry.command.label), entry.matches, title);

      const shortcut = getCommandShortcutLabel(entry.command, keybindingsMap);
      if (shortcut.length > 0) {
        const kbd = createElement('kbd', 'markedit-palette-shortcut', row);
        kbd.textContent = shortcut;
      }

      const execute = () => {
        close();
        void entry.command.run();
      };
      row.addEventListener('click', execute);
      row.addEventListener('mouseenter', () => {
        const idx = renderedRows.findIndex(r => r.element === row);
        if (idx >= 0) setSelectedIndex(idx);
      });
      renderedRows.push({ element: row, execute });
    }
  };

  const renderHeadings = (query: string) => {
    const headings = collectDocumentHeadings();
    if (headings.length === 0) {
      renderEmpty(tr('No headings found in current document.'));
      return;
    }

    const scored: { heading: HeadingInfo; score: number; matches: number[]; lineNum: number }[] = [];
    const doc = getOptionalEditor()?.state.doc;
    for (const heading of headings) {
      const match = query.length === 0 ? { score: 0, indices: [] } : fuzzyMatchScore(query, heading.title);
      if (match === null) {
        continue;
      }
      const lineNum = doc !== undefined ? doc.lineAt(Math.min(heading.from, doc.length)).number - 1 : 0;
      scored.push({
        heading,
        score: match.score,
        matches: match.indices,
        lineNum,
      });
    }

    if (query.length > 0) {
      scored.sort((a, b) => b.score - a.score);
    }

    if (scored.length === 0) {
      renderEmpty(tf('No matching headings for "{query}".', { query }));
      return;
    }

    for (const entry of scored.slice(0, MAX_RENDERED_ITEMS)) {
      const row = createElement('button', 'markedit-palette-item', list);
      row.type = 'button';
      row.setAttribute('role', 'option');

      const left = createElement('div', 'markedit-palette-item-main', row);
      const badge = createElement('span', 'markedit-palette-category', left);
      badge.textContent = `H${entry.heading.level}`;

      const title = createElement('span', 'markedit-palette-item-title', left);
      title.style.paddingLeft = `${Math.max(0, entry.heading.level - 1) * 10}px`;
      createHighlightedText(entry.heading.title, entry.matches, title);

      const lineHint = createElement('span', 'markedit-palette-tag', row);
      lineHint.textContent = `Ln ${entry.lineNum + 1}`;

      const execute = () => {
        close();
        const toc = getOptionalWebModules()?.toc as { gotoHeader?: (args: { headingInfo: HeadingInfo }) => void } | undefined;
        toc?.gotoHeader?.({ headingInfo: entry.heading });
        const previewBody = document.querySelector<HTMLElement>('.markedit-preview-body');
        if (previewBody !== null) {
          const frame = previewBody.querySelector<HTMLIFrameElement>('iframe.markedit-preview-frame');
          const previewRoot = frame?.contentDocument?.body ?? previewBody;
          const target = previewRoot.querySelector<HTMLElement>(`[data-line="${entry.lineNum}"]`);
          target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      };

      row.addEventListener('click', execute);
      renderedRows.push({ element: row, execute });
    }
  };

  const renderLineJump = (query: string) => {
    const maxLines = getOptionalEditor()?.state.doc.lines ?? 1;
    const linePart = query.split(':')[0]?.trim() ?? '';
    const parsed = parseInt(linePart, 10);
    const targetLine = Number.isNaN(parsed)
      ? 1
      : Math.max(1, Math.min(parsed, maxLines));

    const row = createElement('button', 'markedit-palette-item', list);
    row.type = 'button';
    row.setAttribute('role', 'option');

    const left = createElement('div', 'markedit-palette-item-main', row);
    const title = createElement('span', 'markedit-palette-item-title', left);
    title.textContent = Number.isNaN(parsed)
      ? tf('Type a line number between 1 and {maxLines}', { maxLines })
      : tf('Go to line {line} of {maxLines}', { line: targetLine, maxLines });

    const execute = () => {
      close();
      const selection = getOptionalWebModules()?.selection as { gotoLine?: (args: { lineNumber: CodeGen_Int }) => void } | undefined;
      selection?.gotoLine?.({ lineNumber: targetLine as CodeGen_Int });
    };

    row.addEventListener('click', execute);
    renderedRows.push({ element: row, execute });
  };

  input.addEventListener('input', () => {
    renderResults();
  });

  const restoreFocus = () => {
    const core = getOptionalWebModules()?.core as { restoreFocus?: () => void } | undefined;
    core?.restoreFocus?.();
  };

  input.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (renderedRows.length > 0) setSelectedIndex(selectedIndex + 1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (renderedRows.length > 0) setSelectedIndex(selectedIndex - 1);
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      if (renderedRows.length > 0) setSelectedIndex(0);
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      if (renderedRows.length > 0) setSelectedIndex(renderedRows.length - 1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const idx = selectedIndex >= 0 && selectedIndex < renderedRows.length ? selectedIndex : 0;
      if (idx < renderedRows.length) {
        renderedRows[idx].execute();
      }
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      restoreFocus();
    }
  });

  backdrop.addEventListener('mousedown', event => {
    if (event.target === backdrop) {
      close();
      restoreFocus();
    }
  });

  renderResults();

  const loader = options.filesLoader ?? loadDefaultWorkspaceFiles;
  void (async () => {
    const items = await loader();
    if (isClosed()) {
      return;
    }
    workspaceFiles = items;
    filesLoaded = true;
    if (resolvePaletteMode(input.value).mode === 'file') {
      renderResults();
    }
  })();

  return {
    element: backdrop,
    focus: () => {
      input.focus();
      if (input.value.length > 0) {
        input.setSelectionRange(input.value.length, input.value.length);
      }
    },
    close,
  };
}
