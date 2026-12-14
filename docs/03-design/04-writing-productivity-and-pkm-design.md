# Writing Productivity, Workspace UX and PKM Detailed Design

- **Document ID**: `DES-004`
- **Date**: 2026-12-15
- **Status**: v1.0 (Proposed design for `PLAN-001` Phases 8–9 and `M7.4`)
- **Related Documents**: `PLAN-001` Implementation Roadmap (`docs/04-roadmap/01-implementation-roadmap.md`), `DES-001` Window and Document Lifecycle, `DES-002` Markdown Parsers and Preview, `ARCH-002` Bridge Specification

---

## 1. Purpose and Scope

Defines the architecture, UX contracts, module boundaries, and verification criteria for SuperMark's post-`v0.5.0` roadmap features benchmarked against VS Code, Typora, Obsidian, Notion/MarkText, Bear, and Zettlr:

- **Phase 8 (`v0.6.0` Target — Writing Productivity & Workspace UX)**:
  - **M8.1**: Quick Open (`Ctrl/Cmd+P`) & Command Palette (`Ctrl/Cmd+Shift+P`)
  - **M8.2**: Slash Commands (`/`) & Selection Formatting Toolbar
  - **M8.3**: Visual Table Editor & Excel/CSV Paste Conversion
  - **M8.4**: Document Tabs & Session Restoration
  - **M8.5**: YAML Frontmatter Properties Card & Reading Time / Goal
- **Phase 9 (`v0.7.0` Target — Knowledge Connection, Publishing & Templates)**:
  - **M9.1** (+ **M7.4**): Backlinks Panel, `#tag` Workspace Index & Note Embeds (`![[note]]`)
  - **M9.2**: One-Click Pandoc Export (`DOCX`, `EPUB`, `HWPX`, Standalone HTML)
  - **M9.3**: Document Templates & Presentation Slide Preview

Out of scope for this document: sandboxed execution chunks (`M7.1`–`M7.2`) and `PERF-001` Phases 3–4 (`M7.6`).

---

## 2. Phase 8 (`v0.6.0` Target): Writing Productivity & Workspace UX

### 2.1 Quick Open & Command Palette (`M8.1`)

#### UX & Shortcuts
- **`Ctrl/Cmd+P` (Quick Open)**: Opens a centered modal listing recent files and supported files in the active workspace folder (`isSupportedDocumentPath` from `common/documentKind.ts`), ranked by MRU + fuzzy substring/subsequence score.
  - Typing `@<query>` switches the input to active-document heading jump (populated from `getTableOfContents()`).
  - Typing `:<line>` jumps to line number (integrating `chrome/gotoLine.ts` flow).
- **`Ctrl/Cmd+Shift+P` (Command Palette)** or typing `>` inside Quick Open: Lists registered editor/app actions with live shortcut badges resolved from `effectiveKeybindings()` + `displayKeyCombo()` (`chrome/keybindings.ts`).

#### Architecture & Touchpoints
| Layer | Module | Responsibility |
| --- | --- | --- |
| Frontend UI | `packages/core-editor/src/chrome/commandPalette.ts` *(new)* | Keyboard-navigable overlay (`ArrowUp`/`ArrowDown`/`Enter`/`Escape`), mode switching (`files` / `commands` / `@headings` / `:line`), fuzzy highlighter |
| Command Registry | `packages/core-editor/src/chrome/index.ts`, `keybindings.ts` | Register `KEYBINDING_ACTIONS` and chrome/host commands (`view.*`, `format.*`, `file.*`, theme, export, Git panel) |
| Native Host | `src-tauri/src/lib.rs`, `menu/mod.rs` | Optional `workspace_file_index` Tauri command returning flattened workspace paths (`walkdir`, skipping `.git`/`node_modules`/`target`, capped at configurable limit e.g. 10,000 entries) when `sidebar.ts` lazy tree hasn't expanded all subdirectories |

---

### 2.2 Slash Commands (`/`) & Selection Formatting Toolbar (`M8.2`)

