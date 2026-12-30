//! Document export backend: paginated PDF, multi-page or continuous PNG/JPG images.
//!
//! Instead of capturing only the visible viewport or relying on brittle SVG `<foreignObject>`
//! serialization, the frontend lays the full document out as an unclipped flow page and the host
//! captures vector PDFs natively (`NSPrintOperation` / `WKPDFConfiguration` on macOS, `PrintToPdf`
//! on Windows). On macOS, CoreGraphics rasterizes those vector PDFs into crisp PNG or JPEG files
//! cleanly at high DPI without blocking IPC with multi-megabyte base64 font payloads.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

static NEXT_EXPORT_ID: AtomicU64 = AtomicU64::new(1);

const MAX_IMAGE_SIDE_PX: usize = 16_384;
const MAX_IMAGE_AREA_PX: usize = 64_000_000;
const INITIAL_PDF_THUMBNAILS: usize = 12;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfPrepareResponse {
    pub export_id: String,
    pub page_count: usize,
    pub thumbnails: Vec<Option<String>>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImagePrepareResponse {
    pub supported: bool,
    pub export_id: String,
    pub width: usize,
    pub height: usize,
    pub pixel_width: usize,
    pub pixel_height: usize,
    pub effective_scale: f64,
    pub preview_data_url: Option<String>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum ExportImageFormat {
    Png,
    Jpg,
}

impl ExportImageFormat {
    pub fn parse(raw: Option<&str>) -> Result<Self, String> {
        match raw.unwrap_or("png").to_ascii_lowercase().as_str() {
            "png" => Ok(Self::Png),
            "jpg" | "jpeg" => Ok(Self::Jpg),
            other => Err(format!("Unsupported image format: {other}")),
        }
    }

    pub fn extension(self) -> &'static str {
        match self {
            Self::Png => "png",
            Self::Jpg => "jpg",
        }
    }
}

enum ExportEntry {
    PaginatedPdfFile {
        path: PathBuf,
        page_count: usize,
    },
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    VectorPdfMemory {
        pdf_bytes: Vec<u8>,
        width: usize,
        height: usize,
        background: [f64; 3],
    },
}

pub struct PdfExportStore {
    entries: Mutex<HashMap<String, ExportEntry>>,
}

impl Default for PdfExportStore {
    fn default() -> Self {
        cleanup_stale_temp_pdfs();
        Self {
            entries: Mutex::new(HashMap::new()),
        }
    }
}

impl PdfExportStore {
    fn insert_entry(&self, entry: ExportEntry) -> String {
        let id = NEXT_EXPORT_ID.fetch_add(1, Ordering::Relaxed);
        let export_id = format!("export-{id}-{}", std::process::id());
        if let Ok(mut guard) = self.entries.lock() {
            guard.insert(export_id.clone(), entry);
        }
        export_id
    }

    fn get_pdf_file(&self, export_id: &str) -> Option<(PathBuf, usize)> {
        let guard = self.entries.lock().ok()?;
        match guard.get(export_id)? {
            ExportEntry::PaginatedPdfFile { path, page_count } => Some((path.clone(), *page_count)),
            ExportEntry::VectorPdfMemory { .. } => None,
        }
    }

    #[cfg(target_os = "macos")]
    fn get_memory_pdf(&self, export_id: &str) -> Option<(Vec<u8>, usize, usize, [f64; 3])> {
        let guard = self.entries.lock().ok()?;
        match guard.get(export_id)? {
            ExportEntry::VectorPdfMemory {
                pdf_bytes,
                width,
                height,
                background,
            } => Some((pdf_bytes.clone(), *width, *height, *background)),
            ExportEntry::PaginatedPdfFile { .. } => None,
        }
    }

    pub fn discard(&self, export_id: &str) {
        if let Ok(mut guard) = self.entries.lock() {
            if let Some(ExportEntry::PaginatedPdfFile { path, .. }) = guard.remove(export_id) {
                let _ = std::fs::remove_file(path);
            }
        }
    }
}

impl Drop for PdfExportStore {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.entries.lock() {
            for (_, entry) in guard.drain() {
                if let ExportEntry::PaginatedPdfFile { path, .. } = entry {
                    let _ = std::fs::remove_file(path);
                }
            }
        }
    }
}

/// Best-effort cleanup of orphaned temp PDFs older than 2 hours left behind by crashed sessions.
fn cleanup_stale_temp_pdfs() {
    let max_age = std::time::Duration::from_secs(2 * 60 * 60);
    let now = std::time::SystemTime::now();
    let Ok(read_dir) = std::fs::read_dir(std::env::temp_dir()) else {
        return;
    };
    for entry in read_dir.flatten() {
        let name = entry.file_name();
        let Some(name_str) = name.to_str() else {
            continue;
        };
        if !name_str.starts_with("supermark-pdf-") || !name_str.ends_with(".pdf") {
            continue;
        }
        if let Ok(meta) = entry.metadata() {
            if let Ok(modified) = meta.modified() {
                if now.duration_since(modified).is_ok_and(|age| age > max_age) {
                    let _ = std::fs::remove_file(entry.path());
                }
            }
        }
    }
}

fn next_temp_pdf_path() -> PathBuf {
    let id = NEXT_EXPORT_ID.fetch_add(1, Ordering::Relaxed);
    std::env::temp_dir().join(format!("supermark-pdf-{}-{id}.pdf", std::process::id()))
}

fn normalize_selected_pages(pages: &[usize], page_count: usize) -> Result<Vec<usize>, String> {
    if page_count == 0 {
        return Err("The generated PDF has no pages.".to_string());
    }
    if pages.is_empty() {
        return Err("Select at least one page to export.".to_string());
    }
    let mut normalized = Vec::with_capacity(pages.len());
    for &page in pages {
        if page == 0 || page > page_count {
            return Err(format!("Page {page} is out of range (1..={page_count})."));
        }
        if !normalized.contains(&page) {
            normalized.push(page);
        }
    }
    normalized.sort_unstable();
    Ok(normalized)
}

fn is_all_pages(pages: &[usize], page_count: usize) -> bool {
    pages.len() == page_count && pages.iter().enumerate().all(|(idx, &p)| p == idx + 1)
}

