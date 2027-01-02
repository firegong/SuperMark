/**
 * Shared "SuperBook" desktop shell UI used by the Apple (Swift) apps, ported so the Rust (Tauri)
 * desktop app renders the same layout:
 * - Full-width 44px top toolbar directly under the native OS titlebar (left pill actions,
 *   centered Edit/Preview/Split segmented control, right pill actions including Bookmarks & Tools).
 * - Horizontal segmented icon tab bar on top of the sidebar, no vertical activity bar,
 *   no sidebar close / settings icons, unified sidebar typography.
 * - Document tab strip height aligned (38px) with the sidebar top tab bar.
 *
 * Apple hosts inject an equivalent UI natively, so this is a no-op there.
 */

import { isImageFilePath, isPdfFilePath } from '../common/documentKind';
import { openImageInTab, openPdfInTab, openToolsMenu, wireHybridToggleButton } from './documentTabs';
import { hasActiveDocumentFrontmatter } from './frontmatterCard';
import { openGitCloneModal } from './gitCloneModal';
import { isEditorLivePreview } from './liveEditorPreview';
import { getMarkdownPreviewMode } from './markdownPreview';
import { isSidebarPinned, isSidebarVisible, openFolder, toggleSidebar, toggleSidebarPinned } from './sidebar';
import { t } from './i18n';

const STYLE_ID = 'supermark-superbook-sidebar-style';
const TOP_TOOLBAR_ID = 'supermark-top-toolbar';

type ViewMode = 'editor' | 'preview' | 'split';

interface DesktopChromeUI {
  openQuickOpen?: () => void;
  openSettings?: () => void;
  openGitCloneModal?: () => void;
  setMarkdownPreviewMode?: (mode: ViewMode) => void;
  openDocumentProperties?: () => void;
  markReadingPosition?: () => Promise<boolean> | void;
  openBookmarkPicker?: () => void;
  openBookmarksPanel?: () => void;
  toggleEditorLivePreview?: () => void;
}

interface DesktopWindow {
  __TAURI_INTERNALS__?: {
    invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
  };
  __SUPERMARK_IPAD__?: boolean;
  __SUPERMARK_IPHONE__?: boolean;
  __SUPERMARK_MACOS_NATIVE__?: boolean;
  chromeUI?: DesktopChromeUI;
  config?: { showLineNumbers?: boolean };
  webModules?: { config?: { setShowLineNumbers?: (args: { enabled: boolean }) => void } };
}

const TAB_LABELS: Record<string, string | undefined> = {
  files: 'Files (Explorer)',
  outline: 'Outline',
  search: 'Search',
  git: 'Git (Source Control)',
  links: 'Backlinks & Tags',
  bookmarks: 'Bookmarks',
};

const VIEW_MODES: readonly { id: ViewMode; label: string }[] = [
  { id: 'editor', label: 'Edit' },
  { id: 'preview', label: 'Preview' },
  { id: 'split', label: 'Split' },
];

const ICONS = {
  sidebar: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1.8" y="2.6" width="12.4" height="10.8" rx="2"/><line x1="6" y1="2.6" x2="6" y2="13.4"/><line x1="3.4" y1="5.6" x2="4.6" y2="5.6"/><line x1="3.4" y1="7.8" x2="4.6" y2="7.8"/></svg>',
  openFile: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2.2h5.2L12.5 5.5v8.3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V3.2a1 1 0 0 1 1-1z"/><path d="M9 2.2v3.5h3.5"/></svg>',
  openFolder: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 4.2a1 1 0 0 1 1-1h3.2l1.4 1.6H13a1 1 0 0 1 1 1v6.2a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4.2z"/></svg>',
  openGit: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.1" y="3.1" width="9.8" height="9.8" rx="1.7" transform="rotate(45 8 8)"/><line x1="5.8" y1="3.3" x2="8" y2="5.5"/><line x1="8" y1="5.5" x2="8" y2="11.2"/><line x1="8" y1="5.5" x2="10.9" y2="8.4"/><circle cx="8" cy="5.5" r="1.05" fill="currentColor" stroke="none"/><circle cx="8" cy="11.2" r="1.05" fill="currentColor" stroke="none"/><circle cx="10.9" cy="8.4" r="1.05" fill="currentColor" stroke="none"/></svg>',
  quickOpen: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.2" cy="7.2" r="4.2"/><line x1="10.4" y1="10.4" x2="13.6" y2="13.6"/></svg>',
  settings: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>',
  lineNumbers: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="6.5" y1="4" x2="13.5" y2="4"/><line x1="6.5" y1="8" x2="13.5" y2="8"/><line x1="6.5" y1="12" x2="13.5" y2="12"/><path d="M2.5 4.8V3.2l-.7.5"/><path d="M2.1 7.6c.4-.6 1.4-.5 1.4.2 0 .5-.8.8-1.4 1.3h1.5"/><path d="M2.1 11.2c.5-.4 1.4-.3 1.4.3 0 .4-.4.6-.8.6.5 0 .9.2.9.6 0 .7-1 .8-1.5.4"/></svg>',
  properties: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2.6" width="12" height="10.8" rx="1.8"/><circle cx="4.8" cy="5.7" r="0.65" fill="currentColor" stroke="none"/><circle cx="4.8" cy="8" r="0.65" fill="currentColor" stroke="none"/><circle cx="4.8" cy="10.3" r="0.65" fill="currentColor" stroke="none"/><line x1="6.8" y1="5.7" x2="11.5" y2="5.7"/><line x1="6.8" y1="8" x2="11.5" y2="8"/><line x1="6.8" y1="10.3" x2="11.5" y2="10.3"/></svg>',
  bookmark: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.2 2.4h7.6a.8.8 0 0 1 .8.8v10.6L8 10.6l-4.6 3.2V3.2a.8.8 0 0 1 .8-.8z"/></svg>',
  hybrid: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="3.8" y1="2.2" x2="12.2" y2="2.2"/><line x1="2.8" y1="4.4" x2="13.2" y2="4.4"/><rect x="2" y="6.6" width="12" height="7.2" rx="1.6"/><path d="M8 8.2l.55 1.55L10.1 10.3l-1.55.55L8 12.4l-.55-1.55-1.55-.55 1.55-.55z" fill="currentColor" stroke="none"/></svg>',
  tools: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true"><circle cx="8" cy="8" r="6"/><circle cx="5.2" cy="8" r="0.85" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="0.85" fill="currentColor" stroke="none"/><circle cx="10.8" cy="8" r="0.85" fill="currentColor" stroke="none"/></svg>',
};

