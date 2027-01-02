<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="96" height="96">
</p>

# SuperMark

[English](README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · **繁體中文** · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

**SuperMark** 是一款以 **Tauri v2（Rust + WebView2）** 建構的 **Windows 11** 平台 Markdown 編輯器。

SuperMark 在輕量原生外殼之上整合了 **CoreEditor（CodeMirror 6）**、**SuperMark Format**、工作區 Git 原始碼控制、知識圖譜導覽、BibTeX/CSL 引用、閱讀書籤、Pandoc 與 PDF/圖片發佈、內建 PDF 檢視器、圖表以及可執行程式碼區塊，全部集中於一個高速桌面應用程式中。

韓語使用指南請參閱 [README.ko.md](README.ko.md)，完整標記規格請參閱 [SuperMark Format 儲存庫](https://github.com/firegong/Markdown-Super-Set-Format)。

---

## 功能亮點與更新（`v1.0.0`）

- **SuperBook 風格桌面工具列與自動隱藏/釘選分段側邊欄**：全寬 44px 頂部工具列左側為快速動作（**長按約 450ms 切換釘選狀態**的 `切換側邊欄`、`開啟檔案`、`開啟資料夾`、`從 Git 伺服器開啟`、`快速開啟`、`設定`），中間為 `編輯 / 預覽 / 分割` 模式切換器，右側為功能膠囊（`行號`、`屬性`、`書籤`、`混合檢視`、`工具`）。6 個分頁的橫向側邊欄（`檔案`、`大綱`、`搜尋`、`Git`、`連結`、`書籤`）在未釘選的情況下，於編輯區取得焦點或點擊外部時自動隱藏。
- **內建 PDF 與圖片檢視器 + 可擴充的多格式發佈**：可直接在 SuperMark 檢視器分頁中開啟 `.pdf` 文件（支援選取文字）和圖片檔案（`.png`、`.jpg`、`.jpeg`、`.gif`、`.webp`、`.svg`、`.bmp`、`.ico`、`.avif`、`.tiff`），提供 `符合視窗` / `100%` / 縮放、`重新載入`、`以外部程式開啟`。除了內建 **PDF / PNG / JPG / HTML** 匯出（支援 6 個位置的文字及 PNG/JPG 頁首/頁尾），亦可在 **擴充功能 → 管理匯出器...**（`firegong/SuperMark-extensions`）中視需要安裝 **HWPX（`.hwpx`）**、**Word（`.docx`）**、**EPUB（`.epub`）**、**獨立 HTML（Pandoc）**、**Obsidian Markdown**、**互動式投影片**、**樣式化網頁文章** 與 **AsciiDoc** 匯出擴充功能。
- **完整的 Git 管理、自動拉取、檔案總管徽章、Git 圖表與 Diff 邊欄**：可透過工具列或 **檔案 → 從 Git 伺服器開啟...** 直接複製儲存庫；開啟資料夾時會自動拉取落後於 origin 且無本機修改的分支（`git_auto_pull_on_open`）；在檔案總管中顯示即時 **`A` / `M` / `D` / `!`** Git 狀態徽章；檢視內嵌 **Git Diff 邊欄** 標記；管理 **暫存 / 取消暫存 / 提交 / 修訂提交 / 復原 / 分支 / 貯藏 / 擷取 / 拉取 / 推送 / 同步 / 衝突 / 權杖與遠端**，以及 VS Code 風格的 **Git 圖表**。
- **工作區書籤與 JSON 標籤設定（`.supermark/bookmark.json`）**：追蹤每份文件獨有的「下次閱讀位置」，以及多位置閱讀標籤（`reading`、`revisit`、`important`、`todo` 或自訂標籤），支援以錨點文字自動重定位行位置、預覽中的文字選取書籤與格式化（`醒目提示`、`粗體`、`斜體`），並可在 `<資料夾>/.supermark/bookmark.json` 中編輯標籤定義。
- **互動式大綱編輯、PKM 與學術出版**：在 **大綱** 面板中重新排序、升級/降級標題章節；瀏覽已建立索引的 **反向連結**、**巢狀 `#parent/child` 標籤**、**知識圖譜**（工作區 / 本機 1 跳與 2 跳）、**參考便箋面板**、**工作區連結與資源檢查**、`.bib`/CSL-JSON `@citekey` 自動補完、可依元素開關的 **混合檢視**（`livePreviewElements`）、**SuperMark Format** 執行區塊（`{python run}`、`{node run}`、`{sh run}` + `.cache/<label>`），以及 **關於 SuperMark** / **說明 → 授權...**。

---

## 核心架構概覽

- **原生外殼（Tauri v2 / Rust）**：使用 Windows 11 `WebView2` 取代 Electron，由非同步 Rust 命令（`AsyncFileDialog` / `AsyncMessageDialog`）及原生模組驅動文件工作階段、搜尋、Git、知識圖譜索引、引用、Pandoc、PDF 算繪與圖表 CLI 執行。
- **CodeMirror 6 核心（`CoreEditor`）**：以 Lezer 解析 Markdown、細緻的 `混合檢視`（`livePreview` 與 `livePreviewElements`）、Git diff 邊欄裝飾、CodeMirror 擴充執行環境（`MarkEdit` API），以及單一檔案封裝的前端（`dist/index.html` + 依需求載入的 `dist/vendor/`、`dist/fonts/`、`dist/assets/`）。
- **完整的文件生命週期（`DocumentManager`）**：
  - 自動偵測並保留編碼（`UTF-8`、`UTF-8 BOM`、`UTF-16LE`、`UTF-16BE`、`EUC-KR/CP949`）與換行字元（`CRLF`/`LF`/`CR`）
  - 原生 `.textbundle` 目錄、`.textpack` 封存（`檔案 → 開啟 TextBundle...`）以及 `.pdf` 檢視器分頁
  - 外部檔案、工作區資料夾與 `settings.json` 的即時監看（`notify`）、熱結束崩潰復原、附保留期限清理的本機 `Versions/` 歷史紀錄，以及外部編輯衝突時的互動式 **三方合併**
- **作業系統整合、擴充功能與更新器**：Windows 11 檔案總管右鍵整合、**SuperMark** 內建淺色/深色主題組合 + 可擴充的使用者/GitHub 主題（`scripts/*.js`、`styles/*.css`、可自訂的範例產生器）、受作業系統保護的 `MarkEdit.secretStorage`（Windows DPAPI），以及具簽章驗證的應用程式內自動更新（`latest.json`）。

---

## 使用指南（v1.0.0）

### 1. 桌面版面、頂部工具列、分頁與側邊欄

- **頂部工具列（`44px`）**：
  - **左側群組**：**切換側邊欄**（短按顯示/隱藏；**長按約 450ms** 釘選/取消釘選並顯示圖釘徽章）、**開啟檔案**、**開啟資料夾**、**快速開啟**、**設定**。
  - **中間分段切換器**：一鍵在 **編輯**、**預覽** 與 **分割** 模式之間切換。
  - **右側群組**：切換 **行號**（於編輯/分割模式顯示）、開啟 **文件屬性**、開啟 **書籤** 彈出面板、切換 **混合檢視**，或開啟 **工具** 下拉選單（`屬性`、`混合檢視`、`閱讀位置`、`圖譜`、`參考面板`、`命令面板`、`Git 複製`、`管理主題`、`匯出 PDF`、`設定`）。
- **6 分頁分段側邊欄**：
  - 透過頂部分段列在 **檔案**、**大綱**、**搜尋**、**Git**、**連結** 與 **書籤** 之間切換。
  - 預設情況下，未釘選的側邊欄會在點擊外部或在編輯器中輸入時自動隱藏；長按 **切換側邊欄**（或使用 **檢視 / 視窗** 的釘選選項）即可使其永久停靠。
- **檔案總管與工作區生命週期**：
  - 透過 **檔案 → 開啟...**（`Ctrl+O`）、**檔案 → 開啟 TextBundle...**、檔案總管點擊/右鍵選單或拖放，開啟 Markdown（`.md`）、純文字（`.txt`）、原始碼（`.rs`、`.py`、`.ts`、`.js`、`.c`、`.cpp`、`.json`、`.yaml` 等）、`.textbundle`/`.textpack` 套件、`.pdf` 文件或圖片檔案（`.png`、`.jpg`、`.jpeg`、`.gif`、`.webp`、`.svg`、`.bmp`、`.ico`、`.avif`、`.tiff`）。
  - **檔案 → 開啟資料夾...** 會開啟工作區資料夾（顯示 `.supermark`、`.github`、`.obsidian` 等點開頭資料夾），在乾淨狀態下自動拉取可快轉的 Git 變更，在修改過的檔案與資料夾上顯示 **`A` / `M` / `D` / `!`** Git 狀態徽章，並在外部檔案變更時自動重新整理。可隨時透過 **檔案 → 收合資料夾** 關閉目前的資料夾。
  - 在檔案總管項目上按右鍵可執行 **新增檔案**、**新增資料夾**、**重新命名**、**刪除**、**以參考筆記開啟** 與 **在檔案管理員中顯示**。
- **圓角文件分頁與工作階段還原**：
  - 透過頂部瀏覽器風格分頁管理多個開啟的筆記，保留每個分頁的捲動位置、復原堆疊與未儲存狀態（`Ctrl+T` 新增分頁、`Ctrl+Alt+W` 關閉分頁、`Ctrl+Shift+T` 重新開啟已關閉的分頁、`Ctrl+Tab` / `Ctrl+PageDown` / `Ctrl+PageUp` 切換分頁，按右鍵可釘選/關閉其他分頁）。啟用 **一般 → 啟動行為 → 上次工作階段** 可自動還原開啟的分頁與上次的工作區資料夾。
- **互動式底部狀態列**：
  - 左側顯示目前語言（`Markdown`、來源語言等）；右側提供可點擊的 **`Ln X, Col Y`**（前往行）、**`LF`/`CRLF`/`CR`**（變更換行字元）、編碼、閱讀時間（`約 N 分鐘`）以及字數/目標進度。

---

### 2. 編輯模式、混合檢視、大綱編輯器與效率工具

- **檢視模式與混合檢視**：
  - **編輯**：純 CodeMirror 6 原始碼編輯器，具全寬目前行醒目提示與覆疊式捲動指示器。
  - **混合檢視**（可透過 **設定 → 編輯器 → 混合檢視** 或右上角 **混合** 按鈕切換）：在編輯器內即時內嵌算繪，隱藏非目前行的 Markdown 語法，並顯示互動式表格（`+ 列`、`+ 欄`、`對齊`、`編輯`）、圖片、圖表、`![[note]]` 內嵌、數學公式、標註與工作核取方塊。可在 **設定 → 編輯器** 的 `livePreviewElements` 中微調內嵌算繪的元素。*（在 **分割檢視** 中，混合檢視的內嵌小工具會暫停，使兩個面板保持清爽。）*
  - **預覽**（`Ctrl+Shift+V`）與 **分割檢視**（`Ctrl+Shift+P`）：雙向捲動同步（**檢視 → 同步預覽捲動**）以及同步的 **尋找** 相符項目捲動。
- **互動式大綱編輯器**：
  - 開啟 **大綱** 側邊欄分頁，可在標題之間跳轉、上下移動章節/標題，或直接在文件中升級/降級標題層級。
- **快速開啟（`Ctrl+Alt+P`）、命令面板（`F1`）與斜線命令（`/`）**：
  - `Ctrl+Alt+P` 以模糊搜尋開啟工作區檔案（`@heading` 跳至標題；`:line` 跳至指定行號）。`F1`（或在快速開啟中輸入 `>`）可搜尋所有命令並即時顯示按鍵徽章。
  - 在新行或空白後輸入 `/` 可插入標題、標註、Mermaid/PlantUML/D2/Graphviz 圖表、數學區塊、表格、`TabSet`、圖說或分頁符號。
- **單字補完、選取工具列與 YAML 屬性**：
  - **設定 → 助理 → 輸入時建議** 提供文件內自動單字建議（包含 Unicode/CJK 詞彙）。
  - 選取文字時會顯示浮動 **選取工具列**；YAML 前置資料會算繪為可編輯的 **屬性卡片**（`title`、`author`、`date`、`tags`、`execute`、自訂欄位），可從頂部工具列或編輯器標題開啟。
- **視覺化表格編輯器與 Excel/TSV 貼上**：
  - 使用 `Tab` / `Shift+Tab` / `Enter` 在表格儲存格間移動，支援 CJK 全形字對齊並保留 SuperMark 的 `^^` 與 `<<` 合併儲存格；貼上 HTML 表格或 TSV 會自動轉換為 Markdown（`Ctrl+Shift+V` 貼上純文字）。

---

### 3. 書籤與閱讀標籤（`.supermark/bookmark.json`）

- **儲存與導覽閱讀位置**：
  - 點擊右上角 **書籤** 膠囊、使用 **書籤** 側邊欄分頁、在編輯器/預覽中按右鍵（**書籤 / 標籤…**），或在 **預覽** 中選取文字（同時提供 **醒目提示**、**粗體** 與 **斜體** 格式化動作）來儲存附標籤的閱讀位置。
  - 內建的每文件唯一 **下次閱讀位置（`reading`）** 會追蹤你停止閱讀的位置；多位置標籤（`revisit`、`important`、`todo`）與自訂標籤可收集附備註的重點段落。
  - **穩健的行重定位**：當編輯造成行位移時，SuperMark 會利用儲存的錨點文字片段自動重定位書籤。
- **工作區 JSON 儲存與自訂標籤（`.supermark/bookmark.json`）**：
  - 開啟工作區資料夾時會初始化 `<資料夾>/.supermark/bookmark.json`（自動遷移舊的 `.supermark/bookmarks.json`），其中包含可設定的 `"tags"` 預設與 `"bookmarks"` 項目：
    ```json
    {
      "version": 1,
      "tags": [
        { "id": "reading", "label": "다음 읽을 곳", "icon": "📍", "mode": "single", "color": "#2563eb" },
        { "id": "revisit", "label": "다시 보기", "icon": "🔖", "mode": "multi", "color": "#d97706" },
        { "id": "important", "label": "중요", "icon": "⭐", "mode": "multi", "color": "#dc2626" },
        { "id": "todo", "label": "확인 필요", "icon": "❓", "mode": "multi", "color": "#7c3aed" }
      ],
      "bookmarks": []
    }
    ```
  - 在書籤面板中點擊 **`⚙️ bookmark.json`** 可在編輯器分頁開啟 `.supermark/bookmark.json`；儲存後標籤預設與篩選會立即更新。

---

### 4. SuperMark Format：標註、圖說、圖表、執行區塊與引用

- **Markdown 解析器**：**SuperMark Format**（`super`，以原生 Rust 算繪加速）為內建預設解析器。可依需求從 **擴充功能 → 管理解析器...**（`firegong/SuperMark-extensions`）安裝選用解析器（**延伸 Markdown**、**GitHub Flavored Markdown**、**CommonMark**、**micromark**、**gMarkdown**），並在 **檢視 → Markdown 解析器** 或 **設定** 中切換。
- **便於複製的標註與引用區塊樣式**：
  - `> [!NOTE]`、`> [!TIP]`、`> [!IMPORTANT]`、`> [!WARNING]`、`> [!CAUTION]`、Obsidian 別名以及可摺疊的 `> [!tip]+` / `> [!bug]-` 標註會算繪為 Unicode 字元符號（`ⓘ`、`✦`、`‼︎`、`⚠︎`、`⊘`），複製到 Word、Google Docs 或 Notion 時圖示不會遺失。引用區塊內的巢狀表格、粗體與斜體會遵循引用主題調色盤。
- **SuperMark 圖說指南（4 種區塊類型）**：
  - 開啟 **設定 → 預覽 → SuperMark 圖說指南** 可在 **圖表**、**表格**、**程式碼區塊** 與 **插圖** 之間統一編號（`<!-- diagram/table/code/figure title="..." -->`、`Diagram:`/`Table:`/`Code:`/`Figure:` 或本地化的 `도표:`/`표:`/`코드:`/`그림:`、`[Diagram: ...]`、內嵌 `{title="..."}` / `{caption="..."}`）。
- **圖表（`SVG` 與 `format: png`）與 LaTeX 數學**：
  - 算繪 **Mermaid**、**PlantUML**、**D2**、**Graphviz（`dot`）**、**draw.io** 與 **LaTeX**（`$...$`、`$$...$$`，包含 `$$...$$ (8.1)` 這類單行編號公式不會外洩至後續區塊）。
  - 圖表卡片提供 **`原始碼`**（右上角有 `複製`）與 **`複製圖片`**（將 PNG 複製至剪貼簿）；`#| format: png` 或 `{plantuml format=png}` 會將圖表算繪為 PNG `<img>`。可在 **設定 → 一般 → 圖表** 中設定本機 CLI 路徑（`plantuml`、`d2`、`javaHome`）或 Kroki。
- **可執行程式碼區塊（§13）與 `.cache/<label>`（§13.5、§14.4）**：
  - 程式碼區塊（`{python run}`、`{node run}`、`{sh run}`、`{pwsh run}`）**僅在** 前置資料 `execute: true` **且** **設定 → 預覽 → 執行程式碼區塊** 皆啟用時才會執行（逾時 1–60 秒；輸出上限 256 KB）。加入 `#| label: my_result`（`cache: true`）可將經雜湊驗證的輸出保存至 `<docDir>/.cache/<label>.json`。
- **學術引用（`@citekey`）與內嵌**：
  - 從工作區 `.bib` / CSL-JSON 檔案自動補完 `@citekey`，算繪 `（作者，年份）` 引用與 `# References`；透過 `![[note]]` / `![[note#Heading]]` 內嵌筆記/章節；建立 `::::{.tabset}` 區塊；插入 `kbd:[...]` 鍵帽；使用 `<!-- pb -->` / `.only-pdf` / `.only-html`。

---

### 5. 知識圖譜、反向連結、巢狀標籤、參考面板與診斷

- **反向連結與巢狀 `#tags`（`連結` 分頁）**：瀏覽傳入的 **反向連結**、**未連結提及** 以及階層式的 **巢狀 `#parent/child` 標籤**（支援工作區範圍的 **重新命名標籤**）。
- **互動式知識圖譜（`檢視 → 知識圖譜...`）**：在 **工作區**、**本機（1 跳）** 與 **本機（2 跳）** 檢視之間切換，支援搜尋篩選、標籤/孤立節點開關、拖曳/平移/縮放，以及點擊開啟導覽。
- **並排參考筆記面板（`檢視 → 切換參考筆記面板`）**：將任意筆記釘選到目前編輯器旁，支援 **算繪 / 原始碼** 切換（亦可透過檔案總管右鍵 → **以參考筆記開啟**）。
- **連結重構與診斷**：重新命名 `.md` 檔案會自動更新工作區連結；**檢視 → 工作區連結與資源檢查...** 會回報損壞連結、遺失圖片與未被引用的孤立資源（提供安全清理）。

---

### 6. 搜尋、原始碼控制（Git）、Git 圖表與檔案完整性

- **尋找與取代（`Ctrl+F`、`Ctrl+H`）與在檔案中搜尋（`Ctrl+Shift+F`）**：大小寫（`Aa`）、全字相符（`ab`）、正規表示式（`.*`，支援 `$0`/`$1`）、在選取範圍中尋找、預覽/分割同步捲動，以及工作區範圍的 **全部取代**。
- **內建 Git、Git 複製與 Git 圖表（`Git` 分頁）**：
  - 透過 **檔案 → 從 Git 伺服器開啟...** 複製（正規化 HTTPS/SSH URL 並保留最近儲存庫歷史）。
  - 管理 **已暫存變更 / 變更**、內嵌差異預覽、**提交 / 修訂 / 復原上次提交**、**分支**、**貯藏**、**擷取 / 拉取 / 推送 / 同步**、**遠端 / Git 設定 / 存取權杖**、三方衝突協助、編輯器中的 **Git Diff 邊欄** 以及視覺化 **Git 圖表**。
- **外部變更防護與三方合併**：未修改的檔案在磁碟更新時自動重新載入；已修改的檔案會提供 **三方合併**（`使用我的`、`使用磁碟`、`兩者都保留`）或差異比較。

---

### 7. 內建 PDF 與圖片檢視器、匯出擴充功能、投影片與列印

- **內建 PDF 與圖片檢視器分頁**：
  - 開啟任何 `.pdf` 檔案會顯示於專用檢視器分頁，支援選取文字，並在磁碟更新時自動重新載入。
  - 開啟任何圖片檔案（`.png`、`.jpg`、`.jpeg`、`.gif`、`.webp`、`.svg`、`.bmp`、`.ico`、`.avif`、`.tiff`）會開啟唯讀圖片檢視器分頁（`IMG` 徽章），具縮放控制項（`−`、`+`、`符合視窗`、`100%`）、原始尺寸讀數、`重新載入` 與 `以外部程式開啟`。
- **內建匯出（`檔案 → 匯出 → PDF / PNG / JPG / HTML`）**：
  - 多頁 PDF/圖片預覽對話框，可精確設定 **紙張大小**（`A4` / `Letter`）、**方向**、**頁面範圍**（`1-3, 5`）、`<!-- pb -->` 分頁符號、6 個位置的左/中/右 **頁首與頁尾**（文字權杖 + `PNG`/`JPG` 圖片），搭配細緻無邊的分隔線、浮水印與縮圖。
- **模組化匯出擴充功能（`擴充功能 → 管理匯出器...`）**：
  - 從 **`firegong/SuperMark-extensions`** 依需求安裝額外格式：**HWPX（`.hwpx`）**、**Word（`.docx`）**、**EPUB（`.epub`）**、**獨立 HTML（Pandoc）**、**Obsidian Markdown（`.md`）**、**互動式投影片（`.html`）**、**樣式化網頁文章（`.html`）** 與 **AsciiDoc（`.adoc`）**。已安裝的匯出器會動態顯示於 **檔案 → 匯出** 與 **命令面板**。
- **外部工具路徑（`設定 → 一般 / 圖表`）**：自動偵測 `pandoc`、`java`、`plantuml`、`d2`、`graphviz`（`dot`）與 `git`，顯示連線狀態指示器並支援手動覆寫路徑。
- **投影片預覽（`檢視 → 投影片預覽`）與完整列印（`Ctrl+P`）**。

---

### 8. 主題、排版、範本、擴充功能與關於 / 授權

- **配對主題與排版**：
  - 內建 **SuperMark** 淺色/深色主題組合；可透過 **擴充功能 → 管理主題...** 安裝配對的淺色與深色主題擴充功能（單一模式主題會被過濾，雙模式入門產生器會建立 `supermark-theme-sample.js`），接著透過 **檢視 → 淺色模式 / 深色模式** 切換。
  - 在 **設定** 中為每個主題自訂介面與側邊欄字型（`window.uiFontSize`、`window.uiFontFamily`、`window.sidebarFontSize`、`window.sidebarFontFamily`）、編輯器字型與預覽 CSS 排版。
- **剪貼簿圖片貼上、範本與文字取代**：將剪貼簿圖片直接貼到 `assets/`（或 `${documentBaseName}` / `.textbundle`），從 `.md` 範本建立文件（`檔案 → 從範本新增...`，支援 `{{date}}`、`{{title}}`、`{{cursor}}` 等），並設定符號取代或自訂 `editor.keybindings`。
- **模組化擴充功能（`管理主題`、`管理解析器`、`管理匯出器`）與開發者 API**：
  - 從 `firegong/SuperMark-extensions`（`https://github.com/firegong/SuperMark-extensions.git`）統一管理配對主題、選用解析器與匯出擴充功能，或撰寫自訂 `supermark-*.js` 指令碼（`MarkEdit.registerTheme`、`MarkEdit.registerMarkdownRenderer`、`MarkEdit.registerExporter`、`MarkEdit.secretStorage`）。`extensions.json` 中舊的 `MarkEdit-app/extensions` 與 `SuperMark-export-extensions` 登錄庫 URL 會自動遷移。
  - 開啟 **SuperMark → 關於 SuperMark** 檢視版本徽章與 `firegong` 作者署名/圖稿，開啟 **說明 → 授權...** 檢視完整的 MIT、字型與第三方開源聲明。

---

### 9. 鍵盤快速鍵參考

| 動作 | 快速鍵（`Windows 11`） |
| --- | --- |
| 新增 / 開啟 / 儲存 / 另存新檔 | `Ctrl+N`, `Ctrl+O`, `Ctrl+S`, `Ctrl+Shift+S` |
| 新增分頁 / 關閉分頁 / 重新開啟已關閉的分頁 | `Ctrl+T`, `Ctrl+Alt+W`, `Ctrl+Shift+T` |
| 切換分頁 | `Ctrl+Tab`, `Ctrl+PageDown`, `Ctrl+PageUp` |
| 快速開啟（`檔案`、`@heading`、`:line`） / 命令面板 | `Ctrl+Alt+P`, `F1` |
| 分割檢視 / 預覽 | `Ctrl+Shift+P`, `Ctrl+Shift+V` |
| 切換側邊欄 / 檔案總管 / 在檔案中搜尋 | `Ctrl+Shift+B`（`Ctrl+B`）, `Ctrl+Shift+E`, `Ctrl+Shift+F` |
| 尋找 / 取代 / 前往行 | `Ctrl+F`, `Ctrl+H`, `Ctrl+G` |
| 目錄 / 文件統計 | `Ctrl+Shift+O`, `Ctrl+Shift+I` |
| 設定 | `Ctrl+,` |
| 匯出 / 列印 | **檔案 → 匯出** / `Ctrl+P` |

---

## 儲存庫結構

```text
SuperMark/
├── README.md                                 # Project overview & v1.0.0 User Guide (English)
├── README.ko.md                              # Project overview & v1.0.0 User Guide (Korean)
├── README.ja.md, README.zh-CN.md, README.zh-TW.md, README.es.md, README.fr.md, README.de.md
│                                             # Translations (Japanese, Chinese, Spanish, French, German)
├── LICENSE                                   # MIT License
├── .github/workflows/                        # CI and release workflows (Windows 11)
├── packages/
│   └── core-editor/                          # CoreEditor (CodeMirror 6, Hybrid View, Chrome UI, ts-gyb codegen)
│       ├── src/chrome/                       # Top toolbar, Tabs, Sidebar, Bookmarks, Git Graph, Graph, Settings, About
│       └── src/modules/                      # Markdown/SuperMark renderers, diagram plugins, completions
├── src-tauri/                                # Native host (Rust / Tauri v2)
│   ├── src/bridge/                           # Native↔Web bridge dispatcher, generated DTOs, SecretStorage
│   ├── src/citations.rs                      # BibTeX (.bib) & CSL-JSON indexer
│   ├── src/code_exec.rs                      # Opt-in code chunk runner & .cache/<label> disk cache
│   ├── src/diagrams/                         # Local CLI / Kroki diagram renderer & Java/tool resolver
│   ├── src/document/                         # Session state, encodings, TextBundle/TextPack, versions, watcher
│   ├── src/extensions/                       # User JS/CSS extensions & registry installer
│   ├── src/git.rs                            # Git status, diff, commit, branches, stash, remote sync, clone, graph
│   ├── src/hwpx.rs                           # Native OWPML (.hwpx) generator
│   ├── src/knowledge.rs                      # Backlinks, nested #tags, Knowledge Graph, link refactor, diagnostics
│   ├── src/licenses.rs                       # SuperMark & third-party open-source license notices
│   ├── src/markdown.rs                       # Fast native Rust SuperMark Format parser
│   ├── src/menu/                             # Native menus & dynamic parser/exporter routing
│   ├── src/pages.rs                          # Optional .pages exporter module
│   ├── src/pandoc.rs                         # Pandoc exporter (DOCX/EPUB/HTML + --citeproc)
│   ├── src/pdf.rs                            # Multi-page PDF / PNG / JPG exporter
│   ├── src/platform_integration.rs           # Windows 11 Explorer integration
│   ├── src/search.rs                         # Workspace Search & Replace in Files
│   ├── src/settings/                         # UserSettings & live settings.json synchronization
│   ├── src/templates.rs                      # Document templates backend
│   └── src/updates.rs                        # In-app updater handler
└── scripts/                                  # Build and automation utilities
```

---

## 建置與驗證

### 1. `CoreEditor` 前端套件建置與測試
```bash
cd packages/core-editor
yarn install
yarn build         # ESLint + TypeScript check + bundled HTML & static assets (dist/)
yarn test:features # Run feature regression suites (test/frontend & core feature suites)
yarn test          # Run full CoreEditor Jest test suites
```

### 2. Tauri v2（Rust）原生主機測試與建置
```bash
cargo test --manifest-path src-tauri/Cargo.toml      # Run Rust unit tests (173 tests)
cargo build --release --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
```

---

## 授權與致謝

- 作者：**firegong**（MIT License）
- 上游專案：[MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit)（MIT License, Copyright (c) 2023 cyanzhong and contributors）
- 完整授權及第三方聲明請參閱 `LICENSE`、`THIRD_PARTY_NOTICES.md` 或應用程式內的 **說明 → 授權...**。
