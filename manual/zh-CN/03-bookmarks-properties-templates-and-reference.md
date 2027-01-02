[English](../en/03-bookmarks-properties-templates-and-reference.md) · [한국어](../ko/03-bookmarks-properties-templates-and-reference.md) · [日本語](../ja/03-bookmarks-properties-templates-and-reference.md) · **简体中文** · [繁體中文](../zh-TW/03-bookmarks-properties-templates-and-reference.md) · [Español](../es/03-bookmarks-properties-templates-and-reference.md) · [Français](../fr/03-bookmarks-properties-templates-and-reference.md) · [Deutsch](../de/03-bookmarks-properties-templates-and-reference.md) · [目录](README.md)

# 03. 书签、文档属性、模板与参考面板

![书签侧边栏与 YAML 文档属性模态框](../images/04-bookmarks-properties.png)

---

## 1. 文档属性 (`YAML` Frontmatter 卡片)

点击工具栏**属性**按钮或**工具 → 文档属性 (YAML)…**，通过表单编辑 `Title`、`Author`、`Date`（含一键 `Today`）、`Tags`、`Syntax`（文件级解析器覆盖）与 `Custom YAML`（如 `execute: true`），支持一键移除 YAML 或应用更新。

---

## 2. 阅读书签与 `.supermark/bookmark.json`

1. **下次阅读位置 (`Mark Read…`)**：每篇文档记录 1 个阅读断点位置。
2. **多位置标签 (`+ Add Tag`)**：支持在多行添加 `reading`、`revisit`、`important`、`todo` 或自定义标签及备注。
- **锚点文本定位**：前文增删行后仍按锚点片段精准回到原句，不漂移。
- **预览划词标记与格式**：在预览中选中文本可直接添加标签或向源码应用 `Highlight` / `Bold` / `Italic`。
- **标签配置文件 (`.supermark/bookmark.json`)**：侧边栏支持切换**当前文档 / 全部文件夹**及标签筛选，点击顶部 `bookmark.json` 图标即可编辑项目标签配色与模式。

---

## 3. 文档模板 (`文件 → 从模板新建…`)

![从模板新建文档弹窗](../images/07-templates-modal.png)

选择内置或自定义模板并输入标题即可实时预览生成结果，支持 `{{title}}`、`{{date}}`、`{{cursor}}` 占位符，可点击 **Open Templates Folder** 管理个人模板。

---

## 4. 并排参考便笺面板与 TextBundle / TextPack

- **参考便笺面板**：右键资源管理器文件 → **作为参考笔记打开**（或**视图 → 切换参考笔记面板**），顶部支持切换文件、`Source` 切换、转为独立 `Tab` 或关闭。
- **TextBundle / TextPack**：通过**文件 → 打开 TextBundle...** 原生读写 `.textbundle` 与 `.textpack` 资源包。

---

[← 02. 撰写、编辑、混合视图与大纲](02-writing-editing-and-outline.md) · **第 03 章** · [04. SuperMark Format、图表与代码执行 →](04-supermark-format-diagrams-and-code.md)
