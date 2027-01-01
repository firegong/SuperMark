//! One-click Pandoc export with binary auto-detection and pre-rendered diagram assets (`M9.2`).

use crate::diagrams;
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

pub(crate) struct StagingDir(PathBuf);

impl StagingDir {
    pub(crate) fn new() -> Result<Self, String> {
        static COUNTER: AtomicU64 = AtomicU64::new(1);
        let id = COUNTER.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!("supermark_pandoc_{}_{}", std::process::id(), id));
        fs::create_dir_all(&path).map_err(|e| format!("Failed to create staging dir: {e}"))?;
        Ok(Self(path))
    }

    pub(crate) fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for StagingDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

const PANDOC_TIMEOUT: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PandocStatus {
    pub available: bool,
    pub command: String,
    pub version: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PandocAsset {
    pub relative_path: String,
    pub base64_data: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PandocExportResult {
    pub output_path: String,
    pub format: String,
}

pub fn find_pandoc_executable() -> Option<PathBuf> {
    find_pandoc_executable_with_configured("")
}

pub fn find_pandoc_executable_with_configured(configured: &str) -> Option<PathBuf> {
    let trimmed = configured.trim();
    if !trimmed.is_empty() && !trimmed.eq_ignore_ascii_case("pandoc") {
        let words = diagrams::split_command(trimmed);
        if let Some(first) = words.first() {
            return diagrams::find_executable(first);
        }
        return None;
    }

    if let Some(found) = diagrams::find_executable("pandoc") {
        return Some(found);
    }

    let mut candidates: Vec<PathBuf> = Vec::new();
    if cfg!(target_os = "macos") {
        candidates.push(PathBuf::from("/opt/homebrew/bin/pandoc"));
        candidates.push(PathBuf::from("/usr/local/bin/pandoc"));
        candidates.push(PathBuf::from("/opt/local/bin/pandoc"));
    } else if cfg!(windows) {
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            candidates.push(PathBuf::from(local).join("Pandoc").join("pandoc.exe"));
        }
        if let Some(pf) = std::env::var_os("ProgramFiles") {
            candidates.push(PathBuf::from(pf).join("Pandoc").join("pandoc.exe"));
        }
        if let Ok(profile) = std::env::var("USERPROFILE") {
            candidates.push(
                PathBuf::from(profile)
                    .join("scoop")
                    .join("shims")
                    .join("pandoc.exe"),
            );
        }
    } else {
        candidates.push(PathBuf::from("/usr/bin/pandoc"));
        candidates.push(PathBuf::from("/usr/local/bin/pandoc"));
    }

    candidates.into_iter().find(|p| p.is_file())
}

pub fn pandoc_status() -> PandocStatus {
    pandoc_status_with_command("")
}

pub fn pandoc_status_with_command(configured_command: &str) -> PandocStatus {
    let trimmed = configured_command.trim();
    let Some(exe) = find_pandoc_executable_with_configured(trimmed) else {
        let missing_msg = if !trimmed.is_empty() && !trimmed.eq_ignore_ascii_case("pandoc") {
            format!(
                "Configured Pandoc executable was not found: {trimmed}. Update or select the Pandoc path in Settings → General → External Applications."
            )
        } else {
            "Pandoc was not found on PATH or standard install folders. Install Pandoc (https://pandoc.org) or set its path in Settings → General → External Applications."
                .to_string()
        };
        return PandocStatus {
            available: false,
            command: if trimmed.is_empty() {
                "pandoc".to_string()
            } else {
                trimmed.to_string()
            },
            version: None,
            error: Some(missing_msg),
        };
    };

    match diagrams::run_with_timeout(&exe, &["--version".to_string()], b"", Duration::from_secs(5)) {
        Ok(out) => {
            let ver = String::from_utf8_lossy(&out)
                .lines()
                .map(str::trim)
                .find(|l| !l.is_empty())
                .map(|l| l.chars().take(120).collect());
            PandocStatus {
                available: true,
                command: exe.to_string_lossy().into_owned(),
                version: ver,
                error: None,
            }
        }
        Err(err) => PandocStatus {
            available: false,
            command: exe.to_string_lossy().into_owned(),
            version: None,
            error: Some(err.to_bridge_string()),
        },
    }
}

fn is_safe_relative_asset(rel: &str) -> Option<PathBuf> {
    let path = Path::new(rel);
    if path.is_absolute() {
        return None;
    }
    let mut clean = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::Normal(part) => clean.push(part),
            _ => return None,
        }
    }
    (!clean.as_os_str().is_empty()).then_some(clean)
}

