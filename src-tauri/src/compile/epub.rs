//! Native zero-Pandoc EPUB 3.3 archive builder (`DES-005`, `M11.2`).

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use std::io::{Cursor, Write};
use std::time::{SystemTime, UNIX_EPOCH};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BookMetadata {
    pub title: String,
    #[serde(default)]
    pub subtitle: String,
    #[serde(default)]
    pub authors: Vec<String>,
    #[serde(default = "default_lang")]
    pub language: String,
    #[serde(default)]
    pub publisher: String,
    #[serde(default)]
    pub identifier: String,
    #[serde(default)]
    pub date: String,
    #[serde(default)]
    pub rights: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub subjects: Vec<String>,
    #[serde(default = "default_direction")]
    pub reading_direction: String,
    pub cover_image: Option<String>,
}

fn default_lang() -> String {
    "ko".to_string()
}

fn default_direction() -> String {
    "default".to_string()
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EpubNavItem {
    pub id: String,
    pub title: String,
    pub href: String,
    pub level: usize,
    #[serde(default)]
    pub children: Vec<EpubNavItem>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EpubSectionPayload {
    pub id: String,
    pub file_name: String,
    pub title: String,
    pub xhtml_body: String,
    #[serde(default)]
    pub has_mathml: bool,
    #[serde(default)]
    pub has_svg: bool,
    #[serde(default = "default_true")]
    pub linear: bool,
    pub epub_type: Option<String>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileAssetPayload {
    pub id: String,
    pub file_name: String,
    pub mime_type: String,
    pub base64_data: String,
    #[serde(default)]
    pub is_cover: bool,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EpubPackagePayload {
    #[serde(default = "default_epub_version")]
    pub epub_version: String,
    pub metadata: BookMetadata,
    #[serde(default)]
    pub css: String,
    pub cover: Option<CompileAssetPayload>,
    pub title_page_html: Option<String>,
    #[serde(default = "default_toc_title")]
    pub toc_title: String,
    #[serde(default)]
    pub include_cover_page: bool,
    #[serde(default = "default_true")]
    pub include_title_page: bool,
    #[serde(default = "default_true")]
    pub include_toc_page: bool,
    #[serde(default)]
    pub nav_items: Vec<EpubNavItem>,
    #[serde(default)]
    pub sections: Vec<EpubSectionPayload>,
    #[serde(default)]
    pub assets: Vec<CompileAssetPayload>,
    #[serde(default = "default_file_name")]
    pub suggested_file_name: String,
}

fn default_epub_version() -> String {
    "3".to_string()
}

fn default_toc_title() -> String {
    "목차".to_string()
}

fn default_file_name() -> String {
    "book.epub".to_string()
}

pub fn escape_xml(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            c => out.push(c),
        }
    }
    out
}

pub fn sanitize_archive_path(raw: &str) -> Result<String, String> {
    if raw.contains('\\') || raw.starts_with('/') {
        return Err(format!("Unsafe archive entry path: {raw}"));
    }
    let mut parts = Vec::new();
    for segment in raw.split('/') {
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".." {
            return Err(format!("Unsafe archive traversal path: {raw}"));
        }
        parts.push(segment);
    }
    if parts.is_empty() {
        return Err("Empty archive entry path".to_string());
    }
    Ok(parts.join("/"))
}

fn iso_utc_now() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    // Civil date conversion (Howard Hinnant's algorithm) without adding chrono dependency.
    let z = (secs / 86_400) as i64 + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let mut y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    if m <= 2 {
        y += 1;
    }
    let rem = secs % 86_400;
    let h = rem / 3600;
    let min = (rem % 3600) / 60;
    let s = rem % 60;
    format!("{y:04}-{m:02}-{d:02}T{h:02}:{min:02}:{s:02}Z")
}

fn is_precompressed_media(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    lower.ends_with(".png")
        || lower.ends_with(".jpg")
        || lower.ends_with(".jpeg")
        || lower.ends_with(".webp")
        || lower.ends_with(".woff2")
}

fn wrap_xhtml(title: &str, lang: &str, body_html: &str, epub_type: Option<&str>, is_epub2: bool) -> String {
    let lang_esc = escape_xml(if lang.trim().is_empty() { "ko" } else { lang.trim() });
    let title_esc = escape_xml(title);
    if is_epub2 {
        return format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
<!DOCTYPE html PUBLIC \"-//W3C//DTD XHTML 1.1//EN\" \"http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd\">\n\
<html xmlns=\"http://www.w3.org/1999/xhtml\" xml:lang=\"{lang_esc}\">\n\
<head>\n\
  <meta http-equiv=\"Content-Type\" content=\"application/xhtml+xml; charset=utf-8\" />\n\
  <title>{title_esc}</title>\n\
  <link rel=\"stylesheet\" type=\"text/css\" href=\"styles/book.css\" />\n\
</head>\n\
<body>\n\
{body_html}\n\
</body>\n\
</html>\n"
        );
    }
    let body_attr = match epub_type {
        Some(t) if !t.trim().is_empty() => format!(" epub:type=\"{}\"", escape_xml(t)),
        _ => String::new(),
    };
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
<!DOCTYPE html>\n\
<html xmlns=\"http://www.w3.org/1999/xhtml\" xmlns:epub=\"http://www.idpf.org/2007/ops\" xml:lang=\"{lang_esc}\" lang=\"{lang_esc}\">\n\
<head>\n\
  <meta charset=\"utf-8\" />\n\
  <title>{title_esc}</title>\n\
  <link rel=\"stylesheet\" type=\"text/css\" href=\"styles/book.css\" />\n\
</head>\n\
<body{body_attr}>\n\
{body_html}\n\
</body>\n\
</html>\n"
    )
}

