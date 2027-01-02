<p align="center">
  <img src="../../src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="84" height="84">
</p>

# SuperMark 用户手册 (`v1.0.0`)

[English](../README.md) · [한국어](../ko/README.md) · [日本語](../ja/README.md) · **简体中文** · [繁體中文](../zh-TW/README.md) · [Español](../es/README.md) · [Français](../fr/README.md) · [Deutsch](../de/README.md) · [返回 README](../../README.zh-CN.md)

欢迎阅读 **Windows 11** 版 **SuperMark** 官方用户手册。
SuperMark 将轻量原生 **Tauri v2（Rust + WebView2）** 外壳与 **CoreEditor（CodeMirror 6）**、内置 **SuperMark Format** 解析器、工作区 Git 源代码控制、PKM 知识图谱、阅读书签、内置 PDF/图片查看器以及基于 [`SuperMark-extensions`](https://github.com/firegong/SuperMark-extensions.git) 的扩展生态融为一体。

![SuperMark 分栏预览工作区](../images/01-workspace-split.png)

---

## 目录

| # | 章节 | 涵盖内容 |
| --- | --- | --- |
| 01 | [快速上手与工作区布局](01-getting-started-and-workspace.md) | 系统要求、8 种语言界面与原生菜单、`44px` 顶部工具栏、自动隐藏/固定 6 标签页侧边栏、标签页、状态栏、快速打开、命令面板 |
| 02 | [撰写、编辑、混合视图与大纲](02-writing-editing-and-outline.md) | 编辑 / 混合视图（`livePreviewElements`）/ 预览 / 分栏模式、斜杠命令（`/`）、可视化表格编辑、交互式大纲、深色模式、查找与替换、输入助手 |
| 03 | [书签、文档属性、模板与参考面板](03-bookmarks-properties-templates-and-reference.md) | YAML 文档属性卡、下次阅读位置与多位置阅读标签（`.supermark/bookmark.json`）、文档模板、并排参考便笺面板、TextBundle/TextPack |
| 04 | [SuperMark Format、图表与代码执行](04-supermark-format-diagrams-and-code.md) | 内置 `super` 解析器、可复制标注框、4 类图注规范、Mermaid/PlantUML/D2/Graphviz/draw.io、LaTeX 公式、`@citekey` 引用、可选启用代码块执行（`{python run}`） |
| 05 | [PKM、反向链接与知识图谱](05-pkm-and-knowledge-graph.md) | 双向链接（`[[Note]]`）、笔记嵌入（`![[note]]`）、反向链接与未链接提及、嵌套 `#parent/child` 标签、工作区/局部知识图谱、链接与资源诊断 |
| 06 | [Git 源代码控制、文件搜索与可靠性](06-git-search-and-reliability.md) | 从 Git 服务器打开、干净状态自动拉取、资源管理器徽标、Diff 边栏、暂存/提交/分支/储藏、三方冲突解决、Git 图表、全局搜索替换、版本历史与热退出恢复 |
| 07 | [查看器、多格式发布与外部工具连接](07-viewers-publishing-and-external-tools.md) | 内置 PDF 查看器与图片查看器、PDF 导出（6 位置文本与 PNG/JPG 页眉页脚、分隔线、水印）、PNG/JPG/HTML、扩展导出器（`Manage Exporters...`）、外部应用自动连接 |
| 08 | [设置、主题、扩展与快捷键](08-settings-themes-extensions-and-shortcuts.md) | 5 个设置选项卡（默认`常规`）、UI 与侧边栏独立字体、浅色/深色配对主题、`SuperMark-extensions`（`管理主题/解析器/导出器`）、帮助多语言链接、快捷键汇总 |

---

## 快速入门流程

```mermaid
flowchart LR
  A["打开文件 / 文件夹 / Git 仓库"] --> B["在编辑 · 混合 · 分栏视图中撰写"]
  B --> C["通过大纲 · 书签 · 链接 · 知识图谱整理结构"]
  C --> D["使用 Git 面板 · 图表 · 文件搜索协作"]
  D --> E["导出为 PDF · PNG · JPG · HTML 或扩展格式"]
```

### 核心入口一览

- **设置 (`Ctrl+,` 或工具栏齿轮图标)**：默认打开**常规 (`General`)** 选项卡，可切换 **8 种语言**（含`跟随系统`）并同步更新界面与顶部原生菜单，还可配置默认解析器与外部 CLI 工具（`Pandoc`、`OpenJDK`、`PlantUML`、`D2`、`Graphviz`、`Git`）。
- **命令面板 (`F1`) 与快速打开 (`Ctrl+Alt+P`)**：快速执行所有编辑器、PKM、Git、书签和发布命令，或跳转文件、`@标题`、`:行号`。
- **扩展菜单 (`扩展 → 管理主题 / 管理解析器 / 管理导出器...`)**：从 [`https://github.com/firegong/SuperMark-extensions.git`](https://github.com/firegong/SuperMark-extensions.git) 按需安装浅/深配对主题、解析器及 HWPX/DOCX/EPUB 等导出器。
- **帮助菜单 (`帮助 → 用户手册... / SuperMark 主页`)**：根据当前选定的界面语言自动跳转对应语言版本的 GitHub 手册与主页。

---

下一章：[01. 快速上手与工作区布局 →](01-getting-started-and-workspace.md)
