[English](../en/08-settings-themes-extensions-and-shortcuts.md) · [한국어](../ko/08-settings-themes-extensions-and-shortcuts.md) · **日本語** · [简体中文](../zh-CN/08-settings-themes-extensions-and-shortcuts.md) · [繁體中文](../zh-TW/08-settings-themes-extensions-and-shortcuts.md) · [Español](../es/08-settings-themes-extensions-and-shortcuts.md) · [Français](../fr/08-settings-themes-extensions-and-shortcuts.md) · [Deutsch](../de/08-settings-themes-extensions-and-shortcuts.md) · [目次](README.md)

# 08. 設定・テーマ・拡張機能 & ショートカット

---

## 1. 設定リファレンス（全 5 タブ）

`Ctrl+,` または歯車アイコンで開きます（既定で **一般 (`General`)** タブが開き、`settings.json` と同期します）。

| タブ | 主な設定項目 |
| --- | --- |
| **一般 (`General`)** *(既定)* | 起動時動作、自動アップデート確認、外観、**言語**（`システムデフォルト` + 8 言語）、新規拡張子、既定文字コード/改行、Markdown パーサー、パーサー管理、ダイアグラム設定、外部アプリケーション、`settings.json` を開く、既定値に戻す |
| **エディター (`Editor`)** | フォント（既定 `D2Coding`）、フォントサイズ (`10–36`)、ペアテーマ選択（+ `Get More Themes...` / `Create Sample Theme...`）、行番号、現在行表示、不可視文字、折り返し、タイプライター、フォーカスモード & 範囲、ハイブリッドビュー & `livePreviewElements`（8 種）、行間、Tab 動作、インデント単位 |
| **アシスタント (`Assistant`)** | 末尾改行追加、行末空白削除、入力提案、自動ペア、スマートクォート、選択ツールバー、画像フォルダー、テキスト置換ルール、キーボードショートカット設定 |
| **プレビュー (`Preview`)** | SuperMark キャプションガイドライン、コードチャンク実行 + タイムアウト (`1–60秒`)、テーマ別プレビュー書式カスタマイズ (`h1–h6`, `body`, `link`, `code`, `blockquote`, `table` ライブサンプル付き) |
| **ウィンドウ (`Window`)** | 透明度を下げる、UI フォント/サイズ (`10–28px`)、フォルダーツリー/サイドバーフォント独立設定 |

---

## 2. ペアテーマ & 統合拡張機能 (`SuperMark-extensions`)

![テーマ管理モーダル（Light/Dark ペアテーマ一覧）](../images/14-extensions-themes.png)

- **統合レジストリ**: [`https://github.com/firegong/SuperMark-extensions.git`](https://github.com/firegong/SuperMark-extensions.git)
- **Light/Dark ペアテーマポリシー**: Light と Dark 両方を備えたテーマ（`colorScheme: "both"`）のみ一覧表示されます。**Sample Theme** ボタンから `supermark-theme-*.js` を生成して編集できます。
- **拡張メニュー**: `テーマ管理…` / `パーサー管理…` / `エクスポーター管理…` / `アップデートを確認…`（SHA-256 検証付き）/ `URL からインストール…` / `拡張フォルダーを開く` / `再読み込み`。
- **カスタム API (`MarkEdit`)**: `registerTheme`、`registerMarkdownRenderer`、`registerExporter`、`addMainMenuItem`、`secretStorage` (Windows DPAPI)。

---

## 3. ヘルプメニュー & 自動アップデート

- **ヘルプ → ユーザーマニュアル...**: 現在の設定言語に合わせた GitHub マニュアルを開きます（日本語なら `manual/ja/README.md`）。
- **ヘルプ → SuperMark ホームページ**: 設定言語に合わせた GitHub README（`README.ja.md` 等）を開きます。
- **バージョン履歴とリリース** / **問題を報告...** / **ライセンス...** / **アップデートを確認...** (`latest.json`)。

---

## 4. キーボードショートカット一覧

| カテゴリ | アクション | 既定ショートカット |
| --- | --- | --- |
| **検索・移動・タブ** | コマンドパレット / クイックオープン / ファイル内検索 | `F1` / `Ctrl+Alt+P` / `Ctrl+Shift+F` |
| | 検索 / 置換 / 行へ移動 / 見出しへ移動 | `Ctrl+F` / `Ctrl+H` / `Ctrl+G` / `Ctrl+Shift+H` |
| | 目次 / 文書統計 | `Ctrl+Shift+O` / `Ctrl+Shift+I` |
| | 新規タブ / 閉じる / 閉じたタブを再度開く | `Ctrl+T` / `Ctrl+Alt+W` / `Ctrl+Shift+T` |
| | 次・前のタブ | `Ctrl+PageDown` (`Ctrl+Tab`) / `Ctrl+PageUp` |
| **表示・ウィンドウ** | プレビュー / 分割 / ファイル表示 / サイドバー切替 | `Ctrl+Shift+V` / `Ctrl+Shift+P` / `Ctrl+Shift+E` / `Ctrl+Shift+B` |
| | 拡大 / 縮小 / 実サイズ / フルスクリーン | `Ctrl+=` / `Ctrl+-` / `Ctrl+0` / `F11` |
| **書式** | 太字 / 斜体 / 取り消し線 | `Ctrl+B` / `Ctrl+I` / `Ctrl+Shift+X` |
| | 箇条書き / 番号リスト / チェックリスト | `Ctrl+L` / `Ctrl+Shift+L` / `Ctrl+Shift+T` |
| | コードブロック / 引用 / インライン・ブロック数式 | `Ctrl+Shift+C` / `Ctrl+Shift+Q` / `Ctrl+Shift+E` / `Ctrl+Shift+M` |
| | リンク / 画像挿入 | `Ctrl+K` / `Ctrl+Shift+G` |

---

[← 07. ビューア・多形式パブリッシング & 外部アプリ連携](07-viewers-publishing-and-external-tools.md) · **チャプター 08** · [マニュアルトップ →](README.md)
