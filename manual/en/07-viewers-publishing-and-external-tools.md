**English** · [한국어](../ko/07-viewers-publishing-and-external-tools.md) · [日本語](../ja/07-viewers-publishing-and-external-tools.md) · [简体中文](../zh-CN/07-viewers-publishing-and-external-tools.md) · [繁體中文](../zh-TW/07-viewers-publishing-and-external-tools.md) · [Español](../es/07-viewers-publishing-and-external-tools.md) · [Français](../fr/07-viewers-publishing-and-external-tools.md) · [Deutsch](../de/07-viewers-publishing-and-external-tools.md) · [Manual Home](../README.md)

# 07. Viewers, Publishing & External Tools

SuperMark combines built-in **PDF & image viewing**, print-grade **PDF/PNG/JPG/HTML publishing**, modular **exporter extensions**, and automatic discovery for **external CLI tools**.

![Export as PDF Modal with Live Thumbnails and 6-Slot Header/Footer Controls](../images/12-pdf-export-modal.png)

---

## 1. Built-in PDF Viewer & Image Viewer

### PDF Viewer (`.pdf`)
Open any `.pdf` document via **File → Open...**, clicking in the **Files** sidebar, or drag & drop:
- Displays crisp rendered PDF pages inside a dedicated document tab with a **selectable text layer** so you can highlight and copy passages directly.
- Includes zoom controls, page navigation, and automatic reload when an exported PDF is updated externally.

### Image Viewer
Open `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.avif`, and `.tiff` files directly in tabs:
- **`Fit`**: Scales the image cleanly to fit the viewport.
- **`100%` & Zoom Controls**: Inspect actual pixels or zoom in/out interactively.
- **`Reload`**: Refresh immediately after editing or regenerating an image asset.
- **`Open Externally`**: Hand off to your default Windows 11 image viewer.

---

## 2. Built-in Export (`PDF`, `PNG`, `JPG`, `HTML`) & Printing

Access from **File → Export** or the **Tools** dropdown:

### Export as PDF (`File → Export → PDF…`)
1. **Live Page Preview & Page Selection**: Check/uncheck individual page thumbnails, or use **Select All** / **Deselect All** and **Pages** (`All pages` or custom ranges like `1-3, 5`).
2. **Page Breaks**: Insert `<!-- pb -->` (or **Format → Blocks → Page Break**) anywhere in Markdown to start a new page intentionally.
3. **Layout**: Choose **Paper size** (`A4`, `Letter`, `Legal`, `A5`, etc.) and **Orientation** (`Portrait` / `Landscape`), plus **Margins**.
4. **6-Slot Header & Footer (Text + PNG/JPG Images)**:
   - Configure **Left**, **Center**, and **Right** slots independently for both **Header** and **Footer**.
   - Enter text (including tokens like `{{title}}`, `{{date}}`, or `Company / {{date}}`) **or click `PNG/JPG`** beside any slot to embed an image logo or stamp.
   - Subtle inset horizontal divider rules cleanly separate Header from Body and Body from Footer without touching the page edges.
5. **Watermark**: Optionally add diagonal/text watermarks across exported pages.

### PNG, JPG, HTML, Preview HTML & Slide Preview
- **PNG… / JPG…**: Export styled pages directly as raster images.
- **HTML…**: Export self-contained HTML retaining active preview styles.
- **View → Copy Preview HTML**: Copy rich styled HTML directly to the clipboard.
- **View → Slide Preview**: Present sections separated by headings/rules as interactive slides.
- **File → Print… (`Ctrl+P`)**: Prints the complete paginated document rather than only the visible scroll area.

---

## 3. Modular Export Extensions (`Extensions → Manage Exporters…`)

Keep your core install fast and lightweight by installing only the additional exporters you need from [`https://github.com/firegong/SuperMark-extensions.git`](https://github.com/firegong/SuperMark-extensions.git):

1. Open **Extensions → Manage Exporters…**.
2. Install any format extension on demand:
   - **HWPX (`.hwpx`)** — Korean Hangul Office documents
   - **Word (`.docx`)** — Microsoft Word via Pandoc
   - **EPUB (`.epub`)** — eBook output via Pandoc
   - **Standalone HTML (Pandoc)** — Pandoc self-contained HTML
   - **Obsidian Markdown (`.md`)** — Converts embeds, callouts, highlights, and page breaks into Obsidian syntax
   - **Interactive Slides**, **Styled Web Article**, **AsciiDoc**
3. Newly installed exporters appear immediately under **File → Export** and stay up to date via **Extensions → Check for Updates…**.
4. Need the raw CLI invocation? Run **File → Copy Pandoc Command**.

---

## 4. External Applications Setup (`Settings → General → External Applications`)

![Settings General Tab Showing Connected External Applications](../images/13-settings-general-tools.png)

Non-embedded tools are **automatically detected** on your Windows 11 system and displayed under **Settings → General → External Applications** with a unified **`✓ Connected`** status badge right beneath each path field:

| External App | Setting Key | Used For |
| --- | --- | --- |
| **Pandoc** | `pandocCommand` | Word (`.docx`), EPUB (`.epub`), and Pandoc Standalone HTML exports |
| **OpenJDK Path (Java)** | `javaHome` | Running local PlantUML rendering |
| **PlantUML Command** | `plantumlCommand` | Local PlantUML executable or `plantuml.jar` |
| **D2 Command** | `d2Command` | Local `d2` diagram rendering |
| **Graphviz (`dot`)** | `graphvizCommand` | Local DOT / Graphviz diagram rendering |
| **Git** | `gitCommand` | Source Control sidebar, clone, pull/push, diff gutter, and Git Graph |

If any tool is installed in a custom directory and isn't auto-detected:
1. Open **Settings → General → External Applications**.
2. Paste the path manually or click **Browse…** (`Browse OpenJDK…`).
3. Confirm **`✓ Connected`** (with detected version) appears underneath the field.

---

[← 06. Git Source Control, Search & Reliability](06-git-search-and-reliability.md) · **Chapter 07** · [08. Settings, Themes, Extensions & Shortcuts →](08-settings-themes-extensions-and-shortcuts.md)