const FONT = 'var(--chrome-sidebar-font-family, var(--chrome-ui-font-family, -apple-system, BlinkMacSystemFont, sans-serif))';

const CSS = `
:root { --supermark-active-blue: #007aff; --supermark-active-blue-soft: rgba(0, 122, 255, 0.14); }
:root[data-theme-mode="dark"] { --supermark-active-blue: #0a84ff; --supermark-active-blue-soft: rgba(10, 132, 255, 0.22); }
@media (prefers-color-scheme: dark) {
  :root:not([data-theme-mode="light"]) { --supermark-active-blue: #0a84ff; --supermark-active-blue-soft: rgba(10, 132, 255, 0.22); }
}

/* Desktop shell: full-width top toolbar above #markedit-app-layout */
body.supermark-desktop-shell {
  display: flex !important;
  flex-direction: column !important;
  height: 100vh !important;
  overflow: hidden !important;
}
body.supermark-desktop-shell > #markedit-app-layout {
  flex: 1 1 auto !important;
  min-height: 0 !important;
  height: auto !important;
}

@media print {
  #supermark-top-toolbar { display: none !important; }
}

/* SuperBook Top Toolbar (matches SwiftUI macOS 44pt bar + 1px divider = 45px) */
#supermark-top-toolbar {
  position: relative;
  flex: 0 0 45px;
  height: 45px;
  min-height: 45px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 10px;
  gap: 8px;
  box-sizing: border-box;
  background: var(--chrome-tab-strip-bg, var(--chrome-surface, var(--chrome-bg, #f4f4f6)));
  border-bottom: 1px solid var(--chrome-border, rgba(128, 128, 128, 0.22));
  user-select: none;
  z-index: 40;
}
.supermark-toolbar-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  z-index: 1;
}
.supermark-toolbar-pill {
  position: relative;
  appearance: none;
  width: 30px;
  height: 24px;
  padding: 0;
  margin: 0;
  border-radius: 999px;
  border: none;
  box-shadow: inset 0 0 0 0.5px rgba(128, 128, 128, 0.18);
  background: rgba(128, 128, 128, 0.12);
  color: var(--chrome-text, var(--chrome-fg, #1d1d1f));
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-sizing: border-box;
  transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}
.supermark-toolbar-pill > svg {
  width: 16px;
  height: 16px;
  display: block;
  flex-shrink: 0;
}
.supermark-toolbar-pill:hover:not(.is-active) {
  background: rgba(128, 128, 128, 0.22);
}
.supermark-toolbar-pill.is-active {
  background: var(--supermark-active-blue) !important;
  box-shadow: inset 0 0 0 0.5px var(--supermark-active-blue) !important;
  color: #ffffff !important;
}
.supermark-toolbar-pill[hidden] {
  display: none !important;
}
.supermark-pin-badge {
  position: absolute;
  top: -4px;
  right: -4px;
  width: 13px;
  height: 13px;
  border-radius: 999px;
  background: #f59e0b;
  color: #ffffff;
  display: none;
  align-items: center;
  justify-content: center;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.85);
  pointer-events: none;
}
.supermark-toolbar-pill.is-pinned .supermark-pin-badge {
  display: inline-flex;
}
.supermark-mode-segmented {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  width: 296px;
  height: 31px;
  padding: 3px;
  gap: 2px;
  border-radius: 999px;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  background: rgba(128, 128, 128, 0.14);
  border: none;
  box-shadow: inset 0 0 0 0.5px rgba(128, 128, 128, 0.16);
}
.supermark-mode-btn {
  appearance: none;
  flex: 1 1 0;
  min-width: 0;
  height: 100%;
  padding: 0;
  margin: 0;
  border: none;
  outline: none;
  border-radius: 999px;
  background: transparent;
  color: var(--chrome-text, var(--chrome-fg, #1d1d1f));
  opacity: 0.85;
  font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Text', var(--chrome-ui-font-family, system-ui, sans-serif);
  font-size: 16px;
  font-weight: 500;
  line-height: 1;
  letter-spacing: -0.01em;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background-color 140ms ease, color 140ms ease, opacity 140ms ease;
}
.supermark-mode-btn:hover:not(.is-active) {
  background: rgba(128, 128, 128, 0.12);
  opacity: 1;
}
.supermark-mode-btn.is-active {
  background: var(--supermark-active-blue) !important;
  color: #ffffff !important;
  opacity: 1;
}
@media (max-width: 760px) {
  .supermark-mode-segmented {
    position: static;
    transform: none;
    width: 203px;
    flex: 0 1 203px;
  }
  .supermark-mode-btn {
    font-size: 14px;
  }
}

/* Bookmark popover anchored to top toolbar */
.supermark-bookmark-popover {
  position: fixed;
  min-width: 230px;
  padding: 5px;
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  z-index: 1200;
  background: var(--chrome-surface, var(--chrome-bg-solid, #ffffff));
  border: 1px solid var(--chrome-border, rgba(128, 128, 128, 0.25));
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
}
.supermark-bookmark-popover-item {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--chrome-text, var(--chrome-fg, inherit));
  font-family: ${FONT};
  font-size: 13px;
  text-align: left;
  padding: 6px 10px;
  border-radius: 6px;
  cursor: pointer;
}
.supermark-bookmark-popover-item:hover {
  background: var(--chrome-hover, rgba(128, 128, 128, 0.14));
}

/* Align document tab strip height (38px) with sidebar top tabs & hide duplicate right-side actions */
.markedit-doc-tab-strip {
  height: 38px !important;
  padding: 4px 8px 0 !important;
}
.markedit-doc-tab {
  height: 33px !important;
  min-height: 33px !important;
  padding: 0 10px 0 12px !important;
  font-size: var(--chrome-ui-font-sm, 13px) !important;
}
.markedit-doc-tab.is-active {
  height: 34px !important;
  min-height: 34px !important;
}
.markedit-doc-tab-close {
  width: 22px !important;
  height: 22px !important;
  font-size: 15px !important;
}
.markedit-doc-tab-new-btn {
  width: 28px !important;
  height: 28px !important;
  font-size: 18px !important;
  margin: 0 0 3px 4px !important;
}
.markedit-doc-tab-actions {
  display: none !important;
}

#markedit-activity-bar,
.markedit-activity-bar,
.markedit-sidebar-icon-btn[data-action-id="close-sidebar"],
.supermark-sidebar-settings-btn {
  display: none !important;
}
#markedit-activity-bar,
.markedit-activity-bar {
  width: 0 !important; min-width: 0 !important; max-width: 0 !important; border: none !important;
}

#markedit-sidebar {
  --sidebar-font-family: ${FONT};
  --sidebar-size-item: var(--chrome-sidebar-font-size, 13px);
  --sidebar-size-control: calc(var(--sidebar-size-item) - 1px);
  --sidebar-size-meta: var(--chrome-sidebar-font-caption, calc(var(--sidebar-size-item) - 2px));
  display: flex; flex-direction: column;
  background: var(--chrome-surface, var(--chrome-bg, #f6f6f7));
  font-family: var(--sidebar-font-family);
  font-size: var(--sidebar-size-item);
}
#markedit-sidebar input,
#markedit-sidebar textarea,
#markedit-sidebar button,
#markedit-sidebar select { font-family: var(--sidebar-font-family) !important; }
#markedit-sidebar.is-hidden { display: none !important; }
#markedit-sidebar .markedit-sidebar-content { flex: 1 1 auto; min-height: 0; overflow-y: auto; }

.supermark-sidebar-top-tabs {
  height: 38px; min-height: 38px; box-sizing: border-box; padding: 0 8px;
  display: flex; align-items: center; flex-shrink: 0;
  background: var(--chrome-tab-strip-bg, var(--chrome-surface, var(--chrome-bg, #f4f4f6)));
  border-bottom: 1px solid var(--chrome-border, rgba(128, 128, 128, 0.22));
}
.supermark-sidebar-segmented {
  display: flex; align-items: center; width: 100%; height: 24px; padding: 2px; gap: 2px;
  border-radius: 999px; box-sizing: border-box;
  background: rgba(128, 128, 128, 0.14);
  background: color-mix(in srgb, var(--chrome-fg, #000) 9%, transparent);
  box-shadow: inset 0 0 0 0.5px rgba(128, 128, 128, 0.22);
}
.supermark-sidebar-seg-btn {
  flex: 1 1 0; min-width: 0; height: 100%; border: none; outline: none; background: transparent;
  border-radius: 999px; padding: 0 4px; margin: 0; display: inline-flex; align-items: center;
  justify-content: center; gap: 3px; cursor: pointer; position: relative; box-sizing: border-box;
  color: var(--chrome-text-secondary, rgba(60, 60, 67, 0.78));
  transition: background-color 140ms ease, color 140ms ease;
}
.supermark-sidebar-seg-btn svg { width: 14px; height: 14px; flex-shrink: 0; display: block; pointer-events: none; }
.supermark-sidebar-seg-btn:hover:not(.is-active) { background: var(--chrome-hover, rgba(128, 128, 128, 0.12)); color: var(--chrome-text, var(--chrome-fg, inherit)); }
.supermark-sidebar-seg-btn.is-active { background: var(--supermark-active-blue) !important; color: #ffffff !important; box-shadow: none !important; }
.supermark-sidebar-seg-badge {
  position: absolute; top: 2px; right: 3px; min-width: 13px; height: 13px; padding: 0 3px;
  border-radius: 999px; font-size: 9px !important; font-weight: 700; line-height: 13px; text-align: center;
  background: var(--supermark-active-blue); color: #ffffff; pointer-events: none; box-sizing: border-box;
}
.supermark-sidebar-seg-btn.is-active .supermark-sidebar-seg-badge { background: #ffffff; color: var(--supermark-active-blue); }

#markedit-sidebar .markedit-sidebar-icon-btn.is-active,
#markedit-sidebar .markedit-search-toggle-active,
#markedit-sidebar .markedit-bookmarks-scope-btn.is-active,
#markedit-sidebar .markedit-outline-tool-btn.is-active { color: var(--supermark-active-blue) !important; }

#markedit-sidebar .markedit-sidebar-header {
  height: 30px; min-height: 30px; padding: 0 8px 0 12px; display: flex; align-items: center; gap: 6px;
  border-bottom: 1px solid var(--chrome-border, rgba(128, 128, 128, 0.16));
  background: transparent; box-sizing: border-box; flex-shrink: 0;
}
#markedit-sidebar .markedit-sidebar-title {
  flex: 1 1 auto; min-width: 0; font-family: var(--sidebar-font-family) !important; font-size: var(--sidebar-size-meta) !important;
  font-weight: 600 !important; letter-spacing: 0.04em !important; text-transform: uppercase;
  color: var(--chrome-text-secondary, rgba(128, 128, 128, 0.9));
}
#markedit-sidebar .markedit-sidebar-actions { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }

#markedit-sidebar .markedit-sidebar-content,
#markedit-sidebar .markedit-sidebar-pane,
#markedit-sidebar .markedit-filetree,
#markedit-sidebar .markedit-outline-list,
#markedit-sidebar .markedit-search-panel,
#markedit-sidebar .markedit-git-panel,
#markedit-sidebar .markedit-links-panel,
#markedit-sidebar .markedit-bookmarks-panel { font-family: var(--sidebar-font-family) !important; }
#markedit-sidebar .markedit-filetree-item,
#markedit-sidebar .markedit-filetree-label,
#markedit-sidebar .markedit-sidebar-action-btn,
#markedit-sidebar .markedit-outline-item,
#markedit-sidebar .markedit-outline-label,
#markedit-sidebar .markedit-outline-inline-input,
#markedit-sidebar .markedit-search-results,
#markedit-sidebar .markedit-search-match-item,
#markedit-sidebar .markedit-search-line,
#markedit-sidebar .markedit-search-match,
#markedit-sidebar .markedit-git-item,
#markedit-sidebar .markedit-git-item-name,
#markedit-sidebar .markedit-git-graph-subject,
#markedit-sidebar .markedit-git-empty,
#markedit-sidebar .markedit-links-item,
#markedit-sidebar .markedit-links-item-name,
#markedit-sidebar .markedit-links-tag-row,
#markedit-sidebar .markedit-bookmarks-item { font-family: var(--sidebar-font-family) !important; font-size: var(--sidebar-size-item) !important; line-height: 1.35 !important; }
#markedit-sidebar .markedit-chrome-input,
#markedit-sidebar .markedit-chrome-button,
#markedit-sidebar .markedit-chrome-select,
#markedit-sidebar .markedit-sidebar-empty,
#markedit-sidebar .markedit-sidebar-empty-desc,
#markedit-sidebar .markedit-git-branch-btn,
#markedit-sidebar .markedit-git-commitmsg,
#markedit-sidebar .markedit-git-commitbtn,
#markedit-sidebar .markedit-git-graph-file-row,
#markedit-sidebar .markedit-git-graph-file-path,
#markedit-sidebar .markedit-links-filter,
#markedit-sidebar .markedit-links-toolbar .markedit-chrome-button,
#markedit-sidebar .markedit-links-hint,
#markedit-sidebar .markedit-links-empty,
#markedit-sidebar .markedit-bookmarks-quick-btn,
#markedit-sidebar .markedit-bookmarks-scope-btn,
#markedit-sidebar .markedit-bookmarks-filter,
#markedit-sidebar .markedit-bookmarks-empty,
#markedit-sidebar .markedit-bookmarks-excerpt { font-family: var(--sidebar-font-family) !important; font-size: var(--sidebar-size-control) !important; }
#markedit-sidebar .markedit-filetree-root-header,
#markedit-sidebar .markedit-sidebar-empty-title,
#markedit-sidebar .markedit-search-file,
#markedit-sidebar .markedit-git-section-title,
#markedit-sidebar .markedit-git-collapse-btn,
#markedit-sidebar .markedit-links-section-title { font-family: var(--sidebar-font-family) !important; font-size: var(--sidebar-size-meta) !important; font-weight: 600 !important; letter-spacing: 0.03em !important; }
#markedit-sidebar .markedit-filetree-git-badge,
#markedit-sidebar .markedit-sidebar-empty-hint,
#markedit-sidebar .markedit-sidebar-divider,
#markedit-sidebar .markedit-outline-badge,
#markedit-sidebar .markedit-search-toggle,
#markedit-sidebar .markedit-search-action,
#markedit-sidebar .markedit-search-status,
#markedit-sidebar .markedit-search-lineno,
#markedit-sidebar .markedit-git-toolbar-btn,
#markedit-sidebar .markedit-git-action,
#markedit-sidebar .markedit-git-statusline,
#markedit-sidebar .markedit-git-progress,
#markedit-sidebar .markedit-git-token-badge,
#markedit-sidebar .markedit-git-amend-label,
#markedit-sidebar .markedit-git-item-dir,
#markedit-sidebar .markedit-git-item-status,
#markedit-sidebar .markedit-git-graph-scope-btn,
#markedit-sidebar .markedit-git-graph-expand-btn,
#markedit-sidebar .markedit-git-graph-ref,
#markedit-sidebar .markedit-git-graph-meta,
#markedit-sidebar .markedit-git-graph-detail,
#markedit-sidebar .markedit-git-graph-detail-body,
#markedit-sidebar .markedit-git-graph-file-status,
#markedit-sidebar .markedit-links-item-line,
#markedit-sidebar .markedit-links-item-excerpt,
#markedit-sidebar .markedit-links-tag-chip,
#markedit-sidebar .markedit-links-tag-toggle,
#markedit-sidebar .markedit-links-tag-rename,
#markedit-sidebar .markedit-bookmark-chip,
#markedit-sidebar .markedit-bookmarks-badge,
#markedit-sidebar .markedit-bookmarks-loc,
#markedit-sidebar .markedit-bookmarks-note { font-family: var(--sidebar-font-family) !important; font-size: var(--sidebar-size-meta) !important; }
`;

