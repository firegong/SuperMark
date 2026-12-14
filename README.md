# SuperMark

**SuperMark** is a cross-platform (macOS + Windows) markdown editor inspired by **[MarkEdit](https://github.com/MarkEdit-app/MarkEdit)** and newly developed with **Tauri v2 (Rust + WebView2 / WKWebView)**.

SuperMark was created to showcase and test **SuperMark Format** — a unified markdown dialect that collects the best syntax from MultiMarkdown 6, Pandoc, markdown-it, and Obsidian. See the [SuperMark Format repository](https://github.com/firegong/Markdown-Super-Set-Format) for the full specification.

## Core Highlights

- **Lightweight native shell**: combines macOS `WKWebView` / Windows `WebView2` with a Rust (`Tauri v2`) native host instead of Electron.
- **Proven editor engine (`CoreEditor`)**: runs the CodeMirror 6 + Lezer based GitHub Flavored Markdown editor core and the `markedit-api` extension runtime as-is.
- **Cross-platform Fluent Chrome UI**:
  - Find and replace bar (`Cmd/Ctrl+F`, `Cmd/Ctrl+H` — regex, case sensitivity, whole word, match counter)
  - Real-time filtering table of contents popover (`Cmd/Ctrl+Shift+O`) and document/selection statistics popover with CJK word count (`Cmd/Ctrl+Shift+I`)
  - Go to line (`Cmd/Ctrl+G`), extension prompt modal (`showTextBox`), and floating context menu (`showContextMenu`)
- **Folder sidebar**: recursively scans a folder and shows only markdown files in a tree, with an outline tab for the current document's headings.
- **Complete document lifecycle (`DocumentManager`)**:
  - Multi-encoding auto-detection and preservation (`UTF-8`, `UTF-8 BOM`, `UTF-16LE`, `UTF-16BE`, `EUC-KR/CP949`) and line-ending (`CRLF`/`LF`) preservation
  - Direct open/save of `.textbundle` directories and `.textpack` archives
  - Real-time external file change watching (`notify`), auto-save, hot-exit backup, local file version history (`Versions/`), save confirmation guard before close
- **Local image rendering**: renders relative-path images in the markdown preview relative to the document folder.
- **Extension ecosystem compatibility (`%APPDATA%/SuperMark/` or `~/Library/Application Support/SuperMark/`)**:
  - Auto-injection of `scripts/*.js` and `styles/*.css` (`__prepareScriptContexts__` / `__runScriptWithContext__`)
  - Persistent `MarkEdit.secretStorage` and system clipboard (`arboard`) integration
- **Extensions system (upstream compatible)**:
  - `Extensions` menu: browse (GitHub registry), check for updates, install from URL, open extensions folder, reload extensions
  - `extensions.json` configuration (`$schema`, `registry.url`, `registry.updateBehavior`: quiet/notify/automatic/never)
  - Conditional GET for registry index (`If-None-Match` ETag, 1-hour TTL), sha256 integrity check, `minAppVersion` compatibility check
  - `Notify`: once-a-day update prompt / `Automatic`: silent install then re-inject

---

## User Guide

### 1. Workspace, Sidebar & Split Preview

![SuperMark Split Preview and Outline](docs/images/01-split-preview.png)

- **Open Files or Folders**: Open individual `.md`, `.txt`, `.textbundle`, or `.textpack` files (`Cmd/Ctrl+O`), or open an entire workspace via **File → Open Folder...**.
- **Sidebar Panels**: Toggle the sidebar with `Cmd/Ctrl+Shift+B` (or `Cmd/Ctrl+B` in the editor). Switch between **Explorer** (`Cmd/Ctrl+Shift+E`), **Outline** (document heading tree), **Search in Files** (`Cmd/Ctrl+Shift+F`), and **Git**.
- **View Modes & Parsers**: Switch between **Editor**, **Split Preview** (`Cmd/Ctrl+Shift+P`), and **Markdown View** (`Cmd/Ctrl+Shift+V`) under the **View** menu, and select your parser (**Extended**, **SuperMark Format**, **GFM**, or **CommonMark**).

### 2. Diagrams, Math & One-Click Image Copy

- **Built-in Diagram & Math Engines**: Render **Mermaid**, **PlantUML**, **D2**, **Graphviz (`dot`)**, **draw.io**, and **LaTeX** (`$...$`, `$$...$$`) directly in the preview.
- **Copy Diagrams & Pictures**: Every rendered diagram card provides **`Source`** (toggle source view) and **`Copy Image`** (copy rendered PNG directly to clipboard for Google Docs, Word, or Notion). Regular preview images show a hover **`Copy`** button, and copying preview text automatically omits `#` heading anchors and hidden diagram source code.
- **Local Tools or Kroki Server**: Configure local CLI paths (`plantuml`, `d2`, OpenJDK path) or a Kroki server under **Settings → General → Diagrams**, then click **Check Local Tools** to verify setup.

### 3. Search, Dark Mode & Quick Navigation

![Dark Mode with Explorer and Find & Replace](docs/images/02-dark-mode-find.png)

![Table of Contents Quick Navigation Popover](docs/images/03-toc-popover.png)

- **Find & Replace**: Press `Cmd/Ctrl+F` (Find) or `Cmd/Ctrl+H` (Replace) with case sensitivity, whole word, regular expression, and in-selection toggles.
- **Quick Popovers**: Open the filterable **Table of Contents** (`Cmd/Ctrl+Shift+O`), **Document Statistics** (`Cmd/Ctrl+Shift+I`), or **Go to Line** (`Cmd/Ctrl+G`).
- **Dark / Light Appearance**: Switch appearance (`System`, `Light`, `Dark`) and paired editor/preview themes in **Settings → General** or via **View → Toggle Dark / Light Theme**.

### 4. Clipboard Image Paste, Keys & Settings

![SuperMark Settings Assistant Tab](docs/images/04-settings-modal.png)

- **Paste Clipboard Images as Files (VS Code Style)**: Press `Cmd/Ctrl+V` with an image or screenshot on the clipboard. SuperMark saves it to your configured folder (default `assets/` relative to the document, or bundle root for `.textbundle`) as `image.png`, `image-1.png`, etc., and inserts `![alt](assets/image.png)`.
  - Configure the destination folder in **Settings → Assistant → Image Paste → Image Folder** using relative paths or tokens such as `assets`, `.`, or `images/${documentBaseName}`.
- **Keyboard Keys (`kbd:[...]`)**: In **SuperMark Format**, write `kbd:[Ctrl+S]`, `kbd:[Esc]`, or `<kbd>Ctrl</kbd>` to render keycaps without conflicting with regular `[brackets]`.
- **SuperMark Caption Guidelines**: Enable or toggle under **Settings → Preview → SuperMark Caption Guidelines** to format numbered/labeled captions consistently across **diagrams**, **tables**, **code blocks**, and **figures** (`<!-- diagram/table/code/figure title="..." -->`, pre-caption lines like `Diagram:`/`Table:`/`Code:`/`Figure:` or Korean `도표:`/`표:`/`코드:`/`그림:`, inline `{title="..."}`/`{caption="..."}`, and post-captions `[Diagram: ...]`).
- **Text Replacements & Custom Shortcuts**: Configure instant symbol replacements (`->` → `→`), snippet triggers (`/date`, `/todo`, `/table`, `/puml`), and custom keybindings in **Settings → Assistant**.

### 5. Keyboard Shortcuts Reference

| Action | Shortcut (`macOS` / `Windows`) |
| --- | --- |
| New / Open / Save / Save As | `Cmd/Ctrl+N`, `Cmd/Ctrl+O`, `Cmd/Ctrl+S`, `Cmd/Ctrl+Shift+S` |
| Split Preview / Markdown View | `Cmd/Ctrl+Shift+P`, `Cmd/Ctrl+Shift+V` |
| Toggle Sidebar / Explorer / Search in Files | `Cmd/Ctrl+Shift+B` (`Cmd/Ctrl+B`), `Cmd/Ctrl+Shift+E`, `Cmd/Ctrl+Shift+F` |
| Find / Replace / Go to Line | `Cmd/Ctrl+F`, `Cmd/Ctrl+H`, `Cmd/Ctrl+G` |
| Table of Contents / Document Statistics | `Cmd/Ctrl+Shift+O`, `Cmd/Ctrl+Shift+I` |
| Settings | `Cmd/Ctrl+,` |
| Export (PDF / PNG / JPG / HTML) / Print | **File → Export** / `Cmd/Ctrl+P` |

---

## Repository Structure

```text
SuperMark/
├── README.md                                 # Project overview and build guide (English)
├── README.ko.md                              # Korean version
├── LICENSE                                    # MIT License
├── .github/workflows/                        # CI build and test pipelines
├── docs/                                     # SDLC artifacts
│   ├── 01-requirements/                      # Feasibility analysis and SRS
│   ├── 02-architecture/                      # System architecture and Native↔Web RPC spec
│   ├── 03-design/                            # Document lifecycle detailed design
│   ├── 04-roadmap/                           # Phase 1~3 implementation roadmap
│   └── 05-testing/                           # Test and verification plans
├── packages/
│   └── core-editor/                          # MarkEdit CoreEditor (CodeMirror 6 + Fluent Chrome UI)
├── src-tauri/                                # Native host (Rust / Tauri v2)
│   ├── src/bridge/                           # Bidirectional bridge dispatcher, shared DTOs, SecretStorage
│   ├── src/document/                         # Document session, encoding, TextBundle/TextPack, version history, file watcher
│   ├── src/extensions/                       # User script (.js) and style (.css) loader
│   ├── src/menu/                             # Native menu bar and shortcut router
│   └── src/settings/                         # EditorConfig and settings.json manager
└── scripts/                                  # Code generation and build automation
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
cargo test       # Encoding, TextBundle/TextPack, bridge, version history, extension loader unit tests
cargo build --release
```

---

## License & Credits

- Reference project: [MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit) (MIT License, Copyright (c) cyanzhong and contributors)
- SuperMark is inspired by MarkEdit and newly developed with Tauri v2.
- See `LICENSE` for the full license and third-party notices.
