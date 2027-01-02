[English](../en/06-git-search-and-reliability.md) · [한국어](../ko/06-git-search-and-reliability.md) · **日本語** · [简体中文](../zh-CN/06-git-search-and-reliability.md) · [繁體中文](../zh-TW/06-git-search-and-reliability.md) · [Español](../es/06-git-search-and-reliability.md) · [Français](../fr/06-git-search-and-reliability.md) · [Deutsch](../de/06-git-search-and-reliability.md) · [目次](README.md)

# 06. Git ソース管理・ファイル検索 & 信頼性

SuperMark はアプリ内でネイティブ Git 操作、複数ファイル検索/置換、文字コード・バージョン保護を一貫して提供します。

![Git サイドバーと Git Graph モーダル](../images/10-git-panel-graph.png)

---

## 1. Git サーバーから開く & 開く際の自動 Pull

- **Git サーバーから開く…**: ツールバーまたは **ファイル → Git サーバーから開く…**から GitHub・GitLab・Bitbucket・Codeberg 等をクローンして即座に作業フォルダーとして開きます。
- **フォルダーを開く際の自動 Pull**: クリーンな状態で `origin` より遅れているブランチを開くと、fast-forward 可能な場合に自動で `git pull` (`git_auto_pull_on_open`) を実行します。

---

## 2. エクスプローラー Git バッジ & Diff Gutter

- **エクスプローラー状態バッジ**: **`A`**（追加）、**`M`**（変更）、**`D`**（削除）、**`!`**（競合/注意）、およびフォルダー変更ドットをリアルタイム表示します。
- **Git Diff Gutter**: エディター左余白に追加・変更・削除行のカラーバーを表示します。

---

## 3. Git サイドバー & VS Code 風 Git Graph

| 機能 | 内容 |
| --- | --- |
| **ブランチ & 同期** | ブランチ表示・Ahead/Behind (`main ↑1`)、**Fetch / Pull / Push / Sync**、ブランチ切替/作成/削除、リモート・ユーザー設定 |
| **認証トークン保護** | Windows DPAPI (`MarkEdit.secretStorage`) でトークンを暗号化保存し、狭い幅でも崩れない固定高さの **`Token Saved`** バッジを表示 |
| **コミット** | メッセージ入力、**Amend**、**Undo**、**Commit & Push**、**Commit** |
| **変更 & Stash** | **Stage (`+`)** / **Unstage (`-`)** / **Discard** / **+ All** / **- All**、インライン Diff、**Stashes** (`Stash` / `Pop` / `Apply` / `Drop`) |
| **Git Graph (`All` · `↻` · `⤢`)** | ブランチレーン・`HEAD`/タグバッジ・コミット詳細を表示。**`⤢`** でフルモーダルの **Git Graph** を開きます |
| **3-Way 競合解決** | 競合ファイルを Current / Incoming / Resolved で比較して解決 |

---

## 4. ファイル内検索と置換 (`Ctrl+Shift+F`)

![ファイル内検索と置換サイドバー](../images/11-search-in-files.png)

**検索**サイドバー（`Ctrl+Shift+F`）から、**大文字/小文字 (`Aa`)**、**単語単位 (`ab`)**、**正規表現 (`.*`)** を切り替えてワークスペース全体を高速検索・**すべて置換 (`Replace All`)** できます。

---

## 5. エンコーディング・監視・3-Way マージ・履歴 & ホットイグジット

- **文字コード/改行保持**: `UTF-8`、`UTF-8 BOM`、`UTF-16LE`、`UTF-16BE`、`EUC-KR/CP949` と `CRLF`/`LF`/`CR` を自動保持（**ファイル → エンコーディングを指定して開き直す** / ステータスバークリック）。
- **外部監視 (`notify`) & 対話型 3-Way マージ**: 未保存編集がある状態で外部変更されると、**Auto-Merge & Apply** / **Reload Disk (Backup Mine)** / **保持**を選べます。
- **ローカルバージョン履歴 & ホットイグジット**: **ファイル → バージョン履歴**からローカルスナップショットを確認・復元でき、異常終了時も未保存タブを保護します。

---

[← 05. PKM・バックリンク & ナレッジグラフ](05-pkm-and-knowledge-graph.md) · **チャプター 06** · [07. ビューア・多形式パブリッシング & 外部アプリ連携 →](07-viewers-publishing-and-external-tools.md)
