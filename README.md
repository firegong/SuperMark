# SuperMark

**SuperMark** is a cross-platform (macOS + Windows) markdown editor inspired by **[MarkEdit](https://github.com/MarkEdit-app/MarkEdit)** and newly developed with **Tauri v2 (Rust + WebView2 / WKWebView)**.

SuperMark was created to showcase and test **SuperMark Format** — a unified markdown dialect that collects the best syntax from MultiMarkdown 6, Pandoc, markdown-it, and Obsidian. See the [SuperMark Format repository](https://github.com/firegong/Markdown-Super-Set-Format) for the full specification.

---

## What's New in v0.5.0

- **Bottom Status Bar**: Interactive `Ln X, Col Y` (Go To Line), live `CRLF`/`LF`/`CR` line-ending switcher, encoding display, language indicator, and word/character count (Statistics popover).
- **Multi-Page PDF / PNG / JPG / HTML Export**: Paginated PDF/image preview dialog (`A4`/`Letter`, orientation, custom page ranges) with `<!-- pb -->` page breaks and `only-pdf` / `only-html` format conditions.
- **Copy-Friendly Callout Symbols**: `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, and `> [!CAUTION]` render crisp Unicode character symbols (`ⓘ`, `✦`, `‼︎`, `⚠︎`, `⊘`) so copying from preview preserves alert icons cleanly in Google Docs, Word, and Notion.
- **Full SuperMark Caption Guidelines**: Consistent numbered/labeled captions across all 4 block types — **diagrams, tables, code blocks, and figures**.
- **External Change 3-Way Merge & Keychain/DPAPI Secrets**: Conflict-preserving 3-way merge (`Use Mine` / `Use Disk` / `Keep Both`), deleted/renamed file guard, and OS-protected extension secret storage.
- **Find Preview Sync & Source Files**: Navigating Find matches in **Split** or **Markdown View** scrolls and highlights the rendered preview; plain-text and source files (`.rs`, `.py`, `.ts`, `.c`, etc.) open cleanly with syntax-highlighted preview.

---

## Core Highlights

- **Lightweight native shell**: combines macOS `WKWebView` / Windows `WebView2` with a Rust (`Tauri v2`) native host instead of Electron.
- **Proven editor engine (`CoreEditor`)**: CodeMirror 6 + Lezer Markdown editor core with live inline preview (`livePreview`) and the `markedit-api` extension runtime.
- **Complete document lifecycle (`DocumentManager`)**:
  - Auto-detection and preservation of encodings (`UTF-8`, `UTF-8 BOM`, `UTF-16LE`, `UTF-16BE`, `EUC-KR/CP949`) and line endings (`CRLF`/`LF`/`CR`)
  - Direct open/save of `.textbundle` directories and `.textpack` archives (`File → Open TextBundle...`, drag-and-drop)
  - Real-time external file change watcher (`notify`), hot-exit crash recovery, local Version History (`Versions/` with automatic retention cleanup), 3-way merge on conflicts, and unsaved close guard
- **OS-protected extensions & built-in updater**:
  - `scripts/*.js` and `styles/*.css` auto-injection, `MarkEdit.secretStorage` protected via Windows DPAPI / macOS Keychain, GitHub registry extension browser, and signed in-app self-updates (`latest.json`).

---

## User Guide (v0.5.0)

### 1. Workspace, Sidebar, Split Preview & Status Bar

![SuperMark v0.5.0 Split Preview, Outline Sidebar and Status Bar](docs/images/01-split-preview.png)

- **Open Files, TextBundles, or Folders**:
  - Open Markdown (`.md`), plain text (`.txt`), source code files (`.rs`, `.py`, `.ts`, `.js`, `.c`, `.cpp`, `.json`, `.yaml`, etc.), or `.textbundle` / `.textpack` packages via **File → Open...** (`Cmd/Ctrl+O`), **File → Open TextBundle...**, or drag-and-drop directly onto the window.
  - Open an entire project workspace via **File → Open Folder...**. Unsupported binary files are filtered/blocked from corrupting the active session.
- **Activity Bar & Sidebar Panels**:
  - Toggle the sidebar with `Cmd/Ctrl+Shift+B` (or `Cmd/Ctrl+B` in the editor). Switch between **Explorer** (`Cmd/Ctrl+Shift+E`), **Outline** (live heading tree), **Search in Files** (`Cmd/Ctrl+Shift+F`), and **Source Control (Git)**.
- **View Modes & Scroll Sync**:
  - Switch between **Editor**, **Split Preview** (`Cmd/Ctrl+Shift+P`), and **Markdown View** (`Cmd/Ctrl+Shift+V`) from the **View** menu.
  - Editor and preview scroll symmetrically and realign cleanly even when jumping through Find matches.
- **Interactive Status Bar**:
  - Bottom-left displays document language (`Markdown` or source language).
  - Bottom-right provides clickable **`Ln X, Col Y`** (Go To Line), **`LF`/`CRLF`/`CR`** (click to switch line endings), **`UTF-8`** encoding, and **`N words`** (Document Statistics popover).

---

### 2. SuperMark Format: Callouts, Captions, Diagrams & Math

![SuperMark Format Callouts, Captions, Code Block and TabSet Showcase](docs/images/03-supermark-showcase.png)

- **Selectable Markdown Parsers**: Choose **SuperMark Format**, **Extended**, **GFM**, or **CommonMark** in the **View** menu or **Settings**.
- **Copy-Friendly Callout Symbols**:
  - Write `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]` (or Obsidian aliases and `+`/`-` foldable alerts like `> [!tip]+`).
  - Headers render copy-friendly Unicode character symbols (`ⓘ`, `✦`, `‼︎`, `⚠︎`, `⊘`) rather than inline SVGs, so pasting into Google Docs, Word, or Notion keeps the symbol intact.
- **SuperMark Caption Guidelines (4 Block Types)**:
  - Enable under **Settings → Preview → SuperMark Caption Guidelines** to render consistent captions for **diagrams**, **tables**, **code blocks**, and **figures**:
    - Comment attributes: `<!-- diagram title="..." -->`, `<!-- table title="..." -->`, `<!-- code title="..." -->`, `<!-- figure title="..." -->`
    - Pre-caption lines (`Diagram:`, `Table:`, `Code:`, `Figure:` or Korean `도표:`, `표:`, `코드:`, `그림:`)
    - Inline/attribute syntax (`{title="..."}` / `{caption="..."}`) and post-captions (`[Diagram: ...]`)
- **Diagrams, Math & One-Click Copy**:
  - Render **Mermaid**, **PlantUML**, **D2**, **Graphviz (`dot`)**, **draw.io**, and **LaTeX** (`$...$`, `$$...$$`).
  - Diagram cards include **`Source`** (view/copy diagram code with a top-right `Copy` button) and **`Copy Image`** (copy rendered PNG directly to clipboard). Regular images also provide a hover **`Copy`** button, and preview text copy omits `#` heading anchors cleanly.
  - Configure local CLI tools (`plantuml`, `d2`, OpenJDK path) or a Kroki server in **Settings → General → Diagrams**, and click **Check Local Tools** to verify.
- **Keyboard Keys, TabSets & Format Conditions**:
  - Render keycaps via `kbd:[Ctrl+S]` or `<kbd>Ctrl</kbd>` without escaping ordinary `[brackets]`.
  - Use `::::{.tabset}` / `:::{.tab title="..."}` for tabbed blocks, `<!-- pb -->` for PDF page breaks, and `.only-pdf` / `.only-html` blocks for export-specific content.

---

### 3. Dark Mode, VS Code Find/Replace & Quick Navigation

![Dark Mode with Explorer and VS Code Find & Replace Bar](docs/images/02-dark-mode-find.png)

![Table of Contents Quick Navigation Popover](docs/images/04-toc-popover.png)

- **Find & Replace (`Cmd/Ctrl+F`, `Cmd/Ctrl+H`)**:
  - VS Code-style unified Find & Replace inputs with **Match Case (`Aa`)**, **Whole Word (`ab`)**, **Regular Expression (`.*`, including `$0` / capture group replacement)**, **Find in Selection**, and live match counter.
  - Stepping through matches (`Enter` / `Shift+Enter` / arrow buttons) automatically scrolls and highlights the matching block in **Split Preview** and **Markdown View**.
- **Quick Popovers**:
  - **Table of Contents** (`Cmd/Ctrl+Shift+O`): Filterable heading list for instant jumps.
  - **Document Statistics** (`Cmd/Ctrl+Shift+I`): Character, word (with CJK support), and line counts.
  - **Go to Line** (`Cmd/Ctrl+G`): Direct line jump (also clickable from Status Bar).
- **Light / Dark Themes**:
  - Switch appearance (`System`, `Light`, `Dark`) and paired editor/preview themes under **Settings → General** or **View → Toggle Dark / Light Theme**.

---

### 4. Search in Files, Git Panel & File Integrity

![Search in Files Across Workspace](docs/images/05-search-in-files.png)

![Source Control Git Sidebar Panel](docs/images/06-git-panel.png)

- **Search in Files (`Cmd/Ctrl+Shift+F`)**: Search across all supported text/markdown files in the open folder with case, whole-word, and regex options, preview matching lines, and run **Replace All**.
- **Built-in Source Control (Git)**: View current branch and ahead/behind state, inspect **Staged Changes** and **Changes**, stage/unstage/discard files, view inline diffs, and commit directly from the sidebar.
- **External Change Guard & 3-Way Merge**:
  - Clean open files reload automatically when modified externally on disk.
  - If you have unsaved edits when a file changes externally, SuperMark opens a **3-Way Merge** dialog letting you resolve each conflict chunk (`Use Mine`, `Use Disk`, `Keep Both`) or compare diffs cleanly.
  - External deletions or renames trigger a recovery prompt (**Save As**, **Keep Open**, or **Close**).

---

### 5. Multi-Page PDF, Image & HTML Export

![Export as PDF and Image Modal](docs/images/07-pdf-export-modal.png)

- Open **File → Export** to export cleanly rendered documents as **PDF**, **PNG**, **JPG**, or **HTML**:
  - Choose **Paper size** (`A4` / `Letter`), **Orientation** (`Portrait` / `Landscape`), **Page ranges** (`1-3, 5`), and inspect live page thumbnails before saving.
  - `<!-- pb -->` / `<!-- pagebreak -->` markers insert explicit page breaks, and `outputFormat` switches (`only-pdf` vs `only-html`) tailor output automatically.

---

### 6. Image Paste, Settings, Keybindings & Extensions

![Settings Assistant Tab: Image Paste and Text Replacements](docs/images/08-settings-assistant.png)

![Settings Preview Tab: SuperMark Caption Guidelines and Theme Customizer](docs/images/09-settings-preview.png)

- **VS Code-Style Clipboard Image Paste**:
  - Press `Cmd/Ctrl+V` with a screenshot or copied image. SuperMark saves `image.png`, `image-1.png`, … into your configured folder (default `assets/` next to the document, or bundle root for `.textbundle`) and inserts `![alt](assets/image.png)`.
  - Configure destination tokens (`assets`, `.`, `images/${documentBaseName}`) in **Settings → Assistant → Image Paste → Image Folder**.
- **Text Replacements & Custom Keybindings**:
  - Instant symbol replacements (`->` → `→`, `!=` → `≠`), snippet triggers (`/date`, `/todo`, `/table`, `/puml`), and VS Code-style shortcut overrides in **Settings → Assistant** and **Settings → Editor**.
- **Preview Theme & Caption Settings**:
  - Customize fonts, sizes, weights, and colors across 16 built-in themes (including **SuperMark Light / Dark**), and toggle **SuperMark Caption Guidelines** in **Settings → Preview**.
- **Extensions & Self-Updater**:
  - Install community extensions, configure `scripts/*.js` / `styles/*.css`, store extension tokens securely via DPAPI/Keychain, and check for signed updates via **SuperMark → Check for Updates...**.

---

### 7. Keyboard Shortcuts Reference

| Action | Shortcut (`macOS` / `Windows`) |
| --- | --- |
| New / Open / Save / Save As | `Cmd/Ctrl+N`, `Cmd/Ctrl+O`, `Cmd/Ctrl+S`, `Cmd/Ctrl+Shift+S` |
| Split Preview / Markdown View | `Cmd/Ctrl+Shift+P`, `Cmd/Ctrl+Shift+V` |
| Toggle Sidebar / Explorer / Search in Files | `Cmd/Ctrl+Shift+B` (`Cmd/Ctrl+B`), `Cmd/Ctrl+Shift+E`, `Cmd/Ctrl+Shift+F` |
| Find / Replace / Go to Line | `Cmd/Ctrl+F`, `Cmd/Ctrl+H`, `Cmd/Ctrl+G` |
| Table of Contents / Document Statistics | `Cmd/Ctrl+Shift+O`, `Cmd/Ctrl+Shift+I` |
| Toggle Dark / Light Theme | **View → Toggle Dark / Light Theme** |
| Settings | `Cmd/Ctrl+,` |
| Export (PDF / PNG / JPG / HTML) / Print | **File → Export** / `Cmd/Ctrl+P` |

---

## Repository Structure

```text
SuperMark/
├── README.md                                 # Project overview and v0.5.0 user guide (English)
├── README.ko.md                              # Korean version
├── LICENSE                                   # MIT License
├── .github/workflows/                        # CI and release pipelines (Windows & macOS)
├── docs/                                     # SDLC artifacts & screenshots
│   ├── 01-requirements/                      # Feasibility analysis and SRS
│   ├── 02-architecture/                      # System architecture and Native↔Web RPC spec
│   ├── 03-design/                            # Lifecycle, parsers/preview, themes, v0.6+ PKM designs
│   ├── 04-roadmap/                           # Implementation roadmap and rendering performance plan
│   ├── 05-testing/                           # Test and verification plans
│   ├── 06-release/                           # Release and updater procedure
│   └── images/                               # v0.5.0 User Guide screenshots
├── packages/
│   └── core-editor/                          # CoreEditor (CodeMirror 6 + Fluent Chrome UI + ts-gyb codegen)
├── src-tauri/                                # Native host (Rust / Tauri v2)
│   ├── src/bridge/                           # Bidirectional bridge dispatcher, generated DTOs, SecretStorage
│   ├── src/diagrams/                         # Local CLI / Kroki diagram rendering and tool resolver
│   ├── src/document/                         # Document session, encoding, TextBundle/TextPack, versions, watcher
│   ├── src/extensions/                       # User script (.js) / style (.css) loader & registry downloader
│   ├── src/menu/                             # Native menu bar and shortcut router
│   ├── src/settings/                         # EditorConfig and settings.json manager
│   ├── src/pdf.rs                            # Multi-page PDF / PNG / JPG export backend
│   ├── src/git.rs                            # Sidebar Git integration
│   ├── src/search.rs                         # Workspace Search & Replace in Files
│   └── src/updates.rs                        # In-app updater handler
└── scripts/                                  # Build and automation utilities
```

---

## Build & Verification

### 1. `CoreEditor` frontend bundle build and test
```bash
cd packages/core-editor
yarn install
yarn test        # Run Jest suites
yarn build       # ESLint + TypeScript check + single HTML bundle (dist/index.html)
```

### 2. Tauri v2 (Rust) native host test and build
```bash
cd src-tauri
cargo test       # Encoding, TextBundle/TextPack, bridge, version history, diagrams, search, PDF tests
cargo build --release
```

---

## License & Credits

- Reference project: [MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit) (MIT License, Copyright (c) cyanzhong and contributors)
- SuperMark is inspired by MarkEdit and newly developed with Tauri v2.
- See `LICENSE` for the full license and third-party notices.
