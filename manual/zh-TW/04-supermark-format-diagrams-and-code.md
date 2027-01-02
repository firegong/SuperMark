[English](../en/04-supermark-format-diagrams-and-code.md) · [한국어](../ko/04-supermark-format-diagrams-and-code.md) · [日本語](../ja/04-supermark-format-diagrams-and-code.md) · [简体中文](../zh-CN/04-supermark-format-diagrams-and-code.md) · **繁體中文** · [Español](../es/04-supermark-format-diagrams-and-code.md) · [Français](../fr/04-supermark-format-diagrams-and-code.md) · [Deutsch](../de/04-supermark-format-diagrams-and-code.md) · [目錄](README.md)

# 04. SuperMark Format、圖表與程式碼執行

![SuperMark Format 預覽展示](../images/08-supermark-format-preview.png)

> 完整語法規範請參閱 [SuperMark Format 儲存庫](https://github.com/firegong/Markdown-Super-Set-Format)。

---

## 1. 解析器切換、提示框與 4 類圖註規範

- 預設啟用 Rust 原生 **SuperMark Format (`super`)**；亦可於**擴充功能 → 管理解析器…**安裝 `Extended`、`GFM`、`CommonMark`、`micromark`、`gMarkdown`。
- **可複製提示框 (Callouts)** 使用 Unicode 符號（`ⓘ`、`✦`、`!!`、`⚠`、`⊘`）與可收合區塊 `:::callout{collapse}`。
- **SuperMark 標題圖註規範**統一處理 **Diagrams**（`<!-- diagram title="..." -->`）、**Tables**、**Code Blocks**（含 Copy 按鈕）與 **Figures**。

---

## 2. 圖表、LaTeX 數學、引用與可執行區塊

- 支援 **Mermaid**（內建離線）、**PlantUML**、**D2**、**Graphviz (`dot`)** 與 **draw.io**，提供 **`Source`** 切換、`Copy Image`（PNG 剪貼簿複製）、`format: png` 及 `Auto` / `Local Only` / `Server Only`（Kroki）選項。
- 支援 LaTeX 數學式與編號、`::::{.tabset}` 分頁群組、`kbd:[Ctrl+S]`、變數替換、檔案包含及 `.bib`/`.csl.json` `@citekey` 引用。
- **可執行程式碼區塊 (`{python run}`, `{node run}`, `{sh run}`)** 需同時開啟**設定 → 預覽 → 執行程式碼區塊**且檔案 YAML 明確宣告 `execute: true` 才會執行，並將輸出快取至 `.cache/<label>`。

---

[← 03. 書籤、文件屬性、範本與參考面板](03-bookmarks-properties-templates-and-reference.md) · **第 04 章** · [05. PKM、反向連結與知識圖譜 →](05-pkm-and-knowledge-graph.md)
