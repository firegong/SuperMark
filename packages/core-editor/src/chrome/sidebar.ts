import { getDocumentPath, onDocumentPathChange } from '../common/documentPath';
import { isImageFilePath, isMarkdownFilePath, isPdfFilePath, isSupportedDocumentPath } from '../common/documentKind';
import { closeTabsForPath, openImageInTab, openPdfInTab, updateTabsForRename } from './documentTabs';
import { renderSearch } from './searchPanel';
import {
  GIT_STATUS_UPDATED_EVENT,
  isOpenDocumentDirtyInsideFolder,
  publishExternalGitStatus,
  refreshGitStatusBar,
  reloadOpenDocumentIfInsideRepo,
  renderGit,
  type GitAutoPullOutcome,
  type GitChange,
  type GitStatus,
} from './gitPanel';
import { notifyGitStateChanged } from './gitDiffGutter';
import { renderLinks } from './linksPanel';
import { openBookmarkConfigJson, openBookmarkTagPicker, renderBookmarksPanel } from './bookmarksPanel';
import { loadBookmarks } from './bookmarks';
import { openGitCloneModal } from './gitCloneModal';
import { getMarkdownPreviewMode, scrollEditorToLine, scrollPreviewToLine } from './markdownPreview';
import { attachOverlayScrollIndicator } from './scrollIndicator';
import { t, tf } from './i18n';
import {
  addOutlineHeading,
  canMoveOutlineSection,
  changeOutlineHeadingLevel,
  deleteOutlineHeading,
  moveOutlineSection,
  parseOutlineHeadings,
  renameOutlineHeading,
  reorderOutlineSection,
  type OutlineDocEdit,
  type OutlineHeading,
} from './outlineEditor';
import { EditorView } from '@codemirror/view';

export type SidebarTab = 'files' | 'outline' | string;

export interface SidebarHeaderAction {
  id: string;
  title: string;
  iconSvg: string;
  onClick: () => void;
}

export interface SidebarTabDefinition {
  id: SidebarTab;
  title: string;
  tooltip: string;
  iconSvg: string;
  render: (container: HTMLElement) => void;
  onActivate?: () => void;
  getHeaderActions?: () => SidebarHeaderAction[];
}

export interface FolderNode {
  name: string;
  path: string;
  is_dir: boolean;
  children: FolderNode[];
  /** Set once a directory's children have been fetched lazily. */
  loaded?: boolean;
}

// -----------------------------------------------------------------------------
// State & Storage Keys
// -----------------------------------------------------------------------------

const STORAGE_KEY_OPEN = 'markedit-sidebar-open';
const STORAGE_KEY_PINNED = 'markedit-sidebar-pinned';
const STORAGE_KEY_TAB = 'markedit-sidebar-active-tab';
const STORAGE_KEY_WIDTH = 'markedit-sidebar-width';
const STORAGE_KEY_LAST_FOLDER = 'markedit-sidebar-last-folder';

const DEFAULT_WIDTH = 260;
const MIN_WIDTH = 180;
let gitOpenEventListenerAttached = false;
let gitStatusListenerAttached = false;
let documentSavedListenerAttached = false;
let languageChangeListenerAttached = false;
let documentSavedGitTimer: ReturnType<typeof setTimeout> | null = null;
const MAX_WIDTH = 600;

interface ExplorerGitIndicator {
  symbol: 'A' | 'M' | 'D' | '!';
  cssClass: 'A' | 'M' | 'D' | 'C';
  tooltip: string;
}

const currentGitFileStatuses = new Map<string, ExplorerGitIndicator>();
const currentGitModifiedDirs = new Set<string>();
let openFolderSeq = 0;
let openFileSeq = 0;

let isSidebarOpen = true;
let sidebarPinned = false;
let autoHideListenersAttached = false;
let activeTabId: SidebarTab = 'files';
let sidebarWidth = DEFAULT_WIDTH;

let appLayoutRoot: HTMLElement | null = null;
let activityBarEl: HTMLElement | null = null;
let sidebarRoot: HTMLElement | null = null;
let sidebarTitleEl: HTMLElement | null = null;
let sidebarActionsEl: HTMLElement | null = null;
let sidebarContentEl: HTMLElement | null = null;

let currentFolderTree: FolderNode | null = null;
let currentFolderPath: string | null = null;
const expandedPaths: Set<string> = new Set();

let workspaceRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let workspaceWatchListenersAttached = false;
let pendingRefreshAfterRename = false;
let lastTreeSignature: string | null = null;
let refreshInFlight: Promise<void> | null = null;

let selectedOutlineIndex: number | null = null;
let pendingInlineRenameIndex: number | null = null;
let draggedOutlineIndex: number | null = null;
let outlineSyncTimer: ReturnType<typeof setTimeout> | null = null;

const tabRegistry = new Map<SidebarTab, SidebarTabDefinition>();
const tabPanes = new Map<SidebarTab, HTMLElement>();

function invoke(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  return (window as unknown as { __TAURI_INTERNALS__?: { invoke?: (c: string, a?: Record<string, unknown>) => Promise<unknown> } }).__TAURI_INTERNALS__?.invoke;
}

function safeGetStorage(key: string, defaultValue: string): string {
  try {
    return localStorage.getItem(key) ?? defaultValue;
  } catch {
    return defaultValue;
  }
}

function safeSetStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

// -----------------------------------------------------------------------------
// VS Code SVG Icons
// -----------------------------------------------------------------------------

const ICONS = {
  explorer: `
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <path d="M15.5 2H6.5A2.5 2.5 0 0 0 4 4.5v13A2.5 2.5 0 0 0 6.5 20H15.5A2.5 2.5 0 0 0 18 17.5V4.5A2.5 2.5 0 0 0 15.5 2z"/>
      <path d="M18 6h1.5A2.5 2.5 0 0 1 22 8.5v11A2.5 2.5 0 0 1 19.5 22H9.5A2.5 2.5 0 0 1 7 19.5V18"/>
    </svg>`,
  search: `
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="11" cy="11" r="7"></circle>
      <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
    </svg>`,
  git: `
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="6" cy="6" r="2.5"></circle>
      <circle cx="6" cy="18" r="2.5"></circle>
      <circle cx="18" cy="12" r="2.5"></circle>
      <path d="M6 8.5v7M8.5 6.5l7 4"></path>
    </svg>`,
  links: `
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
    </svg>`,
  outline: `
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <line x1="4" y1="6" x2="20" y2="6"></line>
      <line x1="8" y1="12" x2="20" y2="12"></line>
      <line x1="12" y1="18" x2="20" y2="18"></line>
      <circle cx="4" cy="6" r="1.5" fill="currentColor"></circle>
      <circle cx="8" cy="12" r="1.5" fill="currentColor"></circle>
      <circle cx="12" cy="18" r="1.5" fill="currentColor"></circle>
    </svg>`,
  toggleSidebar: `
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="2"></rect>
      <line x1="9" y1="3" x2="9" y2="21"></line>
    </svg>`,
  settings: `
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"></path>
      <circle cx="12" cy="12" r="3"></circle>
    </svg>`,
  close: `
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
      <path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.749.749 0 0 1 1.275.326.749.749 0 0 1-.215.734L9.06 8l3.22 3.22a.749.749 0 0 1-.326 1.275.749.749 0 0 1-.734-.215L8 9.06l-3.22 3.22a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z"></path>
    </svg>`,
  refresh: `
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
      <path d="M1.705 8.005a.75.75 0 0 1 .834.656 5.5 5.5 0 0 0 9.592 2.97l-1.204-1.204a.25.25 0 0 1 .177-.427h3.646a.25.25 0 0 1 .25.25v3.646a.25.25 0 0 1-.427.177l-1.38-1.38A7 7 0 0 1 1.05 8.84a.75.75 0 0 1 .655-.835Zm11.956-.01a.75.75 0 0 1-.834-.656A5.5 5.5 0 0 0 3.235 4.369l1.204 1.204a.25.25 0 0 1-.177.427H.616a.25.25 0 0 1-.25-.25V2.104a.25.25 0 0 1 .427-.177l1.38 1.38A7 7 0 0 1 14.316 7.16a.75.75 0 0 1-.655.835Z"></path>
    </svg>`,
  collapseAll: `
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
      <path d="M9 9H4v1h5V9zM9 12H4v1h5v-1zM2 2h12v12H2V2zm1 1v10h10V3H3z"/>
    </svg>`,
  openFolder: `
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
      <path d="M1.75 2.5a.75.75 0 0 0-.75.75v10.5c0 .414.336.75.75.75h12.5a.75.75 0 0 0 .75-.75v-8.5a.75.75 0 0 0-.75-.75h-5.5a.25.25 0 0 1-.2-.1l-.9-1.2a.75.75 0 0 0-.6-.3H1.75Z"></path>
    </svg>`,
  gitClone: `
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="3.1" y="3.1" width="9.8" height="9.8" rx="1.7" transform="rotate(45 8 8)"></rect>
      <line x1="5.8" y1="3.3" x2="8" y2="5.5"></line>
      <line x1="8" y1="5.5" x2="8" y2="11.2"></line>
      <line x1="8" y1="5.5" x2="10.9" y2="8.4"></line>
      <circle cx="8" cy="5.5" r="1.05" fill="currentColor" stroke="none"></circle>
      <circle cx="8" cy="11.2" r="1.05" fill="currentColor" stroke="none"></circle>
      <circle cx="10.9" cy="8.4" r="1.05" fill="currentColor" stroke="none"></circle>
    </svg>`,
  addBookmark: `
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M2.5 3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v10.2l-3-2.1-3 2.1V3z"></path>
      <path d="M12.4 5.8v4.4M10.2 8h4.4"></path>
    </svg>`,
  bookmarkConfig: `
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M2 3a1 1 0 0 1 1-1h3.2a1 1 0 0 1 1 1v10.2l-2.6-1.9L2 13.2V3z"></path>
      <path d="M10.8 4.5c-.7 0-1 .4-1 1v1.4c0 .5-.4.9-.8 1.1.4.2.8.6.8 1.1v1.4c0 .6.3 1 1 1"></path>
      <path d="M12.6 4.5c.7 0 1 .4 1 1v1.4c0 .5.4.9.8 1.1-.4.2-.8.6-.8 1.1v1.4c0 .6-.3 1-1 1"></path>
    </svg>`,
  addHeading: `
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M2.5 3.5v9M7.5 3.5v9M2.5 8h5"></path>
      <path d="M12.2 6v4.4M10 8.2h4.4"></path>
    </svg>`,
  chevronRight: `
    <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
      <path d="M6.22 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042L9.94 8 6.22 4.28a.75.75 0 0 1 0-1.06Z"></path>
    </svg>`,
  chevronDown: `
    <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
      <path d="M12.78 6.22a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L3.22 7.28a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018L8 9.94l3.72-3.72a.75.75 0 0 1 1.06 0Z"></path>
    </svg>`,
  folderClosed: `
    <svg width="15" height="15" viewBox="0 0 16 16" fill="#dcb67a">
      <path d="M1.75 2.5a.75.75 0 0 0-.75.75v10.5c0 .414.336.75.75.75h12.5a.75.75 0 0 0 .75-.75v-8.5a.75.75 0 0 0-.75-.75h-5.5a.25.25 0 0 1-.2-.1l-.9-1.2a.75.75 0 0 0-.6-.3H1.75Z"></path>
    </svg>`,
  folderOpen: `
    <svg width="15" height="15" viewBox="0 0 16 16" fill="#e5c07b">
      <path d="M.5 4.5A1.5 1.5 0 0 1 2 3h3.5a1.5 1.5 0 0 1 1.2.6l.8 1.067H14a1.5 1.5 0 0 1 1.485 1.272l-1.4 6A1.5 1.5 0 0 1 12.615 13H2a1.5 1.5 0 0 1-1.5-1.5V4.5z"/>
    </svg>`,
  fileMarkdown: `
    <svg width="15" height="15" viewBox="0 0 16 16" fill="#4daafc">
      <path d="M2.5 1A1.5 1.5 0 0 0 1 2.5v11A1.5 1.5 0 0 0 2.5 15h11a1.5 1.5 0 0 0 1.5-1.5v-11A1.5 1.5 0 0 0 13.5 1h-11zm1 3h2l1.5 2 1.5-2h2v7h-1.5V6.75L7.5 8.75 6 6.75V11h-1.5V4zm7 0h1.5v4.5H14L12.75 11 11.5 8.5H13V4z"/>
    </svg>`,
  fileDefault: `
    <svg width="15" height="15" viewBox="0 0 16 16" fill="#999999">
      <path d="M3.5 1A1.5 1.5 0 0 0 2 2.5v11A1.5 1.5 0 0 0 3.5 15h9a1.5 1.5 0 0 0 1.5-1.5v-8L9.5 1h-6zm5 1.5L12 6H8.5V2.5z"/>
    </svg>`,
  filePdf: `
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
      <path d="M3.5 1A1.5 1.5 0 0 0 2 2.5v11A1.5 1.5 0 0 0 3.5 15h9a1.5 1.5 0 0 0 1.5-1.5v-8L9.5 1h-6z" fill="#d9383a"/>
      <path d="M9.5 1v4a1 1 0 0 0 1 1H14L9.5 1z" fill="#f3a6a7"/>
      <text x="8" y="11.6" text-anchor="middle" font-size="4.4" font-weight="700" font-family="system-ui, sans-serif" fill="#ffffff">PDF</text>
    </svg>`,
  fileImage: `
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.6" fill="#0284c7"/>
      <circle cx="5.2" cy="6" r="1.35" fill="#fde68a"/>
      <path d="M2.8 11.8l3.1-3.3 2.3 2.2 2.1-2.5 2.9 3.6H2.8z" fill="#e0f2fe"/>
    </svg>`,
  calendar: `
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">
      <rect x="2" y="3" width="12" height="11" rx="1.5"/>
      <line x1="2" y1="6.5" x2="14" y2="6.5"/>
      <line x1="5" y1="1.5" x2="5" y2="4"/>
      <line x1="11" y1="1.5" x2="11" y2="4"/>
    </svg>`,
  bookmarks: `
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.2L5 21V4a1 1 0 0 1 1-1z"></path>
    </svg>`,
};

