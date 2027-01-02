<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="96" height="96">
</p>

# SuperMark

**English** · [한국어](README.ko.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

**SuperMark** is a **Windows 11** Markdown editor built with **Tauri v2 (Rust + WebView2)**.

SuperMark pairs a lightweight native shell with **CoreEditor (CodeMirror 6)**, **SuperMark Format**, workspace Git source control, knowledge-graph navigation, BibTeX/CSL citations, reading bookmarks, Pandoc & PDF/image publishing, built-in PDF viewing, diagrams, and executable code chunks in one fast desktop app.

See [README.ko.md](README.ko.md) for the Korean user guide, and the [SuperMark Format repository](https://github.com/firegong/Markdown-Super-Set-Format) for the full markup specification.

---

## Highlights & What's New (`v1.0.0`)

- **SuperBook Desktop Toolbar & Auto-Hide/Pin Segmented Sidebar**: Full-width 44px top toolbar with left quick actions (`Toggle Sidebar` with **450ms long-press pin toggle**, `Open File`, `Open Folder`, `Open from Git Server`, `Quick Open`, `Settings`), centered `Edit / Preview / Split` mode switcher, and right action pills (`Line Numbers`, `Properties`, `Bookmarks`, `Hybrid`, `Tools`). The 6-tab horizontal sidebar (`Files`, `Outline`, `Search`, `Git`, `Links`, `Bookmarks`) auto-hides cleanly on editor focus/outside click unless pinned.
- **Built-In PDF & Image Viewers + Extensible Multi-Format Publishing**: Open `.pdf` documents with selectable text and image files (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.avif`, `.tiff`) directly in SuperMark viewer tabs (`Fit` / `100%` / zoom, `Reload`, `Open Externally`). Export built-in **PDF / PNG / JPG / HTML** (including 6-slot text & PNG/JPG PDF headers/footers), or install optional Exporters from **Extensions → Manage Exporters...** (`firegong/SuperMark-extensions`) for **HWPX (`.hwpx`)**, **Word (`.docx`)**, **EPUB (`.epub`)**, **Standalone HTML (Pandoc)**, **Obsidian Markdown**, **Interactive Slides**, **Styled Web Article**, and **AsciiDoc**.
- **Full Git Management, Auto-Pull, Explorer Badges, Git Graph & Diff Gutter**: Clone repositories directly via the toolbar or **File → Open from Git Server...**, automatically pull clean branches behind origin on folder open (`git_auto_pull_on_open`), view live **`A` / `M` / `D` / `!`** Git status badges in Explorer, inspect inline **Git Diff Gutter** markers, and manage **Stage / Unstage / Commit / Amend / Undo / Branches / Stash / Fetch / Pull / Push / Sync / Conflicts / Tokens & Remotes** plus a VS Code-style **Git Graph**.
- **Workspace Bookmarks & JSON Tag Config (`.supermark/bookmark.json`)**: Track your "Next Read Position" (one per document) alongside multi-location reading tags (`reading`, `revisit`, `important`, `todo`, or custom tags) with anchor-text line relocation, Preview text-selection bookmarking & formatting (`Highlight`, `Bold`, `Italic`), and editable tag definitions inside `<folder>/.supermark/bookmark.json`.
- **Interactive Outline Editing, PKM & Academic Publishing**: Reorder and promote/demote heading sections from the **Outline** pane, explore indexed **Backlinks**, **Nested `#parent/child` Tags**, **Knowledge Graph** (Workspace / Local 1-hop & 2-hop), **Reference Note Pane**, **Workspace Link & Asset Check**, `.bib`/CSL-JSON `@citekey` autocomplete, **Hybrid View** with per-element toggles (`livePreviewElements`), **SuperMark Format** execution chunks (`{python run}`, `{node run}`, `{sh run}` + `.cache/<label>`), and **About SuperMark** / **Help → Licenses...**.

---

## Core Architecture Overview

- **Native Shell (Tauri v2 / Rust)**: Uses Windows 11 `WebView2` instead of Electron, backed by async Rust commands (`AsyncFileDialog` / `AsyncMessageDialog`) and native modules for document sessions, search, Git, knowledge graph indexing, citations, Pandoc, PDF rendering, and diagram CLI execution.
- **CodeMirror 6 Core (`CoreEditor`)**: Lezer Markdown parsing with granular `Hybrid View` (`livePreview` & `livePreviewElements`), Git diff gutter decorations, CodeMirror extension runtime (`MarkEdit` API), and a single-file bundled frontend (`dist/index.html` + on-demand `dist/vendor/`, `dist/fonts/`, `dist/assets/`).
- **Complete Document Lifecycle (`DocumentManager`)**:
  - Automatic detection and preservation of encodings (`UTF-8`, `UTF-8 BOM`, `UTF-16LE`, `UTF-16BE`, `EUC-KR/CP949`) and line endings (`CRLF`/`LF`/`CR`)
  - Native `.textbundle` directories, `.textpack` archives (`File → Open TextBundle...`), and `.pdf` viewer tabs
  - Real-time external file, workspace folder, and `settings.json` watcher (`notify`), hot-exit crash recovery, local `Versions/` history with retention cleanup, and interactive **3-Way Merge** on external edit conflicts
- **OS Integration, Extensions & Updater**: Windows 11 Explorer context integration, **SuperMark** built-in Light/Dark theme pair + extensible user/GitHub themes (`scripts/*.js`, `styles/*.css`, customizable sample generator), OS-protected `MarkEdit.secretStorage` (Windows DPAPI), and signed in-app auto-updates (`latest.json`).

---

## User Guide (v1.0.0)

### 1. Desktop Layout, Top Toolbar, Tabs & Sidebar

- **Top Toolbar (`44px`)**:
  - **Left Group**: **Toggle Sidebar** (short click shows/hides; **long-press ~450ms** pins/unpins the sidebar with a pin badge), **Open File**, **Open Folder**, **Quick Open**, and **Settings**.
  - **Center Segmented Switcher**: Switch between **Edit**, **Preview**, and **Split** modes at a glance.
  - **Right Group**: Toggle **Line Numbers** (visible in Edit/Split), open **Document Properties**, open the **Bookmarks** popover, toggle **Hybrid View**, or open the **Tools** dropdown (`Properties`, `Hybrid View`, `Reading Position`, `Graph`, `Reference Pane`, `Command Palette`, `Git Clone`, `Manage Theme`, `Export PDF`, `Settings`).
- **6-Tab Segmented Sidebar**:
  - Switch between **Files**, **Outline**, **Search**, **Git**, **Links**, and **Bookmarks** from the top segmented bar.
  - By default, an unpinned sidebar auto-hides when clicking outside or typing in the editor; long-press **Toggle Sidebar** (or use **View / Window** pinning) to keep it docked permanently.
- **Explorer & Workspace Lifecycle**:
  - Open Markdown (`.md`), plain text (`.txt`), source code (`.rs`, `.py`, `.ts`, `.js`, `.c`, `.cpp`, `.json`, `.yaml`, etc.), `.textbundle`/`.textpack` packages, `.pdf` documents, or image files (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.avif`, `.tiff`) via **File → Open...** (`Ctrl+O`), **File → Open TextBundle...**, Explorer click/context menu, or drag-and-drop.
  - **File → Open Folder...** opens a workspace folder (showing dot-prefixed folders such as `.supermark`, `.github`, `.obsidian`), automatically pulls fast-forwardable Git changes when clean, displays **`A` / `M` / `D` / `!`** Git status badges on modified files and folders, and refreshes automatically on external file changes. Close the active folder anytime with **File → Fold Close**.
  - Right-click Explorer items for **New File**, **New Folder**, **Rename**, **Delete**, **Open as Reference Note**, and **Reveal in File Manager**.
- **Rounded Document Tabs & Session Restoration**:
  - Manage multiple open notes across top browser-style tabs preserving per-tab scroll position, undo stack, and dirty state (`Ctrl+T` New Tab, `Ctrl+Alt+W` Close Tab, `Ctrl+Shift+T` Reopen Closed Tab, `Ctrl+Tab` / `Ctrl+PageDown` / `Ctrl+PageUp` Switch Tabs, right-click to pin/close others). Enable **General → Startup Behavior → Last Session** to restore open tabs and the last workspace folder automatically.
- **Interactive Bottom Status Bar**:
  - Left side shows the active language (`Markdown`, source language, etc.); right side provides clickable **`Ln X, Col Y`** (Go to Line), **`LF`/`CRLF`/`CR`** (change line endings), encoding, reading time (`~N min read`), and word/goal progress.

---

### 2. Editor Modes, Hybrid View, Outline Editor & Velocity Tools

- **View Modes & Hybrid View**:
  - **Edit**: Pure CodeMirror 6 source editor with full-width active line highlighting and overlay scroll indicator.
  - **Hybrid View** (toggleable via **Settings → Editor → Hybrid View** or the top-right **Hybrid** button): Live inline rendering inside the editor that hides Markdown syntax on inactive lines and displays interactive tables (`+ Row`, `+ Col`, `Align`, `Edit`), images, diagrams, `![[note]]` embeds, math, callouts, and task checkboxes. Fine-tune which elements render inline via `livePreviewElements` in **Settings → Editor**. *(Hybrid inline widgets pause cleanly in **Split View** so both panes remain uncluttered.)*
  - **Preview** (`Ctrl+Shift+V`) & **Split View** (`Ctrl+Shift+P`): Bidirectional scroll sync (**View → Sync Preview Scroll**) and synchronized **Find** match scrolling.
- **Interactive Outline Editor**:
  - Open the **Outline** sidebar tab to jump between headings, reorder sections/headings up or down, or promote/demote heading levels directly in your document.
- **Quick Open (`Ctrl+Alt+P`), Command Palette (`F1`) & Slash Commands (`/`)**:
  - `Ctrl+Alt+P` fuzzy-opens workspace files (`@heading` jumps to headings; `:line` jumps to a line number). `F1` (or `>` in Quick Open) searches all commands with live keybinding badges.
  - Type `/` on a new line or after whitespace to insert headings, callouts, Mermaid/PlantUML/D2/Graphviz diagrams, math blocks, tables, `TabSet`, captions, or page breaks.
- **Word Completions, Selection Toolbar & YAML Properties**:
  - **Settings → Assistant → Suggest While Typing** provides automatic in-document word suggestions (including Unicode/CJK terms).
  - Highlighting text reveals a floating **Selection Toolbar**; YAML frontmatter renders as an editable **Properties Card** (`title`, `author`, `date`, `tags`, `execute`, custom fields) accessible from the top toolbar or editor header.
- **Visual Table Editor & Excel/TSV Paste**:
  - Navigate table cells with `Tab` / `Shift+Tab` / `Enter` with CJK wide-character alignment while preserving SuperMark `^^` and `<<` merges; pasting HTML tables or TSV auto-converts to Markdown (`Ctrl+Shift+V` pastes plain text).

---

### 3. Bookmarks & Reading Tags (`.supermark/bookmark.json`)

- **Save & Navigate Reading Positions**:
  - Click the top-right **Bookmarks** pill, use the **Bookmarks** sidebar tab, right-click in the Editor/Preview (**Bookmark / Tag…**), or select text in **Preview** (also offering **Highlight**, **Bold**, and **Italic** formatting actions) to save a tagged reading position.
  - Built-in single-per-document **Next Read Position (`reading`)** tracks where you stopped reading; multi-position tags (`revisit`, `important`, `todo`) and custom tags collect key passages with optional notes.
  - **Resilient Line Relocation**: When lines shift due to edits, SuperMark relocates bookmarks using saved anchor-text snippets.
- **Workspace JSON Storage & Custom Tags (`.supermark/bookmark.json`)**:
  - Opening a workspace folder initializes `<folder>/.supermark/bookmark.json` (automatically migrating any legacy `.supermark/bookmarks.json`) with configurable `"tags"` presets and `"bookmarks"` entries:
    ```json
    {
      "version": 1,
      "tags": [
        { "id": "reading", "label": "다음 읽을 곳", "icon": "📍", "mode": "single", "color": "#2563eb" },
        { "id": "revisit", "label": "다시 보기", "icon": "🔖", "mode": "multi", "color": "#d97706" },
        { "id": "important", "label": "중요", "icon": "⭐", "mode": "multi", "color": "#dc2626" },
        { "id": "todo", "label": "확인 필요", "icon": "❓", "mode": "multi", "color": "#7c3aed" }
      ],
      "bookmarks": []
    }
    ```
  - Click **`⚙️ bookmark.json`** in the Bookmarks panel to open `.supermark/bookmark.json` in an editor tab; saving updates tag presets and filters immediately.

---

### 4. SuperMark Format: Callouts, Captions, Diagrams, Execution Chunks & Citations

- **Markdown Parsers**: **SuperMark Format** (`super`, accelerated with native Rust rendering) ships built-in as the default parser. Install optional parsers (**Extended Markdown**, **GitHub Flavored Markdown**, **CommonMark**, **micromark**, **gMarkdown**) on demand from **Extensions → Manage Parsers...** (`firegong/SuperMark-extensions`) and switch in **View → Markdown Parser** or **Settings**.
- **Copy-Friendly Callouts & Blockquote Styling**:
  - `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]`, Obsidian aliases, and foldable `> [!tip]+` / `> [!bug]-` callouts render Unicode character symbols (`ⓘ`, `✦`, `‼︎`, `⚠︎`, `⊘`) so copying into Word, Google Docs, or Notion preserves icons cleanly. Nested tables, bold, and italic text inside blockquotes follow the quote theme palette.
- **SuperMark Caption Guidelines (4 Block Types)**:
  - Toggle **Settings → Preview → SuperMark Caption Guidelines** for unified numbering across **diagrams**, **tables**, **code blocks**, and **figures** (`<!-- diagram/table/code/figure title="..." -->`, `Diagram:`/`Table:`/`Code:`/`Figure:` or localized `도표:`/`표:`/`코드:`/`그림:`, `[Diagram: ...]`, inline `{title="..."}` / `{caption="..."}`).
- **Diagrams (`SVG` & `format: png`) & LaTeX Math**:
  - Renders **Mermaid**, **PlantUML**, **D2**, **Graphviz (`dot`)**, **draw.io**, and **LaTeX** (`$...$`, `$$...$$`, including single-line numbered equations like `$$...$$ (8.1)` without leaking into subsequent blocks).
  - Diagram cards provide **`Source`** (with top-right `Copy`) and **`Copy Image`** (copies PNG to clipboard); `#| format: png` or `{plantuml format=png}` renders diagrams as PNG `<img>`. Configure local CLI paths (`plantuml`, `d2`, `javaHome`) or Kroki in **Settings → General → Diagrams**.
- **Executable Code Chunks (§13) & `.cache/<label>` (§13.5, §14.4)**:
  - Code chunks (`{python run}`, `{node run}`, `{sh run}`, `{pwsh run}`) execute **only when both** `execute: true` frontmatter **and** **Settings → Preview → Execute Code Chunks** are enabled (timeout 1–60s; 256 KB output cap). Add `#| label: my_result` (`cache: true`) to persist hash-validated outputs under `<docDir>/.cache/<label>.json`.
- **Academic Citations (`@citekey`) & Embeds**:
  - Autocomplete `@citekey` from workspace `.bib` / CSL-JSON files, render `(Author, Year)` citations and `# References`, embed notes/sections via `![[note]]` / `![[note#Heading]]`, build `::::{.tabset}` blocks, insert `kbd:[...]` keycaps, and use `<!-- pb -->` / `.only-pdf` / `.only-html`.

---

### 5. Knowledge Graph, Backlinks, Nested Tags, Reference Pane & Diagnostics

- **Backlinks & Nested `#tags` (`Links` Tab)**: Browse incoming **Backlinks**, **Unlinked Mentions**, and hierarchical **Nested `#parent/child` Tags** (with workspace-wide **Rename Tag**).
- **Interactive Knowledge Graph (`View → Knowledge Graph...`)**: Switch between **Workspace**, **Local (1-hop)**, and **Local (2-hop)** views with search filtering, tag/orphan toggles, drag/pan/zoom, and click-to-open navigation.
- **Side-by-Side Reference Note Pane (`View → Toggle Reference Note Pane`)**: Pin any note beside your active editor with **Rendered / Source** toggle (also via Explorer right-click → **Open as Reference Note**).
- **Link Refactoring & Diagnostics**: Renaming a `.md` file updates workspace links automatically; **View → Workspace Link & Asset Check...** reports broken links, missing images, and unreferenced orphan assets (with safe cleanup).

---

### 6. Search, Source Control (Git), Git Graph & File Integrity

- **Find & Replace (`Ctrl+F`, `Ctrl+H`) & Search in Files (`Ctrl+Shift+F`)**: Case (`Aa`), Whole Word (`ab`), Regex (`.*` with `$0`/`$1`), Find in Selection, synchronized Preview/Split View scrolling, and workspace-wide **Replace All**.
- **Built-In Git, Git Clone & Git Graph (`Git` Tab)**:
  - Clone via **File → Open from Git Server...** (normalized HTTPS/SSH URLs & recent repo history).
  - Manage **Staged Changes / Changes**, inline diff preview, **Commit / Amend / Undo Last Commit**, **Branches**, **Stashes**, **Fetch / Pull / Push / Sync**, **Remotes / Git Config / Access Tokens**, 3-way conflict helper, **Git Diff Gutter** in the editor, and visual **Git Graph**.
- **External Change Guard & 3-Way Merge**: Clean files auto-reload on disk updates; modified files offer **3-Way Merge** (`Use Mine`, `Use Disk`, `Keep Both`) or diff comparison.

---

### 7. Built-In PDF & Image Viewers, Export Extensions, Slides & Printing

- **Built-In PDF & Image Viewer Tabs**:
  - Opening any `.pdf` file displays it inside a dedicated viewer tab with selectable text and live auto-reload when updated on disk.
  - Opening any image file (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.avif`, `.tiff`) opens the read-only Image Viewer tab (`IMG` badge) with zoom controls (`−`, `+`, `Fit`, `100%`), natural dimensions readout, `Reload`, and `Open Externally`.
- **Built-In Export (`File → Export → PDF / PNG / JPG / HTML`)**:
  - Multi-page PDF/image preview modal with exact **Paper size** (`A4` / `Letter`), **Orientation**, **Page ranges** (`1-3, 5`), `<!-- pb -->` page breaks, 6-slot Left/Center/Right **headers & footers** (text tokens + `PNG`/`JPG` images) with subtle edge-free divider lines, watermarks, and thumbnails.
- **Modular Export Extensions (`Extensions → Manage Exporters...`)**:
  - Install additional formats on demand from **`firegong/SuperMark-extensions`**: **HWPX (`.hwpx`)**, **Word (`.docx`)**, **EPUB (`.epub`)**, **Standalone HTML (Pandoc)**, **Obsidian Markdown (`.md`)**, **Interactive Slides (`.html`)**, **Styled Web Article (`.html`)**, and **AsciiDoc (`.adoc`)**. Installed exporters appear dynamically under **File → Export** and in the **Command Palette**.
- **External Tool Paths (`Settings → General / Diagrams`)**: Auto-detects `pandoc`, `java`, `plantuml`, `d2`, `graphviz` (`dot`), and `git` with connection status indicators and manual path overrides.
- **Slide Preview (`View → Slide Preview`) & Unclipped Printing (`Ctrl+P`)**.

---

### 8. Themes, Typography, Templates, Extensions & About / Licenses

- **Paired Themes & Typography**:
  - Ships with the built-in **SuperMark** Light/Dark theme pair; install paired Light & Dark theme extensions via **Extensions → Manage Theme...** (single-mode themes are filtered out, and a dual-mode starter generator creates `supermark-theme-sample.js`), then switch **View → Light Mode / Dark Mode**.
  - Customize UI & Sidebar fonts (`window.uiFontSize`, `window.uiFontFamily`, `window.sidebarFontSize`, `window.sidebarFontFamily`), editor fonts, and preview CSS typography per theme in **Settings**.
- **Clipboard Image Paste, Templates & Text Replacements**: Paste clipboard images directly to `assets/` (or `${documentBaseName}` / `.textbundle`), create documents from `.md` templates (`File → New from Template...` with `{{date}}`, `{{title}}`, `{{cursor}}`, etc.), and configure symbol replacements or custom `editor.keybindings`.
- **Modular Extensions (`Manage Theme`, `Manage Parsers`, `Manage Exporters`) & Developer API**:
  - Manage paired themes, optional parsers, and export extensions from `firegong/SuperMark-extensions` (`https://github.com/firegong/SuperMark-extensions.git`), or write custom `supermark-*.js` scripts (`MarkEdit.registerTheme`, `MarkEdit.registerMarkdownRenderer`, `MarkEdit.registerExporter`, `MarkEdit.secretStorage`). Legacy `MarkEdit-app/extensions` and `SuperMark-export-extensions` registry URLs in `extensions.json` migrate automatically.
  - Open **SuperMark → About SuperMark** to view the version badge and `firegong` author attribution/artwork, and **Help → Licenses...** for full MIT, font, and third-party open-source notices.

---

### 9. Keyboard Shortcuts Reference

| Action | Shortcut (`Windows 11`) |
| --- | --- |
| New / Open / Save / Save As | `Ctrl+N`, `Ctrl+O`, `Ctrl+S`, `Ctrl+Shift+S` |
| New Tab / Close Tab / Reopen Closed Tab | `Ctrl+T`, `Ctrl+Alt+W`, `Ctrl+Shift+T` |
| Switch Tabs | `Ctrl+Tab`, `Ctrl+PageDown`, `Ctrl+PageUp` |
| Quick Open (`File`, `@heading`, `:line`) / Command Palette | `Ctrl+Alt+P`, `F1` |
| Split View / Preview | `Ctrl+Shift+P`, `Ctrl+Shift+V` |
| Toggle Sidebar / Explorer / Search in Files | `Ctrl+Shift+B` (`Ctrl+B`), `Ctrl+Shift+E`, `Ctrl+Shift+F` |
| Find / Replace / Go to Line | `Ctrl+F`, `Ctrl+H`, `Ctrl+G` |
| Table of Contents / Document Statistics | `Ctrl+Shift+O`, `Ctrl+Shift+I` |
| Settings | `Ctrl+,` |
| Export / Print | **File → Export** / `Ctrl+P` |

---

## Repository Structure

```text
SuperMark/
├── README.md                                 # Project overview & v1.0.0 User Guide (English)
├── README.ko.md                              # Project overview & v1.0.0 User Guide (Korean)
├── README.ja.md, README.zh-CN.md, README.zh-TW.md, README.es.md, README.fr.md, README.de.md
│                                             # Translations (Japanese, Chinese, Spanish, French, German)
├── LICENSE                                   # MIT License
├── .github/workflows/                        # CI and release workflows (Windows 11)
├── packages/
│   └── core-editor/                          # CoreEditor (CodeMirror 6, Hybrid View, Chrome UI, ts-gyb codegen)
│       ├── src/chrome/                       # Top toolbar, Tabs, Sidebar, Bookmarks, Git Graph, Graph, Settings, About
│       └── src/modules/                      # Markdown/SuperMark renderers, diagram plugins, completions
├── src-tauri/                                # Native host (Rust / Tauri v2)
│   ├── src/bridge/                           # Native↔Web bridge dispatcher, generated DTOs, SecretStorage
│   ├── src/citations.rs                      # BibTeX (.bib) & CSL-JSON indexer
│   ├── src/code_exec.rs                      # Opt-in code chunk runner & .cache/<label> disk cache
│   ├── src/diagrams/                         # Local CLI / Kroki diagram renderer & Java/tool resolver
│   ├── src/document/                         # Session state, encodings, TextBundle/TextPack, versions, watcher
│   ├── src/extensions/                       # User JS/CSS extensions & registry installer
│   ├── src/git.rs                            # Git status, diff, commit, branches, stash, remote sync, clone, graph
│   ├── src/hwpx.rs                           # Native OWPML (.hwpx) generator
│   ├── src/knowledge.rs                      # Backlinks, nested #tags, Knowledge Graph, link refactor, diagnostics
│   ├── src/licenses.rs                       # SuperMark & third-party open-source license notices
│   ├── src/markdown.rs                       # Fast native Rust SuperMark Format parser
│   ├── src/menu/                             # Native menus & dynamic parser/exporter routing
│   ├── src/pages.rs                          # Optional .pages exporter module
│   ├── src/pandoc.rs                         # Pandoc exporter (DOCX/EPUB/HTML + --citeproc)
│   ├── src/pdf.rs                            # Multi-page PDF / PNG / JPG exporter
│   ├── src/platform_integration.rs           # Windows 11 Explorer integration
│   ├── src/search.rs                         # Workspace Search & Replace in Files
│   ├── src/settings/                         # UserSettings & live settings.json synchronization
│   ├── src/templates.rs                      # Document templates backend
│   └── src/updates.rs                        # In-app updater handler
└── scripts/                                  # Build and automation utilities
```

---

## Build & Verification

### 1. `CoreEditor` frontend bundle build and test
```bash
cd packages/core-editor
yarn install
yarn build         # ESLint + TypeScript check + bundled HTML & static assets (dist/)
yarn test:features # Run feature regression suites (test/frontend & core feature suites)
yarn test          # Run full CoreEditor Jest test suites
```

### 2. Tauri v2 (Rust) native host test and build
```bash
cargo test --manifest-path src-tauri/Cargo.toml      # Run Rust unit tests (173 tests)
cargo build --release --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
```

---

## License & Credits

- Author: **firegong** (MIT License)
- Upstream project: [MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit) (MIT License, Copyright (c) 2023 cyanzhong and contributors)
- See `LICENSE`, `THIRD_PARTY_NOTICES.md`, or **Help → Licenses...** inside the app for full license and third-party notices.
