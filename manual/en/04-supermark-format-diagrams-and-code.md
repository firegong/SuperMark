**English** · [한국어](../ko/04-supermark-format-diagrams-and-code.md) · [日本語](../ja/04-supermark-format-diagrams-and-code.md) · [简体中文](../zh-CN/04-supermark-format-diagrams-and-code.md) · [繁體中文](../zh-TW/04-supermark-format-diagrams-and-code.md) · [Español](../es/04-supermark-format-diagrams-and-code.md) · [Français](../fr/04-supermark-format-diagrams-and-code.md) · [Deutsch](../de/04-supermark-format-diagrams-and-code.md) · [Manual Home](../README.md)

# 04. SuperMark Format, Diagrams & Code Chunks

SuperMark ships with its own high-speed, Rust-native Markdown engine — **SuperMark Format (`super`)** — built for technical specifications, engineering notebooks, academic writing, and diagram-rich documentation.

![SuperMark Format Rendered Preview Showcase](../images/08-supermark-format-preview.png)

> For the full grammar reference, see the [SuperMark Format repository](https://github.com/firegong/Markdown-Super-Set-Format).

---

## 1. Switching Markdown Parsers

**SuperMark Format (`super`)** is enabled by default.
- Switch parsers for the active window via **View → Markdown Parser**, or change your default under **Settings → General → Markdown Parser** (or override per file in **Document Properties (YAML)**).
- Additional optional parsers (**Extended Markdown**, **GitHub Flavored Markdown**, **CommonMark**, **micromark**, **gMarkdown**) can be installed on demand via **Extensions → Manage Parsers…** (`https://github.com/firegong/SuperMark-extensions.git`).

---

## 2. Copy-Friendly Callouts & Foldable Blocks

Callouts render with **copy-friendly Unicode character symbols** (`ⓘ`, `✦`, `!!`, `⚠`, `⊘`) instead of external SVG-only icons, so copying rendered preview content into Word, Notion, Outlook, or web editors preserves readable alert badges:

```markdown
> [!tip] Copy-Friendly Callout
> Press `Ctrl+Alt+P` for **Quick Open**, `F1` for **Command Palette**, or `Ctrl+V` to paste screenshots straight into `assets/`.
```

Supported alert types: `note`, `tip`, `important`, `warning`, `caution` (and common aliases).
Foldable sections and custom containers are also supported via fenced divs (`:::callout{collapse}`).

---

## 3. SuperMark Caption Guidelines (4 Categories)

Enable **Settings → Preview → SuperMark Caption Guidelines** (or trigger **Toggle SuperMark Caption Guidelines** in the Command Palette) to apply consistent numbering and captions across four document elements:

| Category | Example Syntax / Metadata | Rendered Result |
| --- | --- | --- |
| **Diagrams** | `<!-- diagram title="SuperMark Desktop Pipeline" -->` above diagram code block | Centered diagram card with formatted title/caption underneath |
| **Tables** | Table caption metadata above or below a Markdown table | Standardized table caption & clean header/border styling |
| **Code Blocks** | Code fence title / caption metadata | Header bar with language badge, caption, and one-click **Copy** button |
| **Figures** | Markdown image with caption metadata / alt text | Centered figure block with figure caption |

---

## 4. Diagrams: Mermaid, PlantUML, D2, Graphviz & draw.io

SuperMark renders five diagram formats natively inside **Hybrid View**, **Preview**, **Split View**, and exported **PDF/HTML**:

- **Mermaid** (` ```mermaid `): Bundled offline (`mermaid.min.js`), requires zero external setup.
- **PlantUML** (` ```plantuml `): Uses local **PlantUML** + **OpenJDK (`java`)** or Kroki server.
- **D2** (` ```d2 `): Uses local **`d2`** CLI or Kroki server.
- **Graphviz** (` ```dot ` / ` ```graphviz `): Uses local **`dot`** CLI (or bundled Viz.js / Kroki).
- **draw.io**: Embedded diagram rendering support.

### Diagram Interactive Controls
- **`Source`**: Toggle between the rendered diagram and its raw diagram code directly inside Preview.
- **`Copy Image`**: Rasterizes the diagram as a high-DPI **PNG** onto the clipboard so you can paste straight into Slack, Teams, PowerPoint, or Word.
- Add `format: png` in block options when you prefer PNG output over inline SVG.

### Local CLI vs Kroki Server (`Settings → General → Diagrams`)
- **Diagram Rendering**:
  - `Auto` *(Local tools, then server)*: Uses locally installed CLI tools first, falling back to the diagram server when unavailable.
  - `Local Only`: Never sends diagram source text over the network; relies solely on bundled engines and tools connected under **External Applications**.
  - `Server Only`: Renders remotely via **Diagram Server** (default Kroki server or your own self-hosted Kroki URL in `settings.json`).

---

## 5. LaTeX Math, Tab Sets, Includes & Citations

- **LaTeX Math**: Inline (`$E = mc^2$`) and display equations (`$$...$$`), plus **Format → Advanced → Math Numbering**.
- **Tab Sets (`Format → Blocks → Tab Set`)**: Group multi-language examples or OS instructions inside `::::{.tabset}` blocks.
- **Keyboard Badges**: Render crisp keycaps with `kbd:[Ctrl+S]` (**Format → Advanced → Keyboard Key**).
- **Variable Substitution, File Inclusion & Definition Lists**: Available under **Format → Advanced**.
- **Academic Citations (`@citekey`)**: When `.bib` or `.csl.json` bibliography files exist in the workspace (or are linked in frontmatter), typing `@` opens citation autocomplete and formats bibliography entries in Preview (and via Pandoc `--citeproc`).

---

## 6. Opt-In Executable Code Chunks (`{python run}`)

SuperMark supports reproducible notebook chunks (`{python run}`, `{node run}` / `{js run}`, `{sh run}`) protected by a **two-step explicit safety guard**:

1. **Settings → Preview → Execute Code Chunks** must be turned **On** (default timeout configurable from `1` to `60` seconds).
2. The active document's YAML frontmatter must explicitly opt in:
   ```yaml
   ---
   execute: true
   ---
   ```

### Output & Caching (`.cache/<label>`)
- Standard output, tables, or generated graphics render directly below the code chunk in Preview.
- Named chunks cache execution results under `.cache/<label>` so re-rendering a document remains fast without unnecessarily re-running expensive scripts.

---

[← 03. Bookmarks, Properties, Templates & Reference Pane](03-bookmarks-properties-templates-and-reference.md) · **Chapter 04** · [05. PKM, Backlinks & Knowledge Graph →](05-pkm-and-knowledge-graph.md)