#### UX Behavior
- **Slash Commands (`/`)**:
  - Triggered via `@codemirror/autocomplete` (`modules/completion/index.ts` extension) only when `/` appears at the start of a line or immediately after leading whitespace/blockquote markers (`^\s*(?:>\s*)?\/[a-z0-9-]*$`), never inside inline code, fenced code blocks, or URLs.
  - Grouped snippet presets:
    - **Blocks**: Heading 1–3, Checklist, Blockquote, Horizontal Rule, Page Break (`<!-- pb -->`)
    - **Callouts**: Note (`> [!NOTE]`), Tip (`> [!TIP]`), Warning (`> [!WARNING]`), Caution (`> [!CAUTION]`), Collapsible (`> [!NOTE]+`)
    - **SuperMark Blocks**: Mermaid, PlantUML, D2, Graphviz, Display Math (`$$`), `TabSet` (`::::{.tabset}`), Captioned Table / Code Block
  - Accepting an entry removes the `/query` token, inserts the template, and places cursor selection at the editable placeholder.
- **Selection Formatting Toolbar**:
  - Appears subtly above non-empty editor selections (debounced ~120 ms after mouseup / keyboard selection settles; hidden during IME composition `isComposing`).
  - Actions reuse existing `modules/commands/` operations: Bold, Italic, Inline Code, Strikethrough, Link, Callout wrap.
  - Toggleable via user setting (`assistant.selectionToolbar`, default enabled).

#### Architecture & Touchpoints
- `packages/core-editor/src/modules/completion/slashCommands.ts` *(new)* — Completion source wired alongside `standardLinkCompletion` in `modules/completion/index.ts`.
- `packages/core-editor/src/chrome/selectionToolbar.ts` *(new)* — Coordinates positioned via `editorView.coordsAtPos(range.from)`, clamped inside `#editor` bounds.

---

### 2.3 Visual Table Editor & Excel/CSV Paste Conversion (`M8.3`)

#### UX Behavior
- **In-Table Navigation & Alignment**:
  - When the caret resides inside a Markdown pipe table (detected outside fenced code):
    - `Tab` / `Shift+Tab`: moves selection to next/previous cell contents; `Tab` on the final cell appends a new blank row cleanly.
    - `Enter` (or `Alt+Enter` configurable): appends a row below with matching column count.
    - Column padding accounts for East Asian wide-character display width (e.g., Hangul/CJK = 2 columns) so pipe alignment remains legible in monospace `D2Coding`.
- **Contextual Table Toolbar**:
  - Anchored near the active table when focused inside it: `Row +`, `Row -`, `Col +`, `Col -`, `Align Left / Center / Right`, `Format Table`.
- **Smart Clipboard Table Paste**:
  - Intercepts paste in `modules/input/`: if clipboard carries `text/html` containing a single `<table>` or plain-text multi-line TSV (`\t`-delimited rows from Excel / Google Sheets / Numbers) while not inside a code fence, converts rows/headers into a Markdown table automatically.
  - `Ctrl/Cmd+Shift+V` (Paste as Plain Text) bypasses conversion.
  - SuperMark Format cell-merge markers (`^^`, `<<`, or multi-line blocks) are preserved untouched when re-formatting existing tables.

#### Architecture & Touchpoints
- `packages/core-editor/src/modules/commands/tableCommands.ts` *(new)* — Pure AST/line parser & formatter for GFM/SuperMark tables, with unit tests covering merged cells and CJK column widths.
- `packages/core-editor/src/modules/input/pasteTable.ts` *(new)* — HTML `<table>` / TSV parser integrated cleanly with `pasteImage.ts`.

---

### 2.4 Document Tabs & Session Restoration (`M8.4`)

#### Design Approach
SuperMark currently pairs one `WebviewWindow` with one `DocumentSession` (`src-tauri/src/document/mod.rs`). Adding intra-window tabs keeps multi-window support intact while letting users switch open documents inside a single window without losing undo stacks or cursor positions.

