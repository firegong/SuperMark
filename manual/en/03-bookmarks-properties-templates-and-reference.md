**English** · [한국어](../ko/03-bookmarks-properties-templates-and-reference.md) · [日本語](../ja/03-bookmarks-properties-templates-and-reference.md) · [简体中文](../zh-CN/03-bookmarks-properties-templates-and-reference.md) · [繁體中文](../zh-TW/03-bookmarks-properties-templates-and-reference.md) · [Español](../es/03-bookmarks-properties-templates-and-reference.md) · [Français](../fr/03-bookmarks-properties-templates-and-reference.md) · [Deutsch](../de/03-bookmarks-properties-templates-and-reference.md) · [Manual Home](../README.md)

# 03. Bookmarks, Properties, Templates & Reference Pane

SuperMark includes structured metadata editors, resilient reading bookmarks, reusable document templates, a side-by-side reference pane, and TextBundle package support.

![Bookmarks Sidebar and Document Properties YAML Modal](../images/04-bookmarks-properties.png)

---

## 1. Document Properties (`YAML` Frontmatter Card)

Click **Properties** in the top toolbar or **Tools → Document Properties (YAML)…** to edit YAML frontmatter visually instead of editing raw keys by hand:

- **Title & Author**: Standard metadata fields used in PDF headers/footers and exports.
- **Date**: Built-in date field with one-click **Today** button.
- **Tags**: Comma-separated document tags indexed alongside inline `#tags` in the **Links** sidebar and **Knowledge Graph**.
- **Syntax Override**: Choose **Default (App Setting)** or pin a specific Markdown parser (`SuperMark Format`, `Extended`, `GFM`, `CommonMark`) per document.
- **Custom YAML**: Edit extra frontmatter keys such as `execute: true` or citation bibliography paths directly inside the structured editor.
- Click **Remove YAML** to strip frontmatter cleanly, or **Apply** to update the top of your Markdown file safely.

---

## 2. Reading Bookmarks & `.supermark/bookmark.json`

SuperMark separates **resume reading** from **review tagging** across the **Bookmarks** popover (top toolbar) and the **Bookmarks** sidebar tab:

### Two Bookmarking Modes
1. **Next Read (`Mark Read…`)**: Stores **one** active reading/editing cursor position per document so you can resume long specs or articles instantly.
2. **Multi-Location Tags (`+ Add Tag`)**: Attach multiple categorized tags (`reading`, `revisit`, `important`, `todo`, or custom workspace tags) to specific lines with optional notes.

### Anchor-Text Line Relocation
If paragraphs earlier in a note are added, edited, or deleted outside bookmarks, SuperMark stores an **anchor-text snippet** alongside each bookmark's line number and automatically re-locates the exact target line when you jump back.

### Preview Selection Bookmarking & Quick Formatting
Inside **Preview** mode, selecting a sentence or phrase lets you attach a bookmark tag right to that passage—or apply **Highlight (`==...==`)**, **Bold**, or **Italic** straight back into the underlying Markdown source.

### Workspace Tag Config (`.supermark/bookmark.json`)
- Filter bookmarks in the sidebar by **Current Document** or **All Folders**, search by text/tag/file, or click tag pills (`All`, `Next Read`, `Important`, `To Check`, etc.).
- Custom workspace tag definitions live inside `<workspace>/.supermark/bookmark.json`:
  ```json
  {
    "version": 1,
    "tags": [
      { "id": "reading", "label": "Next Read", "icon": "📍", "mode": "single", "color": "#2563eb" },
      { "id": "revisit", "label": "Revisit", "icon": "🔖", "mode": "multi", "color": "#d97706" },
      { "id": "important", "label": "Important", "icon": "⭐", "mode": "multi", "color": "#dc2626" },
      { "id": "todo", "label": "To Verify", "icon": "✅", "mode": "multi", "color": "#059669" }
    ],
    "bookmarks": []
  }
  ```
- Click the **Open `bookmark.json`** icon right next to the add-bookmark icon in the **Bookmarks** sidebar header to customize tags or inspect saved entries directly.

---

## 3. Document Templates (`File → New from Template…`)

![New Document from Template Modal](../images/07-templates-modal.png)

Create consistent specs, meeting notes, and research articles in seconds:

1. Open **File → New from Template…**.
2. Pick a built-in or custom workspace template on the left, enter a **Title**, and preview the expanded Markdown on the right.
3. Click **Open Templates Folder** to add or edit `.md` templates in your templates directory.

### Supported Template Placeholders
| Placeholder | Expansion Behavior |
| --- | --- |
| `{{title}}` | Replaced with the document title you typed in the modal |
| `{{date}}` | Replaced with today's date (`YYYY-MM-DD`) |
| `{{cursor}}` | Sets the initial editor cursor position after creating the document |

---

## 4. Side-by-Side Reference Note Pane

Compare another file while drafting without splitting your main tab workflow:

- **How to Open**:
  - Right-click any file in the **Files** sidebar → **Open as Reference Note**, or
  - Choose **View → Toggle Reference Note Pane** / **Tools → Reference Note Pane** / Command Palette (`F1 → Toggle Reference Note Pane`).
- **Controls inside the Reference Pane**:
  - **File Dropdown**: Switch between any file in the current workspace folder.
  - **`Source`**: Toggle between rendered Markdown preview and raw source text.
  - **`Tab`**: Promote the reference note into its own full document tab.
  - **`×`**: Close the Reference Note Pane.

---

## 5. Document Packages (`TextBundle` & `TextPack`)

SuperMark natively supports portable **`.textbundle`** folders and compressed **`.textpack`** archives:
- Open via **File → Open TextBundle...** or drag & drop.
- Local images inside `assets/` inside the bundle resolve seamlessly in both Hybrid View and Preview, and edits save cleanly back into the bundle.

---

[← 02. Writing, Editing, Hybrid View & Outline](02-writing-editing-and-outline.md) · **Chapter 03** · [04. SuperMark Format, Diagrams & Code Chunks →](04-supermark-format-diagrams-and-code.md)