// -----------------------------------------------------------------------------
// Extensibility: Register Tabs
// -----------------------------------------------------------------------------

export function registerSidebarTab(tab: SidebarTabDefinition): void {
  tabRegistry.set(tab.id, tab);
  if (activityBarEl !== null) {
    updateActivityBarButtons();
  }
}

export function getRegisteredTabs(): SidebarTabDefinition[] {
  return Array.from(tabRegistry.values());
}

export function getCurrentFolderPath(): string | null {
  return currentFolderPath;
}

export function getCurrentFolderTree(): FolderNode | null {
  return currentFolderTree;
}

// -----------------------------------------------------------------------------
// Initialize Sidebar Layout
// -----------------------------------------------------------------------------

export function initSidebar(): void {
  const existingLayout = document.getElementById('markedit-app-layout');
  if (existingLayout?.isConnected === true) {
    return;
  }

  const editor = document.getElementById('editor');
  if (editor === null) {
    return;
  }

  tabPanes.clear();

  // Restore saved state (always start collapsed on iPhone to maximize writing canvas).
  const isIPhone = (window as unknown as { __SUPERMARK_IPHONE__?: boolean }).__SUPERMARK_IPHONE__ === true;
  isSidebarOpen = isIPhone ? false : safeGetStorage(STORAGE_KEY_OPEN, 'true') !== 'false';
  activeTabId = safeGetStorage(STORAGE_KEY_TAB, 'files');
  const savedWidth = parseInt(safeGetStorage(STORAGE_KEY_WIDTH, String(DEFAULT_WIDTH)), 10);
  sidebarWidth = Number.isFinite(savedWidth) ? Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, savedWidth)) : DEFAULT_WIDTH;

  // 1. Root Layout Container
  const appLayout = document.createElement('div');
  appLayout.id = 'markedit-app-layout';
  appLayout.className = 'markedit-app-layout markedit-sidebar-container';
  appLayoutRoot = appLayout;

  // 2. Activity Bar (VS Code left-most bar)
  const activityBar = document.createElement('aside');
  activityBar.id = 'markedit-activity-bar';
  activityBar.className = 'markedit-activity-bar';
  activityBarEl = activityBar;

  const activityTop = document.createElement('div');
  activityTop.className = 'markedit-activity-bar-top';
  const activityBottom = document.createElement('div');
  activityBottom.className = 'markedit-activity-bar-bottom';
  activityBar.append(activityTop, activityBottom);

  // 3. Primary Side Bar
  const sidebar = document.createElement('aside');
  sidebar.id = 'markedit-sidebar';
  sidebar.className = 'markedit-sidebar';
  sidebar.style.width = `${sidebarWidth}px`;
  sidebarRoot = sidebar;

  // Header
  const sidebarHeader = document.createElement('div');
  sidebarHeader.className = 'markedit-sidebar-header';
  const sidebarTitle = document.createElement('span');
  sidebarTitle.className = 'markedit-sidebar-title';
  sidebarTitleEl = sidebarTitle;
  const sidebarActions = document.createElement('div');
  sidebarActions.className = 'markedit-sidebar-actions';
  sidebarActionsEl = sidebarActions;
  sidebarHeader.append(sidebarTitle, sidebarActions);

  // Content Area
  const sidebarContent = document.createElement('div');
  sidebarContent.className = 'markedit-sidebar-content';
  sidebarContentEl = sidebarContent;

  // Resizer Handle
  const resizer = document.createElement('div');
  resizer.className = 'markedit-sidebar-resizer';
  resizer.title = t('Drag to resize sidebar');
  setupSidebarResizer(resizer, sidebar);

  sidebar.append(sidebarHeader, sidebarContent, resizer);

  // 4. Main Workspace Column (Hosts main area + bottom status bar)
  const workspaceColumn = document.createElement('div');
  workspaceColumn.id = 'markedit-workspace-column';
  workspaceColumn.className = 'markedit-workspace-column';

  const mainArea = document.createElement('main');
  mainArea.id = 'markedit-main-area';
  mainArea.className = 'markedit-main-area';
  mainArea.appendChild(editor);

  workspaceColumn.appendChild(mainArea);

  // Put everything into the layout
  appLayout.append(activityBar, sidebar, workspaceColumn);

  // Preserve chrome root (modals, findbar, etc.)
  const chromeRoot = document.querySelector('.markedit-chrome-root');
  document.body.replaceChildren(appLayout);
  if (chromeRoot !== null) {
    document.body.appendChild(chromeRoot);
  }

  // Register default tabs
  registerDefaultTabs();

  // Populate Activity Bar buttons
  updateActivityBarButtons();

  // Setup bottom activity bar items (Toggle Sidebar, Settings)
  setupActivityBarBottom(activityBottom);

  // Apply initial open/closed state
  setSidebarVisible(isSidebarOpen, false);

  // Activate initial tab
  setActiveTab(activeTabId, true);

  // Keyboard shortcut listeners (Ctrl/Cmd + B, Ctrl/Cmd + Shift + B, Ctrl/Cmd + Shift + E)
  setupKeyboardShortcuts();

  // Re-observe editor changes to update outline when active
  setupEditorChangeObserver();

  if (!languageChangeListenerAttached) {
    languageChangeListenerAttached = true;
    window.addEventListener('markedit-language-changed', () => {
      if (sidebarRoot !== null) {
        const resizerEl = sidebarRoot.querySelector<HTMLElement>('.markedit-sidebar-resizer');
        if (resizerEl !== null) {
          resizerEl.title = t('Drag to resize sidebar');
        }
      }
      updateActivityBarButtons();
      const bottomEl = activityBarEl?.querySelector<HTMLElement>('.markedit-activity-bar-bottom');
      if (bottomEl !== null && bottomEl !== undefined) {
        setupActivityBarBottom(bottomEl);
      }
      const activeDef = tabRegistry.get(activeTabId);
      if (activeDef !== undefined) {
        if (sidebarTitleEl !== null) {
          sidebarTitleEl.textContent = t(activeDef.title);
        }
        updateHeaderActions(activeDef);
      }
      if (currentFolderTree === null) {
        const filesPane = tabPanes.get('files');
        if (filesPane?.isConnected === true) {
          renderFilesEmptyState(filesPane);
        }
      }
      const outlinePane = tabPanes.get('outline');
      if (outlinePane?.isConnected === true) {
        renderOutline(outlinePane);
      }
    });
  }

  if (!gitOpenEventListenerAttached) {
    gitOpenEventListenerAttached = true;
    window.addEventListener('markedit-open-git-panel', () => {
      setSidebarVisible(true);
      setActiveTab('git');
    });
  }

  if (!gitStatusListenerAttached) {
    gitStatusListenerAttached = true;
    window.addEventListener(GIT_STATUS_UPDATED_EVENT, (event: Event) => {
      const detail = (event as CustomEvent<{ folder?: string | null; status?: GitStatus | null } | null>).detail;
      updateGitExplorerIndicators(detail?.folder ?? null, detail?.status ?? null);
    });
  }

  if (!documentSavedListenerAttached) {
    documentSavedListenerAttached = true;
    window.addEventListener('markedit-document-saved', () => {
      if (currentFolderPath === null) {
        return;
      }
      if (documentSavedGitTimer !== null) {
        clearTimeout(documentSavedGitTimer);
      }
      documentSavedGitTimer = setTimeout(() => {
        documentSavedGitTimer = null;
        if (currentFolderPath === null) {
          return;
        }
        if (activeTabId === 'git') {
          const gitPane = tabPanes.get('git');
          const gitRefresh = (gitPane as unknown as { __refreshGit?: () => void } | undefined)?.__refreshGit;
          if (typeof gitRefresh === 'function') {
            gitRefresh();
            return;
          }
        }
        void refreshGitStatusBar();
      }, 250);
    });
  }

  if (!workspaceWatchListenersAttached) {
    workspaceWatchListenersAttached = true;
    (window as unknown as { __markeditWorkspaceChanged?: (folderPath?: string) => void }).__markeditWorkspaceChanged = (folderPath?: string) => {
      scheduleWorkspaceAutoRefresh(folderPath ?? null);
    };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        scheduleWorkspaceAutoRefresh(null, 200);
      }
    });
    window.addEventListener('focus', () => {
      scheduleWorkspaceAutoRefresh(null, 250);
    });
  }

  // Restore pin state and notify host/toolbar
  sidebarPinned = safeGetStorage(STORAGE_KEY_PINNED, 'false') === 'true';
  publishSidebarPinState();
  attachSidebarAutoHideListeners();

  // Restore last opened workspace folder on desktop hosts (Apple Swift hosts drive bookmark restore).
  const isNativeAppleHost = window as unknown as {
    __SUPERMARK_IPAD__?: boolean;
    __SUPERMARK_MACOS_NATIVE__?: boolean;
  };
  if (
    isNativeAppleHost.__SUPERMARK_IPAD__ !== true
    && isNativeAppleHost.__SUPERMARK_MACOS_NATIVE__ !== true
    && currentFolderPath === null
    && invoke() !== undefined
  ) {
    const savedFolder = safeGetStorage(STORAGE_KEY_LAST_FOLDER, '').trim();
    if (savedFolder.length > 0) {
      void openFolder(savedFolder, { revealSidebar: isSidebarOpen });
    }
  }
}

// -----------------------------------------------------------------------------
// Register Default Tabs: Explorer & Outline
// -----------------------------------------------------------------------------

