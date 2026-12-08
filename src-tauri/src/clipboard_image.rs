//! Clipboard image saving for editor paste (VS Code Markdown `copyFiles.destination` style).
//!
//! Saves pasted images to a configured folder (default `assets` next to the document) and returns
//! the Markdown-ready relative path (`assets/image.png`) so the editor can insert `![alt](path)`.

use base64::Engine as _;
use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PastedImageResult {
    pub saved: bool,
    pub markdown_path: String,
    pub full_path: String,
    pub reason: Option<String>,
}

fn clean_path(path: &Path) -> PathBuf {
    let mut parts: Vec<Component<'_>> = Vec::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                if matches!(parts.last(), Some(Component::Normal(_))) {
                    parts.pop();
                } else if !matches!(parts.last(), Some(Component::RootDir | Component::Prefix(_))) {
                    parts.push(comp);
                }
            }
            _ => parts.push(comp),
        }
    }
    let mut out = PathBuf::new();
    for comp in parts {
        out.push(comp.as_os_str());
    }
    out
}

fn document_base_dir(document_path: &Path) -> PathBuf {
    if crate::document::textbundle::is_textbundle_path(document_path) {
        return document_path.to_path_buf();
    }
    document_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."))
}

fn expand_destination_template(document_path: &Path, doc_dir: &Path, template: &str) -> String {
    let trimmed = template.trim();
    let effective = if trimmed.is_empty() { "assets" } else { trimmed };

    let file_name = document_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    let base_name = document_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    let ext_name = document_path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    let dir_name = doc_dir
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    let workspace_folder = doc_dir.to_string_lossy();

    effective
        .replace("${documentBaseName}", base_name)
        .replace("${documentFileName}", file_name)
        .replace("${documentExtName}", ext_name)
        .replace("${documentDirName}", dir_name)
        .replace("${documentWorkspaceFolder}", &workspace_folder)
}

/// Resolves `(doc_dir, destination_dir)` from `document_path` and a VS Code-style destination template.
pub fn resolve_destination_dir(
    document_path: Option<&Path>,
    template: &str,
) -> Result<(PathBuf, PathBuf), String> {
    let raw_template = template.trim();
    let effective_template = if raw_template.is_empty() {
        "assets"
    } else {
        raw_template
    };

    let Some(doc_path) = document_path.filter(|p| !p.as_os_str().is_empty()) else {
        let candidate = Path::new(effective_template);
        if candidate.is_absolute() {
            let clean_dest = clean_path(candidate);
            return Ok((clean_dest.clone(), clean_dest));
        }
        return Err("unsaved".to_string());
    };

    let doc_dir = clean_path(&document_base_dir(doc_path));
    let expanded = expand_destination_template(doc_path, &doc_dir, effective_template);
    let expanded_normalized = expanded.replace('\\', "/");
    let dest_candidate = Path::new(&expanded_normalized);
    let dest_dir = if dest_candidate.is_absolute() {
        clean_path(dest_candidate)
    } else {
        clean_path(&doc_dir.join(dest_candidate))
    };

    Ok((doc_dir, dest_dir))
}

/// Encodes raw RGBA8 pixel bytes into a PNG byte buffer.
pub fn encode_rgba_to_png(width: u32, height: u32, rgba: &[u8]) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
        writer.write_image_data(rgba).map_err(|e| e.to_string())?;
    }
    Ok(out)
}

fn sanitize_stem(stem_hint: Option<&str>) -> String {
    let raw = stem_hint.unwrap_or("").trim();
    let raw_stem = Path::new(raw)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(raw);
    let cleaned: String = raw_stem
        .chars()
        .map(|ch| match ch {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\0' => '-',
            _ if ch.is_control() => '-',
            _ => ch,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        "image".to_string()
    } else {
        trimmed.to_string()
    }
}

fn sanitize_extension(ext: Option<&str>) -> &'static str {
    match ext.unwrap_or("png").trim().trim_start_matches('.').to_ascii_lowercase().as_str() {
        "png" => "png",
        "jpg" | "jpeg" => "jpg",
        "gif" => "gif",
        "webp" => "webp",
        "bmp" => "bmp",
        "svg" => "svg",
        _ => "png",
    }
}

