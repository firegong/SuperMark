use base64::Engine;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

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
    pub is_repo: bool,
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
pub struct GitStashEntry {
    pub index: usize,
    pub reference: String,
    pub message: String,
}

fn git_command(folder: &str) -> Command {
    let mut cmd = Command::new("git");
    cmd.arg("-C").arg(folder);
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
            is_repo: false,
        });
    }
    let out = run_git(folder, &["status", "--porcelain=v2", "--branch", "--", "."])?;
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

    Ok(GitStatus {
        branch,
        upstream,
        ahead,
        behind,
        changes,
        is_repo: true,
    })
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

pub fn create_branch(folder: &str, name: &str, switch_to: bool) -> Result<(), String> {
    let clean = name.trim();
    if clean.is_empty() || clean.contains(char::is_whitespace) {
        return Err("Invalid branch name.".to_string());
    }
    if switch_to {
        run_git(folder, &["checkout", "-b", clean])?;
    } else {
        run_git(folder, &["branch", clean])?;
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

pub fn fetch(folder: &str) -> Result<String, String> {
    run_git(folder, &["fetch", "--prune"])
}

pub fn pull(folder: &str) -> Result<String, String> {
    run_git(folder, &["pull"])
}

pub fn push(folder: &str) -> Result<String, String> {
    match run_git(folder, &["push"]) {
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
                return run_git(folder, &["push", "-u", "origin", &branch]);
            }
            Err(err)
        }
    }
}

pub fn sync(folder: &str) -> Result<String, String> {
    let st = status(folder)?;
    let mut notes = Vec::new();
    if st.upstream.is_some() {
        let pulled = run_git(folder, &["pull", "--rebase"])?;
        if !pulled.trim().is_empty() {
            notes.push(pulled.trim().to_string());
        }
    }
    let pushed = push(folder)?;
    if !pushed.trim().is_empty() {
        notes.push(pushed.trim().to_string());
    }
    Ok(notes.join("\n"))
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

pub fn commit_diff(folder: &str, hash: &str) -> Result<String, String> {
    let clean = hash.trim();
    if clean.is_empty() || !clean.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err("Invalid commit hash.".to_string());
    }
    run_git(folder, &["show", "--stat", "-p", clean])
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
        let mut cmd = Command::new("git");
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

        let show = commit_diff(path, &history[0].hash).unwrap();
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

        create_branch(path, "feature", true).unwrap();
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
}
