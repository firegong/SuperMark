# Implementation Roadmap

- **Document ID**: `PLAN-001`
- **Date**: 2026-11-08 (initial), 2026-11-21 (v2.0), 2026-12-14 (v2.2 Phase 5 & 6), 2026-12-15 (v2.3 v0.5.0 release & v0.6.0/v0.7.0 roadmap), 2026-12-16 (v2.4 Phase 9 implemented), 2026-12-18 (v2.5 v0.7.0 released, Hybridview mode & Phase 10 roadmap), 2026-12-19 (v2.6 v0.7.1 released & Phase 10 implemented)
- **Status**: v2.6 — Phases 1–4, 6, 8, 9, and 10 completed (`v0.7.1` released); Phase 5 implementation items completed except real Windows hardware validation & multi-version live updater test
- **Related Documents**: `REQ-002` Requirements (implementation status), `ARCH-002` Bridge Specification (method status), `DES-004` Writing Productivity, Workspace UX & PKM (`docs/03-design/04-writing-productivity-and-pkm-design.md`), `PERF-001` Large Document Rendering Performance (`docs/04-roadmap/02-large-document-rendering-performance.md`)

Scale: **S** < 1 day · **M** a few days · **L** > 1 week

---

## 1. Overview Summary

| Phase | Period | Objective | Status |
| :--- | :--- | :--- | :---: |
| Phase 1 | 2026-11-08 | Core Port & PoC | Completed |
| Phase 2 | 2026-11-08 | Native Shell & Core Features | Completed (`M2.1`→`M6.6`, `M2.3`→`M5.1`) |
| Phase 3 | 2026-11-08 | Extension Compatibility & Packaging | Completed (`M3.2`→`M5.3`/`M6.3`/`M6.7`) |
| Phase 4 | 2026-11-09 ~ 12-14 | Preview/Parsers, Themes/Settings, PDF/Image Export, VS Code Find/Replace, Drag-Drop & Code Docs, Optimization | Completed |
| Phase 5 | 2026-12-14 | Data Integrity, OS Secret Storage, Bundle Sizing (Real Windows & live updater tests remain) | Partially Completed (P0) |
| Phase 6 | 2026-12-14 | Status Bar, Extension APIs, TextBundle UX, Retention Caps, `ts-gyb` Rust Codegen | Completed (P1) |
| Phase 7 | Later | SuperMark Format Advanced Features, Word Suggestions, Performance Phases 3–4 | Planned (P2) |
| Phase 8 | `2026-12-15` | Writing Productivity & Workspace UX (Quick Open, Command Palette, Slash/Selection UX, Table Editor, Tabs, Properties Card) | Completed (`v0.6.0` Scope) |
| Phase 9 | `2026-12-16` | PKM (Backlinks / `#tag` Index, `![[note]]` Embeds), One-Click Pandoc Publishing, Templates & Slides | Completed (`v0.7.0` Scope) |
| Phase 10 | `2026-12-19` | True Hybridview Polish, Visual Graph & Daily Notes, BibTeX Citations, Nested Tags & Link Hygiene, Sentence Focus & Reference Note | Completed (`v0.8.0` Scope) |

---

## 2. Completed Phases

### Phase 1: Core Port & PoC
- [x] **M1.1**: Imported upstream `CoreEditor` into `packages/core-editor`, passed builds and tests
- [x] **M1.2**: Tauri v2 / WebView2 IPC bridge polyfill
- [x] **M1.3**: macOS-exclusive shortcuts and modifier keys (`Cmd` → `Ctrl`) branching
- [x] **M1.4**: `src-tauri` bootstrap, local `.md` file open, edit, and save

### Phase 2: Native Shell & Core Features
- [x] **M2.1**: `ts-gyb` Rust templates and shared DTOs *(originally amended to Phase 6; completed in **M6.6**)*
- [x] **M2.2**: Native menu bar and accelerators (`muda`)
- [x] **M2.3**: `DocumentManager` — encoding detection, line ending preservation, modified indicator, save prompt before close, external file watcher *(completed in **M5.1**)*
- [x] **M2.4**: Find/Replace bar, Table of Contents popover, word count statistics
- [x] **M2.5**: `settings.json` and real-time settings live sync

