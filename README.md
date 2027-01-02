<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="96" height="96">
</p>

# SuperMark

**English** · [한국어](README.ko.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

**SuperMark** is a fast, native **Markdown editor for Windows 11**, built with **Tauri v2 (Rust + WebView2)** and **CoreEditor (CodeMirror 6)**.

It unifies everyday note-taking, structured technical documentation, Personal Knowledge Management (PKM), workspace Git source control, interactive diagrams, reading bookmarks, built-in PDF/image viewing, and multi-format publishing inside a lightweight desktop application.

<p align="center">
  <img src="manual/images/01-workspace-split.png" alt="SuperMark v1.0.0 Split Preview Workspace" width="900">
</p>

---

## Documentation & User Manual

All step-by-step instructions, feature guides, Settings reference tables, and keyboard shortcuts have moved to the dedicated **[`manual/`](manual/README.md)** guide:

- **User Manual (English)**: **[manual/README.md](manual/README.md)**
- **Other Manual Languages**: [한국어](manual/ko/README.md) · [日本語](manual/ja/README.md) · [简体中文](manual/zh-CN/README.md) · [繁體中文](manual/zh-TW/README.md) · [Español](manual/es/README.md) · [Français](manual/fr/README.md) · [Deutsch](manual/de/README.md)
- **SuperMark Format Spec**: **[firegong/Markdown-Super-Set-Format](https://github.com/firegong/Markdown-Super-Set-Format)**
- **Themes, Parsers & Exporters**: **[https://github.com/firegong/SuperMark-extensions.git](https://github.com/firegong/SuperMark-extensions.git)**

| Chapter | Topic |
| --- | --- |
| 01 | [Getting Started & Workspace Layout](manual/en/01-getting-started-and-workspace.md) |
| 02 | [Writing, Editing, Hybrid View & Outline](manual/en/02-writing-editing-and-outline.md) |
| 03 | [Bookmarks, Properties, Templates & Reference Pane](manual/en/03-bookmarks-properties-templates-and-reference.md) |
| 04 | [SuperMark Format, Diagrams & Code Chunks](manual/en/04-supermark-format-diagrams-and-code.md) |
| 05 | [PKM, Backlinks & Knowledge Graph](manual/en/05-pkm-and-knowledge-graph.md) |
| 06 | [Git Source Control, Search & Reliability](manual/en/06-git-search-and-reliability.md) |
| 07 | [Viewers, Publishing & External Tools](manual/en/07-viewers-publishing-and-external-tools.md) |
| 08 | [Settings, Themes, Extensions & Shortcuts](manual/en/08-settings-themes-extensions-and-shortcuts.md) |

---

## Key Highlights (`v1.0.0`)

- **Clean Desktop Workspace & 8-Language Localization**: Full-width `44px` SuperBook top toolbar (`Toggle Sidebar` with 450ms long-press pin, quick open/folder/Git actions, `Edit / Preview / Split`, `Hybrid`, `Tools`), an auto-hiding/pinnable 6-tab segmented sidebar (`Files`, `Outline`, `Search`, `Git`, `Links`, `Bookmarks`), rounded document tabs with session restore, and synchronized **8-language UI & native menus** (`English`, `한국어`, `日本語`, `简体中文`, `繁體中文`, `Español`, `Français`, `Deutsch` + `Follow System`).
- **Fast CoreEditor & `SuperMark Format`**: Powered by CodeMirror 6 with per-element **Hybrid View** (`livePreviewElements`), Slash Commands (`/`), visual table editing with Excel/TSV paste & `^^`/`<<` cell merges, copy-friendly callouts, 4-type **Caption Guidelines**, Mermaid/PlantUML/D2/Graphviz/draw.io diagrams, LaTeX math, `@citekey` citations, and opt-in `{python run}` / `{node run}` / `{sh run}` execution chunks.
- **Bookmarks, Templates, Properties & Reference Note Pane**: Structured **YAML Document Properties** editor, single **Next Read** marker + multi-location reading tags (`.supermark/bookmark.json`) with anchor-text line relocation, reusable **Templates** (`{{date}}`, `{{title}}`, `{{cursor}}`), side-by-side **Reference Note Pane**, and native `.textbundle`/`.textpack` support.
- **PKM & Workspace Diagnostics**: Automatic Rust indexing for `[[wikilinks]]`, `![[note]]` embeds, **Backlinks & Unlinked Mentions**, nested `#parent/child` tags, interactive **Workspace / Local Knowledge Graph**, side-by-side **Reference Note Pane**, bookmark anchor relocation with `.supermark/bookmark.json`, and **Workspace Link & Asset Check**.
- **Full Git Workflow & Crash-Safe Reliability**: Direct Git clone & automatic fast-forward pull on clean open, live Explorer badges (`A` / `M` / `D` / `!`), inline **Diff Gutter**, **Git Graph**, 3-way merge conflict resolver, OS-encrypted token storage (Windows DPAPI), multi-file Search & Replace, encoding/line-ending preservation, local `Versions/`, and Hot Exit recovery.
- **Built-in Viewers & Modular Publishing**: Open `.pdf` files (with selectable text) and images directly in tabs; export built-in **PDF** (6-slot text + PNG/JPG headers/footers with divider lines & watermarks), **PNG**, **JPG**, and **HTML**; and install **HWPX**, **Word (`.docx`)**, **EPUB**, **Pandoc HTML**, **Obsidian Markdown**, **Slides**, and **AsciiDoc** exporters from `https://github.com/firegong/SuperMark-extensions.git` alongside paired Light/Dark themes and optional Markdown parsers.

---

## Core Architecture Overview

- **Native Shell (Tauri v2 / Rust)**: Uses Windows 11 `WebView2` instead of Electron, backed by async Rust commands and dedicated modules for document sessions, Git, multi-file search, PKM graph indexing, citations, diagram CLI/Kroki orchestration, Pandoc, and PDF export.
- **CodeMirror 6 Core (`CoreEditor`)**: Lezer Markdown parsing, granular `Hybrid View`, Git diff gutter decorations, `MarkEdit`-compatible extension runtime, and a bundled frontend (`dist/index.html` + on-demand `dist/vendor/`, `dist/fonts/`, `dist/assets/`).
- **Document Lifecycle (`DocumentManager`)**: Encoding (`UTF-8`, `UTF-8 BOM`, `UTF-16LE`, `UTF-16BE`, `EUC-KR/CP949`) and line-ending (`CRLF`/`LF`/`CR`) preservation, `.textbundle`/`.textpack`, `.pdf`/image viewer tabs, `notify` file watchers, local `Versions/`, and interactive 3-way merge on external file conflicts.
- **Unified Extensions & Updates**: Paired Light/Dark themes (`colorScheme: "both"`), optional parsers, and document exporters fetched with SHA-256 verification from [`https://github.com/firegong/SuperMark-extensions.git`](https://github.com/firegong/SuperMark-extensions.git), plus Windows DPAPI `MarkEdit.secretStorage` and signed app updates (`latest.json`).

---

## Repository Structure

```text
SuperMark/
├── README.md                                 # Project introduction (English)
├── README.ko.md, README.ja.md, README.zh-CN.md, README.zh-TW.md, README.es.md, README.fr.md, README.de.md
│                                             # Multilingual project introductions (8 languages)
├── manual/                                   # Detailed User Manual for GitHub (8 languages + UI screenshots)
│   ├── README.md, en/01..08.md               # English manual (8 chapters)
│   ├── ko/, ja/, zh-CN/, zh-TW/, es/, fr/, de/ # Localized manuals (8 chapters each)
│   └── images/                               # App UI screenshots (14 PNGs)
├── LICENSE                                   # MIT License
├── THIRD_PARTY_NOTICES.md                    # Third-party license notices
├── .github/workflows/                        # CI and release workflows (Windows 11)
├── packages/
│   └── core-editor/                          # CoreEditor (CodeMirror 6, Hybrid View, Chrome UI, Preview & Theme Engines)
├── src-tauri/                                # Native host (Rust / Tauri v2)
│   └── src/                                  # bridge, document, extensions, git, knowledge, markdown, menu, pdf, pandoc, search, settings
└── scripts/                                  # Build and automation utilities
```

---

## Build & Verification

### 1. Build & Test `CoreEditor`
```bash
cd packages/core-editor
yarn install
yarn build         # ESLint + TypeScript check + bundled HTML & static assets (dist/)
yarn test:features # Run feature regression suites
yarn test          # Run full CoreEditor Jest test suites
```

### 2. Test & Build the Tauri v2 (Rust) Host
```bash
cargo test --manifest-path src-tauri/Cargo.toml
cargo build --release --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
```

---

## License & Credits

- Author: **firegong** (MIT License)
- Inspired by: [MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit) (MIT License, Copyright (c) 2023 cyanzhong and contributors)
- See `LICENSE`, `THIRD_PARTY_NOTICES.md`, or **Help → Licenses...** inside the app for full license notices.
