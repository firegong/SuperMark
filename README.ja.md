<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="96" height="96">
</p>

# SuperMark

[English](README.md) · [한국어](README.ko.md) · **日本語** · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

**SuperMark** は **Tauri v2 (Rust + WebView2)** で構築された **Windows 11** 向けマークダウンエディタです。

SuperMark は軽量なネイティブシェルに **CoreEditor (CodeMirror 6)**、**SuperMark Format**、ワークスペースの Git ソース管理、ナレッジグラフナビゲーション、BibTeX/CSL 引用、読書ブックマーク、Pandoc と PDF/画像パブリッシュ、内蔵 PDF ビューア、ダイアグラム、実行可能なコードチャンクを一つにまとめた高速デスクトップアプリです。

韓国語のユーザーガイドは [README.ko.md](README.ko.md) を、マークアップの完全な仕様は [SuperMark Format リポジトリ](https://github.com/firegong/Markdown-Super-Set-Format) を参照してください。

---

## ハイライトと新機能（`v1.0.0`）

- **SuperBook デスクトップツールバー & 自動非表示/ピン留めセグメントサイドバー**: 全幅 44px のトップツールバーには、左側のクイックアクション（**450ms 長押しでピン留めを切り替える** `サイドバー切り替え`、`ファイルを開く`、`フォルダーを開く`、`Git サーバーから開く`、`クイックオープン`、`設定`）、中央の `編集 / プレビュー / 分割` モード切り替え、右側のアクションピル（`行番号`、`プロパティ`、`ブックマーク`、`ハイブリッド`、`ツール`）を備えています。6 タブの横型サイドバー（`ファイル`、`アウトライン`、`検索`、`Git`、`リンク`、`ブックマーク`）は、ピン留めしない限りエディタへのフォーカスや外側クリックで自動的に隠れます。
- **内蔵 PDF・画像ビューア + 拡張可能なマルチフォーマット出力**: `.pdf` 文書を選択可能なテキスト付きで、画像ファイル（`.png`、`.jpg`、`.jpeg`、`.gif`、`.webp`、`.svg`、`.bmp`、`.ico`、`.avif`、`.tiff`）を SuperMark のビューアタブ（`Fit` / `100%` / ズーム、`Reload`、`Open Externally`）で直接開けます。内蔵の **PDF / PNG / JPG / HTML** 出力（6 スロットのテキスト・PNG/JPG ヘッダー/フッターを含む）に加え、**Extensions → Manage Exporters...**（`firegong/SuperMark-extensions`）からオプションのエクスポーターをインストールして **HWPX (`.hwpx`)**、**Word (`.docx`)**、**EPUB (`.epub`)**、**Standalone HTML (Pandoc)**、**Obsidian Markdown**、**Interactive Slides**、**Styled Web Article**、**AsciiDoc** に対応できます。
- **充実した Git 管理、自動 Pull、エクスプローラーバッジ、Git Graph & Diff Gutter**: ツールバーまたは **File → Open from Git Server...** からリポジトリを直接クローンでき、フォルダーを開くと origin より遅れているクリーンなブランチを自動で pull します（`git_auto_pull_on_open`）。エクスプローラーに **`A` / `M` / `D` / `!`** の Git ステータスバッジを表示し、インラインの **Git Diff Gutter** マーカーを確認できます。さらに **Stage / Unstage / Commit / Amend / Undo / Branches / Stash / Fetch / Pull / Push / Sync / Conflicts / Tokens & Remotes** と VS Code 風の **Git Graph** を管理します。
- **ワークスペースブックマーク & JSON タグ設定（`.supermark/bookmark.json`）**: 「次に読む位置」（文書ごとに 1 つ）と複数位置の読書タグ（`reading`、`revisit`、`important`、`todo`、またはカスタムタグ）を、アンカーテキストによる行位置の自動補正付きで管理します。プレビューでのテキスト選択ブックマーク付けと書式設定（`Highlight`、`Bold`、`Italic`）、`<folder>/.supermark/bookmark.json` 内でのタグ定義編集に対応します。
- **インタラクティブなアウトライン編集、PKM & 学術出版**: **アウトライン**ペインで見出しセクションの並べ替えやレベル昇降ができ、インデックス化された **バックリンク**、**ネストされた `#parent/child` タグ**、**ナレッジグラフ**（ワークスペース / ローカル 1 ホップ & 2 ホップ）、**リファレンスノートペイン**、**ワークスペースのリンクとアセットのチェック**、`.bib`/CSL-JSON の `@citekey` 補完、要素ごとに切り替え可能な **ハイブリッドビュー**（`livePreviewElements`）、**SuperMark Format** の実行チャンク（`{python run}`、`{node run}`、`{sh run}` + `.cache/<label>`）、**SuperMark について** / **Help → Licenses...** を利用できます。

---

## コアアーキテクチャ概要

- **ネイティブシェル（Tauri v2 / Rust）**: Electron の代わりに Windows 11 の `WebView2` を使用し、非同期 Rust コマンド（`AsyncFileDialog` / `AsyncMessageDialog`）と、文書セッション、検索、Git、ナレッジグラフのインデックス作成、引用、Pandoc、PDF レンダリング、ダイアグラム CLI 実行のネイティブモジュールを備えています。
- **CodeMirror 6 コア（`CoreEditor`）**: Lezer によるマークダウンパースと詳細な `ハイブリッドビュー`（`livePreview` & `livePreviewElements`）、Git diff gutter デコレーション、CodeMirror 拡張ランタイム（`MarkEdit` API）、単一ファイルにバンドルされたフロントエンド（`dist/index.html` + オンデマンドの `dist/vendor/`、`dist/fonts/`、`dist/assets/`）。
- **完全な文書ライフサイクル（`DocumentManager`）**:
  - エンコーディング（`UTF-8`、`UTF-8 BOM`、`UTF-16LE`、`UTF-16BE`、`EUC-KR/CP949`）と改行コード（`CRLF`/`LF`/`CR`）の自動検出・保持
  - ネイティブの `.textbundle` ディレクトリ、`.textpack` アーカイブ（`File → Open TextBundle...`）、`.pdf` ビューアタブ
  - 外部ファイル、ワークスペースフォルダー、`settings.json` のリアルタイム監視（`notify`）、ホットイグジットからのクラッシュ復旧、保持期限付きのローカル `Versions/` 履歴、外部編集の競合時のインタラクティブな **3-Way Merge**
- **OS 統合、拡張機能 & アップデーター**: Windows 11 エクスプローラーのコンテキスト統合、**SuperMark** 内蔵の Light/Dark テーマペア + 拡張可能なユーザー/GitHub テーマ（`scripts/*.js`、`styles/*.css`、カスタマイズ可能なサンプルジェネレーター）、OS 保護の `MarkEdit.secretStorage`（Windows DPAPI）、署名付きのアプリ内自動アップデート（`latest.json`）。

---

## ユーザーガイド（v1.0.0）

### 1. デスクトップレイアウト、トップツールバー、タブ & サイドバー

- **トップツールバー（`44px`）**:
  - **左グループ**: **サイドバー切り替え**（短いクリックで表示/非表示、**約 450ms の長押し**でピンバッジ付きのピン留め/解除）、**ファイルを開く**、**フォルダーを開く**、**クイックオープン**、**設定**。
  - **中央のセグメント切り替え**: **編集**、**プレビュー**、**分割**モードをワンクリックで切り替えます。
  - **右グループ**: **行番号**の切り替え（編集/分割で表示）、**文書プロパティ**を開く、**ブックマーク**ポップオーバーを開く、**ハイブリッドビュー**の切り替え、**ツール**ドロップダウン（`プロパティ`、`ハイブリッドビュー`、`読書位置`、`グラフ`、`リファレンスペイン`、`コマンドパレット`、`Git クローン`、`テーマの管理`、`PDF エクスポート`、`設定`）を開く。
- **6 タブのセグメントサイドバー**:
  - 上部のセグメントバーから **ファイル**、**アウトライン**、**検索**、**Git**、**リンク**、**ブックマーク**を切り替えます。
  - デフォルトでは、ピン留めされていないサイドバーは外側をクリックしたりエディタに入力したりすると自動的に隠れます。**サイドバー切り替え**を長押しする（または **表示 / ウィンドウ**のピン留めを使う）ことで常にドッキングできます。
- **エクスプローラー & ワークスペースのライフサイクル**:
  - マークダウン（`.md`）、プレーンテキスト（`.txt`）、ソースコード（`.rs`、`.py`、`.ts`、`.js`、`.c`、`.cpp`、`.json`、`.yaml` など）、`.textbundle`/`.textpack` パッケージ、`.pdf` 文書、画像ファイル（`.png`、`.jpg`、`.jpeg`、`.gif`、`.webp`、`.svg`、`.bmp`、`.ico`、`.avif`、`.tiff`）を **File → Open...**（`Ctrl+O`）、**File → Open TextBundle...**、エクスプローラーのクリック/コンテキストメニュー、ドラッグ&ドロップで開けます。
  - **File → Open Folder...** はワークスペースフォルダーを開きます（`.supermark`、`.github`、`.obsidian` などのドット付きフォルダーも表示）。クリーンな状態では fast-forward 可能な Git 変更を自動で pull し、変更されたファイルとフォルダーに **`A` / `M` / `D` / `!`** の Git ステータスバッジを表示し、外部ファイルの変更を自動で反映します。開いているフォルダーはいつでも **File → Fold Close** で閉じられます。
  - エクスプローラーの項目を右クリックすると **New File**、**New Folder**、**Rename**、**Delete**、**Open as Reference Note**、**Reveal in File Manager** が使えます。
- **角丸の文書タブ & セッション復元**:
  - タブごとにスクロール位置、Undo スタック、未保存状態（dirty）を保持しながら、上部のブラウザ風タブで複数のノートを管理できます（`Ctrl+T` 新規タブ、`Ctrl+Alt+W` タブを閉じる、`Ctrl+Shift+T` 閉じたタブを再度開く、`Ctrl+Tab` / `Ctrl+PageDown` / `Ctrl+PageUp` タブ切り替え、右クリックでピン留め/他のタブを閉じる）。**設定 → 一般 → 起動時の動作 → 前回のセッション**を有効にすると、開いていたタブと最後のワークスペースフォルダーが自動的に復元されます。
- **インタラクティブな下部ステータスバー**:
  - 左側に現在の言語（`Markdown`、ソース言語など）を表示し、右側にクリック可能な **`Ln X, Col Y`**（行へ移動）、**`LF`/`CRLF`/`CR`**（改行コード変更）、エンコーディング、読了時間（`~N min read`）、単語数/目標の進捗を表示します。

---

### 2. エディタモード、ハイブリッドビュー、アウトラインエディタ & 生産性ツール

- **表示モード & ハイブリッドビュー**:
  - **編集**: アクティブ行の全幅ハイライトとオーバーレイのスクロールインジケーターを備えた純粋な CodeMirror 6 ソースエディタ。
  - **ハイブリッドビュー**（**設定 → エディタ → ハイブリッドビュー** または右上の **ハイブリッド** ボタンで切り替え）: 非アクティブ行のマークダウン記法を隠し、インタラクティブなテーブル（`+ Row`、`+ Col`、`Align`、`Edit`）、画像、ダイアグラム、`![[note]]` 埋め込み、数式、コールアウト、タスクチェックボックスをエディタ内でライブレンダリングします。**設定 → エディタ**の `livePreviewElements` でインライン表示する要素を細かく調整できます。（*分割ビュー*ではハイブリッドのインラインウィジェットが一時停止し、両ペインが見やすく保たれます。）
  - **プレビュー**（`Ctrl+Shift+V`）& **分割ビュー**（`Ctrl+Shift+P`）: 双方向のスクロール同期（**表示 → プレビューのスクロールを同期**）と、**検索**の一致箇所の同期スクロール。
- **インタラクティブなアウトラインエディタ**:
  - **アウトライン**サイドバータブを開くと、見出し間の移動、セクション/見出しの上下移動、見出しレベルの昇降を文書上で直接行えます。
- **クイックオープン（`Ctrl+Alt+P`）、コマンドパレット（`F1`）& スラッシュコマンド（`/`）**:
  - `Ctrl+Alt+P` でワークスペースのファイルをあいまい検索で開きます（`@heading` で見出しへ、`:line` で行番号へ移動）。`F1`（またはクイックオープンで `>`）はキーバインドバッジ付きで全コマンドを検索します。
  - 新しい行や空白の後で `/` を入力すると、見出し、コールアウト、Mermaid/PlantUML/D2/Graphviz ダイアグラム、数式ブロック、テーブル、`TabSet`、キャプション、ページ区切りを挿入できます。
- **単語補完、選択ツールバー & YAML プロパティ**:
  - **設定 → アシスタント → 入力中の候補表示**で、文書内の単語（Unicode/CJK の用語を含む）を自動補完します。
  - テキストを選択するとフローティングの **選択ツールバー**が表示されます。YAML フロントマターは編集可能な **プロパティカード**（`title`、`author`、`date`、`tags`、`execute`、カスタムフィールド）として表示され、トップツールバーまたはエディタヘッダーから開けます。
- **ビジュアルテーブルエディタ & Excel/TSV ペースト**:
  - `Tab` / `Shift+Tab` / `Enter` でテーブルのセルを移動でき、CJK 全角文字の幅を考慮した整列と SuperMark の `^^`・`<<` 結合を保持します。HTML テーブルや TSV を貼り付けるとマークダウンに自動変換されます（`Ctrl+Shift+V` はプレーンテキストを貼り付けます）。

---

### 3. ブックマーク & 読書タグ（`.supermark/bookmark.json`）

- **読書位置の保存 & 移動**:
  - 右上の **ブックマーク** ピル、**ブックマーク**サイドバータブ、エディタ/プレビューでの右クリック（**ブックマーク / タグ…**）、または **プレビュー**でのテキスト選択（**Highlight**、**Bold**、**Italic** の書式アクションも提供）から、タグ付きの読書位置を保存できます。
  - 文書ごとに 1 つの内蔵 **次に読む位置（`reading`）** が読み終えた箇所を追跡し、複数位置タグ（`revisit`、`important`、`todo`）やカスタムタグで、メモ付きの重要なパッセージを収集できます。
  - **将来に強い行位置の再配置**: 編集で行がずれても、保存したアンカーテキストの断片を使ってブックマークを自動的に再配置します。
- **ワークスペース JSON 保存 & カスタムタグ（`.supermark/bookmark.json`）**:
  - ワークスペースフォルダーを開くと `<folder>/.supermark/bookmark.json` が初期化されます（旧 `.supermark/bookmarks.json` は自動移行）。`"tags"` プリセットと `"bookmarks"` エントリを設定できます:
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
  - ブックマークパネルの **`⚙️ bookmark.json`** をクリックすると `.supermark/bookmark.json` がエディタタブで開き、保存するとタグプリセットとフィルターが即座に更新されます。

---

### 4. SuperMark Format: コールアウト、キャプション、ダイアグラム、実行チャンク & 引用

- **マークダウンパーサー**: **SuperMark Format**（`super`、ネイティブ Rust レンダリングで高速化）がデフォルトのパーサーとして内蔵されています。オプションのパーサー（**Extended Markdown**、**GitHub Flavored Markdown**、**CommonMark**、**micromark**、**gMarkdown**）は **Extensions → Manage Parsers...**（`firegong/SuperMark-extensions`）から必要に応じてインストールし、**表示 → マークダウンパーサー**または **設定**で切り替えられます。
- **コピーしやすいコールアウト & ブロッククォートのスタイル**:
  - `> [!NOTE]`、`> [!TIP]`、`> [!IMPORTANT]`、`> [!WARNING]`、`> [!CAUTION]`、Obsidian のエイリアス、折りたたみ可能な `> [!tip]+` / `> [!bug]-` コールアウトは Unicode 文字記号（`ⓘ`、`✦`、`‼︎`、`⚠︎`、`⊘`）で描画されるため、Word、Google Docs、Notion にコピーしてもアイコンが崩れません。ブロッククォート内のネストされたテーブル、太字、斜体は引用テーマのパレットに従います。
- **SuperMark キャプションガイドライン（4 つのブロック種別）**:
  - **設定 → プレビュー → SuperMark キャプションガイドライン**を有効にすると、**ダイアグラム**、**テーブル**、**コードブロック**、**図**で統一された番号付けが行われます（`<!-- diagram/table/code/figure title="..." -->`、`Diagram:`/`Table:`/`Code:`/`Figure:` またはローカライズされた `도표:`/`표:`/`코드:`/`그림:`、`[Diagram: ...]`、インラインの `{title="..."}` / `{caption="..."}`）。
- **ダイアグラム（`SVG` & `format: png`）& LaTeX 数式**:
  - **Mermaid**、**PlantUML**、**D2**、**Graphviz (`dot`)**、**draw.io**、**LaTeX**（`$...$`、`$$...$$`、`$$...$$ (8.1)` のような 1 行の番号付き方程式が後続ブロックに漏れないことも含む）を描画します。
  - ダイアグラムカードには **`Source`**（右上に `Copy`）と **`Copy Image`**（PNG をクリップボードへコピー）があります。`#| format: png` または `{plantuml format=png}` でダイアグラムを PNG の `<img>` として描画します。ローカル CLI のパス（`plantuml`、`d2`、`javaHome`）または Kroki を **設定 → 一般 → ダイアグラム**で設定できます。
- **実行可能なコードチャンク（§13）& `.cache/<label>`（§13.5、§14.4）**:
  - コードチャンク（`{python run}`、`{node run}`、`{sh run}`、`{pwsh run}`）は、フロントマターの `execute: true` **と** **設定 → プレビュー → コードチャンクを実行**の**両方**が有効な場合にのみ実行されます（タイムアウト 1〜60 秒、出力上限 256 KB）。`#| label: my_result`（`cache: true`）を追加すると、ハッシュ検証済みの出力が `<docDir>/.cache/<label>.json` に保存されます。
- **学術引用（`@citekey`）& 埋め込み**:
  - ワークスペースの `.bib` / CSL-JSON ファイルから `@citekey` を補完し、`(Author, Year)` 形式の引用と `# References` を描画します。`![[note]]` / `![[note#Heading]]` でノート/セクションを埋め込み、`::::{.tabset}` ブロックを組み立て、`kbd:[...]` キーキャップを挿入し、`<!-- pb -->` / `.only-pdf` / `.only-html` を使用できます。

---

### 5. ナレッジグラフ、バックリンク、ネストタグ、リファレンスペイン & 診断

- **バックリンク & ネストされた `#tags`（`リンク`タブ）**: 受信 **バックリンク**、**未リンクの言及**、階層的な **ネストされた `#parent/child` タグ**（ワークスペース全体での **タグの名前変更**付き）を閲覧できます。
- **インタラクティブなナレッジグラフ（`表示 → ナレッジグラフ...`）**: **ワークスペース**、**ローカル（1 ホップ）**、**ローカル（2 ホップ）**ビューを切り替え、検索フィルタリング、タグ/孤立ノードの切り替え、ドラッグ/パン/ズーム、クリックで開くナビゲーションを利用できます。
- **サイドバイサイドのリファレンスノートペイン（`表示 → リファレンスノートペインを切り替え`）**: 任意のノートをアクティブなエディタの横に固定できます（**レンダリング / ソース**の切り替え付き。エクスプローラーの右クリック → **Open as Reference Note** からも可能）。
- **リンクのリファクタリング & 診断**: `.md` ファイルの名前を変更するとワークスペース内のリンクが自動的に更新されます。**表示 → ワークスペースのリンクとアセットのチェック...** は壊れたリンク、欠落した画像、参照されていない孤立アセットを報告します（安全なクリーンアップ付き）。

---

### 6. 検索、ソース管理（Git）、Git Graph & ファイル整合性

- **検索と置換（`Ctrl+F`、`Ctrl+H`）& ファイル内検索（`Ctrl+Shift+F`）**: 大文字/小文字（`Aa`）、単語単位（`ab`）、正規表現（`.*`、`$0`/`$1`）、選択範囲内の検索、プレビュー/分割ビューの同期スクロール、ワークスペース全体の **すべて置換**。
- **内蔵 Git、Git クローン & Git Graph（`Git` タブ）**:
  - **File → Open from Git Server...** からクローンします（正規化された HTTPS/SSH URL と最近のリポジトリ履歴）。
  - **ステージ済みの変更 / 変更**、インラインの差分プレビュー、**コミット / Amend / 直前のコミットを取り消し**、**ブランチ**、**スタッシュ**、**Fetch / Pull / Push / Sync**、**リモート / Git 設定 / アクセストークン**、3 方向コンフリクトヘルパー、エディタ内の **Git Diff Gutter**、ビジュアル **Git Graph** を管理します。
- **外部変更ガード & 3-Way Merge**: クリーンなファイルはディスク上の更新で自動的に再読み込みされます。変更されたファイルには **3-Way Merge**（`Use Mine`、`Use Disk`、`Keep Both`）または差分比較が提示されます。

---

### 7. 内蔵 PDF・画像ビューア、エクスポート拡張、スライド & 印刷

- **内蔵 PDF・画像ビューアタブ**:
  - `.pdf` ファイルを開くと、テキスト選択可能な専用ビューアタブに表示され、ディスク上で更新されると自動で再読み込みされます。
  - 画像ファイル（`.png`、`.jpg`、`.jpeg`、`.gif`、`.webp`、`.svg`、`.bmp`、`.ico`、`.avif`、`.tiff`）を開くと、ズームコントロール（`−`、`+`、`Fit`、`100%`）、元のサイズの表示、`Reload`、`Open Externally` を備えた読み取り専用の画像ビューアタブ（`IMG` バッジ）が開きます。
- **内蔵エクスポート（`File → Export → PDF / PNG / JPG / HTML`）**:
  - 複数ページの PDF/画像プレビューモーダルには、正確な **用紙サイズ**（`A4` / `Letter`）、**向き**、**ページ範囲**（`1-3, 5`）、`<!-- pb -->` ページ区切り、6 スロットの左/中央/右 **ヘッダー & フッター**（テキストトークン + `PNG`/`JPG` 画像）、繊細な余白なしの区切り線、透かし、サムネイルがあります。
- **モジュール式エクスポート拡張（`Extensions → Manage Exporters...`）**:
  - **`firegong/SuperMark-extensions`** から追加形式を必要に応じてインストールできます: **HWPX (`.hwpx`)**、**Word (`.docx`)**、**EPUB (`.epub`)**、**Standalone HTML (Pandoc)**、**Obsidian Markdown (`.md`)**、**Interactive Slides (`.html`)**、**Styled Web Article (`.html`)**、**AsciiDoc (`.adoc`)**。インストールされたエクスポーターは **File → Export** と **コマンドパレット**に動的に表示されます。
- **外部ツールのパス（`設定 → 一般 / ダイアグラム`）**: `pandoc`、`java`、`plantuml`、`d2`、`graphviz`（`dot`）、`git` を自動検出し、接続状態インジケーターと手動パス上書きを提供します。
- **スライドプレビュー（`表示 → スライドプレビュー`）& クリップされない印刷（`Ctrl+P`）**。

---

### 8. テーマ、タイポグラフィ、テンプレート、拡張機能 & このアプリについて / ライセンス

- **ペアテーマ & タイポグラフィ**:
  - 内蔵の **SuperMark** Light/Dark テーマペアを同梱しています。**Extensions → Manage Theme...** からペアの Light & Dark テーマ拡張をインストールでき（単一モードのテーマは除外され、両モード対応のスタータージェネレーターが `supermark-theme-sample.js` を作成します）、**表示 → ライトモード / ダークモード**で切り替えます。
  - UI とサイドバーのフォント（`window.uiFontSize`、`window.uiFontFamily`、`window.sidebarFontSize`、`window.sidebarFontFamily`）、エディタフォント、テーマごとのプレビュー CSS タイポグラフィを **設定**でカスタマイズできます。
- **クリップボード画像の貼り付け、テンプレート & テキスト置換**: クリップボードの画像を `assets/`（または `${documentBaseName}` / `.textbundle`）に直接貼り付け、`.md` テンプレートから文書を作成し（`File → New from Template...`、`{{date}}`、`{{title}}`、`{{cursor}}` など）、記号置換やカスタムの `editor.keybindings` を設定できます。
- **モジュール式拡張機能（`Manage Theme`、`Manage Parsers`、`Manage Exporters`）& 開発者向け API**:
  - ペアテーマ・オプションパーサー・エクスポート拡張を `firegong/SuperMark-extensions`（`https://github.com/firegong/SuperMark-extensions.git`）から一括管理できます。またはカスタムの `supermark-*.js` スクリプトを記述できます（`MarkEdit.registerTheme`、`MarkEdit.registerMarkdownRenderer`、`MarkEdit.registerExporter`、`MarkEdit.secretStorage`）。`extensions.json` の旧 `MarkEdit-app/extensions` および `SuperMark-export-extensions` のレジストリ URL は自動移行されます。
  - **SuperMark → SuperMark について**を開くとバージョンバッジと `firegong` 著者クレジット/アートワークが表示され、**Help → Licenses...** で MIT、フォント、サードパーティのオープンソースライセンスの全文を確認できます。

---

### 9. キーボードショートカット一覧

| 操作 | ショートカット（`Windows 11`） |
| --- | --- |
| 新規 / 開く / 保存 / 名前を付けて保存 | `Ctrl+N`, `Ctrl+O`, `Ctrl+S`, `Ctrl+Shift+S` |
| 新規タブ / タブを閉じる / 閉じたタブを再度開く | `Ctrl+T`, `Ctrl+Alt+W`, `Ctrl+Shift+T` |
| タブ切り替え | `Ctrl+Tab`, `Ctrl+PageDown`, `Ctrl+PageUp` |
| クイックオープン（`File`, `@heading`, `:line`） / コマンドパレット | `Ctrl+Alt+P`, `F1` |
| 分割ビュー / プレビュー | `Ctrl+Shift+P`, `Ctrl+Shift+V` |
| サイドバー / エクスプローラー / ファイル内検索の切り替え | `Ctrl+Shift+B` (`Ctrl+B`), `Ctrl+Shift+E`, `Ctrl+Shift+F` |
| 検索 / 置換 / 行へ移動 | `Ctrl+F`, `Ctrl+H`, `Ctrl+G` |
| 目次 / 文書統計 | `Ctrl+Shift+O`, `Ctrl+Shift+I` |
| 設定 | `Ctrl+,` |
| エクスポート / 印刷 | **File → Export** / `Ctrl+P` |

---

## リポジトリ構成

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

## ビルド & 検証

### 1. `CoreEditor` フロントエンドバンドルのビルドとテスト
```bash
cd packages/core-editor
yarn install
yarn build         # ESLint + TypeScript check + bundled HTML & static assets (dist/)
yarn test:features # Run feature regression suites (test/frontend & core feature suites)
yarn test          # Run full CoreEditor Jest test suites
```

### 2. Tauri v2 (Rust) ネイティブホストのテストとビルド
```bash
cargo test --manifest-path src-tauri/Cargo.toml      # Run Rust unit tests (173 tests)
cargo build --release --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
```

---

## ライセンス & クレジット

- 作者: **firegong** (MIT License)
- ベースプロジェクト: [MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit) (MIT License, Copyright (c) 2023 cyanzhong and contributors)
- ライセンス全文とサードパーティの通知は `LICENSE`、`THIRD_PARTY_NOTICES.md`、またはアプリ内の **Help → Licenses...** を参照してください。