### Phase 3: Extension Compatibility & Packaging
- [x] **M3.1**: `scripts/`, `styles/` extension loaders
- [x] **M3.2**: Extension Native APIs — `showOpenPanel`/`showSavePanel`, `terminateApp`/`relaunchApp`/`playSystemBeep`, awaitable `showTextBox`/`saveDocument`/`showAlert`, and DPAPI/Keychain secret storage *(completed in **M5.3**, **M6.3**, **M6.7**)*
- [x] **M3.3**: Auto-backup, multi-window support, `.textbundle`/`.textpack` support
- [x] **M3.4**: File associations, CLI file arguments, NSIS installer, GitHub Actions CI build

### Phase 4: Preview, Themes, Windows Quality, UX & Optimization (2026-11-09 ~ 12-14)
- [x] **M4.1 App Chrome & Extension Manager**: Settings, version history, extension manager (discover, install, update, sha256 checksums, update behavior) modals, platform-adaptive window controls, VS Code-style keyboard shortcut settings editor (`keybindings.ts`, `settingsModal.ts`)
- [x] **M4.2 Preview**: Split / Markdown preview views, bidirectional interpolated scroll sync (paused during edit/selection, synced cleanly during Find navigation in Split/Markdown views via `previewSearch.ts` + `revealSearchMatchInPreview`), checkboxes, diagram/image clipboard copy (PNG + source code Copy button), copy-friendly Unicode character symbols for callout/alert blocks (`alertSymbolHtml` in `previewMarkup.ts`, shared across `core/blockEngine.ts` and `formats/markdownSuperSet/blocks.ts`, replacing `<svg>` icons), clipboard image paste into `assets/`, secure link routing
- [x] **M4.3 Parsers**: CommonMark, GFM, Extended, SuperMark Format, micromark (via mdast), markdown-it compatibility — modular format architecture (`formats/`), shared preview engines/components, preview markup contract helpers, full **SuperMark Caption Guidelines** across diagram/table/code/figure (`<!-- ... title="..." -->`, pre-caption lines, inline/attribute `{title=...}`/`{caption=...}`, `[Type: ...]` post-captions, fallback captions in `blocks.ts` & `inline.ts`), and parser contract tests (`DES-002`)
- [x] **M4.4 Renderer Plugins**: Mermaid (bundled), PlantUML (with Scoop/OpenJDK resolver), D2, Graphviz (local), draw.io + Kroki server fallback; LaTeX → MathML; ~60 language code syntax highlighting (shared between editor and preview, theme colors)
- [x] **M4.5 Themes & Settings**: Theme picker with swatches, 16 per-theme preview default and custom styles (including SuperMark Light/Dark default themes), theme extension selection, settings migration (`DES-003`)
- [x] **M4.6 Windows Quality**: Opaque panels by default, Korean font stacks (Pretendard & D2Coding bundled), DPI-aware window sizing, Windows-native scrollbars, Windows WebView2 OLE `IDropTarget` drag-and-drop re-registration (`drag_drop.rs`)
- [x] **M4.7 Reliability & Document Support**: Crash recovery enabled by default, single instance enforcement, bring existing window to front on open, version history deletion and ID validation, plain-text & source-code document viewing/code-preview, unsupported file blocking in file tree
- [x] **M4.8 Robustness & Rendering Optimization**: Malformed, hostile, and randomized input test suite, nesting depth limits, linear-time paragraphs, corrupted config fault tolerance; block HTML caching & DOM patching (`PERF-001` Phases 1–2); VS Code Find/Replace layout + `$0` regex expansion
- [x] **M4.9 Rebranding**: App name SuperMark, syntax SuperMark Format, SuperMark Caption Guidelines naming, executable `SuperMark.exe`, repository `firegong/SuperMark`, user guide in `README.md` / `README.ko.md`, and complete removal of legacy `gmarkdown`/`gmark`/`gsync` traces across code, styles, Rust settings, docs, and tests
- [x] **M4.10 Self-Updater**: `tauri-plugin-updater`, release repository `firegong/SuperMark`, signed update files with `latest.json` and `plugins.updater.pubkey`, menu and startup check, skip version (`ARCH-001` §8.1, release procedure `docs/06-release/01-release-procedure.md`)

