<p align="center">
  <img src="../src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="84" height="84">
</p>

# SuperMark User Manual (`v1.0.0`)

**English** · [한국어](ko/README.md) · [日本語](ja/README.md) · [简体中文](zh-CN/README.md) · [繁體中文](zh-TW/README.md) · [Español](es/README.md) · [Français](fr/README.md) · [Deutsch](de/README.md) · [Back to Project README](../README.md)

Welcome to the official **SuperMark** user manual for **Windows 11**.
SuperMark pairs a fast native **Tauri v2 (Rust + WebView2)** desktop shell with **CoreEditor (CodeMirror 6)**, the built-in **SuperMark Format** engine, Git workspace management, PKM Knowledge Graph tools, reading bookmarks, built-in PDF/image viewers, and modular publishing via [`SuperMark-extensions`](https://github.com/firegong/SuperMark-extensions.git).

![SuperMark Desktop Split Preview Workspace](images/01-workspace-split.png)

---

## Chapters

| # | Chapter | Topics Covered |
| --- | --- | --- |
| 01 | [Getting Started & Workspace Layout](en/01-getting-started-and-workspace.md) | Installation, 8-language UI & native menu setup, `44px` Top Toolbar, auto-hide/pinned 6-tab Sidebar, Tabs, Status Bar, Quick Open, Command Palette |
| 02 | [Writing, Editing, Hybrid View & Outline](en/02-writing-editing-and-outline.md) | Edit / Hybrid View (`livePreviewElements`) / Preview / Split modes, Slash Commands, Visual Table Editor, Interactive Outline, Typing Assistants, Dark Mode, Find & Replace |
| 03 | [Bookmarks, Properties, Templates & Reference Pane](en/03-bookmarks-properties-templates-and-reference.md) | YAML Document Properties, Next Read & multi-location Bookmarks (`.supermark/bookmark.json`), Document Templates, Side-by-Side Reference Note Pane, TextBundle/TextPack |
| 04 | [SuperMark Format, Diagrams & Code Chunks](en/04-supermark-format-diagrams-and-code.md) | Built-in `super` parser, Copy-friendly Callouts, 4-type Caption Guidelines, Mermaid/PlantUML/D2/Graphviz/draw.io diagrams, LaTeX math, Citations, Executable Code Chunks (`{python run}`) |
| 05 | [PKM, Backlinks & Knowledge Graph](en/05-pkm-and-knowledge-graph.md) | Wikilinks, Embeds (`![[note]]`), Backlinks & Unlinked Mentions, Nested `#parent/child` Tags, Workspace & Local Knowledge Graph, Link & Asset Diagnostics |
| 06 | [Git Source Control, Search & Reliability](en/06-git-search-and-reliability.md) | Open from Git Server, auto-pull on clean open, Explorer badges, Diff Gutter, Stage/Commit/Branches/Stash, 3-Way Conflict Resolver, Git Graph, Search in Files, Version History & Hot Exit |
| 07 | [Viewers, Publishing & External Tools](en/07-viewers-publishing-and-external-tools.md) | Built-in PDF Viewer & Image Viewer, PDF Export (6-slot text/PNG/JPG headers & footers, divider lines, watermarks), PNG/JPG/HTML export, Modular Export Extensions (`Manage Exporters...`), External App Paths |
| 08 | [Settings, Themes, Extensions & Shortcuts](en/08-settings-themes-extensions-and-shortcuts.md) | All 5 Settings tabs (`General` default), UI & Sidebar Typography, Paired Light/Dark Themes, `SuperMark-extensions` (`Manage Theme / Parsers / Exporters`), `supermark-*.js` APIs, Help links, Keyboard Shortcuts |

---

## Quick Orientation

```mermaid
flowchart LR
  A["Open File, Folder, or Git Repo"] --> B["Write in Edit, Hybrid, or Split View"]
  B --> C["Organize via Outline, Bookmarks, Links & Graph"]
  C --> D["Collaborate via Git Panel, Graph & File Search"]
  D --> E["Publish to PDF, PNG, JPG, HTML or Exporter Extensions"]
```

### At a Glance: Core Entry Points

- **Settings (`Ctrl+,` or Toolbar gear icon)**: Opens on the **General** tab by default, where you can switch the UI + native menu language across **8 languages** (`Follow System` supported), choose your default **Markdown Parser**, and connect external CLI tools (**Pandoc**, **OpenJDK**, **PlantUML**, **D2**, **Graphviz**, **Git**).
- **Command Palette (`F1`) & Quick Open (`Ctrl+Alt+P`)**: Search and trigger any editor, PKM, Git, bookmark, or publishing command, or jump instantly to workspace files, `@headings`, or `:line` numbers.
- **Extensions Menu (`Extensions → Manage Theme... / Manage Parsers... / Manage Exporters...`)**: Install paired light/dark themes, optional Markdown engines, and document exporters directly from [`https://github.com/firegong/SuperMark-extensions.git`](https://github.com/firegong/SuperMark-extensions.git).
- **Help Menu (`Help → User Manual... / SuperMark Home Page`)**: Automatically opens the localized User Manual or Repository Homepage matching your active language setting.

---

Next: [01. Getting Started & Workspace Layout →](en/01-getting-started-and-workspace.md)
