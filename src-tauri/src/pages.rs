//! Native Apple Pages (`.pages`) exporter for SuperMark on macOS.
//!
//! Modern Apple Pages documents use Apple's proprietary IWA (Snappy-compressed
//! Protobuf) package format, which neither Pandoc nor `textutil` can write
//! directly. On macOS with Apple Pages installed, this module stages a clean
//! intermediate `.docx` (via Pandoc when available, or native HTML → `textutil`)
//! and asks Pages (`com.apple.iWork.Pages`) via `osascript` to save a genuine
//! `.pages` document at the requested path.

use crate::pandoc::{
    find_pandoc_executable_with_configured, run_pandoc_export_with_binary, PandocAsset,
    PandocExportResult, StagingDir,
};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

/// Locates Apple Pages.app on macOS (`None` on other platforms or when Pages is not installed).
pub fn find_pages_app() -> Option<PathBuf> {
    #[cfg(not(target_os = "macos"))]
    {
        return None;
    }

    #[cfg(target_os = "macos")]
    {
        let mut candidates = vec![
            PathBuf::from("/Applications/Pages.app"),
            PathBuf::from("/System/Applications/Pages.app"),
        ];
        if let Some(home) = dirs::home_dir() {
            candidates.push(home.join("Applications").join("Pages.app"));
        }
        for path in candidates {
            if path.is_dir() {
                return Some(path);
            }
        }
        if let Ok(out) = Command::new("mdfind")
            .arg("kMDItemCFBundleIdentifier == 'com.apple.iWork.Pages'")
            .output()
        {
            if out.status.success() {
                for line in String::from_utf8_lossy(&out.stdout).lines() {
                    let trimmed = line.trim();
                    if !trimmed.is_empty() && Path::new(trimmed).is_dir() {
                        return Some(PathBuf::from(trimmed));
                    }
                }
            }
        }
        None
    }
}

