**English** · [한국어](../ko/05-pkm-and-knowledge-graph.md) · [日本語](../ja/05-pkm-and-knowledge-graph.md) · [简体中文](../zh-CN/05-pkm-and-knowledge-graph.md) · [繁體中文](../zh-TW/05-pkm-and-knowledge-graph.md) · [Español](../es/05-pkm-and-knowledge-graph.md) · [Français](../fr/05-pkm-and-knowledge-graph.md) · [Deutsch](../de/05-pkm-and-knowledge-graph.md) · [Manual Home](../README.md)

# 05. PKM, Backlinks & Knowledge Graph

Opening any workspace folder (**File → Open Folder...**) automatically activates SuperMark's Rust-backed **Personal Knowledge Management (PKM)** indexer for wikilinks, nested `#tags`, backlinks, unlinked mentions, and visual graph navigation.

![Links Sidebar and Knowledge Graph Modal](../images/09-knowledge-graph-pkm.png)

---

## 1. Wikilinks, Note Embeds & Automatic Link Refactoring

- **Wikilink Syntax (`[[...]]`)**:
  - `[[02-hybrid-view]]` — links to a note anywhere in the workspace
  - `[[02-hybrid-view#Hybrid View]]` — links directly to a heading inside another note
  - `[[02-hybrid-view|Hybrid Editing Guide]]` — displays a custom alias label
  - Typing `[[` opens autocomplete across workspace notes; **`Ctrl+Click`** follows the link (`Format → Links → Wikilink`).
- **Note Embeds (`![[...]]`)**:
  - Embed an entire note or specific `#Section` inline inside Preview (and directly inside the editor when **Note Embeds** is turned on under `livePreviewElements`).
- **Automatic Link Refactoring**:
  - Renaming a file from the **Files** sidebar automatically updates matching `[[wikilinks]]` across workspace Markdown files (`update_links_for_rename`) so internal links never rot.

---

## 2. Links Sidebar Tab (`Backlinks`, `Unlinked Mentions` & Nested `#Tags`)

Select the **Links** icon in the segmented sidebar to inspect relationships for the active document:

- **Filter Box**: Narrow down backlinks, mentions, or tags in real time.
- **BACKLINKS**: Shows every note in the workspace linking to the current file, including line numbers (`L19`) and surrounding context excerpts. Click any card to open that note directly at the referencing line.
- **UNLINKED MENTIONS**: Surfaces plain-text references to the active note's filename or title in other workspace files so you can discover hidden connections and convert them into `[[wikilinks]]`.
- **WORKSPACE `#TAGS` (`#parent/child`)**:
  - Hierarchical tags such as `#project/supermark/editor` and `#publishing/pdf` render as a collapsible tag tree with file counts.
  - Supports workspace-wide **Tag Rename** (`rename_workspace_tag`) directly from the Links panel.

---

## 3. Interactive Knowledge Graph

Click **Graph View** inside the **Links** sidebar, **View → Knowledge Graph...**, **Tools → Knowledge Graph**, or press `F1 → Open Knowledge Graph` / `Open Local Graph`:

- **Scope Switcher**:
  - **Workspace Graph**: Maps all connected notes and `#tags` across the workspace folder.
  - **Local Graph (`1-hop`)**: Shows the active note and its direct neighbors.
  - **Local Graph (`2-hop`)**: Expands two degrees outward from the active note.
- **Filter & Visibility Controls**:
  - **`Filter nodes or #tags…`**: Highlight matching clusters immediately.
  - **`#tags`** checkbox: Show or hide tag nodes (`#project/supermark`, etc.).
  - **`Orphans`** checkbox: Show or hide isolated notes with zero links.
- Click any note node on the interactive canvas to jump straight to that document.

---

## 4. Workspace Link & Asset Check (`Diagnostics`)

![Workspace Link and Asset Check Diagnostics Modal](../images/05-diagnostics-and-links.png)

Click **Check Links** inside the **Links** sidebar or run **View → Workspace Link & Asset Check…** (`F1 → Check Workspace Links`) before publishing or committing:

- **Broken Links**: Lists every `[[wikilink]]` or Markdown link whose target note or heading cannot be resolved, with clickable file/line jump (`03-git-workflow.md:12`).
- **Missing Images**: Flags relative image references whose asset file is missing on disk (`assets/cover-preview.png`).
- **Unreferenced Assets**: Finds orphaned files inside `assets/` that no note currently links to, with checkboxes and a one-click **Delete Selected** cleanup action.

---

[← 04. SuperMark Format, Diagrams & Code Chunks](04-supermark-format-diagrams-and-code.md) · **Chapter 05** · [06. Git Source Control, Search & Reliability →](06-git-search-and-reliability.md)