/// Computes pixel dimensions clamped safely within GPU/CoreGraphics bitmap limits.
fn clamped_image_dimensions(width: usize, height: usize, requested_scale: f64) -> (usize, usize, f64) {
    let w = width.max(1) as f64;
    let h = height.max(1) as f64;
    let max_scale_side = (MAX_IMAGE_SIDE_PX as f64 / w).min(MAX_IMAGE_SIDE_PX as f64 / h);
    let max_scale_area = (MAX_IMAGE_AREA_PX as f64 / (w * h)).sqrt();
    let effective = requested_scale
        .clamp(0.25, 4.0)
        .min(max_scale_side)
        .min(max_scale_area)
        .max(0.1);
    let px_w = (w * effective).round().max(1.0) as usize;
    let px_h = (h * effective).round().max(1.0) as usize;
    (px_w, px_h, effective)
}

/// Parses `#rrggbb`, `#rgb`, or `rgb(r, g, b)` / `rgba(r, g, b, a)` into normalized RGB `[0.0..1.0]`.
#[cfg(any(target_os = "macos", test))]
fn parse_css_color_rgb(css: Option<&str>) -> [f64; 3] {
    let Some(raw) = css.map(str::trim).filter(|s| !s.is_empty()) else {
        return [1.0, 1.0, 1.0];
    };
    if let Some(hex) = raw.strip_prefix('#') {
        if hex.len() == 6 {
            if let (Ok(r), Ok(g), Ok(b)) = (
                u8::from_str_radix(&hex[0..2], 16),
                u8::from_str_radix(&hex[2..4], 16),
                u8::from_str_radix(&hex[4..6], 16),
            ) {
                return [r as f64 / 255.0, g as f64 / 255.0, b as f64 / 255.0];
            }
        } else if hex.len() == 3 {
            let mut chars = hex.chars();
            if let (Some(r), Some(g), Some(b)) = (chars.next(), chars.next(), chars.next()) {
                let expand = |c: char| u8::from_str_radix(&format!("{c}{c}"), 16).ok();
                if let (Some(rv), Some(gv), Some(bv)) = (expand(r), expand(g), expand(b)) {
                    return [rv as f64 / 255.0, gv as f64 / 255.0, bv as f64 / 255.0];
                }
            }
        }
    }
    if let Some(inner) = raw
        .strip_prefix("rgba(")
        .or_else(|| raw.strip_prefix("rgb("))
        .and_then(|s| s.strip_suffix(')'))
    {
        let nums: Vec<f64> = inner
            .split(',')
            .filter_map(|part| part.trim().parse::<f64>().ok())
            .collect();
        if nums.len() >= 3 {
            // Treat fully transparent rgba(..., 0) as white paper background.
            if nums.len() >= 4 && nums[3] <= 0.01 {
                return [1.0, 1.0, 1.0];
            }
            return [
                (nums[0] / 255.0).clamp(0.0, 1.0),
                (nums[1] / 255.0).clamp(0.0, 1.0),
                (nums[2] / 255.0).clamp(0.0, 1.0),
            ];
        }
    }
    [1.0, 1.0, 1.0]
}

fn paginated_image_output_path(base_path: &Path, page_num: usize, total_selected: usize, ext: &str) -> PathBuf {
    if total_selected <= 1 {
        let mut single = base_path.to_path_buf();
        single.set_extension(ext);
        return single;
    }
    let parent = base_path.parent().unwrap_or_else(|| Path::new(""));
    let stem = base_path
        .file_stem()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("Untitled");
    parent.join(format!("{stem}-page-{page_num}.{ext}"))
}

/// Paginates the webview's current document into a temporary PDF and returns its page count and thumbnails.
pub async fn prepare_webview_pdf(
    window: &tauri::WebviewWindow,
    store: &PdfExportStore,
    paper_size: Option<&str>,
    orientation: Option<&str>,
) -> Result<PdfPrepareResponse, String> {
    let temp_path = next_temp_pdf_path();
    // A reused pid and id could collide with a file a crashed session left behind.
    let _ = std::fs::remove_file(&temp_path);
    let paper = paper_size.unwrap_or("a4").to_string();
    let orient = orientation.unwrap_or("portrait").to_string();

    #[cfg(target_os = "macos")]
    {
        generate_paginated_pdf_macos(window, &temp_path, &paper, &orient, false).await?;
        let pdf_path = temp_path.clone();
        let (page_count, thumbnails) = tauri::async_runtime::spawn_blocking(move || {
            inspect_and_render_thumbnails_macos(&pdf_path, 1, INITIAL_PDF_THUMBNAILS)
        })
        .await
        .map_err(|e| e.to_string())??;

        let export_id = store.insert_entry(ExportEntry::PaginatedPdfFile {
            path: temp_path,
            page_count,
        });
        Ok(PdfPrepareResponse {
            export_id,
            page_count,
            thumbnails,
        })
    }

    #[cfg(windows)]
    {
        let _ = (&paper, &orient);
        export_webview_pdf(window, &temp_path).await?;
        let bytes = std::fs::read(&temp_path).map_err(|e| e.to_string())?;
        let page_count = count_pdf_pages_fallback(&bytes).max(1);
        let export_id = store.insert_entry(ExportEntry::PaginatedPdfFile {
            path: temp_path,
            page_count,
        });
        Ok(PdfPrepareResponse {
            export_id,
            page_count,
            thumbnails: vec![None; page_count],
        })
    }

    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = (window, store, &paper, &orient, &temp_path);
        Err("PDF export is not supported on this platform".to_string())
    }
}

/// Renders additional page thumbnails (1-based `start_page`..`start_page + count`) for large documents.
pub async fn render_pdf_thumbnails(
    store: &PdfExportStore,
    export_id: &str,
    start_page: usize,
    count: usize,
) -> Result<Vec<Option<String>>, String> {
    let (path, page_count) = store
        .get_pdf_file(export_id)
        .ok_or_else(|| "Export session expired. Please try again.".to_string())?;
    if start_page == 0 || start_page > page_count || count == 0 {
        return Ok(Vec::new());
    }

    #[cfg(target_os = "macos")]
    {
        let end_page = (start_page + count - 1).min(page_count);
        let (_, thumbnails) = tauri::async_runtime::spawn_blocking(move || {
            inspect_and_render_thumbnails_macos(&path, start_page, end_page)
        })
        .await
        .map_err(|e| e.to_string())??;
        Ok(thumbnails)
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = (path, page_count, start_page, count);
        let actual = count.min(page_count.saturating_sub(start_page - 1));
        Ok(vec![None; actual])
    }
}

#[derive(Debug, Clone, Default, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfDecorationOptions {
    #[serde(default, alias = "runningHeader")]
    pub header: String,
    #[serde(default, alias = "runningFooter")]
    pub footer: String,
    #[serde(default = "default_align")]
    pub header_align: String,
    #[serde(default = "default_align")]
    pub footer_align: String,
    #[serde(default = "default_true", alias = "skipHeaderFooterOnFirstPage")]
    pub skip_first_page: bool,
    #[serde(default, alias = "watermark")]
    pub watermark_text: String,
    #[serde(default = "default_opacity")]
    pub watermark_opacity: f64,
    #[serde(default, alias = "bookTitle")]
    pub title: String,
    #[serde(default)]
    pub date: String,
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