### Phase 5 (Implementation Complete — 2026-12-14)
- [x] **M5.1 External File Change Detection & Merge**: `ExternalFileWatcher` (`src-tauri/src/document/watcher.rs`), self-save ignore, silent auto-reload when clean, external delete/rename handling (`__markeditExternalFileMissing` → Save As / Keep Open / Close), and common-ancestor 3-way merge (`threeWayMerge.ts`, `externalChangeModal.ts`, `external_change_diff` in `src-tauri/src/lib.rs`) with per-conflict chunk resolution (`Use Mine` / `Use Disk` / `Keep Both`).
- [x] **M5.3 Secure Secret Storage**: `SecretStorageManager` (`src-tauri/src/bridge/secret_storage.rs`) protecting values via Windows DPAPI (`CryptProtectData`/`CryptUnprotectData`), macOS Keychain (`/usr/bin/security`), and sealed envelopes (`secrets.protected.json`) with automatic one-time migration and removal of legacy plaintext `secrets.json`.

### Phase 6: Feature Polish (Completed 2026-12-14)
- [x] **M6.1 Status Bar**: Interactive bottom status bar (`statusBar.ts`) displaying document language mode, `Ln X, Col Y (N selected)` (click → Go To Line), live line endings (`CRLF`/`LF`/`CR` click-cycle via `set_document_line_endings`), encoding (`document_meta` + `__markeditDocumentMetaChanged`), and word/char count (click → Statistics).
- [x] **M6.2 PDF / Image Export & Format Conditions**: Multi-page PDF/PNG/JPG export (`src-tauri/src/pdf.rs` using WebView2 `PrintToPdf` and macOS `WKPDFConfiguration`, `pdfExportModal.ts`), `msm-pagebreak` (§22), and `outputFormat` (`'pdf'` for PDF export vs `'html'` for screen/image) conditional blocks (`only-pdf` / `only-html`, §24).
- [x] **M6.3 Extension API Host Completion**: `showOpenPanel` / `showSavePanel` (`rfd::AsyncFileDialog`), `terminateApp`, `relaunchApp`, `playSystemBeep` in `src-tauri/src/lib.rs`, awaitable `saveDocument()` (`api/methods.ts`), awaitable `showTextBox()` / `showAlert()` via Chrome UI modals (`api/ui.ts`), and `stateGetterID` (`contextMenu.ts`).
- [x] **M6.4 TextBundle / TextPack UX Polish**: Read/write (`src-tauri/src/document/textbundle.rs`), asset preservation, dropped `.textbundle` folder handling (`drag_drop.rs`), `File > Open TextBundle...` folder picker (`menu/mod.rs`), Save As filters (`lib.rs`, `document/mod.rs`), and `.textbundle`/`.textpack` entries in `tauri.conf.json` `bundle.fileAssociations`.
- [x] **M6.5 Version History Retention & Cleanup**: `VersionManager` (`src-tauri/src/document/versions.rs`) enforcing `RetentionPolicy` caps (`DEFAULT_MAX_VERSIONS_PER_FILE = 50`, `DEFAULT_MAX_VERSION_AGE_SECS = 30d`, `DEFAULT_MIN_VERSIONS_TO_KEEP = 5`) automatically on `record_version()`, plus `enforce_retention` and `cleanup_all`.
- [x] **M6.6 `ts-gyb` Rust Codegen Target**: Added `rendering.rust` configuration (`@codegen/config.json`), Rust Mustache templates (`rust-shared-types.mustache`, `rust-config.mustache`, `rust-named-type.mustache`, `rust-native-module.mustache`), and `@codegen/rust-codegen.mjs` wired to `yarn codegen` / `yarn codegen:rust`, generating compiled Rust modules under `src-tauri/src/bridge/generated/`.
- [x] **M6.7 `showAlert` Custom Button Labels**: Cross-platform `alertModal.ts` supporting arbitrary `buttons?: string[]` labels and exact 0-based clicked index resolution (`api/ui.ts` → `chromeUI.showAlert`).