pub fn build_pandoc_export_args(
    input_path: &Path,
    output_path: &Path,
    format: &str,
    resource_dirs: &[PathBuf],
    bibliography_files: &[PathBuf],
) -> Vec<String> {
    let mut args = vec![
        input_path.to_string_lossy().into_owned(),
        "--from".to_string(),
        "markdown+tex_math_dollars+pipe_tables+strikeout+task_lists+fenced_divs".to_string(),
        "--standalone".to_string(),
    ];

    let fmt_lower = format.to_ascii_lowercase();
    let target_format = match fmt_lower.as_str() {
        "html" | "standalone-html" => "html5",
        "docx" => "docx",
        "epub" => "epub",
        "hwpx" => "hwpx",
        "pages" => "docx",
        other => other,
    };
    args.push("--to".to_string());
    args.push(target_format.to_string());

    if target_format == "html5" {
        args.push("--embed-resources".to_string());
    }

    if !bibliography_files.is_empty() {
        args.push("--citeproc".to_string());
        for bib in bibliography_files {
            args.push("--bibliography".to_string());
            args.push(bib.to_string_lossy().into_owned());
        }
    }

    if !resource_dirs.is_empty() {
        if let Ok(joined) = std::env::join_paths(resource_dirs) {
            args.push("--resource-path".to_string());
            args.push(joined.to_string_lossy().into_owned());
        }
    }

    args.push("-o".to_string());
    args.push(output_path.to_string_lossy().into_owned());
    args
}

pub fn run_pandoc_export(
    source_path: Option<&str>,
    staged_markdown: &str,
    output_path: &str,
    format: &str,
    assets: &[PandocAsset],
) -> Result<PandocExportResult, String> {
    run_pandoc_export_with_configured(
        "",
        source_path,
        staged_markdown,
        output_path,
        format,
        assets,
    )
}

pub fn run_pandoc_export_with_configured(
    configured_command: &str,
    source_path: Option<&str>,
    staged_markdown: &str,
    output_path: &str,
    format: &str,
    assets: &[PandocAsset],
) -> Result<PandocExportResult, String> {
    if format.eq_ignore_ascii_case("hwpx") {
        return crate::hwpx::export_markdown_to_hwpx(source_path, staged_markdown, output_path, assets);
    }
    if format.eq_ignore_ascii_case("pages") {
        return crate::pages::export_markdown_to_pages(
            configured_command,
            source_path,
            staged_markdown,
            output_path,
            assets,
        );
    }

    let exe = find_pandoc_executable_with_configured(configured_command).ok_or_else(|| {
        if configured_command.trim().is_empty() {
            "Pandoc was not found. Install Pandoc (https://pandoc.org) or configure its executable path in Settings → General → External Applications."
                .to_string()
        } else {
            format!(
                "Configured Pandoc executable was not found: {}. Update it in Settings → General → External Applications.",
                configured_command.trim()
            )
        }
    })?;
    run_pandoc_export_with_binary(
        &exe,
        source_path,
        staged_markdown,
        output_path,
        format,
        assets,
    )
}

