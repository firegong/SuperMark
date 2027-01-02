use base64::Engine;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{OnceLock, RwLock};
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GitChange {
    pub path: String,
    pub index_status: String,    // staged status char (M, A, D, R, C, U, .)
    pub worktree_status: String, // unstaged status char
    pub untracked: bool,
    #[serde(default)]
    pub conflicted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GitStatus {
    pub branch: String,
    pub upstream: Option<String>,
    pub ahead: usize,
    pub behind: usize,
    pub changes: Vec<GitChange>,
    #[serde(default)]
    pub unpushed_changes: Vec<GitChange>,
    pub is_repo: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitAutoPullOutcome {
    pub is_repo: bool,
    pub has_upstream: bool,
    pub fetched: bool,
    pub pulled: bool,
    pub behind_before: usize,
    pub ahead: usize,
    pub dirty: bool,
    pub skipped_reason: Option<String>,
    pub error: Option<String>,
    pub status: Option<GitStatus>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitCommitEntry {
    pub hash: String,
    pub short_hash: String,
    pub author: String,
    pub date: String,
    pub subject: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitGraphRef {
    pub name: String,
    pub full_name: String,
    pub kind: String,
    pub is_current: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitGraphCommit {
    pub hash: String,
    pub short_hash: String,
    pub parents: Vec<String>,
    pub author: String,
    pub author_email: String,
    pub timestamp: i64,
    pub date: String,
    pub subject: String,
    pub body: String,
    pub refs: Vec<GitGraphRef>,
    pub is_head: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitGraphResponse {
    pub commits: Vec<GitGraphCommit>,
    pub head_hash: Option<String>,
    pub current_branch: String,
    pub has_more: bool,
    pub total_returned: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitCommitFileChange {
    pub path: String,
    pub old_path: Option<String>,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitCommitDetail {
    pub hash: String,
    pub short_hash: String,
    pub parents: Vec<String>,
    pub author: String,
    pub author_email: String,
    pub timestamp: i64,
    pub date: String,
    pub subject: String,
    pub body: String,
    pub insertions: usize,
    pub deletions: usize,
    pub files: Vec<GitCommitFileChange>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitStashEntry {
    pub index: usize,
    pub reference: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitAuthorConfig {
    pub user_name: String,
    pub user_email: String,
    pub has_local_name: bool,
    pub has_local_email: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitRemoteInfo {
    pub name: String,
    pub url: String,
    pub host: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitTokenEntry {
    pub host: String,
    pub has_token: bool,
    pub masked_preview: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitTokenVerifyResult {
    pub ok: bool,
    pub has_token: bool,
    pub host: String,
    pub login: Option<String>,
    pub can_push: Option<bool>,
    pub message: String,
}

pub fn verify_token(host: &str, token: Option<&str>, folder: Option<&str>) -> GitTokenVerifyResult {
    let normalized_host = normalize_token_host(host).unwrap_or_else(|_| host.trim().to_lowercase());
    let Some(tok) = token.map(str::trim).filter(|s| !s.is_empty()) else {
        return GitTokenVerifyResult {
            ok: false,
            has_token: false,
            host: normalized_host.clone(),
            login: None,
            can_push: None,
            message: format!("No saved token found for {normalized_host}."),
        };
    };
    let preview = masked_token_preview(tok);
    if normalized_host != "github.com" {
        return GitTokenVerifyResult {
            ok: true,
            has_token: true,
            host: normalized_host.clone(),
            login: None,
            can_push: None,
            message: format!("Token is saved for {normalized_host} ({preview})."),
        };
    }

    let github_get = |url: &str| -> (u16, Option<serde_json::Value>) {
        match ureq::get(url)
            .set("Authorization", &format!("Bearer {tok}"))
            .set("Accept", "application/vnd.github+json")
            .set("User-Agent", "SuperMark-Edit")
            .call()
        {
            Ok(resp) => {
                let status = resp.status();
                let json = resp
                    .into_string()
                    .ok()
                    .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok());
                (status, json)
            }
            Err(ureq::Error::Status(code, resp)) => {
                let json = resp
                    .into_string()
                    .ok()
                    .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok());
                (code, json)
            }
            Err(_) => (0, None),
        }
    };

    let (user_status, user_json) = github_get("https://api.github.com/user");
    if user_status == 401 {
        return GitTokenVerifyResult {
            ok: false,
            has_token: true,
            host: normalized_host,
            login: None,
            can_push: Some(false),
            message: format!("Saved token ({preview}) was rejected by GitHub (HTTP 401). Regenerate or re-enter your token."),
        };
    }
    if user_status == 0 {
        return GitTokenVerifyResult {
            ok: false,
            has_token: true,
            host: normalized_host,
            login: None,
            can_push: None,
            message: format!("Token is saved ({preview}), but could not reach api.github.com."),
        };
    }

    let login = user_json
        .as_ref()
        .and_then(|v| v.get("login"))
        .and_then(|v| v.as_str())
        .map(ToString::to_string);

    let repo_slug = folder
        .filter(|f| !f.trim().is_empty())
        .and_then(|f| remotes(f).ok())
        .and_then(|list| {
            let remote = list.iter().find(|r| r.name == "origin").or_else(|| list.first())?;
            let norm = normalize_clone_url(&remote.url, Some("github")).ok()?;
            let trimmed = norm.clone_url.trim_end_matches(".git");
            let suffix = trimmed.strip_prefix("https://github.com/")?;
            Some(suffix.to_string())
        });

    if let Some(slug) = repo_slug {
        let (repo_status, repo_json) = github_get(&format!("https://api.github.com/repos/{slug}"));
        if repo_status == 200 {
            if let Some(can_push) = repo_json
                .as_ref()
                .and_then(|v| v.get("permissions"))
                .and_then(|p| p.get("push"))
                .and_then(|b| b.as_bool())
            {
                let who = login
                    .as_deref()
                    .map(|u| format!("@{u}"))
                    .unwrap_or_else(|| "GitHub user".to_string());
                if can_push {
                    return GitTokenVerifyResult {
                        ok: true,
                        has_token: true,
                        host: normalized_host,
                        login,
                        can_push: Some(true),
                        message: format!("✓ Token valid ({who}, {preview}) — push access verified for {slug}."),
                    };
                }
                return GitTokenVerifyResult {
                    ok: false,
                    has_token: true,
                    host: normalized_host,
                    login,
                    can_push: Some(false),
                    message: format!(
                        "Token is saved ({who}, {preview}), but GitHub reports NO push permission for {slug}. Grant Repository access + Contents: Read and write in GitHub PAT settings."
                    ),
                };
            }
        }
        if repo_status == 403 || repo_status == 404 {
            return GitTokenVerifyResult {
                ok: false,
                has_token: true,
                host: normalized_host,
                login,
                can_push: Some(false),
                message: format!(
                    "Token is saved ({preview}), but GitHub denied access to {slug} (HTTP {repo_status}). Add {slug} under Repository access with Contents: Read and write."
                ),
            };
        }
    }

    let who = login
        .as_deref()
        .map(|u| format!("@{u}"))
        .unwrap_or_else(|| "GitHub".to_string());
    GitTokenVerifyResult {
        ok: true,
        has_token: true,
        host: normalized_host,
        login,
        can_push: None,
        message: format!("✓ Token saved and accepted by GitHub as {who} ({preview})."),
    }
}

pub fn masked_token_preview(token: &str) -> String {
    let known_prefixes = ["github_pat_", "ghp_", "gho_", "ghu_", "ghs_", "glpat-"];
    for prefix in known_prefixes {
        if token.starts_with(prefix) {
            return format!("{prefix}•••• ({} chars)", token.len());
        }
    }
    format!("•••• ({} chars)", token.len())
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitConflictFile {
    pub path: String,
    pub content: String,
}

static CONFIGURED_GIT_COMMAND: OnceLock<RwLock<String>> = OnceLock::new();

fn configured_git_lock() -> &'static RwLock<String> {
    CONFIGURED_GIT_COMMAND.get_or_init(|| RwLock::new(String::new()))
}

pub fn set_git_command(command: &str) {
    if let Ok(mut guard) = configured_git_lock().write() {
        *guard = command.trim().to_string();
    }
}

pub fn get_configured_git_command() -> String {
    configured_git_lock()
        .read()
        .map(|g| g.clone())
        .unwrap_or_default()
}

pub fn find_git_executable(configured: &str) -> Option<PathBuf> {
    let trimmed = configured.trim();
    if !trimmed.is_empty() && !trimmed.eq_ignore_ascii_case("git") {
        let words = crate::diagrams::split_command(trimmed);
        if let Some(first) = words.first() {
            return crate::diagrams::find_executable(first);
        }
        return None;
    }

    if let Some(found) = crate::diagrams::find_executable("git") {
        return Some(found);
    }

    let mut candidates: Vec<PathBuf> = Vec::new();
    if cfg!(target_os = "macos") {
        candidates.push(PathBuf::from("/opt/homebrew/bin/git"));
        candidates.push(PathBuf::from("/usr/local/bin/git"));
        candidates.push(PathBuf::from("/usr/bin/git"));
    } else if cfg!(windows) {
        for env_var in ["ProgramFiles", "ProgramW6432", "ProgramFiles(x86)"] {
            if let Some(pf) = std::env::var_os(env_var) {
                let base = PathBuf::from(pf);
                candidates.push(base.join("Git").join("cmd").join("git.exe"));
                candidates.push(base.join("Git").join("bin").join("git.exe"));
            }
        }
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            candidates.push(
                PathBuf::from(local)
                    .join("Programs")
                    .join("Git")
                    .join("cmd")
                    .join("git.exe"),
            );
        }
    } else {
        candidates.push(PathBuf::from("/usr/bin/git"));
        candidates.push(PathBuf::from("/usr/local/bin/git"));
    }

    candidates.into_iter().find(|p| p.is_file())
}

fn resolve_git_program() -> PathBuf {
    let configured = get_configured_git_command();
    find_git_executable(&configured).unwrap_or_else(|| {
        let trimmed = configured.trim();
        if trimmed.is_empty() {
            PathBuf::from("git")
        } else {
            PathBuf::from(trimmed)
        }
    })
}

pub fn git_tool_status(configured: &str) -> crate::diagrams::ToolStatus {
    let trimmed = configured.trim();
    let Some(exe) = find_git_executable(trimmed) else {
        let msg = if !trimmed.is_empty() && !trimmed.eq_ignore_ascii_case("git") {
            format!("Configured Git executable was not found: {trimmed}")
        } else {
            "Git was not found on PATH or standard install locations.".to_string()
        };
        return crate::diagrams::ToolStatus {
            tool: "git".to_string(),
            command: if trimmed.is_empty() {
                "git".to_string()
            } else {
                trimmed.to_string()
            },
            resolved_path: None,
            available: false,
            version: None,
            error: Some(msg),
        };
    };

    let exe_str = exe.to_string_lossy().into_owned();
    match crate::diagrams::run_with_timeout(&exe, &["--version".to_string()], b"", Duration::from_secs(5)) {
        Ok(out) => {
            let ver = String::from_utf8_lossy(&out)
                .lines()
                .map(str::trim)
                .find(|l| !l.is_empty())
                .map(|l| l.chars().take(120).collect());
            crate::diagrams::ToolStatus {
                tool: "git".to_string(),
                command: exe_str.clone(),
                resolved_path: Some(exe_str),
                available: true,
                version: ver,
                error: None,
            }
        }
        Err(err) => crate::diagrams::ToolStatus {
            tool: "git".to_string(),
            command: exe_str,
            resolved_path: None,
            available: false,
            version: None,
            error: Some(err.to_bridge_string()),
        },
    }
}

fn git_command(folder: &str) -> Command {
    let mut cmd = Command::new(resolve_git_program());
    cmd.arg("-C").arg(folder);
    cmd.arg("-c").arg("core.quotepath=false");
    #[cfg(target_os = "macos")]
    {
        cmd.arg("-c").arg("core.precomposeunicode=true");
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn run_git(folder: &str, args: &[&str]) -> Result<String, String> {
    let out = git_command(folder)
        .args(args)
        .output()
        .map_err(|e| format!("failed to run git: {}", e))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        return Err(if stderr.is_empty() { stdout } else { stderr });
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

fn run_git_owned(folder: &str, args: &[String]) -> Result<String, String> {
    let refs: Vec<&str> = args.iter().map(String::as_str).collect();
    run_git(folder, &refs)
}

pub fn is_repo(folder: &str) -> bool {
    git_command(folder)
        .args(["rev-parse", "--is-inside-work-tree"])
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

pub fn init_repo(folder: &str) -> Result<String, String> {
    run_git(folder, &["init"])
}

pub fn status(folder: &str) -> Result<GitStatus, String> {
    if !is_repo(folder) {
        return Ok(GitStatus {
            branch: String::new(),
            upstream: None,
            ahead: 0,
            behind: 0,
            changes: vec![],
            unpushed_changes: vec![],
            is_repo: false,
        });
    }
    let out = git_command(folder)
        .env("GIT_OPTIONAL_LOCKS", "0")
        .args(["status", "--porcelain=v2", "--branch", "--", "."])
        .output()
        .map_err(|e| format!("failed to run git: {}", e))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        return Err(if stderr.is_empty() { stdout } else { stderr });
    }
    let out = String::from_utf8_lossy(&out.stdout).to_string();
    let mut branch = String::new();
    let mut upstream = None;
    let mut ahead = 0usize;
    let mut behind = 0usize;
    let mut changes: Vec<GitChange> = Vec::new();

    for line in out.lines() {
        if let Some(rest) = line.strip_prefix("# branch.head ") {
            branch = if rest == "(detached)" {
                "HEAD (detached)".to_string()
            } else {
                rest.to_string()
            };
        } else if let Some(rest) = line.strip_prefix("# branch.upstream ") {
            upstream = Some(rest.to_string());
        } else if let Some(ab) = line.strip_prefix("# branch.ab ") {
            let parts: Vec<&str> = ab.split_whitespace().collect();
            if parts.len() >= 2 {
                ahead = parts[0].trim_start_matches('+').parse().unwrap_or(0);
                behind = parts[1].trim_start_matches('-').parse().unwrap_or(0);
            }
        } else if let Some(path) = line.strip_prefix("? ") {
            changes.push(GitChange {
                path: path.to_string(),
                index_status: ".".to_string(),
                worktree_status: "?".to_string(),
                untracked: true,
                conflicted: false,
            });
        } else if line.starts_with("u ") {
            // Unmerged / conflict entry: u <XY> <sub> <m1> <m2> <m3> <mW> <h1> <h2> <h3> <path>
            let fields: Vec<&str> = line.splitn(11, ' ').collect();
            if fields.len() >= 11 {
                let xy = fields[1];
                let idx = xy.chars().next().unwrap_or('U').to_string();
                let wt = xy.chars().nth(1).unwrap_or('U').to_string();
                changes.push(GitChange {
                    path: fields[10].to_string(),
                    index_status: idx,
                    worktree_status: wt,
                    untracked: false,
                    conflicted: true,
                });
            }
        } else if line.starts_with("1 ") || line.starts_with("2 ") {
            // Ordinary (`1`) or renamed/copied (`2`): path starts after 8th or 9th space; tab separates rename origPath
            let min_fields = if line.starts_with("2 ") { 10 } else { 9 };
            let fields: Vec<&str> = line.splitn(min_fields, ' ').collect();
            if fields.len() >= min_fields {
                let xy = fields[1];
                let idx = xy.chars().next().unwrap_or('.').to_string();
                let wt = xy.chars().nth(1).unwrap_or('.').to_string();
                let raw_path = fields[min_fields - 1];
                let path = raw_path.split('\t').next().unwrap_or(raw_path).to_string();
                changes.push(GitChange {
                    path,
                    index_status: idx,
                    worktree_status: wt,
                    untracked: false,
                    conflicted: false,
                });
            }
        }
    }

    let unpushed_changes = if upstream.is_some() && ahead > 0 {
        collect_unpushed_changes(folder)
    } else {
        vec![]
    };

    Ok(GitStatus {
        branch,
        upstream,
        ahead,
        behind,
        changes,
        unpushed_changes,
        is_repo: true,
    })
}

fn collect_unpushed_changes(folder: &str) -> Vec<GitChange> {
    let Ok(out) = git_command(folder)
        .env("GIT_OPTIONAL_LOCKS", "0")
        .args(["diff", "--name-status", "@{upstream}...HEAD", "--", "."])
        .output()
    else {
        return vec![];
    };
    if !out.status.success() {
        return vec![];
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let mut entries = Vec::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut parts = trimmed.split('\t');
        let Some(raw_status) = parts.next() else {
            continue;
        };
        let Some(path) = parts.next_back() else {
            continue;
        };
        let ch = raw_status.chars().next().unwrap_or('M').to_ascii_uppercase();
        let status_char = match ch {
            'A' | 'C' => "A",
            'D' => "D",
            'R' => "R",
            _ => "M",
        };
        entries.push(GitChange {
            path: path.to_string(),
            index_status: status_char.to_string(),
            worktree_status: ".".to_string(),
            untracked: false,
            conflicted: false,
        });
    }
    entries
}

fn is_tracked(folder: &str, path: &str) -> bool {
    git_command(folder)
        .args(["ls-files", "--error-unmatch", "--", path])
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

fn safe_repo_target(folder: &str, rel_path: &str) -> Result<PathBuf, String> {
    let root = fs::canonicalize(folder).map_err(|e| format!("Invalid repository path: {e}"))?;
    let clean_rel = rel_path.trim();
    if clean_rel.is_empty() || std::path::Path::new(clean_rel).is_absolute() {
        return Err("Invalid file path".to_string());
    }
    let joined = root.join(clean_rel);
    if joined.exists() {
        let canon = fs::canonicalize(&joined).map_err(|e| e.to_string())?;
        if !canon.starts_with(&root) {
            return Err("Path escapes repository root".to_string());
        }
        return Ok(canon);
    }
    for comp in std::path::Path::new(clean_rel).components() {
        if matches!(comp, std::path::Component::ParentDir) {
            return Err("Path traversal is not permitted".to_string());
        }
    }
    Ok(joined)
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitFileHeadContent {
    pub in_repo: bool,
    pub tracked: bool,
    pub content: Option<String>,
}

pub fn file_head_content(folder: Option<&str>, path: &str) -> GitFileHeadContent {
    let trimmed_path = path.trim();
    if trimmed_path.is_empty() {
        return GitFileHeadContent {
            in_repo: false,
            tracked: false,
            content: None,
        };
    }

    let path_obj = Path::new(trimmed_path);
    let probe_dir = folder
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .or_else(|| path_obj.parent().map(Path::to_path_buf));

    let Some(probe_dir) = probe_dir else {
        return GitFileHeadContent {
            in_repo: false,
            tracked: false,
            content: None,
        };
    };
    let probe_str = probe_dir.to_string_lossy().into_owned();
    let Ok(top_raw) = run_git(&probe_str, &["rev-parse", "--show-toplevel"]) else {
        return GitFileHeadContent {
            in_repo: false,
            tracked: false,
            content: None,
        };
    };
    let top_trimmed = top_raw.trim();
    if top_trimmed.is_empty() {
        return GitFileHeadContent {
            in_repo: false,
            tracked: false,
            content: None,
        };
    }
    let top_canon = fs::canonicalize(top_trimmed).unwrap_or_else(|_| PathBuf::from(top_trimmed));

    let rel_path = if path_obj.is_absolute() {
        let target_canon = fs::canonicalize(path_obj).unwrap_or_else(|_| path_obj.to_path_buf());
        let Ok(stripped) = target_canon.strip_prefix(&top_canon) else {
            return GitFileHeadContent {
                in_repo: false,
                tracked: false,
                content: None,
            };
        };
        stripped.to_string_lossy().replace('\\', "/")
    } else {
        trimmed_path.replace('\\', "/")
    };

    if rel_path.is_empty() {
        return GitFileHeadContent {
            in_repo: true,
            tracked: false,
            content: None,
        };
    }

    let spec = format!("HEAD:{rel_path}");
    let output = git_command(top_trimmed).args(["show", &spec]).output();
    match output {
        Ok(out) if out.status.success() => {
            if out.stdout.len() > 2 * 1024 * 1024 || out.stdout.iter().take(4096).any(|&b| b == 0) {
                return GitFileHeadContent {
                    in_repo: true,
                    tracked: true,
                    content: None,
                };
            }
            match String::from_utf8(out.stdout) {
                Ok(text) => GitFileHeadContent {
                    in_repo: true,
                    tracked: true,
                    content: Some(text),
                },
                Err(_) => GitFileHeadContent {
                    in_repo: true,
                    tracked: true,
                    content: None,
                },
            }
        }
        _ => GitFileHeadContent {
            in_repo: true,
            tracked: false,
            content: None,
        },
    }
}

pub fn diff(folder: &str, path: &str, staged: bool) -> Result<String, String> {
    if staged {
        return run_git(folder, &["diff", "--cached", "--", path]);
    }
    if !is_tracked(folder, path) {
        if let Ok(target) = safe_repo_target(folder, path) {
            if target.is_file() {
                if let Ok(bytes) = fs::read(&target) {
                    if bytes.iter().take(4096).any(|&b| b == 0) {
                        return Ok(format!("--- /dev/null\n+++ b/{path}\nBinary file ({} bytes)", bytes.len()));
                    }
                    let text = String::from_utf8_lossy(&bytes);
                    let lines: Vec<String> = text.lines().take(2000).map(|l| format!("+{l}")).collect();
                    let count = lines.len();
                    return Ok(format!(
                        "--- /dev/null\n+++ b/{path}\n@@ -0,0 +1,{count} @@\n{}",
                        lines.join("\n")
                    ));
                }
            }
        }
    }
    run_git(folder, &["diff", "--", path])
}

pub fn stage(folder: &str, paths: &[String]) -> Result<(), String> {
    if paths.is_empty() {
        return Ok(());
    }
    let mut args = vec!["add".to_string(), "--".to_string()];
    args.extend(paths.iter().cloned());
    run_git_owned(folder, &args)?;
    Ok(())
}

pub fn stage_all(folder: &str) -> Result<(), String> {
    run_git(folder, &["add", "-A"])?;
    Ok(())
}

pub fn unstage(folder: &str, paths: &[String]) -> Result<(), String> {
    if paths.is_empty() {
        return Ok(());
    }
    let mut args = vec!["restore".to_string(), "--staged".to_string(), "--".to_string()];
    args.extend(paths.iter().cloned());
    if run_git_owned(folder, &args).is_ok() {
        return Ok(());
    }
    let mut reset_args = vec!["reset".to_string(), "HEAD".to_string(), "--".to_string()];
    reset_args.extend(paths.iter().cloned());
    if run_git_owned(folder, &reset_args).is_ok() {
        return Ok(());
    }
    // Initial unborn HEAD fallback (`git rm --cached`)
    let mut rm_args = vec!["rm".to_string(), "--cached".to_string(), "-r".to_string(), "--".to_string()];
    rm_args.extend(paths.iter().cloned());
    run_git_owned(folder, &rm_args)?;
    Ok(())
}

pub fn unstage_all(folder: &str) -> Result<(), String> {
    if run_git(folder, &["reset", "HEAD"]).is_ok() {
        return Ok(());
    }
    run_git(folder, &["rm", "-r", "--cached", "--", "."])?;
    Ok(())
}

pub fn commit(folder: &str, message: &str) -> Result<String, String> {
    commit_with_options(folder, message, false, false)
}

pub fn commit_with_options(
    folder: &str,
    message: &str,
    amend: bool,
    all: bool,
) -> Result<String, String> {
    let trimmed = message.trim();
    if trimmed.is_empty() && !amend {
        return Err("Commit message cannot be empty.".to_string());
    }
    let mut args = vec!["commit".to_string()];
    if amend {
        args.push("--amend".to_string());
        if trimmed.is_empty() {
            args.push("--no-edit".to_string());
        }
    }
    if all {
        args.push("-a".to_string());
    }
    if !trimmed.is_empty() {
        args.push("-m".to_string());
        args.push(trimmed.to_string());
    }
    run_git_owned(folder, &args)
}

pub fn undo_last_commit(folder: &str) -> Result<String, String> {
    run_git(folder, &["reset", "--soft", "HEAD~1"])
}

pub fn branches(folder: &str) -> Result<Vec<String>, String> {
    let out = run_git(folder, &["branch", "--format=%(refname:short)"])?;
    Ok(out
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .map(String::from)
        .collect())
}

pub fn checkout(folder: &str, branch: &str) -> Result<(), String> {
    run_git(folder, &["checkout", branch.trim()])?;
    Ok(())
}

pub fn create_branch(
    folder: &str,
    name: &str,
    switch_to: bool,
    start_point: Option<&str>,
) -> Result<(), String> {
    let clean = name.trim();
    if clean.is_empty() || clean.contains(char::is_whitespace) {
        return Err("Invalid branch name.".to_string());
    }
    let clean_start = start_point.map(str::trim).filter(|s| !s.is_empty());
    if let Some(sp) = clean_start {
        if !sp
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '-' | '_' | '.'))
        {
            return Err("Invalid start point.".to_string());
        }
    }
    if switch_to {
        match clean_start {
            Some(sp) => run_git(folder, &["checkout", "-b", clean, sp])?,
            None => run_git(folder, &["checkout", "-b", clean])?,
        };
    } else {
        match clean_start {
            Some(sp) => run_git(folder, &["branch", clean, sp])?,
            None => run_git(folder, &["branch", clean])?,
        };
    }
    Ok(())
}

pub fn delete_branch(folder: &str, name: &str, force: bool) -> Result<(), String> {
    let clean = name.trim();
    if clean.is_empty() {
        return Err("Invalid branch name.".to_string());
    }
    run_git(folder, &["branch", if force { "-D" } else { "-d" }, clean])?;
    Ok(())
}

pub fn merge_branch(folder: &str, branch: &str) -> Result<String, String> {
    let clean = branch.trim();
    if clean.is_empty() {
        return Err("Invalid branch name.".to_string());
    }
    run_git(folder, &["merge", clean])
}

pub fn discard(folder: &str, paths: &[String]) -> Result<(), String> {
    if paths.is_empty() {
        return Ok(());
    }
    let mut tracked = Vec::new();
    for p in paths {
        if is_tracked(folder, p) {
            tracked.push(p.clone());
        } else {
            let target = safe_repo_target(folder, p)?;
            if target.is_dir() {
                fs::remove_dir_all(&target).map_err(|e| e.to_string())?;
            } else if target.exists() {
                fs::remove_file(&target).map_err(|e| e.to_string())?;
            }
        }
    }
    if !tracked.is_empty() {
        let mut args = vec!["checkout".to_string(), "--".to_string()];
        args.extend(tracked);
        run_git_owned(folder, &args)?;
    }
    Ok(())
}

pub fn discard_all(folder: &str) -> Result<(), String> {
    let _ = run_git(folder, &["checkout", "--", "."]);
    run_git(folder, &["clean", "-fd"])?;
    Ok(())
}

fn apply_http_token_auth(cmd: &mut Command, remote_url: Option<&str>, token: Option<&str>) {
    let Some(tok) = token.map(str::trim).filter(|s| !s.is_empty()) else {
        return;
    };
    let Some(url) = remote_url.map(str::trim).filter(|s| !s.is_empty()) else {
        return;
    };
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://")) {
        return;
    }
    let host = extract_host_from_url(url).unwrap_or_default();
    let provider = detect_provider_from_host(&host);
    let auth_user = match provider {
        "github" => "x-access-token",
        "gitlab" => "oauth2",
        "bitbucket" => "x-token-auth",
        _ => "git",
    };
    let raw_cred = format!("{auth_user}:{tok}");
    let encoded = base64::engine::general_purpose::STANDARD.encode(raw_cred);
    cmd.env("GIT_TERMINAL_PROMPT", "0");
    cmd.arg("-c")
        .arg(format!("http.extraHeader=Authorization: Basic {encoded}"));
}

fn run_git_with_remote_auth(
    folder: &str,
    args: &[&str],
    remote_url: Option<&str>,
    token: Option<&str>,
) -> Result<String, String> {
    let mut cmd = git_command(folder);
    apply_http_token_auth(&mut cmd, remote_url, token);
    let out = cmd
        .args(args)
        .output()
        .map_err(|e| format!("failed to run git: {}", e))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let raw = if stderr.is_empty() { stdout } else { stderr };
        return Err(scrub_token(&raw, token));
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

pub fn remote_url_for_current_branch(folder: &str) -> Option<String> {
    let branch = run_git(folder, &["rev-parse", "--abbrev-ref", "HEAD"])
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty() && s != "HEAD");
    if let Some(br) = branch {
        let key = format!("branch.{br}.remote");
        if let Ok(remote_name) = run_git(folder, &["config", "--get", &key]) {
            let trimmed = remote_name.trim();
            if !trimmed.is_empty() && trimmed != "." {
                if let Ok(url) = run_git(folder, &["remote", "get-url", trimmed]) {
                    let u = url.trim().to_string();
                    if !u.is_empty() {
                        return Some(u);
                    }
                }
            }
        }
    }
    run_git(folder, &["remote", "get-url", "origin"])
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

pub fn fetch(folder: &str) -> Result<String, String> {
    fetch_with_token(folder, None)
}

pub fn fetch_with_token(folder: &str, token: Option<&str>) -> Result<String, String> {
    let remote_url = remote_url_for_current_branch(folder);
    run_git_with_remote_auth(folder, &["fetch", "--prune"], remote_url.as_deref(), token)
}

pub fn pull(folder: &str) -> Result<String, String> {
    pull_with_token(folder, None)
}

pub fn pull_with_token(folder: &str, token: Option<&str>) -> Result<String, String> {
    let remote_url = remote_url_for_current_branch(folder);
    run_git_with_remote_auth(folder, &["pull"], remote_url.as_deref(), token)
}

pub fn pull_ff_only(folder: &str) -> Result<String, String> {
    pull_ff_only_with_token(folder, None)
}

pub fn pull_ff_only_with_token(folder: &str, token: Option<&str>) -> Result<String, String> {
    let remote_url = remote_url_for_current_branch(folder);
    run_git_with_remote_auth(folder, &["pull", "--ff-only"], remote_url.as_deref(), token)
}

/// Safely synchronizes a Git repository when opened in the workspace:
/// fetches remote metadata first, and only runs `git pull --ff-only` when the
/// current branch tracks an upstream, has remote commits behind (`behind > 0`),
/// has no local ahead commits (`ahead == 0`), and has a clean working tree and
/// no unsaved editor edits.
pub fn auto_pull_on_open_with_token(
    folder: &str,
    token: Option<&str>,
    has_unsaved_editor_edits: bool,
) -> GitAutoPullOutcome {
    if !is_repo(folder) {
        return GitAutoPullOutcome {
            is_repo: false,
            has_upstream: false,
            fetched: false,
            pulled: false,
            behind_before: 0,
            ahead: 0,
            dirty: false,
            skipped_reason: Some("not_repo".to_string()),
            error: None,
            status: None,
        };
    }

    let initial_status = match status(folder) {
        Ok(st) => st,
        Err(err) => {
            return GitAutoPullOutcome {
                is_repo: true,
                has_upstream: false,
                fetched: false,
                pulled: false,
                behind_before: 0,
                ahead: 0,
                dirty: has_unsaved_editor_edits,
                skipped_reason: Some("status_failed".to_string()),
                error: Some(err),
                status: None,
            };
        }
    };

    let has_upstream = initial_status
        .upstream
        .as_deref()
        .map(|u| !u.is_empty())
        .unwrap_or(false)
        && initial_status.branch != "HEAD (detached)";
    if !has_upstream {
        let dirty = has_unsaved_editor_edits || !initial_status.changes.is_empty();
        return GitAutoPullOutcome {
            is_repo: true,
            has_upstream: false,
            fetched: false,
            pulled: false,
            behind_before: 0,
            ahead: initial_status.ahead,
            dirty,
            skipped_reason: Some("no_upstream".to_string()),
            error: None,
            status: Some(initial_status),
        };
    }

    if let Err(err) = fetch_with_token(folder, token) {
        let dirty = has_unsaved_editor_edits || !initial_status.changes.is_empty();
        return GitAutoPullOutcome {
            is_repo: true,
            has_upstream: true,
            fetched: false,
            pulled: false,
            behind_before: initial_status.behind,
            ahead: initial_status.ahead,
            dirty,
            skipped_reason: Some("fetch_failed".to_string()),
            error: Some(err),
            status: Some(initial_status),
        };
    }

    let fetched_status = status(folder).unwrap_or(initial_status);
    let behind_before = fetched_status.behind;
    let ahead = fetched_status.ahead;
    let dirty = has_unsaved_editor_edits || !fetched_status.changes.is_empty();

    if behind_before == 0 {
        return GitAutoPullOutcome {
            is_repo: true,
            has_upstream: true,
            fetched: true,
            pulled: false,
            behind_before: 0,
            ahead,
            dirty,
            skipped_reason: Some("up_to_date".to_string()),
            error: None,
            status: Some(fetched_status),
        };
    }

    if dirty {
        return GitAutoPullOutcome {
            is_repo: true,
            has_upstream: true,
            fetched: true,
            pulled: false,
            behind_before,
            ahead,
            dirty: true,
            skipped_reason: Some("dirty_worktree".to_string()),
            error: None,
            status: Some(fetched_status),
        };
    }

    if ahead > 0 {
        return GitAutoPullOutcome {
            is_repo: true,
            has_upstream: true,
            fetched: true,
            pulled: false,
            behind_before,
            ahead,
            dirty: false,
            skipped_reason: Some("local_ahead".to_string()),
            error: None,
            status: Some(fetched_status),
        };
    }

    match pull_ff_only_with_token(folder, token) {
        Ok(_) => {
            let final_status = status(folder).unwrap_or(fetched_status);
            GitAutoPullOutcome {
                is_repo: true,
                has_upstream: true,
                fetched: true,
                pulled: true,
                behind_before,
                ahead: final_status.ahead,
                dirty: !final_status.changes.is_empty(),
                skipped_reason: None,
                error: None,
                status: Some(final_status),
            }
        }
        Err(err) => GitAutoPullOutcome {
            is_repo: true,
            has_upstream: true,
            fetched: true,
            pulled: false,
            behind_before,
            ahead,
            dirty: false,
            skipped_reason: Some("pull_failed".to_string()),
            error: Some(err),
            status: Some(fetched_status),
        },
    }
}

pub fn push(folder: &str) -> Result<String, String> {
    push_with_token(folder, None)
}

pub fn push_with_token(folder: &str, token: Option<&str>) -> Result<String, String> {
    let remote_url = remote_url_for_current_branch(folder);
    match run_git_with_remote_auth(folder, &["push"], remote_url.as_deref(), token) {
        Ok(out) => Ok(out),
        Err(err) => {
            let lower = err.to_ascii_lowercase();
            if lower.contains("no upstream") || lower.contains("set-upstream") {
                let branch = run_git(folder, &["rev-parse", "--abbrev-ref", "HEAD"])?
                    .trim()
                    .to_string();
                if branch.is_empty() || branch == "HEAD" {
                    return Err(err);
                }
                return run_git_with_remote_auth(
                    folder,
                    &["push", "-u", "origin", &branch],
                    remote_url.as_deref(),
                    token,
                );
            }
            Err(err)
        }
    }
}

pub fn sync(folder: &str) -> Result<String, String> {
    sync_with_token(folder, None)
}

pub fn sync_with_token(folder: &str, token: Option<&str>) -> Result<String, String> {
    let st = status(folder)?;
    let remote_url = remote_url_for_current_branch(folder);
    let mut notes = Vec::new();
    if st.upstream.is_some() {
        let pulled = run_git_with_remote_auth(
            folder,
            &["pull", "--rebase"],
            remote_url.as_deref(),
            token,
        )?;
        if !pulled.trim().is_empty() {
            notes.push(pulled.trim().to_string());
        }
    }
    let pushed = push_with_token(folder, token)?;
    if !pushed.trim().is_empty() {
        notes.push(pushed.trim().to_string());
    }
    Ok(notes.join("\n"))
}

pub fn extract_host_from_url(url: &str) -> Option<String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(rest) = trimmed.strip_prefix("git@") {
        let (host_raw, _) = rest.split_once(':')?;
        let host = host_raw.trim().to_lowercase();
        return if host.is_empty() { None } else { Some(host) };
    }
    if let Some(scheme_end) = trimmed.find("://") {
        let after = &trimmed[scheme_end + 3..];
        let authority = after.split('/').next().unwrap_or(after);
        let host_port = authority.rsplit_once('@').map(|(_, h)| h).unwrap_or(authority);
        let host = if host_port.starts_with('[') {
            host_port
                .trim_start_matches('[')
                .split(']')
                .next()
                .unwrap_or("")
        } else {
            host_port.split(':').next().unwrap_or(host_port)
        };
        let clean = host.trim().to_lowercase();
        return if clean.is_empty() { None } else { Some(clean) };
    }
    None
}

pub fn normalize_token_host(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Host name cannot be empty.".to_string());
    }
    let host = if let Some(extracted) = extract_host_from_url(trimmed) {
        extracted
    } else {
        let authority = trimmed.split('/').next().unwrap_or(trimmed);
        let host_port = authority.rsplit_once('@').map(|(_, h)| h).unwrap_or(authority);
        host_port.split(':').next().unwrap_or(host_port).trim().to_lowercase()
    };
    if host.is_empty()
        || !host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        || host.starts_with('-')
    {
        return Err(format!("Invalid host name: '{raw}'."));
    }
    Ok(host)
}

pub fn get_config(folder: &str) -> Result<GitAuthorConfig, String> {
    let local_name = run_git(folder, &["config", "--local", "--get", "user.name"])
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let local_email = run_git(folder, &["config", "--local", "--get", "user.email"])
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let effective_name = local_name.clone().unwrap_or_else(|| {
        run_git(folder, &["config", "--get", "user.name"])
            .ok()
            .map(|s| s.trim().to_string())
            .unwrap_or_default()
    });
    let effective_email = local_email.clone().unwrap_or_else(|| {
        run_git(folder, &["config", "--get", "user.email"])
            .ok()
            .map(|s| s.trim().to_string())
            .unwrap_or_default()
    });

    Ok(GitAuthorConfig {
        user_name: effective_name,
        user_email: effective_email,
        has_local_name: local_name.is_some(),
        has_local_email: local_email.is_some(),
    })
}

pub fn set_config(
    folder: &str,
    user_name: &str,
    user_email: &str,
    save_as_default: bool,
) -> Result<GitAuthorConfig, String> {
    let name = user_name.trim();
    let email = user_email.trim();
    if name.is_empty() {
        let _ = run_git(folder, &["config", "--local", "--unset", "user.name"]);
    } else {
        run_git(folder, &["config", "--local", "user.name", name])?;
        if save_as_default {
            let _ = run_git(folder, &["config", "--global", "user.name", name]);
        }
    }
    if email.is_empty() {
        let _ = run_git(folder, &["config", "--local", "--unset", "user.email"]);
    } else {
        run_git(folder, &["config", "--local", "user.email", email])?;
        if save_as_default {
            let _ = run_git(folder, &["config", "--global", "user.email", email]);
        }
    }
    get_config(folder)
}

fn validate_remote_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed.starts_with('-')
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    {
        return Err(format!("Invalid remote name: '{name}'."));
    }
    Ok(trimmed.to_string())
}

fn validate_remote_url(raw_url: &str) -> Result<String, String> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() {
        return Err("Remote URL cannot be empty.".to_string());
    }
    if trimmed.starts_with('-') {
        return Err("Remote URL cannot start with '-'.".to_string());
    }
    if trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("Remote URL cannot contain whitespace.".to_string());
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("file:") || lower.starts_with("ext:") {
        return Err("Only HTTPS, HTTP, and SSH Git remote URLs are supported.".to_string());
    }
    let valid_scheme = lower.starts_with("https://")
        || lower.starts_with("http://")
        || lower.starts_with("ssh://")
        || (trimmed.starts_with("git@") && trimmed.contains(':'));
    if !valid_scheme {
        return Err("Enter a full remote URL starting with https://, http://, ssh://, or git@.".to_string());
    }
    Ok(trimmed.to_string())
}

pub fn remotes(folder: &str) -> Result<Vec<GitRemoteInfo>, String> {
    if !is_repo(folder) {
        return Ok(Vec::new());
    }
    let out = run_git(folder, &["remote"])?;
    let mut list = Vec::new();
    for line in out.lines() {
        let name = line.trim();
        if name.is_empty() {
            continue;
        }
        let url = run_git(folder, &["remote", "get-url", name])
            .ok()
            .map(|s| s.trim().to_string())
            .unwrap_or_default();
        let host = extract_host_from_url(&url);
        list.push(GitRemoteInfo {
            name: name.to_string(),
            url,
            host,
        });
    }
    list.sort_by(|a, b| {
        if a.name == "origin" && b.name != "origin" {
            std::cmp::Ordering::Less
        } else if b.name == "origin" && a.name != "origin" {
            std::cmp::Ordering::Greater
        } else {
            a.name.cmp(&b.name)
        }
    });
    Ok(list)
}

pub fn set_remote(folder: &str, name: &str, url: &str) -> Result<Vec<GitRemoteInfo>, String> {
    let clean_name = validate_remote_name(name)?;
    let clean_url = validate_remote_url(url)?;
    let existing = remotes(folder)?;
    if existing.iter().any(|r| r.name == clean_name) {
        run_git(folder, &["remote", "set-url", &clean_name, &clean_url])?;
    } else {
        run_git(folder, &["remote", "add", &clean_name, &clean_url])?;
    }
    remotes(folder)
}

pub fn remove_remote(folder: &str, name: &str) -> Result<Vec<GitRemoteInfo>, String> {
    let clean_name = validate_remote_name(name)?;
    run_git(folder, &["remote", "remove", &clean_name])?;
    remotes(folder)
}

pub fn conflict_read(folder: &str, path: &str) -> Result<GitConflictFile, String> {
    let target = safe_repo_target(folder, path)?;
    let content = fs::read_to_string(&target)
        .map_err(|e| format!("Failed to read conflicted file '{path}': {e}"))?;
    Ok(GitConflictFile {
        path: path.to_string(),
        content,
    })
}

pub fn resolve_conflict_text(content: &str, strategy: &str) -> Result<(String, usize), String> {
    if !matches!(strategy, "ours" | "theirs" | "both") {
        return Err(format!("Unsupported conflict resolution strategy: '{strategy}'."));
    }
    let eol = if content.contains("\r\n") { "\r\n" } else { "\n" };
    let normalized = content.replace("\r\n", "\n");
    let has_trailing_newline = normalized.ends_with('\n');
    let lines: Vec<&str> = if normalized.is_empty() {
        Vec::new()
    } else {
        normalized.split('\n').collect()
    };
    let effective_lines = if has_trailing_newline && lines.last() == Some(&"") {
        &lines[..lines.len() - 1]
    } else {
        &lines[..]
    };

    let mut out: Vec<&str> = Vec::with_capacity(effective_lines.len());
    let mut i = 0usize;
    let mut resolved_blocks = 0usize;

    while i < effective_lines.len() {
        if effective_lines[i].starts_with("<<<<<<<") {
            let start = i;
            i += 1;
            let mut ours: Vec<&str> = Vec::new();
            let mut theirs: Vec<&str> = Vec::new();
            let mut in_base = false;
            let mut in_theirs = false;
            let mut closed = false;
            while i < effective_lines.len() {
                let line = effective_lines[i];
                if !in_theirs && line.starts_with("|||||||") {
                    in_base = true;
                } else if !in_theirs && line.starts_with("=======") {
                    in_base = false;
                    in_theirs = true;
                } else if in_theirs && line.starts_with(">>>>>>>") {
                    closed = true;
                    i += 1;
                    break;
                } else if in_theirs {
                    theirs.push(line);
                } else if !in_base {
                    ours.push(line);
                }
                i += 1;
            }
            if closed {
                resolved_blocks += 1;
                match strategy {
                    "ours" => out.extend(ours),
                    "theirs" => out.extend(theirs),
                    "both" => {
                        out.extend(ours);
                        out.extend(theirs);
                    }
                    _ => {}
                }
            } else {
                // Unterminated marker: preserve untouched.
                out.extend_from_slice(&effective_lines[start..i]);
            }
        } else {
            out.push(effective_lines[i]);
            i += 1;
        }
    }

    let mut result = out.join(eol);
    if has_trailing_newline && !result.is_empty() {
        result.push_str(eol);
    }
    Ok((result, resolved_blocks))
}

pub fn resolve_conflict(
    folder: &str,
    path: &str,
    strategy: &str,
    content: Option<&str>,
    should_stage: bool,
) -> Result<String, String> {
    let target = safe_repo_target(folder, path)?;
    match strategy {
        "manual" => {
            let Some(new_content) = content else {
                return Err("Resolved content is required for manual conflict resolution.".to_string());
            };
            fs::write(&target, new_content)
                .map_err(|e| format!("Failed to write resolved file '{path}': {e}"))?;
        }
        "ours" | "theirs" | "both" => {
            let current = fs::read_to_string(&target).unwrap_or_default();
            let (resolved, count) = resolve_conflict_text(&current, strategy)?;
            if count > 0 {
                fs::write(&target, resolved)
                    .map_err(|e| format!("Failed to write resolved file '{path}': {e}"))?;
            } else if strategy == "ours" {
                run_git(folder, &["checkout", "--ours", "--", path])?;
            } else if strategy == "theirs" {
                run_git(folder, &["checkout", "--theirs", "--", path])?;
            } else if let Some(new_content) = content {
                fs::write(&target, new_content)
                    .map_err(|e| format!("Failed to write resolved file '{path}': {e}"))?;
            }
        }
        other => {
            return Err(format!("Unsupported conflict resolution strategy: '{other}'."));
        }
    }

    if should_stage {
        stage(folder, &[path.to_string()])?;
    }
    Ok(format!("Resolved '{path}' using {strategy}."))
}

pub fn stash_list(folder: &str) -> Result<Vec<GitStashEntry>, String> {
    if !is_repo(folder) {
        return Ok(Vec::new());
    }
    let out = run_git(folder, &["stash", "list", "--format=%gd\x1f%gs"])?;
    let mut items = Vec::new();
    for (index, line) in out.lines().enumerate() {
        let mut parts = line.splitn(2, '\x1f');
        let reference = parts.next().unwrap_or("").trim().to_string();
        let message = parts.next().unwrap_or("").trim().to_string();
        if !reference.is_empty() {
            items.push(GitStashEntry {
                index,
                reference,
                message,
            });
        }
    }
    Ok(items)
}

pub fn stash_push(folder: &str, message: Option<&str>) -> Result<String, String> {
    let clean_msg = message.map(str::trim).filter(|m| !m.is_empty());
    match clean_msg {
        Some(msg) => run_git(folder, &["stash", "push", "-u", "-m", msg]),
        None => run_git(folder, &["stash", "push", "-u"]),
    }
}

pub fn stash_apply(folder: &str, reference: &str) -> Result<String, String> {
    run_git(folder, &["stash", "apply", reference.trim()])
}

pub fn stash_pop(folder: &str, reference: &str) -> Result<String, String> {
    run_git(folder, &["stash", "pop", reference.trim()])
}

pub fn stash_drop(folder: &str, reference: &str) -> Result<String, String> {
    run_git(folder, &["stash", "drop", reference.trim()])
}

pub fn log(folder: &str, limit: usize) -> Result<Vec<GitCommitEntry>, String> {
    if !is_repo(folder) {
        return Ok(Vec::new());
    }
    let count = limit.clamp(1, 100);
    let count_str = count.to_string();
    let out = match run_git(
        folder,
        &["log", "-n", &count_str, "--format=%H\x1f%h\x1f%an\x1f%ar\x1f%s"],
    ) {
        Ok(text) => text,
        Err(err) => {
            // Unborn repository with 0 commits returns an error from `git log`; show empty history.
            if err.contains("does not have any commits yet") || err.contains("bad default revision 'HEAD'") {
                return Ok(Vec::new());
            }
            return Err(err);
        }
    };

    let mut entries = Vec::new();
    for line in out.lines() {
        let parts: Vec<&str> = line.splitn(5, '\x1f').collect();
        if parts.len() == 5 {
            entries.push(GitCommitEntry {
                hash: parts[0].to_string(),
                short_hash: parts[1].to_string(),
                author: parts[2].to_string(),
                date: parts[3].to_string(),
                subject: parts[4].to_string(),
            });
        }
    }
    Ok(entries)
}

pub fn commit_diff(folder: &str, hash: &str, path: Option<&str>) -> Result<String, String> {
    let clean = hash.trim();
    if clean.is_empty() || !clean.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err("Invalid commit hash.".to_string());
    }
    if let Some(raw_path) = path.map(str::trim).filter(|s| !s.is_empty()) {
        if raw_path.starts_with('-')
            || raw_path.split(['/', '\\']).any(|seg| seg == "..")
        {
            return Err("Invalid file path.".to_string());
        }
        return run_git(folder, &["show", "--stat", "-p", clean, "--", raw_path]);
    }
    run_git(folder, &["show", "--stat", "-p", clean])
}

pub fn graph(
    folder: &str,
    limit: usize,
    skip: usize,
    scope: &str,
) -> Result<GitGraphResponse, String> {
    if !is_repo(folder) {
        return Ok(GitGraphResponse {
            commits: Vec::new(),
            head_hash: None,
            current_branch: "HEAD".to_string(),
            has_more: false,
            total_returned: 0,
        });
    }

    let head_hash = run_git(folder, &["rev-parse", "--verify", "HEAD"])
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let head_ref_name = run_git(folder, &["symbolic-ref", "-q", "HEAD"])
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let current_branch = head_ref_name
        .as_deref()
        .map(|r| r.strip_prefix("refs/heads/").unwrap_or(r).to_string())
        .unwrap_or_else(|| "HEAD".to_string());

    let mut refs_by_hash: std::collections::HashMap<String, Vec<GitGraphRef>> =
        std::collections::HashMap::new();
    let mut has_current_branch_ref = false;

    if let Ok(refs_out) = run_git(
        folder,
        &[
            "for-each-ref",
            "--format=%(refname)\x1f%(refname:short)\x1f%(*objectname)\x1f%(objectname)\x1f%(symref)",
        ],
    ) {
        for line in refs_out.lines() {
            let parts: Vec<&str> = line.split('\x1f').collect();
            if parts.len() < 5 {
                continue;
            }
            let full_name = parts[0];
            let short_name = parts[1];
            let peeled = parts[2];
            let obj_hash = parts[3];
            let symref = parts[4];

            if !symref.is_empty() && full_name.ends_with("/HEAD") {
                continue;
            }
            let target_hash = if !peeled.is_empty() { peeled } else { obj_hash };
            if target_hash.is_empty() {
                continue;
            }

            let (kind, is_current) = if full_name.starts_with("refs/heads/") {
                if head_ref_name.as_deref() == Some(full_name) {
                    has_current_branch_ref = true;
                    ("head", true)
                } else {
                    ("branch", false)
                }
            } else if full_name.starts_with("refs/remotes/") {
                ("remote", false)
            } else if full_name.starts_with("refs/tags/") {
                ("tag", false)
            } else {
                continue;
            };

            refs_by_hash
                .entry(target_hash.to_string())
                .or_default()
                .push(GitGraphRef {
                    name: short_name.to_string(),
                    full_name: full_name.to_string(),
                    kind: kind.to_string(),
                    is_current,
                });
        }
    }

    if let Some(ref hh) = head_hash {
        if !has_current_branch_ref {
            refs_by_hash.entry(hh.clone()).or_default().insert(
                0,
                GitGraphRef {
                    name: "HEAD".to_string(),
                    full_name: "HEAD".to_string(),
                    kind: "head".to_string(),
                    is_current: true,
                },
            );
        }
    }

    let kind_priority = |k: &str| match k {
        "head" => 0,
        "branch" => 1,
        "remote" => 2,
        "tag" => 3,
        _ => 4,
    };
    for list in refs_by_hash.values_mut() {
        list.sort_by(|a, b| {
            kind_priority(&a.kind)
                .cmp(&kind_priority(&b.kind))
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
    }

    let clamped_limit = limit.clamp(1, 200);
    let fetch_count = clamped_limit + 1;
    let fetch_str = fetch_count.to_string();
    let skip_str = skip.to_string();

    let mut args: Vec<String> = vec![
        "log".to_string(),
        "--topo-order".to_string(),
        "--date-order".to_string(),
        "-n".to_string(),
        fetch_str,
        "--skip".to_string(),
        skip_str,
        "--format=%x1e%H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%ar%x1f%s%x1f%b".to_string(),
    ];

    if scope.eq_ignore_ascii_case("current") {
        if head_hash.is_none() {
            return Ok(GitGraphResponse {
                commits: Vec::new(),
                head_hash,
                current_branch,
                has_more: false,
                total_returned: 0,
            });
        }
        args.push("HEAD".to_string());
        if let Ok(upstream) = run_git(
            folder,
            &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
        ) {
            let trimmed = upstream.trim();
            if !trimmed.is_empty() {
                args.push(trimmed.to_string());
            }
        }
    } else {
        args.push("--all".to_string());
    }

    let arg_refs: Vec<&str> = args.iter().map(String::as_str).collect();
    let out = match run_git(folder, &arg_refs) {
        Ok(text) => text,
        Err(err) => {
            if err.contains("does not have any commits yet")
                || err.contains("bad default revision")
                || err.contains("your current branch")
            {
                return Ok(GitGraphResponse {
                    commits: Vec::new(),
                    head_hash,
                    current_branch,
                    has_more: false,
                    total_returned: 0,
                });
            }
            return Err(err);
        }
    };

    let mut commits = Vec::new();
    for record in out.split('\x1e') {
        if record.is_empty() {
            continue;
        }
        let parts: Vec<&str> = record.splitn(9, '\x1f').collect();
        if parts.len() < 9 {
            continue;
        }
        let hash = parts[0].trim().to_string();
        let parents: Vec<String> = parts[2]
            .split_whitespace()
            .filter(|s| !s.is_empty())
            .map(String::from)
            .collect();
        let timestamp = parts[5].trim().parse::<i64>().unwrap_or(0);
        let is_head = head_hash.as_deref() == Some(hash.as_str());
        let refs = refs_by_hash.remove(&hash).unwrap_or_default();
        commits.push(GitGraphCommit {
            hash,
            short_hash: parts[1].trim().to_string(),
            parents,
            author: parts[3].to_string(),
            author_email: parts[4].to_string(),
            timestamp,
            date: parts[6].to_string(),
            subject: parts[7].to_string(),
            body: parts[8].trim().to_string(),
            refs,
            is_head,
        });
    }

    let has_more = commits.len() > clamped_limit;
    if has_more {
        commits.truncate(clamped_limit);
    }
    let total_returned = commits.len();

    Ok(GitGraphResponse {
        commits,
        head_hash,
        current_branch,
        has_more,
        total_returned,
    })
}

pub fn commit_detail(folder: &str, hash: &str) -> Result<GitCommitDetail, String> {
    let clean = hash.trim();
    if clean.is_empty() || !clean.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err("Invalid commit hash.".to_string());
    }

    let meta_out = run_git(
        folder,
        &[
            "show",
            "-s",
            "--format=%H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%ar%x1f%s%x1f%b",
            clean,
        ],
    )?;
    let parts: Vec<&str> = meta_out.splitn(9, '\x1f').collect();
    if parts.len() < 9 {
        return Err("Failed to parse commit details.".to_string());
    }

    let full_hash = parts[0].trim().to_string();
    let short_hash = parts[1].trim().to_string();
    let parents: Vec<String> = parts[2]
        .split_whitespace()
        .filter(|s| !s.is_empty())
        .map(String::from)
        .collect();
    let timestamp = parts[5].trim().parse::<i64>().unwrap_or(0);

    let mut files = Vec::new();
    if let Ok(ns_out) = run_git(
        folder,
        &["diff-tree", "--no-commit-id", "--name-status", "-r", "--root", "-M", clean],
    ) {
        for line in ns_out.lines() {
            if line.trim().is_empty() {
                continue;
            }
            let cols: Vec<&str> = line.split('\t').collect();
            if cols.len() >= 3 && (cols[0].starts_with('R') || cols[0].starts_with('C')) {
                let status = cols[0].chars().next().unwrap_or('M').to_string();
                files.push(GitCommitFileChange {
                    path: cols[2].to_string(),
                    old_path: Some(cols[1].to_string()),
                    status,
                });
            } else if cols.len() >= 2 {
                let status = cols[0].chars().next().unwrap_or('M').to_string();
                files.push(GitCommitFileChange {
                    path: cols[1].to_string(),
                    old_path: None,
                    status,
                });
            }
        }
    }

    let mut insertions = 0usize;
    let mut deletions = 0usize;
    if let Ok(stat_out) = run_git(
        folder,
        &["diff-tree", "--no-commit-id", "--numstat", "-r", "--root", clean],
    ) {
        for line in stat_out.lines() {
            let cols: Vec<&str> = line.split('\t').collect();
            if cols.len() >= 2 {
                if let Ok(ins) = cols[0].trim().parse::<usize>() {
                    insertions += ins;
                }
                if let Ok(del) = cols[1].trim().parse::<usize>() {
                    deletions += del;
                }
            }
        }
    }

    Ok(GitCommitDetail {
        hash: full_hash,
        short_hash,
        parents,
        author: parts[3].to_string(),
        author_email: parts[4].to_string(),
        timestamp,
        date: parts[6].to_string(),
        subject: parts[7].to_string(),
        body: parts[8].trim().to_string(),
        insertions,
        deletions,
        files,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitCloneResult {
    pub path: String,
    pub branch: Option<String>,
    pub provider: String,
    pub mode: String,
    pub default_file: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NormalizedGitUrl {
    pub clone_url: String,
    pub host: String,
    pub repo_name: String,
    pub provider: String,
    pub inferred_branch: Option<String>,
}

fn detect_provider_from_host(host: &str) -> &'static str {
    let lower = host.to_lowercase();
    if lower == "github.com" || lower.ends_with(".github.com") {
        "github"
    } else if lower == "gitlab.com" || lower.contains("gitlab") {
        "gitlab"
    } else if lower == "bitbucket.org" || lower.ends_with(".bitbucket.org") {
        "bitbucket"
    } else if lower == "codeberg.org" || lower.ends_with(".codeberg.org") {
        "codeberg"
    } else {
        "custom"
    }
}

fn has_unsafe_path_segments(path: &str) -> bool {
    path.split('/').any(|seg| seg == ".." || seg == ".")
}

fn strip_git_suffix(path: &str) -> String {
    let trimmed = path.trim_end_matches('/');
    trimmed
        .strip_suffix(".git")
        .or_else(|| trimmed.strip_suffix(".GIT"))
        .unwrap_or(trimmed)
        .to_string()
}

fn extract_tree_branch(path: &str, provider: &str) -> (String, Option<String>) {
    let trimmed = path.trim_matches('/');
    if let Some(idx) = trimmed.find("/-/tree/") {
        let repo_path = strip_git_suffix(&trimmed[..idx]);
        let branch = trimmed[idx + "/-/tree/".len()..].trim();
        return (
            repo_path,
            if branch.is_empty() {
                None
            } else {
                Some(branch.to_string())
            },
        );
    }
    let parts: Vec<&str> = trimmed.split('/').collect();
    if let Some(tree_idx) = parts.iter().position(|p| *p == "tree") {
        if tree_idx >= 2 && tree_idx + 1 < parts.len() {
            let repo_path = strip_git_suffix(&parts[..tree_idx].join("/"));
            let branch = parts[tree_idx + 1..].join("/");
            return (repo_path, Some(branch));
        }
    }
    if provider == "bitbucket" {
        if let Some(src_idx) = parts.iter().position(|p| *p == "src") {
            if src_idx >= 2 && src_idx + 1 < parts.len() {
                let repo_path = strip_git_suffix(&parts[..src_idx].join("/"));
                let branch = parts[src_idx + 1..].join("/");
                return (repo_path, Some(branch));
            }
        }
    }
    (strip_git_suffix(trimmed), None)
}

fn sanitize_repo_folder_name(raw_name: &str) -> Result<String, String> {
    let cleaned: String = raw_name
        .chars()
        .filter(|c| !c.is_control() && !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        return Err("Invalid repository name.".to_string());
    }
    Ok(trimmed.to_string())
}

pub fn normalize_clone_url(
    raw_url: &str,
    provider_hint: Option<&str>,
) -> Result<NormalizedGitUrl, String> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() {
        return Err("Enter a repository URL or owner/repo.".to_string());
    }
    if trimmed.starts_with('-') {
        return Err("Repository URL cannot start with '-'.".to_string());
    }
    if trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("Repository URL cannot contain whitespace or control characters.".to_string());
    }

    let lower = trimmed.to_lowercase();
    if lower.starts_with("file:") || lower.starts_with("ext:") {
        return Err("Only HTTPS, HTTP, and SSH Git URLs are supported.".to_string());
    }

    // SCP-like SSH: git@host:owner/repo.git
    if let Some(rest) = trimmed.strip_prefix("git@") {
        let Some((host_raw, path_raw)) = rest.split_once(':') else {
            return Err("Invalid SSH repository URL.".to_string());
        };
        let host = host_raw.to_lowercase();
        let repo_path = strip_git_suffix(path_raw.trim_start_matches('/'));
        if host.is_empty() || !repo_path.contains('/') || has_unsafe_path_segments(&repo_path) {
            return Err("Invalid SSH repository path.".to_string());
        }
        let repo_name = sanitize_repo_folder_name(repo_path.rsplit('/').next().unwrap_or("repo"))?;
        return Ok(NormalizedGitUrl {
            clone_url: format!("git@{host}:{repo_path}.git"),
            host: host.clone(),
            repo_name,
            provider: detect_provider_from_host(&host).to_string(),
            inferred_branch: None,
        });
    }

    // Scheme URL: https://, http://, ssh://
    if let Some(scheme_end) = trimmed.find("://") {
        let scheme = trimmed[..scheme_end].to_lowercase();
        if scheme != "https" && scheme != "http" && scheme != "ssh" {
            return Err(format!("Unsupported protocol '{scheme}://'. Use https://, http://, or ssh://."));
        }
        let after_scheme = &trimmed[scheme_end + 3..];
        let (authority, path_and_rest) = after_scheme
            .split_once('/')
            .ok_or_else(|| "Repository URL must include owner/repository path.".to_string())?;
        let path_only = path_and_rest
            .split(['?', '#'])
            .next()
            .unwrap_or(path_and_rest);
        let (user_prefix, host_port) = match authority.rsplit_once('@') {
            Some((u, h)) => (Some(u), h),
            None => (None, authority),
        };
        let host_lower = host_port.to_lowercase();
        let hostname = host_lower.split(':').next().unwrap_or(&host_lower);
        if hostname.is_empty() {
            return Err("Repository URL is missing a host name.".to_string());
        }
        let provider = detect_provider_from_host(hostname);
        let (repo_path, inferred_branch) = extract_tree_branch(path_only, provider);
        if !repo_path.contains('/') || has_unsafe_path_segments(&repo_path) {
            return Err("Repository URL must include owner/repository path.".to_string());
        }
        let repo_name = sanitize_repo_folder_name(repo_path.rsplit('/').next().unwrap_or("repo"))?;
        let clone_url = if scheme == "ssh" {
            if let Some(user) = user_prefix {
                format!("ssh://{user}@{host_lower}/{repo_path}.git")
            } else {
                format!("ssh://{host_lower}/{repo_path}.git")
            }
        } else {
            format!("{scheme}://{host_lower}/{repo_path}.git")
        };
        return Ok(NormalizedGitUrl {
            clone_url,
            host: hostname.to_string(),
            repo_name,
            provider: provider.to_string(),
            inferred_branch,
        });
    }

    // Shorthand: owner/repo (or group/subgroup/repo for GitLab)
    let provider = provider_hint.unwrap_or("github").to_lowercase();
    let host = match provider.as_str() {
        "github" => "github.com",
        "gitlab" => "gitlab.com",
        "bitbucket" => "bitbucket.org",
        "codeberg" => "codeberg.org",
        _ => {
            return Err("For Custom URL, enter a full URL starting with https://, http://, or git@.".to_string());
        }
    };
    let clean = strip_git_suffix(trimmed.trim_start_matches('/'));
    let segments: Vec<&str> = clean.split('/').filter(|s| !s.is_empty()).collect();
    if segments.len() < 2 || has_unsafe_path_segments(&clean) {
        return Err("Enter 'owner/repo' or a full Git URL.".to_string());
    }
    if provider != "gitlab" && segments.len() > 2 {
        return Err("Enter 'owner/repo' or a full Git URL.".to_string());
    }
    let repo_path = segments.join("/");
    let repo_name = sanitize_repo_folder_name(segments.last().copied().unwrap_or("repo"))?;
    Ok(NormalizedGitUrl {
        clone_url: format!("https://{host}/{repo_path}.git"),
        host: host.to_string(),
        repo_name,
        provider,
        inferred_branch: None,
    })
}

pub fn default_clone_dir() -> PathBuf {
    dirs::document_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(std::env::temp_dir)
        .join("SuperMark-Repos")
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ClonedRepoSummary {
    pub label: String,
    pub url: String,
    pub provider: String,
    pub path: String,
}

pub fn list_cloned_repos() -> Vec<ClonedRepoSummary> {
    let root = default_clone_dir();
    let Ok(entries) = fs::read_dir(&root) else {
        return Vec::new();
    };
    let mut results = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if name.starts_with('.') {
            continue;
        }
        let path_str = path.to_string_lossy().into_owned();
        if !is_repo(&path_str) {
            continue;
        }
        let origin_url = run_git(&path_str, &["remote", "get-url", "origin"]).unwrap_or_default();
        let host = extract_host_from_url(&origin_url).unwrap_or_default();
        let provider = detect_provider_from_host(&host).to_string();
        results.push(ClonedRepoSummary {
            label: name.to_string(),
            url: origin_url,
            provider,
            path: path_str,
        });
    }
    results.sort_by(|a, b| a.label.to_lowercase().cmp(&b.label.to_lowercase()));
    results
}

pub fn find_default_markdown_file(dir: &Path) -> Option<String> {
    let preferred = ["README.md", "readme.md", "README.markdown", "index.md"];
    for candidate in preferred {
        let path = dir.join(candidate);
        if path.is_file() {
            return Some(path.to_string_lossy().into_owned());
        }
    }
    let mut markdown_files: Vec<PathBuf> = fs::read_dir(dir)
        .ok()?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.extension()
                    .and_then(|ext| ext.to_str())
                    .map(|ext| matches!(ext.to_lowercase().as_str(), "md" | "markdown"))
                    .unwrap_or(false)
        })
        .collect();
    markdown_files.sort();
    markdown_files
        .first()
        .map(|p| p.to_string_lossy().into_owned())
}

fn canonical_remote_key(url: &str) -> String {
    strip_git_suffix(url.trim()).to_lowercase()
}

fn resolve_clone_target(parent: &Path, repo_name: &str, clone_url: &str) -> (PathBuf, bool) {
    let expected = canonical_remote_key(clone_url);
    let primary = parent.join(repo_name);
    if !primary.exists() {
        return (primary, false);
    }
    if primary.is_dir() && is_repo(primary.to_str().unwrap_or("")) {
        if let Ok(existing_remote) = run_git(
            primary.to_str().unwrap_or(""),
            &["remote", "get-url", "origin"],
        ) {
            if canonical_remote_key(&existing_remote) == expected {
                return (primary, true);
            }
        }
    }
    for n in 2..=100 {
        let candidate = parent.join(format!("{repo_name}-{n}"));
        if !candidate.exists() {
            return (candidate, false);
        }
    }
    (parent.join(format!("{repo_name}-clone")), false)
}

fn scrub_token(text: &str, token: Option<&str>) -> String {
    let Some(t) = token.filter(|s| !s.is_empty()) else {
        return text.to_string();
    };
    text.replace(t, "***")
}

pub fn clone_repo(
    url: &str,
    branch: Option<&str>,
    token: Option<&str>,
    destination_parent: Option<&str>,
    provider: Option<&str>,
) -> Result<GitCloneResult, String> {
    let normalized = normalize_clone_url(url, provider)?;
    let effective_branch = branch
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .or(normalized.inferred_branch.clone());

    let parent_dir = destination_parent
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(default_clone_dir);
    fs::create_dir_all(&parent_dir)
        .map_err(|e| format!("Failed to create destination folder: {e}"))?;

    let (target_dir, reuse_existing) =
        resolve_clone_target(&parent_dir, &normalized.repo_name, &normalized.clone_url);
    let target_str = target_dir.to_string_lossy().into_owned();

    if !reuse_existing {
        let mut cmd = Command::new(resolve_git_program());
        cmd.env("GIT_TERMINAL_PROMPT", "0");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let clean_token = token.map(str::trim).filter(|s| !s.is_empty());
        if let Some(tok) = clean_token {
            if normalized.clone_url.starts_with("https://")
                || normalized.clone_url.starts_with("http://")
            {
                let auth_user = match normalized.provider.as_str() {
                    "github" => "x-access-token",
                    "gitlab" => "oauth2",
                    "bitbucket" => "x-token-auth",
                    _ => "git",
                };
                let raw_cred = format!("{auth_user}:{tok}");
                let encoded = base64::engine::general_purpose::STANDARD.encode(raw_cred);
                cmd.arg("-c")
                    .arg(format!("http.extraHeader=Authorization: Basic {encoded}"));
            }
        }

        cmd.arg("clone");
        if let Some(br) = &effective_branch {
            cmd.arg("--branch").arg(br);
        }
        cmd.arg("--").arg(&normalized.clone_url).arg(&target_dir);

        let output = cmd
            .output()
            .map_err(|e| format!("Failed to run git clone: {e}"))?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
            let msg = if stderr.is_empty() { stdout } else { stderr };
            return Err(scrub_token(&msg, clean_token));
        }
    }

    let current_branch = run_git(&target_str, &["rev-parse", "--abbrev-ref", "HEAD"])
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or(effective_branch);
    let default_file = find_default_markdown_file(&target_dir);

    Ok(GitCloneResult {
        path: target_str,
        branch: current_branch,
        provider: normalized.provider,
        mode: "git".to_string(),
        default_file,
    })
}

#[cfg(test)]
mod git_tests {
    use super::*;
    use tempfile::tempdir;

    fn init_repo_helper(dir: &std::path::Path) {
        Command::new("git").arg("-C").arg(dir).args(["init", "-b", "main"]).output().unwrap();
        Command::new("git").arg("-C").arg(dir).args(["config", "user.email", "t@t.com"]).output().unwrap();
        Command::new("git").arg("-C").arg(dir).args(["config", "user.name", "tester"]).output().unwrap();
    }

    #[test]
    fn status_on_non_repo_and_init_repo() {
        let dir = tempdir().unwrap();
        let path = dir.path().to_str().unwrap();
        let s = status(path).unwrap();
        assert!(!s.is_repo);

        init_repo(path).unwrap();
        assert!(is_repo(path));
    }

    #[test]
    fn status_tracks_changes_and_renames() {
        let dir = tempdir().unwrap();
        init_repo_helper(dir.path());
        fs::write(dir.path().join("a.md"), "hello").unwrap();
        let s = status(dir.path().to_str().unwrap()).unwrap();
        assert!(s.is_repo);
        assert_eq!(s.changes.len(), 1);
        assert!(s.changes[0].untracked);

        let d = diff(dir.path().to_str().unwrap(), "a.md", false).unwrap();
        assert!(d.contains("+hello"));
    }

    #[test]
    fn stage_commit_amend_undo_and_log_flow() {
        let dir = tempdir().unwrap();
        let path = dir.path().to_str().unwrap();
        init_repo_helper(dir.path());

        fs::write(dir.path().join("a.md"), "hello").unwrap();
        fs::write(dir.path().join("b.md"), "unstaged").unwrap();
        stage(path, &["a.md".to_string()]).unwrap();
        commit(path, "initial").unwrap();

        // Only staged file `a.md` was committed; `b.md` remains untracked!
        let s = status(path).unwrap();
        assert_eq!(s.changes.len(), 1);
        assert_eq!(s.changes[0].path, "b.md");

        stage_all(path).unwrap();
        commit(path, "second").unwrap();
        commit_with_options(path, "second-amended", true, false).unwrap();

        let history = log(path, 10).unwrap();
        assert_eq!(history.len(), 2);
        assert_eq!(history[0].subject, "second-amended");

        let show = commit_diff(path, &history[0].hash, None).unwrap();
        assert!(show.contains("b.md"));

        undo_last_commit(path).unwrap();
        assert_eq!(log(path, 10).unwrap().len(), 1);
        let after_undo = status(path).unwrap();
        assert!(after_undo.changes.iter().any(|c| c.path == "b.md" && c.index_status == "A"));
    }

    #[test]
    fn diff_and_branches_create_merge_delete() {
        let dir = tempdir().unwrap();
        let path = dir.path().to_str().unwrap();
        init_repo_helper(dir.path());
        fs::write(dir.path().join("a.md"), "hello").unwrap();
        stage_all(path).unwrap();
        commit(path, "initial").unwrap();

        create_branch(path, "feature", true, None).unwrap();
        fs::write(dir.path().join("feat.md"), "new feature").unwrap();
        stage_all(path).unwrap();
        commit(path, "add feat").unwrap();

        checkout(path, "main").unwrap();
        let bs = branches(path).unwrap();
        assert!(bs.contains(&"feature".to_string()));
        merge_branch(path, "feature").unwrap();
        assert!(dir.path().join("feat.md").is_file());

        delete_branch(path, "feature", false).unwrap();
        let bs_after = branches(path).unwrap();
        assert!(!bs_after.contains(&"feature".to_string()));
    }

    #[test]
    fn unstage_and_discard_tracked_and_untracked() {
        let dir = tempdir().unwrap();
        let path = dir.path().to_str().unwrap();
        init_repo_helper(dir.path());
        fs::write(dir.path().join("a.md"), "hello").unwrap();
        stage(path, &["a.md".to_string()]).unwrap();
        unstage_all(path).unwrap();
        assert!(!status(path).unwrap().changes.is_empty());

        // Discard untracked file safely
        discard(path, &["a.md".to_string()]).unwrap();
        assert!(!dir.path().join("a.md").exists());

        // Discard tracked modification
        fs::write(dir.path().join("a.md"), "hello").unwrap();
        stage_all(path).unwrap();
        commit(path, "i").unwrap();
        fs::write(dir.path().join("a.md"), "changed").unwrap();
        discard(path, &["a.md".to_string()]).unwrap();
        assert_eq!(fs::read_to_string(dir.path().join("a.md")).unwrap(), "hello");
    }

    #[test]
    fn stash_and_bare_remote_sync_work() {
        let bare = tempdir().unwrap();
        Command::new("git").arg("init").arg("--bare").arg(bare.path()).output().unwrap();

        let local1 = tempdir().unwrap();
        let p1 = local1.path().to_str().unwrap();
        init_repo_helper(local1.path());
        Command::new("git")
            .arg("-C")
            .arg(p1)
            .args(["remote", "add", "origin", bare.path().to_str().unwrap()])
            .output()
            .unwrap();

        fs::write(local1.path().join("README.md"), "# Root").unwrap();
        stage_all(p1).unwrap();
        commit(p1, "root").unwrap();
        sync(p1).unwrap(); // sets upstream origin/main and pushes

        // Stash push/list/pop
        fs::write(local1.path().join("README.md"), "# WIP").unwrap();
        stash_push(p1, Some("wip note")).unwrap();
        let stashes = stash_list(p1).unwrap();
        assert_eq!(stashes.len(), 1);
        assert!(stashes[0].message.contains("wip note"));
        stash_pop(p1, &stashes[0].reference).unwrap();
        assert_eq!(fs::read_to_string(local1.path().join("README.md")).unwrap(), "# WIP");
    }

    #[test]
    fn normalize_clone_url_handles_providers_and_rejects_unsafe() {
        let gh = normalize_clone_url("firegong/SuperMark", Some("github")).unwrap();
        assert_eq!(gh.clone_url, "https://github.com/firegong/SuperMark.git");
        assert_eq!(gh.provider, "github");
        assert_eq!(gh.repo_name, "SuperMark");

        let gl = normalize_clone_url("https://gitlab.example.com/org/team/notes/-/tree/docs", None).unwrap();
        assert_eq!(gl.clone_url, "https://gitlab.example.com/org/team/notes.git");
        assert_eq!(gl.provider, "gitlab");
        assert_eq!(gl.inferred_branch.as_deref(), Some("docs"));

        let bb = normalize_clone_url("ws/docs", Some("bitbucket")).unwrap();
        assert_eq!(bb.clone_url, "https://bitbucket.org/ws/docs.git");

        let cb = normalize_clone_url("alice/wiki", Some("codeberg")).unwrap();
        assert_eq!(cb.clone_url, "https://codeberg.org/alice/wiki.git");

        assert!(normalize_clone_url("--upload-pack=sh", None).is_err());
        assert!(normalize_clone_url("file:///etc/passwd", None).is_err());
        assert!(normalize_clone_url("ext::sh -c id", None).is_err());
        assert!(normalize_clone_url("owner/../evil", Some("github")).is_err());
    }

    #[test]
    fn find_default_markdown_and_conflict_avoidance() {
        let parent = tempdir().unwrap();
        let repo_a = parent.path().join("notes");
        fs::create_dir_all(&repo_a).unwrap();
        fs::write(repo_a.join("chapter.md"), "# Ch1").unwrap();
        assert_eq!(
            find_default_markdown_file(&repo_a).as_deref(),
            Some(repo_a.join("chapter.md").to_str().unwrap())
        );
        fs::write(repo_a.join("README.md"), "# Readme").unwrap();
        assert_eq!(
            find_default_markdown_file(&repo_a).as_deref(),
            Some(repo_a.join("README.md").to_str().unwrap())
        );

        let (next_target, reuse) = resolve_clone_target(
            parent.path(),
            "notes",
            "https://github.com/firegong/notes.git",
        );
        assert!(!reuse);
        assert_eq!(next_target, parent.path().join("notes-2"));
    }

    #[test]
    fn config_remotes_token_host_and_conflict_resolution_work() {
        let dir = tempdir().unwrap();
        let path = dir.path().to_str().unwrap();
        init_repo_helper(dir.path());

        let updated = set_config(path, "Jane Doe", "jane@example.com", false).unwrap();
        assert_eq!(updated.user_name, "Jane Doe");
        assert_eq!(updated.user_email, "jane@example.com");
        assert!(updated.has_local_name);
        assert!(updated.has_local_email);

        // Remotes CRUD + URL validation
        let added = set_remote(path, "origin", "https://github.com/firegong/SuperMark.git").unwrap();
        assert_eq!(added.len(), 1);
        assert_eq!(added[0].name, "origin");
        assert_eq!(added[0].host.as_deref(), Some("github.com"));

        let changed = set_remote(path, "origin", "https://gitlab.com/team/docs.git").unwrap();
        assert_eq!(changed[0].url, "https://gitlab.com/team/docs.git");
        assert_eq!(changed[0].host.as_deref(), Some("gitlab.com"));

        assert!(set_remote(path, "origin", "file:///etc/passwd").is_err());
        assert!(set_remote(path, "--evil", "https://github.com/a/b.git").is_err());

        let after_rm = remove_remote(path, "origin").unwrap();
        assert!(after_rm.is_empty());

        // Host normalization
        assert_eq!(normalize_token_host("https://GitHub.com/owner/repo.git").unwrap(), "github.com");
        assert_eq!(normalize_token_host("git@gitlab.example.com:group/repo.git").unwrap(), "gitlab.example.com");
        assert!(normalize_token_host("--bad").is_err());

        // Conflict parsing & resolution (standard + diff3)
        let conflicted = "head\n<<<<<<< HEAD\nours\n||||||| base\norig\n=======\ntheirs\n>>>>>>> main\ntail\n";
        assert_eq!(resolve_conflict_text(conflicted, "ours").unwrap(), ("head\nours\ntail\n".to_string(), 1));
        assert_eq!(resolve_conflict_text(conflicted, "theirs").unwrap(), ("head\ntheirs\ntail\n".to_string(), 1));
        assert_eq!(resolve_conflict_text(conflicted, "both").unwrap(), ("head\nours\ntheirs\ntail\n".to_string(), 1));

        fs::write(dir.path().join("conflict.md"), conflicted).unwrap();
        let read_back = conflict_read(path, "conflict.md").unwrap();
        assert!(read_back.content.contains("<<<<<<< HEAD"));
        resolve_conflict(path, "conflict.md", "theirs", None, true).unwrap();
        assert_eq!(fs::read_to_string(dir.path().join("conflict.md")).unwrap(), "head\ntheirs\ntail\n");
    }

    #[test]
    fn graph_commit_detail_filtered_diff_and_branch_from_start_point() {
        let dir = tempdir().unwrap();
        let path = dir.path().to_str().unwrap();
        init_repo_helper(dir.path());

        fs::write(dir.path().join("a.md"), "line 1\n").unwrap();
        fs::write(dir.path().join("b.md"), "base b\n").unwrap();
        run_git(path, &["add", "."]).unwrap();
        run_git(path, &["commit", "-m", "Initial commit"]).unwrap();
        let base_hash = run_git(path, &["rev-parse", "HEAD"]).unwrap().trim().to_string();

        // Create feature branch with a commit
        create_branch(path, "feat/graph", true, None).unwrap();
        fs::write(dir.path().join("feat.md"), "feature line\n").unwrap();
        run_git(path, &["add", "feat.md"]).unwrap();
        run_git(path, &["commit", "-m", "Feature work\n\nDetailed feature body"]).unwrap();

        // Switch back to main/master and commit another file
        let main_branch = if branches(path).unwrap().contains(&"main".to_string()) {
            "main".to_string()
        } else {
            "master".to_string()
        };
        checkout(path, &main_branch).unwrap();
        fs::write(dir.path().join("a.md"), "line 1\nline 2\n").unwrap();
        fs::write(dir.path().join("b.md"), "updated b\n").unwrap();
        run_git(path, &["add", "."]).unwrap();
        run_git(path, &["commit", "-m", "Main update"]).unwrap();
        let main_commit = run_git(path, &["rev-parse", "HEAD"]).unwrap().trim().to_string();
        run_git(path, &["tag", "v1.0.0"]).unwrap();

        // Merge feature branch (produces a 2-parent merge commit)
        run_git(path, &["merge", "--no-ff", "feat/graph", "-m", "Merge feat/graph"]).unwrap();
        let merge_hash = run_git(path, &["rev-parse", "HEAD"]).unwrap().trim().to_string();

        let full_graph = graph(path, 2, 0, "all").unwrap();
        assert_eq!(full_graph.commits.len(), 2);
        assert!(full_graph.has_more);
        assert_eq!(full_graph.head_hash.as_deref(), Some(merge_hash.as_str()));
        assert_eq!(full_graph.commits[0].parents.len(), 2);
        assert!(full_graph.commits[0].is_head);
        assert!(full_graph.commits[0].refs.iter().any(|r| r.kind == "head" && r.name == main_branch));

        let page2 = graph(path, 10, 2, "all").unwrap();
        assert_eq!(page2.commits.len(), 2);
        assert!(!page2.has_more);

        let all_graph = graph(path, 20, 0, "all").unwrap();
        assert_eq!(all_graph.commits.len(), 4);
        let tagged = all_graph.commits.iter().find(|c| c.hash == main_commit).unwrap();
        assert!(tagged.refs.iter().any(|r| r.kind == "tag" && r.name == "v1.0.0"));

        let detail = commit_detail(path, &main_commit).unwrap();
        assert_eq!(detail.files.len(), 2);
        assert!(detail.insertions >= 2);
        assert!(detail.deletions >= 1);

        let single_diff = commit_diff(path, &main_commit, Some("a.md")).unwrap();
        assert!(single_diff.contains("a.md"));
        assert!(!single_diff.contains("updated b"));

        // Create branch from historical start point
        create_branch(path, "from-base", false, Some(&base_hash)).unwrap();
        let branch_tip = run_git(path, &["rev-parse", "from-base"]).unwrap().trim().to_string();
        assert_eq!(branch_tip, base_hash);

        let current_scope = graph(path, 20, 0, "current").unwrap();
        assert!(!current_scope.commits.is_empty());
    }

    #[test]
    fn git_tool_status_handles_configured_and_missing_executable_paths() {
        let detected = git_tool_status("");
        if let Some(real_git) = find_git_executable("") {
            assert!(detected.available);
            assert_eq!(
                detected.resolved_path.as_deref(),
                Some(real_git.to_string_lossy().as_ref())
            );
            let explicit = git_tool_status(&real_git.to_string_lossy());
            assert!(explicit.available);
        }

        let missing = git_tool_status("/nonexistent/supermark-missing-git-bin");
        assert!(!missing.available);
        assert!(missing
            .error
            .as_deref()
            .is_some_and(|msg| msg.contains("Configured Git executable was not found")));

        set_git_command("");
        assert_eq!(get_configured_git_command(), "");
    }

    #[test]
    fn selective_unstage_staged_diff_discard_all_and_file_head_content() {
        let dir = tempdir().unwrap();
        let path = dir.path().to_str().unwrap();
        init_repo_helper(dir.path());

        let file_a = dir.path().join("a.md");
        let file_b = dir.path().join("b.md");
        fs::write(&file_a, "v1 a\n").unwrap();
        fs::write(&file_b, "v1 b\n").unwrap();
        stage_all(path).unwrap();
        commit(path, "v1").unwrap();

        // Non-repo & empty queries for file_head_content
        assert!(!file_head_content(None, "").in_repo);
        let untracked_head = file_head_content(Some(path), "missing.md");
        assert!(untracked_head.in_repo);
        assert!(!untracked_head.tracked);
        assert!(untracked_head.content.is_none());

        let tracked_head = file_head_content(Some(path), file_a.to_str().unwrap());
        assert!(tracked_head.in_repo);
        assert!(tracked_head.tracked);
        assert_eq!(tracked_head.content.as_deref(), Some("v1 a\n"));

        // Edit both, stage both, selectively unstage `b.md`, check staged vs unstaged diffs
        fs::write(&file_a, "v2 a\n").unwrap();
        fs::write(&file_b, "v2 b\n").unwrap();
        stage_all(path).unwrap();
        unstage(path, &["b.md".to_string()]).unwrap();

        let staged_diff = diff(path, "a.md", true).unwrap();
        assert!(staged_diff.contains("+v2 a"));
        let unstaged_diff = diff(path, "b.md", false).unwrap();
        assert!(unstaged_diff.contains("+v2 b"));

        // Create an untracked file and run discard_all -> cleans untracked & reverts working edits
        fs::write(dir.path().join("scratch.md"), "temp").unwrap();
        unstage_all(path).unwrap();
        discard_all(path).unwrap();
        assert!(!dir.path().join("scratch.md").exists());
        assert_eq!(fs::read_to_string(&file_a).unwrap(), "v1 a\n");
        assert_eq!(fs::read_to_string(&file_b).unwrap(), "v1 b\n");
    }

    #[test]
    fn real_two_branch_merge_conflict_read_manual_resolve_and_commit() {
        let dir = tempdir().unwrap();
        let path = dir.path().to_str().unwrap();
        init_repo_helper(dir.path());

        let shared = dir.path().join("conflict.md");
        fs::write(&shared, "base line\n").unwrap();
        stage_all(path).unwrap();
        commit(path, "base").unwrap();

        create_branch(path, "side", true, None).unwrap();
        fs::write(&shared, "side change\n").unwrap();
        stage_all(path).unwrap();
        commit(path, "side commit").unwrap();

        checkout(path, "main").unwrap();
        fs::write(&shared, "main change\n").unwrap();
        stage_all(path).unwrap();
        commit(path, "main commit").unwrap();

        // Real git merge produces conflict markers + conflicted status
        let merge_res = merge_branch(path, "side");
        assert!(merge_res.is_err());

        let st = status(path).unwrap();
        assert!(st.changes.iter().any(|c| c.path == "conflict.md" && c.conflicted));

        let read_conflict = conflict_read(path, "conflict.md").unwrap();
        assert!(read_conflict.content.contains("<<<<<<<"));
        assert!(read_conflict.content.contains(">>>>>>>"));

        // Manual resolution + stage + commit completes the merge cleanly
        resolve_conflict(path, "conflict.md", "manual", Some("merged result\n"), true).unwrap();
        commit(path, "Resolve merge conflict").unwrap();
        assert!(status(path).unwrap().changes.is_empty());
        assert_eq!(fs::read_to_string(&shared).unwrap(), "merged result\n");
    }

    #[test]
    fn two_clone_remote_fetch_pull_and_stash_apply_drop() {
        let bare = tempdir().unwrap();
        Command::new("git").arg("init").arg("--bare").arg(bare.path()).output().unwrap();
        let bare_url = bare.path().to_str().unwrap();

        let local1 = tempdir().unwrap();
        let p1 = local1.path().to_str().unwrap();
        init_repo_helper(local1.path());
        Command::new("git")
            .arg("-C")
            .arg(p1)
            .args(["remote", "add", "origin", bare_url])
            .output()
            .unwrap();
        fs::write(local1.path().join("README.md"), "# V1\n").unwrap();
        stage_all(p1).unwrap();
        commit(p1, "initial").unwrap();
        sync(p1).unwrap();

        // Second working copy updates remote
        let local2 = tempdir().unwrap();
        let p2 = local2.path().to_str().unwrap();
        Command::new("git").args(["clone", bare_url, p2]).output().unwrap();
        Command::new("git").arg("-C").arg(p2).args(["config", "user.email", "t2@t.com"]).output().unwrap();
        Command::new("git").arg("-C").arg(p2).args(["config", "user.name", "tester2"]).output().unwrap();
        fs::write(local2.path().join("remote.md"), "# From Remote\n").unwrap();
        stage_all(p2).unwrap();
        commit(p2, "remote add").unwrap();
        push(p2).unwrap();

        // local1 sees incoming commit via fetch & integrates via pull
        fetch(p1).unwrap();
        let st_behind = status(p1).unwrap();
        assert!(st_behind.behind >= 1);
        pull(p1).unwrap();
        assert!(local1.path().join("remote.md").is_file());

        // Test stash apply (keeps stash entry) and stash drop (removes it)
        fs::write(local1.path().join("README.md"), "# Stashed\n").unwrap();
        stash_push(p1, Some("keep me")).unwrap();
        let stashes = stash_list(p1).unwrap();
        assert_eq!(stashes.len(), 1);
        stash_apply(p1, &stashes[0].reference).unwrap();
        assert_eq!(fs::read_to_string(local1.path().join("README.md")).unwrap(), "# Stashed\n");
        assert_eq!(stash_list(p1).unwrap().len(), 1);
        stash_drop(p1, &stashes[0].reference).unwrap();
        assert!(stash_list(p1).unwrap().is_empty());
    }

    #[test]
    fn branch_force_delete_current_branch_guard_and_empty_repo_safety() {
        let dir = tempdir().unwrap();
        let path = dir.path().to_str().unwrap();
        init_repo_helper(dir.path());

        // Fresh repo with zero commits must not fail on status/branches/log/graph/stash_list
        assert!(status(path).unwrap().changes.is_empty());
        assert!(branches(path).unwrap().is_empty());
        assert!(log(path, 10).unwrap().is_empty());
        assert!(stash_list(path).unwrap().is_empty());
        let empty_graph = graph(path, 10, 0, "all").unwrap();
        assert!(empty_graph.commits.is_empty());

        fs::write(dir.path().join("init.md"), "root").unwrap();
        stage_all(path).unwrap();
        commit(path, "root").unwrap();

        create_branch(path, "unmerged-feat", true, None).unwrap();
        fs::write(dir.path().join("wip.md"), "unmerged").unwrap();
        stage_all(path).unwrap();
        commit(path, "unmerged commit").unwrap();

        // Cannot delete currently checked-out branch
        assert!(delete_branch(path, "unmerged-feat", true).is_err());

        checkout(path, "main").unwrap();
        // Non-forced delete rejects unmerged branch; forced delete succeeds
        assert!(delete_branch(path, "unmerged-feat", false).is_err());
        delete_branch(path, "unmerged-feat", true).unwrap();
        assert!(!branches(path).unwrap().contains(&"unmerged-feat".to_string()));
    }

    #[test]
    fn token_preview_host_extraction_and_validation_edges() {
        assert_eq!(masked_token_preview("ghp_1234567890abcdef"), "ghp_•••• (20 chars)");
        assert_eq!(masked_token_preview("short"), "•••• (5 chars)");
        assert_eq!(
            extract_host_from_url("https://user@git.company.internal:8443/team/docs.git").as_deref(),
            Some("git.company.internal")
        );
        assert_eq!(
            extract_host_from_url("ssh://git@codeberg.org/alice/repo.git").as_deref(),
            Some("codeberg.org")
        );
        let invalid = verify_token("", None, None);
        assert!(!invalid.ok);
    }

    #[test]
    fn auto_pull_on_open_fast_forwards_clean_behind_and_skips_dirty_or_diverged() {
        let bare = tempdir().unwrap();
        Command::new("git").arg("init").arg("--bare").arg(bare.path()).output().unwrap();
        let bare_url = bare.path().to_str().unwrap();

        let local1 = tempdir().unwrap();
        let p1 = local1.path().to_str().unwrap();
        init_repo_helper(local1.path());
        Command::new("git")
            .arg("-C")
            .arg(p1)
            .args(["remote", "add", "origin", bare_url])
            .output()
            .unwrap();
        fs::write(local1.path().join("README.md"), "# V1\n").unwrap();
        stage_all(p1).unwrap();
        commit(p1, "initial").unwrap();
        sync(p1).unwrap();

        let local2 = tempdir().unwrap();
        let p2 = local2.path().to_str().unwrap();
        Command::new("git").args(["clone", bare_url, p2]).output().unwrap();
        Command::new("git").arg("-C").arg(p2).args(["config", "user.email", "t2@t.com"]).output().unwrap();
        Command::new("git").arg("-C").arg(p2).args(["config", "user.name", "tester2"]).output().unwrap();
        fs::write(local2.path().join("server-added.md"), "# Added on server\n").unwrap();
        stage_all(p2).unwrap();
        commit(p2, "server adds file").unwrap();
        push(p2).unwrap();

        // 1. Clean working tree + behind remote -> auto-pulls server-added.md
        let outcome = auto_pull_on_open_with_token(p1, None, false);
        assert!(outcome.is_repo);
        assert!(outcome.has_upstream);
        assert!(outcome.fetched);
        assert!(outcome.pulled);
        assert!(outcome.behind_before >= 1);
        assert_eq!(outcome.status.as_ref().unwrap().behind, 0);
        assert!(local1.path().join("server-added.md").is_file());

        // 2. Server gets another commit while local has uncommitted edits -> skips pull
        fs::write(local2.path().join("server-added-2.md"), "# Second remote file\n").unwrap();
        stage_all(p2).unwrap();
        commit(p2, "second server add").unwrap();
        push(p2).unwrap();

        fs::write(local1.path().join("README.md"), "# Dirty local\n").unwrap();
        let dirty_outcome = auto_pull_on_open_with_token(p1, None, false);
        assert!(dirty_outcome.fetched);
        assert!(!dirty_outcome.pulled);
        assert!(dirty_outcome.dirty);
        assert_eq!(dirty_outcome.skipped_reason.as_deref(), Some("dirty_worktree"));
        assert!(dirty_outcome.status.as_ref().unwrap().behind >= 1);
        assert!(!local1.path().join("server-added-2.md").is_file());

        // 3. Clean disk, but unsaved editor edits flag set -> skips pull
        discard_all(p1).unwrap();
        let unsaved_outcome = auto_pull_on_open_with_token(p1, None, true);
        assert!(!unsaved_outcome.pulled);
        assert!(unsaved_outcome.dirty);
        assert_eq!(unsaved_outcome.skipped_reason.as_deref(), Some("dirty_worktree"));

        // 4. Local commits diverge (ahead > 0 && behind > 0) -> skips auto-pull
        fs::write(local1.path().join("local-note.md"), "# Local branch commit\n").unwrap();
        stage_all(p1).unwrap();
        commit(p1, "local diverge").unwrap();
        let diverged_outcome = auto_pull_on_open_with_token(p1, None, false);
        assert!(diverged_outcome.fetched);
        assert!(!diverged_outcome.pulled);
        assert_eq!(diverged_outcome.skipped_reason.as_deref(), Some("local_ahead"));
        let st = diverged_outcome.status.unwrap();
        assert!(st.ahead >= 1);
        assert!(st.behind >= 1);
        assert!(st.unpushed_changes.iter().any(|c| c.path == "local-note.md"));
    }

    #[test]
    fn status_tracks_unpushed_committed_changes_relative_to_upstream() {
        let bare = tempdir().unwrap();
        Command::new("git").arg("init").arg("--bare").arg(bare.path()).output().unwrap();
        let bare_url = bare.path().to_str().unwrap();

        let local = tempdir().unwrap();
        let p = local.path().to_str().unwrap();
        init_repo_helper(local.path());
        Command::new("git")
            .arg("-C")
            .arg(p)
            .args(["remote", "add", "origin", bare_url])
            .output()
            .unwrap();
        fs::write(local.path().join("README.md"), "# Base\n").unwrap();
        stage_all(p).unwrap();
        commit(p, "base").unwrap();
        sync(p).unwrap();

        // Commit local modifications without pushing
        fs::write(local.path().join("README.md"), "# Modified Locally\n").unwrap();
        fs::write(local.path().join("new-unpushed.md"), "# Unpushed\n").unwrap();
        stage_all(p).unwrap();
        commit(p, "unpushed local edits").unwrap();

        let st = status(p).unwrap();
        assert!(st.changes.is_empty());
        assert_eq!(st.ahead, 1);
        assert!(st.unpushed_changes.iter().any(|c| c.path == "README.md" && c.index_status == "M"));
        assert!(st.unpushed_changes.iter().any(|c| c.path == "new-unpushed.md" && c.index_status == "A"));

        // After push, unpushed_changes clears
        push(p).unwrap();
        let st_after = status(p).unwrap();
        assert_eq!(st_after.ahead, 0);
        assert!(st_after.unpushed_changes.is_empty());
    }
}
