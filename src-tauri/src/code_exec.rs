//! Sandboxed opt-in code chunk execution (M7.1) and `.cache/<label>` disk cache (M7.2).
//!
//! Execution requires **both** document frontmatter `execute: true` and the explicit user
//! setting `preview.enableCodeExecution = true`. Cache files are stored under `<docDir>/.cache/`
//! using strictly sanitized labels and hashed source keys so edits automatically invalidate.

use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

const MAX_OUTPUT_BYTES: usize = 256 * 1024;
const DEFAULT_TIMEOUT_SECS: u64 = 5;
const MAX_TIMEOUT_SECS: u64 = 60;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChunkCacheEntry {
    pub hash: String,
    pub kind: String,
    pub key: String,
    pub output: String,
}

/// Validates and sanitizes a `.cache/<label>` identifier so path traversal (`..`, `/`, `\`)
/// cannot escape the `.cache/` folder.
pub fn sanitize_cache_label(label: &str) -> Option<String> {
    let trimmed = label.trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." || trimmed.len() > 120 {
        return None;
    }
    if trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    {
        if trimmed.contains("..") {
            return None;
        }
        Some(trimmed.to_string())
    } else {
        None
    }
}

/// Computes a deterministic 64-bit FNV-1a hex digest over `(kind, key, content)`.
pub fn chunk_source_hash(kind: &str, key: &str, content: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for part in [kind.as_bytes(), b"\x00", key.as_bytes(), b"\x00", content.as_bytes()] {
        for &byte in part {
            hash ^= u64::from(byte);
            hash = hash.wrapping_mul(0x100000001b3);
        }
    }
    format!("{hash:016x}")
}

fn cache_file_path(doc_dir: &Path, label: &str) -> Option<PathBuf> {
    let clean = sanitize_cache_label(label)?;
    Some(doc_dir.join(".cache").join(format!("{clean}.json")))
}

/// Reads cached output from `<docDir>/.cache/<label>.json` when hash, kind, and key match.
pub fn read_chunk_cache(
    doc_dir: &Path,
    label: &str,
    kind: &str,
    key: &str,
    content: &str,
) -> Option<String> {
    let path = cache_file_path(doc_dir, label)?;
    let raw = fs::read_to_string(path).ok()?;
    let entry: ChunkCacheEntry = serde_json::from_str(&raw).ok()?;
    let expected_hash = chunk_source_hash(kind, key, content);
    if entry.hash == expected_hash && entry.kind == kind && entry.key == key {
        Some(entry.output)
    } else {
        None
    }
}

/// Writes cached output to `<docDir>/.cache/<label>.json`.
pub fn write_chunk_cache(
    doc_dir: &Path,
    label: &str,
    kind: &str,
    key: &str,
    content: &str,
    output: &str,
) -> Result<(), String> {
    let path = cache_file_path(doc_dir, label)
        .ok_or_else(|| format!("Invalid cache label: '{label}'"))?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let entry = ChunkCacheEntry {
        hash: chunk_source_hash(kind, key, content),
        kind: kind.to_string(),
        key: key.to_string(),
        output: output.to_string(),
    };
    let json = serde_json::to_string_pretty(&entry).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

fn interpreter_spec(lang: &str) -> Option<(&'static str, Vec<&'static str>)> {
    match lang.trim().to_ascii_lowercase().as_str() {
        "python" | "python3" | "py" => {
            if cfg!(windows) {
                Some(("python", vec!["-u", "-"]))
            } else {
                Some(("python3", vec!["-u", "-"]))
            }
        }
        "javascript" | "js" | "node" => Some(("node", vec!["-"])),
        "sh" => Some(("sh", vec!["-s"])),
        "bash" => Some(("bash", vec!["-s"])),
        "powershell" | "pwsh" => Some(("pwsh", vec!["-NoProfile", "-Command", "-"])),
        _ => None,
    }
}

fn read_bounded<R: Read>(mut reader: R, limit: usize) -> Vec<u8> {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 4096];
    loop {
        match reader.read(&mut chunk) {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                let remaining = limit.saturating_sub(buf.len());
                let take = n.min(remaining);
                buf.extend_from_slice(&chunk[..take]);
                if take < n {
                    break;
                }
            }
        }
    }
    buf
}