/// Picks a non-colliding file path in `dest_dir`: `image.png`, `image-1.png`, ...
pub fn unique_image_path(dest_dir: &Path, stem_hint: Option<&str>, ext: &str) -> PathBuf {
    let stem = sanitize_stem(stem_hint);
    let initial = dest_dir.join(format!("{stem}.{ext}"));
    if !initial.exists() {
        return initial;
    }

    for idx in 1..10_000 {
        let candidate = dest_dir.join(format!("{stem}-{idx}.{ext}"));
        if !candidate.exists() {
            return candidate;
        }
    }
    dest_dir.join(format!("{stem}-copy.{ext}"))
}

fn relative_path_between(from_dir: &Path, to_file: &Path) -> PathBuf {
    let from = clean_path(from_dir);
    let to = clean_path(to_file);
    let from_comps: Vec<Component<'_>> = from.components().collect();
    let to_comps: Vec<Component<'_>> = to.components().collect();

    // Incompatible prefixes (e.g. different Windows drive letters) must stay absolute.
    if matches!(
        (from_comps.first(), to_comps.first()),
        (Some(Component::Prefix(a)), Some(Component::Prefix(b))) if a != b
    ) {
        return to;
    }

    let mut common = 0;
    while common < from_comps.len()
        && common < to_comps.len()
        && from_comps[common] == to_comps[common]
    {
        common += 1;
    }

    let mut rel = PathBuf::new();
    for _ in common..from_comps.len() {
        rel.push("..");
    }
    for comp in &to_comps[common..] {
        rel.push(comp.as_os_str());
    }
    if rel.as_os_str().is_empty() {
        to_file
            .file_name()
            .map(PathBuf::from)
            .unwrap_or_else(|| to)
    } else {
        rel
    }
}

/// Computes a POSIX relative path safe for Markdown `![alt](path)` links.
pub fn markdown_relative_path(doc_dir: &Path, target_file: &Path) -> String {
    let rel = relative_path_between(doc_dir, target_file);
    rel.to_string_lossy()
        .replace('\\', "/")
        .replace(' ', "%20")
        .replace('(', "%28")
        .replace(')', "%29")
}