function registerDefaultTabs(): void {
  // 1. Files / Explorer Tab
  registerSidebarTab({
    id: 'files',
    title: 'EXPLORER',
    tooltip: 'Explorer (Ctrl+Shift+E)',
    iconSvg: ICONS.explorer,
    render: (container) => {
      if (currentFolderTree !== null) {
        renderFolderTree(currentFolderTree, container);
      } else {
        renderFilesEmptyState(container);
      }
    },
    getHeaderActions: () => {
      const actions: SidebarHeaderAction[] = [];
      const isIPad = (window as unknown as { __SUPERMARK_IPAD__?: boolean }).__SUPERMARK_IPAD__ === true;
      if (currentFolderTree !== null) {
        if (!isIPad) {
          actions.push({
            id: 'collapse-all',
            title: 'Collapse All',
            iconSvg: ICONS.collapseAll,
            onClick: () => {
              expandedPaths.clear();
              if (currentFolderPath !== null) {
                expandedPaths.add(currentFolderPath);
              }
              if (sidebarContentEl !== null && currentFolderTree !== null) {
                const pane = getOrCreatePane('files');
                renderFolderTree(currentFolderTree, pane);
              }
            },
          });
        }
        actions.push({
          id: 'refresh-folder',
          title: 'Refresh Explorer',
          iconSvg: ICONS.refresh,
          onClick: () => {
            void refreshFolder();
          },
        });
      }
      actions.push({
        id: 'close-sidebar',
        title: 'Close Side Bar',
        iconSvg: ICONS.close,
        onClick: () => {
          setSidebarVisible(false);
        },
      });
      return actions;
    },
  });

  // 2. Outline Tab
  registerSidebarTab({
    id: 'outline',
    title: 'OUTLINE',
    tooltip: 'Outline',
    iconSvg: ICONS.outline,
    render: (container) => {
      renderOutline(container);
    },
    onActivate: () => {
      refreshOutline();
    },
    getHeaderActions: () => [
      {
        id: 'add-outline-heading',
        title: 'Add Heading',
        iconSvg: ICONS.addHeading,
        onClick: () => {
          const text = getEditorContentText();
          const edit = addOutlineHeading(text, selectedOutlineIndex);
          applyOutlineEdit(edit, { startRename: true, navigate: true });
        },
      },
      {
        id: 'refresh-outline',
        title: 'Refresh Outline',
        iconSvg: ICONS.refresh,
        onClick: () => {
          refreshOutline();
        },
      },
      {
        id: 'close-sidebar',
        title: 'Close Side Bar',
        iconSvg: ICONS.close,
        onClick: () => {
          setSidebarVisible(false);
        },
      },
    ],
  });
  // 3. Search Tab
  registerSidebarTab({
    id: 'search',
    title: 'SEARCH',
    tooltip: 'Search in Files (Ctrl+Shift+F)',
    iconSvg: ICONS.search,
    render: (container) => {
      renderSearch(container);
    },
    getHeaderActions: () => [
      {
        id: 'close-sidebar',
        title: 'Close Side Bar',
        iconSvg: ICONS.close,
        onClick: () => {
          setSidebarVisible(false);
        },
      },
    ],
  });

  // 4. Source Control (Git) Tab
  registerSidebarTab({
    id: 'git',
    title: 'SOURCE CONTROL',
    tooltip: 'Source Control (Git)',
    iconSvg: ICONS.git,
    render: (container) => {
      renderGit(container);
    },
    onActivate: () => {
      const pane = getOrCreatePane('git');
      const r = (pane as unknown as { __refreshGit?: () => void }).__refreshGit;
      if (typeof r === 'function') r();
    },
    getHeaderActions: () => [
      {
        id: 'refresh-git',
        title: 'Refresh',
        iconSvg: ICONS.refresh,
        onClick: () => {
          const pane = getOrCreatePane('git');
          const r = (pane as unknown as { __refreshGit?: () => void }).__refreshGit;
          if (typeof r === 'function') r();
        },
      },
      {
        id: 'close-sidebar',
        title: 'Close Side Bar',
        iconSvg: ICONS.close,
        onClick: () => {
          setSidebarVisible(false);
        },
      },
    ],
  });

  // 5. Knowledge Graph (Backlinks & Tags) Tab
  registerSidebarTab({
    id: 'links',
    title: 'BACKLINKS & TAGS',
    tooltip: 'Backlinks & #tags',
    iconSvg: ICONS.links,
    render: (container) => {
      renderLinks(container);
    },
    onActivate: () => {
      const pane = getOrCreatePane('links');
      const r = (pane as unknown as { __refreshLinks?: () => void }).__refreshLinks;
      if (typeof r === 'function') r();
    },
    getHeaderActions: () => [
      {
        id: 'refresh-links',
        title: 'Refresh Backlinks & Tags',
        iconSvg: ICONS.refresh,
        onClick: () => {
          const pane = getOrCreatePane('links');
          const r = (pane as unknown as { __refreshLinks?: () => void }).__refreshLinks;
          if (typeof r === 'function') r();
        },
      },
      {
        id: 'close-sidebar',
        title: 'Close Side Bar',
        iconSvg: ICONS.close,
        onClick: () => {
          setSidebarVisible(false);
        },
      },
    ],
  });

  // 6. Reading Position Bookmarks & Tags Tab
  registerSidebarTab({
    id: 'bookmarks',
    title: 'BOOKMARKS',
    tooltip: 'Bookmarks & Reading Tags',
    iconSvg: ICONS.bookmarks,
    render: (container) => {
      renderBookmarksPanel(container);
    },
    onActivate: () => {
      const pane = getOrCreatePane('bookmarks');
      const r = (pane as unknown as { __refreshBookmarks?: () => void }).__refreshBookmarks;
      if (typeof r === 'function') r();
    },
    getHeaderActions: () => [
      {
        id: 'add-bookmark',
        title: 'Add Bookmark / Tag',
        iconSvg: ICONS.addBookmark,
        onClick: () => {
          openBookmarkTagPicker();
        },
      },
      {
        id: 'open-bookmark-config',
        title: 'Open bookmark.json',
        iconSvg: ICONS.bookmarkConfig,
        onClick: () => {
          void openBookmarkConfigJson();
        },
      },
      {
        id: 'refresh-bookmarks',
        title: 'Refresh Bookmarks',
        iconSvg: ICONS.refresh,
        onClick: () => {
          const pane = getOrCreatePane('bookmarks');
          const r = (pane as unknown as { __refreshBookmarks?: () => void }).__refreshBookmarks;
          if (typeof r === 'function') r();
        },
      },
      {
        id: 'close-sidebar',
        title: 'Close Side Bar',
        iconSvg: ICONS.close,
        onClick: () => {
          setSidebarVisible(false);
        },
      },
    ],
  });

}

// -----------------------------------------------------------------------------
// Activity Bar Rendering & Updates
// -----------------------------------------------------------------------------

function updateActivityBarButtons(): void {
  if (activityBarEl === null) {
    return;
  }
  const top = activityBarEl.querySelector('.markedit-activity-bar-top');
  if (top === null) {
    return;
  }
  top.innerHTML = '';

  for (const tab of tabRegistry.values()) {
    const btn = document.createElement('button');
    btn.className = `markedit-activity-btn${activeTabId === tab.id && isSidebarOpen ? ' is-active' : ''}`;
    btn.dataset.tab = tab.id;
    btn.title = t(tab.tooltip);
    btn.setAttribute('aria-label', t(tab.tooltip));
    btn.innerHTML = tab.iconSvg;

    btn.addEventListener('click', () => {
      handleActivityButtonClick(tab.id);
    });

    top.appendChild(btn);
  }
}

function setupActivityBarBottom(bottomEl: HTMLElement): void {
  bottomEl.innerHTML = '';

  // Toggle Sidebar Button
  const toggleBtn = document.createElement('button');
  toggleBtn.className = 'markedit-activity-btn';
  toggleBtn.title = t('Toggle Side Bar (Ctrl+B)');
  toggleBtn.setAttribute('aria-label', t('Toggle Side Bar'));
  toggleBtn.innerHTML = ICONS.toggleSidebar;
  toggleBtn.addEventListener('click', () => {
    toggleSidebar();
  });

  // Settings Button
  const settingsBtn = document.createElement('button');
  settingsBtn.className = 'markedit-activity-btn';
  settingsBtn.title = t('Settings');
  settingsBtn.setAttribute('aria-label', t('Settings'));
  settingsBtn.innerHTML = ICONS.settings;
  settingsBtn.addEventListener('click', () => {
    const chrome = (window as unknown as { chromeUI?: { openSettings?: () => void } }).chromeUI;
    if (typeof chrome?.openSettings === 'function') {
      chrome.openSettings();
    }
  });

  bottomEl.append(toggleBtn, settingsBtn);
}

function handleActivityButtonClick(tabId: SidebarTab): void {
  if (isSidebarOpen && activeTabId === tabId) {
    // VS Code behavior: clicking the currently active tab button closes the sidebar.
    setSidebarVisible(false);
  } else {
    // Open sidebar and switch to this tab.
    setActiveTab(tabId);
    setSidebarVisible(true);
  }
}

// -----------------------------------------------------------------------------
// Tab Switching & Pane Management
// -----------------------------------------------------------------------------

export function setActiveTab(tabId: SidebarTab, forceRender = false): void {
  const tabDef = tabRegistry.get(tabId);
  if (tabDef === undefined) {
    return;
  }

  activeTabId = tabId;
  safeSetStorage(STORAGE_KEY_TAB, tabId);

  // Update Activity Bar active state
  if (activityBarEl !== null) {
    const buttons = activityBarEl.querySelectorAll<HTMLButtonElement>('.markedit-activity-bar-top .markedit-activity-btn');
    buttons.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.tab === tabId && isSidebarOpen);
    });
  }

  // Update Header Title & Actions
  if (sidebarTitleEl !== null) {
    sidebarTitleEl.textContent = t(tabDef.title);
  }
  updateHeaderActions(tabDef);

  // Switch Active Pane
  if (sidebarContentEl !== null) {
    for (const [id, pane] of tabPanes.entries()) {
      pane.classList.toggle('is-active', id === tabId);
    }
    const targetPane = getOrCreatePane(tabId);
    targetPane.classList.add('is-active');

    if (forceRender || targetPane.children.length === 0) {
      tabDef.render(targetPane);
    }
  }

  tabDef.onActivate?.();
}

function getOrCreatePane(tabId: SidebarTab): HTMLElement {
  let pane = tabPanes.get(tabId);
  if (pane?.isConnected !== true) {
    pane = document.createElement('div');
    pane.id = `markedit-pane-${tabId}`;
    pane.className = 'markedit-sidebar-pane';
    if (sidebarContentEl !== null) {
      sidebarContentEl.appendChild(pane);
    }
    attachOverlayScrollIndicator(pane);
    tabPanes.set(tabId, pane);
  }
  return pane;
}

function updateHeaderActions(tabDef: SidebarTabDefinition): void {
  if (sidebarActionsEl === null) {
    return;
  }
  sidebarActionsEl.innerHTML = '';
  const actions = tabDef.getHeaderActions?.() ?? [];
  for (const action of actions) {
    const btn = document.createElement('button');
    btn.className = 'markedit-sidebar-icon-btn';
    btn.dataset.actionId = action.id;
    btn.title = t(action.title);
    btn.setAttribute('aria-label', t(action.title));
    btn.innerHTML = action.iconSvg;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      action.onClick();
    });
    sidebarActionsEl.appendChild(btn);
  }
}

// -----------------------------------------------------------------------------
// Show / Hide / Toggle Sidebar
// -----------------------------------------------------------------------------

function publishSidebarPinState(): void {
  window.dispatchEvent(new CustomEvent('markedit-sidebar-pin-changed', {
    detail: { pinned: sidebarPinned },
  }));
  const inv = invoke();
  if (inv === undefined) {
    return;
  }
  void (async () => {
    try {
      await inv('sidebar_pinned_changed', { pinned: sidebarPinned });
    } catch {
      // Ignore hosts that do not listen to sidebar_pinned_changed.
    }
  })();
}

function isInsideSidebarKeepOpenArea(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  return target.closest(
    '#markedit-sidebar, #markedit-activity-bar, #supermark-top-toolbar, .markedit-sidebar-resizer, .markedit-chrome-context-backdrop, .markedit-chrome-context-menu, .markedit-chrome-modal-backdrop, .markedit-chrome-modal, .markedit-chrome-panel, .markedit-tools-dropdown, .supermark-bookmark-popover',
  ) !== null;
}

function isEditorEditKey(event: KeyboardEvent): boolean {
  if (!event.metaKey && !event.ctrlKey && !event.altKey) {
    return event.key.length === 1
      || event.key === 'Enter'
      || event.key === 'Backspace'
      || event.key === 'Delete'
      || event.key === 'Tab';
  }
  if ((event.metaKey || event.ctrlKey) && !event.altKey) {
    const lower = event.key.toLowerCase();
    return lower === 'v' || lower === 'x' || lower === 'z';
  }
  return false;
}

function attachSidebarAutoHideListeners(): void {
  if (autoHideListenersAttached) {
    return;
  }
  autoHideListenersAttached = true;

  document.addEventListener('pointerdown', (event) => {
    if (!isSidebarOpen || sidebarPinned) {
      return;
    }
    if (isInsideSidebarKeepOpenArea(event.target)) {
      return;
    }
    setSidebarVisible(false);
  }, true);

  const onEditorEdit = (event: Event): void => {
    if (!isSidebarOpen || sidebarPinned) {
      return;
    }
    if (event.target instanceof Element && event.target.closest('#editor') !== null) {
      setSidebarVisible(false);
    }
  };
  document.addEventListener('beforeinput', onEditorEdit, true);
  document.addEventListener('compositionstart', onEditorEdit, true);

  document.addEventListener('keydown', (event) => {
    if (!isSidebarOpen || sidebarPinned) {
      return;
    }
    if (!(event.target instanceof Element) || event.target.closest('#editor') === null) {
      return;
    }
    if (isEditorEditKey(event)) {
      setSidebarVisible(false);
    }
  }, true);
}

export function isSidebarPinned(): boolean {
  return sidebarPinned;
}

export function setSidebarPinned(pinned: boolean): void {
  sidebarPinned = pinned;
  safeSetStorage(STORAGE_KEY_PINNED, pinned ? 'true' : 'false');
  if (pinned && !isSidebarOpen) {
    setSidebarVisible(true);
  }
  publishSidebarPinState();
}

export function toggleSidebarPinned(): boolean {
  setSidebarPinned(!sidebarPinned);
  return sidebarPinned;
}

export function isSidebarVisible(): boolean {
  return isSidebarOpen && sidebarRoot !== null && !sidebarRoot.classList.contains('is-hidden');
}

export function setSidebarVisible(visible: boolean, notifyResize = true): void {
  isSidebarOpen = visible;
  safeSetStorage(STORAGE_KEY_OPEN, visible ? 'true' : 'false');

  if (sidebarRoot !== null) {
    sidebarRoot.classList.toggle('is-hidden', !visible);
  }
  if (appLayoutRoot !== null) {
    appLayoutRoot.classList.toggle('sidebar-hidden', !visible);
  }

  // Update Activity Bar active indicator
  if (activityBarEl !== null) {
    const buttons = activityBarEl.querySelectorAll<HTMLButtonElement>('.markedit-activity-bar-top .markedit-activity-btn');
    buttons.forEach((btn) => {
      btn.classList.toggle('is-active', visible && btn.dataset.tab === activeTabId);
    });
  }

  if (visible) {
    const tabDef = tabRegistry.get(activeTabId);
    if (tabDef !== undefined) {
      updateHeaderActions(tabDef);
    }
  }

  if (notifyResize) {
    window.dispatchEvent(new Event('resize'));
  }
}

export function toggleSidebar(forceState?: boolean): void {
  if (sidebarRoot?.isConnected !== true) {
    initSidebar();
  }
  const next = forceState !== undefined ? forceState : !isSidebarVisible();
  setSidebarVisible(next);
}

export function sidebarVisibleWidth(): number {
  if (!isSidebarVisible() || sidebarRoot === null) {
    return 0;
  }
  return sidebarRoot.offsetWidth || sidebarWidth;
}

