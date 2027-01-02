<p align="center">
  <img src="../../src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="84" height="84">
</p>

# SuperMark ユーザーマニュアル (`v1.0.0`)

[English](../README.md) · [한국어](../ko/README.md) · **日本語** · [简体中文](../zh-CN/README.md) · [繁體中文](../zh-TW/README.md) · [Español](../es/README.md) · [Français](../fr/README.md) · [Deutsch](../de/README.md) · [README に戻る](../../README.ja.md)

**Windows 11** 向け **SuperMark** 公式ユーザーマニュアルです。
SuperMark は軽量な **Tauri v2 (Rust + WebView2)** ネイティブシェルに、**CoreEditor (CodeMirror 6)**、内蔵 **SuperMark Format** パーサー、ワークスペースの Git ソース管理、PKM ナレッジグラフ、読書ブックマーク、内蔵 PDF・画像ビューア、そして [`SuperMark-extensions`](https://github.com/firegong/SuperMark-extensions.git) による拡張可能な出版エコシステムを統合したデスクトップ Markdown エディタです。

![SuperMark 分割プレビューワークスペース](../images/01-workspace-split.png)

---

## 目次

| # | チャプター | 主な内容 |
| --- | --- | --- |
| 01 | [はじめに & ワークスペースレイアウト](01-getting-started-and-workspace.md) | システム要件、8 言語 UI・ネイティブメニュー設定、`44px` トップツールバー、自動非表示/ピン留め 6 タブサイドバー、タブ、ステータスバー、クイックオープン、コマンドパレット |
| 02 | [執筆・編集・ハイブリッドビュー & アウトライン](02-writing-editing-and-outline.md) | 編集 / ハイブリッドビュー（`livePreviewElements`）/ プレビュー / 分割モード、スラッシュコマンド（`/`）、ビジュアル表エディタ、アウトライン編集、ダークモード、検索・置換、入力支援 |
| 03 | [ブックマーク・文書プロパティ・テンプレート & 参照ノート](03-bookmarks-properties-templates-and-reference.md) | YAML 文書プロパティカード、次に読む位置と複数タグブックマーク（`.supermark/bookmark.json`）、テンプレート、参照ノートペイン、TextBundle/TextPack |
| 04 | [SuperMark Format・ダイアグラム & コード実行](04-supermark-format-diagrams-and-code.md) | 内蔵 `super` パーサー、コピーしやすいコールアウト、4 種類のキャプションガイドライン、Mermaid/PlantUML/D2/Graphviz/draw.io、LaTeX 数式、引用（`@citekey`）、実行可能コードチャンク（`{python run}`） |
| 05 | [PKM・バックリンク & ナレッジグラフ](05-pkm-and-knowledge-graph.md) | Wiki リンク（`[[Note]]`）、ノート埋め込み（`![[note]]`）、バックリンク & 未リンク言及、ネスト `#parent/child` タグ、ワークスペース/ローカルナレッジグラフ、リンク・アセット検査 |
| 06 | [Git ソース管理・ファイル検索 & 信頼性](06-git-search-and-reliability.md) | Git サーバーから開く、クリーン状態での自動 Pull、エクスプローラー Git バッジ、Diff Gutter、Stage/Commit/ブランチ/Stash、3-Way 競合解決、Git Graph、全体検索/置換、バージョン履歴 & ホットイグジット |
| 07 | [ビューア・多形式パブリッシング & 外部アプリ連携](07-viewers-publishing-and-external-tools.md) | 内蔵 PDF ビューア & 画像ビューア、PDF 書き出し（6 スロットのテキスト・PNG/JPG ヘッダー/フッター、区切り線、透かし）、PNG/JPG/HTML、拡張エクスポーター（`Manage Exporters...`）、外部ツール自動接続 |
| 08 | [設定・テーマ・拡張機能 & ショートカット](08-settings-themes-extensions-and-shortcuts.md) | 5 つの設定タブ（`General` が既定）、UI・サイドバーフォント独立設定、Light/Dark ペアテーマ、`SuperMark-extensions`（`Manage Theme / Parsers / Exporters`）、ヘルプ言語別リンク、ショートカット一覧 |

---

## クイックガイド

```mermaid
flowchart LR
  A["ファイル / フォルダー / Git リポジトリを開く"] --> B["編集・ハイブリッド・分割ビューで執筆"]
  B --> C["アウトライン・ブックマーク・リンク・グラフで整理"]
  C --> D["Git パネル・Git Graph・ファイル検索で共同作業"]
  D --> E["PDF・PNG・JPG・HTML・拡張エクスポーターで出力"]
```

### 主なエントリーポイント

- **設定 (`Ctrl+,` または上部ツールバーの歯車)**: 既定で **一般 (`General`)** タブが開き、**8 言語**（`システム設定に従う` を含む）を切り替えると UI とネイティブメニューバーが即座に翻訳されます。既定の Markdown パーサーと外部ツール（`Pandoc`、`OpenJDK`、`PlantUML`、`D2`、`Graphviz`、`Git`）の接続もここで管理します。
- **コマンドパレット (`F1`) & クイックオープン (`Ctrl+Alt+P`)**: あらゆる編集・表示・PKM・Git・ブックマーク・出力コマンドの実行や、ファイル移動・`@見出し` ジャンプ・`:行番号` 移動をキーボードだけで行えます。
- **拡張機能メニュー (`拡張機能 → テーマ管理 / パーサー管理 / エクスポーター管理...`)**: [`https://github.com/firegong/SuperMark-extensions.git`](https://github.com/firegong/SuperMark-extensions.git) 統合レジストリから Light/Dark ペアテーマ、追加パーサー、HWPX/DOCX/EPUB などのエクスポーターをインストールできます。
- **ヘルプメニュー (`ヘルプ → ユーザーマニュアル... / SuperMark ホームページ`)**: 現在の言語設定に合わせて対応言語の GitHub マニュアルとホームページを自動で開きます。

---

次の章: [01. はじめに & ワークスペースレイアウト →](01-getting-started-and-workspace.md)