---

## 3. Remaining Work

Status legend: `[~]` Partially Completed · `[ ]` Not Started

### Phase 5 (P0): Remaining Environment & Release Validation

| ID | Status | Task | Basis | Scale | Current State / Remaining Gap |
| --- | :---: | --- | --- | :---: | --- |
| M5.2 | `[ ]` | Real Windows device validation | FR-07, M4.9 | S | **Requires physical Windows hardware**: validate font rendering, opaque panels, window sizing, single instance, WebView2 `IDropTarget` drag-and-drop, file associations, and `SuperMark.exe` install/update overwrite. |
| M5.4 | `[~]` | Measure installer size & re-evaluate NFR-01 | NFR-01 | S | Measured on macOS (`dist` **13 MB**, `SuperMark` binary **29 MB**) and `v0.7.1` GitHub release artifacts: `x64-setup.exe` **11.64 MiB**, `x64_en-US.msi` **13.66 MiB**, `x64_portable.exe` **26.17 MiB**, `aarch64.dmg` **14.20 MiB**, `x64.dmg` **14.37 MiB**. **Remaining**: evaluate NFR-01 target vs. bundled Mermaid (`5.5 MB`) & fonts (`5.0 MB`). |
| M5.5 | `[~]` | Live updater verification | FR-03.7 | S | `plugins.updater.pubkey` in `tauri.conf.json` and signing secrets in `.github/workflows/release.yml` are configured. **Remaining**: publish two sequential test versions and verify end-to-end live update on Windows and macOS. |

### Phase 7 (P2): Advanced Features & Performance

| ID | Status | Task | Basis | Scale | Current State / Remaining Gap |
| --- | :---: | --- | --- | :---: | --- |
| M7.1 | `[x]` | SuperMark Format execution chunks (§13) | FR-05.3 | L | Opt-in sandboxed execution (`src-tauri/src/code_exec.rs`: `execute_code_chunk`) gated on **both** document frontmatter `execute: true` and `preview.enableCodeExecution` (`settingsModal.ts`, `settings/mod.rs`), supporting `python`/`node`/`sh`/`bash`/`pwsh` with configurable timeout (`preview.codeExecutionTimeoutSeconds`), output size cap, and async placeholder hydration (`blocks.ts`, `markdownPreview.ts`). |
| M7.2 | `[x]` | Chunk result caching `.cache/<label>` (§13.5, §14.4) | FR-05.3 | M | `<docDir>/.cache/<label>.json` hashed disk cache (`read_chunk_cache` / `write_chunk_cache` in `code_exec.rs`, `doc_cache_read` / `doc_cache_write` in `lib.rs`) + in-memory `chunkResultCache` (`formats/markdownSuperSet/preview.ts`), shared between executable code chunks and `#| cache: true` labeled diagrams (`strategy.ts`). |
| M7.3 | `[x]` | Diagram `format: png` support (§14.2) | FR-05.3 | S–M | Supports `#| format: png` and `{lang format=png}` via native PNG CLI output for PlantUML (`-tpng`) and Graphviz (`-Tpng`) in `diagrams/mod.rs`, Kroki `/png/` endpoints (`kroki.ts`), and `<canvas>` SVG-to-PNG rasterization (`svgToPngDataUrl` in `strategy.ts`, `drawio.ts`). |
| M7.4 | `[x]` | Note embeds `![[note]]` | FR-05.3 | M | Image embeds (`![[img.png]]`) and note/section transclusion (`![[note]]`, `![[note#heading]]`) render inline/block via `includeLoader` + `engine.ts` (`sliceMarkdownSection`, `.msm-note-embed`) with cycle/depth guards (`embedStack`, max depth 4), integrated with `M9.1`. |
| M7.5 | `[x]` | Word suggestions and completions while typing | REQ-002 §3 | M–L | In-document Unicode/ASCII word completion source (`wordCompletion` & `collectDocumentWordSuggestions` in `modules/completion/index.ts`, registered in `extensions.ts`) gated by `suggestWhileTyping` (`assistant.wordsInDocument`) for automatic popups and available everywhere on explicit trigger. |
| M7.6 | `[~]` | Large document performance & startup benchmarks | NFR-02, NFR-03 | M–L | Block cache (`PERF-001` Phase 1), DOM patching (Phase 2), CSS `content-visibility: auto` viewport virtualization above 200 blocks (Phase 3: `htmlPreview.ts`, `index.css`), and automated large-doc benchmarks (`test/performanceBenchmark.test.ts`) implemented. **Remaining**: optional native Rust parser (`PERF-001` Phase 4) and Tauri desktop cold-start timing harness. |