impl PdfDecorationOptions {
    pub fn has_decorations(&self) -> bool {
        !self.header.trim().is_empty()
            || !self.footer.trim().is_empty()
            || !self.watermark_text.trim().is_empty()
    }

    pub fn expand_tokens(&self, template: &str, page: usize, total: usize) -> String {
        template
            .replace("{bookTitle}", &self.title)
            .replace("{title}", &self.title)
            .replace("{page}", &page.to_string())
            .replace("{pages}", &total.to_string())
            .replace("{date}", &self.date)
    }
}

fn css_escape_content(raw: &str) -> String {
    raw.replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('\n', " ")
        .replace('\r', " ")
}

fn page_margin_box_value(template: &str, title: &str, date: &str) -> String {
    let expanded = template
        .replace("{bookTitle}", title)
        .replace("{title}", title)
        .replace("{date}", date);
    let mut parts = Vec::new();
    let mut rest = expanded.as_str();
    while !rest.is_empty() {
        let next_page = rest.find("{page}");
        let next_pages = rest.find("{pages}");
        match (next_page, next_pages) {
            (Some(p), Some(ps)) if p <= ps => {
                if p > 0 {
                    parts.push(format!("\"{}\"", css_escape_content(&rest[..p])));
                }
                parts.push("counter(page)".to_string());
                rest = &rest[p + "{page}".len()..];
            }
            (_, Some(ps)) => {
                if ps > 0 {
                    parts.push(format!("\"{}\"", css_escape_content(&rest[..ps])));
                }
                parts.push("counter(pages)".to_string());
                rest = &rest[ps + "{pages}".len()..];
            }
            (Some(p), None) => {
                if p > 0 {
                    parts.push(format!("\"{}\"", css_escape_content(&rest[..p])));
                }
                parts.push("counter(page)".to_string());
                rest = &rest[p + "{page}".len()..];
            }
            (None, None) => {
                parts.push(format!("\"{}\"", css_escape_content(rest)));
                break;
            }
        }
    }
    if parts.is_empty() {
        "\"\"".to_string()
    } else {
        parts.join(" ")
    }
}

/// Injects `@page` running header/footer margin boxes and a repeating print watermark overlay
/// into staged compiled PDF HTML so WebView2/WKWebView renders decorations cleanly on every page.
pub fn inject_pdf_html_decorations(html: &str, deco: &PdfDecorationOptions) -> String {
    if !deco.has_decorations() {
        return html.to_string();
    }
    let mut rules = Vec::new();
    let header_trimmed = deco.header.trim();
    if !header_trimmed.is_empty() {
        let slot = match deco.header_align.to_ascii_lowercase().as_str() {
            "left" => "@top-left",
            "right" => "@top-right",
            _ => "@top-center",
        };
        let val = page_margin_box_value(header_trimmed, &deco.title, &deco.date);
        rules.push(format!(
            "@page {{ {slot} {{ content: {val}; font-size: 8.5pt; color: #5c6370; }} }}"
        ));
        if deco.skip_first_page {
            rules.push(format!("@page :first {{ {slot} {{ content: none; }} }}"));
        }
    }
    let footer_trimmed = deco.footer.trim();
    if !footer_trimmed.is_empty() {
        let slot = match deco.footer_align.to_ascii_lowercase().as_str() {
            "left" => "@bottom-left",
            "right" => "@bottom-right",
            _ => "@bottom-center",
        };
        let val = page_margin_box_value(footer_trimmed, &deco.title, &deco.date);
        rules.push(format!(
            "@page {{ {slot} {{ content: {val}; font-size: 8.5pt; color: #5c6370; }} }}"
        ));
        if deco.skip_first_page {
            rules.push(format!("@page :first {{ {slot} {{ content: none; }} }}"));
        }
    }

    let wm_trimmed = deco.watermark_text.trim();
    let mut wm_div = String::new();
    if !wm_trimmed.is_empty() {
        let alpha = deco.watermark_opacity.clamp(0.03, 0.6);
        let escaped = wm_trimmed
            .replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;");
        rules.push(format!(
            ".sm-pdf-watermark {{ position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%) rotate(-45deg); \
font-size: 56pt; font-weight: 700; color: rgba(110, 110, 118, {alpha:.2}); pointer-events: none; z-index: 9999; white-space: nowrap; }}"
        ));
        wm_div = format!("<div class=\"sm-pdf-watermark\" aria-hidden=\"true\">{escaped}</div>\n");
    }

    let style_block = format!("<style>\n{}\n</style>\n", rules.join("\n"));
    let with_style = if let Some(idx) = html.find("</head>") {
        format!("{}{style_block}{}", &html[..idx], &html[idx..])
    } else {
        format!("{style_block}{html}")
    };
    if wm_div.is_empty() {
        return with_style;
    }
    if let Some(idx) = with_style.find("<body>") {
        let pos = idx + "<body>".len();
        format!("{}\n{wm_div}{}", &with_style[..pos], &with_style[pos..])
    } else {
        format!("{wm_div}{with_style}")
    }
}

/// Writes the selected 1-based pages from a prepared PDF to `dest_path`.
pub async fn save_selected_pdf_pages(
    window: &tauri::WebviewWindow,
    store: &PdfExportStore,
    export_id: &str,
    dest_path: &Path,
    pages: &[usize],
    decorations: Option<&PdfDecorationOptions>,
) -> Result<(), String> {
    let _ = decorations;
    let (src_path, page_count) = store
        .get_pdf_file(export_id)
        .ok_or_else(|| "Export session expired. Please try again.".to_string())?;
    let selected = normalize_selected_pages(pages, page_count)?;

    if is_all_pages(&selected, page_count) {
        let dest = dest_path.to_path_buf();
        tauri::async_runtime::spawn_blocking(move || {
            std::fs::copy(&src_path, &dest).map_err(|e| e.to_string())?;
            Ok::<(), String>(())
        })
        .await
        .map_err(|e| e.to_string())??;
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        let _ = window;
        let dest = dest_path.to_path_buf();
        tauri::async_runtime::spawn_blocking(move || {
            extract_pdf_pages_macos(&src_path, &dest, &selected)
        })
        .await
        .map_err(|e| e.to_string())??;
        return Ok(());
    }

    #[cfg(windows)]
    {
        let range_str = format_page_ranges(&selected);
        return export_webview_pdf_with_ranges(window, dest_path, &range_str).await;
    }

    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = (window, dest_path, &selected);
        Err("Selecting PDF pages is not supported on this platform".to_string())
    }
}

