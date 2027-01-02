**English** · [한국어](../ko/02-writing-editing-and-outline.md) · [日本語](../ja/02-writing-editing-and-outline.md) · [简体中文](../zh-CN/02-writing-editing-and-outline.md) · [繁體中文](../zh-TW/02-writing-editing-and-outline.md) · [Español](../es/02-writing-editing-and-outline.md) · [Français](../fr/02-writing-editing-and-outline.md) · [Deutsch](../de/02-writing-editing-and-outline.md) · [Manual Home](../README.md)

# 02. Writing, Editing, Hybrid View & Outline

Built on **CoreEditor (CodeMirror 6)**, SuperMark blends clean source editing with inline live rendering, structured table tools, interactive outline restructuring, and smart typing assistance.

![Hybrid View & Outline Sidebar](../images/03-hybrid-view-outline.png)

---

## 1. Edit, Hybrid View, Preview & Split View

Switch modes from the centered pill switcher in the top toolbar, the **View** menu, or keyboard shortcuts:

### Edit Mode
Clean syntax-highlighted Markdown editing with configurable display aids (**Settings → Editor → Display & Edit Behavior**):
- **Line Numbers** & **Active Line Indicator**
- **Invisible Characters**: `Never`, `Selection`, `Trailing`, or `Always`
- **Line Wrapping** & **Line Height**
- **Typewriter Mode**: Keeps the active line comfortably centered vertically while you write.
- **Focus Mode + Scope**: Dims surrounding text outside the active **Line**, **Sentence**, or **Paragraph** (`Settings → Editor → Focus Mode Scope`).

### Hybrid View (`Live Preview in Editor`)
Toggle via the **Hybrid** toolbar pill, **Tools → Live Preview in Editor (Hybrid)**, or **Settings → Editor**:
- Renders formatted elements inline directly inside the CodeMirror editor while automatically revealing the raw Markdown syntax when your cursor enters a block.
- Customize **8 individual element toggles** (`livePreviewElements`) under **Settings → Editor**:
  - `Tables`
  - `Images`
  - `Diagrams (Mermaid / PlantUML / D2 / Dot)`
  - `Math (LaTeX)`
  - `Note Embeds (![[note]])`
  - `Callouts, Blockquotes & Rules`
  - `Task Checkboxes`
  - `Hide Inactive Markdown Syntax`

### Preview (`Ctrl+Shift+V`) & Split View (`Ctrl+Shift+P`)
- **Preview**: Full rendered view with copyable Unicode callouts, rendered diagrams, math, clickable citations, and text-selection actions.
- **Split View**: Side-by-side Editor + Preview with **View → Sync Preview Scroll** keeping both panes aligned while you scroll.

---

## 2. Slash Commands, Selection Toolbar & Visual Table Editor

### Slash Commands (`/`)
Type `/` at the start of a line (or after whitespace) to open an inline palette for inserting headings, bullet/numbered/task lists, callouts, tables, math blocks, diagram blocks, tab sets, or page breaks without lifting your hands from the keyboard.

### Selection Floating Toolbar
When **Settings → Assistant → Selection Floating Toolbar** is enabled, highlighting text in the editor reveals a floating action bar for instant **Bold**, **Italic**, **Strikethrough**, **Inline Code**, **Highlight**, **Link**, and **Heading** formatting.

### Format Menu Quick Reference
- **Headings**: `Heading 1` – `Heading 6` (**Format → Headings**)
- **Inline Emphasis**: Bold (`Ctrl+B`), Italic (`Ctrl+I`), Strikethrough (`Ctrl+Shift+X`), Inline Code, Highlight, Underline, Subscript, Superscript
- **Lists**: Bullet List (`Ctrl+L`), Numbered List (`Ctrl+Shift+L`), Todo List (`Ctrl+Shift+T`)
- **Blocks & Quotes**: Blockquote (`Ctrl+Shift+Q`), Code Block (`Ctrl+Shift+C`), Inline Math (`Ctrl+Shift+E`), Math Block (`Ctrl+Shift+M`), Callout, Fenced Div, Tab Set, Page Break, Horizontal Rule
- **Links & References**: Insert Hyperlink (`Ctrl+K`), Insert Image (`Ctrl+Shift+G`), Wikilink, Footnote, Table of Contents
- **Advanced (`Format → Advanced`)**: Variable Substitution, File Inclusion, Keyboard Key (`kbd:[...]`), Execution Chunk, Diagram Chunk, Math Numbering, Definition List