fn render_nav_list(items: &[EpubNavItem]) -> String {
    let mut out = String::from("<ol>\n");
    for item in items {
        out.push_str(&format!(
            "  <li><a href=\"{}\">{}</a>",
            escape_xml(&item.href),
            escape_xml(&item.title)
        ));
        if !item.children.is_empty() {
            out.push('\n');
            out.push_str(&render_nav_list(&item.children));
        }
        out.push_str("</li>\n");
    }
    out.push_str("</ol>\n");
    out
}

fn build_epub2_toc_xhtml(payload: &EpubPackagePayload) -> String {
    let lang = if payload.metadata.language.trim().is_empty() {
        "ko"
    } else {
        payload.metadata.language.trim()
    };
    let toc_title = escape_xml(&payload.toc_title);
    let list_html = render_nav_list(&payload.nav_items);
    let body = format!("<div id=\"toc\">\n  <h1>{toc_title}</h1>\n{list_html}</div>");
    wrap_xhtml(&payload.toc_title, lang, &body, None, true)
}

fn build_nav_xhtml(payload: &EpubPackagePayload) -> String {
    let lang = if payload.metadata.language.trim().is_empty() {
        "ko"
    } else {
        payload.metadata.language.trim()
    };
    let toc_title = escape_xml(&payload.toc_title);
    let list_html = render_nav_list(&payload.nav_items);
    let mut landmarks = Vec::new();
    if payload.include_cover_page && payload.cover.is_some() {
        landmarks.push("  <li><a epub:type=\"cover\" href=\"cover.xhtml\">Cover</a></li>");
    }
    if payload.include_toc_page {
        landmarks.push("  <li><a epub:type=\"toc\" href=\"nav.xhtml\">Contents</a></li>");
    }
    if let Some(first_sec) = payload.sections.first() {
        landmarks.push("  <li><a epub:type=\"bodymatter\" href=\"__FIRST__\">Start Reading</a></li>");
        let joined = landmarks.join("\n").replace("__FIRST__", &escape_xml(&first_sec.file_name));
        let body = format!(
            "<nav epub:type=\"toc\" id=\"toc\">\n  <h1>{toc_title}</h1>\n{list_html}</nav>\n\
<nav epub:type=\"landmarks\" hidden=\"hidden\">\n  <h2>Landmarks</h2>\n  <ol>\n{joined}\n  </ol>\n</nav>"
        );
        return wrap_xhtml(&payload.toc_title, lang, &body, None, false);
    }
    let body = format!("<nav epub:type=\"toc\" id=\"toc\">\n  <h1>{toc_title}</h1>\n{list_html}</nav>");
    wrap_xhtml(&payload.toc_title, lang, &body, None, false)
}

