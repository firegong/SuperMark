[English](../en/06-git-search-and-reliability.md) · [한국어](../ko/06-git-search-and-reliability.md) · [日本語](../ja/06-git-search-and-reliability.md) · **简体中文** · [繁體中文](../zh-TW/06-git-search-and-reliability.md) · [Español](../es/06-git-search-and-reliability.md) · [Français](../fr/06-git-search-and-reliability.md) · [Deutsch](../de/06-git-search-and-reliability.md) · [目录](README.md)

# 06. Git 源代码控制、文件搜索与可靠性

![Git 侧边栏与 VS Code 风格 Git 图表](../images/10-git-panel-graph.png)

---

## 1. Git 工作流、自动拉取、徽标与 Diff 边栏

- **从 Git 服务器打开…**：克隆 HTTPS/SSH 仓库并立即作为工作区打开；打开干净且落后于 `origin` 的分支时自动执行 fast-forward `git pull`。
- **实时状态与 Git 图表**：资源管理器显示 **`A` / `M` / `D` / `!`** 状态徽标；编辑器显示 **Git Diff Gutter**；Git 面板支持 **Stage / Unstage / Discard / Commit / Amend / Undo / Fetch / Pull / Push / Sync / Branches / Stash / 3-Way 冲突解决**、Windows DPAPI 加密 **`Token Saved`** 徽标以及点击 **`⤢`** 展开的 VS Code 风格 **Git 图表**。

---

## 2. 文件搜索替换 (`Ctrl+Shift+F`) 与文档保护

![文件内搜索与替换侧边栏](../images/11-search-in-files.png)

- **全工作区搜索替换**：支持区分大小写 (`Aa`)、全字匹配 (`ab`)、正则表达式 (`.*`) 与全局批量替换。
- **编码与保护机制**：自动保留 `UTF-8` / `UTF-8 BOM` / `UTF-16LE` / `UTF-16BE` / `EUC-KR/CP949` 及 `CRLF`/`LF`/`CR`；支持 `notify` 外部修改监视、交互式**三方合并**、本地 `Versions/` 历史与热退出恢复。

---

[← 05. PKM、反向链接与知识图谱](05-pkm-and-knowledge-graph.md) · **第 06 章** · [07. 查看器、多格式发布与外部工具连接 →](07-viewers-publishing-and-external-tools.md)