/// Executes an allowlisted code chunk via stdin with bounded timeout and output size.
pub fn execute_chunk_process(
    lang: &str,
    code: &str,
    working_dir: &Path,
    timeout_secs: u64,
) -> Result<String, String> {
    let (program, args) = interpreter_spec(lang)
        .ok_or_else(|| format!("Unsupported executable chunk language: '{lang}'"))?;
    let bounded_timeout = Duration::from_secs(
        if timeout_secs == 0 {
            DEFAULT_TIMEOUT_SECS
        } else {
            timeout_secs.min(MAX_TIMEOUT_SECS)
        },
    );

    let mut command = Command::new(program);
    command
        .args(&args)
        .current_dir(working_dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = command
        .spawn()
        .map_err(|err| format!("Failed to start '{program}': {err}"))?;

    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(code.as_bytes());
    }

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();
    let out_handle = thread::spawn(move || {
        stdout_pipe
            .map(|pipe| read_bounded(pipe, MAX_OUTPUT_BYTES))
            .unwrap_or_default()
    });
    let err_handle = thread::spawn(move || {
        stderr_pipe
            .map(|pipe| read_bounded(pipe, MAX_OUTPUT_BYTES))
            .unwrap_or_default()
    });

    let start = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {
                if start.elapsed() >= bounded_timeout {
                    let _ = child.kill();
                    let _ = child.wait();
                    let _ = out_handle.join();
                    let _ = err_handle.join();
                    return Err(format!(
                        "Chunk timed out after {}s.",
                        bounded_timeout.as_secs()
                    ));
                }
                thread::sleep(Duration::from_millis(20));
            }
            Err(err) => {
                let _ = out_handle.join();
                let _ = err_handle.join();
                return Err(format!("Failed while waiting for '{program}': {err}"));
            }
        }
    };

    let stdout_bytes = out_handle.join().unwrap_or_default();
    let stderr_bytes = err_handle.join().unwrap_or_default();
    let stdout = String::from_utf8_lossy(&stdout_bytes).trim_end_matches(&['\r', '\n'][..]).to_string();
    let stderr = String::from_utf8_lossy(&stderr_bytes).trim_end_matches(&['\r', '\n'][..]).to_string();

    if !status.success() {
        let detail = if stderr.is_empty() {
            stdout
        } else if stdout.is_empty() {
            stderr
        } else {
            format!("{stdout}\n{stderr}")
        };
        return Err(if detail.is_empty() {
            format!("Chunk exited with status {}", status.code().unwrap_or(-1))
        } else {
            detail
        });
    }

    if stderr.is_empty() {
        Ok(stdout)
    } else if stdout.is_empty() {
        Ok(stderr)
    } else {
        Ok(format!("{stdout}\n[stderr]\n{stderr}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_cache_label_rejects_traversal_and_accepts_safe_labels() {
        assert_eq!(sanitize_cache_label("fig-1_chart.v2"), Some("fig-1_chart.v2".into()));
        assert_eq!(sanitize_cache_label("../secret"), None);
        assert_eq!(sanitize_cache_label("foo/bar"), None);
        assert_eq!(sanitize_cache_label("foo\\bar"), None);
        assert_eq!(sanitize_cache_label(".."), None);
        assert_eq!(sanitize_cache_label("."), None);
        assert_eq!(sanitize_cache_label(""), None);
    }

    #[test]
    fn chunk_cache_hits_on_matching_source_and_invalidates_on_edit() {
        let tmp = tempfile::tempdir().expect("tempdir");
        write_chunk_cache(tmp.path(), "summary", "chunk", "python", "print(42)", "42")
            .expect("write cache");

        assert_eq!(
            read_chunk_cache(tmp.path(), "summary", "chunk", "python", "print(42)"),
            Some("42".to_string())
        );
        assert_eq!(
            read_chunk_cache(tmp.path(), "summary", "chunk", "python", "print(99)"),
            None
        );
        assert!(tmp.path().join(".cache").join("summary.json").is_file());
    }

    #[cfg(unix)]
    #[test]
    fn execute_chunk_process_runs_shell_and_enforces_timeout() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let output = execute_chunk_process("sh", "echo hello-supermark", tmp.path(), 5)
            .expect("sh execution");
        assert_eq!(output, "hello-supermark");

        let timed_out = execute_chunk_process("sh", "sleep 3", tmp.path(), 1)
            .expect_err("expected timeout");
        assert!(timed_out.contains("timed out"));
    }

    #[test]
    fn execute_chunk_process_rejects_unknown_languages() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let err = execute_chunk_process("unknownlang", "x", tmp.path(), 5)
            .expect_err("unsupported language");
        assert!(err.contains("Unsupported executable chunk language"));
    }
}