fn escape_html_text(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// Builds a standalone UTF-8 HTML document for fallback `.docx` conversion via macOS `textutil`
/// when Pandoc is not installed.
pub fn build_pages_fallback_html(title: &str, markdown: &str, staged_dir: &Path, assets: &[PandocAsset]) -> String {
    use base64::Engine as _;
    for asset in assets {
        let rel = asset.relative_path.trim().replace('\\', "/");
        if rel.is_empty() || rel.contains("..") {
            continue;
        }
        if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(asset.base64_data.trim()) {
            let target = staged_dir.join(&rel);
            if let Some(parent) = target.parent() {
                let _ = fs::create_dir_all(parent);
            }
            let _ = fs::write(target, bytes);
        }
    }

    let rendered = crate::markdown::render_markdown_native(markdown);
    let body_html = if rendered.handled {
        rendered.html
    } else {
        let mut out = String::new();
        for para in markdown.split("\n\n") {
            let trimmed = para.trim();
            if !trimmed.is_empty() {
                out.push_str("<p>");
                out.push_str(&escape_html_text(trimmed).replace('\n', "<br/>"));
                out.push_str("</p>\n");
            }
        }
        out
    };

    format!(
        r#"<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<title>{}</title>
<style>
  body {{ font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", sans-serif; font-size: 11pt; line-height: 1.6; color: #111827; }}
  h1, h2, h3, h4 {{ margin-top: 1.2em; margin-bottom: 0.4em; }}
  pre, code {{ font-family: Menlo, monospace; background: #f3f4f6; padding: 2px 4px; }}
  pre {{ padding: 8px 10px; }}
  table {{ border-collapse: collapse; width: 100%; margin: 1em 0; }}
  th, td {{ border: 1px solid #d1d5db; padding: 6px 8px; text-align: left; }}
  th {{ background: #f3f4f6; }}
  blockquote {{ border-left: 3px solid #9ca3af; padding-left: 10px; color: #4b5563; margin-left: 0; }}
</style>
</head>
<body>
{}
</body>
</html>"#,
        escape_html_text(title),
        body_html
    )
}

/// Escapes UTF-8 text into RTF with `\uN?` Unicode escapes so Korean and Latin characters survive
/// `textutil` RTF → DOCX conversion cleanly.
fn escape_rtf_unicode(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for ch in input.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '{' => out.push_str("\\{"),
            '}' => out.push_str("\\}"),
            '\n' => out.push_str("\\line "),
            '\r' => {}
            c if (c as u32) < 0x80 => out.push(c),
            c => {
                let mut buf = [0u16; 2];
                for code in c.encode_utf16(&mut buf) {
                    out.push_str(&format!("\\u{}?", *code as i16));
                }
            }
        }
    }
    out
}

/// Builds a clean RTF document from Markdown for fallback DOCX conversion via macOS `textutil`
/// when Pandoc is not installed (RTF → DOCX runs in-process without WebKit XPC helper failures).
pub fn build_pages_fallback_rtf(markdown: &str) -> String {
    let mut out = String::from(
        "{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Apple SD Gothic Neo;}{\\f1 Menlo;}}\\fs22\n",
    );
    for raw_line in markdown.replace("\r\n", "\n").replace('\r', "\n").lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            out.push_str("\\par\n");
            continue;
        }
        if trimmed.starts_with('#') {
            let level = trimmed.chars().take_while(|&c| c == '#').count();
            if (1..=6).contains(&level) && trimmed[level..].starts_with(' ') {
                let fs = match level {
                    1 => 40,
                    2 => 32,
                    3 => 26,
                    _ => 24,
                };
                out.push_str(&format!(
                    "{{\\b\\fs{} {}}}\\par\n",
                    fs,
                    escape_rtf_unicode(trimmed[level..].trim())
                ));
                continue;
            }
        }
        out.push_str(&escape_rtf_unicode(trimmed));
        out.push_str("\\par\n");
    }
    out.push('}');
    out
}

#[cfg(target_os = "macos")]
fn convert_rtf_to_docx_via_textutil(rtf_path: &Path, docx_path: &Path) -> Result<(), String> {
    let out = Command::new("/usr/bin/textutil")
        .arg("-convert")
        .arg("docx")
        .arg("-output")
        .arg(docx_path)
        .arg(rtf_path)
        .output()
        .map_err(|e| format!("Failed to invoke macOS textutil: {e}"))?;
    if !out.status.success() || !docx_path.is_file() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "macOS textutil failed converting RTF to DOCX".to_string()
        } else {
            format!("macOS textutil failed: {stderr}")
        });
    }
    Ok(())
}

/// AppleScript that opens a `.docx` file in Apple Pages and saves a genuine `.pages` document.
pub const PAGES_APPLESCRIPT: &str = r#"on run argv
  set srcPosix to item 1 of argv
  set dstPosix to item 2 of argv
  tell application id "com.apple.iWork.Pages"
    set docRef to open (POSIX file srcPosix)
    save docRef in (POSIX file dstPosix)
    close docRef saving no
  end tell
end run"#;

#[cfg(target_os = "macos")]
fn convert_docx_to_pages_with_app(docx_path: &Path, output_path: &Path) -> Result<(), String> {
    let script_path = docx_path.with_extension("scpt.applescript");
    fs::write(&script_path, PAGES_APPLESCRIPT)
        .map_err(|e| format!("Failed writing Pages conversion script: {e}"))?;

    let out = Command::new("/usr/bin/osascript")
        .arg(&script_path)
        .arg(docx_path)
        .arg(output_path)
        .output()
        .map_err(|e| format!("Failed to invoke osascript for Apple Pages: {e}"))?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let msg = if stderr.is_empty() { stdout } else { stderr };
        return Err(format!("Apple Pages conversion failed: {msg}"));
    }

    if !output_path.exists() {
        return Err("Apple Pages did not create the output .pages file".to_string());
    }
    Ok(())
}

/// Exports Markdown content into a native Apple Pages (`.pages`) document on macOS.
pub fn export_markdown_to_pages(
    configured_pandoc: &str,
    source_path: Option<&str>,
    staged_markdown: &str,
    output_path: &str,
    assets: &[PandocAsset],
) -> Result<PandocExportResult, String> {
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (configured_pandoc, source_path, staged_markdown, output_path, assets);
        return Err(
            "Apple Pages (.pages) export is only available on macOS with Apple Pages installed."
                .to_string(),
        );
    }

    #[cfg(target_os = "macos")]
    {
        if find_pages_app().is_none() {
            return Err(
                "Apple Pages app is not installed on this Mac. Install Pages from the Mac App Store to export .pages files, or export Word (.docx) instead (Pages opens .docx directly)."
                    .to_string(),
            );
        }

        let out = Path::new(output_path);
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create output directory: {e}"))?;
        }
        if out.exists() {
            if out.is_dir() {
                fs::remove_dir_all(out).map_err(|e| format!("Failed replacing .pages bundle: {e}"))?;
            } else {
                fs::remove_file(out).map_err(|e| format!("Failed replacing .pages file: {e}"))?;
            }
        }

        let tmp = StagingDir::new()?;
        let interim_docx = tmp.path().join("document.docx");
        let interim_docx_str = interim_docx.to_string_lossy().into_owned();

        if let Some(pandoc_bin) = find_pandoc_executable_with_configured(configured_pandoc) {
            run_pandoc_export_with_binary(
                &pandoc_bin,
                source_path,
                staged_markdown,
                &interim_docx_str,
                "docx",
                assets,
            )?;
        } else {
            let rtf = build_pages_fallback_rtf(staged_markdown);
            let interim_rtf = tmp.path().join("document.rtf");
            fs::write(&interim_rtf, rtf.as_bytes())
                .map_err(|e| format!("Failed writing Pages intermediate RTF: {e}"))?;
            convert_rtf_to_docx_via_textutil(&interim_rtf, &interim_docx)?;
        }

        convert_docx_to_pages_with_app(&interim_docx, out)?;

        Ok(PandocExportResult {
            output_path: output_path.to_string(),
            format: "pages".to_string(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_valid_utf8_fallback_html_with_escaped_title_and_korean_body() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let html = build_pages_fallback_html(
            "문서 <테스트> & Title",
            "# 안녕하세요\n\n**굵은** 본문과 | 표 |\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n",
            tmp.path(),
            &[],
        );
        assert!(html.contains("<meta charset=\"UTF-8\">"));
        assert!(html.contains("<title>문서 &lt;테스트&gt; &amp; Title</title>"));
        assert!(html.contains("안녕하세요"));
        assert!(html.contains("<table"));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn textutil_converts_fallback_rtf_to_real_docx_archive() {
        if !Path::new("/usr/bin/textutil").is_file() {
            return;
        }
        let tmp = tempfile::tempdir().expect("tempdir");
        let rtf = build_pages_fallback_rtf("# 한글 제목\n\n본문 텍스트와 English words.");
        let rtf_path = tmp.path().join("doc.rtf");
        let docx_path = tmp.path().join("doc.docx");
        fs::write(&rtf_path, rtf).unwrap();
        convert_rtf_to_docx_via_textutil(&rtf_path, &docx_path).expect("textutil docx");
        assert!(docx_path.is_file());
        let file = fs::File::open(&docx_path).unwrap();
        let archive = zip::ZipArchive::new(file).expect("docx zip archive");
        assert!(!archive.is_empty());
    }

    #[test]
    fn applescript_uses_safe_argv_posix_paths() {
        assert!(PAGES_APPLESCRIPT.contains("on run argv"));
        assert!(PAGES_APPLESCRIPT.contains("com.apple.iWork.Pages"));
        assert!(PAGES_APPLESCRIPT.contains("POSIX file dstPosix"));
    }

    #[test]
    fn export_pages_reports_clear_guidance_when_pages_app_unavailable() {
        if find_pages_app().is_some() {
            return;
        }
        let tmp = tempfile::tempdir().expect("tempdir");
        let out_pages = tmp.path().join("out.pages");
        let err = export_markdown_to_pages(
            "",
            None,
            "# Test",
            &out_pages.to_string_lossy(),
            &[],
        )
        .expect_err("missing Pages.app should report actionable error");
        assert!(err.contains("Apple Pages") || err.contains("Pages"));
    }
}