let bookmarkPopoverEl: HTMLElement | null = null;
let bookmarkPopoverCleanup: (() => void) | null = null;
let hasActiveBookmarks = false;
let toolbarListenersAttached = false;

function win(): DesktopWindow {
  return window as unknown as DesktopWindow;
}

function isAppleNativeHost(): boolean {
  const w = win();
  return w.__SUPERMARK_IPAD__ === true || w.__SUPERMARK_IPHONE__ === true || w.__SUPERMARK_MACOS_NATIVE__ === true;
}

function closeBookmarkPopover(): void {
  if (bookmarkPopoverCleanup !== null) {
    bookmarkPopoverCleanup();
    bookmarkPopoverCleanup = null;
  }
  if (bookmarkPopoverEl !== null) {
    bookmarkPopoverEl.remove();
    bookmarkPopoverEl = null;
  }
  const btn = document.querySelector<HTMLButtonElement>('#supermark-top-toolbar [data-action="bookmarks"]');
  btn?.setAttribute('aria-expanded', 'false');
}

function openBookmarkPopover(anchor: HTMLButtonElement): void {
  if (bookmarkPopoverEl !== null) {
    closeBookmarkPopover();
    return;
  }
  const menu = document.createElement('div');
  menu.className = 'markedit-chrome-panel supermark-bookmark-popover';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', t('Bookmarks'));

  const items: { label: string; run: () => void }[] = [
    {
      label: t('Mark as Next Read'),
      run: () => {
        void win().chromeUI?.markReadingPosition?.();
      },
    },
    {
      label: t('Add Bookmark / Tag…'),
      run: () => {
        win().chromeUI?.openBookmarkPicker?.();
      },
    },
    {
      label: t('View All Bookmarks'),
      run: () => {
        win().chromeUI?.openBookmarksPanel?.();
      },
    },
  ];

  for (const entry of items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'supermark-bookmark-popover-item';
    btn.setAttribute('role', 'menuitem');
    btn.textContent = entry.label;
    btn.addEventListener('click', ev => {
      ev.stopPropagation();
      closeBookmarkPopover();
      entry.run();
    });
    menu.appendChild(btn);
  }

  const hostRoot = document.querySelector('.markedit-chrome-root') ?? document.body;
  hostRoot.appendChild(menu);
  bookmarkPopoverEl = menu;
  anchor.setAttribute('aria-expanded', 'true');

  const rect = anchor.getBoundingClientRect();
  menu.style.top = `${Math.max(4, rect.bottom + 4)}px`;
  menu.style.right = `${Math.max(8, window.innerWidth - rect.right)}px`;

  const onPointerDown = (event: Event): void => {
    const target = event.target;
    if (target instanceof Node && (menu.contains(target) || anchor.contains(target))) {
      return;
    }
    closeBookmarkPopover();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeBookmarkPopover();
      anchor.focus();
    }
  };
  const onResize = (): void => {
    closeBookmarkPopover();
  };
  document.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('resize', onResize);
  bookmarkPopoverCleanup = () => {
    document.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('resize', onResize);
  };
}

