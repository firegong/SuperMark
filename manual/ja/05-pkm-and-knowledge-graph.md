[English](../en/05-pkm-and-knowledge-graph.md) · [한국어](../ko/05-pkm-and-knowledge-graph.md) · **日本語** · [简体中文](../zh-CN/05-pkm-and-knowledge-graph.md) · [繁體中文](../zh-TW/05-pkm-and-knowledge-graph.md) · [Español](../es/05-pkm-and-knowledge-graph.md) · [Français](../fr/05-pkm-and-knowledge-graph.md) · [Deutsch](../de/05-pkm-and-knowledge-graph.md) · [目次](README.md)

# 05. PKM・バックリンク & ナレッジグラフ

フォルダーを開く（**ファイル → フォルダーを開く...**）と、Rust 製の高速 **PKM インデクサー**が自動的に Wiki リンク、ネストされた `#タグ`、バックリンク、グラフ関係を構築します。

![リンクサイドバーとナレッジグラフモーダル](../images/09-knowledge-graph-pkm.png)

---

## 1. Wiki リンク・ノート埋め込み & 自動リファクタリング

- **Wiki リンク (`[[...]]`)**: `[[02-hybrid-view]]`、`[[02-hybrid-view#Hybrid View]]`、`[[02-hybrid-view|表示名]]`。`[[` 入力で補完が開き、`Ctrl+クリック` で開けます。
- **ノート埋め込み (`![[...]]`)**: プレビューおよびハイブリッドビュー（`Note Embeds` 有効時）に他ノートやセクションをインライン展開します。
- **リンク自動リファクタリング**: **ファイル**サイドバーでファイル名を変更すると、ワークスペース全体の該当 `[[wikilink]]` が自動更新されます。

---

## 2. リンク (`Links`) サイドバー（バックリンク・未リンク言及・ネスト `#タグ`）

- **フィルター入力欄**: リアルタイム絞り込み。
- **BACKLINKS**: 現在のノートへリンクしている文書と行番号 (`L19`)・抜粋を表示。クリックで該当行へジャンプします。
- **UNLINKED MENTIONS**: まだリンク化されていないノート名の言及を検出し、ワンクリックで `[[wikilink]]` 化できます。
- **WORKSPACE `#TAGS` (`#parent/child`)**: 階層型タグをツリー表示し、ワークスペース全体での **タグ一括リネーム**にも対応します。

---

## 3. インタラクティブナレッジグラフ

**リンク**タブの **Graph View**、**表示 → ナレッジグラフ...**、または `F1 → Open Knowledge Graph` / `Open Local Graph` で開きます:
- **範囲切り替え**: **Workspace Graph**（全体）/ **Local Graph (`1-hop`)** / **Local Graph (`2-hop`)**。
- **フィルター**: **`Filter nodes or #tags…`**、**`#tags`** 表示切替、**`Orphans`**（孤立ノート）表示切替。ノードクリックで該当ノートを開きます。

---

## 4. ワークスペースのリンク・アセット検査 (`Diagnostics`)

![ワークスペースのリンク・アセット検査モーダル](../images/05-diagnostics-and-links.png)

**リンク**タブの **Check Links** または **表示 → ワークスペースのリンク・アセット検査…** から実行:
- **Broken Links**: 存在しないノート/見出しへのリンクをファイル・行番号付きで検出。
- **Missing Images**: ディスク上に存在しない相対画像パスを検出。
- **Unreferenced Assets**: どこからも参照されていない `assets/` 内ファイルを検出し、チェックボックス選択で **Delete Selected** 一括削除できます。

---

[← 04. SuperMark Format・ダイアグラム & コード実行](04-supermark-format-diagrams-and-code.md) · **チャプター 05** · [06. Git ソース管理・ファイル検索 & 信頼性 →](06-git-search-and-reliability.md)
