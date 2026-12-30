//! Manuscript Compile & Multi-Format Publishing backend (`DES-005`, `M11.2`–`M11.4`).

pub mod epub;

use crate::pandoc::{self, PandocAsset};
use base64::Engine as _;
use rfd::AsyncFileDialog;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

static COMPILE_UUID_SEQ: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileConfigLoadResponse {
    pub config: Option<Value>,
    pub default_identifier: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileConfigSaveResponse {
    pub ok: bool,
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileReadSourcesResponse {
    pub files: HashMap<String, String>,
    pub missing: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetBytesEntry {
    pub mime: String,
    pub base64: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileReadAssetsResponse {
    pub assets: HashMap<String, AssetBytesEntry>,
    pub missing: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompilePackageResponse {
    pub ok: bool,
    pub output_path: Option<String>,
    pub byte_size: Option<u64>,
    pub warnings: Vec<String>,
    pub cancelled: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfPageOptions {
    #[serde(default = "default_page_size")]
    pub page_size: String,
    #[serde(default = "default_orientation")]
    pub orientation: String,
    #[serde(default)]
    pub running_header: String,
    #[serde(default)]
    pub running_footer: String,
    #[serde(default = "default_align")]
    pub header_align: String,
    #[serde(default = "default_align")]
    pub footer_align: String,
    #[serde(default = "default_true")]
    pub skip_header_footer_on_first_page: bool,
    #[serde(default)]
    pub watermark_text: String,
    #[serde(default = "default_opacity")]
    pub watermark_opacity: f64,
    #[serde(default)]
    pub book_title: String,
    #[serde(default)]
    pub date: String,
}

fn default_page_size() -> String {
    "A5".to_string()
}

fn default_orientation() -> String {
    "portrait".to_string()
}

fn default_align() -> String {
    "center".to_string()
}

fn default_true() -> bool {
    true
}

fn default_opacity() -> f64 {
    0.14
}

fn generate_default_identifier() -> String {
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let seq = COMPILE_UUID_SEQ.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id() as u128;
    let hash_seed = ts ^ (pid << 32) ^ (seq as u128);
    let bytes = hash_seed.to_be_bytes();
    format!(
        "urn:uuid:{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-4{:01x}{:02x}-8{:01x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        bytes[0], bytes[1], bytes[2], bytes[3],
        bytes[4], bytes[5],
        bytes[6] & 0x0f, bytes[7],
        bytes[8] & 0x0f, bytes[9],
        bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15]
    )
}

pub fn normalize_rel_posix(raw: &str) -> String {
    raw.replace('\\', "/")
        .trim_start_matches("./")
        .trim_start_matches('/')
        .to_string()
}

pub fn resolve_workspace_child(root: &Path, rel_path: &str) -> Option<PathBuf> {
    if rel_path.trim().is_empty() {
        return None;
    }
    let norm = rel_path.replace('\\', "/");
    let p = Path::new(&norm);
    if p.is_absolute() {
        return None;
    }
    let mut clean = PathBuf::new();
    for comp in p.components() {
        match comp {
            Component::Normal(part) => clean.push(part),
            Component::CurDir => {}
            _ => return None,
        }
    }
    if clean.as_os_str().is_empty() {
        return None;
    }
    Some(root.join(clean))
}

fn mime_for_path(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        Some("svg") => "image/svg+xml",
        Some("bmp") => "image/bmp",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        Some("ttf") => "font/ttf",
        _ => "image/png",
    }
}

fn manifest_path(folder: &str) -> PathBuf {
    Path::new(folder).join(".supermark").join("compile.json")
}

#[tauri::command]
pub async fn compile_config_load(folder: String) -> Result<CompileConfigLoadResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = manifest_path(&folder);
        let default_identifier = generate_default_identifier();
        if !path.is_file() {
            return Ok(CompileConfigLoadResponse {
                config: None,
                default_identifier,
            });
        }
        let raw = fs::read_to_string(&path).map_err(|e| e.to_string())?;
        let parsed: Value = serde_json::from_str(&raw)
            .map_err(|e| format!("Invalid .supermark/compile.json: {e}"))?;
        Ok(CompileConfigLoadResponse {
            config: Some(parsed),
            default_identifier,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn compile_config_save(
    folder: String,
    config: Value,
) -> Result<CompileConfigSaveResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = manifest_path(&folder);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let serialized = serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?;
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, serialized.as_bytes()).map_err(|e| e.to_string())?;
        fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
        Ok(CompileConfigSaveResponse {
            ok: true,
            path: path.to_string_lossy().into_owned(),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn compile_read_sources(
    folder: String,
    paths: Vec<String>,
) -> Result<CompileReadSourcesResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = Path::new(&folder);
        let mut files = HashMap::new();
        let mut missing = Vec::new();
        for raw in paths {
            let norm = normalize_rel_posix(&raw);
            let Some(full) = resolve_workspace_child(root, &norm) else {
                missing.push(raw);
                continue;
            };
            match fs::read(&full) {
                Ok(bytes) => {
                    let (_, _, decoded) = crate::document::decode_bytes(&bytes);
                    files.insert(norm, decoded);
                }
                Err(_) => missing.push(raw),
            }
        }
        Ok(CompileReadSourcesResponse { files, missing })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn compile_read_asset_bytes(
    folder: String,
    paths: Vec<String>,
) -> Result<CompileReadAssetsResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = Path::new(&folder);
        let mut assets = HashMap::new();
        let mut missing = Vec::new();
        for raw in paths {
            let norm = normalize_rel_posix(&raw);
            let Some(full) = resolve_workspace_child(root, &norm) else {
                missing.push(raw);
                continue;
            };
            match fs::read(&full) {
                Ok(bytes) => {
                    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
                    assets.insert(
                        norm,
                        AssetBytesEntry {
                            mime: mime_for_path(&full).to_string(),
                            base64: b64,
                        },
                    );
                }
                Err(_) => missing.push(raw),
            }
        }
        Ok(CompileReadAssetsResponse { assets, missing })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedCoverResponse {
    pub path: String,
    pub mime: String,
    pub base64: String,
}

#[tauri::command]
pub async fn compile_pick_cover_image(
    window: WebviewWindow,
    folder: Option<String>,
) -> Result<Option<PickedCoverResponse>, String> {
    let picked = AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("Select Book Cover Image")
        .add_filter("Images", &["png", "jpg", "jpeg", "webp"])
        .pick_file()
        .await;
    let Some(handle) = picked else {
        return Ok(None);
    };
    let src = handle.path().to_path_buf();
    let bytes = fs::read(&src).map_err(|e| format!("Failed to read cover image: {e}"))?;
    let mime = mime_for_path(&src).to_string();
    let base64 = base64::engine::general_purpose::STANDARD.encode(&bytes);

    let Some(ws) = folder.filter(|f| !f.trim().is_empty()) else {
        return Ok(Some(PickedCoverResponse {
            path: src.to_string_lossy().into_owned(),
            mime,
            base64,
        }));
    };
    let ws_root = Path::new(&ws);
    if let Ok(rel) = src.strip_prefix(ws_root) {
        return Ok(Some(PickedCoverResponse {
            path: normalize_rel_posix(&rel.to_string_lossy()),
            mime,
            base64,
        }));
    }
    // Copy cover into <workspace>/assets/ so the manifest remains portable across devices.
    let assets_dir = ws_root.join("assets");
    fs::create_dir_all(&assets_dir).map_err(|e| e.to_string())?;
    let file_name = src
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("cover.png");
    let dest = assets_dir.join(file_name);
    fs::write(&dest, &bytes).map_err(|e| e.to_string())?;
    Ok(Some(PickedCoverResponse {
        path: format!("assets/{file_name}"),
        mime,
        base64,
    }))
}

#[tauri::command]
pub async fn compile_package_epub(
    window: WebviewWindow,
    payload: epub::EpubPackagePayload,
) -> Result<CompilePackageResponse, String> {
    let suggested = if payload.suggested_file_name.trim().is_empty() {
        "book.epub".to_string()
    } else {
        payload.suggested_file_name.trim().to_string()
    };
    let picked = AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("Save EPUB Book")
        .set_file_name(&suggested)
        .add_filter("EPUB Book", &["epub"])
        .save_file()
        .await;
    let Some(handle) = picked else {
        return Ok(CompilePackageResponse {
            ok: false,
            output_path: None,
            byte_size: None,
            warnings: vec![],
            cancelled: true,
            error: None,
        });
    };
    let out_path = handle.path().to_path_buf();
    let (bytes, warnings) =
        tauri::async_runtime::spawn_blocking(move || epub::build_epub_bytes(&payload))
            .await
            .map_err(|e| e.to_string())??;
    let byte_size = bytes.len() as u64;
    fs::write(&out_path, &bytes).map_err(|e| format!("Failed to save EPUB: {e}"))?;
    Ok(CompilePackageResponse {
        ok: true,
        output_path: Some(out_path.to_string_lossy().into_owned()),
        byte_size: Some(byte_size),
        warnings,
        cancelled: false,
        error: None,
    })
}

#[tauri::command]
pub async fn compile_package_html(
    window: WebviewWindow,
    html: String,
    suggested_file_name: String,
) -> Result<CompilePackageResponse, String> {
    let suggested = if suggested_file_name.trim().is_empty() {
        "book.html".to_string()
    } else {
        suggested_file_name.trim().to_string()
    };
    let picked = AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("Save Standalone HTML Book")
        .set_file_name(&suggested)
        .add_filter("HTML Document", &["html", "htm"])
        .save_file()
        .await;
    let Some(handle) = picked else {
        return Ok(CompilePackageResponse {
            ok: false,
            output_path: None,
            byte_size: None,
            warnings: vec![],
            cancelled: true,
            error: None,
        });
    };
    let out_path = handle.path().to_path_buf();
    let bytes = html.into_bytes();
    let byte_size = bytes.len() as u64;
    fs::write(&out_path, &bytes).map_err(|e| format!("Failed to save HTML: {e}"))?;
    Ok(CompilePackageResponse {
        ok: true,
        output_path: Some(out_path.to_string_lossy().into_owned()),
        byte_size: Some(byte_size),
        warnings: vec![],
        cancelled: false,
        error: None,
    })
}

#[tauri::command]
pub async fn compile_package_fb2(
    window: WebviewWindow,
    xml: String,
    suggested_file_name: String,
) -> Result<CompilePackageResponse, String> {
    let suggested = if suggested_file_name.trim().is_empty() {
        "book.fb2".to_string()
    } else {
        suggested_file_name.trim().to_string()
    };
    let picked = AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("Save FictionBook 2 E-Book")
        .set_file_name(&suggested)
        .add_filter("FictionBook 2", &["fb2"])
        .save_file()
        .await;
    let Some(handle) = picked else {
        return Ok(CompilePackageResponse {
            ok: false,
            output_path: None,
            byte_size: None,
            warnings: vec![],
            cancelled: true,
            error: None,
        });
    };
    let out_path = handle.path().to_path_buf();
    let bytes = xml.into_bytes();
    let byte_size = bytes.len() as u64;
    fs::write(&out_path, &bytes).map_err(|e| format!("Failed to save FB2: {e}"))?;
    Ok(CompilePackageResponse {
        ok: true,
        output_path: Some(out_path.to_string_lossy().into_owned()),
        byte_size: Some(byte_size),
        warnings: vec![],
        cancelled: false,
        error: None,
    })
}

#[tauri::command]
pub async fn compile_package_mobi(
    window: WebviewWindow,
    base64_data: String,
    suggested_file_name: String,
) -> Result<CompilePackageResponse, String> {
    let suggested = if suggested_file_name.trim().is_empty() {
        "book.mobi".to_string()
    } else {
        suggested_file_name.trim().to_string()
    };
    let picked = AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("Save MOBI E-Book")
        .set_file_name(&suggested)
        .add_filter("MOBI E-Book", &["mobi"])
        .save_file()
        .await;
    let Some(handle) = picked else {
        return Ok(CompilePackageResponse {
            ok: false,
            output_path: None,
            byte_size: None,
            warnings: vec![],
            cancelled: true,
            error: None,
        });
    };
    let out_path = handle.path().to_path_buf();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(base64_data.as_bytes())
        .map_err(|e| format!("Invalid MOBI payload: {e}"))?;
    let byte_size = bytes.len() as u64;
    fs::write(&out_path, &bytes).map_err(|e| format!("Failed to save MOBI: {e}"))?;
    Ok(CompilePackageResponse {
        ok: true,
        output_path: Some(out_path.to_string_lossy().into_owned()),
        byte_size: Some(byte_size),
        warnings: vec![],
        cancelled: false,
        error: None,
    })
}

#[tauri::command]
pub async fn compile_package_markdown(
    window: WebviewWindow,
    markdown: String,
    suggested_file_name: String,
) -> Result<CompilePackageResponse, String> {
    let suggested = if suggested_file_name.trim().is_empty() {
        "manuscript.md".to_string()
    } else {
        suggested_file_name.trim().to_string()
    };
    let picked = AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("Save Merged Markdown")
        .set_file_name(&suggested)
        .add_filter("Markdown", &["md"])
        .save_file()
        .await;
    let Some(handle) = picked else {
        return Ok(CompilePackageResponse {
            ok: false,
            output_path: None,
            byte_size: None,
            warnings: vec![],
            cancelled: true,
            error: None,
        });
    };
    let out_path = handle.path().to_path_buf();
    let bytes = markdown.into_bytes();
    let byte_size = bytes.len() as u64;
    fs::write(&out_path, &bytes).map_err(|e| format!("Failed to save Markdown: {e}"))?;
    Ok(CompilePackageResponse {
        ok: true,
        output_path: Some(out_path.to_string_lossy().into_owned()),
        byte_size: Some(byte_size),
        warnings: vec![],
        cancelled: false,
        error: None,
    })
}

#[tauri::command]
pub async fn compile_package_pdf(
    app: AppHandle,
    window: WebviewWindow,
    html: String,
    page_options: Option<PdfPageOptions>,
    suggested_file_name: String,
) -> Result<CompilePackageResponse, String> {
    let suggested = if suggested_file_name.trim().is_empty() {
        "book.pdf".to_string()
    } else {
        suggested_file_name.trim().to_string()
    };
    let picked = AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("Save Compiled PDF")
        .set_file_name(&suggested)
        .add_filter("PDF Document", &["pdf"])
        .save_file()
        .await;
    let Some(handle) = picked else {
        return Ok(CompilePackageResponse {
            ok: false,
            output_path: None,
            byte_size: None,
            warnings: vec![],
            cancelled: true,
            error: None,
        });
    };
    let out_path = handle.path().to_path_buf();

    let opts = page_options.unwrap_or(PdfPageOptions {
        page_size: default_page_size(),
        orientation: default_orientation(),
        running_header: String::new(),
        running_footer: String::new(),
        header_align: default_align(),
        footer_align: default_align(),
        skip_header_footer_on_first_page: true,
        watermark_text: String::new(),
        watermark_opacity: default_opacity(),
        book_title: String::new(),
        date: String::new(),
    });
    let deco = crate::pdf::PdfDecorationOptions {
        header: opts.running_header.clone(),
        footer: opts.running_footer.clone(),
        header_align: opts.header_align.clone(),
        footer_align: opts.footer_align.clone(),
        skip_first_page: opts.skip_header_footer_on_first_page,
        watermark_text: opts.watermark_text.clone(),
        watermark_opacity: opts.watermark_opacity,
        title: opts.book_title.clone(),
        date: opts.date.clone(),
    };
    let decorated_html = crate::pdf::inject_pdf_html_decorations(&html, &deco);
    let (base_w, base_h, is_compact) = match opts.page_size.to_ascii_lowercase().as_str() {
        "a5" => (419.53_f64, 595.28_f64, true),
        "6x9" => (432.0_f64, 648.0_f64, true),
        "letter" => (612.0_f64, 792.0_f64, false),
        _ => (595.28_f64, 841.89_f64, false),
    };
    let landscape = opts.orientation.eq_ignore_ascii_case("landscape");
    let (paper_w, paper_h) = if landscape { (base_h, base_w) } else { (base_w, base_h) };
    let has_header = !opts.running_header.trim().is_empty();
    let has_footer = !opts.running_footer.trim().is_empty();
    let side_margin = if is_compact { 34.0_f64 } else { 40.0_f64 };
    let top_margin = if is_compact {
        if has_header { 44.0_f64 } else { 34.0_f64 }
    } else if has_header {
        48.0_f64
    } else {
        38.0_f64
    };
    let bottom_margin = if is_compact {
        if has_footer { 42.0_f64 } else { 34.0_f64 }
    } else if has_footer {
        44.0_f64
    } else {
        38.0_f64
    };
    let printable_w = (paper_w - side_margin * 2.0).max(200.0);
    let printable_h = (paper_h - top_margin - bottom_margin).max(200.0);
    let cover_max_h = (printable_h * 0.90).floor().max(120.0);
    let cover_max_w = (printable_w * 0.98).floor().max(120.0);
    let default_font_pt = if is_compact { "10pt" } else { "11pt" };
    let css_to_pt = 96.0_f64 / 72.0_f64;

    #[cfg(target_os = "macos")]
    let final_html = {
        let lower_html = decorated_html.to_ascii_lowercase();
        let viewport_meta = if lower_html.contains("name=\"viewport\"") || lower_html.contains("name='viewport'") {
            ""
        } else {
            "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\" />\n"
        };
        let reset = format!(
            "{viewport_meta}<style id=\"supermark-native-pdf-reset\">@page {{ size: {paper_w:.2}pt {paper_h:.2}pt; margin: {top_margin:.2}pt {side_margin:.2}pt {bottom_margin:.2}pt {side_margin:.2}pt !important; }} html, body {{ margin: 0 !important; padding: 0 !important; width: 100% !important; max-width: none !important; box-sizing: border-box !important; font-size: {default_font_pt}; overflow-wrap: break-word; }} pre, code, table, img, svg {{ max-width: 100% !important; box-sizing: border-box !important; }} pre {{ white-space: pre-wrap !important; overflow-wrap: anywhere !important; }} .sm-pdf-cover {{ display: block !important; text-align: center !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; width: 100% !important; height: auto !important; max-height: {cover_max_h:.0}pt !important; overflow: hidden !important; break-inside: avoid !important; page-break-inside: avoid !important; break-after: page !important; page-break-after: always !important; }} .sm-pdf-cover img {{ display: block !important; margin: 0 auto !important; max-width: {cover_max_w:.0}pt !important; max-height: {cover_max_h:.0}pt !important; width: auto !important; height: auto !important; }}</style>"
        );
        if let Some(pos) = lower_html.find("</head>") {
            let mut s = decorated_html;
            s.insert_str(pos, &reset);
            s
        } else {
            format!("{reset}{decorated_html}")
        }
    };
    #[cfg(not(target_os = "macos"))]
    let final_html = decorated_html;

    let seq = COMPILE_UUID_SEQ.fetch_add(1, Ordering::Relaxed);
    let temp_html = std::env::temp_dir().join(format!("supermark_compile_{}_{seq}.html", std::process::id()));
    fs::write(&temp_html, final_html.as_bytes()).map_err(|e| format!("Failed to stage PDF HTML: {e}"))?;

    let file_url = tauri::Url::from_file_path(&temp_html)
        .map_err(|_| "Failed to create file URL for staged PDF HTML".to_string())?;

    let label = format!("compile-pdf-{seq}");
    let hidden = WebviewWindowBuilder::new(&app, &label, WebviewUrl::External(file_url))
        .visible(false)
        .decorations(false)
        .inner_size(printable_w * css_to_pt, printable_h * css_to_pt)
        .build()
        .map_err(|e| {
            let _ = fs::remove_file(&temp_html);
            format!("Failed to create PDF render webview: {e}")
        })?;

    // Allow the local HTML and embedded base64 images to finish layout before printing.
    tokio_free_sleep_ms(600);

    let render_res = crate::pdf::export_compiled_window_to_pdf(
        &hidden,
        &out_path,
        &opts.page_size,
        &opts.orientation,
    )
    .await;
    let _ = hidden.close();
    let _ = fs::remove_file(&temp_html);
    render_res?;

    let byte_size = fs::metadata(&out_path).ok().map(|m| m.len());
    Ok(CompilePackageResponse {
        ok: true,
        output_path: Some(out_path.to_string_lossy().into_owned()),
        byte_size,
        warnings: vec![],
        cancelled: false,
        error: None,
    })
}

fn tokio_free_sleep_ms(ms: u64) {
    std::thread::sleep(std::time::Duration::from_millis(ms));
}

#[tauri::command]
pub async fn compile_package_pandoc(
    window: WebviewWindow,
    format: String,
    markdown: String,
    assets: Vec<PandocAsset>,
    suggested_file_name: String,
) -> Result<CompilePackageResponse, String> {
    let status = pandoc::pandoc_status();
    if !status.available {
        return Ok(CompilePackageResponse {
            ok: false,
            output_path: None,
            byte_size: None,
            warnings: vec![],
            cancelled: false,
            error: Some(
                status
                    .error
                    .unwrap_or_else(|| "Pandoc is not installed.".to_string()),
            ),
        });
    }
    let ext = match format.to_ascii_lowercase().as_str() {
        "hwpx" => "hwpx",
        "epub" => "epub",
        _ => "docx",
    };
    let suggested = if suggested_file_name.trim().is_empty() {
        format!("book.{ext}")
    } else {
        suggested_file_name.trim().to_string()
    };
    let picked = AsyncFileDialog::new()
        .set_parent(&window)
        .set_title(format!("Save Compiled {}", ext.to_ascii_uppercase()))
        .set_file_name(&suggested)
        .add_filter(ext.to_ascii_uppercase(), &[ext])
        .save_file()
        .await;
    let Some(handle) = picked else {
        return Ok(CompilePackageResponse {
            ok: false,
            output_path: None,
            byte_size: None,
            warnings: vec![],
            cancelled: true,
            error: None,
        });
    };
    let out_str = handle.path().to_string_lossy().into_owned();
    let fmt = format.clone();
    let res = tauri::async_runtime::spawn_blocking(move || {
        pandoc::run_pandoc_export(None, &markdown, &out_str, &fmt, &assets)
    })
    .await
    .map_err(|e| e.to_string())??;
    let byte_size = fs::metadata(&res.output_path).ok().map(|m| m.len());
    Ok(CompilePackageResponse {
        ok: true,
        output_path: Some(res.output_path),
        byte_size,
        warnings: vec![],
        cancelled: false,
        error: None,
    })
}

#[tauri::command]
pub async fn compile_open_output(path: String, action: String) -> Result<Value, String> {
    let target = Path::new(&path);
    match action.as_str() {
        "reveal" => crate::links::reveal_in_file_manager(target),
        _ => crate::menu::open_in_shell(&path),
    }
    Ok(json!({ "ok": true }))
}

/// Updates matching relative paths in `.supermark/compile.json` after a file rename/move.
pub fn update_compile_manifest_for_rename(
    workspace_root: &str,
    old_path: &str,
    new_path: &str,
) -> bool {
    let root = Path::new(workspace_root);
    let manifest = manifest_path(workspace_root);
    if !manifest.is_file() {
        return false;
    }
    let rel_old = Path::new(old_path)
        .strip_prefix(root)
        .map(|p| normalize_rel_posix(&p.to_string_lossy()))
        .unwrap_or_else(|_| normalize_rel_posix(old_path));
    let rel_new = Path::new(new_path)
        .strip_prefix(root)
        .map(|p| normalize_rel_posix(&p.to_string_lossy()))
        .unwrap_or_else(|_| normalize_rel_posix(new_path));

    let Ok(raw) = fs::read_to_string(&manifest) else {
        return false;
    };
    let Ok(mut doc) = serde_json::from_str::<Value>(&raw) else {
        return false;
    };
    let mut changed = false;
    if let Some(profiles) = doc.get_mut("profiles").and_then(Value::as_array_mut) {
        for profile in profiles {
            for group in ["frontMatter", "body", "backMatter"] {
                if let Some(items) = profile.get_mut(group).and_then(Value::as_array_mut) {
                    for item in items {
                        if let Some(path_str) = item.get("path").and_then(Value::as_str) {
                            if normalize_rel_posix(path_str) == rel_old {
                                item["path"] = json!(rel_new);
                                changed = true;
                            }
                        }
                    }
                }
            }
        }
    }
    if changed {
        if let Ok(serialized) = serde_json::to_string_pretty(&doc) {
            let _ = fs::write(&manifest, serialized);
        }
    }
    changed
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_workspace_child_rejects_traversal() {
        let root = Path::new("/tmp/book");
        assert!(resolve_workspace_child(root, "../etc/passwd").is_none());
        assert!(resolve_workspace_child(root, "/abs/path.md").is_none());
        assert_eq!(
            resolve_workspace_child(root, "./chapters/01.md"),
            Some(PathBuf::from("/tmp/book/chapters/01.md"))
        );
    }

    #[test]
    fn update_compile_manifest_rewrites_matching_paths() {
        let dir = tempfile::tempdir().expect("tempdir");
        let meta = dir.path().join(".supermark");
        fs::create_dir_all(&meta).unwrap();
        let manifest = meta.join("compile.json");
        fs::write(
            &manifest,
            r#"{"schemaVersion":1,"activeProfileId":"p1","profiles":[{"id":"p1","frontMatter":[],"body":[{"path":"chapters/01.md","include":true}],"backMatter":[]}]}"#,
        )
        .unwrap();

        let old_abs = dir.path().join("chapters/01.md");
        let new_abs = dir.path().join("chapters/intro.md");
        let changed = update_compile_manifest_for_rename(
            dir.path().to_str().unwrap(),
            old_abs.to_str().unwrap(),
            new_abs.to_str().unwrap(),
        );
        assert!(changed);
        let updated = fs::read_to_string(&manifest).unwrap();
        assert!(updated.contains("chapters/intro.md"));
        assert!(!updated.contains("chapters/01.md"));
    }
}