pub fn run_pandoc_export_with_binary(
    pandoc_bin: &Path,
    source_path: Option<&str>,
    staged_markdown: &str,
    output_path: &str,
    format: &str,
    assets: &[PandocAsset],
) -> Result<PandocExportResult, String> {
    let stage = StagingDir::new()?;
    let input_md = stage.path().join("document.md");
    fs::write(&input_md, staged_markdown)
        .map_err(|e| format!("Failed to write staged markdown: {e}"))?;

    for asset in assets {
        let Some(rel) = is_safe_relative_asset(&asset.relative_path) else {
            continue;
        };
        let target = stage.path().join(rel);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create staged asset folder: {e}"))?;
        }
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(asset.base64_data.trim())
            .map_err(|e| format!("Invalid staged asset '{}': {e}", asset.relative_path))?;
        fs::write(&target, decoded)
            .map_err(|e| format!("Failed to write staged asset '{}': {e}", asset.relative_path))?;
    }

    let mut resource_dirs = vec![stage.path().to_path_buf()];
    if let Some(src) = source_path.filter(|s| !s.trim().is_empty()) {
        if let Some(parent) = Path::new(src).parent() {
            resource_dirs.push(parent.to_path_buf());
        }
    }

    let bibliography_files: Vec<PathBuf> = if crate::citations::markdown_has_citations(staged_markdown) {
        let doc_parent_str = source_path
            .filter(|s| !s.trim().is_empty())
            .and_then(|s| Path::new(s).parent())
            .map(|p| p.to_string_lossy().into_owned());
        crate::citations::workspace_citations(doc_parent_str.as_deref(), source_path)
            .bibliography_files
            .into_iter()
            .map(PathBuf::from)
            .collect()
    } else {
        Vec::new()
    };

    let out_path = Path::new(output_path);
    if let Some(parent) = out_path.parent() {
        let _ = fs::create_dir_all(parent);
    }

    let args = build_pandoc_export_args(&input_md, out_path, format, &resource_dirs, &bibliography_files);

    let mut cmd = Command::new(pandoc_bin);
    cmd.args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start Pandoc ({}): {e}", pandoc_bin.display()))?;

    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if started.elapsed() > PANDOC_TIMEOUT => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Pandoc export timed out after 60 seconds.".to_string());
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(20)),
            Err(e) => return Err(format!("Failed while waiting for Pandoc: {e}")),
        }
    }

    let output = child
        .wait_with_output()
        .map_err(|e| format!("Failed reading Pandoc output: {e}"))?;

    if !output.status.success() {
        let err_text = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let out_text = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let detail = if !err_text.is_empty() { err_text } else { out_text };
        return Err(if detail.is_empty() {
            format!("Pandoc exited with {}", output.status)
        } else {
            detail.chars().take(600).collect()
        });
    }

    Ok(PandocExportResult {
        output_path: output_path.to_string(),
        format: format.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_pandoc_args_for_docx_epub_hwpx_and_html() {
        let input = Path::new("/tmp/doc/document.md");
        let dirs = vec![PathBuf::from("/tmp/doc"), PathBuf::from("/workspace")];
        let bibs = vec![PathBuf::from("/tmp/doc/refs.bib")];

        let docx = build_pandoc_export_args(input, Path::new("/tmp/out.docx"), "docx", &dirs, &[]);
        assert!(docx.contains(&"--standalone".to_string()));
        assert!(docx.contains(&"docx".to_string()));
        assert!(!docx.contains(&"--embed-resources".to_string()));
        assert!(!docx.contains(&"--citeproc".to_string()));

        let cited_docx = build_pandoc_export_args(input, Path::new("/tmp/out.docx"), "docx", &dirs, &bibs);
        assert!(cited_docx.contains(&"--citeproc".to_string()));
        assert!(cited_docx.contains(&"--bibliography".to_string()));

        let html = build_pandoc_export_args(input, Path::new("/tmp/out.html"), "html", &dirs, &[]);
        assert!(html.contains(&"html5".to_string()));
        assert!(html.contains(&"--embed-resources".to_string()));

        let hwpx = build_pandoc_export_args(input, Path::new("/tmp/out.hwpx"), "hwpx", &dirs, &[]);
        assert!(hwpx.contains(&"hwpx".to_string()));
    }

    #[cfg(unix)]
    #[test]
    fn stages_assets_and_invokes_pandoc_binary() {
        use std::os::unix::fs::PermissionsExt;

        let tmp = tempfile::tempdir().expect("tempdir");
        let fake_pandoc = tmp.path().join("pandoc");
        fs::write(
            &fake_pandoc,
            "#!/bin/sh\nout=\"\"\nin=\"\"\nfor arg in \"$@\"; do\n  case \"$prev\" in\n    -o) out=\"$arg\" ;;\n  esac\n  prev=\"$arg\"\ndone\nin=\"$1\"\ncp \"$in\" \"$out\"\n",
        )
        .expect("write fake pandoc");
        fs::set_permissions(&fake_pandoc, fs::Permissions::from_mode(0o755)).expect("chmod");

        let out_file = tmp.path().join("exported.docx");
        let png_b64 = base64::engine::general_purpose::STANDARD.encode(b"fake-png-bytes");
        let result = run_pandoc_export_with_binary(
            &fake_pandoc,
            None,
            "# Title\n\n![](__supermark_assets__/diagram-1.png)\n",
            &out_file.to_string_lossy(),
            "docx",
            &[PandocAsset {
                relative_path: "__supermark_assets__/diagram-1.png".to_string(),
                base64_data: png_b64,
            }],
        )
        .expect("export");

        assert_eq!(result.format, "docx");
        let written = fs::read_to_string(&out_file).expect("read out");
        assert!(written.contains("__supermark_assets__/diagram-1.png"));
    }

    #[cfg(unix)]
    #[test]
    fn configured_pandoc_path_is_preferred_and_missing_custom_path_is_reported() {
        use std::os::unix::fs::PermissionsExt;

        let tmp = tempfile::tempdir().expect("tempdir");
        let fake_pandoc = tmp.path().join("pandoc-custom");
        fs::write(&fake_pandoc, "#!/bin/sh\necho 'pandoc 3.9.9'\n").expect("write fake pandoc");
        fs::set_permissions(&fake_pandoc, fs::Permissions::from_mode(0o755)).expect("chmod");

        let custom_str = fake_pandoc.to_string_lossy().into_owned();
        let found = find_pandoc_executable_with_configured(&custom_str).expect("resolve custom pandoc");
        assert_eq!(found, fake_pandoc);

        let status = pandoc_status_with_command(&custom_str);
        assert!(status.available);
        assert_eq!(status.command, custom_str);
        assert_eq!(status.version.as_deref(), Some("pandoc 3.9.9"));

        let missing = pandoc_status_with_command("/nonexistent/supermark-test-pandoc-missing");
        assert!(!missing.available);
        assert!(missing
            .error
            .as_deref()
            .is_some_and(|e| e.contains("Configured Pandoc executable was not found")));
    }
}