fn max_nav_depth(items: &[EpubNavItem]) -> usize {
    let mut best = 0usize;
    for item in items {
        let child_depth = max_nav_depth(&item.children);
        let total = 1 + child_depth;
        if total > best {
            best = total;
        }
    }
    best
}

fn render_ncx_nav_points(items: &[EpubNavItem], play_order: &mut usize, indent: usize) -> String {
    let pad = " ".repeat(indent);
    let mut out = String::new();
    for item in items {
        *play_order += 1;
        let current = *play_order;
        out.push_str(&format!(
            "{pad}<navPoint id=\"navPoint-{current}\" playOrder=\"{current}\">\n\
{pad}  <navLabel><text>{}</text></navLabel>\n\
{pad}  <content src=\"{}\"/>\n",
            escape_xml(&item.title),
            escape_xml(&item.href),
        ));
        if !item.children.is_empty() {
            out.push_str(&render_ncx_nav_points(&item.children, play_order, indent + 2));
        }
        out.push_str(&format!("{pad}</navPoint>\n"));
    }
    out
}

fn build_toc_ncx(payload: &EpubPackagePayload, identifier: &str) -> String {
    let mut play_order = 0usize;
    let nav_points = render_ncx_nav_points(&payload.nav_items, &mut play_order, 4);
    let depth = max_nav_depth(&payload.nav_items).max(1);
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
<ncx xmlns=\"http://www.daisy.org/z3986/2005/ncx/\" version=\"2005-1\">\n\
  <head>\n\
    <meta name=\"dtb:uid\" content=\"{}\"/>\n\
    <meta name=\"dtb:depth\" content=\"{depth}\"/>\n\
    <meta name=\"dtb:totalPageCount\" content=\"0\"/>\n\
    <meta name=\"dtb:maxPageNumber\" content=\"0\"/>\n\
  </head>\n\
  <docTitle><text>{}</text></docTitle>\n\
  <navMap>\n\
{nav_points}\
  </navMap>\n\
</ncx>\n",
        escape_xml(identifier),
        escape_xml(&payload.metadata.title),
    )
}