// -----------------------------------------------------------------------------
// Resizable Side Bar Width
// -----------------------------------------------------------------------------

function setupSidebarResizer(resizer: HTMLElement, sidebar: HTMLElement): void {
  let startX = 0;
  let startWidth = 0;
  let isResizing = false;

  const onMouseMove = (e: MouseEvent) => {
    if (!isResizing) {
      return;
    }
    const delta = e.clientX - startX;
    const newWidth = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, startWidth + delta));
    sidebarWidth = newWidth;
    sidebar.style.width = `${newWidth}px`;
    safeSetStorage(STORAGE_KEY_WIDTH, String(newWidth));
    window.dispatchEvent(new Event('resize'));
  };

  const onMouseUp = () => {
    if (isResizing) {
      isResizing = false;
      document.body.classList.remove('is-col-resizing');
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    }
  };

  resizer.addEventListener('mousedown', (e) => {
    e.preventDefault();
    isResizing = true;
    startX = e.clientX;
    startWidth = sidebar.offsetWidth || sidebarWidth;
    document.body.classList.add('is-col-resizing');
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  });

  resizer.addEventListener('dblclick', () => {
    sidebarWidth = DEFAULT_WIDTH;
    sidebar.style.width = `${DEFAULT_WIDTH}px`;
    safeSetStorage(STORAGE_KEY_WIDTH, String(DEFAULT_WIDTH));
    window.dispatchEvent(new Event('resize'));
  });
}

// -----------------------------------------------------------------------------
// Explorer View Implementation
// -----------------------------------------------------------------------------

function renderFilesEmptyState(container: HTMLElement): void {
  container.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'markedit-sidebar-empty-state';

  const heading = document.createElement('div');
  heading.className = 'markedit-sidebar-empty-title';
  heading.textContent = t('NO FOLDER OPENED');

  const desc = document.createElement('div');
  desc.className = 'markedit-sidebar-empty-desc';
  desc.textContent = t('You have not yet opened a folder. Open a folder to view and edit Markdown files.');

  const openFolderBtn = document.createElement('button');
  openFolderBtn.className = 'markedit-sidebar-action-btn primary';
  openFolderBtn.innerHTML = `${ICONS.openFolder}<span>${t('Open Folder…')}</span>`;
  openFolderBtn.addEventListener('click', () => {
    void pickAndOpenFolder();
  });

  const openFileBtn = document.createElement('button');
  openFileBtn.className = 'markedit-sidebar-action-btn secondary';
  openFileBtn.innerHTML = `<span>${t('Open File…')}</span>`;
  openFileBtn.addEventListener('click', () => {
    void pickAndOpenFile();
  });

  const divider = document.createElement('div');
  divider.className = 'markedit-sidebar-divider';
  divider.setAttribute('role', 'separator');
  const dividerLabel = document.createElement('span');
  dividerLabel.textContent = t('OR');
  divider.appendChild(dividerLabel);

  const openGitBtn = document.createElement('button');
  openGitBtn.className = 'markedit-sidebar-action-btn secondary';
  openGitBtn.dataset.action = 'open-git-repo';
  openGitBtn.innerHTML = `${ICONS.gitClone}<span>${t('Open from Git…')}</span>`;
  openGitBtn.addEventListener('click', () => {
    void openFromGitServer();
  });

  const gitHint = document.createElement('div');
  gitHint.className = 'markedit-sidebar-empty-hint';
  gitHint.textContent = t('GitHub, GitLab, Bitbucket, Codeberg & Git servers');

  wrap.append(heading, desc, openFolderBtn, openFileBtn, divider, openGitBtn, gitHint);
  container.appendChild(wrap);
}

async function openFromGitServer(): Promise<void> {
  const isIPhone = (window as unknown as { __SUPERMARK_IPHONE__?: boolean }).__SUPERMARK_IPHONE__ === true;
  if (isIPhone) {
    setSidebarVisible(false);
  }
  await openGitCloneModal({
    onCloned: async (path, defaultFile) => {
      await openFolder(path);
      const inv = invoke();
      if (typeof defaultFile === 'string' && defaultFile.length > 0 && inv !== undefined) {
        await inv('open_document', { path: defaultFile });
      } else if (isIPhone) {
        setSidebarVisible(true);
      }
    },
  });
}

async function pickAndOpenFolder(): Promise<void> {
  const inv = invoke();
  if (inv === undefined) {
    return;
  }
  try {
    const result = await inv('pick_folder');
    if (typeof result === 'string' && result.length > 0) {
      await openFolder(result);
    }
  } catch (error) {
    console.error('[MarkEdit] Failed to pick folder:', error);
  }
}

async function pickAndOpenFile(): Promise<void> {
  const inv = invoke();
  if (inv === undefined) {
    return;
  }
  try {
    const result = await inv('pick_file');
    if (typeof result === 'string' && result.length > 0) {
      if (isPdfFilePath(result)) {
        await openPdfInTab({ filePath: result });
      } else if (isImageFilePath(result)) {
        await openImageInTab({ filePath: result });
      } else {
        await inv('open_document', { path: result });
      }
    }
  } catch (error) {
    console.error('[MarkEdit] Failed to pick file:', error);
  }
}

export async function openFolder(
  path: string,
  options?: { revealSidebar?: boolean },
): Promise<void> {
  if (sidebarRoot?.isConnected !== true) {
    initSidebar();
  }
  const inv = invoke();
  if (inv === undefined) {
    return;
  }

  // Reset cached state so reopening (or switching) a folder always re-renders.
  const openSeq = ++openFolderSeq;
  currentFolderPath = null;
  currentFolderTree = null;
  expandedPaths.clear();
  clearGitExplorerIndicators();

  try {
    const tree = (await inv('list_folder_tree', { folder: path })) as FolderNode;
    if (openSeq !== openFolderSeq) {
      return;
    }
    currentFolderPath = path;
    (window as unknown as { __markeditCurrentFolderPath?: string | null }).__markeditCurrentFolderPath = path;
    currentFolderTree = tree;
    expandedPaths.add(path);
    safeSetStorage(STORAGE_KEY_LAST_FOLDER, path);
    void loadBookmarks(path);
    window.dispatchEvent(new CustomEvent('markedit-folder-changed', { detail: { folderPath: path } }));
    syncWorkspaceWatcher();

    const pane = getOrCreatePane('files');
    pane.innerHTML = '';
    renderFolderTree(tree, pane);
    setActiveTab('files');
    if (options?.revealSidebar !== false) {
      setSidebarVisible(true);
    }
    void syncGitWorkspaceOnOpen(path, openSeq);
  } catch (error) {
    console.error('[MarkEdit] Failed to list folder tree:', error);
    if (safeGetStorage(STORAGE_KEY_LAST_FOLDER, '') === path) {
      try {
        localStorage.removeItem(STORAGE_KEY_LAST_FOLDER);
      } catch {
        // ignore
      }
    }
  }
}

export function closeFolder(): void {
  closeFileTreeContextMenu();
  const previousFolder = currentFolderPath;
  if (workspaceRefreshTimer !== null) {
    clearTimeout(workspaceRefreshTimer);
    workspaceRefreshTimer = null;
  }
  openFolderSeq += 1;
  pendingRefreshAfterRename = false;
  lastTreeSignature = null;
  currentFolderPath = null;
  (window as unknown as { __markeditCurrentFolderPath?: string | null }).__markeditCurrentFolderPath = null;
  currentFolderTree = null;
  expandedPaths.clear();
  clearGitExplorerIndicators();
  void loadBookmarks(null);
  window.dispatchEvent(new CustomEvent('markedit-folder-changed', { detail: { folderPath: null } }));
  try {
    localStorage.removeItem(STORAGE_KEY_LAST_FOLDER);
  } catch {
    // ignore
  }

  const filesPane = tabPanes.get('files');
  if (filesPane !== undefined) {
    renderFilesEmptyState(filesPane);
  }

  const tabDef = tabRegistry.get('files');
  if (tabDef !== undefined && activeTabId === 'files') {
    updateHeaderActions(tabDef);
  }

  const gitPane = tabPanes.get('git');
  const gitRefresh = (gitPane as unknown as { __refreshGit?: () => void } | undefined)?.__refreshGit;
  if (typeof gitRefresh === 'function') {
    gitRefresh();
  } else {
    void refreshGitStatusBar();
  }

  const linksPane = tabPanes.get('links');
  const linksRefresh = (linksPane as unknown as { __refreshLinks?: () => void } | undefined)?.__refreshLinks;
  if (typeof linksRefresh === 'function') {
    linksRefresh();
  }

  const inv = invoke();
  if (inv !== undefined) {
    void (async () => {
      try {
        await inv('clear_workspace_folder', { folder: previousFolder });
      } catch {
        // Optional host command on hosts without persisted workspace bookmarks.
      }
    })();
    void (async () => {
      try {
        await inv('unwatch_workspace_folder', { folder: previousFolder });
      } catch {
        // Optional host command.
      }
    })();
  }
}

function normalizeWatcherPath(rawPath: string): string {
  let norm = rawPath.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '');
  if (norm.startsWith('/private/var/')) {
    norm = norm.slice('/private'.length);
  } else if (norm.startsWith('/private/tmp/')) {
    norm = norm.slice('/private'.length);
  }
  return norm;
}

function computeFolderTreeSignature(node: FolderNode): string {
  const children = Array.isArray(node.children) ? node.children : [];
  const sorted = [...children].sort((a, b) => {
    if (a.is_dir !== b.is_dir) {
      return a.is_dir ? -1 : 1;
    }
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
  });
  const childSigs = sorted.map(child => computeFolderTreeSignature(child)).join(',');
  return `${node.path}|${node.is_dir ? 'd' : 'f'}|${node.name}[${childSigs}]`;
}

function isRenamingTreeItem(): boolean {
  return Array.from(document.querySelectorAll<HTMLElement>('.markedit-filetree-label'))
    .some(el => el.isContentEditable || el.contentEditable === 'true');
}

function syncWorkspaceWatcher(): void {
  if (currentFolderPath === null) {
    return;
  }
  const inv = invoke();
  if (inv === undefined) {
    return;
  }
  void (async () => {
    try {
      await inv('watch_workspace_folder', {
        folder: currentFolderPath,
        expandedDirs: Array.from(expandedPaths),
      });
    } catch {
      // Optional host command on hosts without native folder watching.
    }
  })();
}

export function scheduleWorkspaceAutoRefresh(changedFolder?: string | null, delayMs = 300): void {
  if (currentFolderPath === null) {
    return;
  }
  if (changedFolder !== undefined && changedFolder !== null && changedFolder.trim().length > 0) {
    if (normalizeWatcherPath(changedFolder) !== normalizeWatcherPath(currentFolderPath)) {
      return;
    }
  }
  if (workspaceRefreshTimer !== null) {
    clearTimeout(workspaceRefreshTimer);
  }
  workspaceRefreshTimer = setTimeout(() => {
    workspaceRefreshTimer = null;
    if (currentFolderPath === null) {
      return;
    }
    if (isRenamingTreeItem()) {
      pendingRefreshAfterRename = true;
      return;
    }
    void (async () => {
      await refreshFolder({ onlyIfChanged: true });
      const gitPane = tabPanes.get('git');
      if (activeTabId === 'git') {
        const gitRefresh = (gitPane as unknown as { __refreshGit?: () => void } | undefined)?.__refreshGit;
        if (typeof gitRefresh === 'function') {
          gitRefresh();
        }
      } else {
        void refreshGitStatusBar();
      }
      if (activeTabId === 'links') {
        const linksPane = tabPanes.get('links');
        const linksRefresh = (linksPane as unknown as { __refreshLinks?: () => void } | undefined)?.__refreshLinks;
        if (typeof linksRefresh === 'function') {
          linksRefresh();
        }
      }
    })();
  }, delayMs);
}

async function hydrateExpandedChildren(node: FolderNode): Promise<void> {
  const inv = invoke();
  if (inv === undefined || !node.is_dir) {
    return;
  }
  const tasks: Promise<void>[] = [];
  for (const child of node.children) {
    if (!child.is_dir || !expandedPaths.has(child.path)) {
      continue;
    }
    tasks.push((async () => {
      try {
        const subChildren = await inv('list_folder_children', { folder: child.path });
        if (Array.isArray(subChildren)) {
          child.children = subChildren as FolderNode[];
          child.loaded = true;
          await hydrateExpandedChildren(child);
        }
      } catch {
        // Ignore stale folder paths
      }
    })());
  }
  await Promise.all(tasks);
}

