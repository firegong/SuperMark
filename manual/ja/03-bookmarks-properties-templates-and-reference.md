[English](../en/03-bookmarks-properties-templates-and-reference.md) · [한국어](../ko/03-bookmarks-properties-templates-and-reference.md) · **日本語** · [简体中文](../zh-CN/03-bookmarks-properties-templates-and-reference.md) · [繁體中文](../zh-TW/03-bookmarks-properties-templates-and-reference.md) · [Español](../es/03-bookmarks-properties-templates-and-reference.md) · [Français](../fr/03-bookmarks-properties-templates-and-reference.md) · [Deutsch](../de/03-bookmarks-properties-templates-and-reference.md) · [目次](README.md)

# 03. ブックマーク・文書プロパティ・テンプレート & 参照ノート

SuperMark には、構造化された YAML メタデータ編集、アンカー位置補正付きブックマーク、テンプレート作成、並列参照ノートペイン、TextBundle/TextPack パッケージ対応が内蔵されています。

![ブックマークサイドバーと YAML ドキュメントプロパティ](../images/04-bookmarks-properties.png)

---

## 1. ドキュメントプロパティ (`YAML` フロントマターカード)

ツールバーの **プロパティ**または **ツール → ドキュメントプロパティ (YAML)…** から YAML メタデータをフォーム形式で編集できます:
- **Title / Author**（PDF ヘッダー/フッターにも活用）
- **Date**（ワンクリック `Today` ボタン付き）
- **Tags**（**リンク**サイドバーや **ナレッジグラフ**と連動）
- **Syntax**: `Default (App Setting)` または文書単位のパーサー上書き（`SuperMark Format`、`Extended`、`GFM`、`CommonMark`）
- **Custom YAML**: `execute: true` や書誌パスなどを自由に追加
- **Remove YAML** で削除、**Apply** で反映します。

---

## 2. 読書ブックマーク & `.supermark/bookmark.json`

ツールバーの **ブックマーク**とサイドバー **ブックマーク**タブで 2 種類の位置管理を行います:
1. **次に読む位置 (`Mark Read…`)**: 文書ごとに 1 箇所だけ前回の閲覧・編集位置を記録します。
2. **複数箇所タグ (`+ Add Tag`)**: `reading`、`revisit`、`important`、`todo` または独自タグを複数行へメモ付きで保存します。

- **アンカーテキスト自動補正**: 前段の段落が追記・削除されても、保存されたアンカー文字列を手掛かりに正確な行へ再定位します。
- **プレビュー選択ブックマーク & 書式適用**: プレビュー画面でテキストを選択すると、ブックマーク登録や `Highlight` / `Bold` / `Italic` をソースへ直接適用できます。
- **タグ定義ファイル (`<folder>/.supermark/bookmark.json`)**: サイドバーの **Current Document / All Folders** 切り替え、検索ボックス、タグ絞り込みを利用でき、追加ボタン横の **`bookmark.json` を開く**アイコンから JSON タグ定義を直接編集できます。

---

## 3. ドキュメントテンプレート (`ファイル → テンプレートから新規作成…`)

![テンプレートから新規作成モーダル](../images/07-templates-modal.png)

1. **ファイル → テンプレートから新規作成…**を開きます。
2. 左側で組み込み/カスタムテンプレートを選択し、**Title** を入力して右側でプレビューを確認します。
3. **Open Templates Folder** から独自の `.md` テンプレートを追加できます。
- **対応プレースホルダー**: `{{title}}`（入力タイトル）、`{{date}}`（本日の日付 `YYYY-MM-DD`）、`{{cursor}}`（作成後のカーソル位置）。

---

## 4. 並列参照ノートペイン (`Reference Note Pane`)

メインタブを動かさずに別ノートを横に並べて参照できます:
- **ファイル**サイドバーの右クリック → **参照ノートとして開く**、または **表示 → 参照ノートペインを切り替え** / **ツール → 参照ノートペイン**。
- 上部バーのファイル選択ドロップダウン、**`Source`**（ソース/プレビュー切替）、**`Tab`**（通常タブとして開く）、**`×`**（閉じる）を使用できます。

---

## 5. ドキュメントパッケージ (`TextBundle` / `TextPack`)

**ファイル → TextBundle を開く...**（またはドラッグ&ドロップ）から `.textbundle` フォルダーおよび `.textpack` アーカイブを画像リソース付きで開いて保存できます。

---

[← 02. 執筆・編集・ハイブリッドビュー & アウトライン](02-writing-editing-and-outline.md) · **チャプター 03** · [04. SuperMark Format・ダイアグラム & コード実行 →](04-supermark-format-diagrams-and-code.md)