function makePillButton(action: string, labelKey: string, iconSvg: string): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'supermark-toolbar-pill';
  btn.dataset.action = action;
  btn.dataset.i18nKey = labelKey;
  const label = t(labelKey);
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.innerHTML = iconSvg;
  return btn;
}

function readEffectiveViewMode(): ViewMode {
  const mode = getMarkdownPreviewMode();
  if (mode === 'preview' || mode === 'split') {
    return mode;
  }
  return 'editor';
}

function syncTopToolbarState(): void {
  const bar = document.getElementById(TOP_TOOLBAR_ID);
  if (bar === null) {
    return;
  }
  const mode = readEffectiveViewMode();
  bar.querySelectorAll<HTMLButtonElement>('.supermark-mode-btn').forEach(btn => {
    const active = btn.dataset.mode === mode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });

  const sidebar = document.getElementById('markedit-sidebar');
  const layout = document.getElementById('markedit-app-layout');
  const sidebarOpen = sidebar !== null
    ? !(sidebar.classList.contains('is-hidden') || layout?.classList.contains('sidebar-hidden') === true || sidebar.style.display === 'none')
    : isSidebarVisible();
  const sidebarBtn = bar.querySelector<HTMLButtonElement>('[data-action="toggle-sidebar"]');
  sidebarBtn?.classList.toggle('is-active', sidebarOpen);
  sidebarBtn?.setAttribute('aria-pressed', String(sidebarOpen));
  if (sidebarBtn !== null) {
    const pinned = isSidebarPinned();
    sidebarBtn.classList.toggle('is-pinned', pinned);
    const label = pinned
      ? t('Sidebar pinned (long press to unpin)')
      : t('Toggle sidebar (long press to pin)');
    sidebarBtn.title = label;
    sidebarBtn.setAttribute('aria-label', label);
  }

  const lineBtn = bar.querySelector<HTMLButtonElement>('[data-action="line-numbers"]');
  if (lineBtn !== null) {
    lineBtn.hidden = mode === 'preview';
    const showLines = win().config?.showLineNumbers !== false;
    lineBtn.classList.toggle('is-active', showLines);
    lineBtn.setAttribute('aria-pressed', String(showLines));
  }

  const propsBtn = bar.querySelector<HTMLButtonElement>('[data-action="properties"]');
  if (propsBtn !== null) {
    const hasFm = hasActiveDocumentFrontmatter();
    propsBtn.classList.toggle('is-active', hasFm);
    propsBtn.setAttribute('aria-pressed', String(hasFm));
  }

  const bmBtn = bar.querySelector<HTMLButtonElement>('[data-action="bookmarks"]');
  if (bmBtn !== null) {
    bmBtn.classList.toggle('is-active', hasActiveBookmarks);
    bmBtn.setAttribute('aria-pressed', String(hasActiveBookmarks));
  }

  const hybridBtn = bar.querySelector<HTMLButtonElement>('[data-action="hybrid"]');
  if (hybridBtn !== null) {
    const live = isEditorLivePreview();
    hybridBtn.classList.toggle('is-active', live);
    hybridBtn.setAttribute('aria-pressed', String(live));
    const hybridLabel = live
      ? t('Hybrid View (Live Preview in Editor: On)')
      : t('Hybrid View (Live Preview in Editor: Off)');
    hybridBtn.title = `${hybridLabel} (${t('Long press for options')})`;
    hybridBtn.setAttribute('aria-label', hybridLabel);
  }
}

