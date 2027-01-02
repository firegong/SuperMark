**English** · [한국어](../ko/08-settings-themes-extensions-and-shortcuts.md) · [日本語](../ja/08-settings-themes-extensions-and-shortcuts.md) · [简体中文](../zh-CN/08-settings-themes-extensions-and-shortcuts.md) · [繁體中文](../zh-TW/08-settings-themes-extensions-and-shortcuts.md) · [Español](../es/08-settings-themes-extensions-and-shortcuts.md) · [Français](../fr/08-settings-themes-extensions-and-shortcuts.md) · [Deutsch](../de/08-settings-themes-extensions-and-shortcuts.md) · [Manual Home](../README.md)

# 08. Settings, Themes, Extensions & Shortcuts

---

## 1. Settings Reference (5 Tabs)

Open Settings via the top toolbar gear button, **SuperMark → Settings…**, or `Ctrl+,`.
Settings opens on the **General** tab by default and synchronizes changes immediately with `settings.json` (accessible directly via **Open settings.json**).

| Tab | Key Controls |
| --- | --- |
| **General** *(Default)* | `On Startup` (`New Document` / `Last Session`), `Check for Updates Automatically`, `Appearance` (`System` / `Light` / `Dark`), `Language` (`Follow System` + 8 languages), `New Filename Extension`, `Default Text Encoding`, `Default Line Endings`, `Markdown Parser`, `Manage Parsers…`, `Diagrams` (`Diagram Rendering`, `Diagram Server`), `External Applications` (`Pandoc`, `OpenJDK`, `PlantUML`, `D2`, `Graphviz`, `Git`), `Open settings.json`, `Reset to Defaults` |
| **Editor** | `Font Family` (defaults to `D2Coding`), `Font Size` (`10–36`), `Theme` (paired Light/Dark themes + `Get More Themes...` + `Create Sample Theme...`), `Line Numbers`, `Active Line Indicator`, `Invisible Characters`, `Line Wrapping`, `Typewriter Mode`, `Focus Mode` + `Focus Mode Scope` (`Line` / `Sentence` / `Paragraph`), `Live Preview in Editor (Hybrid View)` + `livePreviewElements` 8 per-element toggles, `Line Height`, `Tab Key Behavior`, `Indent Unit` |
| **Assistant** | `Insert Final Newline`, `Trim Trailing Whitespace`, `Suggest While Typing`, `Auto Character Pairs`, `Smart Quotes`, `Selection Floating Toolbar`, `Image Folder` (`imagePasteFolder`), `Text Replacements` (customizable rules & categories), `Keyboard Shortcuts` interactive key recorder |
| **Preview** | `SuperMark Caption Guidelines`, `Execute Code Chunks` + `Code Execution Timeout (s)` (`1–60`), per-theme `Customize Preview For` (`h1–h6`, `body`, `link`, `code`, `blockquote`, `table` font/size/weight/color with live sample preview & `Reset This Theme`) |
| **Window** | `Reduce Transparency`, `Interface Typography` (`UI Font`, `UI Font Size (px)` `10–28` or OS default), `Folder Tree & Sidebar Typography` (`Folder Tree Font`, `Folder Tree Font Size (px)`) |

---

## 2. Paired Light/Dark Themes & Unified Extensions (`SuperMark-extensions`)

![Manage Theme Extensions Modal Showing Paired Light and Dark Themes](../images/14-extensions-themes.png)

SuperMark manages **Paired Themes**, **Markdown Parsers**, and **Document Exporters** through a single unified GitHub registry:

- **Registry Repository**: [`https://github.com/firegong/SuperMark-extensions.git`](https://github.com/firegong/SuperMark-extensions.git)

### Paired Light/Dark Theme Policy
- Only theme packages providing **both Light and Dark modes** (`colorScheme: "both"`) appear in **Extensions → Manage Theme…** and **Settings → Editor → Theme**, complete with 6-color Light/Dark swatch previews.
- Switching between **View → Light Mode** and **View → Dark Mode** always updates syntax and preview palettes seamlessly within the selected theme family.
- Click **Sample Theme** (in **Manage Theme…**) or **Create Sample Theme…** (in **Settings → Editor**) to generate an editable `supermark-theme-*.js` starter file.

### Extensions Menu Actions
- **Extensions → Manage Theme…**: Browse (`Discover`), manage (`Installed`), and update (`Updates`) paired themes.
- **Extensions → Manage Parsers…**: Install optional Markdown engines (`Extended Markdown`, `GitHub Flavored Markdown`, `CommonMark`, `micromark`, `gMarkdown`).
- **Extensions → Manage Exporters…**: Install document exporters (`HWPX`, `Word DOCX`, `EPUB`, `Pandoc HTML`, `Obsidian MD`, `Interactive Slides`, `Styled Web Article`, `AsciiDoc`).
- **Extensions → Check for Updates…**: Verifies SHA-256 checksums before updating installed extensions.
- **Extensions → Install Extension from URL…**: Install a direct HTTPS `.js` script URL.
- **Extensions → Open Extensions Folder**: Opens `%APPDATA%\SuperMark\` (`scripts/*.js`, `styles/*.css`, `extensions.json`).
- **Extensions → Reload Extensions**: Hot-reloads local extension scripts and CSS immediately.

### Custom `MarkEdit` Extension APIs
Scripts placed in `scripts/supermark-*.js` (plus `styles/*.css`) run safely inside SuperMark's extension host with access to:
- `MarkEdit.registerTheme(...)`
- `MarkEdit.registerMarkdownRenderer(...)`
- `MarkEdit.registerExporter(...)`
- `MarkEdit.addMainMenuItem(...)`
- `MarkEdit.secretStorage` (Windows DPAPI encrypted storage)

---

## 3. Help Menu & Auto-Updates

- **Help → User Manual...**: Opens the manual page matching your active language setting (`manual/ko/README.md` for Korean, `manual/README.md` for English and other locales).
- **Help → SuperMark Home Page**: Opens the localized GitHub README matching your active language (`README.md`, `README.ko.md`, `README.ja.md`, `README.zh-CN.md`, `README.zh-TW.md`, `README.es.md`, `README.fr.md`, `README.de.md`).
- **Help → Version History & Releases** / **Report an Issue...**: Jumps straight to GitHub Releases or Issue tracker.
- **Help → Licenses...**: Displays SuperMark's MIT license and bundled third-party notices.
- **SuperMark → Check for Updates...**: Signed in-app update checks (`latest.json`).

---

## 4. Complete Keyboard Shortcuts Reference

Customize chrome navigation shortcuts anytime under **Settings → Assistant → Keyboard Shortcuts** (click a binding, press your key combo; press **Esc** to cancel or **Backspace/Delete** to clear).

### Search, Navigation & Tabs

| Action | Default Shortcut |
| --- | --- |
| Command Palette | `F1` |
| Quick Open File | `Ctrl+Alt+P` |
| Search in Files | `Ctrl+Shift+F` |
| Find | `Ctrl+F` |
| Replace | `Ctrl+H` |
| Go to Line | `Ctrl+G` |
| Go to Header… | `Ctrl+Shift+H` |
| Toggle Table of Contents | `Ctrl+Shift+O` |
| Toggle Statistics | `Ctrl+Shift+I` |
| New Tab | `Ctrl+T` |
| Close Active Tab | `Ctrl+Alt+W` |
| Reopen Closed Tab | `Ctrl+Shift+T` |
| Switch to Next Tab | `Ctrl+PageDown` / `Ctrl+Tab` |
| Switch to Previous Tab | `Ctrl+PageUp` |

### View & Sidebar

| Action | Default Shortcut |
| --- | --- |
| Toggle Preview | `Ctrl+Shift+V` |
| Toggle Split Preview | `Ctrl+Shift+P` |
| Show Files Sidebar | `Ctrl+Shift+E` |
| Toggle Sidebar (Menu) | `Ctrl+Shift+B` |
| Zoom In / Zoom Out / Actual Size | `Ctrl+=` / `Ctrl+-` / `Ctrl+0` |
| Toggle Full Screen | `F11` |

### Formatting

| Action | Default Shortcut |
| --- | --- |
| Bold / Italic / Strikethrough | `Ctrl+B` / `Ctrl+I` / `Ctrl+Shift+X` |
| Bullet List / Numbered List / Todo List | `Ctrl+L` / `Ctrl+Shift+L` / `Ctrl+Shift+T` |
| Code Block / Blockquote | `Ctrl+Shift+C` / `Ctrl+Shift+Q` |
| Inline Math / Math Block | `Ctrl+Shift+E` / `Ctrl+Shift+M` |
| Insert Hyperlink / Insert Image | `Ctrl+K` / `Ctrl+Shift+G` |

---

[← 07. Viewers, Publishing & External Tools](07-viewers-publishing-and-external-tools.md) · **Chapter 08** · [Manual Home →](../README.md)