### Phase 8 (`v0.6.0` Target): Writing Productivity & Workspace UX

Benchmarked against VS Code, Typora, Notion/MarkText, and Obsidian (`2026-12-15` survey) — focused on keyboard velocity and everyday editing ergonomics without bloating core startup.

| ID | Status | Task | Basis | Scale | Implemented Scope & Touchpoints |
| --- | :---: | --- | --- | :---: | --- |
| M8.1 | `[x]` | Quick Open (`Ctrl+Alt+P`) & Command Palette (`F1` / `>`) | VS Code / Obsidian | M | Fuzzy file switcher over workspace files (`sidebar.ts` tree / `workspace_file_index` Rust command) with `@` heading jump, `:line` jump, MRU recent ranking, plus unified command runner exposing editor/preview/export/table/tab actions and live shortcut badges (`keybindings.ts`) via `chrome/commandPalette.ts`. |
| M8.2 | `[x]` | Slash Commands (`/`) & Selection Formatting Toolbar | Notion / MarkText | S–M | `@codemirror/autocomplete` trigger on line-start/whitespace `/` for headings, callouts, Mermaid/PlantUML/D2/Graphviz, math, tables, `TabSet`, captions, and page breaks (`modules/completion/slashCommands.ts`); IME-safe floating inline toolbar on selection (`chrome/selectionToolbar.ts`) with `assistant.selectionToolbar` setting toggle. |
| M8.3 | `[x]` | Visual Table Editor & Excel/CSV Paste Conversion | Typora / Obsidian | M | In-table `Tab`/`Shift+Tab`/`Enter` cell navigation and East-Asian width column alignment preserving `^^`/`<<` merges (`modules/commands/tableCommands.ts`), contextual table toolbar, and HTML `<table>` / TSV clipboard-to-Markdown-table paste conversion (`modules/input/pasteTable.ts`, `Ctrl/Cmd+Shift+V` keeps plain text). |
| M8.4 | `[x]` | Document Tabs & Session Restoration | VS Code / Obsidian | M–L | Top tab bar (`chrome/documentTabs.ts`) preserving per-tab CodeMirror `EditorState` (scroll, undo history, dirty state via `snapshotHistoryCleanState`) synced with `DocumentManager` (`src-tauri/src/document/mod.rs`), `Ctrl+Tab` MRU switch, `Ctrl+T`, `Ctrl+Alt+W`, `Ctrl+Shift+T` reopen closed tab, pin tabs, and multi-tab `lastSession` persistence. |
| M8.5 | `[x]` | YAML Frontmatter Properties Card & Reading Time / Goal | Obsidian / iA Writer | S | Collapsible YAML Frontmatter properties card (`title`, `author`, `date`, `tags`, `syntax`) preserving unknown keys cleanly (`chrome/frontmatterCard.ts`), plus reading time (`~N min read`) and per-document target word-count progress in `chrome/statusBar.ts`. |

### Phase 9 (`v0.7.0` Scope): Knowledge Connection, Publishing & Templates