function attachToolbarObservers(): void {
  const sidebar = document.getElementById('markedit-sidebar');
  if (sidebar !== null && sidebar.dataset.superbookTopObserved !== '1') {
    sidebar.dataset.superbookTopObserved = '1';
    new MutationObserver(syncTopToolbarState).observe(sidebar, {
      attributes: true,
      attributeFilter: ['class', 'style'],
    });
  }
  const layout = document.getElementById('markedit-app-layout');
  if (layout !== null && layout.dataset.superbookTopObserved !== '1') {
    layout.dataset.superbookTopObserved = '1';
    new MutationObserver(syncTopToolbarState).observe(layout, {
      attributes: true,
      attributeFilter: ['class'],
    });
  }
}

function mountTopToolbar(): void {
  document.body.classList.add('supermark-desktop-shell');
  if (document.getElementById(TOP_TOOLBAR_ID) !== null) {
    attachToolbarObservers();
    syncTopToolbarState();
    return;
  }

  const bar = document.createElement('header');
  bar.id = TOP_TOOLBAR_ID;
  bar.className = 'supermark-top-toolbar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', t('Workspace Toolbar'));

  // Left pill group
  const left = document.createElement('div');
  left.className = 'supermark-toolbar-group is-left';

  const sidebarBtn = makePillButton('toggle-sidebar', 'Toggle sidebar (long press to pin)', ICONS.sidebar);
  const pinBadge = document.createElement('span');
  pinBadge.className = 'supermark-pin-badge';
  pinBadge.setAttribute('aria-hidden', 'true');
  pinBadge.innerHTML = '<svg width="8" height="8" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M9.8 1.5l4.7 4.7-1.4 1.4-1.2-.5-3.1 3.1.5 2.4-1.4 1.4-2.8-2.8L2 14.3l-.3-.3 3.1-3.1L2 8.1l1.4-1.4 2.4.5 3.1-3.1-.5-1.2 1.4-1.4z"/></svg>';
  sidebarBtn.appendChild(pinBadge);

  let longPressTimer: ReturnType<typeof setTimeout> | null = null;
  let didLongPress = false;
  const clearLongPress = (): void => {
    if (longPressTimer !== null) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  };
  sidebarBtn.addEventListener('pointerdown', ev => {
    if (ev.button !== 0) {
      return;
    }
    didLongPress = false;
    clearLongPress();
    longPressTimer = setTimeout(() => {
      longPressTimer = null;
      didLongPress = true;
      toggleSidebarPinned();
      syncTopToolbarState();
    }, 450);
  });
  sidebarBtn.addEventListener('pointerup', clearLongPress);
  sidebarBtn.addEventListener('pointerleave', clearLongPress);
  sidebarBtn.addEventListener('pointercancel', clearLongPress);
  sidebarBtn.addEventListener('click', ev => {
    if (didLongPress) {
      didLongPress = false;
      ev.preventDefault();
      ev.stopPropagation();
      return;
    }
    toggleSidebar();
    syncTopToolbarState();
  });

  const openFileBtn = makePillButton('open-file', 'Open File', ICONS.openFile);
  openFileBtn.addEventListener('click', () => {
    void (async () => {
      const inv = win().__TAURI_INTERNALS__?.invoke;
      if (inv === undefined) {
        return;
      }
      try {
        const path = await inv('pick_file');
        if (typeof path === 'string' && path.length > 0) {
          if (isPdfFilePath(path)) {
            await openPdfInTab({ filePath: path });
          } else if (isImageFilePath(path)) {
            await openImageInTab({ filePath: path });
          } else {
            await inv('open_document', { path });
          }
        }
      } catch (error) {
        console.error('[SuperMark] Failed to open file:', error);
      }
    })();
  });

  const openFolderBtn = makePillButton('open-folder', 'Open Folder', ICONS.openFolder);
  openFolderBtn.addEventListener('click', () => {
    void (async () => {
      const inv = win().__TAURI_INTERNALS__?.invoke;
      if (inv === undefined) {
        return;
      }
      try {
        const path = await inv('pick_folder');
        if (typeof path === 'string' && path.length > 0) {
          await openFolder(path);
        }
      } catch (error) {
        console.error('[SuperMark] Failed to open folder:', error);
      }
    })();
  });

  const openGitBtn = makePillButton('open-git-repo', 'Open from Git…', ICONS.openGit);
  openGitBtn.addEventListener('click', () => {
    const ui = win().chromeUI;
    if (typeof ui?.openGitCloneModal === 'function') {
      ui.openGitCloneModal();
    } else {
      void openGitCloneModal();
    }
  });

  const quickOpenBtn = makePillButton('quick-open', 'Quick Open', ICONS.quickOpen);
  quickOpenBtn.addEventListener('click', () => {
    win().chromeUI?.openQuickOpen?.();
  });

  const settingsBtn = makePillButton('settings', 'Settings', ICONS.settings);
  settingsBtn.addEventListener('click', () => {
    win().chromeUI?.openSettings?.();
  });

  left.append(sidebarBtn, openFileBtn, openFolderBtn, openGitBtn, quickOpenBtn, settingsBtn);

  // Center Edit / Preview / Split segmented control
  const center = document.createElement('div');
  center.className = 'supermark-mode-segmented';
  center.setAttribute('role', 'tablist');
  center.setAttribute('aria-label', t('View Mode'));

  for (const modeDef of VIEW_MODES) {
    const modeBtn = document.createElement('button');
    modeBtn.type = 'button';
    modeBtn.className = 'supermark-mode-btn';
    modeBtn.dataset.mode = modeDef.id;
    modeBtn.setAttribute('role', 'tab');
    modeBtn.textContent = t(modeDef.label);
    modeBtn.addEventListener('click', () => {
      win().chromeUI?.setMarkdownPreviewMode?.(modeDef.id);
      syncTopToolbarState();
    });
    center.appendChild(modeBtn);
  }

  // Right pill group
  const right = document.createElement('div');
  right.className = 'supermark-toolbar-group is-right';

  const lineBtn = makePillButton('line-numbers', 'Toggle Line Numbers', ICONS.lineNumbers);
  lineBtn.addEventListener('click', () => {
    const cfg = win().config;
    const next = cfg?.showLineNumbers === false;
    if (cfg !== undefined) {
      cfg.showLineNumbers = next;
    }
    win().webModules?.config?.setShowLineNumbers?.({ enabled: next });
    const inv = win().__TAURI_INTERNALS__?.invoke;
    if (inv !== undefined) {
      void inv('settings_update', { patch: { showLineNumbers: next } });
    }
    syncTopToolbarState();
  });

  const propsBtn = makePillButton('properties', 'Document Properties (YAML)', ICONS.properties);
  propsBtn.addEventListener('click', () => {
    win().chromeUI?.openDocumentProperties?.();
  });

  const bmBtn = makePillButton('bookmarks', 'Bookmarks', ICONS.bookmark);
  bmBtn.setAttribute('aria-haspopup', 'menu');
  bmBtn.setAttribute('aria-expanded', 'false');
  bmBtn.addEventListener('click', ev => {
    ev.stopPropagation();
    openBookmarkPopover(bmBtn);
  });

  const hybridBtn = makePillButton('hybrid', 'Hybrid View (Live Preview in Editor)', ICONS.hybrid);
  wireHybridToggleButton(hybridBtn, () => {
    win().chromeUI?.toggleEditorLivePreview?.();
    syncTopToolbarState();
  });

  const toolsBtn = makePillButton('tools', 'Tools', ICONS.tools);
  toolsBtn.setAttribute('aria-haspopup', 'menu');
  toolsBtn.setAttribute('aria-expanded', 'false');
  toolsBtn.addEventListener('click', ev => {
    ev.stopPropagation();
    openToolsMenu(toolsBtn);
  });

  right.append(lineBtn, propsBtn, bmBtn, hybridBtn, toolsBtn);

  bar.append(left, center, right);
  document.body.insertBefore(bar, document.body.firstChild);

  if (!toolbarListenersAttached) {
    toolbarListenersAttached = true;
    window.addEventListener('markedit-view-state-changed', syncTopToolbarState);
    window.addEventListener('markedit-settings-synced', syncTopToolbarState);
    window.addEventListener('markedit-frontmatter-changed', syncTopToolbarState);
    window.addEventListener('markedit-editor-reset', syncTopToolbarState);
    window.addEventListener('markedit-sidebar-pin-changed', syncTopToolbarState);
    window.addEventListener('markedit-language-changed', syncTopToolbarState);
    window.addEventListener('markedit-bookmarks-changed', event => {
      const detail = (event as CustomEvent<{ count?: number } | null>).detail;
      hasActiveBookmarks = typeof detail?.count === 'number' && detail.count > 0;
      syncTopToolbarState();
    });
  }

  attachToolbarObservers();
  syncTopToolbarState();
}