fn build_content_opf(payload: &EpubPackagePayload, identifier: &str, modified: &str, is_epub2: bool) -> String {
    let meta = &payload.metadata;
    let lang = if meta.language.trim().is_empty() {
        "ko"
    } else {
        meta.language.trim()
    };

    let mut metadata_xml = String::new();
    if is_epub2 {
        metadata_xml.push_str(&format!(
            "    <dc:identifier id=\"book-id\" opf:scheme=\"UUID\">{}</dc:identifier>\n",
            escape_xml(identifier)
        ));
    } else {
        metadata_xml.push_str(&format!(
            "    <dc:identifier id=\"book-id\">{}</dc:identifier>\n",
            escape_xml(identifier)
        ));
    }
    metadata_xml.push_str(&format!("    <dc:title>{}</dc:title>\n", escape_xml(&meta.title)));
    metadata_xml.push_str(&format!("    <dc:language>{}</dc:language>\n", escape_xml(lang)));
    for author in &meta.authors {
        if !author.trim().is_empty() {
            metadata_xml.push_str(&format!(
                "    <dc:creator>{}</dc:creator>\n",
                escape_xml(author.trim())
            ));
        }
    }
    if !meta.publisher.trim().is_empty() {
        metadata_xml.push_str(&format!(
            "    <dc:publisher>{}</dc:publisher>\n",
            escape_xml(meta.publisher.trim())
        ));
    }
    if !meta.rights.trim().is_empty() {
        metadata_xml.push_str(&format!(
            "    <dc:rights>{}</dc:rights>\n",
            escape_xml(meta.rights.trim())
        ));
    }
    if !meta.description.trim().is_empty() {
        metadata_xml.push_str(&format!(
            "    <dc:description>{}</dc:description>\n",
            escape_xml(meta.description.trim())
        ));
    }
    if !meta.date.trim().is_empty() {
        metadata_xml.push_str(&format!(
            "    <dc:date>{}</dc:date>\n",
            escape_xml(meta.date.trim())
        ));
    }
    for subject in &meta.subjects {
        if !subject.trim().is_empty() {
            metadata_xml.push_str(&format!(
                "    <dc:subject>{}</dc:subject>\n",
                escape_xml(subject.trim())
            ));
        }
    }
    if is_epub2 {
        if payload.cover.is_some() {
            metadata_xml.push_str("    <meta name=\"cover\" content=\"cover-img\"/>\n");
        }
    } else {
        metadata_xml.push_str(&format!(
            "    <meta property=\"dcterms:modified\">{modified}</meta>\n"
        ));
    }

    let mut manifest_xml = String::new();
    let mut spine_xml = String::new();
    if is_epub2 {
        if payload.include_toc_page {
            manifest_xml.push_str(
                "    <item id=\"toc-page\" href=\"toc.xhtml\" media-type=\"application/xhtml+xml\"/>\n",
            );
        }
    } else {
        manifest_xml.push_str(
            "    <item id=\"nav\" href=\"nav.xhtml\" media-type=\"application/xhtml+xml\" properties=\"nav\"/>\n",
        );
    }
    manifest_xml.push_str(
        "    <item id=\"ncx\" href=\"toc.ncx\" media-type=\"application/x-dtbncx+xml\"/>\n",
    );
    manifest_xml.push_str(
        "    <item id=\"css\" href=\"styles/book.css\" media-type=\"text/css\"/>\n",
    );

    if let Some(cover) = &payload.cover {
        if is_epub2 {
            manifest_xml.push_str(&format!(
                "    <item id=\"cover-img\" href=\"{}\" media-type=\"{}\"/>\n",
                escape_xml(&cover.file_name),
                escape_xml(&cover.mime_type)
            ));
        } else {
            manifest_xml.push_str(&format!(
                "    <item id=\"cover-img\" href=\"{}\" media-type=\"{}\" properties=\"cover-image\"/>\n",
                escape_xml(&cover.file_name),
                escape_xml(&cover.mime_type)
            ));
        }
        if payload.include_cover_page {
            manifest_xml.push_str(
                "    <item id=\"cover-page\" href=\"cover.xhtml\" media-type=\"application/xhtml+xml\"/>\n",
            );
            spine_xml.push_str("    <itemref idref=\"cover-page\" linear=\"yes\"/>\n");
        }
    }

    if payload.include_title_page && payload.title_page_html.is_some() {
        manifest_xml.push_str(
            "    <item id=\"title-page\" href=\"titlepage.xhtml\" media-type=\"application/xhtml+xml\"/>\n",
        );
        spine_xml.push_str("    <itemref idref=\"title-page\" linear=\"yes\"/>\n");
    }

    if payload.include_toc_page {
        if is_epub2 {
            spine_xml.push_str("    <itemref idref=\"toc-page\" linear=\"yes\"/>\n");
        } else {
            spine_xml.push_str("    <itemref idref=\"nav\" linear=\"yes\"/>\n");
        }
    }

    for sec in &payload.sections {
        let prop_attr = if is_epub2 {
            String::new()
        } else {
            let mut props = Vec::new();
            if sec.has_mathml {
                props.push("mathml");
            }
            if sec.has_svg {
                props.push("svg");
            }
            if props.is_empty() {
                String::new()
            } else {
                format!(" properties=\"{}\"", props.join(" "))
            }
        };
        manifest_xml.push_str(&format!(
            "    <item id=\"{}\" href=\"{}\" media-type=\"application/xhtml+xml\"{prop_attr}/>\n",
            escape_xml(&sec.id),
            escape_xml(&sec.file_name)
        ));
        spine_xml.push_str(&format!(
            "    <itemref idref=\"{}\" linear=\"{}\"/>\n",
            escape_xml(&sec.id),
            if sec.linear { "yes" } else { "no" }
        ));
    }

    for asset in &payload.assets {
        manifest_xml.push_str(&format!(
            "    <item id=\"{}\" href=\"{}\" media-type=\"{}\"/>\n",
            escape_xml(&asset.id),
            escape_xml(&asset.file_name),
            escape_xml(&asset.mime_type)
        ));
    }

    let ppd = match meta.reading_direction.as_str() {
        "ltr" => " page-progression-direction=\"ltr\"",
        "rtl" => " page-progression-direction=\"rtl\"",
        _ => "",
    };

    if is_epub2 {
        let mut guide_items = Vec::new();
        if payload.include_cover_page && payload.cover.is_some() {
            guide_items.push("    <reference type=\"cover\" title=\"Cover\" href=\"cover.xhtml\"/>".to_string());
        }
        if payload.include_toc_page {
            guide_items.push(format!(
                "    <reference type=\"toc\" title=\"{}\" href=\"toc.xhtml\"/>",
                escape_xml(&payload.toc_title)
            ));
        }
        if let Some(first_sec) = payload.sections.first() {
            guide_items.push(format!(
                "    <reference type=\"text\" title=\"Start Reading\" href=\"{}\"/>",
                escape_xml(&first_sec.file_name)
            ));
        }
        let guide_xml = if guide_items.is_empty() {
            String::new()
        } else {
            format!("  <guide>\n{}\n  </guide>\n", guide_items.join("\n"))
        };
        return format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
<package xmlns=\"http://www.idpf.org/2007/opf\" version=\"2.0\" unique-identifier=\"book-id\">\n\
  <metadata xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:opf=\"http://www.idpf.org/2007/opf\">\n\
{metadata_xml}\
  </metadata>\n\
  <manifest>\n\
{manifest_xml}\
  </manifest>\n\
  <spine toc=\"ncx\">\n\
{spine_xml}\
  </spine>\n\
{guide_xml}\
</package>\n"
        );
    }

    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
