**English** · [한국어](../ko/06-git-search-and-reliability.md) · [日本語](../ja/06-git-search-and-reliability.md) · [简体中文](../zh-CN/06-git-search-and-reliability.md) · [繁體中文](../zh-TW/06-git-search-and-reliability.md) · [Español](../es/06-git-search-and-reliability.md) · [Français](../fr/06-git-search-and-reliability.md) · [Deutsch](../de/06-git-search-and-reliability.md) · [Manual Home](../README.md)

# 06. Git Source Control, Search & Reliability

SuperMark integrates native Git source control, workspace multi-file search & replace, and protective file lifecycle guards without requiring a separate terminal window.

![Git Sidebar and VS Code-Style Git Graph Modal](../images/10-git-panel-graph.png)

---

## 1. Opening Git Repositories & Auto-Pull on Open

- **Open from Git Server…**: Click the Git icon in the top toolbar (or **File → Open from Git Server…** / **Tools → Open from Git Server…**) to clone an HTTPS/SSH repository directly from GitHub, GitLab, Bitbucket, Codeberg, or any Git server into a local directory and open it immediately.
- **Automatic Pull on Open**: Whenever you open a Git-backed workspace folder whose working tree is clean and behind `origin`, SuperMark automatically runs a fast-forward pull (`git_auto_pull_on_open`) so remote updates appear immediately without touching dirty or diverged worktrees.

---

## 2. Live Explorer Badges & Editor Diff Gutter

- **Explorer Status Badges**: Files and folders in the **Files** sidebar display real-time Git indicators:
  - **`A`** — Staged / Added file
  - **`M`** — Modified compared to `HEAD`
  - **`D`** — Deleted
  - **`!`** — Conflict / Attention marker
  - **Folder dot indicator** — Signals that nested files contain uncommitted local Git modifications.
- **Git Diff Gutter**: Inside the CodeMirror 6 editor gutter, colored vertical bars track **added**, **modified**, and **deleted** lines live against `HEAD`.

---

## 3. Git Sidebar Panel & VS Code-Style Git Graph

Open the **Git** tab in the segmented sidebar to manage the complete Git workflow:

| Section | Controls & Capabilities |
| --- | --- |
| **Branch & Remote Sync** | Current branch indicator + ahead/behind count (`main ↑1`), one-click **Fetch**, **Pull**, **Push**, **Sync**, branch switcher/creator/deleter, and remote/identity manager (`user.name` / `user.email`) |
| **Access Token Badge** | Stores HTTPS Personal Access Tokens encrypted via OS keychain (**Windows DPAPI** / `MarkEdit.secretStorage`). Displays a fixed-height **`Token Saved`** status pill that remains crisp even in narrow sidebars |
| **Commit Box** | Enter commit message, toggle **Amend**, run **Undo** (last commit), **Commit & Push**, or **Commit** (`Staged` / `Unstaged` counts shown above) |
| **Staged Changes & Changes** | Inspect inline diffs, **Stage (`+`)**, **Unstage (`-`)**, **Discard Changes**, or batch **Stage All (`+ All`)** / **Unstage All (`- All`)** |
| **Stashes** | **Stash (`+ Stash`)**, **Pop**, **Apply**, and **Drop** work-in-progress snapshots |
| **Git Graph (`All` · `↻` · `⤢`)** | Visual commit graph with colored branch lanes, `HEAD` / branch / remote / tag badges, commit author/timestamp, and click-to-inspect commit details. Click **`⤢`** to open the full **Git Graph** modal |
| **3-Way Merge Conflict Resolver** | Resolves merge conflicts side by side (`Current`, `Incoming`, or `Resolved`) directly inside SuperMark |

> [!NOTE]
> If `git` is installed outside your default `PATH`, connect it under **Settings → General → External Applications → Git**.

---

## 4. Search & Replace in Files (`Ctrl+Shift+F`)

![Search and Replace in Files Sidebar](../images/11-search-in-files.png)

Open the **Search** tab in the segmented sidebar (or press `Ctrl+Shift+F`):

- Fast Rust search across Markdown, plain text, and source files.
- Toggle **Match Case (`Aa`)**, **Whole Word (`ab`)**, and **Regular Expression (`.*`)**.
- Expandable match cards list each file, matched line numbers, and highlighted text snippets; click any match to jump straight to that line, or run single-file / workspace **Replace All**.

---

## 5. Encoding, External Watcher, 3-Way Merge, Versions & Hot Exit

- **Encoding & Line Ending Preservation**: Automatically detects and preserves **`UTF-8`**, **`UTF-8 BOM`**, **`UTF-16LE`**, **`UTF-16BE`**, and **`EUC-KR / CP949`**, plus **`CRLF` / `LF` / `CR`**. Switch anytime via **File → Reopen with Encoding**, **View → Line Endings**, or clicking the status bar indicators.
- **Real-Time File & Config Watchers (`notify`)**: Watches open files, the active workspace folder, and `settings.json` for external edits.
- **Interactive 3-Way Merge**: When a file changes on disk while you hold unsaved edits in SuperMark, an interactive conflict dialog lets you **Auto-Merge & Apply**, **Reload Disk (Backup Mine)**, or keep your in-memory buffer.
- **Local Version History**: Browse or clean up saved snapshots under **File → Version History → Browse Local Versions… / Delete Local Versions…**.
- **Hot Exit Recovery**: Preserves unsaved tab buffers across unexpected closes or restarts.

---

[← 05. PKM, Backlinks & Knowledge Graph](05-pkm-and-knowledge-graph.md) · **Chapter 06** · [07. Viewers, Publishing & External Tools →](07-viewers-publishing-and-external-tools.md)