export async function refreshFolder(options?: { onlyIfChanged?: boolean }): Promise<void> {
  if (currentFolderPath === null) {
    return;
  }
  const inv = invoke();
  if (inv === undefined) {
    return;
  }
  if (refreshInFlight !== null) {
    return refreshInFlight;
  }
  const folderAtStart = currentFolderPath;
  refreshInFlight = (async () => {
    try {
      const tree = (await inv('list_folder_tree', { folder: folderAtStart })) as FolderNode;
      if (currentFolderPath !== folderAtStart) {
        return;
      }
      await hydrateExpandedChildren(tree);
      if (currentFolderPath !== folderAtStart) {
        return;
      }
      const nextSignature = computeFolderTreeSignature(tree);
      if (options?.onlyIfChanged === true && nextSignature === lastTreeSignature) {
        return;
      }
      currentFolderTree = tree;
      lastTreeSignature = nextSignature;
      const pane = getOrCreatePane('files');
      const prevScrollTop = pane.scrollTop;
      pane.innerHTML = '';
      renderFolderTree(tree, pane);
      pane.scrollTop = prevScrollTop;
    } catch (error) {
      console.error('[MarkEdit] Failed to refresh folder:', error);
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

function nativeFileApi() {
  return (window as unknown as {
    nativeModules?: {
      api?: {
        createFile?: (args: { options: { path: string; isDirectory?: boolean; content?: string; overwrite?: boolean } }) => Promise<boolean>;
        deleteFile?: (args: { path: string }) => Promise<boolean>;
        moveFile?: (args: { options: { from: string; to: string; overwrite?: boolean } }) => Promise<boolean>;
        revealFile?: (args: { path: string }) => Promise<boolean>;
        openFile?: (args: { path: string }) => Promise<boolean>;
        getFileContent?: (args: { path: string }) => Promise<string | null | undefined>;
      };
    };
  }).nativeModules?.api;
}

function pathSep(filePath: string): string {
  return filePath.includes('\\') ? '\\' : '/';
}

function joinTreePath(dirPath: string, name: string): string {
  const sep = pathSep(dirPath);
  return dirPath.endsWith('/') || dirPath.endsWith('\\') ? `${dirPath}${name}` : `${dirPath}${sep}${name}`;
}

function parentTreePath(targetPath: string): string {
  const idx = Math.max(targetPath.lastIndexOf('/'), targetPath.lastIndexOf('\\'));
  return idx > 0 ? targetPath.slice(0, idx) : targetPath;
}

function baseTreeName(targetPath: string): string {
  const idx = Math.max(targetPath.lastIndexOf('/'), targetPath.lastIndexOf('\\'));
  return idx >= 0 ? targetPath.slice(idx + 1) : targetPath;
}

function relativeTreePath(targetPath: string): string {
  if (currentFolderPath === null) {
    return baseTreeName(targetPath);
  }
  const normRoot = currentFolderPath.replace(/\\/g, '/').replace(/\/+$/, '');
  const normTarget = targetPath.replace(/\\/g, '/');
  if (normTarget.startsWith(`${normRoot}/`)) {
    return normTarget.slice(normRoot.length + 1);
  }
  return baseTreeName(targetPath);
}

async function copyTextToClipboard(text: string): Promise<void> {
  try {
    if (typeof (navigator.clipboard as Clipboard | undefined)?.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch {
    // Fall back to execCommand or native clipboard below.
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
    textarea.remove();
    if (ok) {
      return;
    }
  } catch {
    // Fall back to native host clipboard below.
  }

  try {
    await invoke()?.('copy_preview_clipboard', { text });
  } catch {
    // ignore clipboard errors in headless environments
  }
}

async function createNewFile(targetDir: string | null = currentFolderPath): Promise<void> {
  const baseDir = targetDir ?? currentFolderPath;
  const api = nativeFileApi();
  if (baseDir === null || typeof api?.createFile !== 'function') {
    return;
  }
  let path = joinTreePath(baseDir, 'Untitled.md');
  let created = false;
  let attempts = 0;
  while (attempts < 100) {
    attempts += 1;
    const ok = await api.createFile({ options: { path, isDirectory: false, content: '' } });
    if (ok) {
      created = true;
      break;
    }
    path = joinTreePath(baseDir, `Untitled ${attempts + 1}.md`);
  }
  if (!created) {
    await window.chromeUI?.showAlert({
      title: t('Create File Failed'),
      message: tf('Could not create a new file in "{folder}".', { folder: baseTreeName(baseDir) }),
      buttons: [t('OK')],
    });
    return;
  }
  expandedPaths.add(baseDir);
  await refreshFolder();
  startRenameTreeItem(path);
}

async function createNewFolder(targetDir: string | null = currentFolderPath): Promise<void> {
  const baseDir = targetDir ?? currentFolderPath;
  const api = nativeFileApi();
  if (baseDir === null || typeof api?.createFile !== 'function') {
    return;
  }
  let path = joinTreePath(baseDir, 'New Folder');
  let created = false;
  let attempts = 0;
  while (attempts < 100) {
    attempts += 1;
    const ok = await api.createFile({ options: { path, isDirectory: true } });
    if (ok) {
      created = true;
      break;
    }
    path = joinTreePath(baseDir, `New Folder ${attempts + 1}`);
  }
  if (!created) {
    await window.chromeUI?.showAlert({
      title: t('Create Folder Failed'),
      message: tf('Could not create a new folder in "{folder}".', { folder: baseTreeName(baseDir) }),
      buttons: [t('OK')],
    });
    return;
  }
  expandedPaths.add(baseDir);
  await refreshFolder();
  startRenameTreeItem(path);
}

async function duplicateTreeFile(filePath: string): Promise<void> {
  const api = nativeFileApi();
  if (typeof api?.createFile !== 'function') {
    return;
  }
  const parent = parentTreePath(filePath);
  const name = baseTreeName(filePath);
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  const content = (await api.getFileContent?.({ path: filePath })) ?? '';

  let targetPath = joinTreePath(parent, `${stem} copy${ext}`);
  let created = false;
  let attempts = 0;
  while (attempts < 100) {
    attempts += 1;
    const ok = await api.createFile({ options: { path: targetPath, isDirectory: false, content } });
    if (ok) {
      created = true;
      break;
    }
    targetPath = joinTreePath(parent, `${stem} copy ${attempts + 1}${ext}`);
  }
  if (!created) {
    await window.chromeUI?.showAlert({
      title: t('Duplicate Failed'),
      message: tf('Could not duplicate "{name}".', { name }),
      buttons: [t('OK')],
    });
    return;
  }
  expandedPaths.add(parent);
  await refreshFolder();
  startRenameTreeItem(targetPath);
}

async function deleteTreeEntry(targetPath: string, isDir: boolean): Promise<void> {
  const api = nativeFileApi();
  if (typeof api?.deleteFile !== 'function') {
    return;
  }
  const name = baseTreeName(targetPath);
  const ui = window.chromeUI;
  if (ui !== undefined) {
    const choice = await ui.showAlert({
      title: isDir ? t('Delete Folder') : t('Delete File'),
      message: isDir
        ? tf('Are you sure you want to delete "{name}" and its contents?', { name })
        : tf('Are you sure you want to delete "{name}"?', { name }),
      buttons: [t('Delete'), t('Cancel')],
    });
    if (choice !== 0) {
      return;
    }
  }
  const ok = await api.deleteFile({ path: targetPath });
  if (ok) {
    closeTabsForPath(targetPath, isDir);
    if (isDir) {
      expandedPaths.delete(targetPath);
    }
    await refreshFolder();
  } else {
    await ui?.showAlert({
      title: t('Delete Failed'),
      message: tf('Could not delete "{name}".', { name }),
      buttons: [t('OK')],
    });
  }
}

export function startRenameTreeItem(targetPath: string): void {
  const item = Array.from(document.querySelectorAll<HTMLElement>('.markedit-filetree-item'))
    .find(el => el.dataset.path === targetPath) ?? null;
  if (item === null) {
    return;
  }
  const label = item.querySelector('.markedit-filetree-label') as HTMLElement | null;
  if (label === null) {
    return;
  }
  const oldName = baseTreeName(targetPath);
  label.contentEditable = 'true';
  label.focus();
  const range = document.createRange();
  range.selectNodeContents(label);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);

  let committed = false;
  const commit = async (): Promise<void> => {
    if (committed) {
      return;
    }
    committed = true;
    label.contentEditable = 'false';
    const newName = label.textContent.trim();
    if (newName === '' || newName === oldName || /[\\/]/.test(newName)) {
      label.textContent = oldName;
      return;
    }
    const parent = parentTreePath(targetPath);
    const newPath = joinTreePath(parent, newName);
    const api = nativeFileApi();
    if (typeof api?.moveFile === 'function') {
      const ok = await api.moveFile({ options: { from: targetPath, to: newPath, overwrite: false } });
      if (ok) {
        const isDir = item.classList.contains('markedit-filetree-dir');
        if (currentFolderPath !== null && !isDir && /\.(?:md|markdown|mdown|mkd)$/i.test(targetPath)) {
          try {
            await invoke()?.('update_links_for_rename', {
              folder: currentFolderPath,
              oldPath: targetPath,
              newPath,
            });
          } catch {
            // Keep rename successful even if link refactor fails
          }
        }
        updateTabsForRename(targetPath, newPath, isDir);
        if (expandedPaths.delete(targetPath)) {
          expandedPaths.add(newPath);
        }
        await refreshFolder();
        if (pendingRefreshAfterRename) {
          pendingRefreshAfterRename = false;
          scheduleWorkspaceAutoRefresh();
        }
        return;
      }
    }
    label.textContent = oldName;
    if (pendingRefreshAfterRename) {
      pendingRefreshAfterRename = false;
      scheduleWorkspaceAutoRefresh();
    }
  };

  label.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void commit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      committed = true;
      label.contentEditable = 'false';
      label.textContent = oldName;
      if (pendingRefreshAfterRename) {
        pendingRefreshAfterRename = false;
        scheduleWorkspaceAutoRefresh();
      }
    }
  });

  label.addEventListener('blur', () => {
    void commit();
  }, { once: true });
}

type TreeContextTarget =
  | { kind: 'file'; path: string; supported: boolean }
  | { kind: 'dir'; path: string }
  | { kind: 'root'; path: string };

function closeFileTreeContextMenu(): void {
  document.querySelectorAll('.markedit-filetree-context-backdrop').forEach(el => el.remove());
  document.querySelectorAll('.markedit-filetree-item.is-context-target, .markedit-filetree-root-header.is-context-target')
    .forEach(el => el.classList.remove('is-context-target'));
}

export function showFileTreeContextMenu(
  x: number,
  y: number,
  target: TreeContextTarget,
  highlightEl?: HTMLElement | null,
): void {
  closeFileTreeContextMenu();
  if (highlightEl !== undefined && highlightEl !== null) {
    highlightEl.classList.add('is-context-target');
  }

  const backdrop = document.createElement('div');
  backdrop.className = 'markedit-chrome-context-backdrop markedit-filetree-context-backdrop';

  const menu = document.createElement('div');
  menu.className = 'markedit-chrome-panel markedit-chrome-context-menu';
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  backdrop.appendChild(menu);

  const api = nativeFileApi();
  const inv = invoke();
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const revealLabel = isMac ? 'Reveal in Finder' : 'Reveal in File Explorer';

  type MenuEntry =
    | { separator: true }
    | { separator?: false; label: string; enabled?: boolean; shortcut?: string; run: () => void | Promise<void> };

  const entries: MenuEntry[] = [];
  if (target.kind === 'file') {
    const isPdf = isPdfFilePath(target.path);
    const isImage = isImageFilePath(target.path);
    entries.push(
      {
        label: 'Open',
        enabled: target.supported,
        run: async () => {
          if (isPdf) {
            await openPdfInTab({ filePath: target.path });
          } else if (isImage) {
            await openImageInTab({ filePath: target.path });
          } else {
            await inv?.('open_document', { path: target.path });
          }
        },
      },
      {
        label: 'Open as Reference Note',
        enabled: isSupportedDocumentPath(target.path),
        run: () => {
          void window.chromeUI?.openReferencePane(target.path);
        },
      },
      {
        label: 'Open with Default App',
        run: async () => {
          await api?.openFile?.({ path: target.path });
        },
      },
      { separator: true },
      {
        label: revealLabel,
        run: async () => {
          await api?.revealFile?.({ path: target.path });
        },
      },
      {
        label: 'Copy Path',
        run: () => copyTextToClipboard(target.path),
      },
      {
        label: 'Copy Relative Path',
        run: () => copyTextToClipboard(relativeTreePath(target.path)),
      },
      { separator: true },
      {
        label: 'Duplicate',
        run: () => duplicateTreeFile(target.path),
      },
      {
        label: 'Rename',
        shortcut: 'F2',
        run: () => startRenameTreeItem(target.path),
      },
      {
        label: 'Delete',
        run: () => deleteTreeEntry(target.path, false),
      },
    );
    if (currentFolderPath !== null) {
      entries.push(
        { separator: true },
        {
          label: 'Close Folder',
          run: () => closeFolder(),
        },
      );
    }
  } else {
    entries.push(
      {
        label: 'New File...',
        run: () => createNewFile(target.path),
      },
      {
        label: 'New Folder...',
        run: () => createNewFolder(target.path),
      },
      { separator: true },
      {
        label: revealLabel,
        run: async () => {
          await api?.revealFile?.({ path: target.path });
        },
      },
      {
        label: 'Copy Path',
        run: () => copyTextToClipboard(target.path),
      },
      {
        label: 'Copy Relative Path',
        run: () => copyTextToClipboard(relativeTreePath(target.path)),
      },
    );
    if (target.kind === 'dir') {
      if (__ENABLE_MANUSCRIPT_COMPILE__) {
        entries.push(
          { separator: true },
          {
            label: 'Compile Folder as Book…',
            run: () => window.chromeUI?.openCompileModal?.({ folderPath: target.path }),
          },
        );
      }
      entries.push(
        { separator: true },
        {
          label: 'Rename',
          shortcut: 'F2',
          run: () => startRenameTreeItem(target.path),
        },
        {
          label: 'Delete',
          run: () => deleteTreeEntry(target.path, true),
        },
      );
      if (currentFolderPath !== null) {
        entries.push(
          { separator: true },
          {
            label: 'Close Folder',
            run: () => closeFolder(),
          },
        );
      }
    } else {
      if (__ENABLE_MANUSCRIPT_COMPILE__) {
        entries.push(
          { separator: true },
          {
            label: 'Compile Folder as Book…',
            run: () => window.chromeUI?.openCompileModal?.({ folderPath: target.path }),
          },
        );
      }
      entries.push(
        { separator: true },
        {
          label: 'Refresh',
          run: () => refreshFolder(),
        },
        {
          label: 'Close Folder',
          run: () => closeFolder(),
        },
      );
    }
  }

  for (const entry of entries) {
    if (entry.separator === true) {
      const sep = document.createElement('div');
      sep.className = 'markedit-chrome-context-separator';
      menu.appendChild(sep);
      continue;
    }
    const enabled = entry.enabled !== false;
    const row = document.createElement('div');
    row.className = `markedit-chrome-context-item${enabled ? '' : ' markedit-chrome-disabled'}`;
    const labelEl = document.createElement('span');
    labelEl.className = 'markedit-chrome-context-label';
    labelEl.textContent = t(entry.label);
    row.appendChild(labelEl);
    if (entry.shortcut !== undefined) {
      const sc = document.createElement('span');
      sc.className = 'markedit-chrome-context-shortcut';
      sc.textContent = entry.shortcut;
      row.appendChild(sc);
    }
    if (enabled) {
      row.addEventListener('click', event => {
        event.stopPropagation();
        closeFileTreeContextMenu();
        void entry.run();
      });
    }
    menu.appendChild(row);
  }

  const onEscape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      closeFileTreeContextMenu();
      document.removeEventListener('keydown', onEscape, true);
    }
  };
  document.addEventListener('keydown', onEscape, true);

  backdrop.addEventListener('mousedown', event => {
    if (event.target === backdrop) {
      closeFileTreeContextMenu();
      document.removeEventListener('keydown', onEscape, true);
    }
  });
  backdrop.addEventListener('contextmenu', event => {
    event.preventDefault();
    closeFileTreeContextMenu();
    document.removeEventListener('keydown', onEscape, true);
  });

  (document.querySelector('.markedit-chrome-root') ?? document.body).appendChild(backdrop);

  const rect = menu.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    const pad = 8;
    menu.style.left = `${Math.max(pad, Math.min(x, window.innerWidth - rect.width - pad))}px`;
    menu.style.top = `${Math.max(pad, Math.min(y, window.innerHeight - rect.height - pad))}px`;
  }
}

