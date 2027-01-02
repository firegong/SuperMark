[English](../en/07-viewers-publishing-and-external-tools.md) · [한국어](../ko/07-viewers-publishing-and-external-tools.md) · **日本語** · [简体中文](../zh-CN/07-viewers-publishing-and-external-tools.md) · [繁體中文](../zh-TW/07-viewers-publishing-and-external-tools.md) · [Español](../es/07-viewers-publishing-and-external-tools.md) · [Français](../fr/07-viewers-publishing-and-external-tools.md) · [Deutsch](../de/07-viewers-publishing-and-external-tools.md) · [目次](README.md)

# 07. ビューア・多形式パブリッシング & 外部アプリ連携

SuperMark は内蔵 **PDF/画像ビューア**、高品位な **PDF/PNG/JPG/HTML 書き出し**、拡張可能な **エクスポーター**、**外部 CLI 自動接続**を 1 つに統合しています。

![PDF 書き出しモーダル（ライブプレビューと 6 スロットヘッダー・フッター）](../images/12-pdf-export-modal.png)

---

## 1. 内蔵 PDF ビューア & 画像ビューア

- **PDF ビューア (`.pdf`)**: **テキスト選択・コピー**、ズーム、ページ移動、外部再生成時の自動リロードに対応。
- **画像ビューア**: `.png`、`.jpg`、`.jpeg`、`.gif`、`.webp`、`.svg`、`.bmp`、`.ico`、`.avif`、`.tiff` をタブで開き、**`Fit`** / **`100%`** / ズーム / **`Reload`** / **`Open Externally`** を利用できます。

---

## 2. 内蔵書き出し (`PDF`, `PNG`, `JPG`, `HTML`) & 印刷

### PDF 書き出し (`ファイル → 書き出し → PDF…`)
1. **ライブサムネイル & ページ選択**: `Select All` / `Deselect All`、任意範囲 (`1-3, 5`) を指定。
2. **手動改ページ**: `<!-- pb -->`（**書式 → ブロック → 改ページ**）を挿入した箇所で改ページします。
3. **レイアウト**: 用紙サイズ (`A4`, `Letter`, `Legal`, `A5` 等)、向き（縦/横）、余白を設定。
4. **6 スロットのヘッダー & フッター（テキスト + PNG/JPG 画像）**: Header/Footer それぞれの **Left・Center・Right** にテキスト（`{{title}}`、`{{date}}` 等）または **`PNG/JPG` 画像**を設定できます。ヘッダー・本文・フッターの間には端から少し内側に控えた淡い水平区切り線が描かれます。
5. **透かし (Watermark)**: 全ページへのテキスト透かしに対応。

### PNG / JPG / HTML・HTML コピー・スライド・印刷
- **PNG… / JPG… / HTML…** 書き出し、**表示 → プレビュー HTML をコピー**、**表示 → スライドプレビュー**、**ファイル → プリント… (`Ctrl+P`)**（スクロール範囲ではなく文書全体を用紙レイアウトで印刷）。

---

## 3. モジュール式エクスポーター (`拡張機能 → エクスポーター管理…`)

[`https://github.com/firegong/SuperMark-extensions.git`](https://github.com/firegong/SuperMark-extensions.git) から必要な形式のみ追加できます:
- **HWPX (`.hwpx`)** / **Word (`.docx`)** / **EPUB (`.epub`)** / **Standalone HTML (Pandoc)** / **Obsidian Markdown (`.md`)** / **Interactive Slides** / **Styled Web Article** / **AsciiDoc**。
- **ファイル → Pandoc コマンドをコピー**で CLI コマンドをコピーできます。

---

## 4. 外部アプリケーション自動検出 (`設定 → 一般 → 外部アプリケーション`)

![設定一般タブの外部アプリケーション Connected 表示](../images/13-settings-general-tools.png)

非内蔵の外部ツールを起動時に自動検出し、各パス欄の下に **`✓ Connected`** ステータスを表示します（未検出時は **Browse…** で手動指定可能）:

| 外部アプリ | 設定キー | 用途 |
| --- | --- | --- |
| **Pandoc** | `pandocCommand` | `.docx` / `.epub` / Pandoc HTML 出力 |
| **OpenJDK (Java)** | `javaHome` | ローカル PlantUML 実行 |
| **PlantUML** | `plantumlCommand` | ローカル PlantUML / `plantuml.jar` |
| **D2** | `d2Command` | ローカル `d2` 図生成 |
| **Graphviz (`dot`)** | `graphvizCommand` | ローカル DOT / Graphviz 図生成 |
| **Git** | `gitCommand` | ソース管理・クローン・同期・Diff Gutter・Git Graph |

---

[← 06. Git ソース管理・ファイル検索 & 信頼性](06-git-search-and-reliability.md) · **チャプター 07** · [08. 設定・テーマ・拡張機能 & ショートカット →](08-settings-themes-extensions-and-shortcuts.md)
