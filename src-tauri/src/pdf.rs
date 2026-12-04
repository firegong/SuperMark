//! Paginated PDF export with page thumbnails and per-page selection.
//!
//! Instead of capturing the scrolled viewport or a single unpaginated strip, the frontend lays the
//! full document out and the backend asks the platform webview to paginate it into a PDF
//! (`NSPrintOperation` on macOS, `PrintToPdf` on Windows). The user can preview pages, choose a
//! page range, and save the selected pages directly to the Markdown file's directory.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

static NEXT_EXPORT_ID: AtomicU64 = AtomicU64::new(1);

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfPrepareResponse {
    pub export_id: String,
    pub page_count: usize,
    pub thumbnails: Vec<Option<String>>,
}

struct TempPdfEntry {
    path: PathBuf,
    page_count: usize,
}

#[derive(Default)]
pub struct PdfExportStore {
    entries: Mutex<HashMap<String, TempPdfEntry>>,
}

impl PdfExportStore {
    fn insert(&self, path: PathBuf, page_count: usize) -> String {
        let id = NEXT_EXPORT_ID.fetch_add(1, Ordering::Relaxed);
        let export_id = format!("pdf-{id}-{}", std::process::id());
        if let Ok(mut guard) = self.entries.lock() {
            guard.insert(export_id.clone(), TempPdfEntry { path, page_count });
        }
        export_id
    }

    fn get(&self, export_id: &str) -> Option<(PathBuf, usize)> {
        let guard = self.entries.lock().ok()?;
        guard
            .get(export_id)
            .map(|entry| (entry.path.clone(), entry.page_count))
    }

    pub fn discard(&self, export_id: &str) {
        if let Ok(mut guard) = self.entries.lock() {
            if let Some(entry) = guard.remove(export_id) {
                let _ = std::fs::remove_file(entry.path);
            }
        }
    }
}