function normalizeGitMatchPath(targetPath: string): string {
  return targetPath
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .normalize('NFC')
    .toLowerCase();
}

function joinNormalizedGitPath(folder: string, relPath: string): string {
  const cleanFolder = folder.replace(/\\/g, '/').replace(/\/+$/, '').normalize('NFC');
  const cleanRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '').normalize('NFC');
  return `${cleanFolder}/${cleanRel}`.toLowerCase();
}

function clearGitExplorerIndicators(): void {
  currentGitFileStatuses.clear();
  currentGitModifiedDirs.clear();
  applyGitIndicatorsToFileTree();
}

function classifyExplorerGitChange(change: GitChange, isUnpushed: boolean, alsoAhead: boolean): ExplorerGitIndicator {
  if (change.conflicted === true) {
    return { symbol: '!', cssClass: 'C', tooltip: t('Merge conflict') };
  }
  if (change.untracked) {
    return { symbol: 'A', cssClass: 'A', tooltip: t('New local file (untracked)') };
  }
  const wt = change.worktree_status.toUpperCase();
  const idx = change.index_status.toUpperCase();
  const raw = wt !== '.' ? wt : idx;
  if (raw === 'A' || raw === '?' || raw === 'U' || raw === 'C') {
    return {
      symbol: 'A',
      cssClass: 'A',
      tooltip: isUnpushed
        ? t('Added locally (not pushed to remote)')
        : alsoAhead
          ? t('Added locally (uncommitted & ahead of remote)')
          : t('Added locally (uncommitted)'),
    };
  }
  if (raw === 'D') {
    return {
      symbol: 'D',
      cssClass: 'D',
      tooltip: isUnpushed ? t('Deleted locally (not pushed to remote)') : t('Deleted locally (uncommitted)'),
    };
  }
  return {
    symbol: 'M',
    cssClass: 'M',
    tooltip: isUnpushed
      ? t('Modified locally (not pushed to remote)')
      : alsoAhead
        ? t('Modified locally (uncommitted & ahead of remote)')
        : t('Modified locally (uncommitted)'),
  };
}

function updateGitExplorerIndicators(folder: string | null, status: GitStatus | null): void {
  currentGitFileStatuses.clear();
  currentGitModifiedDirs.clear();

  if (
    folder === null
    || currentFolderPath === null
    || normalizeGitMatchPath(folder) !== normalizeGitMatchPath(currentFolderPath)
    || status?.is_repo !== true
  ) {
    applyGitIndicatorsToFileTree();
    return;
  }

  const markParentDirs = (relPath: string): void => {
    const parts = relPath.replace(/\\/g, '/').replace(/^\/+/, '').split('/').filter(Boolean);
    for (let i = 0; i < parts.length - 1; i += 1) {
      currentGitModifiedDirs.add(joinNormalizedGitPath(folder, parts.slice(0, i + 1).join('/')));
    }
  };

  for (const unpushed of status.unpushed_changes ?? []) {
    if (unpushed.path.trim().length === 0) continue;
    const key = joinNormalizedGitPath(folder, unpushed.path);
    currentGitFileStatuses.set(key, classifyExplorerGitChange(unpushed, true, false));
    markParentDirs(unpushed.path);
  }

  for (const change of status.changes) {
    if (change.path.trim().length === 0) continue;
    const key = joinNormalizedGitPath(folder, change.path);
    const alsoAhead = currentGitFileStatuses.has(key);
    currentGitFileStatuses.set(key, classifyExplorerGitChange(change, false, alsoAhead));
    markParentDirs(change.path);
  }

  applyGitIndicatorsToFileTree();
}

function applyGitIndicatorToDirElement(el: HTMLElement, dirPath: string): void {
  const existingDot = el.querySelector<HTMLElement>('.markedit-filetree-git-dot');
  const hasModifiedChild = currentGitModifiedDirs.has(normalizeGitMatchPath(dirPath));
  el.classList.toggle('has-git-changes', hasModifiedChild);
  if (!hasModifiedChild) {
    existingDot?.remove();
    return;
  }
  if (existingDot === null) {
    const dot = document.createElement('span');
    dot.className = 'markedit-filetree-git-dot';
    dot.title = 'Contains local Git modifications';
    dot.setAttribute('aria-hidden', 'true');
    el.appendChild(dot);
  }
}

function applyGitIndicatorToFileElement(el: HTMLElement, filePath: string, supported: boolean): void {
  const existingBadge = el.querySelector<HTMLElement>('.markedit-filetree-git-badge');
  existingBadge?.remove();
  el.classList.remove('is-git-A', 'is-git-M', 'is-git-D', 'is-git-C');
  delete el.dataset.gitStatus;

  const info = currentGitFileStatuses.get(normalizeGitMatchPath(filePath));
  const baseTitle = supported ? filePath : `${filePath} (Unsupported file type)`;
  if (info === undefined) {
    el.title = baseTitle;
    return;
  }

  el.classList.add(`is-git-${info.cssClass}`);
  el.dataset.gitStatus = info.symbol;
  el.title = `${baseTitle} — ${info.tooltip}`;

  const badge = document.createElement('span');
  badge.className = `markedit-filetree-git-badge is-git-${info.cssClass}`;
  badge.textContent = info.symbol;
  badge.setAttribute('aria-label', info.tooltip);
  el.appendChild(badge);
}

function applyGitIndicatorsToFileTree(): void {
  const tree = document.querySelector('.markedit-filetree');
  if (tree === null) {
    return;
  }
  tree.querySelectorAll<HTMLElement>('.markedit-filetree-file').forEach(el => {
    const filePath = el.dataset.path;
    if (typeof filePath === 'string' && filePath.length > 0) {
      applyGitIndicatorToFileElement(el, filePath, !el.classList.contains('is-unsupported'));
    }
  });
  tree.querySelectorAll<HTMLElement>('.markedit-filetree-dir').forEach(el => {
    const dirPath = el.dataset.path;
    if (typeof dirPath === 'string' && dirPath.length > 0) {
      applyGitIndicatorToDirElement(el, dirPath);
    }
  });
}

async function syncGitWorkspaceOnOpen(folder: string, openSeq: number): Promise<void> {
  const inv = invoke();
  if (inv === undefined) {
    return;
  }

  const refreshMountedOrStatusBar = (externalStatus?: GitStatus | null) => {
    if (currentFolderPath !== folder || openSeq !== openFolderSeq) {
      return;
    }
    const gitPane = tabPanes.get('git');
    const gitRefresh = (gitPane as unknown as { __refreshGit?: () => void } | undefined)?.__refreshGit;
    if (typeof gitRefresh === 'function') {
      gitRefresh();
    } else if (externalStatus !== undefined) {
      publishExternalGitStatus(folder, externalStatus);
    } else {
      void refreshGitStatusBar();
    }
  };

  try {
    const hasUnsavedEdits = isOpenDocumentDirtyInsideFolder(folder);
    const raw = await inv('git_auto_pull_on_open', { folder, hasUnsavedEdits });
    if (currentFolderPath !== folder || openSeq !== openFolderSeq) {
      return;
    }
    if (typeof raw === 'object' && raw !== null && 'isRepo' in raw) {
      const outcome = raw as GitAutoPullOutcome;
      if (!outcome.isRepo) {
        publishExternalGitStatus(folder, null);
        return;
      }
      if (outcome.pulled) {
        await reloadOpenDocumentIfInsideRepo(inv, folder);
        if (currentFolderPath !== folder || openSeq !== openFolderSeq) {
          return;
        }
        await refreshFolder({ onlyIfChanged: true });
        if (currentFolderPath !== folder || openSeq !== openFolderSeq) {
          return;
        }
        notifyGitStateChanged();
      }
      refreshMountedOrStatusBar(outcome.status ?? undefined);
      return;
    }
  } catch {
    // Fall back to local status check if host does not implement auto-pull.
  }

  refreshMountedOrStatusBar();
}

function renderFolderTree(rootNode: FolderNode, container: HTMLElement): void {
  container.innerHTML = '';

  const treeRoot = document.createElement('div');
  treeRoot.className = 'markedit-filetree';

  // Section Header: Root folder name (VS Code style)
  const rootHeader = document.createElement('div');
  rootHeader.className = 'markedit-filetree-root-header';

  const rootChevron = document.createElement('span');
  rootChevron.className = 'markedit-filetree-arrow';
  // Root folder is always expanded (Windows path matching can otherwise leave it collapsed).
  if (!expandedPaths.has(rootNode.path)) {
    expandedPaths.add(rootNode.path);
  }
  rootChevron.innerHTML = ICONS.chevronDown;

  const rootIcon = document.createElement('span');
  rootIcon.className = 'markedit-filetree-icon';
  rootIcon.innerHTML = ICONS.folderOpen;

  const rootLabel = document.createElement('span');
  rootLabel.className = 'markedit-filetree-label root-name';
  rootLabel.textContent = rootNode.name.toUpperCase();

  rootHeader.append(rootChevron, rootIcon, rootLabel);

  const rootChildrenContainer = document.createElement('div');
  rootChildrenContainer.className = 'markedit-filetree-children-container';
  rootChildrenContainer.style.display = 'block';

  rootHeader.addEventListener('click', () => {
    const nextExpanded = !expandedPaths.has(rootNode.path);
    if (nextExpanded) {
      expandedPaths.add(rootNode.path);
    } else {
      expandedPaths.delete(rootNode.path);
    }
    rootChevron.innerHTML = nextExpanded ? ICONS.chevronDown : ICONS.chevronRight;
    rootIcon.innerHTML = nextExpanded ? ICONS.folderOpen : ICONS.folderClosed;
    rootChildrenContainer.style.display = nextExpanded ? 'block' : 'none';
  });

  rootHeader.addEventListener('contextmenu', event => {
    event.preventDefault();
    event.stopPropagation();
    showFileTreeContextMenu(event.clientX, event.clientY, { kind: 'root', path: rootNode.path }, rootHeader);
  });

  treeRoot.addEventListener('contextmenu', event => {
    if (event.target === treeRoot || event.target === rootChildrenContainer) {
      event.preventDefault();
      event.stopPropagation();
      showFileTreeContextMenu(event.clientX, event.clientY, { kind: 'root', path: rootNode.path });
    }
  });

  treeRoot.append(rootHeader, rootChildrenContainer);

  // Render children sorted: directories first (alphabetical), then files (alphabetical)
  renderNodeChildren(rootNode.children, rootChildrenContainer, 1);

  container.appendChild(treeRoot);
  lastTreeSignature = computeFolderTreeSignature(rootNode);

  // Update header action buttons (e.g. collapse all, refresh)
  const tabDef = tabRegistry.get('files');
  if (tabDef !== undefined) {
    updateHeaderActions(tabDef);
  }
}

