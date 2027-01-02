<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="96" height="96">
</p>

# SuperMark

[English](README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · **简体中文** · [繁體中文](README.zh-TW.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

**SuperMark** 是一款基于 **Tauri v2（Rust + WebView2）** 与 **CoreEditor（CodeMirror 6）** 构建的 **Windows 11** 平台高速 Markdown 编辑器。

它将日常笔记、技术文档撰写、个人知识管理（PKM）、工作区 Git 源代码控制、图表与学术引用、阅读书签、内置 PDF/图片查看器以及多格式出版统一在一个轻量级桌面应用中。

<p align="center">
  <img src="manual/images/01-workspace-split.png" alt="SuperMark v1.0.0 分栏预览工作区" width="900">
</p>

---

## 用户手册与文档

详细的功能操作指南、UI 截图、设置参考表及快捷键列表已整理至专用 **[`manual/zh-CN/`](manual/zh-CN/README.md)** 目录：

- **用户手册 (简体中文)**: **[manual/zh-CN/README.md](manual/zh-CN/README.md)**
- **其他语言手册**: [English](manual/README.md) · [한국어](manual/ko/README.md) · [日本語](manual/ja/README.md) · [繁體中文](manual/zh-TW/README.md) · [Español](manual/es/README.md) · [Français](manual/fr/README.md) · [Deutsch](manual/de/README.md)
- **SuperMark Format 规范**: **[firegong/Markdown-Super-Set-Format](https://github.com/firegong/Markdown-Super-Set-Format)**
- **主题 · 解析器 · 导出器扩展仓库**: **[https://github.com/firegong/SuperMark-extensions.git](https://github.com/firegong/SuperMark-extensions.git)**

| 章节 | 内容概览 |
| --- | --- |
| 01 | [快速上手与工作区布局](manual/zh-CN/01-getting-started-and-workspace.md) |
| 02 | [撰写、编辑、混合视图与大纲](manual/zh-CN/02-writing-editing-and-outline.md) |
| 03 | [书签、文档属性、模板与参考面板](manual/zh-CN/03-bookmarks-properties-templates-and-reference.md) |
| 04 | [SuperMark Format、图表与代码执行](manual/zh-CN/04-supermark-format-diagrams-and-code.md) |
| 05 | [PKM、反向链接与知识图谱](manual/zh-CN/05-pkm-and-knowledge-graph.md) |
| 06 | [Git 源代码控制、文件搜索与可靠性](manual/zh-CN/06-git-search-and-reliability.md) |
| 07 | [查看器、多格式发布与外部工具连接](manual/zh-CN/07-viewers-publishing-and-external-tools.md) |
| 08 | [设置、主题、扩展与快捷键](manual/zh-CN/08-settings-themes-extensions-and-shortcuts.md) |

---

## 核心亮点 (`v1.0.0`)

- **简洁桌面工作区与 8 种语言本地化**：全宽 `44px` SuperBook 顶部工具栏（`切换侧边栏`长按 450ms 固定、快捷文件/文件夹/Git 操作、`编辑 / 预览 / 分栏`、`混合视图`、`工具`）、自动隐藏/固定的 6 标签页侧边栏（`文件`、`大纲`、`搜索`、`Git`、`链接`、`书签`）及支持会话恢复的圆角文档标签页。**界面与原生菜单同步支持 8 种语言**（`English`、`한국어`、`日本語`、`简体中文`、`繁體中文`、`Español`、`Français`、`Deutsch` + `跟随系统`）。
- **高性能 CoreEditor 与 `SuperMark Format`**：基于 CodeMirror 6，支持按元素控制的**混合视图**（`livePreviewElements`）、斜杠命令（`/`）、支持 Excel/TSV 粘贴与 `^^`/`<<` 合并单元格的可视化表格编辑、可复制友好标注框、4 类**标题图注规范**、Mermaid/PlantUML/D2/Graphviz/draw.io 图表、LaTeX 数学公式、`@citekey` 引用以及可选启用的 `{python run}` / `{node run}` / `{sh run}` 可执行代码块。
- **书签、文档属性、模板与参考便笺**：提供可视化 **YAML 文档属性**编辑卡、支持锚点定位的「下次阅读位置」及多位置阅读标签（`.supermark/bookmark.json`）、可复用**文档模板**（`{{date}}`、`{{title}}`、`{{cursor}}`）、并排**参考便笺面板**以及 `.textbundle`/`.textpack` 支持。
- **PKM 与工作区诊断**：基于 Rust 实时索引提供 `[[双向链接]]`、`![[笔记]]` 嵌入、**反向链接与未链接提及**、嵌套 `#parent/child` 标签、**工作区/局部知识图谱**、并排**参考便笺面板**、基于锚点文本的书签（`.supermark/bookmark.json`）及**工作区链接与资源检查**。
- **完整 Git 工作流与崩溃安全保障**：支持仓库克隆与干净状态自动拉取、资源管理器实时 Git 徽标（`A` / `M` / `D` / `!`）、**Diff 边栏**、**Git 图表**、三方合并冲突解决器、Windows DPAPI 加密令牌存储、多文件搜索替换、编码与换行符保留、本地 `Versions/` 历史及热退出恢复。
- **内置查看器与模块化出版**：在标签页内直接打开 `.pdf`（可选中文本）和图片文件；支持内置 **PDF**（6 位置文本与 PNG/JPG 页眉页脚、分隔线、水印）、**PNG**、**JPG**、**HTML** 导出；并可从 `https://github.com/firegong/SuperMark-extensions.git` 按需安装 **HWPX**、**Word（`.docx`）**、**EPUB**、**Pandoc HTML**、**Obsidian Markdown**、**幻灯片**、**AsciiDoc** 导出器、浅色/深色配对主题及可选 Markdown 解析器。

---

## 核心架构概览

- **原生外壳（Tauri v2 / Rust）**：采用 Windows 11 `WebView2` 替代 Electron，由异步 Rust 模块处理文档会话、Git、多文件搜索、知识图谱索引、引用、图表 CLI/Kroki 调度、Pandoc 及 PDF 渲染。
- **CodeMirror 6 内核（`CoreEditor`）**：集成 Lezer Markdown 解析、细粒度**混合视图**、Git diff 边栏装饰、`MarkEdit` 兼容扩展运行时以及单文件打包前端（`dist/index.html` 与按需静态资源）。
- **完整文档生命周期（`DocumentManager`）**：自动识别并保留编码（`UTF-8`、`UTF-8 BOM`、`UTF-16LE`、`UTF-16BE`、`EUC-KR/CP949`）与换行符（`CRLF`/`LF`/`CR`），支持 `.textbundle`/`.textpack`、`.pdf`/图片查看标签页、`notify` 文件监视、本地 `Versions/` 与外部冲突交互式三方合并。
- **统一扩展与更新机制**：通过 [`https://github.com/firegong/SuperMark-extensions.git`](https://github.com/firegong/SuperMark-extensions.git) 提供经 SHA-256 校验的浅色/深色配对主题（`colorScheme: "both"`）、解析器与导出器扩展，并配备 Windows DPAPI `MarkEdit.secretStorage` 与签名应用内更新（`latest.json`）。

---

## 仓库结构

```text
SuperMark/
├── README.md                                 # 项目简介（英文）
├── README.ko.md, README.ja.md, README.zh-CN.md, README.zh-TW.md, README.es.md, README.fr.md, README.de.md
│                                             # 多语言项目简介（8 种语言）
├── manual/                                   # 面向 GitHub 的详细用户手册（8 种语言 + UI 截图）
│   ├── README.md, en/01..08.md               # 英文手册（8 章）
│   ├── ko/, ja/, zh-CN/, zh-TW/, es/, fr/, de/ # 多语言手册（各 8 章）
│   └── images/                               # 应用 UI 截图（14 张 PNG）
├── LICENSE                                   # MIT 许可证
├── THIRD_PARTY_NOTICES.md                    # 第三方开源许可声明
├── .github/workflows/                        # CI 与发布工作流（Windows 11）
├── packages/
│   └── core-editor/                          # CoreEditor (CodeMirror 6, 混合视图, Chrome UI, 预览与主题引擎)
├── src-tauri/                                # 原生宿主 (Rust / Tauri v2)
│   └── src/                                  # bridge, document, extensions, git, knowledge, markdown, menu, pdf, pandoc, search, settings
└── scripts/                                  # 构建与自动化脚本
```

---

## 构建与验证

### 1. 构建并测试 `CoreEditor`
```bash
cd packages/core-editor
yarn install
yarn build         # ESLint + TypeScript 检查 + 打包 HTML 与静态资源 (dist/)
yarn test:features # 运行功能回归测试
yarn test          # 运行完整 CoreEditor Jest 测试套件
```

### 2. 测试并构建 Tauri v2 (Rust) 原生宿主
```bash
cargo test --manifest-path src-tauri/Cargo.toml
cargo build --release --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
```

---

## 许可证与致谢

- 作者：**firegong**（MIT License）
- 灵感来源：[MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit)（MIT License, Copyright (c) 2023 cyanzhong and contributors）
- 完整许可与第三方声明请参见 `LICENSE`、`THIRD_PARTY_NOTICES.md` 或应用内 **帮助 → 许可证...**。