```text
Window (DocumentTabs UI)
  ├── Tab 1 [active]  ──► CodeMirror EditorState #1 + scrollTop + DocumentSession #1
  ├── Tab 2 [pinned]  ──► CodeMirror EditorState #2 + scrollTop + DocumentSession #2
  └── Closed Stack    ──► Reopen Closed Tab (Ctrl/Cmd+Shift+T)
```

#### Lifecycle & State Sync
1. **Frontend Tab Store (`chrome/documentTabs.ts`, *new*)**:
   - Stores per-tab `tabId`, `filePath`, `title`, `dirty`, `pinned`, cached `EditorState` snapshot (when backgrounded), editor/preview scroll offsets, and document metadata (`encoding`, `lineEndings`).
   - Switching tabs swaps `editorView.setState(targetState)` without destroying the CodeMirror instance, immediately refreshes `statusBar.ts` (`setStatusBarDocumentMeta`), `markdownPreview.ts`, and sidebar `Files`/`Outline` selection.
2. **Backend Session Support (`src-tauri/src/document/mod.rs`)**:
   - Extend per-window state from a single slot to `HashMap<TabId, DocumentSession>` + `active_tab_id`, OR maintain a lightweight `tab_id` parameter on read/save/close commands while keeping existing single-window IPC methods defaulting to the active tab for extension backward compatibility (`ARCH-002`).
   - `ExternalFileWatcher` watches all open tab paths in the window; changes on background tabs mark a badge or queue silent reload when clean.
3. **Window Close & Hot Exit**:
   - Closing a window checks all dirty tabs; closing an individual dirty tab prompts `Save / Don't Save / Cancel` via `alertModal.ts`.
   - Hot exit (`last_session`) persists open tab list + active tab index + pinned flags.

---

### 2.5 YAML Frontmatter Properties Card & Status Bar Goals (`M8.5`)

- **Frontmatter Properties Card**:
  - Uses `modules/frontMatter/` parsing to render a compact collapsible card above the editor body (when enabled and valid YAML frontmatter exists).
  - Supports typed controls for common keys (`title`, `author`, `date`, multi-chip `tags`, `syntax` dropdown matching `standard` modes) plus raw key/value rows; edits update the top YAML block atomically as a single undoable CodeMirror transaction.
- **Reading Time & Writing Goal (`chrome/statusBar.ts`)**:
  - Extends `statusBar.ts` word/character counter with estimated reading time (`~N min read` using Latin word + CJK syllable-aware rate) and an optional click-to-set target word count (`progress` badge, e.g. `420 / 1,000 words`).

---

## 3. Phase 9 (`v0.7.0` Target): Knowledge Connection, Publishing & Templates

### 3.1 Backlinks Panel, `#tag` Index & Note Embeds (`M9.1` + `M7.4`)

#### Workspace Indexer (`src-tauri/src/search.rs` extension)
- Reuses workspace scanning in `src-tauri/src/` to build an in-memory link & tag graph for `.md` files in the open folder:
  - Extracts `[[wikilink]]`, `[[wikilink#heading|alias]]`, `![[embed]]`, standard relative `[label](path.md#h)`, inline `#tags` (ignoring `#` headings and code spans), and YAML `tags: [...]`.
  - Updates incrementally on `notify` file-change events from `ExternalFileWatcher`.
- Exposed via Tauri commands:
  - `workspace_backlinks(path)` → incoming links (source file, line number, context excerpt) + unlinked title/alias mentions.
  - `workspace_tags()` → hierarchical tag counts (`#project/alpha`) and matching file paths.

#### Sidebar & Renderer Integration
- **Sidebar (`chrome/sidebar.ts`)**: Registers a `links` (Backlinks & Tags) tab or collapsible pane inside the right/left sidebar (`registerSidebarTab`), clicking a match opens the document and scrolls to `line`.
- **Note Transclusion (`M7.4`)**:
  - Connects `inline.ts` / `blocks.ts` `![[note]]` and `![[note#heading]]` tokens to `preview/includeLoader.ts`.
  - Resolves target Markdown cleanly, slices section range if `#heading` is specified, guards against cycles (`visitedSet` max depth = 4), and renders inside `.msm-note-embed` card styling with source jump link.