function renderNodeChildren(children: FolderNode[], parentEl: HTMLElement, depth: number): void {
  const sorted = [...children].sort((a, b) => {
    if (a.is_dir !== b.is_dir) {
      return a.is_dir ? -1 : 1;
    }
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
  });

  for (const item of sorted) {
    if (item.is_dir) {
      renderDirectoryNode(item, parentEl, depth);
    } else {
      renderFileNode(item, parentEl, depth);
    }
  }
}

function renderDirectoryNode(node: FolderNode, parentEl: HTMLElement, depth: number): void {
  const isExpanded = expandedPaths.has(node.path);

  const dirItem = document.createElement('div');
  dirItem.className = `markedit-filetree-item markedit-filetree-dir${isExpanded ? ' is-expanded' : ''}`;
  dirItem.dataset.path = node.path;
  dirItem.style.paddingLeft = `${depth * 14}px`;

  dirItem.addEventListener('contextmenu', event => {
    event.preventDefault();
    event.stopPropagation();
    showFileTreeContextMenu(event.clientX, event.clientY, { kind: 'dir', path: node.path }, dirItem);
  });

  const arrow = document.createElement('span');
  arrow.className = 'markedit-filetree-arrow';
  arrow.innerHTML = isExpanded ? ICONS.chevronDown : ICONS.chevronRight;

  const icon = document.createElement('span');
  icon.className = 'markedit-filetree-icon';
  icon.innerHTML = isExpanded ? ICONS.folderOpen : ICONS.folderClosed;

  const label = document.createElement('span');
  label.className = 'markedit-filetree-label';
  label.textContent = node.name;

  dirItem.append(arrow, icon, label);
  applyGitIndicatorToDirElement(dirItem, node.path);
  parentEl.appendChild(dirItem);

  const childrenContainer = document.createElement('div');
  childrenContainer.className = 'markedit-filetree-children';
  childrenContainer.style.display = isExpanded ? 'block' : 'none';
  parentEl.appendChild(childrenContainer);

  dirItem.addEventListener('click', async (e) => {
    e.stopPropagation();
    const nextState = !expandedPaths.has(node.path);
    if (nextState) {
      expandedPaths.add(node.path);
    } else {
      expandedPaths.delete(node.path);
    }
    syncWorkspaceWatcher();
    arrow.innerHTML = nextState ? ICONS.chevronDown : ICONS.chevronRight;
    icon.innerHTML = nextState ? ICONS.folderOpen : ICONS.folderClosed;
    dirItem.classList.toggle('is-expanded', nextState);
    childrenContainer.style.display = nextState ? 'block' : 'none';

    // Children are not part of the initial tree: fetch a directory only when it opens.
    if (nextState && node.loaded !== true && node.children.length === 0) {
      node.loaded = true;
      const inv = invoke();
      if (inv !== undefined) {
        try {
          const children = await inv('list_folder_children', { folder: node.path });
          node.children = children as FolderNode[];
          childrenContainer.innerHTML = '';
          renderNodeChildren(node.children, childrenContainer, depth + 1);
        } catch (error) {
          node.loaded = false;
          console.error('[MarkEdit] Failed to list folder children:', error);
        }
      }
    }
  });

  renderNodeChildren(node.children, childrenContainer, depth + 1);
}

function syncActiveFileInTree(activePath: string | null): void {
  const tree = document.querySelector('.markedit-filetree');
  if (tree === null) {
    return;
  }
  const lowerActive = activePath?.toLowerCase() ?? null;
  tree.querySelectorAll<HTMLElement>('.markedit-filetree-file').forEach(el => {
    const nodePath = el.dataset.path?.toLowerCase() ?? '';
    const isActive = !el.classList.contains('is-unsupported')
      && lowerActive !== null
      && (lowerActive === nodePath || (nodePath.length > 0 && lowerActive.endsWith(nodePath)));
    el.classList.toggle('is-active', isActive);
  });
}

let pathChangeSubscribed = false;

function renderFileNode(node: FolderNode, parentEl: HTMLElement, depth: number): void {
  const isPdf = isPdfFilePath(node.path);
  const isImage = isImageFilePath(node.path);
  const supported = isSupportedDocumentPath(node.path) || isPdf || isImage;
  const currentPath = getDocumentPath();
  const isActive = supported && currentPath !== null && (currentPath.toLowerCase() === node.path.toLowerCase() || currentPath.toLowerCase().endsWith(node.path.toLowerCase()));

  const fileItem = document.createElement('div');
  fileItem.className = `markedit-filetree-item markedit-filetree-file${isActive ? ' is-active' : ''}${supported ? '' : ' is-unsupported'}`;
  fileItem.dataset.path = node.path;
  fileItem.style.paddingLeft = `${depth * 14 + 12}px`;
  fileItem.title = supported ? node.path : tf('{path} (Unsupported file type)', { path: node.path });
  if (!supported) {
    fileItem.setAttribute('aria-disabled', 'true');
  }

  const icon = document.createElement('span');
  icon.className = 'markedit-filetree-icon';
  icon.innerHTML = getFileIconSvg(node.name);

  const label = document.createElement('span');
  label.className = 'markedit-filetree-label';
  label.textContent = node.name;

  fileItem.append(icon, label);
  applyGitIndicatorToFileElement(fileItem, node.path, supported);
  parentEl.appendChild(fileItem);

  fileItem.addEventListener('contextmenu', event => {
    event.preventDefault();
    event.stopPropagation();
    showFileTreeContextMenu(event.clientX, event.clientY, { kind: 'file', path: node.path, supported }, fileItem);
  });

  if (!supported) {
    return;
  }

  if (!pathChangeSubscribed) {
    pathChangeSubscribed = true;
    onDocumentPathChange(syncActiveFileInTree);
  }

  fileItem.addEventListener('click', () => {
    const reqSeq = ++openFileSeq;
    if (isPdf) {
      void (async () => {
        try {
          await openPdfInTab({ filePath: node.path });
          if (reqSeq !== openFileSeq) {
            return;
          }
          syncActiveFileInTree(getDocumentPath());
          if ((window as unknown as { __SUPERMARK_IPHONE__?: boolean }).__SUPERMARK_IPHONE__ === true) {
            setSidebarVisible(false);
          }
        } catch (err) {
          console.error('[MarkEdit] Failed to open PDF:', err);
          if (reqSeq === openFileSeq) {
            syncActiveFileInTree(getDocumentPath());
          }
        }
      })();
      return;
    }
    if (isImage) {
      void (async () => {
        try {
          await openImageInTab({ filePath: node.path });
          if (reqSeq !== openFileSeq) {
            return;
          }
          syncActiveFileInTree(getDocumentPath());
          if ((window as unknown as { __SUPERMARK_IPHONE__?: boolean }).__SUPERMARK_IPHONE__ === true) {
            setSidebarVisible(false);
          }
        } catch (err) {
          console.error('[MarkEdit] Failed to open image:', err);
          if (reqSeq === openFileSeq) {
            syncActiveFileInTree(getDocumentPath());
          }
        }
      })();
      return;
    }
    const inv = invoke();
    if (inv !== undefined) {
      void (async () => {
        try {
          await inv('open_document', { path: node.path });
          if (reqSeq !== openFileSeq) {
            return;
          }
          syncActiveFileInTree(getDocumentPath());
          if ((window as unknown as { __SUPERMARK_IPHONE__?: boolean }).__SUPERMARK_IPHONE__ === true) {
            setSidebarVisible(false);
          }
        } catch (err) {
          console.error('[MarkEdit] Failed to open document:', err);
          if (reqSeq === openFileSeq) {
            syncActiveFileInTree(getDocumentPath());
          }
        }
      })();
    }
  });
}

function getFileIconSvg(filename: string): string {
  const lower = filename.toLowerCase();
  if (isPdfFilePath(filename)) {
    return ICONS.filePdf;
  }
  if (isImageFilePath(filename)) {
    return ICONS.fileImage;
  }
  if (lower.endsWith('.md') || lower.endsWith('.markdown') || lower.endsWith('.mdown') || lower.endsWith('.mkd')) {
    return ICONS.fileMarkdown;
  }
  return ICONS.fileDefault;
}

// -----------------------------------------------------------------------------
// Outline View Implementation
// -----------------------------------------------------------------------------

function getEditorContentText(): string {
  const core = (window as unknown as { webModules?: { core?: { getEditorText?: () => string } } }).webModules?.core;
  if (typeof core?.getEditorText === 'function') {
    return core.getEditorText();
  }
  const view = (window as unknown as { editor?: { state?: { doc?: { toString?: () => string } } } }).editor;
  if (typeof view?.state?.doc?.toString === 'function') {
    return view.state.doc.toString();
  }
  return '';
}

export function refreshOutline(): void {
  const pane = getOrCreatePane('outline');
  renderOutline(pane);
}

function navigateToOutlineHeading(h: OutlineHeading): void {
  const mode = getMarkdownPreviewMode();

  if (mode === 'preview') {
    const view = (window as unknown as {
      editor?: {
        state?: { doc: { lines: number; line: (n: number) => { from: number } } };
        dispatch?: (spec: unknown) => void;
      };
    }).editor;
    if (view?.state !== undefined && typeof view.dispatch === 'function') {
      const lineNo = Math.max(1, Math.min(h.line + 1, view.state.doc.lines));
      const pos = view.state.doc.line(lineNo).from;
      view.dispatch({ selection: { anchor: pos } });
    }
    scrollPreviewToLine(h.line, 'start');
    if ((window as unknown as { __SUPERMARK_IPHONE__?: boolean }).__SUPERMARK_IPHONE__ === true) {
      setSidebarVisible(false);
    }
    return;
  }

  const scrolledEditor = scrollEditorToLine(h.line, 'start', { select: true, focus: true });
  if (!scrolledEditor) {
    const view = (window as unknown as { editor?: { dispatch?: (spec: unknown) => void; focus?: () => void } }).editor;
    if (view !== undefined && typeof view.dispatch === 'function') {
      view.dispatch({ selection: { anchor: h.from }, effects: EditorView.scrollIntoView(h.from, { y: 'start' }) });
      view.focus?.();
    }
  }

  if (mode === 'split') {
    scrollPreviewToLine(h.line, 'start');
  }
  if ((window as unknown as { __SUPERMARK_IPHONE__?: boolean }).__SUPERMARK_IPHONE__ === true) {
    setSidebarVisible(false);
  }
}

function applyOutlineEdit(
  edit: OutlineDocEdit | null,
  options: { startRename?: boolean; navigate?: boolean } = {},
): void {
  if (edit === null) return;
  const view = (window as unknown as {
    editor?: {
      dispatch?: (spec: unknown) => void;
      focus?: () => void;
    };
  }).editor;
  if (view === undefined || typeof view.dispatch !== 'function') {
    return;
  }

  view.dispatch({
    changes: { from: edit.from, to: edit.to, insert: edit.insert },
  });

  selectedOutlineIndex = edit.targetHeadingIndex >= 0 ? edit.targetHeadingIndex : null;
  if (options.startRename === true && selectedOutlineIndex !== null) {
    pendingInlineRenameIndex = selectedOutlineIndex;
  }
  refreshOutline();

  if (options.navigate !== false && options.startRename !== true && selectedOutlineIndex !== null) {
    const nextHeadings = parseOutlineHeadings(getEditorContentText());
    const target = nextHeadings[selectedOutlineIndex] as OutlineHeading | undefined;
    if (target !== undefined) {
      navigateToOutlineHeading(target);
    }
  }
}

function startInlineOutlineRename(item: HTMLElement, heading: OutlineHeading): void {
  if (item.querySelector('.markedit-outline-inline-input') !== null) {
    return;
  }
  const label = item.querySelector<HTMLElement>('.markedit-outline-label');
  if (label === null) return;

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'markedit-outline-inline-input';
  input.value = heading.text;
  input.setAttribute('aria-label', 'Rename heading');
  item.draggable = false;

  let finished = false;
  const commit = () => {
    if (finished) return;
    finished = true;
    const nextTitle = input.value;
    item.draggable = true;
    const edit = renameOutlineHeading(getEditorContentText(), heading.index, nextTitle);
    if (edit !== null) {
      applyOutlineEdit(edit, { navigate: false });
    } else {
      refreshOutline();
    }
  };
  const cancel = () => {
    if (finished) return;
    finished = true;
    item.draggable = true;
    refreshOutline();
  };

  input.addEventListener('click', (e) => e.stopPropagation());
  input.addEventListener('dblclick', (e) => e.stopPropagation());
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    }
  });
  input.addEventListener('blur', () => {
    commit();
  });

  label.replaceWith(input);
  input.focus();
  input.select();
}

