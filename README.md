# SuperMark

**SuperMark** is a cross-platform (macOS + Windows) markdown editor inspired by **[MarkEdit](https://github.com/MarkEdit-app/MarkEdit)** and newly developed with **Tauri v2 (Rust + WebView2 / WKWebView)**.

SuperMark combines a lightweight native shell with **CoreEditor (CodeMirror 6)**, **SuperMark Format**, and local-first PKM/publishing workflows — unifying tabbed editing, live `Hybrid View`, Knowledge Graph navigation, BibTeX/CSL citations, Pandoc export, diagrams, and executable code chunks in one fast desktop app.

See [README.ko.md](README.ko.md) for the Korean user guide, and the [SuperMark Format repository](https://github.com/firegong/Markdown-Super-Set-Format) for the full markup specification.

---

## Highlights & What's New (`v0.8.0`)

- **Four Unified View Modes (`View` Menu)**: Switch seamlessly between **Edit**, **Hybrid View** (Typora/Obsidian-style WYSIWYG editing with interactive tables, images, diagrams, math, callouts, and `![[note]]` embeds), **Preview**, and **Split View** (with bidirectional scroll + Find sync).
- **PKM & Knowledge Graph**: Indexed workspace **Backlinks**, hierarchical **Nested `#parent/child` Tags** (with workspace rename), interactive **Knowledge Graph** (Workspace / Local 1-hop & 2-hop), **Daily Notes & Calendar**, automatic link refactoring on `.md` rename, side-by-side **Reference Note Pane**, and **Workspace Link & Asset Check** diagnostics.
- **Academic Citations & One-Click Publishing**: `.bib` / CSL-JSON `@citekey` autocomplete, automatic inline citation & `#bib-` bibliography rendering, Pandoc export (**DOCX**, **EPUB**, **HWPX**, Standalone HTML with `--citeproc`), **Presentation Slide Preview**, and multi-page **PDF / PNG / JPG / HTML** export.
- **Writing Velocity & Visual Editing**: Multi-tab workspace with session persistence, **Quick Open (`Ctrl/Cmd+Alt+P`)**, **Command Palette (`F1`)**, **Slash Commands (`/`)**, **Word Completions (`suggestWhileTyping`)**, **Selection Toolbar**, **YAML Frontmatter Properties Card**, **Visual Table Editor** + Excel/TSV table paste, and Line/Sentence/Paragraph **Focus Mode**.
- **SuperMark Format Execution & Caching**: Opt-in code chunk execution (`{python run}`, `{node run}`, `{sh run}` when both `execute: true` frontmatter and Settings toggle are enabled), `.cache/<label>` disk/memory caching, diagram `format: png` support, CSS viewport virtualization for large documents, unclipped Editor/Hybrid printing, and live `settings.json` reload.

---

## Core Architecture Overview

- **Native Shell (Tauri v2 / Rust)**: Uses macOS `WKWebView` / Windows `WebView2` instead of Electron, backed by Rust modules for document sessions, workspace search, Git, knowledge graph indexing, citations, Pandoc, PDF rendering, and diagram CLI execution.
- **CodeMirror 6 Core (`CoreEditor`)**: Lezer Markdown parsing with `livePreview` (`Hybrid View`), CodeMirror extension runtime (`MarkEdit` API), and a single-file bundled frontend (`dist/index.html`).
- **Complete Document Lifecycle (`DocumentManager`)**:
  - Automatic detection and preservation of encodings (`UTF-8`, `UTF-8 BOM`, `UTF-16LE`, `UTF-16BE`, `EUC-KR/CP949`) and line endings (`CRLF`/`LF`/`CR`)
  - Native `.textbundle` directories and `.textpack` archives (`File → Open TextBundle...`, drag-and-drop)
  - Real-time external file & `settings.json` watcher (`notify`), hot-exit crash recovery, local `Versions/` history with automatic retention cleanup, and interactive **3-Way Merge** on external edit conflicts
- **OS-Protected Extensions & Updater**: Auto-loaded `scripts/*.js` / `styles/*.css`, Windows DPAPI / macOS Keychain `MarkEdit.secretStorage`, GitHub extension registry browser, and signed in-app auto-updates (`latest.json`).

---

## User Guide (v0.8.0)

### 1. Workspace, Tabs, 4 View Modes & Status Bar

![SuperMark Split View, Outline Sidebar and Status Bar](docs/images/01-split-preview.png)

- **Open Files, Folders, TextBundles, Templates & Daily Notes**:
  - Open Markdown (`.md`), plain text (`.txt`), source code files (`.rs`, `.py`, `.ts`, `.js`, `.c`, `.cpp`, `.json`, `.yaml`, etc.), or `.textbundle` / `.textpack` packages via **File → Open...** (`Cmd/Ctrl+O`), **File → Open TextBundle...**, or drag-and-drop onto the window.
  - Open a workspace folder via **File → Open Folder...** (includes dot-prefixed folders such as `.obsidian` or `.github`). Unsupported binary files are safely blocked from corrupting the active session.
  - Right-click any item in the Explorer tree for VS Code-style file operations (**New File**, **New Folder**, **Rename**, **Delete**, **Open as Reference Note**, **Reveal in File Manager**).
- **Document Tabs & Session Restoration**:
  - Work across multiple files with top browser-style tabs preserving each tab's CodeMirror scroll position, undo stack, and dirty state.
  - Use `Cmd/Ctrl+T` (New Tab), `Ctrl+Alt+W` (Close Tab), `Cmd/Ctrl+Shift+T` (Reopen Closed Tab), `Ctrl+Tab` / `Ctrl+PageDown` / `Ctrl+PageUp` (switch tabs), or right-click tabs to pin/close others. **General → Startup Behavior → Last Session** restores your open tabs automatically.
- **Activity Bar & Sidebar Panels**:
  - Toggle the sidebar with `Cmd/Ctrl+Shift+B` (or `Cmd/Ctrl+B`). Switch between **Explorer** (`Cmd/Ctrl+Shift+E`), **Outline** (heading tree), **Backlinks & `#tags`**, **Search in Files** (`Cmd/Ctrl+Shift+F`), and **Source Control (Git)**.
- **4 Unified View Modes (`View` Menu)**:
  - **Edit**: Pure CodeMirror 6 source editor.
  - **Hybrid View**: Live inline preview inside the editor — inactive lines hide formatting markers (`#`, `**`, `*`, `~~`, `` ` ``, link URLs) and show visual quote bars, interactive tables with hover controls (`+ Row`, `+ Col`, `Align`, `Edit`), images, diagrams, `![[note]]` embeds, math, callouts, and clickable task checkboxes.
  - **Preview** (`Cmd/Ctrl+Shift+V`): Full-window rendered view.
  - **Split View** (`Cmd/Ctrl+Shift+P`): Side-by-side editor and live preview with bidirectional scroll sync (**View → Sync Preview Scroll**) and synchronized Find highlight scrolling.
- **Interactive Bottom Status Bar**:
  - Bottom-left shows current document language (`Markdown` or source code language).
  - Bottom-right shows clickable **`Ln X, Col Y`** (Go to Line), **`LF`/`CRLF`/`CR`** (click to change line endings), encoding (`UTF-8`, etc.), reading time (`~N min read`), and word/goal progress (click to open Statistics or set a document word-count goal).

---

### 2. Keyboard Velocity, Slash Commands, Table Editor & Completions

- **Quick Open (`Ctrl+Alt+P`) & Command Palette (`F1`)**:
  - Press `Ctrl+Alt+P` to fuzzy-jump across workspace files (type `@heading` to jump to headings inside the current note, or `:line` to jump to a line number).
  - Press `F1` (or type `>` in Quick Open) to search and execute any editor, view, PKM, tab, or export command alongside its current shortcut badge.
- **Slash Commands (`/`) & Word Completions**:
  - Type `/` at the start of a line or after whitespace to insert headings, callouts, Mermaid/PlantUML/D2/Graphviz diagrams, math blocks, tables, `TabSet`, captions, or page breaks.
  - Enable **Settings → Assistant → Suggest While Typing** (`assistant.wordsInDocument`) for automatic in-document word suggestions while typing (or trigger explicitly anytime).
- **Selection Toolbar & Frontmatter Card**:
  - Selecting text opens a floating formatting toolbar (Bold, Italic, Code, Link, Strikethrough, Quote; toggleable in **Settings → Assistant → Selection Toolbar**).
  - YAML frontmatter renders as an interactive **Properties Card** at the top of the editor (`title`, `author`, `date`, `tags`, `execute`, etc.) while keeping custom keys intact.
- **Visual Table Editor & Excel/TSV Paste**:
  - Inside Markdown tables, `Tab` / `Shift+Tab` / `Enter` navigate cells cleanly and auto-align East-Asian wide characters while preserving SuperMark `^^` (vertical) and `<<` (horizontal) cell merges.
  - Pasting HTML tables (from Excel, web pages, Notion) or TSV data automatically converts to a formatted Markdown table (`Cmd/Ctrl+Shift+V` pastes plain text instead).

---

### 3. SuperMark Format: Callouts, Captions, Diagrams, Execution Chunks & Citations

![SuperMark Format Callouts, Captions, Code Block and TabSet Showcase](docs/images/03-supermark-showcase.png)

- **Markdown Parsers**: Switch between **SuperMark Format**, **Extended**, **GFM**, and **CommonMark** in the **View** menu or **Settings**.
- **Copy-Friendly Callout Symbols**:
  - `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]` (plus Obsidian aliases and foldable `> [!tip]+` / `> [!bug]-` syntax) render crisp Unicode symbols (`ⓘ`, `✦`, `‼︎`, `⚠︎`, `⊘`) so copying from preview preserves callout icons cleanly in Word, Google Docs, and Notion. Tables nested inside blockquotes automatically adapt to the quote background theme.
- **SuperMark Caption Guidelines (4 Block Types)**:
  - Toggle in **Settings → Preview → SuperMark Caption Guidelines** for unified numbering and labels across **diagrams**, **tables**, **code blocks**, and **figures**:
    - Comment metadata: `<!-- diagram title="..." -->`, `<!-- table title="..." -->`, `<!-- code title="..." -->`, `<!-- figure title="..." -->`
    - Pre/post captions: `Diagram:` / `Table:` / `Code:` / `Figure:` (or `도표:` / `표:` / `코드:` / `그림:`), `[Diagram: ...]`, and inline `{title="..."}` / `{caption="..."}`.
- **Diagrams (`SVG` & `format: png`) & LaTeX Math**:
  - Renders **Mermaid**, **PlantUML**, **D2**, **Graphviz (`dot`)**, **draw.io**, and **LaTeX** (`$...$`, `$$...$$`).
  - Diagram cards include **`Source`** (with a top-right `Copy` button on the code view) and **`Copy Image`** (copies PNG directly to the clipboard). Hovering regular images shows a **`Copy`** button, and copying headings/text omits `#` markers cleanly.
  - Add `#| format: png` inside a chunk or `{plantuml format=png}` on a fenced block to render the diagram directly as a PNG `<img>` (`plantuml -tpng`, `dot -Tpng`, Kroki `/png/`, or Canvas SVG→PNG rasterization).
  - Configure local `plantuml`, `d2`, OpenJDK (`javaHome`), or a Kroki URL under **Settings → General → Diagrams** and test with **Check Local Tools**.
- **Executable Code Chunks (§13) & `.cache/<label>` Result Caching (§13.5, §14.4)**:
  - Code chunks such as ```` ```{python run} ````, ```` ```{node run} ````, ```` ```{sh run} ````, or ```` ```{pwsh run} ```` run **only when both safeguards are active**:
    1. Document frontmatter includes `execute: true`
    2. **Settings → Preview → Execute Code Chunks** (`preview.enableCodeExecution`) is explicitly enabled (disabled by default)
  - Configure **Code Execution Timeout (s)** (1–60s; default 5s) in Settings. Output is capped at 256 KB.
  - Add `#| label: my_result` (and optionally `#| cache: true`, default `true` on labeled chunks; also supported on `#| cache: true` diagrams) to persist hashed outputs under `<docDir>/.cache/<label>.json`. Editing chunk source automatically invalidates stale cache entries.
- **Academic Citations (`@citekey`)**:
  - Place `.bib` (BibTeX) or `.json` (CSL-JSON) bibliography files inside your workspace folder, type `@` in the editor for live citation key autocomplete, and render inline `(Author, Year)` citations plus an automatic `# References` bibliography section.
- **Keycaps, TabSets & Note Embeds**:
  - Render keyboard shortcuts via `kbd:[Ctrl+S]` or `<kbd>Ctrl</kbd>` without needing to escape normal `[brackets]`.
  - Embed other workspace notes or specific headings with `![[note]]` / `![[note#Heading]]`, build tabs with `::::{.tabset}` / `:::{.tab title="..."}`, insert PDF page breaks with `<!-- pb -->`, and scope blocks via `.only-pdf` / `.only-html`.

---

### 4. Knowledge Graph, Backlinks, Nested Tags, Daily Notes & Diagnostics

- **Backlinks & Nested Tags Panel**:
  - Open the sidebar **Links** tab to browse incoming **Backlinks** (`[[wikilink]]` and Markdown links), **Unlinked Mentions**, and a collapsible **Nested `#parent/child` Tag Tree** (click to filter notes, or rename tags workspace-wide).
- **Interactive Knowledge Graph (`View → Knowledge Graph...`)**:
  - Visualizes workspace notes, links, tags, and orphan nodes with interactive **Workspace**, **Local (1-hop)**, and **Local (2-hop)** modes, search filtering, drag/pan/zoom, neighborhood hover highlighting, and click-to-open navigation.
- **Daily Notes & Calendar (`Ctrl+Alt+D` / `File → Open Today's Daily Note`)**:
  - Automatically creates or opens dated journal notes (`YYYY-MM-DD.md`) in your configured `dailyNotesFolder` (using `dailyNotesTemplate` if present), or browse dates via the interactive Daily Notes calendar modal and Command Palette Previous/Next Day commands.
- **Side-by-Side Reference Note Pane (`View → Toggle Reference Note Pane`)**:
  - Pin any note in a read-only side pane with Rendered/Source toggle while editing your active document (also reachable via right-click → **Open as Reference Note** in Explorer).
- **Automatic Link Refactoring & Workspace Link/Asset Check**:
  - Renaming a `.md` file in the Explorer automatically updates matching `[[wikilink]]` and relative Markdown links across the workspace.
  - Open **View → Workspace Link & Asset Check...** to detect broken wikilinks/links, missing image targets, and unreferenced image files (with safe bulk cleanup of orphan assets).

---

### 5. Find & Replace, Quick Navigation, Focus Mode & Themes

![Dark Mode with Explorer and VS Code Find & Replace Bar](docs/images/02-dark-mode-find.png)

![Table of Contents Quick Navigation Popover](docs/images/04-toc-popover.png)

- **VS Code-Style Find & Replace (`Cmd/Ctrl+F`, `Cmd/Ctrl+H`)**:
  - Unified Find/Replace bar with **Match Case (`Aa`)**, **Whole Word (`ab`)**, **Regular Expression (`.*`, supporting `$0`/`$1` group replacements)**, **Find in Selection**, and match counter. Stepping through matches scrolls and highlights **Split View** and **Preview** in lockstep.
- **Quick Popovers**:
  - **Table of Contents** (`Cmd/Ctrl+Shift+O`), **Document Statistics** (`Cmd/Ctrl+Shift+I`), and **Go to Line** (`Cmd/Ctrl+G`).
- **Focus Mode Scopes**:
  - **View → Toggle Focus Mode** dims inactive context outside the current **Line**, **Sentence**, or **Paragraph** (**Settings → Editor → Focus Mode Scope**).
- **Paired Themes & Live `settings.json` Editing**:
  - Choose a single theme family (including **SuperMark**, GitHub, Xcode, Winter is Coming, Minimal, Rosé Pine, etc.) and switch Light/Dark cleanly via **View → Light Mode / Dark Mode**.
  - Manual edits to `settings.json` on disk are watched by `ExternalFileWatcher` and live-synced to all open windows without requiring an app restart.

---

### 6. Search in Files, Git Panel & File Integrity

![Search in Files Across Workspace](docs/images/05-search-in-files.png)

![Source Control Git Sidebar Panel](docs/images/06-git-panel.png)

- **Search in Files (`Cmd/Ctrl+Shift+F`)**: Search across supported workspace files with case, whole-word, and regex filters, jump to matching lines, or run workspace **Replace All**.
- **Built-in Source Control (Git)**: Inspect branch & ahead/behind counters, **Staged Changes** / **Changes**, stage/unstage/discard files, inspect inline diffs, and commit directly from the sidebar.
- **External Change Guard & 3-Way Merge**:
  - Unmodified documents reload automatically on disk changes.
  - Modified documents prompt an interactive **3-Way Merge** (`Use Mine`, `Use Disk`, `Keep Both`) or diff comparison; external deletions/renames offer **Save As**, **Keep Open**, or **Close**.

---

### 7. Multi-Page PDF / Image / HTML Export, Pandoc & Slide Preview

![Export as PDF and Image Modal](docs/images/07-pdf-export-modal.png)

- **PDF / PNG / JPG / HTML Export (`File → Export`)**:
  - Paginated preview dialog with **Paper size** (`A4` / `Letter`), **Orientation** (`Portrait` / `Landscape`), custom **Page ranges** (`1-3, 5`), `<!-- pb -->` page breaks, and live thumbnails.
- **One-Click Pandoc Export (`File → Export → Word / EPUB / HWPX / Standalone HTML`)**:
  - Stages local images, rasterizes Mermaid/PlantUML/D2/Graphviz/draw.io diagrams to PNG, converts callouts, and automatically passes `--citeproc --bibliography=...` when `@citekey` citations and workspace `.bib`/`.json` files are present.
- **Presentation Slide Preview (`View → Slide Preview`)**:
  - Presents any document as a keyboard/fullscreen slide deck split on `---` rules or `h1`/`h2` headings.
- **Unclipped Printing (`Cmd/Ctrl+P`)**:
  - Prints rendered output in **Preview**/**Split View**, and unclipped full-document text in **Edit**/**Hybrid View** without CodeMirror viewport truncation.

---

### 8. Image Paste, Templates, Custom Keybindings & Extensions

![Settings Assistant Tab: Image Paste and Text Replacements](docs/images/08-settings-assistant.png)

![Settings Preview Tab: SuperMark Caption Guidelines and Theme Customizer](docs/images/09-settings-preview.png)

- **Clipboard Image Paste**:
  - `Cmd/Ctrl+V` with a clipboard image saves `image.png`, `image-1.png`, … into your configured folder (`assets/`, `.`, `images/${documentBaseName}`, or `.textbundle` root) and inserts `![alt](assets/image.png)`.
- **Document Templates (`File → New from Template...`)**:
  - Load workspace/user `.md` templates or built-in templates supporting `{{date}}`, `{{time}}`, `{{datetime}}`, `{{title}}`, `{{filename}}`, and `{{cursor}}` placeholders.
- **Custom Keybindings & Text Replacements**:
  - Instant symbol replacements (`->` → `→`, `!=` → `≠`), user-editable `editor.keybindings` in **Settings → Editor**, and customizable per-theme preview typography under **Settings → Preview**.
- **Extensions & Self-Updater**:
  - Auto-load `scripts/*.js` / `styles/*.css`, browse GitHub extension registries, persist secrets via OS DPAPI/Keychain (`MarkEdit.secretStorage`), and check for signed updates via **SuperMark → Check for Updates...**.

---

### 9. Keyboard Shortcuts Reference

| Action | Shortcut (`macOS` / `Windows`) |
| --- | --- |
| New / Open / Save / Save As | `Cmd/Ctrl+N`, `Cmd/Ctrl+O`, `Cmd/Ctrl+S`, `Cmd/Ctrl+Shift+S` |
| New Tab / Close Tab / Reopen Closed Tab | `Cmd/Ctrl+T`, `Ctrl+Alt+W`, `Cmd/Ctrl+Shift+T` |
| Switch Tabs | `Ctrl+Tab`, `Ctrl+PageDown`, `Ctrl+PageUp` |
| Quick Open (`File`, `@heading`, `:line`) / Command Palette | `Ctrl+Alt+P`, `F1` |
| Open Today's Daily Note | `Ctrl+Alt+D` |
| Split View / Preview | `Cmd/Ctrl+Shift+P`, `Cmd/Ctrl+Shift+V` |
| Toggle Sidebar / Explorer / Search in Files | `Cmd/Ctrl+Shift+B` (`Cmd/Ctrl+B`), `Cmd/Ctrl+Shift+E`, `Cmd/Ctrl+Shift+F` |
| Find / Replace / Go to Line | `Cmd/Ctrl+F`, `Cmd/Ctrl+H`, `Cmd/Ctrl+G` |
| Table of Contents / Document Statistics | `Cmd/Ctrl+Shift+O`, `Cmd/Ctrl+Shift+I` |
| Settings | `Cmd/Ctrl+,` |
| Export / Print | **File → Export** / `Cmd/Ctrl+P` |

---

## Repository Structure

```text
SuperMark/
├── README.md                                 # Project overview & v0.8.0 User Guide (English)
├── README.ko.md                              # Project overview & v0.8.0 User Guide (Korean)
├── LICENSE                                   # MIT License
├── .github/workflows/                        # CI and release workflows (Windows & macOS)
├── docs/                                     # SDLC documentation & user guide screenshots
│   ├── 01-requirements/                      # Feasibility study & SRS
│   ├── 02-architecture/                      # System architecture & Native↔Web RPC spec
│   ├── 03-design/                            # Document lifecycle, preview, theme, PKM & Phase 10 designs
│   ├── 04-roadmap/                           # Implementation roadmap & large-doc performance spec (PERF-001)
│   ├── 05-testing/                           # Test and verification plans
│   ├── 06-release/                           # Release and updater procedure
│   └── images/                               # User guide screenshots
├── packages/
│   └── core-editor/                          # CoreEditor (CodeMirror 6, Hybrid View, Chrome UI, ts-gyb codegen)
│       ├── src/chrome/                       # Tabs, Sidebar, Graph, Daily Notes, Diagnostics, Reference Pane, Settings
│       └── src/modules/                      # Markdown/SuperMark renderers, diagram plugins, completions
├── src-tauri/                                # Native host (Rust / Tauri v2)
│   ├── src/bridge/                           # Native↔Web bridge dispatcher, generated DTOs, SecretStorage
│   ├── src/citations.rs                      # BibTeX (.bib) & CSL-JSON indexer
│   ├── src/code_exec.rs                      # Opt-in code chunk runner & .cache/<label> disk cache
│   ├── src/diagrams/                         # Local CLI / Kroki diagram renderer & Java/tool resolver
│   ├── src/document/                         # Session state, encodings, TextBundle/TextPack, versions, watcher
│   ├── src/extensions/                       # User JS/CSS extensions & registry installer
│   ├── src/git.rs                            # Sidebar Git integration
│   ├── src/knowledge.rs                      # Backlinks, nested #tags, Knowledge Graph, link refactor, diagnostics
│   ├── src/menu/                             # Native menus & accelerators
│   ├── src/pandoc.rs                         # Pandoc exporter (DOCX/EPUB/HWPX/HTML + --citeproc)
│   ├── src/pdf.rs                            # Multi-page PDF / PNG / JPG exporter
│   ├── src/search.rs                         # Workspace Search & Replace in Files
│   ├── src/settings/                         # UserSettings & live settings.json synchronization
│   ├── src/templates.rs                      # Document templates & Daily Notes backend
│   └── src/updates.rs                        # In-app updater handler
└── scripts/                                  # Build and automation utilities
```

---

## Build & Verification

### 1. `CoreEditor` frontend bundle build and test
```bash
cd packages/core-editor
yarn install
yarn test        # Run Jest suites (76 suites / 941 tests)
yarn build       # ESLint + TypeScript check + single HTML bundle (dist/index.html)
```

### 2. Tauri v2 (Rust) native host test and build
```bash
cd src-tauri
cargo test       # Run Rust unit tests (118 tests)
cargo build --release
```

---

## License & Credits

- Reference project: [MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit) (MIT License, Copyright (c) cyanzhong and contributors)
- SuperMark is inspired by MarkEdit and newly developed with Tauri v2.
- See `LICENSE` for the full license and third-party notices.