---

### 3.2 One-Click Pandoc Export (`M9.2`)

#### Problem Statement
`src-tauri/src/menu/mod.rs` (`build_pandoc_command`) currently only copies a CLI string to the clipboard. Diagrams (Mermaid, PlantUML, D2, Graphviz), math, and SuperMark Format extensions (captions, callouts, merged cells) are not rendered when a user runs `pandoc` manually.

#### Export Pipeline
1. **Binary Discovery**: Locate `pandoc` via `PATH` and platform standard install paths (Windows `%LOCALAPPDATA%\Pandoc`, Scoop shims, macOS Homebrew `/opt/homebrew/bin/pandoc` & `/usr/local/bin/pandoc`) — reusing `diagrams/mod.rs` process detection conventions.
2. **Pre-Processing Stage (Frontend → Rust)**:
   - Replace rendered diagram containers in a temporary Markdown/HTML staging copy with exported PNG/SVG assets stored in a temp directory (`pandoc --resource-path`).
   - Normalize SuperMark callouts (`> [!NOTE]`) and captions into Pandoc-friendly blocks/divs or native Docx styles.
3. **Execution (`File > Export > Word (.docx) / EPUB / HWPX / Standalone HTML`)**:
   - Prompt save target via `rfd::AsyncFileDialog`, run `pandoc` asynchronously with timeout & error reporting (`alertModal.ts`), and offer "Open Exported File".

---

### 3.3 Document Templates & Presentation Slide Preview (`M9.3`)

- **Document Templates**:
  - Reads `.md` files from `<config_dir>/MarkEdit/templates/` (or `<workspace>/.supermark/templates/`).
  - Supports variable expansion on insertion/creation: `{{date}}`, `{{time}}`, `{{datetime}}`, `{{title}}`, `{{filename}}`, plus optional cursor marker `{{cursor}}`.
  - Exposed from `File > New from Template...` and Command Palette (`M8.1`).
- **Presentation Slide Preview**:
  - Optional preview mode (`Slide View`) splitting rendered HTML on horizontal rules (`---`) or configurable heading levels (`h1`/`h2`), adding keyboard slide navigation (`ArrowLeft`/`ArrowRight`/`Space`), slide counter (`3 / 14`), and presenter fullscreen toggle without modifying underlying Markdown source.

---

## 4. Implementation Sequence & Verification Plan

| Order | Milestone | Dependencies | Verification Criteria |
| :---: | --- | --- | --- |
| 1 | `M8.1` Quick Open + Command Palette | `keybindings.ts`, `sidebar.ts` | Jest tests for fuzzy ranking, `@heading` jump, shortcut resolution; keyboard-only navigation check |
| 2 | `M8.2` Slash Commands + Selection Bar | `modules/completion/index.ts` | Jest tests ensuring `/` triggers only in valid block contexts (never code/URLs) and IME safety |
| 3 | `M8.3` Visual Table Editor + Paste | `modules/commands/`, `modules/input/` | Jest tests for `Tab`/row creation, CJK display width alignment, Excel HTML/TSV → MD conversion, merged-cell preservation |
| 4 | `M8.5` Frontmatter Card + Reading Stats | `modules/frontMatter/`, `statusBar.ts` | Jest round-trip tests preserving unknown YAML keys and exact undo boundaries |
| 5 | `M8.4` Document Tabs | `DES-001`, `document/mod.rs` | Rust + Jest tests for multi-tab dirty prompt, hot-exit restoration, watcher isolation per tab |
| 6 | `M9.1` + `M7.4` Backlinks, Tags & Note Embeds | `search.rs`, `includeLoader.ts` | Rust indexer tests for wikilinks/tags; Jest cycle-guard tests for recursive `![[note]]` |
| 7 | `M9.2` + `M9.3` Pandoc Export, Templates, Slides | `diagrams/`, `menu/mod.rs` | Rust command-builder/path tests (mocked binary + optional live `pandoc`); Jest template & slide-split tests |