function syncOutlineToolbarState(toolbar: HTMLElement, headings: OutlineHeading[]): void {
  const idx = selectedOutlineIndex !== null && selectedOutlineIndex < headings.length
    ? selectedOutlineIndex
    : null;
  const selected = idx !== null ? headings[idx] : undefined;

  const setDisabled = (action: string, disabled: boolean) => {
    const btn = toolbar.querySelector<HTMLButtonElement>(`[data-outline-action="${action}"]`);
    if (btn !== null) {
      btn.disabled = disabled;
    }
  };

  setDisabled('rename', selected === undefined);
  setDisabled('promote', selected === undefined || selected.level <= 1);
  setDisabled('demote', selected === undefined || selected.level >= 6);
  setDisabled('move-up', idx === null || !canMoveOutlineSection(headings, idx, 'up'));
  setDisabled('move-down', idx === null || !canMoveOutlineSection(headings, idx, 'down'));
  setDisabled('delete', selected === undefined);
}

function renderOutline(container: HTMLElement): void {
  container.innerHTML = '';

  if (!isMarkdownFilePath(getDocumentPath())) {
    const empty = document.createElement('div');
    empty.className = 'markedit-sidebar-empty';
    empty.textContent = t('No headings found in document');
    container.appendChild(empty);
    return;
  }

  const text = getEditorContentText();
  const headings = parseOutlineHeadings(text);

  if (selectedOutlineIndex !== null && selectedOutlineIndex >= headings.length) {
    selectedOutlineIndex = headings.length > 0 ? headings.length - 1 : null;
  }

  const toolbar = document.createElement('div');
  toolbar.className = 'markedit-outline-toolbar';
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', t('Outline editing actions'));

  const toolDefs: { action: string; label: string; title: string; onClick: (e: MouseEvent) => void }[] = [
    {
      action: 'add',
      label: '+',
      title: t('Add Heading'),
      onClick: () => {
        const edit = addOutlineHeading(getEditorContentText(), selectedOutlineIndex);
        applyOutlineEdit(edit, { startRename: true, navigate: true });
      },
    },
    {
      action: 'rename',
      label: '✎',
      title: t('Rename Heading (F2 / Double-click)'),
      onClick: () => {
        if (selectedOutlineIndex === null) return;
        const targetEl = container.querySelector<HTMLElement>(`.markedit-outline-item[data-outline-index="${selectedOutlineIndex}"]`);
        const currentHeadings = parseOutlineHeadings(getEditorContentText());
        const targetHeading = currentHeadings[selectedOutlineIndex] as OutlineHeading | undefined;
        if (targetEl !== null && targetHeading !== undefined) {
          startInlineOutlineRename(targetEl, targetHeading);
        }
      },
    },
    {
      action: 'promote',
      label: '←',
      title: t('Promote Level (Shift+Click for subtree)'),
      onClick: (e) => {
        if (selectedOutlineIndex === null) return;
        const edit = changeOutlineHeadingLevel(getEditorContentText(), selectedOutlineIndex, -1, e.shiftKey);
        applyOutlineEdit(edit, { navigate: false });
      },
    },
    {
      action: 'demote',
      label: '→',
      title: t('Demote Level (Shift+Click for subtree)'),
      onClick: (e) => {
        if (selectedOutlineIndex === null) return;
        const edit = changeOutlineHeadingLevel(getEditorContentText(), selectedOutlineIndex, 1, e.shiftKey);
        applyOutlineEdit(edit, { navigate: false });
      },
    },
    {
      action: 'move-up',
      label: '↑',
      title: t('Move Section Up (Alt+Up)'),
      onClick: () => {
        if (selectedOutlineIndex === null) return;
        const edit = moveOutlineSection(getEditorContentText(), selectedOutlineIndex, 'up');
        applyOutlineEdit(edit, { navigate: true });
      },
    },
    {
      action: 'move-down',
      label: '↓',
      title: t('Move Section Down (Alt+Down)'),
      onClick: () => {
        if (selectedOutlineIndex === null) return;
        const edit = moveOutlineSection(getEditorContentText(), selectedOutlineIndex, 'down');
        applyOutlineEdit(edit, { navigate: true });
      },
    },
    {
      action: 'delete',
      label: '🗑',
      title: t('Remove Heading Line (Undoable)'),
      onClick: () => {
        if (selectedOutlineIndex === null) return;
        const edit = deleteOutlineHeading(getEditorContentText(), selectedOutlineIndex);
        applyOutlineEdit(edit, { navigate: false });
      },
    },
  ];

  for (const def of toolDefs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'markedit-outline-tool-btn';
    btn.dataset.outlineAction = def.action;
    btn.textContent = def.label;
    btn.title = def.title;
    btn.setAttribute('aria-label', def.title);
    btn.addEventListener('click', def.onClick);
    toolbar.appendChild(btn);
  }

  container.appendChild(toolbar);
  syncOutlineToolbarState(toolbar, headings);

  if (headings.length === 0) {
    const emptyWrap = document.createElement('div');
    emptyWrap.className = 'markedit-outline-empty-wrap';
    const empty = document.createElement('div');
    empty.className = 'markedit-sidebar-empty';
    empty.textContent = t('No headings found in document');
    const addEmptyBtn = document.createElement('button');
    addEmptyBtn.type = 'button';
    addEmptyBtn.className = 'markedit-sidebar-action-btn secondary markedit-outline-add-empty-btn';
    addEmptyBtn.textContent = t('+ Add Heading');
    addEmptyBtn.addEventListener('click', () => {
      const edit = addOutlineHeading(getEditorContentText(), null);
      applyOutlineEdit(edit, { startRename: true, navigate: true });
    });
    emptyWrap.append(empty, addEmptyBtn);
    container.appendChild(emptyWrap);
    return;
  }

  const list = document.createElement('div');
  list.className = 'markedit-outline-list';

  let itemToAutoRename: { el: HTMLElement; heading: OutlineHeading } | null = null;

  for (const h of headings) {
    const item = document.createElement('div');
    item.className = `markedit-outline-item markedit-outline-h${h.level}`;
    if (h.index === selectedOutlineIndex) {
      item.classList.add('is-selected');
    }
    item.style.paddingLeft = `${(h.level - 1) * 14 + 10}px`;
    item.title = `${h.text} (Click to jump, Double-click to rename, Drag to reorder)`;
    item.tabIndex = 0;
    item.draggable = true;
    item.dataset.outlineIndex = String(h.index);

    const badge = document.createElement('span');
    badge.className = 'markedit-outline-badge';
    badge.textContent = `H${h.level}`;

    const label = document.createElement('span');
    label.className = 'markedit-outline-label';
    label.textContent = h.text;

    item.append(badge, label);

    item.addEventListener('click', () => {
      selectedOutlineIndex = h.index;
      list.querySelectorAll('.markedit-outline-item.is-selected').forEach(el => el.classList.remove('is-selected'));
      item.classList.add('is-selected');
      syncOutlineToolbarState(toolbar, headings);
      navigateToOutlineHeading(h);
    });

    item.addEventListener('dblclick', (e) => {
      e.preventDefault();
      e.stopPropagation();
      selectedOutlineIndex = h.index;
      startInlineOutlineRename(item, h);
    });

    item.addEventListener('keydown', (e) => {
      if (e.target !== item) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        selectedOutlineIndex = h.index;
        navigateToOutlineHeading(h);
      } else if (e.key === 'F2') {
        e.preventDefault();
        selectedOutlineIndex = h.index;
        startInlineOutlineRename(item, h);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        const edit = changeOutlineHeadingLevel(getEditorContentText(), h.index, e.shiftKey ? -1 : 1, false);
        applyOutlineEdit(edit, { navigate: false });
      } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        const edit = moveOutlineSection(getEditorContentText(), h.index, e.key === 'ArrowUp' ? 'up' : 'down');
        applyOutlineEdit(edit, { navigate: true });
      }
    });

    item.addEventListener('dragstart', (e) => {
      draggedOutlineIndex = h.index;
      item.classList.add('is-dragging');
      if (e.dataTransfer !== null) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(h.index));
      }
    });

    item.addEventListener('dragover', (e) => {
      if (draggedOutlineIndex === null || draggedOutlineIndex === h.index) {
        return;
      }
      e.preventDefault();
      const rect = item.getBoundingClientRect();
      const isAfter = e.clientY >= rect.top + rect.height / 2;
      item.classList.toggle('is-drop-before', !isAfter);
      item.classList.toggle('is-drop-after', isAfter);
      if (e.dataTransfer !== null) {
        e.dataTransfer.dropEffect = 'move';
      }
    });

    item.addEventListener('dragleave', () => {
      item.classList.remove('is-drop-before', 'is-drop-after');
    });

    item.addEventListener('drop', (e) => {
      e.preventDefault();
      const rect = item.getBoundingClientRect();
      const position: 'before' | 'after' = e.clientY >= rect.top + rect.height / 2 ? 'after' : 'before';
      const sourceIdx = draggedOutlineIndex;
      draggedOutlineIndex = null;
      item.classList.remove('is-drop-before', 'is-drop-after');
      if (sourceIdx === null || sourceIdx === h.index) {
        return;
      }
      const edit = reorderOutlineSection(getEditorContentText(), sourceIdx, h.index, position);
      applyOutlineEdit(edit, { navigate: true });
    });

    item.addEventListener('dragend', () => {
      draggedOutlineIndex = null;
      list.querySelectorAll('.is-dragging, .is-drop-before, .is-drop-after').forEach((el) => {
        el.classList.remove('is-dragging', 'is-drop-before', 'is-drop-after');
      });
    });

    if (pendingInlineRenameIndex === h.index) {
      itemToAutoRename = { el: item, heading: h };
    }

    list.appendChild(item);
  }

  container.appendChild(list);

  if (itemToAutoRename !== null) {
    pendingInlineRenameIndex = null;
    startInlineOutlineRename(itemToAutoRename.el, itemToAutoRename.heading);
  }
}

// -----------------------------------------------------------------------------
// Keyboard Shortcuts & Global Event Listeners
// -----------------------------------------------------------------------------

function setupKeyboardShortcuts(): void {
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    const mod = e.metaKey || e.ctrlKey;
    if (!mod) {
      return;
    }

    // Ctrl+B or Cmd+B: Toggle Sidebar (VS Code standard)
    // Ctrl+Shift+B or Cmd+Shift+B: Toggle Sidebar (Tauri accelerator)
    if (e.key === 'b' || e.key === 'B') {
      toggleSidebar();
      e.preventDefault();
      return;
    }

    // Ctrl+Shift+E or Cmd+Shift+E: Show Explorer (VS Code standard)
    if (e.shiftKey && (e.key === 'e' || e.key === 'E')) {
      setActiveTab('files');
      setSidebarVisible(true);
      e.preventDefault();
      return;
    }
  }, true);
}

function setupEditorChangeObserver(): void {
  window.addEventListener('markedit-editor-reset', () => {
    selectedOutlineIndex = null;
    if (isSidebarVisible() && activeTabId === 'outline') {
      refreshOutline();
    }
  });

  window.addEventListener('markedit-selection-change', () => {
    if (!isSidebarVisible() || activeTabId !== 'outline') {
      return;
    }
    const outlinePane = tabPanes.get('outline');
    if (outlinePane !== undefined && outlinePane.querySelector('.markedit-outline-inline-input') !== null) {
      return;
    }
    if (outlineSyncTimer !== null) {
      clearTimeout(outlineSyncTimer);
    }
    outlineSyncTimer = setTimeout(() => {
      outlineSyncTimer = null;
      if (!isSidebarVisible() || activeTabId !== 'outline') return;
      const pane = tabPanes.get('outline');
      if (pane !== undefined && pane.querySelector('.markedit-outline-inline-input') !== null) {
        return;
      }
      const editor = (window as unknown as {
        editor?: {
          state?: {
            selection?: { main?: { head?: number } };
            doc?: { lineAt: (pos: number) => { number: number } };
          };
        };
      }).editor;
      const editorHead = editor?.state?.selection?.main?.head;
      const doc = editor?.state?.doc;
      if (typeof editorHead === 'number' && doc !== undefined) {
        const cursorLine = doc.lineAt(editorHead).number - 1;
        const headings = parseOutlineHeadings(getEditorContentText());
        let activeIdx: number | null = null;
        for (const h of headings) {
          if (cursorLine >= h.line) {
            activeIdx = h.index;
          } else {
            break;
          }
        }
        selectedOutlineIndex = activeIdx;
      }
      refreshOutline();
    }, 180);
  });

  // Track document path changes to highlight open file in tree
  window.addEventListener('markedit-document-path-changed', () => {
    if (currentFolderTree !== null) {
      const pane = getOrCreatePane('files');
      renderFolderTree(currentFolderTree, pane);
    }
  });
}

// -----------------------------------------------------------------------------
// Global Tauri Hooks
// -----------------------------------------------------------------------------

if (typeof window !== 'undefined') {
  (window as unknown as { __markeditOpenFolder?: (path: string) => void }).__markeditOpenFolder = (path: string) => {
    void openFolder(path);
  };

  (window as unknown as { __markeditCloseFolder?: () => void }).__markeditCloseFolder = () => {
    closeFolder();
  };

  (window as unknown as { __markeditToggleSidebar?: () => void }).__markeditToggleSidebar = () => {
    toggleSidebar();
  };

  (window as unknown as { __markeditSidebarWidth?: () => number }).__markeditSidebarWidth = sidebarVisibleWidth;

  window.addEventListener('DOMContentLoaded', () => {
    initSidebar();
  });
}