function buildTabs(): boolean {
  const sidebar = document.getElementById('markedit-sidebar');
  const activityBar = document.getElementById('markedit-activity-bar');
  const activityTop = activityBar?.querySelector<HTMLElement>('.markedit-activity-bar-top') ?? null;
  if (sidebar === null || activityTop === null) {
    return false;
  }

  let bar = document.getElementById('supermark-sidebar-top-tabs');
  if (bar === null) {
    bar = document.createElement('div');
    bar.id = 'supermark-sidebar-top-tabs';
    bar.className = 'supermark-sidebar-top-tabs';
    const seg = document.createElement('div');
    seg.className = 'supermark-sidebar-segmented';
    seg.setAttribute('role', 'tablist');
    seg.setAttribute('aria-label', t('Sidebar Panels'));
    bar.appendChild(seg);
    sidebar.insertBefore(bar, sidebar.firstChild);
  }
  const segmented = bar.querySelector<HTMLElement>('.supermark-sidebar-segmented');
  if (segmented === null) {
    return false;
  }

  const sourceButtons = (): HTMLElement[] =>
    Array.from(activityTop.querySelectorAll<HTMLElement>('.markedit-activity-btn'));

  const syncActive = (): void => {
    for (const src of sourceButtons()) {
      const tabId = src.dataset.tab;
      if (tabId === undefined || tabId === '') {
        continue;
      }
      const segBtn = segmented.querySelector<HTMLElement>(`.supermark-sidebar-seg-btn[data-tab="${tabId}"]`);
      if (segBtn === null) {
        continue;
      }
      const active = src.classList.contains('is-active');
      segBtn.classList.toggle('is-active', active);
      segBtn.setAttribute('aria-selected', active ? 'true' : 'false');

      const badgeEl = src.querySelector('[class*="badge"], [class*="count"]');
      const badgeText = (badgeEl?.textContent ?? '').trim();
      let mirrored = segBtn.querySelector<HTMLElement>('.supermark-sidebar-seg-badge');
      if (badgeText !== '') {
        if (mirrored === null) {
          mirrored = document.createElement('span');
          mirrored.className = 'supermark-sidebar-seg-badge';
          segBtn.appendChild(mirrored);
        }
        if (mirrored.textContent !== badgeText) {
          mirrored.textContent = badgeText;
        }
      } else {
        mirrored?.remove();
      }
    }
  };

  const rebuild = (): void => {
    const srcButtons = sourceButtons();
    const existing = Array.from(segmented.querySelectorAll<HTMLElement>('.supermark-sidebar-seg-btn'))
      .map(el => el.dataset.tab ?? '');
    const next = srcButtons.map(btn => btn.dataset.tab ?? '');
    const changed = existing.length !== next.length || existing.some((id, i) => id !== next[i]);
    if (changed) {
      segmented.innerHTML = '';
      for (const src of srcButtons) {
        const tabId = src.dataset.tab;
        if (tabId === undefined || tabId === '') {
          continue;
        }
        const rawLabel = TAB_LABELS[tabId] ?? src.getAttribute('title') ?? src.getAttribute('aria-label') ?? tabId;
        const label = t(rawLabel);
        const segBtn = document.createElement('button');
        segBtn.type = 'button';
        segBtn.className = 'supermark-sidebar-seg-btn';
        segBtn.dataset.tab = tabId;
        segBtn.setAttribute('role', 'tab');
        segBtn.title = label;
        segBtn.setAttribute('aria-label', label);
        const svg = src.querySelector('svg');
        if (svg !== null) {
          segBtn.appendChild(svg.cloneNode(true));
        } else {
          segBtn.textContent = tabId.slice(0, 1).toUpperCase();
        }
        segBtn.addEventListener('click', ev => {
          ev.preventDefault();
          ev.stopPropagation();
          const live = activityTop.querySelector<HTMLElement>(`.markedit-activity-btn[data-tab="${tabId}"]`);
          if (live === null) {
            return;
          }
          const layout = document.getElementById('markedit-app-layout');
          const hidden = sidebar.classList.contains('is-hidden') || layout?.classList.contains('sidebar-hidden') === true;
          if (live.classList.contains('is-active') && !hidden) {
            return;
          }
          live.click();
          requestAnimationFrame(syncActive);
        });
        segmented.appendChild(segBtn);
      }
    }
    syncActive();
  };

  rebuild();
  if (activityTop.dataset.superbookObserved !== '1') {
    activityTop.dataset.superbookObserved = '1';
    new MutationObserver(mutations => {
      if (mutations.some(m => m.type === 'childList')) {
        rebuild();
      } else {
        syncActive();
      }
    }).observe(activityTop, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
  }
  return true;
}

/** Applies the SuperBook top toolbar, tab bar height, and sidebar look on non-Apple (Tauri) hosts. */
export function installSuperbookSidebar(): void {
  const hasTauri = win().__TAURI_INTERNALS__ !== undefined;
  if (!hasTauri || isAppleNativeHost()) {
    return;
  }
  if (document.getElementById(STYLE_ID) === null) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.appendChild(style);
  }
  mountTopToolbar();
  window.addEventListener('markedit-language-changed', () => {
    const bar = document.getElementById(TOP_TOOLBAR_ID);
    if (bar !== null) {
      bar.setAttribute('aria-label', t('Workspace Toolbar'));
      const centerEl = bar.querySelector<HTMLElement>('.supermark-top-toolbar-center');
      if (centerEl !== null) {
        centerEl.setAttribute('aria-label', t('View Mode'));
      }
      bar.querySelectorAll<HTMLButtonElement>('[data-i18n-key]').forEach(btn => {
        const key = btn.dataset.i18nKey;
        if (key !== undefined && key.length > 0) {
          const translated = t(key);
          btn.title = translated;
          btn.setAttribute('aria-label', translated);
        }
      });
      for (const modeDef of VIEW_MODES) {
        const btn = bar.querySelector<HTMLButtonElement>(`.supermark-mode-btn[data-mode="${modeDef.id}"]`);
        if (btn !== null) {
          btn.textContent = t(modeDef.label);
        }
      }
      syncTopToolbarState();
    }
    const sidebar = document.getElementById('markedit-sidebar');
    if (sidebar !== null) {
      const segEl = sidebar.querySelector<HTMLElement>('.supermark-sidebar-segmented');
      if (segEl !== null) {
        segEl.setAttribute('aria-label', t('Sidebar Panels'));
      }
      for (const [tabId, rawLabel] of Object.entries(TAB_LABELS)) {
        if (rawLabel === undefined) {
          continue;
        }
        const segBtn = sidebar.querySelector<HTMLElement>(`.supermark-sidebar-seg-btn[data-tab="${tabId}"]`);
        if (segBtn !== null) {
          const label = t(rawLabel);
          segBtn.title = label;
          segBtn.setAttribute('aria-label', label);
        }
      }
    }
  });
  if (buildTabs()) {
    return;
  }
  const boot = new MutationObserver(() => {
    if (buildTabs()) {
      attachToolbarObservers();
      boot.disconnect();
    }
  });
  boot.observe(document.documentElement, { childList: true, subtree: true });
}
