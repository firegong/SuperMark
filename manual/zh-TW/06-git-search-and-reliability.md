[English](../en/06-git-search-and-reliability.md) · [한국어](../ko/06-git-search-and-reliability.md) · [日本語](../ja/06-git-search-and-reliability.md) · [简体中文](../zh-CN/06-git-search-and-reliability.md) · **繁體中文** · [Español](../es/06-git-search-and-reliability.md) · [Français](../fr/06-git-search-and-reliability.md) · [Deutsch](../de/06-git-search-and-reliability.md) · [目錄](README.md)

# 06. Git 原始碼控制、檔案搜尋與穩定性

![Git 側邊欄與 Git Graph 視窗](../images/10-git-panel-graph.png)

---

## 1. Git 複製、自動拉取、狀態徽章與 Git Graph

- 支援從 Git 伺服器直接複製開啟；開啟乾淨且落後於 `origin` 的分支時自動執行 fast-forward pull。
- 檔案總管即時顯示 **`A`/`M`/`D`/`!`** 徽章，編輯器顯示 **Diff Gutter**；Git 面板提供暫存/取消暫存/提交/修訂/復原/分支/貯藏/3-Way 衝突解決、DPAPI 加密 **`Token Saved`** 徽章與點擊 **`⤢`** 開啟的 **Git Graph**。

---

## 2. 檔案搜尋取代 (`Ctrl+Shift+F`) 與文件防護

![檔案內搜尋與取代側邊欄](../images/11-search-in-files.png)

- 工作區全域搜尋支援區分大小寫 (`Aa`)、全字 (`ab`)、正規表示式 (`.*`) 與 **Replace All**；並保留編碼/換行、`notify` 即時監看、互動式**三方合併**、本機 `Versions/` 與熱結束復原。

---

[← 05. PKM、反向連結與知識圖譜](05-pkm-and-knowledge-graph.md) · **第 06 章** · [07. 檢視器、多格式出版與外部工具連線 →](07-viewers-publishing-and-external-tools.md)
