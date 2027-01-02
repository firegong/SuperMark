[English](../en/04-supermark-format-diagrams-and-code.md) · [한국어](../ko/04-supermark-format-diagrams-and-code.md) · **日本語** · [简体中文](../zh-CN/04-supermark-format-diagrams-and-code.md) · [繁體中文](../zh-TW/04-supermark-format-diagrams-and-code.md) · [Español](../es/04-supermark-format-diagrams-and-code.md) · [Français](../fr/04-supermark-format-diagrams-and-code.md) · [Deutsch](../de/04-supermark-format-diagrams-and-code.md) · [目次](README.md)

# 04. SuperMark Format・ダイアグラム & コード実行

SuperMark には技術仕様書・エンジニアリングノート・学術論文向けに高速 Rust ネイティブエンジン **SuperMark Format (`super`)** が標準搭載されています。

![SuperMark Format プレビューショーケース](../images/08-supermark-format-preview.png)

> 完全な構文仕様は [SuperMark Format リポジトリ](https://github.com/firegong/Markdown-Super-Set-Format) を参照してください。

---

## 1. Markdown パーサーの切り替え

既定のパーサーは **SuperMark Format (`super`)** です。**表示 → Markdown パーサー**、**設定 → 一般 → Markdown パーサー**、または **ドキュメントプロパティ (YAML)** で切り替えられます。追加パーサー（`Extended`、`GFM`、`CommonMark`、`micromark`、`gMarkdown`）は **拡張機能 → パーサー管理…**（`SuperMark-extensions`）からインストールできます。

---

## 2. コピーしやすいコールアウト & 折りたたみブロック

コールアウトは外部 SVG のみではなく **コピー可能な Unicode 記号**（`ⓘ`、`✦`、`!!`、`⚠`、`⊘`）で描画されるため、Word や Notion へコピーしても記号の意味が保たれます。`note`、`tip`、`important`、`warning`、`caution` と折りたたみ（`:::callout{collapse}`）に対応しています。

---

## 3. SuperMark キャプションガイドライン（4 種類）

**設定 → プレビュー → SuperMark キャプションガイドライン**を有効にすると以下の 4 要素に統一キャプションが付与されます:
- **Diagrams**: `<!-- diagram title="..." -->` による図キャプション
- **Tables**: 表の上下メタデータに基づく標準表キャプション
- **Code Blocks**: 言語バッジ・タイトル・ワンクリック **Copy** ボタン付きヘッダー
- **Figures**: 画像のキャプション / alt 説明に基づく中央配置キャプション

---

## 4. ダイアグラム: Mermaid, PlantUML, D2, Graphviz & draw.io

- **Mermaid** (`mermaid`): 内蔵 `mermaid.min.js` によりオフライン描画
- **PlantUML** (`plantuml`): ローカル PlantUML + OpenJDK (`java`) または Kroki
- **D2** (`d2`): ローカル `d2` CLI または Kroki
- **Graphviz** (`dot` / `graphviz`): ローカル `dot` CLI（または内蔵 Viz.js / Kroki）
- **draw.io**: 埋め込み図の描画に対応

### 操作ボタン & サーバー設定
- **`Source`**（生ソース表示切替）と **`Copy Image`**（高解像度 **PNG** としてクリップボードへコピー）、`format: png` オプションに対応。
- **設定 → 一般 → ダイアグラム**で **Diagram Rendering**（`Auto` / `Local Only` / `Server Only`）および **Diagram Server**（既定 Kroki またはセルフホスト URL）を選択します。

---

## 5. LaTeX 数式・タブセット・インクルード & 学術引用

- **LaTeX 数式**: インライン (`$...$`)、ディスプレイ (`$$...$$`)、**数式番号** (**書式 → 高度 → 数式番号付け**)。
- **タブセット (`::::{.tabset}`)**: **書式 → ブロック → タブセット**。
- **キーボード表記 (`kbd:[Ctrl+S]`)**、変数置換、ファイル読み込み、定義リスト (**書式 → 高度**)。
- **学術引用 (`@citekey`)**: `.bib` / `.csl.json` 文献ファイルから `@` 補完とプレビュー/Pandoc `--citeproc` 引用生成を行います。

---

## 6. オプトイン実行可能コードチャンク (`{python run}`)

再現可能なノートブック実行（`{python run}`、`{node run}`/`{js run}`、`{sh run}`）は次の **2 重ガード** を両方満たす場合のみ実行されます:
1. **設定 → プレビュー → コードチャンクを実行 (`Execute Code Chunks`)** が ON（タイムアウト `1〜60` 秒設定可）。
2. 文書先頭の YAML フロントマターに `execute: true` を明記。

名前付きチャンクは `.cache/<label>` に結果をキャッシュし、再描画を高速化します。

---

[← 03. ブックマーク・文書プロパティ・テンプレート & 参照ノート](03-bookmarks-properties-templates-and-reference.md) · **チャプター 04** · [05. PKM・バックリンク & ナレッジグラフ →](05-pkm-and-knowledge-graph.md)
