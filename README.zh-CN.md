<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="96" height="96">
</p>

# SuperMark

[English](README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · **简体中文** · [繁體中文](README.zh-TW.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

**SuperMark** 是一款基于 **Tauri v2（Rust + WebView2）** 构建的 **Windows 11** 平台 Markdown 编辑器。

SuperMark 在轻量原生外壳之上集成了 **CoreEditor（CodeMirror 6）**、**SuperMark Format**、工作区 Git 源代码控制、知识图谱导航、BibTeX/CSL 引用、阅读书签、Pandoc 与 PDF/图片发布、内置 PDF 查看器、图表以及可执行代码块，全部集成在一个快速的桌面应用中。

韩语用户指南请参阅 [README.ko.md](README.ko.md)，完整标记规范请参阅 [SuperMark Format 仓库](https://github.com/firegong/Markdown-Super-Set-Format)。

---

## 功能亮点与更新（`v1.0.0`）

- **SuperBook 风格桌面工具栏与自动隐藏/固定分段侧边栏**：全宽 44px 顶部工具栏左侧为快捷操作（**长按约 450ms 切换固定状态**的 `切换侧边栏`、`打开文件`、`打开文件夹`、`从 Git 服务器打开`、`快速打开`、`设置`），中间为 `编辑 / 预览 / 分栏` 模式切换器，右侧为功能胶囊（`行号`、`属性`、`书签`、`混合视图`、`工具`）。6 个标签页的横向侧边栏（`文件`、`大纲`、`搜索`、`Git`、`链接`、`书签`）在未固定的情况下，于编辑区获得焦点或点击外部时自动隐藏。
- **内置 PDF 与图片查看器 + 可扩展的多格式发布**：可直接在 SuperMark 查看器标签页中打开 `.pdf` 文档（支持选择文本）和图片文件（`.png`、`.jpg`、`.jpeg`、`.gif`、`.webp`、`.svg`、`.bmp`、`.ico`、`.avif`、`.tiff`），提供 `适应` / `100%` / 缩放、`重新加载`、`外部打开`。除了内置 **PDF / PNG / JPG / HTML** 导出（支持 6 个位置的文本及 PNG/JPG 页眉/页脚），还可在 **扩展 → 管理导出器...**（`firegong/SuperMark-extensions`）中按需安装 **HWPX（`.hwpx`）**、**Word（`.docx`）**、**EPUB（`.epub`）**、**独立 HTML（Pandoc）**、**Obsidian Markdown**、**交互式幻灯片**、**样式化网页文章** 和 **AsciiDoc** 导出扩展。
- **完整的 Git 管理、自动拉取、资源管理器徽标、Git 图表与 Diff 边栏**：可通过工具栏或 **文件 → 从 Git 服务器打开...** 直接克隆仓库；打开文件夹时会自动拉取落后于 origin 且无本地修改的分支（`git_auto_pull_on_open`）；在资源管理器中显示实时 **`A` / `M` / `D` / `!`** Git 状态徽标；查看内联 **Git Diff 边栏** 标记；管理 **暂存 / 取消暂存 / 提交 / 修补提交 / 撤销 / 分支 / 储藏 / 获取 / 拉取 / 推送 / 同步 / 冲突 / 令牌与远程**，以及 VS Code 风格的 **Git 图表**。
- **工作区书签与 JSON 标签配置（`.supermark/bookmark.json`）**：跟踪每份文档的「下次阅读位置」，以及多位置阅读标签（`reading`、`revisit`、`important`、`todo` 或自定义标签），支持基于锚点文本的行位置自动重定位、预览中的文本选择书签与格式化（`高亮`、`粗体`、`斜体`），并可在 `<文件夹>/.supermark/bookmark.json` 中编辑标签定义。
- **交互式大纲编辑、PKM 与学术出版**：在 **大纲** 面板中重新排序、升级/降级标题章节；浏览已索引的 **反向链接**、**嵌套 `#parent/child` 标签**、**知识图谱**（工作区 / 本地 1 跳与 2 跳）、**参考便笺面板**、**工作区链接与资源检查**、`.bib`/CSL-JSON `@citekey` 自动补全、可按元素开关的 **混合视图**（`livePreviewElements`）、**SuperMark Format** 执行块（`{python run}`、`{node run}`、`{sh run}` + `.cache/<label>`），以及 **关于 SuperMark** / **帮助 → 许可证...**。

---

## 核心架构概览

- **原生外壳（Tauri v2 / Rust）**：使用 Windows 11 `WebView2` 替代 Electron，由异步 Rust 命令（`AsyncFileDialog` / `AsyncMessageDialog`）及原生模块驱动文档会话、搜索、Git、知识图谱索引、引用、Pandoc、PDF 渲染和图表 CLI 执行。
- **CodeMirror 6 核心（`CoreEditor`）**：基于 Lezer 的 Markdown 解析、细粒度的 `混合视图`（`livePreview` 与 `livePreviewElements`）、Git diff 边栏装饰、CodeMirror 扩展运行时（`MarkEdit` API），以及单文件打包的前端（`dist/index.html` + 按需加载的 `dist/vendor/`、`dist/fonts/`、`dist/assets/`）。
- **完整的文档生命周期（`DocumentManager`）**：
  - 自动检测并保留编码（`UTF-8`、`UTF-8 BOM`、`UTF-16LE`、`UTF-16BE`、`EUC-KR/CP949`）和换行符（`CRLF`/`LF`/`CR`）
  - 原生 `.textbundle` 目录、`.textpack` 归档（`文件 → 打开 TextBundle...`）以及 `.pdf` 查看器标签页
  - 外部文件、工作区文件夹和 `settings.json` 的实时监视（`notify`）、热退出崩溃恢复、带保留期清理的本地 `Versions/` 历史记录，以及外部编辑冲突时的交互式 **三方合并**
- **操作系统集成、扩展与更新器**：Windows 11 资源管理器上下文集成、**SuperMark** 内置浅色/深色主题对 + 可扩展的用户/GitHub 主题（`scripts/*.js`、`styles/*.css`、可自定义的示例生成器）、受操作系统保护的 `MarkEdit.secretStorage`（Windows DPAPI），以及带签名的应用内自动更新（`latest.json`）。

---

## 用户指南（v1.0.0）

### 1. 桌面布局、顶部工具栏、标签页与侧边栏

- **顶部工具栏（`44px`）**：
  - **左侧组**：**切换侧边栏**（短按显示/隐藏；**长按约 450ms** 固定/取消固定并显示图钉徽标）、**打开文件**、**打开文件夹**、**快速打开**、**设置**。
  - **中间分段切换器**：一键在 **编辑**、**预览** 和 **分栏** 模式间切换。
  - **右侧组**：切换 **行号**（在编辑/分栏中可见）、打开 **文档属性**、打开 **书签** 弹出层、切换 **混合视图**，或打开 **工具** 下拉菜单（`属性`、`混合视图`、`阅读位置`、`图谱`、`参考面板`、`命令面板`、`Git 克隆`、`管理主题`、`导出 PDF`、`设置`）。
- **6 标签页分段侧边栏**：
  - 通过顶部分段栏在 **文件**、**大纲**、**搜索**、**Git**、**链接** 和 **书签** 之间切换。
  - 默认情况下，未固定的侧边栏在点击外部或在编辑器中输入时自动隐藏；长按 **切换侧边栏**（或使用 **视图 / 窗口** 中的固定选项）可使其永久停靠。
- **资源管理器与工作区生命周期**：
  - 通过 **文件 → 打开...**（`Ctrl+O`）、**文件 → 打开 TextBundle...**、资源管理器点击/右键菜单或拖放，打开 Markdown（`.md`）、纯文本（`.txt`）、源代码（`.rs`、`.py`、`.ts`、`.js`、`.c`、`.cpp`、`.json`、`.yaml` 等）、`.textbundle`/`.textpack` 包、`.pdf` 文档或图片文件（`.png`、`.jpg`、`.jpeg`、`.gif`、`.webp`、`.svg`、`.bmp`、`.ico`、`.avif`、`.tiff`）。
  - **文件 → 打开文件夹...** 打开工作区文件夹（显示 `.supermark`、`.github`、`.obsidian` 等点开头文件夹），在干净状态下自动拉取可快进的 Git 更改，在修改过的文件和文件夹上显示 **`A` / `M` / `D` / `!`** Git 状态徽标，并在外部文件变更时自动刷新。可随时通过 **文件 → 折叠文件夹** 关闭当前文件夹。
  - 右键单击资源管理器项目可执行 **新建文件**、**新建文件夹**、**重命名**、**删除**、**作为参考笔记打开** 和 **在文件管理器中显示**。
- **圆角文档标签页与会话恢复**：
  - 通过顶部浏览器风格标签页管理多个打开的笔记，保留每个标签页的滚动位置、撤销栈和未保存状态（`Ctrl+T` 新建标签页、`Ctrl+Alt+W` 关闭标签页、`Ctrl+Shift+T` 重新打开已关闭的标签页、`Ctrl+Tab` / `Ctrl+PageDown` / `Ctrl+PageUp` 切换标签页，右键单击可固定/关闭其他标签页）。启用 **常规 → 启动行为 → 上次会话** 可自动恢复打开的标签页和上次的工作区文件夹。
- **交互式底部状态栏**：
  - 左侧显示当前语言（`Markdown`、源语言等）；右侧提供可点击的 **`Ln X, Col Y`**（转到行）、**`LF`/`CRLF`/`CR`**（更改换行符）、编码、阅读时间（`约 N 分钟`）以及字数/目标进度。

---

### 2. 编辑模式、混合视图、大纲编辑器与效率工具

- **视图模式与混合视图**：
  - **编辑**：纯 CodeMirror 6 源代码编辑器，具有全宽当前行高亮和覆盖式滚动指示器。
  - **混合视图**（可通过 **设置 → 编辑器 → 混合视图** 或右上角 **混合** 按钮切换）：在编辑器中实时内联渲染，隐藏非活动行的 Markdown 语法，并显示交互式表格（`+ 行`、`+ 列`、`对齐`、`编辑`）、图片、图表、`![[note]]` 嵌入、数学公式、标注和任务复选框。可在 **设置 → 编辑器** 的 `livePreviewElements` 中微调内联渲染的元素。*（在 **分栏视图** 中，混合视图的内联控件会暂停，以保持两个面板清爽。）*
  - **预览**（`Ctrl+Shift+V`）与 **分栏视图**（`Ctrl+Shift+P`）：双向滚动同步（**视图 → 同步预览滚动**）以及同步的 **查找** 匹配滚动。
- **交互式大纲编辑器**：
  - 打开 **大纲** 侧边栏标签页，可在标题之间跳转、上下移动章节/标题，或直接在文档中升级/降级标题级别。
- **快速打开（`Ctrl+Alt+P`）、命令面板（`F1`）与斜杠命令（`/`）**：
  - `Ctrl+Alt+P` 模糊搜索打开工作区文件（`@heading` 跳转到标题；`:line` 跳转到指定行号）。`F1`（或在快速打开中输入 `>`）搜索所有命令并实时显示快捷键徽标。
  - 在新行或空白后输入 `/` 可插入标题、标注、Mermaid/PlantUML/D2/Graphviz 图表、数学块、表格、`TabSet`、题注或分页符。
- **单词补全、选择工具栏与 YAML 属性**：
  - **设置 → 助手 → 输入时提示** 提供文档内自动单词补全（包括 Unicode/CJK 词汇）。
  - 高亮文本时会显示浮动 **选择工具栏**；YAML 前言会渲染为可编辑的 **属性卡片**（`title`、`author`、`date`、`tags`、`execute`、自定义字段），可从顶部工具栏或编辑器标题处打开。
- **可视化表格编辑器与 Excel/TSV 粘贴**：
  - 使用 `Tab` / `Shift+Tab` / `Enter` 在表格单元格之间导航，支持 CJK 宽字符对齐并保留 SuperMark 的 `^^` 和 `<<` 合并单元格；粘贴 HTML 表格或 TSV 会自动转换为 Markdown（`Ctrl+Shift+V` 粘贴纯文本）。

---

### 3. 书签与阅读标签（`.supermark/bookmark.json`）

- **保存并导航阅读位置**：
  - 点击右上角 **书签** 胶囊、使用 **书签** 侧边栏标签页、在编辑器/预览中右键单击（**书签 / 标签…**），或在 **预览** 中选择文本（同时提供 **高亮**、**粗体** 和 **斜体** 格式操作）来保存带标签的阅读位置。
  - 内置的每文档唯一 **下次阅读位置（`reading`）** 记录你停止阅读的位置；多位置标签（`revisit`、`important`、`todo`）和自定义标签可收集带备注的重点段落。
  - **稳健的行重定位**：当编辑导致行偏移时，SuperMark 会利用保存的锚点文本片段自动重定位书签。
- **工作区 JSON 存储与自定义标签（`.supermark/bookmark.json`）**：
  - 打开工作区文件夹时会初始化 `<文件夹>/.supermark/bookmark.json`（自动迁移旧的 `.supermark/bookmarks.json`），其中包含可配置的 `"tags"` 预设和 `"bookmarks"` 条目：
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
  - 在书签面板中点击 **`⚙️ bookmark.json`** 可在编辑器标签页打开 `.supermark/bookmark.json`；保存后标签预设和筛选会立即更新。

---

### 4. SuperMark Format：标注、题注、图表、执行块与引用

- **Markdown 解析器**：**SuperMark Format**（`super`，使用原生 Rust 渲染加速）作为默认解析器内置提供。可按需从 **扩展 → 管理解析器...**（`firegong/SuperMark-extensions`）安装可选解析器（**扩展 Markdown**、**GitHub Flavored Markdown**、**CommonMark**、**micromark**、**gMarkdown**），并在 **视图 → Markdown 解析器** 或 **设置** 中切换。
- **便于复制的标注与引用块样式**：
  - `> [!NOTE]`、`> [!TIP]`、`> [!IMPORTANT]`、`> [!WARNING]`、`> [!CAUTION]`、Obsidian 别名以及可折叠的 `> [!tip]+` / `> [!bug]-` 标注会渲染 Unicode 字符符号（`ⓘ`、`✦`、`‼︎`、`⚠︎`、`⊘`），复制到 Word、Google Docs 或 Notion 时图标不会丢失。引用块内的嵌套表格、粗体和斜体遵循引用主题配色。
- **SuperMark 题注指南（4 种块类型）**：
  - 开启 **设置 → 预览 → SuperMark 题注指南**，可在 **图表**、**表格**、**代码块** 和 **插图** 之间统一编号（`<!-- diagram/table/code/figure title="..." -->`、`Diagram:`/`Table:`/`Code:`/`Figure:` 或本地化的 `도표:`/`표:`/`코드:`/`그림:`、`[Diagram: ...]`、内联 `{title="..."}` / `{caption="..."}`）。
- **图表（`SVG` 与 `format: png`）与 LaTeX 数学**：
  - 渲染 **Mermaid**、**PlantUML**、**D2**、**Graphviz（`dot`）**、**draw.io** 和 **LaTeX**（`$...$`、`$$...$$`，包括 `$$...$$ (8.1)` 这类单行编号公式不会泄漏到后续块中）。
  - 图表卡片提供 **`源代码`**（右上角有 `复制`）和 **`复制图片`**（将 PNG 复制到剪贴板）；`#| format: png` 或 `{plantuml format=png}` 将图表渲染为 PNG `<img>`。可在 **设置 → 常规 → 图表** 中配置本地 CLI 路径（`plantuml`、`d2`、`javaHome`）或 Kroki。
- **可执行代码块（§13）与 `.cache/<label>`（§13.5、§14.4）**：
  - 代码块（`{python run}`、`{node run}`、`{sh run}`、`{pwsh run}`）**仅当** 前言中 `execute: true` **且** **设置 → 预览 → 执行代码块** 同时启用时才会执行（超时 1–60 秒；输出上限 256 KB）。添加 `#| label: my_result`（`cache: true`）可将经哈希校验的输出持久化到 `<docDir>/.cache/<label>.json`。
- **学术引用（`@citekey`）与嵌入**：
  - 从工作区 `.bib` / CSL-JSON 文件自动补全 `@citekey`，渲染 `（作者，年份）` 引用和 `# References`；通过 `![[note]]` / `![[note#Heading]]` 嵌入笔记/章节；构建 `::::{.tabset}` 块；插入 `kbd:[...]` 键帽；使用 `<!-- pb -->` / `.only-pdf` / `.only-html`。

---

### 5. 知识图谱、反向链接、嵌套标签、参考面板与诊断

- **反向链接与嵌套 `#tags`（`链接` 标签页）**：浏览传入的 **反向链接**、**未链接提及** 以及分层的 **嵌套 `#parent/child` 标签**（支持工作区范围的 **重命名标签**）。
- **交互式知识图谱（`视图 → 知识图谱...`）**：在 **工作区**、**本地（1 跳）** 和 **本地（2 跳）** 视图之间切换，支持搜索过滤、标签/孤立节点开关、拖动/平移/缩放以及点击打开导航。
- **并排参考笔记面板（`视图 → 切换参考笔记面板`）**：将任意笔记固定到当前编辑器旁，支持 **渲染 / 源码** 切换（也可通过资源管理器右键 → **作为参考笔记打开**）。
- **链接重构与诊断**：重命名 `.md` 文件会自动更新工作区链接；**视图 → 工作区链接与资源检查...** 报告损坏链接、缺失图片和未引用的孤立资源（提供安全清理）。

---

### 6. 搜索、源代码控制（Git）、Git 图表与文件完整性

- **查找与替换（`Ctrl+F`、`Ctrl+H`）与在文件中搜索（`Ctrl+Shift+F`）**：大小写（`Aa`）、全词匹配（`ab`）、正则表达式（`.*`，支持 `$0`/`$1`）、在选区中查找、预览/分栏同步滚动，以及工作区范围的 **全部替换**。
- **内置 Git、Git 克隆与 Git 图表（`Git` 标签页）**：
  - 通过 **文件 → 从 Git 服务器打开...** 克隆（规范化 HTTPS/SSH URL 并保留最近仓库历史）。
  - 管理 **暂存更改 / 更改**、内联差异预览、**提交 / 修补 / 撤销上次提交**、**分支**、**储藏**、**获取 / 拉取 / 推送 / 同步**、**远程 / Git 配置 / 访问令牌**、三方冲突助手、编辑器中的 **Git Diff 边栏** 以及可视化 **Git 图表**。
- **外部更改保护与三方合并**：干净文件在磁盘更新时自动重新加载；已修改文件提供 **三方合并**（`使用我的`、`使用磁盘`、`两者都保留`）或差异比较。

---

### 7. 内置 PDF 与图片查看器、导出扩展、幻灯片与打印

- **内置 PDF 与图片查看器标签页**：
  - 打开任何 `.pdf` 文件会在专用查看器标签页中显示，支持选择文本，并在磁盘更新时自动重新加载。
  - 打开任何图片文件（`.png`、`.jpg`、`.jpeg`、`.gif`、`.webp`、`.svg`、`.bmp`、`.ico`、`.avif`、`.tiff`）会打开只读图片查看器标签页（`IMG` 徽标），带有缩放控件（`−`、`+`、`适应`、`100%`）、原始尺寸读数、`重新加载` 和 `外部打开`。
- **内置导出（`文件 → 导出 → PDF / PNG / JPG / HTML`）**：
  - 多页 PDF/图片预览模态框，可精确设置 **纸张尺寸**（`A4` / `Letter`）、**方向**、**页码范围**（`1-3, 5`）、`<!-- pb -->` 分页符、6 个位置的左/中/右 **页眉与页脚**（文本标记 + `PNG`/`JPG` 图片），配有细腻无边的分隔线、水印和缩略图。
- **模块化导出扩展（`扩展 → 管理导出器...`）**：
  - 从 **`firegong/SuperMark-extensions`** 按需安装额外格式：**HWPX（`.hwpx`）**、**Word（`.docx`）**、**EPUB（`.epub`）**、**独立 HTML（Pandoc）**、**Obsidian Markdown（`.md`）**、**交互式幻灯片（`.html`）**、**样式化网页文章（`.html`）** 和 **AsciiDoc（`.adoc`）**。已安装的导出器会动态出现在 **文件 → 导出** 和 **命令面板** 中。
- **外部工具路径（`设置 → 常规 / 图表`）**：自动检测 `pandoc`、`java`、`plantuml`、`d2`、`graphviz`（`dot`）和 `git`，显示连接状态指示器并支持手动覆盖路径。
- **幻灯片预览（`视图 → 幻灯片预览`）与完整打印（`Ctrl+P`）**。

---

### 8. 主题、排版、模板、扩展与关于 / 许可证

- **配对主题与排版**：
  - 内置 **SuperMark** 浅色/深色主题对；可通过 **扩展 → 管理主题...** 安装配对的浅色与深色主题扩展（单模式主题会被过滤，双模式起始生成器会创建 `supermark-theme-sample.js`），然后通过 **视图 → 浅色模式 / 深色模式** 切换。
  - 在 **设置** 中为每个主题自定义界面与侧边栏字体（`window.uiFontSize`、`window.uiFontFamily`、`window.sidebarFontSize`、`window.sidebarFontFamily`）、编辑器字体和预览 CSS 排版。
- **剪贴板图片粘贴、模板与文本替换**：将剪贴板图片直接粘贴到 `assets/`（或 `${documentBaseName}` / `.textbundle`），从 `.md` 模板创建文档（`文件 → 从模板新建...`，支持 `{{date}}`、`{{title}}`、`{{cursor}}` 等），并配置符号替换或自定义 `editor.keybindings`。
- **模块化扩展（`管理主题`、`管理解析器`、`管理导出器`）与开发者 API**：
  - 从 `firegong/SuperMark-extensions`（`https://github.com/firegong/SuperMark-extensions.git`）统一管理配对主题、可选解析器和导出扩展，或编写自定义 `supermark-*.js` 脚本（`MarkEdit.registerTheme`、`MarkEdit.registerMarkdownRenderer`、`MarkEdit.registerExporter`、`MarkEdit.secretStorage`）。`extensions.json` 中的旧 `MarkEdit-app/extensions` 与 `SuperMark-export-extensions` 注册表 URL 会自动迁移。
  - 打开 **SuperMark → 关于 SuperMark** 查看版本徽标和 `firegong` 作者署名/图稿，打开 **帮助 → 许可证...** 查看完整的 MIT、字体及第三方开源声明。

---

### 9. 键盘快捷键参考

| 操作 | 快捷键（`Windows 11`） |
| --- | --- |
| 新建 / 打开 / 保存 / 另存为 | `Ctrl+N`, `Ctrl+O`, `Ctrl+S`, `Ctrl+Shift+S` |
| 新建标签页 / 关闭标签页 / 重新打开已关闭的标签页 | `Ctrl+T`, `Ctrl+Alt+W`, `Ctrl+Shift+T` |
| 切换标签页 | `Ctrl+Tab`, `Ctrl+PageDown`, `Ctrl+PageUp` |
| 快速打开（`文件`、`@heading`、`:line`） / 命令面板 | `Ctrl+Alt+P`, `F1` |
| 分栏视图 / 预览 | `Ctrl+Shift+P`, `Ctrl+Shift+V` |
| 切换侧边栏 / 资源管理器 / 在文件中搜索 | `Ctrl+Shift+B`（`Ctrl+B`）, `Ctrl+Shift+E`, `Ctrl+Shift+F` |
| 查找 / 替换 / 转到行 | `Ctrl+F`, `Ctrl+H`, `Ctrl+G` |
| 目录 / 文档统计 | `Ctrl+Shift+O`, `Ctrl+Shift+I` |
| 设置 | `Ctrl+,` |
| 导出 / 打印 | **文件 → 导出** / `Ctrl+P` |

---

## 仓库结构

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

## 构建与验证

### 1. `CoreEditor` 前端包构建与测试
```bash
cd packages/core-editor
yarn install
yarn build         # ESLint + TypeScript check + bundled HTML & static assets (dist/)
yarn test:features # Run feature regression suites (test/frontend & core feature suites)
yarn test          # Run full CoreEditor Jest test suites
```

### 2. Tauri v2（Rust）原生主机测试与构建
```bash
cargo test --manifest-path src-tauri/Cargo.toml      # Run Rust unit tests (173 tests)
cargo build --release --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
```

---

## 许可证与致谢

- 作者：**firegong**（MIT License）
- 上游项目：[MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit)（MIT License, Copyright (c) 2023 cyanzhong and contributors）
- 完整许可证及第三方声明请参阅 `LICENSE`、`THIRD_PARTY_NOTICES.md` 或应用内的 **帮助 → 许可证...**。