/// Renders selected pages of an already-paginated PDF to PNG or JPEG image files.
pub async fn save_pdf_pages_as_images(
    store: &PdfExportStore,
    export_id: &str,
    dest_path: &Path,
    pages: &[usize],
    format: ExportImageFormat,
    scale: f64,
    quality: f64,
) -> Result<Vec<String>, String> {
    let (src_path, page_count) = store
        .get_pdf_file(export_id)
        .ok_or_else(|| "Export session expired. Please try again.".to_string())?;
    let selected = normalize_selected_pages(pages, page_count)?;

    #[cfg(target_os = "macos")]
    {
        let dest = dest_path.to_path_buf();
        tauri::async_runtime::spawn_blocking(move || {
            render_pdf_pages_to_images_macos(&src_path, &dest, &selected, format, scale, quality)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = (src_path, dest_path, &selected, format, scale, quality);
        Err("Paginated image export is currently supported on macOS only.".to_string())
    }
}

/// Captures the laid-out full-height webview page natively as vector PDF bytes for crisp PNG/JPG export.
pub async fn prepare_webview_image(
    window: &tauri::WebviewWindow,
    store: &PdfExportStore,
    width: usize,
    height: usize,
    scale: f64,
    background: Option<&str>,
) -> Result<ImagePrepareResponse, String> {
    #[cfg(target_os = "macos")]
    {
        let bg_rgb = parse_css_color_rgb(background);
        let safe_w = width.max(1);
        let safe_h = height.max(1);
        let pdf_bytes = capture_webview_vector_pdf_macos(window, safe_w as f64, safe_h as f64).await?;
        let (px_w, px_h, effective_scale) = clamped_image_dimensions(safe_w, safe_h, scale);

        let bytes_for_thumb = pdf_bytes.clone();
        let preview_data_url = tauri::async_runtime::spawn_blocking(move || {
            render_memory_pdf_thumbnail_macos(&bytes_for_thumb, 480, bg_rgb)
        })
        .await
        .map_err(|e| e.to_string())?;

        let export_id = store.insert_entry(ExportEntry::VectorPdfMemory {
            pdf_bytes,
            width: safe_w,
            height: safe_h,
            background: bg_rgb,
        });

        Ok(ImagePrepareResponse {
            supported: true,
            export_id,
            width: safe_w,
            height: safe_h,
            pixel_width: px_w,
            pixel_height: px_h,
            effective_scale,
            preview_data_url,
        })
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = (window, store, background);
        let (px_w, px_h, effective_scale) = clamped_image_dimensions(width, height, scale);
        Ok(ImagePrepareResponse {
            supported: false,
            export_id: String::new(),
            width: width.max(1),
            height: height.max(1),
            pixel_width: px_w,
            pixel_height: px_h,
            effective_scale,
            preview_data_url: None,
        })
    }
}

/// Saves a previously prepared continuous image export to `dest_path` at the requested format, scale, and quality.
pub async fn save_prepared_image(
    store: &PdfExportStore,
    export_id: &str,
    dest_path: &Path,
    format: ExportImageFormat,
    scale: f64,
    quality: f64,
) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let (pdf_bytes, width, height, bg_rgb) = store
            .get_memory_pdf(export_id)
            .ok_or_else(|| "Image export session expired. Please try again.".to_string())?;
        let (px_w, px_h, _) = clamped_image_dimensions(width, height, scale);
        let dest = dest_path.to_path_buf();
        tauri::async_runtime::spawn_blocking(move || {
            rasterize_memory_pdf_to_file_macos(&pdf_bytes, &dest, px_w, px_h, format, quality, bg_rgb)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = (store, export_id, dest_path, format, scale, quality);
        Err("Native image rasterization is unavailable on this platform.".to_string())
    }
}

#[cfg(any(windows, test))]
fn format_page_ranges(sorted_pages: &[usize]) -> String {
    let mut parts = Vec::new();
    let mut i = 0;
    while i < sorted_pages.len() {
        let start = sorted_pages[i];
        let mut end = start;
        while i + 1 < sorted_pages.len() && sorted_pages[i + 1] == end + 1 {
            i += 1;
            end = sorted_pages[i];
        }
        if start == end {
            parts.push(start.to_string());
        } else {
            parts.push(format!("{start}-{end}"));
        }
        i += 1;
    }
    parts.join(",")
}

#[cfg(any(windows, test))]
fn count_pdf_pages_fallback(bytes: &[u8]) -> usize {
    // Fallback PDF page counter: counts leaf `/Type /Page` entries (excluding `/Type /Pages`).
    let text = String::from_utf8_lossy(bytes);
    let mut count = 0usize;
    let needle = "/Type";
    let mut pos = 0usize;
    while let Some(found) = text[pos..].find(needle) {
        let start = pos + found + needle.len();
        let rest = text[start..].trim_start();
        if let Some(after) = rest.strip_prefix("/Page") {
            let next_char = after.chars().next();
            if next_char.map_or(true, |c| !c.is_ascii_alphanumeric()) {
                count += 1;
            }
        }
        pos = start;
    }
    count
}

#[cfg(target_os = "macos")]
mod macos {
    use super::*;
    use base64::Engine;
    use objc2::runtime::{AnyObject, ProtocolObject};
    use objc2::AnyThread;
    use objc2_app_kit::{
        NSBitmapImageFileType, NSBitmapImageRep, NSImageCompressionFactor, NSPaperOrientation,
        NSPrintHeaderAndFooter, NSPrintInfo, NSPrintJobSavingURL, NSPrintSaveJob,
        NSPrintingPaginationMode, NSWindow,
    };
    use objc2_core_foundation::{
        CFData, CFDictionary, CGPoint, CGRect, CFRetained, CGSize, CFString, CFURL,
    };
    use objc2_core_graphics::{
        CGBitmapContextCreate, CGBitmapContextCreateImage, CGColorSpace, CGContext,
        CGDataProvider, CGImageAlphaInfo, CGPDFBox, CGPDFContextBeginPage, CGPDFContextClose,
        CGPDFContextCreateWithURL, CGPDFContextEndPage, CGPDFDocument, CGPDFPage,
        kCGPDFContextMediaBox,
    };
    use objc2_foundation::{
        MainThreadMarker, NSCopying, NSData, NSDictionary, NSError, NSNumber, NSPoint, NSRect,
        NSSize, NSString, NSURL,
    };
    use objc2_web_kit::{WKPDFConfiguration, WKWebView};
    use std::ptr;
    use std::sync::mpsc::channel;
    use std::time::Duration;

    fn encode_data_url(mime: &str, bytes: &[u8]) -> String {
        format!(
            "data:{mime};base64,{}",
            base64::engine::general_purpose::STANDARD.encode(bytes)
        )
    }

    fn path_to_cfurl(path: &Path) -> Result<CFRetained<CFURL>, String> {
        CFURL::from_file_path(path).ok_or_else(|| "Invalid file path for export.".to_string())
    }

    fn open_pdf_from_bytes(bytes: &[u8]) -> Result<CFRetained<CGPDFDocument>, String> {
        let cf_data = CFData::from_bytes(bytes);
        let provider = CGDataProvider::with_cf_data(Some(&cf_data))
            .ok_or_else(|| "Could not read captured PDF data.".to_string())?;
        CGPDFDocument::with_provider(Some(&provider))
            .ok_or_else(|| "Could not parse captured PDF document.".to_string())
    }

    pub async fn capture_webview_vector_pdf_macos(
        window: &tauri::WebviewWindow,
        width: f64,
        height: f64,
    ) -> Result<Vec<u8>, String> {
        let (tx, rx) = channel::<Result<Vec<u8>, String>>();

        window
            .with_webview(move |platform| {
                let handle = platform.inner();
                if handle.is_null() {
                    let _ = tx.send(Err("The webview is not available.".to_string()));
                    return;
                }
                let Some(mtm) = MainThreadMarker::new() else {
                    let _ = tx.send(Err("Image capture must run on the main thread.".to_string()));
                    return;
                };
                // SAFETY: Tauri hands us the live WKWebView owned by this window on the main thread.
                let webview: &WKWebView = unsafe { &*(handle as *const WKWebView) };
                let config = unsafe { WKPDFConfiguration::new(mtm) };
                unsafe {
                    config.setRect(CGRect::new(CGPoint::ZERO, CGSize::new(width, height)));
                }
                let handler = block2::RcBlock::new(move |data: *mut NSData, error: *mut NSError| {
                    if !error.is_null() {
                        let _ = tx.send(Err("WebKit could not capture the document.".to_string()));
                        return;
                    }
                    if data.is_null() {
                        let _ = tx.send(Err("WebKit returned empty image data.".to_string()));
                        return;
                    }
                    // SAFETY: non-null `NSData` is owned by WebKit for the duration of this block.
                    let bytes = unsafe { (*data).to_vec() };
                    let _ = tx.send(Ok(bytes));
                });

                unsafe {
                    webview.createPDFWithConfiguration_completionHandler(Some(&config), &handler);
                }
            })
            .map_err(|e| e.to_string())?;

        tauri::async_runtime::spawn_blocking(move || {
            rx.recv_timeout(Duration::from_secs(120))
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("Timed out while capturing the page: {e}"))?
    }

    pub async fn generate_paginated_pdf_macos(
        window: &tauri::WebviewWindow,
        temp_path: &Path,
        paper_size: &str,
        orientation: &str,
        use_css_page_margins: bool,
    ) -> Result<(), String> {
        let (tx, rx) = channel::<Result<(), String>>();
        let out_path = temp_path.to_string_lossy().into_owned();
        let paper = paper_size.to_ascii_lowercase();
        let landscape = orientation.eq_ignore_ascii_case("landscape");

        window
            .with_webview(move |platform| {
                let webview_ptr = platform.inner();
                let window_ptr = platform.ns_window();
                if webview_ptr.is_null() || window_ptr.is_null() {
                    let _ = tx.send(Err("The webview window is not available.".to_string()));
                    return;
                }

                // SAFETY: Tauri passes the live `WKWebView` and `NSWindow` on the main thread.
                let webview: &WKWebView = unsafe { &*(webview_ptr as *const WKWebView) };
                let ns_window: &NSWindow = unsafe { &*(window_ptr as *const NSWindow) };

                let shared = NSPrintInfo::sharedPrintInfo();
                let print_info = shared.copy();

                let (base_w, base_h, is_compact) = match paper.as_str() {
                    "a5" => (419.53, 595.28, true),
                    "6x9" => (432.0, 648.0, true),
                    "letter" => (612.0, 792.0, false),
                    _ => (595.28, 841.89, false),
                };
                // Keep the paper size in portrait dimensions: AppKit rotates the page for the
                // orientation. Swapping the size as well rotates it twice.
                let target_size = NSSize::new(base_w, base_h);
                print_info.setPaperSize(target_size);
                print_info.setOrientation(if landscape {
                    NSPaperOrientation::Landscape
                } else {
                    NSPaperOrientation::Portrait
                });
                let side_margin = if use_css_page_margins {
                    0.0
                } else if is_compact {
                    34.0
                } else {
                    40.0
                };
                let vert_margin = if use_css_page_margins {
                    0.0
                } else if is_compact {
                    40.0
                } else {
                    44.0
                };
                print_info.setScalingFactor(1.0);
                print_info.setTopMargin(vert_margin);
                print_info.setBottomMargin(vert_margin);
                print_info.setLeftMargin(side_margin);
                print_info.setRightMargin(side_margin);
                print_info.setHorizontallyCentered(false);
                print_info.setVerticallyCentered(false);
                print_info.setHorizontalPagination(NSPrintingPaginationMode::Clip);
                print_info.setVerticalPagination(NSPrintingPaginationMode::Automatic);
                print_info.setJobDisposition(unsafe { NSPrintSaveJob });

                let url = NSURL::fileURLWithPath(&NSString::from_str(&out_path));
                let no_headers = NSNumber::new_bool(false);
                unsafe {
                    let dict = print_info.dictionary();
                    dict.setObject_forKey(
                        &*url as &AnyObject,
                        ProtocolObject::from_ref(NSPrintJobSavingURL),
                    );
                    dict.setObject_forKey(
                        &*no_headers as &AnyObject,
                        ProtocolObject::from_ref(NSPrintHeaderAndFooter),
                    );
                }

                let print_op = unsafe { webview.printOperationWithPrintInfo(&print_info) };
                print_op.setShowsPrintPanel(false);
                print_op.setShowsProgressPanel(false);
                if let Some(view) = print_op.view() {
                    let frame = view.frame();
                    if frame.size.width <= 0.0 || frame.size.height <= 0.0 {
                        view.setFrame(NSRect::new(NSPoint::ZERO, target_size));
                    }
                }

                // Start the save-to-PDF operation and return to the run loop; AppKit writes the
                // file asynchronously, detected by waiting for the complete PDF on disk.
                unsafe {
                    print_op.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
                        ns_window,
                        None,
                        None,
                        ptr::null_mut(),
                    );
                }
                let _ = tx.send(Ok(()));
            })
            .map_err(|e| e.to_string())?;

        tauri::async_runtime::spawn_blocking(move || {
            rx.recv_timeout(Duration::from_secs(120))
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("Timed out while paginating the PDF: {e}"))??;

        let path = temp_path.to_path_buf();
        tauri::async_runtime::spawn_blocking(move || wait_for_finished_pdf(&path))
            .await
            .map_err(|e| e.to_string())?
    }

    /// Waits until AppKit's print operation has written a complete PDF to `path`.
    fn wait_for_finished_pdf(path: &Path) -> Result<(), String> {
        use std::io::{Read, Seek, SeekFrom};

        let deadline = std::time::Instant::now() + Duration::from_secs(120);
        loop {
            if let Ok(mut file) = std::fs::File::open(path) {
                let len = file.metadata().map(|meta| meta.len()).unwrap_or(0);
                if len > 8 {
                    let mut header = [0_u8; 5];
                    let mut tail = [0_u8; 64];
                    let start_ok = file.read_exact(&mut header).is_ok() && &header == b"%PDF-";
                    let tail_len = tail.len().min(len as usize);
                    let end_ok = file.seek(SeekFrom::End(-(tail_len as i64))).is_ok()
                        && file.read_exact(&mut tail[..tail_len]).is_ok()
                        && tail[..tail_len]
                            .windows(5)
                            .any(|window| window == b"%%EOF");
                    if start_ok && end_ok {
                        return Ok(());
                    }
                }
            }
            if std::time::Instant::now() >= deadline {
                return Err("Timed out while paginating the PDF.".to_string());
            }
            std::thread::sleep(Duration::from_millis(60));
        }
    }

    pub fn inspect_and_render_thumbnails_macos(
        pdf_path: &Path,
        start_page: usize,
        end_page: usize,
    ) -> Result<(usize, Vec<Option<String>>), String> {
        let cf_url = path_to_cfurl(pdf_path)?;
        let doc = CGPDFDocument::with_url(Some(&cf_url))
            .ok_or_else(|| "Could not open the generated PDF.".to_string())?;
        let page_count = CGPDFDocument::number_of_pages(Some(&doc));
        if page_count == 0 {
            return Err("Generated PDF contains no pages.".to_string());
        }

        let mut thumbnails = Vec::new();
        let actual_end = end_page.min(page_count);
        for page_num in start_page..=actual_end {
            let thumb = render_page_thumbnail(&doc, page_num, 260);
            thumbnails.push(thumb);
        }
        // Pad remaining indices with `None` when called on initial open so the UI knows total count.
        if start_page == 1 && actual_end < page_count {
            thumbnails.resize(page_count, None);
        }

        Ok((page_count, thumbnails))
    }

    fn render_pdf_page_encoded(
        doc: &CGPDFDocument,
        page_num: usize,
        pixel_width: usize,
        pixel_height: usize,
        format: ExportImageFormat,
        quality: f64,
        background_rgb: [f64; 3],
    ) -> Option<Vec<u8>> {
        let page = CGPDFDocument::page(Some(doc), page_num)?;
        let color_space = CGColorSpace::new_device_rgb()?;
        let alpha_info = match format {
            ExportImageFormat::Png => CGImageAlphaInfo::PremultipliedLast.0,
            ExportImageFormat::Jpg => CGImageAlphaInfo::NoneSkipLast.0,
        };
        let ctx = unsafe {
            CGBitmapContextCreate(
                ptr::null_mut(),
                pixel_width,
                pixel_height,
                8,
                pixel_width * 4,
                Some(&color_space),
                alpha_info,
            )
        }?;

        let rect = CGRect::new(
            CGPoint::ZERO,
            CGSize::new(pixel_width as f64, pixel_height as f64),
        );
        CGContext::set_rgb_fill_color(
            Some(&ctx),
            background_rgb[0],
            background_rgb[1],
            background_rgb[2],
            1.0,
        );
        CGContext::fill_rect(Some(&ctx), rect);

        let transform =
            CGPDFPage::drawing_transform(Some(&page), CGPDFBox::MediaBox, rect, 0, true);
        CGContext::save_g_state(Some(&ctx));
        CGContext::concat_ctm(Some(&ctx), transform);
        CGContext::draw_pdf_page(Some(&ctx), Some(&page));
        CGContext::restore_g_state(Some(&ctx));

        let cg_image = CGBitmapContextCreateImage(Some(&ctx))?;
        let rep = NSBitmapImageRep::initWithCGImage(NSBitmapImageRep::alloc(), &cg_image);
        let data = match format {
            ExportImageFormat::Png => {
                let empty_props = NSDictionary::new();
                unsafe {
                    rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &empty_props)
                }?
            }
            ExportImageFormat::Jpg => {
                let compression = NSNumber::new_f64(quality.clamp(0.1, 1.0));
                let props = unsafe {
                    NSDictionary::from_slices(
                        &[NSImageCompressionFactor],
                        &[&*compression as &AnyObject],
                    )
                };
                unsafe {
                    rep.representationUsingType_properties(NSBitmapImageFileType::JPEG, &props)
                }?
            }
        };
        Some(data.to_vec())
    }

    fn render_page_thumbnail(
        doc: &CGPDFDocument,
        page_num: usize,
        target_width: usize,
    ) -> Option<String> {
        let page = CGPDFDocument::page(Some(doc), page_num)?;
        let media_box = CGPDFPage::box_rect(Some(&page), CGPDFBox::MediaBox);
        if media_box.size.width <= 0.0 || media_box.size.height <= 0.0 {
            return None;
        }
        let aspect = media_box.size.height / media_box.size.width;
        let width = target_width.max(60);
        let height = ((width as f64) * aspect).round().clamp(60.0, 2400.0) as usize;
        let bytes = render_pdf_page_encoded(
            doc,
            page_num,
            width,
            height,
            ExportImageFormat::Jpg,
            0.85,
            [1.0, 1.0, 1.0],
        )?;
        Some(encode_data_url("image/jpeg", &bytes))
    }

    pub fn render_memory_pdf_thumbnail_macos(
        pdf_bytes: &[u8],
        target_width: usize,
        background_rgb: [f64; 3],
    ) -> Option<String> {
        let doc = open_pdf_from_bytes(pdf_bytes).ok()?;
        let page = CGPDFDocument::page(Some(&doc), 1)?;
        let media_box = CGPDFPage::box_rect(Some(&page), CGPDFBox::MediaBox);
        if media_box.size.width <= 0.0 || media_box.size.height <= 0.0 {
            return None;
        }
        let aspect = media_box.size.height / media_box.size.width;
        let width = target_width.max(80);
        let height = ((width as f64) * aspect).round().clamp(60.0, 4096.0) as usize;
        let bytes = render_pdf_page_encoded(
            &doc,
            1,
            width,
            height,
            ExportImageFormat::Jpg,
            0.86,
            background_rgb,
        )?;
        Some(encode_data_url("image/jpeg", &bytes))
    }

    pub fn rasterize_memory_pdf_to_file_macos(
        pdf_bytes: &[u8],
        dest_path: &Path,
        pixel_width: usize,
        pixel_height: usize,
        format: ExportImageFormat,
        quality: f64,
        background_rgb: [f64; 3],
    ) -> Result<(), String> {
        let doc = open_pdf_from_bytes(pdf_bytes)?;
        let encoded = render_pdf_page_encoded(
            &doc,
            1,
            pixel_width,
            pixel_height,
            format,
            quality,
            background_rgb,
        )
        .ok_or_else(|| "Could not rasterize the exported image.".to_string())?;
        std::fs::write(dest_path, encoded).map_err(|e| e.to_string())
    }

    pub fn render_pdf_pages_to_images_macos(
        src_path: &Path,
        dest_path: &Path,
        pages: &[usize],
        format: ExportImageFormat,
        scale: f64,
        quality: f64,
    ) -> Result<Vec<String>, String> {
        let src_url = path_to_cfurl(src_path)?;
        let doc = CGPDFDocument::with_url(Some(&src_url))
            .ok_or_else(|| "Could not open the paginated PDF.".to_string())?;
        let ext = format.extension();
        let mut written = Vec::with_capacity(pages.len());

        for &page_num in pages {
            let page = CGPDFDocument::page(Some(&doc), page_num)
                .ok_or_else(|| format!("Page {page_num} could not be read."))?;
            let media_box = CGPDFPage::box_rect(Some(&page), CGPDFBox::MediaBox);
            let (px_w, px_h, _) = clamped_image_dimensions(
                media_box.size.width.round().max(1.0) as usize,
                media_box.size.height.round().max(1.0) as usize,
                scale,
            );
            let encoded = render_pdf_page_encoded(
                &doc,
                page_num,
                px_w,
                px_h,
                format,
                quality,
                [1.0, 1.0, 1.0],
            )
            .ok_or_else(|| format!("Could not render page {page_num} as an image."))?;

            let target = paginated_image_output_path(dest_path, page_num, pages.len(), ext);
            std::fs::write(&target, encoded).map_err(|e| e.to_string())?;
            written.push(target.to_string_lossy().into_owned());
        }

        Ok(written)
    }

    pub fn extract_pdf_pages_macos(
        src_path: &Path,
        dest_path: &Path,
        pages: &[usize],
    ) -> Result<(), String> {
        let src_url = path_to_cfurl(src_path)?;
        let dest_url = path_to_cfurl(dest_path)?;
        let doc = CGPDFDocument::with_url(Some(&src_url))
            .ok_or_else(|| "Could not open the source PDF.".to_string())?;

        let ctx = unsafe { CGPDFContextCreateWithURL(Some(&dest_url), ptr::null(), None) }
            .ok_or_else(|| "Could not create the destination PDF file.".to_string())?;

        for &page_num in pages {
            let page = CGPDFDocument::page(Some(&doc), page_num)
                .ok_or_else(|| format!("Page {page_num} could not be read."))?;
            let media_box = CGPDFPage::box_rect(Some(&page), CGPDFBox::MediaBox);
            let target_box = CGRect::new(CGPoint::ZERO, media_box.size);

            let box_bytes = unsafe {
                std::slice::from_raw_parts(
                    &target_box as *const CGRect as *const u8,
                    std::mem::size_of::<CGRect>(),
                )
            };
            let box_data = CFData::from_bytes(box_bytes);
            let media_box_key: &CFString = unsafe { kCGPDFContextMediaBox };
            let page_info = CFDictionary::from_slices(&[media_box_key], &[&*box_data]);

            unsafe {
                CGPDFContextBeginPage(Some(&ctx), Some(page_info.as_opaque()));
            }
            let transform = CGPDFPage::drawing_transform(
                Some(&page),
                CGPDFBox::MediaBox,
                target_box,
                0,
                true,
            );
            CGContext::save_g_state(Some(&ctx));
            CGContext::concat_ctm(Some(&ctx), transform);
            CGContext::draw_pdf_page(Some(&ctx), Some(&page));
            CGContext::restore_g_state(Some(&ctx));
            CGPDFContextEndPage(Some(&ctx));
        }

        CGPDFContextClose(Some(&ctx));
        Ok(())
    }
}

#[cfg(target_os = "macos")]
use macos::{
    capture_webview_vector_pdf_macos, extract_pdf_pages_macos, generate_paginated_pdf_macos,
    inspect_and_render_thumbnails_macos, rasterize_memory_pdf_to_file_macos,
    render_memory_pdf_thumbnail_macos, render_pdf_pages_to_images_macos,
};

/// Render a hidden/staged compiled-book webview to a PDF file on disk (`DES-005`).
pub async fn export_compiled_window_to_pdf(
    window: &tauri::WebviewWindow,
    out_path: &Path,
    page_size: &str,
    orientation: &str,
) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        return macos::generate_paginated_pdf_macos(window, out_path, page_size, orientation, true).await;
    }
    #[cfg(windows)]
    {
        let _ = (page_size, orientation);
        return export_webview_pdf(window, out_path).await;
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = (window, out_path, page_size, orientation);
        Err("PDF compilation is not supported on this platform.".to_string())
    }
}