impl Drop for PdfExportStore {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.entries.lock() {
            for (_, entry) in guard.drain() {
                let _ = std::fs::remove_file(entry.path);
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
        generate_paginated_pdf_macos(window, &temp_path, &paper, &orient).await?;
        let pdf_path = temp_path.clone();
        let (page_count, thumbnails) = tauri::async_runtime::spawn_blocking(move || {
            inspect_and_render_thumbnails_macos(&pdf_path, 1, 40)
        })
        .await
        .map_err(|e| e.to_string())??;

        let export_id = store.insert(temp_path, page_count);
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
        let export_id = store.insert(temp_path, page_count);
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
        .get(export_id)
        .ok_or_else(|| "PDF export session expired. Please try again.".to_string())?;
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

/// Writes the selected 1-based pages from a prepared PDF to `dest_path`.
pub async fn save_selected_pdf_pages(
    window: &tauri::WebviewWindow,
    store: &PdfExportStore,
    export_id: &str,
    dest_path: &Path,
    pages: &[usize],
) -> Result<(), String> {
    let (src_path, page_count) = store
        .get(export_id)
        .ok_or_else(|| "PDF export session expired. Please try again.".to_string())?;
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
    use objc2::runtime::{AnyObject, ProtocolObject};
    use objc2::AnyThread;
    use objc2_app_kit::{
        NSBitmapImageFileType, NSBitmapImageRep, NSPaperOrientation, NSPrintHeaderAndFooter,
        NSPrintInfo, NSPrintJobSavingURL, NSPrintSaveJob, NSPrintingPaginationMode, NSWindow,
    };
    use objc2_core_foundation::{
        CFData, CFDictionary, CGPoint, CGRect, CFRetained, CGSize, CFString, CFURL,
    };
    use objc2_core_graphics::{
        CGBitmapContextCreate, CGBitmapContextCreateImage, CGColorSpace, CGContext, CGImageAlphaInfo,
        CGPDFBox, CGPDFContextBeginPage, CGPDFContextClose, CGPDFContextCreateWithURL,
        CGPDFContextEndPage, CGPDFDocument, CGPDFPage, kCGPDFContextMediaBox,
    };
    use objc2_foundation::{
        NSCopying, NSDictionary, NSNumber, NSPoint, NSRect, NSSize, NSString, NSURL,
    };
    use objc2_web_kit::WKWebView;
    use std::ptr;
    use std::sync::mpsc::channel;
    use std::time::Duration;

    fn base64_encode(input: &[u8]) -> String {
        const TABLE: &[u8; 64] =
            b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
        for chunk in input.chunks(3) {
            let b0 = chunk[0] as usize;
            let b1 = *chunk.get(1).unwrap_or(&0) as usize;
            let b2 = *chunk.get(2).unwrap_or(&0) as usize;
            out.push(TABLE[b0 >> 2] as char);
            out.push(TABLE[((b0 & 0x03) << 4) | (b1 >> 4)] as char);
            out.push(if chunk.len() > 1 {
                TABLE[((b1 & 0x0f) << 2) | (b2 >> 6)] as char
            } else {
                '='
            });
            out.push(if chunk.len() > 2 {
                TABLE[b2 & 0x3f] as char
            } else {
                '='
            });
        }
        out
    }

    fn path_to_cfurl(path: &Path) -> Result<CFRetained<CFURL>, String> {
        CFURL::from_file_path(path).ok_or_else(|| "Invalid file path for PDF.".to_string())
    }

    pub async fn generate_paginated_pdf_macos(
        window: &tauri::WebviewWindow,
        temp_path: &Path,
        paper_size: &str,
        orientation: &str,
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

                let (base_w, base_h) = match paper.as_str() {
                    "letter" => (612.0, 792.0),
                    _ => (595.28, 841.89),
                };
                // Keep the paper size in portrait dimensions: AppKit rotates the page for the
                // orientation. Swapping the size as well rotates it twice, which produced a
                // portrait PDF with the content squeezed into the middle.
                let target_size = NSSize::new(base_w, base_h);
                print_info.setPaperSize(target_size);
                print_info.setOrientation(if landscape {
                    NSPaperOrientation::Landscape
                } else {
                    NSPaperOrientation::Portrait
                });
                print_info.setTopMargin(36.0);
                print_info.setBottomMargin(36.0);
                print_info.setLeftMargin(36.0);
                print_info.setRightMargin(36.0);
                print_info.setHorizontallyCentered(false);
                print_info.setVerticallyCentered(false);
                print_info.setHorizontalPagination(NSPrintingPaginationMode::Fit);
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
                // file and runs the operation on its own thread. A completion delegate was
                // called on that thread and crashed inside the Rust channel it signalled, so
                // completion is detected by waiting for the finished file instead.
                unsafe {
                    print_op.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
                        ns_window,
                        None,
                        None,
                        std::ptr::null_mut(),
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

        // The operation runs asynchronously; the file appearing means it finished.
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
            std::thread::sleep(Duration::from_millis(100));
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

    fn render_page_thumbnail(doc: &CGPDFDocument, page_num: usize, target_width: usize) -> Option<String> {
        let page = CGPDFDocument::page(Some(doc), page_num)?;
        let media_box = CGPDFPage::box_rect(Some(&page), CGPDFBox::MediaBox);
        if media_box.size.width <= 0.0 || media_box.size.height <= 0.0 {
            return None;
        }

        let aspect = media_box.size.height / media_box.size.width;
        let width = target_width.max(60);
        let height = ((width as f64) * aspect).round().max(60.0) as usize;

        let color_space = CGColorSpace::new_device_rgb()?;
        let ctx = unsafe {
            CGBitmapContextCreate(
                ptr::null_mut(),
                width,
                height,
                8,
                width * 4,
                Some(&color_space),
                CGImageAlphaInfo::PremultipliedLast.0,
            )
        }?;

        let rect = CGRect::new(
            CGPoint::ZERO,
            CGSize::new(width as f64, height as f64),
        );
        CGContext::set_rgb_fill_color(Some(&ctx), 1.0, 1.0, 1.0, 1.0);
        CGContext::fill_rect(Some(&ctx), rect);

        let transform = CGPDFPage::drawing_transform(Some(&page), CGPDFBox::MediaBox, rect, 0, true);
        CGContext::save_g_state(Some(&ctx));
        CGContext::concat_ctm(Some(&ctx), transform);
        CGContext::draw_pdf_page(Some(&ctx), Some(&page));
        CGContext::restore_g_state(Some(&ctx));

        let cg_image = CGBitmapContextCreateImage(Some(&ctx))?;
        let rep = NSBitmapImageRep::initWithCGImage(NSBitmapImageRep::alloc(), &cg_image);
        let empty_props = NSDictionary::new();
        let png_data = unsafe {
            rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &empty_props)
        }?;
        let bytes = png_data.to_vec();
        Some(format!("data:image/png;base64,{}", base64_encode(&bytes)))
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
use macos::{extract_pdf_pages_macos, generate_paginated_pdf_macos, inspect_and_render_thumbnails_macos};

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
}