/// Saves image bytes (from WebView clipboard or OS clipboard RGBA) to `destination` and returns
/// the Markdown link path.
pub fn save_pasted_image_with_payload(
    document_path: Option<&Path>,
    destination: &str,
    image_bytes: Option<(Vec<u8>, &'static str, Option<String>)>,
) -> Result<PastedImageResult, String> {
    let (bytes, ext, stem_hint) = match image_bytes {
        Some(payload) => payload,
        None => {
            let Ok(mut clipboard) = arboard::Clipboard::new() else {
                return Ok(PastedImageResult {
                    saved: false,
                    markdown_path: String::new(),
                    full_path: String::new(),
                    reason: Some("no-image".to_string()),
                });
            };
            let Ok(image) = clipboard.get_image() else {
                return Ok(PastedImageResult {
                    saved: false,
                    markdown_path: String::new(),
                    full_path: String::new(),
                    reason: Some("no-image".to_string()),
                });
            };
            let png_bytes = encode_rgba_to_png(
                image.width as u32,
                image.height as u32,
                image.bytes.as_ref(),
            )?;
            (png_bytes, "png", None)
        }
    };

    let (doc_dir, dest_dir) = match resolve_destination_dir(document_path, destination) {
        Ok(paths) => paths,
        Err(reason) if reason == "unsaved" => {
            return Ok(PastedImageResult {
                saved: false,
                markdown_path: String::new(),
                full_path: String::new(),
                reason: Some("unsaved".to_string()),
            });
        }
        Err(other) => return Err(other),
    };

    fs::create_dir_all(&dest_dir).map_err(|e| format!("Failed to create image folder: {e}"))?;
    let target_file = unique_image_path(&dest_dir, stem_hint.as_deref(), ext);
    fs::write(&target_file, &bytes).map_err(|e| format!("Failed to save pasted image: {e}"))?;

    Ok(PastedImageResult {
        saved: true,
        markdown_path: markdown_relative_path(&doc_dir, &target_file),
        full_path: target_file.to_string_lossy().to_string(),
        reason: None,
    })
}

pub fn decode_base64_payload(
    image_base64: Option<String>,
    extension: Option<String>,
    file_name_hint: Option<String>,
) -> Result<Option<(Vec<u8>, &'static str, Option<String>)>, String> {
    let Some(b64) = image_base64 else {
        return Ok(None);
    };
    let clean = b64.trim();
    let payload = clean
        .split_once(',')
        .map(|(_, data)| data)
        .unwrap_or(clean);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(payload)
        .map_err(|e| format!("Invalid clipboard image data: {e}"))?;
    let ext = sanitize_extension(extension.as_deref());
    Ok(Some((bytes, ext, file_name_hint)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_default_assets_and_vscode_tokens() {
        let doc = Path::new("/tmp/notes/guide.md");
        let (doc_dir, assets_dir) = resolve_destination_dir(Some(doc), "").expect("default assets");
        assert_eq!(doc_dir, Path::new("/tmp/notes"));
        assert_eq!(assets_dir, Path::new("/tmp/notes/assets"));

        let (_, token_dir) =
            resolve_destination_dir(Some(doc), "images/${documentBaseName}/").expect("tokens");
        assert_eq!(token_dir, Path::new("/tmp/notes/images/guide"));

        let (_, same_dir) = resolve_destination_dir(Some(doc), ".").expect("same dir");
        assert_eq!(same_dir, Path::new("/tmp/notes"));
    }

    #[test]
    fn saves_pasted_image_with_unique_names_and_markdown_relative_path() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let doc_path = tmp.path().join("My Doc.md");
        fs::write(&doc_path, "# Hello\n").expect("write doc");

        let png = encode_rgba_to_png(2, 2, &[255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255])
            .expect("encode png");

        let first = save_pasted_image_with_payload(
            Some(&doc_path),
            "assets/${documentBaseName}",
            Some((png.clone(), "png", None)),
        )
        .expect("save first");
        assert!(first.saved);
        assert_eq!(first.markdown_path, "assets/My%20Doc/image.png");
        assert!(Path::new(&first.full_path).is_file());

        let second = save_pasted_image_with_payload(
            Some(&doc_path),
            "assets/${documentBaseName}",
            Some((png, "png", None)),
        )
        .expect("save second");
        assert!(second.saved);
        assert_eq!(second.markdown_path, "assets/My%20Doc/image-1.png");
        assert!(Path::new(&second.full_path).is_file());
    }

    #[test]
    fn unsaved_document_reports_unsaved_when_image_payload_is_provided() {
        let res = save_pasted_image_with_payload(
            None,
            "assets",
            Some((vec![1, 2, 3], "png", None)),
        )
        .expect("unsaved result");
        assert!(!res.saved);
        assert_eq!(res.reason.as_deref(), Some("unsaved"));
    }

    #[test]
    fn textbundle_uses_bundle_root_for_assets() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let bundle = tmp.path().join("Spec.textbundle");
        fs::create_dir_all(&bundle).expect("mkdir bundle");

        let png = encode_rgba_to_png(1, 1, &[0, 0, 0, 255]).expect("encode png");
        let res = save_pasted_image_with_payload(
            Some(&bundle),
            "assets",
            Some((png, "png", Some("diagram.png".to_string()))),
        )
        .expect("save textbundle image");
        assert!(res.saved);
        assert_eq!(res.markdown_path, "assets/diagram.png");
        assert_eq!(PathBuf::from(&res.full_path), bundle.join("assets").join("diagram.png"));
    }
}