/// Render the webview's current page to `path` on Windows.
#[cfg(windows)]
pub async fn export_webview_pdf(
    window: &tauri::WebviewWindow,
    path: &Path,
) -> Result<(), String> {
    export_webview_pdf_inner(window, path, None).await
}

#[cfg(windows)]
async fn export_webview_pdf_with_ranges(
    window: &tauri::WebviewWindow,
    path: &Path,
    page_ranges: &str,
) -> Result<(), String> {
    export_webview_pdf_inner(window, path, Some(page_ranges)).await
}

#[cfg(windows)]
async fn export_webview_pdf_inner(
    window: &tauri::WebviewWindow,
    path: &Path,
    page_ranges: Option<&str>,
) -> Result<(), String> {
    use std::sync::mpsc::channel;
    use std::time::Duration;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Environment6, ICoreWebView2PrintSettings, ICoreWebView2PrintSettings2,
        ICoreWebView2_2, ICoreWebView2_7,
    };
    use webview2_com::PrintToPdfCompletedHandler;
    use windows::core::{Interface, PCWSTR};

    let (tx, rx) = channel::<Result<(), String>>();
    let path_string = path.to_string_lossy().into_owned();
    let ranges = page_ranges.map(|s| s.to_string());

    window
        .with_webview(move |platform| {
            let controller = platform.controller();
            let handler_tx = tx.clone();
            let result = (|| -> Result<(), String> {
                // SAFETY: the controller belongs to this live webview.
                let core = unsafe { controller.CoreWebView2() }.map_err(|error| error.to_string())?;
                let webview: ICoreWebView2_7 = core.cast().map_err(|error| error.to_string())?;

                let settings: Option<ICoreWebView2PrintSettings> = if let Some(ref range_str) = ranges {
                    let core2: ICoreWebView2_2 = core.cast().map_err(|e| e.to_string())?;
                    let env = unsafe { core2.Environment() }.map_err(|e| e.to_string())?;
                    let env6: ICoreWebView2Environment6 = env.cast().map_err(|e| e.to_string())?;
                    let s = unsafe { env6.CreatePrintSettings() }.map_err(|e| e.to_string())?;
                    if let Ok(s2) = s.cast::<ICoreWebView2PrintSettings2>() {
                        let wide_ranges: Vec<u16> =
                            range_str.encode_utf16().chain(std::iter::once(0)).collect();
                        unsafe { s2.SetPageRanges(PCWSTR::from_raw(wide_ranges.as_ptr())) }
                            .map_err(|e| e.to_string())?;
                    }
                    Some(s)
                } else {
                    None
                };

                let handler = PrintToPdfCompletedHandler::create(Box::new(
                    move |error_code, is_successful| {
                        let outcome = match error_code {
                            Ok(()) if is_successful => Ok(()),
                            Ok(()) => Err("WebView2 could not create the PDF".to_string()),
                            Err(error) => Err(error.message()),
                        };
                        let _ = handler_tx.send(outcome);
                        Ok(())
                    },
                ));
                let wide: Vec<u16> = path_string
                    .encode_utf16()
                    .chain(std::iter::once(0))
                    .collect();
                // SAFETY: the webview lives on this thread, `wide` outlives the call, and
                // WebView2 copies the path before returning.
                unsafe {
                    webview.PrintToPdf(PCWSTR::from_raw(wide.as_ptr()), settings.as_ref(), &handler)
                }
                .map_err(|error| error.to_string())
            })();

            if let Err(error) = result {
                let _ = tx.send(Err(error));
            }
        })
        .map_err(|error| error.to_string())?;

    tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(Duration::from_secs(120))
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| format!("timed out while creating the PDF: {error}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_selected_pages_validates_and_deduplicates() {
        assert_eq!(normalize_selected_pages(&[3, 1, 3, 2], 5).unwrap(), vec![1, 2, 3]);
        assert!(normalize_selected_pages(&[], 5).is_err());
        assert!(normalize_selected_pages(&[0], 5).is_err());
        assert!(normalize_selected_pages(&[6], 5).is_err());
    }

    #[test]
    fn format_page_ranges_compacts_consecutive_runs() {
        assert_eq!(format_page_ranges(&[1, 2, 3, 5, 7, 8]), "1-3,5,7-8");
        assert_eq!(format_page_ranges(&[4]), "4");
    }

    #[test]
    fn fallback_page_counter_ignores_pages_parent() {
        let sample = b"<< /Type /Pages /Count 2 /Kids [1 0 R 2 0 R] >> << /Type /Page >> << /Type /Page >>";
        assert_eq!(count_pdf_pages_fallback(sample), 2);
    }

    #[test]
    fn clamped_image_dimensions_respects_side_and_area_limits() {
        let (w1, h1, s1) = clamped_image_dimensions(900, 1200, 2.0);
        assert_eq!((w1, h1), (1800, 2400));
        assert!((s1 - 2.0).abs() < 1e-6);

        let (w2, h2, s2) = clamped_image_dimensions(900, 30_000, 2.0);
        assert!(w2 <= MAX_IMAGE_SIDE_PX && h2 <= MAX_IMAGE_SIDE_PX);
        assert!(w2 * h2 <= MAX_IMAGE_AREA_PX);
        assert!(s2 < 2.0);
    }

    #[test]
    fn parse_css_color_handles_hex_rgb_and_transparent() {
        assert_eq!(parse_css_color_rgb(Some("#000000")), [0.0, 0.0, 0.0]);
        assert_eq!(parse_css_color_rgb(Some("#fff")), [1.0, 1.0, 1.0]);
        assert_eq!(parse_css_color_rgb(Some("rgba(0, 0, 0, 0)")), [1.0, 1.0, 1.0]);
        assert_eq!(parse_css_color_rgb(None), [1.0, 1.0, 1.0]);
    }

    #[test]
    fn paginated_image_output_path_names_single_and_multi_page_cleanly() {
        let base = Path::new("/tmp/notes/Design Doc.png");
        assert_eq!(
            paginated_image_output_path(base, 1, 1, "jpg"),
            PathBuf::from("/tmp/notes/Design Doc.jpg")
        );
        assert_eq!(
            paginated_image_output_path(base, 3, 4, "jpg"),
            PathBuf::from("/tmp/notes/Design Doc-page-3.jpg")
        );
    }

    #[test]
    fn pdf_decorations_expand_tokens_and_inject_margin_boxes_and_watermark() {
        let deco = PdfDecorationOptions {
            header: "{bookTitle}".to_string(),
            footer: "{page} / {pages}".to_string(),
            header_align: "left".to_string(),
            footer_align: "right".to_string(),
            skip_first_page: true,
            watermark_text: "대외비".to_string(),
            watermark_opacity: 0.15,
            title: "테스트".to_string(),
            date: "2026-12-28".to_string(),
        };
        assert!(deco.has_decorations());
        assert_eq!(deco.expand_tokens("{title} {page}/{pages}", 2, 5), "테스트 2/5");
        let injected = inject_pdf_html_decorations(
            "<html><head></head><body><p>Body</p></body></html>",
            &deco,
        );
        assert!(injected.contains("@top-left"));
        assert!(injected.contains("@bottom-right"));
        assert!(injected.contains("counter(page)"));
        assert!(injected.contains("counter(pages)"));
        assert!(injected.contains("@page :first"));
        assert!(injected.contains("대외비"));
    }
}
