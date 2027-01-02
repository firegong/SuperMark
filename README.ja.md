<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="96" height="96">
</p>

# SuperMark

[English](README.md) · [한국어](README.ko.md) · **日本語** · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

**SuperMark** は **Tauri v2 (Rust + WebView2)** と **CoreEditor (CodeMirror 6)** で構築された **Windows 11** 向けの高速マークダウンエディタです。

日常のメモから技術仕様書の執筆、パーソナルナレッジ管理（PKM）、ワークスペースの Git ソース管理、ダイアグラムや学術引用、読書ブックマーク、内蔵 PDF・画像ビューア、マルチフォーマット出版までを軽量なデスクトップアプリひとつに統合しています。

<p align="center">
  <img src="manual/images/01-workspace-split.png" alt="SuperMark v1.0.0 分割プレビューワークスペース" width="900">
</p>

---

## ユーザーマニュアル & ドキュメント

詳しい操作方法、機能ガイド、設定リファレンス、キーボードショートカットは専用の **[`manual/ja/`](manual/ja/README.md)** ページをご覧ください：

- **ユーザーマニュアル (日本語)**: **[manual/ja/README.md](manual/ja/README.md)**
- **他言語マニュアル**: [English](manual/README.md) · [한국어](manual/ko/README.md) · [简体中文](manual/zh-CN/README.md) · [繁體中文](manual/zh-TW/README.md) · [Español](manual/es/README.md) · [Français](manual/fr/README.md) · [Deutsch](manual/de/README.md)
- **SuperMark Format 仕様**: **[firegong/Markdown-Super-Set-Format](https://github.com/firegong/Markdown-Super-Set-Format)**
- **テーマ・パーサー・エクスポーター拡張**: **[https://github.com/firegong/SuperMark-extensions.git](https://github.com/firegong/SuperMark-extensions.git)**

| チャプター | 内容 |
| --- | --- |
| 01 | [はじめに & ワークスペースレイアウト](manual/ja/01-getting-started-and-workspace.md) |
| 02 | [執筆・編集・ハイブリッドビュー & アウトライン](manual/ja/02-writing-editing-and-outline.md) |
| 03 | [ブックマーク・文書プロパティ・テンプレート & 参照ノート](manual/ja/03-bookmarks-properties-templates-and-reference.md) |
| 04 | [SuperMark Format・ダイアグラム & コード実行](manual/ja/04-supermark-format-diagrams-and-code.md) |
| 05 | [PKM・バックリンク & ナレッジグラフ](manual/ja/05-pkm-and-knowledge-graph.md) |
| 06 | [Git ソース管理・ファイル検索 & 信頼性](manual/ja/06-git-search-and-reliability.md) |
| 07 | [ビューア・多形式パブリッシング & 外部アプリ連携](manual/ja/07-viewers-publishing-and-external-tools.md) |
| 08 | [設定・テーマ・拡張機能 & ショートカット](manual/ja/08-settings-themes-extensions-and-shortcuts.md) |

---

## 主な特徴 (`v1.0.0`)

- **洗練されたデスクトップ UI & 8 言語ローカライズ**: 全幅 `44px` の SuperBook トップツールバー（450ms 長押しピン留め対応のサイドバー切替、ファイル/フォルダー/Git 操作、`編集 / プレビュー / 分割`、`ハイブリッド`、`ツール`）、自動非表示/ピン留め可能な 6 タブサイドバー（`ファイル`、`アウトライン`、`検索`、`Git`、`リンク`、`ブックマーク`）、セッション復元対応タブを搭載。**UI とネイティブメニューバーの両方が 8 言語**（`English`, `한국어`, `日本語`, `简体中文`, `繁體中文`, `Español`, `Français`, `Deutsch` + `システム設定に従う`）に対応しています。
- **高速 CoreEditor & `SuperMark Format`**: CodeMirror 6 による要素別 **ハイブリッドビュー**（`livePreviewElements`）、スラッシュコマンド（`/`）、Excel/TSV 貼り付け & `^^`/`<<` セル結合対応のテーブル編集、コピーしやすいコールアウト、4 種類の **Caption Guidelines**、Mermaid/PlantUML/D2/Graphviz/draw.io ダイアグラム、LaTeX 数式、`@citekey` 引用、オプトインの `{python run}` / `{node run}` / `{sh run}` 実行チャンクを備えています。
- **ブックマーク・文書プロパティ・テンプレート & リファレンスノート**: 構造化された **YAML 文書プロパティ**エディタ、文書ごとの **次に読む位置** とアンカー補正付きの複数 **読書タグ**（`.supermark/bookmark.json`）、再利用可能な **テンプレート**（`{{date}}`、`{{title}}`、`{{cursor}}`）、**リファレンスノートペイン**、`.textbundle`/`.textpack` パッケージを備えています。
- **PKM & ワークスペース診断**: Rust インデックスによる `[[ウィキリンク]]`、`![[note]]` 埋め込み、**バックリンク & 未リンク言及**、ネストされた `#parent/child` タグ、**ワークスペース / ローカルナレッジグラフ**、**リファレンスノートペイン**、`.supermark/bookmark.json` 対応ブックマーク、**リンク & アセットチェック** を提供。
- **統合 Git 管理 & 高信頼性**: Git クローンとクリーン状態での自動 Pull、エクスプローラーの Git ステータスバッジ（`A` / `M` / `D` / `!`）、**Diff Gutter**、**Git Graph**、3-Way マージ競合解決、Windows DPAPI トークン保管、複数ファイル検索/置換、文字コード/改行コード保持、ローカル `Versions/`、ホットイグジット復旧に対応。
- **内蔵ビューア & モジュール式パブリッシング**: `.pdf`（テキスト選択可）や画像をタブで直接閲覧でき、内蔵 **PDF**（6 スロットのテキスト + PNG/JPG ヘッダー/フッター、区切り線、透かし）、**PNG**、**JPG**、**HTML** を出力可能。さらに `https://github.com/firegong/SuperMark-extensions.git` から **HWPX**、**Word（`.docx`）**、**EPUB**、**Pandoc HTML**、**Obsidian Markdown**、**スライド**、**AsciiDoc** エクスポーターや Light/Dark ペアテーマ、追加パーサーをインストールできます。

---

## コアアーキテクチャ概要

- **ネイティブシェル (Tauri v2 / Rust)**: Electron の代わりに Windows 11 `WebView2` を採用し、非同期 Rust モジュールで文書セッション、Git、検索、ナレッジグラフ索引、引用、ダイアグラム CLI/Kroki、Pandoc、PDF 生成を駆動します。
- **CodeMirror 6 コア (`CoreEditor`)**: Lezer によるマークダウン解析、細粒度 **ハイブリッドビュー**、Git diff gutter デコレーション、`MarkEdit` 互換拡張ランタイム、単一バンドルフロントエンド（`dist/index.html` + オンデマンド静的アセット）で構成されています。
- **文書ライフサイクル (`DocumentManager`)**: エンコーディング（`UTF-8`, `UTF-8 BOM`, `UTF-16LE`, `UTF-16BE`, `EUC-KR/CP949`）と改行コード（`CRLF`/`LF`/`CR`）保持、`.textbundle`/`.textpack`、`.pdf`/画像ビューアタブ、`notify` 監視、ローカル `Versions/`、外部競合時の 3-Way マージをサポート。
- **統合拡張機能 & アップデーター**: Light/Dark ペアテーマ（`colorScheme: "both"`）、パーサー、エクスポーターを SHA-256 検証付きで [`https://github.com/firegong/SuperMark-extensions.git`](https://github.com/firegong/SuperMark-extensions.git) から提供し、Windows DPAPI `MarkEdit.secretStorage` と署名付き自動アップデート（`latest.json`）を備えています。

---

## リポジトリ構成

```text
SuperMark/
├── README.md                                 # プロジェクト概要（英語）
├── README.ko.md, README.ja.md, README.zh-CN.md, README.zh-TW.md, README.es.md, README.fr.md, README.de.md
│                                             # 多言語プロジェクト概要（8言語）
├── manual/                                   # GitHub 向け詳細ユーザーマニュアル（8 言語 + UI スクリーンショット）
│   ├── README.md, en/01..08.md               # 英語マニュアル（8 チャプター）
│   ├── ko/, ja/, zh-CN/, zh-TW/, es/, fr/, de/ # 各言語マニュアル（各 8 チャプター）
│   └── images/                               # UI スクリーンショット（14 PNG）
├── LICENSE                                   # MIT ライセンス
├── THIRD_PARTY_NOTICES.md                    # サードパーティライセンス通知
├── .github/workflows/                        # CI・リリースワークフロー（Windows 11）
├── packages/
│   └── core-editor/                          # CoreEditor (CodeMirror 6, ハイブリッドビュー, Chrome UI, プレビュー＆テーマ)
├── src-tauri/                                # ネイティブホスト (Rust / Tauri v2)
│   └── src/                                  # bridge, document, extensions, git, knowledge, markdown, menu, pdf, pandoc, search, settings
└── scripts/                                  # ビルド・自動化ユーティリティ
```

---

## ビルド & 検証

### 1. `CoreEditor` のビルドとテスト
```bash
cd packages/core-editor
yarn install
yarn build         # ESLint + TypeScript チェック + バンドル HTML & 静的アセット (dist/)
yarn test:features # 機能リグレッションテスト実行
yarn test          # CoreEditor 全 Jest テスト実行
```

### 2. Tauri v2 (Rust) ネイティブホストのテストとビルド
```bash
cargo test --manifest-path src-tauri/Cargo.toml
cargo build --release --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
```

---

## ライセンス & クレジット

- 作者: **firegong** (MIT License)
- ベースプロジェクト: [MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit) (MIT License, Copyright (c) 2023 cyanzhong and contributors)
- 詳細は `LICENSE`、`THIRD_PARTY_NOTICES.md`、またはアプリ内の **Help → Licenses...** を参照してください。
