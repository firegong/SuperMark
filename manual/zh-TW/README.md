<p align="center">
  <img src="../../src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="84" height="84">
</p>

# SuperMark 使用手冊 (`v1.0.0`)

[English](../README.md) · [한국어](../ko/README.md) · [日本語](../ja/README.md) · [简体中文](../zh-CN/README.md) · **繁體中文** · [Español](../es/README.md) · [Français](../fr/README.md) · [Deutsch](../de/README.md) · [返回 README](../../README.zh-TW.md)

歡迎閱讀 **Windows 11** 版 **SuperMark** 官方使用手冊。
SuperMark 結合輕量原生 **Tauri v2（Rust + WebView2）** 外殼與 **CoreEditor（CodeMirror 6）**、內建 **SuperMark Format** 解析器、工作區 Git 原始碼控制、PKM 知識圖譜、閱讀書籤、內建 PDF/圖片檢視器，以及基於 [`SuperMark-extensions`](https://github.com/firegong/SuperMark-extensions.git) 的擴充生態系統。

![SuperMark 分割預覽工作區](../images/01-workspace-split.png)

---

## 目錄

| # | 章節 | 涵蓋內容 |
| --- | --- | --- |
| 01 | [快速上手與工作區版面](01-getting-started-and-workspace.md) | 系統需求、8 種語言介面與原生選單、`44px` 頂部工具列、自動隱藏/釘選 6 分頁側邊欄、分頁、狀態列、快速開啟、命令面板 |
| 02 | [撰寫、編輯、混合檢視與大綱](02-writing-editing-and-outline.md) | 編輯 / 混合檢視（`livePreviewElements`）/ 預覽 / 分割模式、斜線命令（`/`）、視覺化表格編輯、互動式大綱、深色模式、尋找與取代、輸入助手 |
| 03 | [書籤、文件屬性、範本與參考面板](03-bookmarks-properties-templates-and-reference.md) | YAML 文件屬性卡、下次閱讀位置與多位置閱讀標籤（`.supermark/bookmark.json`）、文件範本、並排參考便箋面板、TextBundle/TextPack |
| 04 | [SuperMark Format、圖表與程式碼執行](04-supermark-format-diagrams-and-code.md) | 內建 `super` 解析器、可複製提示框、4 類圖註規範、Mermaid/PlantUML/D2/Graphviz/draw.io、LaTeX 數學式、`@citekey` 引用、可選啟用可執行區塊（`{python run}`） |
| 05 | [PKM、反向連結與知識圖譜](05-pkm-and-knowledge-graph.md) | Wiki 連結（`[[Note]]`）、筆記嵌入（`![[note]]`）、反向連結與未連結提及、巢狀 `#parent/child` 標籤、工作區/區域知識圖譜、連結與資源診斷 |
| 06 | [Git 原始碼控制、檔案搜尋與穩定性](06-git-search-and-reliability.md) | 從 Git 伺服器開啟、乾淨狀態自動拉取、檔案總管徽章、Diff 邊欄、暫存/提交/分支/貯藏、三方衝突解決、Git 圖表、全域搜尋取代、版本紀錄與熱結束復原 |
| 07 | [檢視器、多格式出版與外部工具連線](07-viewers-publishing-and-external-tools.md) | 內建 PDF 檢視器與圖片檢視器、PDF 匯出（6 位置文字與 PNG/JPG 頁首頁尾、分隔線、浮水印）、PNG/JPG/HTML、擴充匯出器（`Manage Exporters...`）、外部應用程式自動連線 |
| 08 | [設定、主題、擴充功能與快速鍵](08-settings-themes-extensions-and-shortcuts.md) | 5 個設定分頁（預設`一般`）、UI 與側邊欄獨立字型、淺色/深色配對主題、`SuperMark-extensions`（`管理主題/解析器/匯出器`）、說明多語系連結、快速鍵總覽 |

---

## 快速作業流程

```mermaid
flowchart LR
  A["開啟檔案 / 資料夾 / Git 儲存庫"] --> B["於編輯 · 混合 · 分割檢視中撰寫"]
  B --> C["透過大綱 · 書籤 · 連結 · 知識圖譜整理結構"]
  C --> D["使用 Git 面板 · 圖表 · 檔案搜尋協作"]
  D --> E["匯出為 PDF · PNG · JPG · HTML 或擴充格式"]
```

- **設定 (`Ctrl+,` 或齒輪圖示)**：預設開啟**一般 (`General`)** 分頁，切換 **8 種語言**（含`跟隨系統`）時同步更新介面與頂部原生選單，並集中管理預設解析器與外部 CLI 工具（`Pandoc`、`OpenJDK`、`PlantUML`、`D2`、`Graphviz`、`Git`）。
- **說明選單 (`說明 → 使用手冊... / SuperMark 首頁`)**：會依目前設定的語言自動開啟對應語言的 GitHub 手冊與首頁。

---

下一章：[01. 快速上手與工作區版面 →](01-getting-started-and-workspace.md)
