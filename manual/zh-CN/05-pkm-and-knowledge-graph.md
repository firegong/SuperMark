[English](../en/05-pkm-and-knowledge-graph.md) · [한국어](../ko/05-pkm-and-knowledge-graph.md) · [日本語](../ja/05-pkm-and-knowledge-graph.md) · **简体中文** · [繁體中文](../zh-TW/05-pkm-and-knowledge-graph.md) · [Español](../es/05-pkm-and-knowledge-graph.md) · [Français](../fr/05-pkm-and-knowledge-graph.md) · [Deutsch](../de/05-pkm-and-knowledge-graph.md) · [目录](README.md)

# 05. PKM、反向链接与知识图谱

![链接侧边栏与知识图谱模态框](../images/09-knowledge-graph-pkm.png)

---

## 1. 双向链接、笔记嵌入与链接自动重构

- **双向链接 (`[[...]]`)**：支持 `[[笔记]]`、`[[笔记#标题]]`、`[[笔记|别名]]`、`[[` 自动补全与 `Ctrl+点击`跳转。
- **笔记嵌入 (`![[...]]`)**：在预览及混合视图中直接内联展开笔记或指定章节。
- **重命名自动更新链接**：在**文件**侧边栏重命名笔记时自动更新整个工作区的 `[[wikilink]]`。

---

## 2. 链接侧边栏（反向链接、未链接提及与 `#parent/child` 标签）

查看实时索引的 **BACKLINKS**（带行号与上下文摘录）、**UNLINKED MENTIONS**（一键转为 `[[wikilink]]`）以及树形分组的 **WORKSPACE `#TAGS`**，支持工作区级标签批量重命名。

---

## 3. 交互式知识图谱与链接资源诊断

- **知识图谱**：支持 **Workspace Graph** 与 **Local (`1-hop` / `2-hop`)** 视图，提供节点筛选、**`#tags`** 与 **`Orphans`** 显隐控制及点击跳转。
- **工作区链接与资源检查 (`Check Links`)**：自动扫描 **Broken Links**、**Missing Images** 以及未被引用的 **Unreferenced Assets**，支持勾选后 **Delete Selected** 一键清理。

![工作区链接与资源检查模态框](../images/05-diagnostics-and-links.png)

---

[← 04. SuperMark Format、图表与代码执行](04-supermark-format-diagrams-and-code.md) · **第 05 章** · [06. Git 源代码控制、文件搜索与可靠性 →](06-git-search-and-reliability.md)