<package xmlns=\"http://www.idpf.org/2007/opf\" version=\"3.0\" unique-identifier=\"book-id\" xml:lang=\"{}\">\n\
  <metadata xmlns:dc=\"http://purl.org/dc/elements/1.1/\">\n\
{metadata_xml}\
  </metadata>\n\
  <manifest>\n\
{manifest_xml}\
  </manifest>\n\
  <spine toc=\"ncx\"{ppd}>\n\
{spine_xml}\
  </spine>\n\
</package>\n",
        escape_xml(lang)
    )
}

pub fn build_epub_bytes(payload: &EpubPackagePayload) -> Result<(Vec<u8>, Vec<String>), String> {
    let mut warnings = Vec::new();
    let identifier = if payload.metadata.identifier.trim().is_empty() {
        format!(
            "urn:uuid:supermark-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(1)
        )
    } else {
        payload.metadata.identifier.trim().to_string()
    };
    let modified = iso_utc_now();
    let lang = if payload.metadata.language.trim().is_empty() {
        "ko"
    } else {
        payload.metadata.language.trim()
    };

    let is_epub2 = payload.epub_version.trim() == "2";
    let mut buffer = Vec::new();
    {
        let mut zip = ZipWriter::new(Cursor::new(&mut buffer));

        // EPUB spec requires `mimetype` as the very first entry, stored uncompressed with no extra field.
        let mimetype_opts = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
        zip.start_file("mimetype", mimetype_opts)
            .map_err(|e| format!("Failed to write mimetype header: {e}"))?;
        zip.write_all(b"application/epub+zip")
            .map_err(|e| format!("Failed to write mimetype body: {e}"))?;

        let deflate_opts =
            SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        let store_opts = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);

        let container_xml = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
<container version=\"1.0\" xmlns=\"urn:oasis:names:tc:opendocument:xmlns:container\">\n\
  <rootfiles>\n\
    <rootfile full-path=\"OEBPS/content.opf\" media-type=\"application/oebps-package+xml\"/>\n\
  </rootfiles>\n\
</container>\n";
        zip.start_file("META-INF/container.xml", deflate_opts)
            .map_err(|e| e.to_string())?;
        zip.write_all(container_xml.as_bytes())
            .map_err(|e| e.to_string())?;

        let opf = build_content_opf(payload, &identifier, &modified, is_epub2);
        zip.start_file("OEBPS/content.opf", deflate_opts)
            .map_err(|e| e.to_string())?;
        zip.write_all(opf.as_bytes()).map_err(|e| e.to_string())?;

        if is_epub2 {
            if payload.include_toc_page {
                let toc_xhtml = build_epub2_toc_xhtml(payload);
                zip.start_file("OEBPS/toc.xhtml", deflate_opts)
                    .map_err(|e| e.to_string())?;
                zip.write_all(toc_xhtml.as_bytes()).map_err(|e| e.to_string())?;
            }
        } else {
            let nav_xhtml = build_nav_xhtml(payload);
            zip.start_file("OEBPS/nav.xhtml", deflate_opts)
                .map_err(|e| e.to_string())?;
            zip.write_all(nav_xhtml.as_bytes())
                .map_err(|e| e.to_string())?;
        }

        let ncx = build_toc_ncx(payload, &identifier);
        zip.start_file("OEBPS/toc.ncx", deflate_opts)
            .map_err(|e| e.to_string())?;
        zip.write_all(ncx.as_bytes()).map_err(|e| e.to_string())?;

        zip.start_file("OEBPS/styles/book.css", deflate_opts)
            .map_err(|e| e.to_string())?;
        zip.write_all(payload.css.as_bytes())
            .map_err(|e| e.to_string())?;

        if let Some(cover) = &payload.cover {
            let safe_rel = sanitize_archive_path(&cover.file_name)?;
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(cover.base64_data.trim())
                .map_err(|e| format!("Invalid cover image data: {e}"))?;
            let opts = if is_precompressed_media(&safe_rel) {
                store_opts
            } else {
                deflate_opts
            };
            zip.start_file(format!("OEBPS/{safe_rel}"), opts)
                .map_err(|e| e.to_string())?;
            zip.write_all(&bytes).map_err(|e| e.to_string())?;

            if payload.include_cover_page {
                let cover_body = format!(
                    "<div class=\"sm-cover\"><img src=\"{}\" alt=\"{}\" /></div>",
                    escape_xml(&safe_rel),
                    escape_xml(&payload.metadata.title)
                );
                let cover_xhtml = wrap_xhtml("Cover", lang, &cover_body, Some("cover"), is_epub2);
                zip.start_file("OEBPS/cover.xhtml", deflate_opts)
                    .map_err(|e| e.to_string())?;
                zip.write_all(cover_xhtml.as_bytes())
                    .map_err(|e| e.to_string())?;
            }
        }

        if payload.include_title_page {
            if let Some(title_html) = &payload.title_page_html {
                let title_xhtml =
                    wrap_xhtml(&payload.metadata.title, lang, title_html, Some("titlepage"), is_epub2);
                zip.start_file("OEBPS/titlepage.xhtml", deflate_opts)
                    .map_err(|e| e.to_string())?;
                zip.write_all(title_xhtml.as_bytes())
                    .map_err(|e| e.to_string())?;
            }
        }

        for sec in &payload.sections {
            let safe_rel = sanitize_archive_path(&sec.file_name)?;
            let doc = wrap_xhtml(&sec.title, lang, &sec.xhtml_body, sec.epub_type.as_deref(), is_epub2);
            zip.start_file(format!("OEBPS/{safe_rel}"), deflate_opts)
                .map_err(|e| e.to_string())?;
            zip.write_all(doc.as_bytes()).map_err(|e| e.to_string())?;
        }

        for asset in &payload.assets {
            let safe_rel = sanitize_archive_path(&asset.file_name)?;
            match base64::engine::general_purpose::STANDARD.decode(asset.base64_data.trim()) {
                Ok(bytes) => {
                    let opts = if is_precompressed_media(&safe_rel) {
                        store_opts
                    } else {
                        deflate_opts
                    };
                    zip.start_file(format!("OEBPS/{safe_rel}"), opts)
                        .map_err(|e| e.to_string())?;
                    zip.write_all(&bytes).map_err(|e| e.to_string())?;
                }
                Err(err) => {
                    warnings.push(format!("Skipped invalid asset '{}': {err}", asset.file_name));
                }
            }
        }

        zip.finish().map_err(|e| format!("Failed to finalize EPUB: {e}"))?;
    }

    Ok((buffer, warnings))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;
    use zip::ZipArchive;

    fn sample_payload() -> EpubPackagePayload {
        EpubPackagePayload {
            epub_version: "3".to_string(),
            metadata: BookMetadata {
                title: "슈퍼마크 가이드".to_string(),
                subtitle: "전자책 컴파일 테스트".to_string(),
                authors: vec!["홍길동".to_string()],
                language: "ko".to_string(),
                publisher: "GK Software & Press".to_string(),
                identifier: "urn:uuid:12345678-1234-4123-8123-1234567890ab".to_string(),
                date: "2026-12-28".to_string(),
                rights: "© 2026".to_string(),
                description: "테스트 책".to_string(),
                subjects: vec!["Markdown".to_string()],
                reading_direction: "ltr".to_string(),
                cover_image: Some("images/cover.png".to_string()),
            },
            css: "body { line-height: 1.7; }".to_string(),
            cover: Some(CompileAssetPayload {
                id: "cover-image".to_string(),
                file_name: "images/cover.png".to_string(),
                mime_type: "image/png".to_string(),
                base64_data: base64::engine::general_purpose::STANDARD.encode(b"\x89PNG\r\n\x1a\n"),
                is_cover: true,
            }),
            title_page_html: Some("<h1>슈퍼마크 가이드</h1>".to_string()),
            toc_title: "목차".to_string(),
            include_cover_page: true,
            include_title_page: true,
            include_toc_page: true,
            nav_items: vec![EpubNavItem {
                id: "sec-001".to_string(),
                title: "제1장. 시작".to_string(),
                href: "sec-001.xhtml".to_string(),
                level: 1,
                children: vec![],
            }],
            sections: vec![EpubSectionPayload {
                id: "sec-001".to_string(),
                file_name: "sec-001.xhtml".to_string(),
                title: "제1장. 시작".to_string(),
                xhtml_body: "<h1>제1장. 시작</h1><p>수식: <math xmlns=\"http://www.w3.org/1998/Math/MathML\"><mi>x</mi></math></p>".to_string(),
                has_mathml: true,
                has_svg: false,
                linear: true,
                epub_type: Some("bodymatter".to_string()),
            }],
            assets: vec![],
            suggested_file_name: "guide.epub".to_string(),
        }
    }

    #[test]
    fn epub_starts_with_uncompressed_mimetype() {
        let (bytes, warnings) = build_epub_bytes(&sample_payload()).expect("build epub");
        assert!(warnings.is_empty());
        // Local file header starts at byte 0 with "PK\x03\x04" and compression method 0.
        assert_eq!(&bytes[0..4], b"PK\x03\x04");
        assert_eq!(&bytes[8..10], &[0, 0]);

        let mut archive = ZipArchive::new(Cursor::new(bytes)).expect("open zip");
        let mut first = archive.by_index(0).expect("first entry");
        assert_eq!(first.name(), "mimetype");
        assert_eq!(first.compression(), CompressionMethod::Stored);
        let mut mime = String::new();
        first.read_to_string(&mut mime).expect("read mimetype");
        assert_eq!(mime, "application/epub+zip");
    }

    #[test]
    fn epub_contains_required_metadata_and_properties() {
        let (bytes, _) = build_epub_bytes(&sample_payload()).expect("build epub");
        let mut archive = ZipArchive::new(Cursor::new(bytes)).expect("open zip");

        let mut opf = String::new();
        archive
            .by_name("OEBPS/content.opf")
            .expect("opf")
            .read_to_string(&mut opf)
            .expect("read opf");
        assert!(opf.contains("<dc:title>슈퍼마크 가이드</dc:title>"));
        assert!(opf.contains("<dc:creator>홍길동</dc:creator>"));
        assert!(opf.contains("properties=\"nav\""));
        assert!(opf.contains("properties=\"cover-image\""));
        assert!(opf.contains("properties=\"mathml\""));
        assert!(opf.contains("page-progression-direction=\"ltr\""));

        let mut nav = String::new();
        archive
            .by_name("OEBPS/nav.xhtml")
            .expect("nav")
            .read_to_string(&mut nav)
            .expect("read nav");
        assert!(nav.contains("제1장. 시작"));

        assert!(archive.by_name("META-INF/container.xml").is_ok());
        assert!(archive.by_name("OEBPS/toc.ncx").is_ok());
        assert!(archive.by_name("OEBPS/cover.xhtml").is_ok());
        assert!(archive.by_name("OEBPS/titlepage.xhtml").is_ok());
        assert!(archive.by_name("OEBPS/styles/book.css").is_ok());
    }

    #[test]
    fn epub2_builds_valid_opf2_and_xhtml11() {
        let mut p = sample_payload();
        p.epub_version = "2".to_string();
        let (bytes, warnings) = build_epub_bytes(&p).expect("build epub2");
        assert!(warnings.is_empty());
        let mut archive = ZipArchive::new(Cursor::new(bytes)).expect("open zip");

        let mut opf = String::new();
        archive.by_name("OEBPS/content.opf").expect("opf").read_to_string(&mut opf).unwrap();
        assert!(opf.contains("version=\"2.0\""));
        assert!(opf.contains("<meta name=\"cover\" content=\"cover-img\"/>"));
        assert!(opf.contains("<guide>"));
        assert!(!opf.contains("dcterms:modified"));
        assert!(!opf.contains("properties="));

        let mut sec = String::new();
        archive.by_name("OEBPS/sec-001.xhtml").expect("sec").read_to_string(&mut sec).unwrap();
        assert!(sec.contains("XHTML 1.1"));
        assert!(!sec.contains("epub:type="));

        assert!(archive.by_name("OEBPS/toc.xhtml").is_ok());
        assert!(archive.by_name("OEBPS/nav.xhtml").is_err());
    }

    #[test]
    fn nested_nav_items_produce_nested_ncx_and_dynamic_depth() {
        let mut p = sample_payload();
        p.nav_items = vec![EpubNavItem {
            id: "sec-001".to_string(),
            title: "제1장".to_string(),
            href: "sec-001.xhtml#ch1".to_string(),
            level: 1,
            children: vec![EpubNavItem {
                id: "sec-001-a".to_string(),
                title: "1.1 절".to_string(),
                href: "sec-001.xhtml#s11".to_string(),
                level: 2,
                children: vec![EpubNavItem {
                    id: "sec-001-a-1".to_string(),
                    title: "1.1.1 항".to_string(),
                    href: "sec-001.xhtml#s111".to_string(),
                    level: 3,
                    children: vec![],
                }],
            }],
        }];
        let (bytes, _) = build_epub_bytes(&p).expect("build nested epub");
        let mut archive = ZipArchive::new(Cursor::new(bytes)).expect("open zip");
        let mut ncx = String::new();
        archive.by_name("OEBPS/toc.ncx").unwrap().read_to_string(&mut ncx).unwrap();
        assert!(ncx.contains("name=\"dtb:depth\" content=\"3\""));
        assert!(ncx.contains("playOrder=\"1\""));
        assert!(ncx.contains("playOrder=\"2\""));
        assert!(ncx.contains("playOrder=\"3\""));
        assert!(ncx.contains("1.1.1 항"));
    }

    #[test]
    fn sanitize_archive_path_rejects_traversal() {
        assert!(sanitize_archive_path("../secret.txt").is_err());
        assert!(sanitize_archive_path("/etc/passwd").is_err());
        assert!(sanitize_archive_path("images\\evil.png").is_err());
        assert_eq!(
            sanitize_archive_path("./images/cover.png").unwrap(),
            "images/cover.png"
        );
    }
}
