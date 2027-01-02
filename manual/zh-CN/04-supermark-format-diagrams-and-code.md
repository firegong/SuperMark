[English](../en/04-supermark-format-diagrams-and-code.md) · [한국어](../ko/04-supermark-format-diagrams-and-code.md) · [日本語](../ja/04-supermark-format-diagrams-and-code.md) · **简体中文** · [繁體中文](../zh-TW/04-supermark-format-diagrams-and-code.md) · [Español](../es/04-supermark-format-diagrams-and-code.md) · [Français](../fr/04-supermark-format-diagrams-and-code.md) · [Deutsch](../de/04-supermark-format-diagrams-and-code.md) · [目录](README.md)

# 04. SuperMark Format、图表与代码执行

![SuperMark Format 预览示例](../images/08-supermark-format-preview.png)

> 完整语法规范请参阅 [SuperMark Format 仓库](https://github.com/firegong/Markdown-Super-Set-Format)。

---

## 1. 切换 Markdown 解析器

默认启用高速 Rust 原生 **SuperMark Format (`super`)**；可在**视图 → Markdown 解析器**或**设置 → 常规**切换，亦可在**扩展 → 管理解析器…**按需安装 `Extended`、`GFM`、`CommonMark`、`micromark`、`gMarkdown`。

---

## 2. 复制友好标注框与 4 类图注规范

- **标注框 (Callouts)**：使用可复制的 Unicode 符号（`ⓘ`、`✦`、`!!`、`⚠`、`⊘`），支持 `note`、`tip`、`important`、`warning`、`caution` 及折叠块 `:::callout{collapse}`。
- **SuperMark 标题图注规范**（**设置 → 预览 → SuperMark Caption Guidelines**）：统一规范 **Diagrams**（`<!-- diagram title="..." -->`）、**Tables**、**Code Blocks**（含一键 Copy 按钮）与 **Figures** 的居中标题排版。

---

## 3. 图表：Mermaid、PlantUML、D2、Graphviz 与 draw.io

支持 **Mermaid**（内置离线 `mermaid.min.js`）、**PlantUML**、**D2**、**Graphviz (`dot`)** 与 **draw.io**。每个图表均提供 **`Source`** 源码切换与 **`Copy Image`**（高分辨率 PNG 复制到剪贴板），支持 `format: png` 及**设置 → 常规 → 图表**中的 `Auto` / `Local Only` / `Server Only`（Kroki）切换。

---

## 4. LaTeX 公式、选项卡组、引用与可选执行代码块

- **数学与扩展语法**：行内/块级 LaTeX 公式、公式编号、嵌套选项卡 `::::{.tabset}`、`kbd:[Ctrl+S]` 按键徽标、变量替换、文件包含、定义列表以及 `.bib`/`.csl.json` `@citekey` 自动补全。
- **可执行代码块 (`{python run}`, `{node run}`, `{sh run}`)**：需同时启用**设置 → 预览 → 执行代码块**（超时 `1–60s`）且文档 YAML Frontmatter 包含 `execute: true` 才会运行，命名代码块自动将输出缓存至 `.cache/<label>`。

---

[← 03. 书签、文档属性、模板与参考面板](03-bookmarks-properties-templates-and-reference.md) · **第 04 章** · [05. PKM、反向链接与知识图谱 →](05-pkm-and-knowledge-graph.md)