| ID | Status | Task | Basis | Scale | Implemented Scope & Touchpoints |
| --- | :---: | --- | --- | :---: | --- |
| M9.1 | `[x]` | Backlinks Panel & `#tag` Workspace Index | Obsidian / Deepdwn / Bear | M | Rust workspace indexer (`src-tauri/src/knowledge.rs`: `workspace_backlinks`, `workspace_tags`) extracting `[[wikilink]]`, `[...](*.md)`, unlinked mentions, inline `#tags`, and YAML `tags`; sidebar `links` tab (`chrome/linksPanel.ts`, `sidebar.ts`) with tag filtering and click-to-line navigation (integrated with `M7.4`). |
| M9.2 | `[x]` | One-Click Pandoc Export (`DOCX`, `EPUB`, `HWPX`, Standalone HTML) | Typora / Zettlr | M | `pandoc` auto-discovery & staged export runner (`src-tauri/src/pandoc.rs`: `pandoc_status`, `pandoc_export`), frontend diagram rasterization (`diagramMediaToPngBase64`) & callout preprocessing (`chrome/pandocExport.ts`), plus `File > Export` & Command Palette items (`menu/mod.rs`, `commandPalette.ts`). |
| M9.3 | `[x]` | Document Templates & Presentation Slide Preview | Obsidian / HackMD | M | Workspace/user/built-in `.md` template loader (`src-tauri/src/templates.rs`: `list_templates`, `open_templates_folder`) and template modal (`chrome/templateModal.ts`: `{{date}}`, `{{time}}`, `{{datetime}}`, `{{title}}`, `{{filename}}`, `{{cursor}}`) from `File > New from Template...`; non-destructive `Slide Preview` overlay (`chrome/slidePreview.ts`, `View > Slide Preview`) splitting on `---` or `h1`/`h2` with keyboard/fullscreen navigation. |

### Phase 10 (`v0.8.0` Scope): Hybridview Polish, Graph/Daily PKM, Academic Citations & Workspace Hygiene

Benchmarked against **Typora, Obsidian, Bear, Zettlr, iA Writer, Logseq, and Tangent Notes** (`2026-12-18` survey, implemented `2026-12-19`).

