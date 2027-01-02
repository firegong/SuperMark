<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="96" height="96">
</p>

# SuperMark

[English](README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · **繁體中文** · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

**SuperMark** 是一款基於 **Tauri v2（Rust + WebView2）** 與 **CoreEditor（CodeMirror 6）** 建構的 **Windows 11** 高速 Markdown 編輯器。

它將日常筆記、技術規格文件撰寫、個人知識管理（PKM）、工作區 Git 原始碼控制、圖表與學術引用、閱讀書籤、內建 PDF/圖片檢視器以及多格式出版整合在單一輕量級桌面應用程式中。

<p align="center">
  <img src="manual/images/01-workspace-split.png" alt="SuperMark v1.0.0 分割預覽工作區" width="900">
</p>

---

## 使用者手冊與文件

完整的操作步驟、UI 截圖、設定參考表與快速鍵一覽，已獨立整理於 **[`manual/zh-TW/`](manual/zh-TW/README.md)** 資料夾：

- **使用者手冊 (繁體中文)**: **[manual/zh-TW/README.md](manual/zh-TW/README.md)**
- **其他語言手冊**: [English](manual/README.md) · [한국어](manual/ko/README.md) · [日本語](manual/ja/README.md) · [简体中文](manual/zh-CN/README.md) · [Español](manual/es/README.md) · [Français](manual/fr/README.md) · [Deutsch](manual/de/README.md)
- **SuperMark Format 規範**: **[firegong/Markdown-Super-Set-Format](https://github.com/firegong/Markdown-Super-Set-Format)**
- **佈景主題 · 解析器 · 匯出器擴充儲存庫**: **[https://github.com/firegong/SuperMark-extensions.git](https://github.com/firegong/SuperMark-extensions.git)**

| 章節 | 主題內容 |
| --- | --- |
| 01 | [快速上手與工作區版面](manual/zh-TW/01-getting-started-and-workspace.md) |
| 02 | [撰寫、編輯、混合檢視與大綱](manual/zh-TW/02-writing-editing-and-outline.md) |
| 03 | [書籤、文件屬性、範本與參考面板](manual/zh-TW/03-bookmarks-properties-templates-and-reference.md) |
| 04 | [SuperMark Format、圖表與程式碼執行](manual/zh-TW/04-supermark-format-diagrams-and-code.md) |
| 05 | [PKM、反向連結與知識圖譜](manual/zh-TW/05-pkm-and-knowledge-graph.md) |
| 06 | [Git 原始碼控制、檔案搜尋與穩定性](manual/zh-TW/06-git-search-and-reliability.md) |
| 07 | [檢視器、多格式出版與外部工具連線](manual/zh-TW/07-viewers-publishing-and-external-tools.md) |
| 08 | [設定、主題、擴充功能與快速鍵](manual/zh-TW/08-settings-themes-extensions-and-shortcuts.md) |

---

## 核心亮點 (`v1.0.0`)

- **簡潔桌面工作區與 8 種語言在地化**：全寬 `44px` SuperBook 頂部工具列（`切換側邊欄`長按 450ms 釘選、快捷檔案/資料夾/Git 操作、`編輯 / 預覽 / 分割`、`混合檢視`、`工具`）、可自動隱藏/釘選的 6 分頁側邊欄（`檔案`、`大綱`、`搜尋`、`Git`、`連結`、`書籤`）與支援工作階段還原的圓角文件分頁。**UI 與原生功能表同步支援 8 種語言**（`English`、`한국어`、`日本語`、`简体中文`、`繁體中文`、`Español`、`Français`、`Deutsch` + `跟隨系統`）。
- **高效 CoreEditor 與 `SuperMark Format`**：以 CodeMirror 6 為核心，支援依元素開關的**混合檢視**（`livePreviewElements`）、斜線命令（`/`）、支援 Excel/TSV 貼上與 `^^`/`<<` 儲存格合併的視覺化表格編輯、可複製友善提示框、4 類**圖表/表格標題規範**、Mermaid/PlantUML/D2/Graphviz/draw.io 圖表、LaTeX 數學式、`@citekey` 引用及可選啟用的 `{python run}` / `{node run}` / `{sh run}` 可執行區塊。
- **書籤、文件屬性、範本與參考便箋**：提供視覺化 **YAML 文件屬性**編輯卡、支援錨點定位的「下次閱讀位置」及多位置閱讀標籤（`.supermark/bookmark.json`）、可重複使用的**文件範本**（`{{date}}`、`{{title}}`、`{{cursor}}`）、並排**參考便箋面板**以及 `.textbundle`/`.textpack` 支援。
- **PKM 與工作區診斷**：透過 Rust 即時索引提供 `[[Wiki 連結]]`、`![[筆記]]` 嵌入、**反向連結與未連結提及**、巢狀 `#parent/child` 標籤、**工作區/區域知識圖譜**、並排**參考便箋面板**、依錨點文字定位的書籤（`.supermark/bookmark.json`）與**工作區連結及資源檢查**。
- **完整 Git 工作流程與穩定防護**：支援直接複製儲存庫與乾淨狀態自動拉取、檔案總管即時 Git 徽章（`A` / `M` / `D` / `!`）、**Diff 邊欄**、**Git 圖表**、三方合併衝突解決器、Windows DPAPI 加密權杖保存、多檔案搜尋與取代、編碼與換行保留、本機 `Versions/` 與熱結束復原。
- **內建檢視器與模組化出版**：可於分頁中直接開啟 `.pdf`（支援選取文字）與圖片；內建 **PDF**（6 位置文字與 PNG/JPG 頁首頁尾、分隔線、浮水印）、**PNG**、**JPG**、**HTML** 匯出；並可從 `https://github.com/firegong/SuperMark-extensions.git` 安裝 **HWPX**、**Word（`.docx`）**、**EPUB**、**Pandoc HTML**、**Obsidian Markdown**、**投影片**、**AsciiDoc** 匯出器、淺色/深色配對主題及選用解析器。

---

## 核心架構概覽

- **原生外殼（Tauri v2 / Rust）**：以 Windows 11 `WebView2` 取代 Electron，由非同步 Rust 模組處理文件工作階段、Git、多檔案搜尋、知識圖譜索引、引用、圖表 CLI/Kroki 排程、Pandoc 與 PDF 算繪。
- **CodeMirror 6 核心（`CoreEditor`）**：整合 Lezer Markdown 解析、細粒度**混合檢視**、Git diff 邊欄裝飾、`MarkEdit` 相容擴充執行環境以及單一封裝前端（`dist/index.html` 與依需求載入的靜態資源）。
- **完整文件生命週期（`DocumentManager`）**：自動偵測並保留編碼（`UTF-8`、`UTF-8 BOM`、`UTF-16LE`、`UTF-16BE`、`EUC-KR/CP949`）與換行字元（`CRLF`/`LF`/`CR`），支援 `.textbundle`/`.textpack`、`.pdf`/圖片檢視分頁、`notify` 即時監看、本機 `Versions/` 與外部衝突互動式三方合併。
- **統一擴充與更新機制**：透過 [`https://github.com/firegong/SuperMark-extensions.git`](https://github.com/firegong/SuperMark-extensions.git) 提供具 SHA-256 驗證的淺色/深色配對主題（`colorScheme: "both"`）、解析器與匯出器，搭配 Windows DPAPI `MarkEdit.secretStorage` 與簽章應用程式內更新（`latest.json`）。

---

## 儲存庫結構

```text
SuperMark/
├── README.md                                 # 專案簡介（英文）
├── README.ko.md, README.ja.md, README.zh-CN.md, README.zh-TW.md, README.es.md, README.fr.md, README.de.md
│                                             # 多語言專案簡介（8 種語言）
├── manual/                                   # GitHub 專用詳細使用者手冊（8 種語言 + UI 截圖）
│   ├── README.md, en/01..08.md               # 英文手冊（8 章）
│   ├── ko/, ja/, zh-CN/, zh-TW/, es/, fr/, de/ # 多語言手冊（各 8 章）
│   └── images/                               # 應用程式 UI 截圖（14 張 PNG）
├── LICENSE                                   # MIT 授權條款
├── THIRD_PARTY_NOTICES.md                    # 第三方開源授權聲明
├── .github/workflows/                        # CI 與發佈工作流程（Windows 11）
├── packages/
│   └── core-editor/                          # CoreEditor (CodeMirror 6, 混合檢視, Chrome UI, 預覽與主題引擎)
├── src-tauri/                                # 原生宿主 (Rust / Tauri v2)
│   └── src/                                  # bridge, document, extensions, git, knowledge, markdown, menu, pdf, pandoc, search, settings
└── scripts/                                  # 建置與自動化腳本
```

---

## 建置與驗證

### 1. 建置並測試 `CoreEditor`
```bash
cd packages/core-editor
yarn install
yarn build         # ESLint + TypeScript 檢查 + 封裝 HTML 與靜態資源 (dist/)
yarn test:features # 執行功能回歸測試
yarn test          # 執行完整 CoreEditor Jest 測試套件
```

### 2. 測試並建置 Tauri v2 (Rust) 原生宿主
```bash
cargo test --manifest-path src-tauri/Cargo.toml
cargo build --release --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
```

---

## 授權與致謝

- 作者：**firegong**（MIT License）
- 靈感來源：[MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit)（MIT License, Copyright (c) 2023 cyanzhong and contributors）
- 完整授權與第三方聲明請參閱 `LICENSE`、`THIRD_PARTY_NOTICES.md` 或應用程式內 **說明 → 授權...**。
