[English](../en/07-viewers-publishing-and-external-tools.md) · [한국어](../ko/07-viewers-publishing-and-external-tools.md) · [日本語](../ja/07-viewers-publishing-and-external-tools.md) · **简体中文** · [繁體中文](../zh-TW/07-viewers-publishing-and-external-tools.md) · [Español](../es/07-viewers-publishing-and-external-tools.md) · [Français](../fr/07-viewers-publishing-and-external-tools.md) · [Deutsch](../de/07-viewers-publishing-and-external-tools.md) · [目录](README.md)

# 07. 查看器、多格式发布与外部工具连接

![PDF 导出模态框与 6 位置页眉页脚](../images/12-pdf-export-modal.png)

---

## 1. 内置 PDF 查看器与图片查看器

- **PDF 查看器 (`.pdf`)**：支持文本选择复制、缩放、翻页和外部重新生成后自动重载。
- **图片查看器**：直接打开 `.png`、`.jpg`、`.jpeg`、`.gif`、`.webp`、`.svg`、`.bmp`、`.ico`、`.avif`、`.tiff`，支持 **`Fit`** / **`100%`** / 缩放 / **`Reload`** / **`Open Externally`**。

---

## 2. 内置导出 (`PDF`, `PNG`, `JPG`, `HTML`) 与扩展导出器

- **导出 PDF (`文件 → 导出 → PDF…`)**：提供实时页面缩略图、纸张与方向设置、`<!-- pb -->` 手动分页、**6 位置页眉页脚（支持文本变量与 PNG/JPG 图片）**＋内缩淡色水平分隔线以及水印。
- **PNG / JPG / HTML / 幻灯片 / 打印**：支持图像导出、HTML 导出、复制预览 HTML、幻灯片预览与整篇分页打印 (`Ctrl+P`)。
- **扩展导出器 (`扩展 → 管理导出器…`)**：从 `https://github.com/firegong/SuperMark-extensions.git` 按需安装 **HWPX (`.hwpx`)**、**Word (`.docx`)**、**EPUB (`.epub`)**、**Standalone HTML (Pandoc)**、**Obsidian Markdown**、**Interactive Slides**、**Styled Web Article**、**AsciiDoc**；支持**复制 Pandoc 命令**。

---

## 3. 外部应用自动检测与手动连接

![设置常规选项卡外部应用 Connected 状态](../images/13-settings-general-tools.png)

在**设置 → 常规 → 外部应用程序**下自动探测并在输入框下方统一显示 **`✓ Connected`** 状态（未找到时可点击 **Browse…** 手动指定）：**Pandoc** (`pandocCommand`)、**OpenJDK** (`javaHome`)、**PlantUML** (`plantumlCommand`)、**D2** (`d2Command`)、**Graphviz** (`graphvizCommand`) 与 **Git** (`gitCommand`)。

---

[← 06. Git 源代码控制、文件搜索与可靠性](06-git-search-and-reliability.md) · **第 07 章** · [08. 设置、主题、扩展与快捷键 →](08-settings-themes-extensions-and-shortcuts.md)