| ID | Status | Task | Inspired By | Scale | Implemented Scope & Touchpoints |
| --- | :---: | --- | --- | :---: | --- |
| M10.1 | `[x]` | True `Hybridview` WYSIWYG Polish (Inline Markers, Embeds & Table Hover Controls) | Typora / Obsidian | M | Inactive lines hide `# `, `**`, `*`, `~~`, `` ` ``, `[label](url)`, `[[wikilink]]`, and replace `>` with visual quote bars in `liveEditorPreview.ts`; renders `![[note]]` note embeds (`NoteEmbedWidget`) and PlantUML/D2/Graphviz diagrams (`DiagramWidget`) alongside images; table hover action bar (`+ Row`, `+ Col`, `Align`, `Edit`) mutates Markdown source directly. |
| M10.2 | `[x]` | Interactive Knowledge Graph View (Local & Workspace) | Obsidian / Deepdwn / Tangent Notes | M | Rust graph builder (`workspace_graph` in `knowledge.rs`) + zero-dependency Canvas force-directed graph modal (`chrome/graphModal.ts`) supporting Workspace / Local 1-hop & 2-hop modes, `#tag` & orphan toggles, node search, drag/pan/zoom, neighborhood hover highlight, and click-to-open. |
| M10.3 | `[x]` | Daily Notes & Periodic Journal Workflow | Obsidian / Logseq / Foam | S–M | Rust daily note creation/listing (`ensure_daily_note`, `list_daily_note_dates` in `templates.rs`), `dailyNotesFolder`/`dailyNotesTemplate` settings, `Ctrl+Alt+D` shortcut (`keybindings.ts`), `File > Open Today's Daily Note`, Command Palette Prev/Next/Today actions, and interactive calendar modal (`chrome/dailyNotes.ts`) + Explorer toolbar button. |
| M10.4 | `[x]` | Academic Citations (`@citekey`) & BibTeX / CSL Pipeline | Zettlr / Pandoc | M | Rust `.bib` & CSL-JSON indexer (`src-tauri/src/citations.rs`: `workspace_citations`), CodeMirror `@` completion (`modules/completion/citationCompletion.ts`), resolved inline citations `(Author, Year)` & `#bib-` References bibliography section in `markdownSuperSet`, and automatic `--citeproc` / `--bibliography` flags in `pandoc.rs`. |
| M10.5 | `[x]` | Nested Tags (`#parent/child`), Link Refactoring & Orphan Asset Hygiene | Bear / Obsidian / Typora | M | Collapsible hierarchical `#parent/child` tag tree (`linksPanel.ts`) + workspace-wide tag rename (`rename_workspace_tag`); automatic `[[wikilink]]` & relative link update on `.md` rename (`sidebar.ts` → `update_links_for_rename`); Workspace Link & Asset Check modal (`diagnosticsModal.ts` → `workspace_diagnostics`, `delete_orphan_assets`) for broken links, missing images, and unreferenced assets. |
| M10.6 | `[x]` | Sentence-Level Focus Dimming & Side-by-Side Reference Note Split | iA Writer / Obsidian | S–M | `focusModeScope` (`line` / `sentence` / `paragraph`) in `selection.ts`, `styling/config.ts`, `settingsModal.ts`, and `settings/mod.rs`; side-by-side read-only Reference Note split pane (`chrome/referencePane.ts`) with note selector, Rendered/Source toggle, `Open as Reference Note` tree context item, and `View > Toggle Reference Note Pane`. |
| M10.7 | `[x]` | VS Code-Grade Git Source Control Suite (`FR-09.1`–`FR-09.8`) | VS Code | M–L | `src-tauri/src/git.rs` + `gitPanel.ts` + `statusBar.ts` + `commandPalette.ts`: Initialize Repository, Stage/Unstage/Discard All (incl. untracked), Merge Conflict section, Commit/Amend/Commit & Push/Undo Last Commit, Branch Create/Switch/Delete/Merge, Remote Fetch/Pull/Push/Sync, Stash Push/Pop/Apply/Drop, Commit History (`git log` + `git show`), themed in-app Diff Viewer modal, and Status Bar branch indicator. |

### Verification Backlog & Automated Test Baseline (2026-12-19)

- [x] **View Mode Unification (`Edit` / `Hybrid View` / `Preview` / `Split View`), Hybrid Table Editing & Image Rendering** — Moved `Live Preview in Editor` out of Settings into `View` menu (`menu/mod.rs`, `markdownPreview.ts`), fixed `liveEditorPreview.ts` boundary detection, click-to-cell unfolding, inline checkbox toggling, frontmatter/unclosed-fence guards, trailing-annotation single-line math, and added standalone/wiki-embed/inline/table-cell image rendering (`ImageWidget` + `resolvePreviewImages`).
- [x] **Relative image paths in preview (`assets/x.png`, TextBundle assets)** — Resolved via `resolvePreviewImages` (`common/documentPath.ts`) and live asset watcher (`src-tauri/src/document/watcher.rs` + `markdownPreview.ts`).
- [x] **Printing truncating long documents** — Preview/PDF export renders unclipped flow pages (`pdf.rs`, `@media print`), and printing in `Edit` / `Hybrid View` builds a full unclipped `.markedit-editor-print-view` on `beforeprint` (`markdownPreview.ts`, `@media print` in `index.css`) so CodeMirror viewport virtualization never truncates long documents.
- [x] **Direct manual editing of `settings.json`** — `ExternalFileWatcher::watch_settings_file` (`document/watcher.rs`, wired in `lib.rs`) watches `settings.json` on disk (ignoring self-saves and partial/invalid JSON) and live-syncs updates via `build_live_sync_js` to all open windows without restarting.
- **Test baseline**: `packages/core-editor` **76 suites / 941 tests** passing (`yarn build && yarn test`); `src-tauri` **118 tests** passing (`cargo test`, 0 warnings).