### Visual Table Editor & Spreadsheet Paste
- Insert a table via `/table` or **Format → Insert Table**.
- Move quickly across cells with `Tab` and `Shift+Tab`.
- **Excel / CSV / TSV Paste**: Copy a grid from Excel, Google Sheets, or Numbers and paste (`Ctrl+V`) into SuperMark — tabular clipboard data automatically converts into a formatted Markdown table.
- **Cell Merging (`SuperMark Format`)**: Use `^^` to merge vertically with the cell above, or `<<` to merge horizontally with the cell to the left.
- **Table Toolbar & Formatting**: Use Command Palette (`F1`) commands **Format Table**, **Add Table Row**, and **Add Table Column** (or click the contextual table toolbar) to auto-align pipes cleanly.

---

## 3. Interactive Outline Editing & Section Navigation

Open the **Outline** tab in the sidebar (or press `Ctrl+Shift+O` for the **Table of Contents** popover):

- **Click to Jump**: Click any `H1`–`H6` entry to scroll the editor smoothly to that section.
- **Rename Headings**: Double-click or press `F2` on an outline entry to edit its title inline.
- **Reorder Sections**: Move an entire heading section (along with its body paragraphs and nested subheadings) up or down without manual cut-and-paste.
- **Promote / Demote Heading Levels**: Shift a heading one level higher (`Level -1`, e.g., `H3` → `H2`) or lower (`Level +1`) in a single click.
- **Delete Section**: Remove a heading section cleanly when restructuring long documents.
- **Go Menu Navigation**:
  - **Go → Go Back** — return to your previous cursor location
  - **Go → Go to Header…** (`Ctrl+Shift+H`) — jump via heading search
  - **Go → Previous Section** / **Next Section** — step heading-by-heading

---

## 4. Dark Mode, Reference Note Pane & In-Editor Find / Replace

![Dark Mode with Find Bar and Reference Note Pane](../images/06-dark-mode-reference-find.png)

- **Light / Dark Theme Switching**: Toggle via **View → Light Mode** / **Dark Mode**, or set **Settings → General → Appearance** (`System` / `Light` / `Dark`). Paired themes update both editor syntax highlighting and workspace chrome together.
- **Find & Replace (`Ctrl+F` / `Ctrl+H`)**: Opens a compact VS Code-style floating Find/Replace widget at the top right of the editor supporting **Match Case (`Aa`)**, **Whole Word (`ab`)**, **Regex (`.*`)**, match counter (`1 of 6`), **Replace**, **Replace All**, and **Edit → Find** commands (`Find Next`, `Find Previous`, `Use Selection for Find`, `Select Next Occurrence`, `Select All Occurrences`).

---

## 5. Clipboard Image Paste & Typing Assistants

### Clipboard Image Paste (`Settings → Assistant → Image Folder`)
Pasting an image or screenshot (`Ctrl+V`) automatically saves the PNG/JPG asset relative to the document and inserts `![](assets/...)`.
- Configure `Image Folder` using static relative paths (`assets`, `.`) or dynamic tokens such as `images/${documentBaseName}`.

### File Formatting, Smart Typography & Auto-Replacements
Configure under **Settings → Assistant**:
- **Format Files**: `Insert Final Newline`, `Trim Trailing Whitespace`
- **Words & Characters**: `Suggest While Typing`, `Auto Character Pairs` (`()`, `[]`, `""`, `**`), `Smart Quotes`
- **Text Replacements**: Built-in and customizable replacement rules organized by category (e.g., Arrows `->` → `→`, `<=>` → `⇔`, Comparisons `!=` → `≠`, Typography `--` → `—`), with per-category toggles and custom rule editor.
- **Indentation (`Settings → Editor`)**: Configure `Tab Key Behavior` and `Indent Unit` (`2 Spaces`, `4 Spaces`, `Tab`).

---

[← 01. Getting Started & Workspace Layout](01-getting-started-and-workspace.md) · **Chapter 02** · [03. Bookmarks, Properties, Templates & Reference Pane →](03-bookmarks-properties-templates-and-reference.md)
