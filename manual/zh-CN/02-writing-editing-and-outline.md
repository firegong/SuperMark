[English](../en/02-writing-editing-and-outline.md) · [한국어](../ko/02-writing-editing-and-outline.md) · [日本語](../ja/02-writing-editing-and-outline.md) · **简体中文** · [繁體中文](../zh-TW/02-writing-editing-and-outline.md) · [Español](../es/02-writing-editing-and-outline.md) · [Français](../fr/02-writing-editing-and-outline.md) · [Deutsch](../de/02-writing-editing-and-outline.md) · [目录](README.md)

# 02. 撰写、编辑、混合视图与大纲

基于 **CoreEditor（CodeMirror 6）**，将源码编辑、编辑器内实时渲染、可视化表格编辑、大纲重组与智能输入辅助融为一体。

![混合视图与大纲侧边栏](../images/03-hybrid-view-outline.png)

---

## 1. 编辑、混合视图、预览与分栏模式

- **编辑模式**：支持行号、当前行高亮、不可见字符（`从不` / `选区` / `行尾` / `始终`）、自动换行、行高、**打字机模式**及**专注模式 + 专注范围**（`行` / `句子` / `段落`）。
- **混合视图 (`编辑器内实时预览`)**：内联渲染格式化元素，光标进入时自动展开 Markdown 源码；在**设置 → 编辑器 (`livePreviewElements`)** 中可独立开关 8 类元素：`Tables`、`Images`、`Diagrams`、`Math (LaTeX)`、`Note Embeds (![[note]])`、`Callouts, Blockquotes & Rules`、`Task Checkboxes`、`Hide Inactive Markdown Syntax`。
- **预览 (`Ctrl+Shift+V`) 与分栏 (`Ctrl+Shift+P`)**：支持**视图 → 同步预览滚动**。

---

## 2. 斜杠命令、浮动工具栏与可视化表格编辑

- **斜杠命令 (`/`)**：输入 `/` 快速插入标题、列表、任务复选框、标注框、表格、公式、图表、选项卡组和分页符。
- **选区浮动工具栏**：选中文本弹出加粗、斜体、删除线、行内代码、高亮、链接和标题工具栏。
- **格式快捷键**：粗体 (`Ctrl+B`)、斜体 (`Ctrl+I`)、删除线 (`Ctrl+Shift+X`)、无序列表 (`Ctrl+L`)、有序列表 (`Ctrl+Shift+L`)、待办列表 (`Ctrl+Shift+T`)、代码块 (`Ctrl+Shift+C`)、行内/块级公式 (`Ctrl+Shift+E` / `Ctrl+Shift+M`)、引用 (`Ctrl+Shift+Q`)、链接 (`Ctrl+K`)、图片 (`Ctrl+Shift+G`)。
- **可视化表格与 Excel 粘贴**：`Tab`/`Shift+Tab` 跳转单元格；粘贴 Excel/Google Sheets/CSV/TSV 自动生成对齐的 Markdown 表格；支持 **SuperMark Format** `^^` 纵向合并与 `<<` 横向合并，以及命令面板 `Format Table`。

---

## 3. 交互式大纲编辑

在**大纲**侧边栏（或 `Ctrl+Shift+O` 目录浮层）支持点击跳转、重命名（`F2`/双击）、**整节上下移动重组**、**标题升级/降级**与删除章节；**转到**菜单提供返回、跳转到标题 (`Ctrl+Shift+H`)、上一节/下一节。

---

## 4. 深色模式、参考便笺与文件内查找/替换

![深色模式下的查找替换栏与参考便笺面板](../images/06-dark-mode-reference-find.png)

通过**视图 → 浅色模式 / 深色模式**切换视觉主题；`Ctrl+F` / `Ctrl+H` 打开内置查找替换条，支持区分大小写 (`Aa`)、全字匹配 (`ab`)、正则表达式 (`.*`) 与多处替换。

---

## 5. 剪贴板图片粘贴与输入辅助

- **剪贴板贴图 (`Ctrl+V`)**：自动保存图片至**设置 → 助手 → 图片文件夹**（`assets` 或 `images/${documentBaseName}`）并插入相对路径链接。
- **助手与缩进设置**：文件结尾换行、清除行尾空格、输入联想、自动成对符号、智能引号、自定义符号/箭头替换规则（`->` → `→`）、`Tab` 键行为与缩进宽度。

---

[← 01. 快速上手与工作区布局](01-getting-started-and-workspace.md) · **第 02 章** · [03. 书签、文档属性、模板与参考面板 →](03-bookmarks-properties-templates-and-reference.md)
