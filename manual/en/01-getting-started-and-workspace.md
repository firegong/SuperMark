**English** · [한국어](../ko/01-getting-started-and-workspace.md) · [日本語](../ja/01-getting-started-and-workspace.md) · [简体中文](../zh-CN/01-getting-started-and-workspace.md) · [繁體中文](../zh-TW/01-getting-started-and-workspace.md) · [Español](../es/01-getting-started-and-workspace.md) · [Français](../fr/01-getting-started-and-workspace.md) · [Deutsch](../de/01-getting-started-and-workspace.md) · [Manual Home](../README.md)

# 01. Getting Started & Workspace Layout

SuperMark combines a calm, distraction-free writing canvas with a full-width desktop toolbar, browser-style rounded tabs, and an auto-hiding/pinnable 6-tab sidebar.

![SuperMark Split Workspace with Explorer Sidebar and Status Bar](../images/01-workspace-split.png)

---

## 1. System Requirements & Supported File Types

- **Operating System**: Windows 11 (64-bit) with WebView2 Runtime (built into Windows 11).
- **Supported Input Files**:
  - **Markdown & Text**: `.md`, `.markdown`, `.txt`, and any custom default extension configured under **Settings → General → New Filename Extension**.
  - **Source Code & Config**: `.rs`, `.py`, `.ts`, `.js`, `.c`, `.cpp`, `.json`, `.yaml`, `.toml`, `.html`, `.css`, and more (rendered with CodeMirror syntax highlighting and a clean plain/source view).
  - **Document Packages**: `.textbundle` directories and `.textpack` archives via **File → Open TextBundle...**.
  - **Built-in Viewers**: `.pdf` documents (selectable text layer) and raster/vector images (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.avif`, `.tiff`).
- **Startup Behavior**: Under **Settings → General → On Startup**, choose between opening a clean **New Document** or automatically restoring your **Last Session** (open tabs, active file, pinned state, cursor line, and workspace folder).

---

## 2. Language Setup (8 Languages + Native Menu Translation)

SuperMark synchronizes localization across **both** the web workspace UI (toolbar, tabs, sidebar panels, dialogs) **and** the native Windows desktop menu bar (`File`, `Edit`, `Format`, `View`, `Go`, `Extensions`, `Window`, `Help`):

- **System Default (`Follow System`)** — auto-detects OS locale (`en-US`, `ko-KR`, `ja-JP`, `zh-CN`, `zh-TW`, `es-*`, `fr-*`, `de-*`)
- **English** (`en`)
- **한국어** (`ko`)
- **日本語** (`ja`)
- **简体中文** (`zh-Hans`)
- **繁體中文** (`zh-Hant`)
- **Español** (`es`)
- **Français** (`fr`)
- **Deutsch** (`de`)

### How to Switch Languages
1. Click the gear icon in the top toolbar (or press `Ctrl+,` / **SuperMark → Settings…**). Settings opens on the **General** tab by default.
2. Open the **Language** dropdown and pick your preferred language.
3. Both the workspace UI and the top native menu bar switch immediately without restarting. **Help → User Manual...** and **Help → SuperMark Home Page** also adapt automatically to open the matching language page.

---

## 3. SuperBook Desktop Top Toolbar (`44px`)

The full-width `44px` toolbar sits above the tab strip and groups workspace controls into three regions:

| Region | Controls (Left to Right) | Behavior & Tips |
| --- | --- | --- |
| **Left Group** | **Toggle Sidebar**, **Open File**, **Open Folder**, **Open from Git Server**, **Quick Open**, **Settings** | **Short click** on **Toggle Sidebar** shows/hides the sidebar. **Long press (~450ms)** toggles **Pin / Unpin** (shows a yellow pin badge when pinned). |
| **Center Switcher** | **Edit** · **Preview** · **Split** | One-click segmented pill switcher between raw/hybrid Markdown editing, rendered preview, and synchronized side-by-side split view. |
| **Right Pills** | **Line Numbers**, **Properties**, **Bookmarks**, **Hybrid**, **Tools** | Toggles editor line numbers, opens YAML **Document Properties**, opens the **Bookmarks** quick popover, toggles **Live Preview in Editor (Hybrid View)**, or opens the **Tools** dropdown. |

### Inside the Tools Dropdown
- `Save`
- `Live Preview in Editor (Hybrid)` *(shows checkmark when active)*
- `Document Properties (YAML)…`
- `Mark as Next Read`
- `Bookmark / Tag Position…`
- `Show Bookmarks`
- `Knowledge Graph`
- `Reference Note Pane`
- `Command Palette`
- `Open from Git Server…`
- `Manage Theme…`
- `Export PDF…`
- `Print…`
- `Settings…`

---

## 4. The 6-Tab Segmented Sidebar

When opened, the sidebar displays a horizontal segmented icon bar across the top:

1. **Files (Explorer)**: Browse folders and files inside the opened workspace (**File → Open Folder...**). Dot-prefixed directories (`.supermark`, `.github`, `.obsidian`) remain visible. Files and folders modified against Git show live status indicators (**`A` / `M` / `D` / `!`** / folder modification dot). Right-click any item for **New File...**, **New Folder...**, **Duplicate**, **Rename**, **Delete**, **Open as Reference Note**, **Copy Relative Path**, **Open with Default App**, or **Reveal in File Explorer**. Use **File → Fold Close** to close the active workspace folder.
2. **Outline**: Interactive `H1`–`H6` heading tree for the active document. Click any heading to jump, or use the outline editing buttons to rename, reorder sections, and promote/demote heading levels.
3. **Search**: Workspace-wide **Search & Replace in Files** (`Ctrl+Shift+F`) with case-sensitive, whole-word, and regex (`.*`) toggles.
4. **Git**: Integrated Source Control panel (`Changes`, `Staged`, `Commit` / `Amend` / `Undo`, `Fetch`/`Pull`/`Push`, `Branches`, `Stashes`, **Git Graph**, 3-way conflict resolver, remotes, identity, and `Token Saved` DPAPI keychain credentials).
5. **Links**: Explores **Backlinks**, **Unlinked Mentions**, and hierarchical workspace **`#parent/child` Tags**, plus buttons to launch **Graph View** and **Check Links**.
6. **Bookmarks**: Displays your per-document **Next Read** marker and multi-location tags (`reading`, `revisit`, `important`, `todo`, custom tags), with filter chips and a one-click icon to open `.supermark/bookmark.json`.

> [!TIP]
> When **unpinned**, the sidebar automatically slides hidden whenever you click inside the editor or outside the sidebar so your writing surface stays focused. Long-press **Toggle Sidebar** (~450ms) whenever you want the sidebar pinned open.

---

## 5. Document Tabs & Interactive Bottom Status Bar

### Rounded Browser-Style Document Tabs
- Every opened Markdown file, code file, `.pdf` viewer, or image opens in its own tab along the tab strip, preserving per-tab **scroll position**, **undo/redo stack**, and **dirty (unsaved) state**.
- **Tab Shortcuts**:
  - `Ctrl+T` — New Tab
  - `Ctrl+Alt+W` — Close Active Tab (prompts if unsaved)
  - `Ctrl+Shift+T` — Reopen Closed Tab
  - `Ctrl+Tab` / `Ctrl+PageDown` / `Ctrl+PageUp` — Cycle next / previous tab
- Right-click any tab for **Pin Tab / Unpin Tab**, **Close Tab**, or **Close Other Tabs**.

### Bottom Status Bar
- **Left side**: Active syntax mode (`Markdown`, `Rust`, `Python`, etc.) and live Git branch / ahead-behind summary (`main ↑1`) when inside a Git repository.
- **Right side** (all interactive):
  - **`Ln X, Col Y`**: Click to open **Go to Line** (`Ctrl+G`).
  - **`LF` / `CRLF` / `CR`**: Click to convert active line endings.
  - **Encoding**: Displays detected encoding (`UTF-8`, `UTF-8 BOM`, `UTF-16LE`, `UTF-16BE`, `EUC-KR/CP949`).
  - **Word Count & Reading Time**: Live word count and estimated reading time (`~N min read`).
  - **`Set Goal` (Target Word Count)**: Click to set a word-count goal for the current document (enter `0` or leave empty to clear).

---

## 6. Quick Open (`Ctrl+Alt+P`) & Command Palette (`F1`)

![Command Palette & Quick Open Overlay](../images/02-quick-open-palette.png)

One unified overlay handles fast file switching, command execution, heading jumps, and line navigation depending on the prefix you type:

- **Default (no prefix)** or **`Ctrl+Alt+P`**: Fuzzy-search all workspace files and recently opened documents.
- **`>` Prefix** (or **`F1`**): Fuzzy-search every command across **File**, **Edit**, **Search**, **Navigation**, **View**, **PKM**, **Export**, **Table**, **Tabs**, and **Help**, showing live keyboard shortcuts on the right.
- **`@` Prefix**: Filter and jump directly to headings in the active note.
- **`:` Prefix** (e.g., `:42`): Jump immediately to that exact line number.

---

[← Manual Home](../README.md) · **Chapter 01** · [02. Writing, Editing, Hybrid View & Outline →](02-writing-editing-and-outline.md)
