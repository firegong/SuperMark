[English](../en/01-getting-started-and-workspace.md) · [한국어](../ko/01-getting-started-and-workspace.md) · [日本語](../ja/01-getting-started-and-workspace.md) · [简体中文](../zh-CN/01-getting-started-and-workspace.md) · **繁體中文** · [Español](../es/01-getting-started-and-workspace.md) · [Français](../fr/01-getting-started-and-workspace.md) · [Deutsch](../de/01-getting-started-and-workspace.md) · [目錄](README.md)

# 01. 快速上手與工作區版面

![SuperMark 分割工作區與檔案總管](../images/01-workspace-split.png)

---

## 1. 系統需求與支援檔案

- **作業系統**：Windows 11（64 位元，內建 WebView2 執行環境）。
- **支援開啟**：`.md` / `.markdown` / `.txt`、程式語言原始碼（`.rs`、`.py`、`.ts`、`.js`、`.json`、`.yaml` 等）、`.textbundle` / `.textpack` 封裝（**檔案 → 開啟 TextBundle...**）、`.pdf` 文件（可選取複製文字）以及圖片（`.png`、`.jpg`、`.jpeg`、`.gif`、`.webp`、`.svg`、`.bmp`、`.ico`、`.avif`、`.tiff`）。
- **啟動行為**：可在**設定 → 一般 → 啟動時**選擇建立**新文件**或還原**上次工作階段**（已開啟分頁、作用中檔案、釘選狀態、游標位置與工作區資料夾）。

---

## 2. 8 種語言與 `44px` 頂部工具列

- **8 種語言同步翻譯**：支援**系統預設 (`Follow System`)**、`English`、`한국어`、`日本語`、`简体中文`、`繁體中文`、`Español`、`Français`、`Deutsch`，切換後介面與原生選單欄即時生效，且**說明 → 使用手冊... / SuperMark 首頁**會連結至對應語言頁面。
- **頂部工具列**：
  - **左側**：**切換側邊欄**（短按顯示/隱藏；**長按約 450ms** 釘選/取消釘選並顯示圖釘徽章）、**開啟檔案**、**開啟資料夾**、**從 Git 伺服器開啟**、**快速開啟**、**設定**。
  - **中間**：**編輯 · 預覽 · 分割** 模式切換器。
  - **右側**：**行號**、**屬性**、**書籤**、**混合檢視**、**工具**下拉選單（儲存、混合檢視、YAML 屬性、標記閱讀、知識圖譜、參考面板、命令面板、Git 複製、管理主題、匯出 PDF、列印、設定）。

---

## 3. 6 分頁分段側邊欄、文件分頁與狀態列

- **6 分頁側邊欄**：**檔案**（顯示 `.supermark` 等點開頭資料夾與 Git **`A`/`M`/`D`/`!`** 徽章；**檔案 → 關閉資料夾**可收合）、**大綱**、**搜尋**、**Git**、**連結**、**書籤**。
- **圓角文件分頁**：各分頁獨立保留捲動位置、復原堆疊與未儲存狀態（`Ctrl+T`、`Ctrl+Alt+W`、`Ctrl+Shift+T`、`Ctrl+Tab` / `Ctrl+PageDown` / `Ctrl+PageUp`）。
- **互動式狀態列**：左側顯示語法與 Git 分支（`main ↑1`）；右側可點擊 **`Ln X, Col Y`**（移至行 `Ctrl+G`）、**`LF`/`CRLF`/`CR`**（換行轉換）、編碼、字數/閱讀時間與 **`Set Goal`**（設定目標字數）。

---

## 4. 快速開啟 (`Ctrl+Alt+P`) 與命令面板 (`F1`)

![命令面板與快速開啟浮層](../images/02-quick-open-palette.png)

- 無前綴 / `Ctrl+Alt+P`：模糊搜尋工作區與近期開啟檔案；`>` / `F1`：執行所有指令；`@`：跳至目前文件標題；`:42`：跳至指定行號。

---

[← 手冊首頁](README.md) · **第 01 章** · [02. 撰寫、編輯、混合檢視與大綱 →](02-writing-editing-and-outline.md)
