//! Native OWPML (KS X 6101) `.hwpx` exporter for SuperMark.
//!
//! Pandoc does not include a built-in HWPX writer (`Unknown output format 'hwpx'`), so SuperMark
//! packages Markdown content, tables, inline formatting, and staged/local images directly into a
//! valid HWPX ZIP container compatible with Hancom Hangul / OWPML readers.

use crate::pandoc::{PandocAsset, PandocExportResult};
use base64::Engine as _;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Cursor, Write};
use std::path::{Component, Path, PathBuf};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

const A4_WIDTH_HWP: u32 = 59528;
const A4_HEIGHT_HWP: u32 = 84186;
const CONTENT_MAX_WIDTH_HWP: u32 = 42520;
const HWPUNIT_PER_PX: u32 = 75;

#[derive(Debug, Clone)]
struct EmbeddedImage {
    id: String,
    zip_path: String,
    media_type: &'static str,
    bytes: Vec<u8>,
    width_px: u32,
    height_px: u32,
}

#[derive(Debug, Clone)]
struct InlineRun {
    text: String,
    char_pr: u32,
}

#[derive(Debug, Clone)]
enum Block {
    Heading { level: u8, text: String },
    Paragraph { text: String },
    ListItem { text: String },
    Blockquote { text: String },
    CodeBlock { text: String },
    HorizontalRule,
    Table { headers: Vec<String>, rows: Vec<Vec<String>> },
    Image { alt: String, target: String },
}

fn escape_xml(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 16);
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            // Strip XML 1.0 disallowed control chars except tab/LF/CR
            '\x00'..='\x08' | '\x0b' | '\x0c' | '\x0e'..='\x1f' => {}
            _ => out.push(ch),
        }
    }
    out
}

fn extract_frontmatter(markdown: &str) -> (Option<String>, String) {
    let normalized = markdown.replace("\r\n", "\n").replace('\r', "\n");
    if !normalized.starts_with("---\n") {
        return (None, normalized);
    }
    let rest = &normalized[4..];
    let Some(end_idx) = rest.find("\n---") else {
        return (None, normalized);
    };
    let fm = &rest[..end_idx];
    let mut title = None;
    for line in fm.lines() {
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("title") {
                let cleaned = v.trim().trim_matches(|c| c == '"' || c == '\'').to_string();
                if !cleaned.is_empty() {
                    title = Some(cleaned);
                }
            }
        }
    }
    let after = &rest[end_idx + 4..];
    let body = after.strip_prefix('\n').unwrap_or(after).to_string();
    (title, body)
}

fn is_pipe_table_separator(line: &str) -> bool {
    let trimmed = line.trim();
    if !trimmed.contains('|') || !trimmed.contains('-') {
        return false;
    }
    let cells: Vec<&str> = trimmed.trim_matches('|').split('|').collect();
    !cells.is_empty()
        && cells.iter().all(|cell| {
            let c = cell.trim();
            !c.is_empty() && c.chars().all(|ch| ch == '-' || ch == ':' || ch == ' ')
        })
}

fn split_pipe_row(line: &str) -> Vec<String> {
    line.trim()
        .trim_matches('|')
        .split('|')
        .map(|s| s.trim().to_string())
        .collect()
}

fn parse_standalone_image(line: &str) -> Option<(String, String)> {
    let trimmed = line.trim();
    if !trimmed.starts_with("![") {
        return None;
    }
    let close_bracket = trimmed.find("](")?;
    if !trimmed.ends_with(')') {
        return None;
    }
    let alt = trimmed[2..close_bracket].to_string();
    let target = trimmed[close_bracket + 2..trimmed.len() - 1]
        .split_whitespace()
        .next()
        .unwrap_or("")
        .to_string();
    (!target.is_empty()).then_some((alt, target))
}

fn parse_markdown_blocks(markdown: &str) -> Vec<Block> {
    let lines: Vec<&str> = markdown.lines().collect();
    let mut blocks = Vec::new();
    let mut i = 0;

    while i < lines.len() {
        let line = lines[i];
        let trimmed = line.trim();

        if trimmed.is_empty() {
            i += 1;
            continue;
        }

        // Fenced code block
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            let fence = if trimmed.starts_with("```") { "```" } else { "~~~" };
            let mut code_lines = Vec::new();
            i += 1;
            while i < lines.len() && !lines[i].trim().starts_with(fence) {
                code_lines.push(lines[i]);
                i += 1;
            }
            if i < lines.len() {
                i += 1;
            }
            blocks.push(Block::CodeBlock {
                text: code_lines.join("\n"),
            });
            continue;
        }

        // Horizontal rule
        if (trimmed.len() >= 3)
            && (trimmed.chars().all(|c| c == '-' || c == ' ') && trimmed.matches('-').count() >= 3
                || trimmed.chars().all(|c| c == '*' || c == ' ') && trimmed.matches('*').count() >= 3
                || trimmed.chars().all(|c| c == '_' || c == ' ') && trimmed.matches('_').count() >= 3)
        {
            blocks.push(Block::HorizontalRule);
            i += 1;
            continue;
        }

        // ATX Heading
        if trimmed.starts_with('#') {
            let level = trimmed.chars().take_while(|&c| c == '#').count();
            if level >= 1 && level <= 6 {
                let rest = trimmed[level..].trim();
                if trimmed[level..].starts_with(' ') || rest.is_empty() {
                    let clean = rest.trim_end_matches('#').trim().to_string();
                    blocks.push(Block::Heading {
                        level: level as u8,
                        text: clean,
                    });
                    i += 1;
                    continue;
                }
            }
        }

        // Pipe table
        if trimmed.contains('|') && i + 1 < lines.len() && is_pipe_table_separator(lines[i + 1]) {
            let headers = split_pipe_row(line);
            i += 2;
            let mut rows = Vec::new();
            while i < lines.len() && lines[i].trim().contains('|') && !lines[i].trim().is_empty() {
                rows.push(split_pipe_row(lines[i]));
                i += 1;
            }
            blocks.push(Block::Table { headers, rows });
            continue;
        }

        // Standalone image
        if let Some((alt, target)) = parse_standalone_image(trimmed) {
            blocks.push(Block::Image { alt, target });
            i += 1;
            continue;
        }

        // Blockquote
        if trimmed.starts_with('>') {
            let mut quote_lines = Vec::new();
            while i < lines.len() && lines[i].trim().starts_with('>') {
                let stripped = lines[i].trim().trim_start_matches('>').trim_start();
                quote_lines.push(stripped);
                i += 1;
            }
            blocks.push(Block::Blockquote {
                text: quote_lines.join("\n"),
            });
            continue;
        }

        // List item (bullet / ordered / task)
        if let Some(item_text) = parse_list_line(trimmed) {
            blocks.push(Block::ListItem { text: item_text });
            i += 1;
            continue;
        }

        // Regular paragraph: gather contiguous non-blank plain lines
        let mut para_lines = vec![trimmed];
        i += 1;
        while i < lines.len() {
            let next = lines[i].trim();
            if next.is_empty()
                || next.starts_with('#')
                || next.starts_with("```")
                || next.starts_with("~~~")
                || next.starts_with('>')
                || parse_standalone_image(next).is_some()
                || parse_list_line(next).is_some()
                || (next.contains('|') && i + 1 < lines.len() && is_pipe_table_separator(lines[i + 1]))
            {
                break;
            }
            para_lines.push(next);
            i += 1;
        }
        blocks.push(Block::Paragraph {
            text: para_lines.join(" "),
        });
    }

    blocks
}

fn parse_list_line(trimmed: &str) -> Option<String> {
    if let Some(rest) = trimmed
        .strip_prefix("- [ ] ")
        .or_else(|| trimmed.strip_prefix("* [ ] "))
    {
        return Some(format!("☐ {rest}"));
    }
    if let Some(rest) = trimmed
        .strip_prefix("- [x] ")
        .or_else(|| trimmed.strip_prefix("- [X] "))
        .or_else(|| trimmed.strip_prefix("* [x] "))
        .or_else(|| trimmed.strip_prefix("* [X] "))
    {
        return Some(format!("☑ {rest}"));
    }
    if let Some(rest) = trimmed
        .strip_prefix("- ")
        .or_else(|| trimmed.strip_prefix("* "))
        .or_else(|| trimmed.strip_prefix("+ "))
    {
        return Some(format!("• {rest}"));
    }
    let digits_len = trimmed.chars().take_while(|c| c.is_ascii_digit()).count();
    if digits_len > 0 {
        let rest = &trimmed[digits_len..];
        if let Some(item) = rest.strip_prefix(". ").or_else(|| rest.strip_prefix(") ")) {
            return Some(format!("{}. {item}", &trimmed[..digits_len]));
        }
    }
    None
}

/// Parses inline Markdown spans (`**bold**`, `*italic*`, `` `code` ``, `~~strike~~`, `[text](url)`).
fn parse_inline_runs(text: &str, default_char_pr: u32) -> Vec<InlineRun> {
    let mut runs = Vec::new();
    let mut plain = String::new();
    let bytes = text.as_bytes();
    let mut i = 0;

    let flush_plain = |buf: &mut String, out: &mut Vec<InlineRun>| {
        if !buf.is_empty() {
            out.push(InlineRun {
                text: std::mem::take(buf),
                char_pr: default_char_pr,
            });
        }
    };

    while i < bytes.len() {
        let rest = &text[i..];

        // Escaped punctuation
        if bytes[i] == b'\\' && i + 1 < bytes.len() {
            let next_ch = rest[1..].chars().next();
            if let Some(c) = next_ch {
                plain.push(c);
                i += 1 + c.len_utf8();
                continue;
            }
        }

        // Inline code
        if rest.starts_with('`') {
            if let Some(end) = rest[1..].find('`') {
                flush_plain(&mut plain, &mut runs);
                runs.push(InlineRun {
                    text: rest[1..1 + end].to_string(),
                    char_pr: 4,
                });
                i += end + 2;
                continue;
            }
        }

        // Bold + Italic ***...***
        if rest.starts_with("***") {
            if let Some(end) = rest[3..].find("***") {
                flush_plain(&mut plain, &mut runs);
                runs.push(InlineRun {
                    text: rest[3..3 + end].to_string(),
                    char_pr: 3,
                });
                i += end + 6;
                continue;
            }
        }

        // Bold **...** or __...__
        if rest.starts_with("**") || rest.starts_with("__") {
            let delim = &rest[..2];
            if let Some(end) = rest[2..].find(delim) {
                flush_plain(&mut plain, &mut runs);
                runs.push(InlineRun {
                    text: rest[2..2 + end].to_string(),
                    char_pr: 1,
                });
                i += end + 4;
                continue;
            }
        }

        // Strikethrough ~~...~~
        if rest.starts_with("~~") {
            if let Some(end) = rest[2..].find("~~") {
                flush_plain(&mut plain, &mut runs);
                runs.push(InlineRun {
                    text: rest[2..2 + end].to_string(),
                    char_pr: 5,
                });
                i += end + 4;
                continue;
            }
        }

        // Italic *...* or _..._
        if (rest.starts_with('*') || rest.starts_with('_')) && !rest[1..].starts_with(' ') {
            let delim = &rest[..1];
            if let Some(end) = rest[1..].find(delim) {
                if end > 0 {
                    flush_plain(&mut plain, &mut runs);
                    runs.push(InlineRun {
                        text: rest[1..1 + end].to_string(),
                        char_pr: 2,
                    });
                    i += end + 2;
                    continue;
                }
            }
        }

        // Markdown link [label](url)
        if rest.starts_with('[') {
            if let Some(mid) = rest.find("](") {
                if let Some(close) = rest[mid + 2..].find(')') {
                    let label = &rest[1..mid];
                    let url = &rest[mid + 2..mid + 2 + close];
                    flush_plain(&mut plain, &mut runs);
                    runs.push(InlineRun {
                        text: if url.is_empty() {
                            label.to_string()
                        } else {
                            format!("{label} ({url})")
                        },
                        char_pr: 10,
                    });
                    i += mid + 2 + close + 1;
                    continue;
                }
            }
        }

        if let Some(ch) = rest.chars().next() {
            plain.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }

    flush_plain(&mut plain, &mut runs);
    if runs.is_empty() {
        runs.push(InlineRun {
            text: String::new(),
            char_pr: default_char_pr,
        });
    }
    runs
}

fn safe_relative_asset(rel: &str) -> Option<PathBuf> {
    let clean = rel.trim().replace('\\', "/");
    let path = Path::new(&clean);
    if path.is_absolute() {
        return None;
    }
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::Normal(p) => out.push(p),
            _ => return None,
        }
    }
    (!out.as_os_str().is_empty()).then_some(out)
}

fn image_media_type_and_ext(target: &str, bytes: &[u8]) -> (&'static str, &'static str) {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        return ("image/png", "png");
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return ("image/jpeg", "jpg");
    }
    let lower = target.to_ascii_lowercase();
    if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        ("image/jpeg", "jpg")
    } else if lower.ends_with(".gif") {
        ("image/gif", "gif")
    } else if lower.ends_with(".webp") {
        ("image/webp", "webp")
    } else {
        ("image/png", "png")
    }
}

fn detect_image_dimensions(bytes: &[u8]) -> (u32, u32) {
    // PNG decoder
    if let Ok(decoder) = png::Decoder::new(Cursor::new(bytes)).read_info() {
        let info = decoder.info();
        if info.width > 0 && info.height > 0 {
            return (info.width, info.height);
        }
    }
    // JPEG SOF marker scan
    if bytes.starts_with(&[0xFF, 0xD8]) {
        let mut i = 2;
        while i + 9 < bytes.len() {
            if bytes[i] != 0xFF {
                i += 1;
                continue;
            }
            let marker = bytes[i + 1];
            if marker == 0xD9 || marker == 0xDA {
                break;
            }
            if marker == 0x00 || (0xD0..=0xD8).contains(&marker) {
                i += 2;
                continue;
            }
            let seg_len = u16::from_be_bytes([bytes[i + 2], bytes[i + 3]]) as usize;
            if matches!(marker, 0xC0 | 0xC1 | 0xC2) && i + 8 < bytes.len() {
                let h = u16::from_be_bytes([bytes[i + 5], bytes[i + 6]]) as u32;
                let w = u16::from_be_bytes([bytes[i + 7], bytes[i + 8]]) as u32;
                if w > 0 && h > 0 {
                    return (w, h);
                }
            }
            if seg_len < 2 {
                break;
            }
            i += 2 + seg_len;
        }
    }
    (480, 320)
}

fn resolve_image_bytes(
    target: &str,
    source_dir: Option<&Path>,
    staged_map: &HashMap<String, Vec<u8>>,
) -> Option<Vec<u8>> {
    let normalized = target.trim().replace('\\', "/");
    if let Some(bytes) = staged_map.get(&normalized) {
        return Some(bytes.clone());
    }
    if normalized.starts_with("http://") || normalized.starts_with("https://") || normalized.starts_with("data:") {
        return None;
    }
    let decoded = normalized.replace("%20", " ");
    let base_dir = source_dir?;
    let rel = safe_relative_asset(&decoded)?;
    fs::read(base_dir.join(rel)).ok()
}

fn build_version_xml() -> &'static str {
    r#"<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<hv:HCFVersion xmlns:hv="http://www.hancom.co.kr/hwpml/2011/version" targetApplication="WORDPROCESSOR" major="5" minor="1" micro="0" buildNumber="0" os="10" xmlVersion="1.4" application="SuperMark" appVersion="1.0.0"/>"#
}

fn build_container_xml() -> &'static str {
    r#"<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<ocf:container xmlns:ocf="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf">
  <ocf:rootfiles>
    <ocf:rootfile full-path="Contents/content.hpf" media-type="application/hwpml-package+xml"/>
  </ocf:rootfiles>
</ocf:container>"#
}

fn build_manifest_xml() -> &'static str {
    r#"<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<odf:manifest xmlns:odf="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>"#
}

fn build_content_hpf(title: &str, images: &[EmbeddedImage]) -> String {
    let mut img_items = String::new();
    for img in images {
        img_items.push_str(&format!(
            "\n    <opf:item id=\"{}\" href=\"{}\" media-type=\"{}\" isEmbeded=\"1\"/>",
            escape_xml(&img.id),
            escape_xml(&img.zip_path),
            img.media_type
        ));
    }
    format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<opf:package xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hhs="http://www.hancom.co.kr/hwpml/2011/history" xmlns:hm="http://www.hancom.co.kr/hwpml/2011/master-page" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf/" version="" unique-identifier="" id="">
  <opf:metadata>
    <opf:title>{}</opf:title>
    <opf:language>ko</opf:language>
  </opf:metadata>
  <opf:manifest>
    <opf:item id="header" href="Contents/header.xml" media-type="application/xml"/>{}
    <opf:item id="section0" href="Contents/section0.xml" media-type="application/xml"/>
  </opf:manifest>
  <opf:spine>
    <opf:itemref idref="header" linear="yes"/>
    <opf:itemref idref="section0" linear="yes"/>
  </opf:spine>
</opf:package>"#,
        escape_xml(title),
        img_items
    )
}

fn build_header_xml() -> &'static str {
    r##"<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<hh:head xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hhs="http://www.hancom.co.kr/hwpml/2011/history" xmlns:hm="http://www.hancom.co.kr/hwpml/2011/master-page" version="1.4" secCnt="1">
  <hh:beginNum page="1" footnote="1" endnote="1" pic="1" tbl="1" equation="1"/>
  <hh:refList>
    <hh:fontfaces itemCnt="7">
      <hh:fontface lang="HANGUL" fontCnt="2">
        <hh:font id="0" face="함초롬바탕" type="TTF" isEmbedded="0"/>
        <hh:font id="1" face="D2Coding" type="TTF" isEmbedded="0"/>
      </hh:fontface>
      <hh:fontface lang="LATIN" fontCnt="2">
        <hh:font id="0" face="함초롬바탕" type="TTF" isEmbedded="0"/>
        <hh:font id="1" face="D2Coding" type="TTF" isEmbedded="0"/>
      </hh:fontface>
      <hh:fontface lang="HANJA" fontCnt="2">
        <hh:font id="0" face="함초롬바탕" type="TTF" isEmbedded="0"/>
        <hh:font id="1" face="D2Coding" type="TTF" isEmbedded="0"/>
      </hh:fontface>
      <hh:fontface lang="JAPANESE" fontCnt="2">
        <hh:font id="0" face="함초롬바탕" type="TTF" isEmbedded="0"/>
        <hh:font id="1" face="D2Coding" type="TTF" isEmbedded="0"/>
      </hh:fontface>
      <hh:fontface lang="OTHER" fontCnt="2">
        <hh:font id="0" face="함초롬바탕" type="TTF" isEmbedded="0"/>
        <hh:font id="1" face="D2Coding" type="TTF" isEmbedded="0"/>
      </hh:fontface>
      <hh:fontface lang="SYMBOL" fontCnt="2">
        <hh:font id="0" face="함초롬바탕" type="TTF" isEmbedded="0"/>
        <hh:font id="1" face="D2Coding" type="TTF" isEmbedded="0"/>
      </hh:fontface>
      <hh:fontface lang="USER" fontCnt="2">
        <hh:font id="0" face="함초롬바탕" type="TTF" isEmbedded="0"/>
        <hh:font id="1" face="D2Coding" type="TTF" isEmbedded="0"/>
      </hh:fontface>
    </hh:fontfaces>
    <hh:borderFills itemCnt="2">
      <hh:borderFill id="1" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0">
        <hh:slash type="NONE" Crooked="0" isCounter="0"/>
        <hh:backSlash type="NONE" Crooked="0" isCounter="0"/>
        <hh:leftBorder type="NONE" width="0.1 mm" color="#000000"/>
        <hh:rightBorder type="NONE" width="0.1 mm" color="#000000"/>
        <hh:topBorder type="NONE" width="0.1 mm" color="#000000"/>
        <hh:bottomBorder type="NONE" width="0.1 mm" color="#000000"/>
        <hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>
      </hh:borderFill>
      <hh:borderFill id="2" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0">
        <hh:slash type="NONE" Crooked="0" isCounter="0"/>
        <hh:backSlash type="NONE" Crooked="0" isCounter="0"/>
        <hh:leftBorder type="SOLID" width="0.12 mm" color="#CCCCCC"/>
        <hh:rightBorder type="SOLID" width="0.12 mm" color="#CCCCCC"/>
        <hh:topBorder type="SOLID" width="0.12 mm" color="#CCCCCC"/>
        <hh:bottomBorder type="SOLID" width="0.12 mm" color="#CCCCCC"/>
        <hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>
      </hh:borderFill>
    </hh:borderFills>
    <hh:charProperties itemCnt="11">
      <hh:charPr id="0" height="1000" textColor="#000000" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1">
        <hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:spacing hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:underline type="NONE" shape="SOLID" color="#000000"/>
        <hh:strikeout shape="NONE" color="#000000"/>
      </hh:charPr>
      <hh:charPr id="1" height="1000" textColor="#000000" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1">
        <hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:spacing hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:bold/>
        <hh:underline type="NONE" shape="SOLID" color="#000000"/>
        <hh:strikeout shape="NONE" color="#000000"/>
      </hh:charPr>
      <hh:charPr id="2" height="1000" textColor="#000000" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1">
        <hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:spacing hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:italic/>
        <hh:underline type="NONE" shape="SOLID" color="#000000"/>
        <hh:strikeout shape="NONE" color="#000000"/>
      </hh:charPr>
      <hh:charPr id="3" height="1000" textColor="#000000" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1">
        <hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:spacing hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0"/>
        <hh:bold/>
        <hh:italic/>
        <hh:underline type="NONE" shape="SOLID" color="#000000"/>
        <hh:strikeout shape="NONE" color="#000000"/>
      </hh:charPr>
      <hh:charPr id="4" height="950" textColor="#1F2937" shadeColor="#F3F4F6" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1">
        <hh:fontRef hangul="1" latin="1" hanja="1" japanese="1" other="1" symbol="1" user="1"/>
        <hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:spacing hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:underline type="NONE" shape="SOLID" color="#000000"/>
        <hh:strikeout shape="NONE" color="#000000"/>
      </hh:charPr>
      <hh:charPr id="5" height="1000" textColor="#000000" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1">
        <hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:spacing hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:underline type="NONE" shape="SOLID" color="#000000"/>
        <hh:strikeout shape="SOLID" color="#000000"/>
      </hh:charPr>
      <hh:charPr id="6" height="2000" textColor="#111827" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1">
        <hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:spacing hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:bold/>
        <hh:underline type="NONE" shape="SOLID" color="#000000"/>
        <hh:strikeout shape="NONE" color="#000000"/>
      </hh:charPr>
      <hh:charPr id="7" height="1600" textColor="#111827" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1">
        <hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:spacing hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:bold/>
        <hh:underline type="NONE" shape="SOLID" color="#000000"/>
        <hh:strikeout shape="NONE" color="#000000"/>
      </hh:charPr>
      <hh:charPr id="8" height="1300" textColor="#1F2937" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1">
        <hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:spacing hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:bold/>
        <hh:underline type="NONE" shape="SOLID" color="#000000"/>
        <hh:strikeout shape="NONE" color="#000000"/>
      </hh:charPr>
      <hh:charPr id="9" height="1100" textColor="#1F2937" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1">
        <hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:spacing hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:bold/>
        <hh:underline type="NONE" shape="SOLID" color="#000000"/>
        <hh:strikeout shape="NONE" color="#000000"/>
      </hh:charPr>
      <hh:charPr id="10" height="1000" textColor="#005FB8" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1">
        <hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:spacing hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:underline type="BOTTOM" shape="SOLID" color="#005FB8"/>
        <hh:strikeout shape="NONE" color="#000000"/>
      </hh:charPr>
    </hh:charProperties>
    <hh:tabProperties itemCnt="1">
      <hh:tabPr id="0" autoTabLeft="0" autoTabRight="0"/>
    </hh:tabProperties>
    <hh:numberings itemCnt="1">
      <hh:numbering id="1" start="0">
        <hh:paraHead start="1" level="1" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="DIGIT" charPrIDRef="4294967295" checkable="0">^1.</hh:paraHead>
      </hh:numbering>
    </hh:numberings>
    <hh:paraProperties itemCnt="6">
      <hh:paraPr id="0" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0">
        <hh:align horizontal="LEFT" vertical="BASELINE"/>
        <hh:heading type="NONE" idRef="0" level="0"/>
        <hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="1" widowOrphan="0" keepWithNext="0" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/>
        <hh:margin>
          <hc:intent value="0" unit="HWPUNIT"/>
          <hc:left value="0" unit="HWPUNIT"/>
          <hc:right value="0" unit="HWPUNIT"/>
          <hc:prev value="0" unit="HWPUNIT"/>
          <hc:next value="400" unit="HWPUNIT"/>
        </hh:margin>
        <hh:lineSpacing type="PERCENT" value="160" unit="HWPUNIT"/>
        <hh:border borderFillIDRef="1" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/>
      </hh:paraPr>
      <hh:paraPr id="1" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0">
        <hh:align horizontal="LEFT" vertical="BASELINE"/>
        <hh:heading type="NONE" idRef="0" level="0"/>
        <hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="1" widowOrphan="0" keepWithNext="1" keepLines="1" pageBreakBefore="0" lineWrap="BREAK"/>
        <hh:margin>
          <hc:intent value="0" unit="HWPUNIT"/>
          <hc:left value="0" unit="HWPUNIT"/>
          <hc:right value="0" unit="HWPUNIT"/>
          <hc:prev value="1000" unit="HWPUNIT"/>
          <hc:next value="400" unit="HWPUNIT"/>
        </hh:margin>
        <hh:lineSpacing type="PERCENT" value="140" unit="HWPUNIT"/>
        <hh:border borderFillIDRef="1" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/>
      </hh:paraPr>
      <hh:paraPr id="2" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0">
        <hh:align horizontal="LEFT" vertical="BASELINE"/>
        <hh:heading type="NONE" idRef="0" level="0"/>
        <hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="1" widowOrphan="0" keepWithNext="0" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/>
        <hh:margin>
          <hc:intent value="0" unit="HWPUNIT"/>
          <hc:left value="1600" unit="HWPUNIT"/>
          <hc:right value="0" unit="HWPUNIT"/>
          <hc:prev value="0" unit="HWPUNIT"/>
          <hc:next value="250" unit="HWPUNIT"/>
        </hh:margin>
        <hh:lineSpacing type="PERCENT" value="150" unit="HWPUNIT"/>
        <hh:border borderFillIDRef="1" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/>
      </hh:paraPr>
      <hh:paraPr id="3" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0">
        <hh:align horizontal="LEFT" vertical="BASELINE"/>
        <hh:heading type="NONE" idRef="0" level="0"/>
        <hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="1" widowOrphan="0" keepWithNext="0" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/>
        <hh:margin>
          <hc:intent value="0" unit="HWPUNIT"/>
          <hc:left value="1800" unit="HWPUNIT"/>
          <hc:right value="600" unit="HWPUNIT"/>
          <hc:prev value="200" unit="HWPUNIT"/>
          <hc:next value="400" unit="HWPUNIT"/>
        </hh:margin>
        <hh:lineSpacing type="PERCENT" value="150" unit="HWPUNIT"/>
        <hh:border borderFillIDRef="2" offsetLeft="400" offsetRight="400" offsetTop="200" offsetBottom="200" connect="0" ignoreMargin="0"/>
      </hh:paraPr>
      <hh:paraPr id="4" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0">
        <hh:align horizontal="LEFT" vertical="BASELINE"/>
        <hh:heading type="NONE" idRef="0" level="0"/>
        <hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="1" widowOrphan="0" keepWithNext="0" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/>
        <hh:margin>
          <hc:intent value="0" unit="HWPUNIT"/>
          <hc:left value="400" unit="HWPUNIT"/>
          <hc:right value="400" unit="HWPUNIT"/>
          <hc:prev value="200" unit="HWPUNIT"/>
          <hc:next value="400" unit="HWPUNIT"/>
        </hh:margin>
        <hh:lineSpacing type="PERCENT" value="135" unit="HWPUNIT"/>
        <hh:border borderFillIDRef="2" offsetLeft="400" offsetRight="400" offsetTop="250" offsetBottom="250" connect="0" ignoreMargin="0"/>
      </hh:paraPr>
      <hh:paraPr id="5" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0">
        <hh:align horizontal="LEFT" vertical="BASELINE"/>
        <hh:heading type="NONE" idRef="0" level="0"/>
        <hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="1" widowOrphan="0" keepWithNext="0" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/>
        <hh:margin>
          <hc:intent value="0" unit="HWPUNIT"/>
          <hc:left value="0" unit="HWPUNIT"/>
          <hc:right value="0" unit="HWPUNIT"/>
          <hc:prev value="0" unit="HWPUNIT"/>
          <hc:next value="0" unit="HWPUNIT"/>
        </hh:margin>
        <hh:lineSpacing type="PERCENT" value="130" unit="HWPUNIT"/>
        <hh:border borderFillIDRef="1" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/>
      </hh:paraPr>
    </hh:paraProperties>
    <hh:styles itemCnt="1">
      <hh:style id="0" type="PARA" name="바탕글" engName="Normal" paraPrIDRef="0" charPrIDRef="0" nextStyleIDRef="0" langID="1042" lockForm="0"/>
    </hh:styles>
  </hh:refList>
</hh:head>"##
}

fn format_runs_xml(runs: &[InlineRun]) -> String {
    let mut xml = String::new();
    for run in runs {
        xml.push_str(&format!(
            "<hp:run charPrIDRef=\"{}\"><hp:t>{}</hp:t></hp:run>",
            run.char_pr,
            escape_xml(&run.text)
        ));
    }
    xml
}

fn build_sec_pr_xml() -> String {
    format!(
        r#"<hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0">
        <hp:grid lineGrid="0" charGrid="0" wongogojiFormat="0"/>
        <hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/>
        <hp:visibility hideFirstHeader="0" hideFirstFooter="0" hideFirstMasterPage="0" border="SHOW_ALL" fill="SHOW_ALL" hideFirstPageNum="0" hideFirstEmptyLine="0" showLineNumber="0"/>
        <hp:pagePr landscape="WIDELY" width="{A4_WIDTH_HWP}" height="{A4_HEIGHT_HWP}" gutterType="LEFT_ONLY">
          <hp:margin header="4252" footer="4252" gutter="0" left="8504" right="8504" top="5668" bottom="4252"/>
        </hp:pagePr>
        <hp:footNotePr/>
        <hp:endNotePr/>
        <hp:pageBorderFill type="BOTH" borderFillIDRef="1" textBorder="PAPER" headerInside="0" footerInside="0" fillArea="PAPER"/>
      </hp:secPr><hp:ctrl><hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="1" sameSz="1" sameGap="0"/></hp:ctrl>"#
    )
}

fn build_table_xml(headers: &[String], rows: &[Vec<String>], table_id: u32, next_para_id: &mut u32) -> String {
    let col_cnt = headers.len().max(1);
    let total_rows = 1 + rows.len();
    let col_width = (CONTENT_MAX_WIDTH_HWP / col_cnt as u32).max(2400);
    let mut all_rows: Vec<(bool, &[String])> = Vec::with_capacity(total_rows);
    all_rows.push((true, headers));
    for r in rows {
        all_rows.push((false, r.as_slice()));
    }

    let mut tr_xml = String::new();
    for (row_idx, (is_header, cells)) in all_rows.iter().enumerate() {
        tr_xml.push_str("<hp:tr>");
        for col_idx in 0..col_cnt {
            let cell_text = cells.get(col_idx).map(String::as_str).unwrap_or("");
            let default_char_pr = if *is_header { 1 } else { 0 };
            let runs = parse_inline_runs(cell_text, default_char_pr);
            let para_id = *next_para_id;
            *next_para_id += 1;
            tr_xml.push_str(&format!(
                "<hp:tc name=\"\" header=\"{}\" hasMargin=\"0\" protect=\"0\" editable=\"0\" dirty=\"0\" borderFillIDRef=\"2\">\
                <hp:subList id=\"\" textDirection=\"HORIZONTAL\" lineWrap=\"BREAK\" vertAlign=\"CENTER\" linkListIDRef=\"0\" linkListNextIDRef=\"0\" textWidth=\"0\" textHeight=\"0\" hasTextRef=\"0\" hasNumRef=\"0\">\
                <hp:p id=\"{}\" paraPrIDRef=\"5\" styleIDRef=\"0\" pageBreak=\"0\" columnBreak=\"0\" merged=\"0\">\
                {}\
                </hp:p>\
                </hp:subList>\
                <hp:cellAddr colAddr=\"{}\" rowAddr=\"{}\"/>\
                <hp:cellSpan colSpan=\"1\" rowSpan=\"1\"/>\
                <hp:cellSz width=\"{}\" height=\"1800\"/>\
                <hp:cellMargin left=\"283\" right=\"283\" top=\"141\" bottom=\"141\"/>\
                </hp:tc>",
                if *is_header { 1 } else { 0 },
                para_id,
                format_runs_xml(&runs),
                col_idx,
                row_idx,
                col_width
            ));
        }
        tr_xml.push_str("</hp:tr>");
    }

    format!(
        "<hp:tbl id=\"{}\" zOrder=\"0\" numberingType=\"TABLE\" textWrap=\"TOP_AND_BOTTOM\" textFlow=\"BOTH_SIDES\" lock=\"0\" dropcapstyle=\"None\" pageBreak=\"CELL\" repeatHeader=\"1\" rowCnt=\"{}\" colCnt=\"{}\" cellSpacing=\"0\" borderFillIDRef=\"2\" noAdjust=\"0\">\
        <hp:sz width=\"{}\" widthRelTo=\"ABSOLUTE\" height=\"{}\" heightRelTo=\"ABSOLUTE\" protect=\"0\"/>\
        <hp:pos treatAsChar=\"1\" affectLSpacing=\"0\" flowWithText=\"1\" allowOverlap=\"0\" holdAnchorAndSO=\"0\" vertRelTo=\"PARA\" horzRelTo=\"COLUMN\" vertAlign=\"TOP\" horzAlign=\"LEFT\" vertOffset=\"0\" horzOffset=\"0\"/>\
        <hp:outMargin left=\"0\" right=\"0\" top=\"283\" bottom=\"283\"/>\
        <hp:inMargin left=\"283\" right=\"283\" top=\"141\" bottom=\"141\"/>\
        {}\
        </hp:tbl>",
        table_id,
        total_rows,
        col_cnt,
        col_width * col_cnt as u32,
        total_rows as u32 * 1800,
        tr_xml
    )
}

fn build_pic_xml(img: &EmbeddedImage, pic_id: u32) -> String {
    let raw_w = img.width_px.saturating_mul(HWPUNIT_PER_PX).max(3000);
    let raw_h = img.height_px.saturating_mul(HWPUNIT_PER_PX).max(2000);
    let max_w = 38000u32;
    let (w, h) = if raw_w > max_w {
        let scaled_h = (raw_h as u64 * max_w as u64 / raw_w as u64).max(1000) as u32;
        (max_w, scaled_h)
    } else {
        (raw_w, raw_h)
    };
    let inst_id = pic_id + 1000;
    format!(
        "<hp:pic id=\"{pic_id}\" zOrder=\"0\" numberingType=\"PICTURE\" textWrap=\"TOP_AND_BOTTOM\" textFlow=\"BOTH_SIDES\" lock=\"0\" dropcapstyle=\"None\" href=\"\" groupLevel=\"0\" instid=\"{inst_id}\" reverse=\"0\">\
        <hp:offset x=\"0\" y=\"0\"/>\
        <hp:orgSz width=\"{w}\" height=\"{h}\"/>\
        <hp:curSz width=\"{w}\" height=\"{h}\"/>\
        <hp:flip horizontal=\"0\" vertical=\"0\"/>\
        <hp:rotationInfo angle=\"0\" centerX=\"{cx}\" centerY=\"{cy}\" rotateimage=\"1\"/>\
        <hp:renderingInfo><hc:transMatrix e1=\"1\" e2=\"0\" e3=\"0\" e4=\"0\" e5=\"1\" e6=\"0\"/></hp:renderingInfo>\
        <hc:img binaryItemIDRef=\"{}\" bright=\"0\" contrast=\"0\" effect=\"REAL_PIC\" alpha=\"0\"/>\
        <hp:imgRect><hc:pt0 x=\"0\" y=\"0\"/><hc:pt1 x=\"{w}\" y=\"0\"/><hc:pt2 x=\"{w}\" y=\"{h}\"/><hc:pt3 x=\"0\" y=\"{h}\"/></hp:imgRect>\
        <hp:imgClip left=\"0\" right=\"{px_w}\" top=\"0\" bottom=\"{px_h}\"/>\
        <hp:inMargin left=\"0\" right=\"0\" top=\"0\" bottom=\"0\"/>\
        <hp:imgDim dimwidth=\"{w}\" dimheight=\"{h}\"/>\
        <hp:effects/>\
        <hp:sz width=\"{w}\" widthRelTo=\"ABSOLUTE\" height=\"{h}\" heightRelTo=\"ABSOLUTE\" protect=\"0\"/>\
        <hp:pos treatAsChar=\"1\" affectLSpacing=\"0\" flowWithText=\"1\" allowOverlap=\"0\" holdAnchorAndSO=\"0\" vertRelTo=\"PARA\" horzRelTo=\"COLUMN\" vertAlign=\"TOP\" horzAlign=\"LEFT\" vertOffset=\"0\" horzOffset=\"0\"/>\
        <hp:outMargin left=\"0\" right=\"0\" top=\"283\" bottom=\"283\"/>\
        </hp:pic>",
        escape_xml(&img.id),
        cx = w / 2,
        cy = h / 2,
        px_w = img.width_px,
        px_h = img.height_px,
    )
}

fn push_paragraph(
    paragraphs_xml: &mut String,
    next_para_id: &mut u32,
    sec_pr_written: &mut bool,
    para_pr: u32,
    inner_runs_xml: String,
) {
    let id = *next_para_id;
    *next_para_id += 1;
    let sec_prefix = if !*sec_pr_written {
        *sec_pr_written = true;
        format!("<hp:run charPrIDRef=\"0\">{}</hp:run>", build_sec_pr_xml())
    } else {
        String::new()
    };
    paragraphs_xml.push_str(&format!(
        "\n  <hp:p id=\"{id}\" paraPrIDRef=\"{para_pr}\" styleIDRef=\"0\" pageBreak=\"0\" columnBreak=\"0\" merged=\"0\">{sec_prefix}{inner_runs_xml}</hp:p>"
    ));
}

fn build_section0_xml(
    blocks: &[Block],
    source_dir: Option<&Path>,
    staged_map: &HashMap<String, Vec<u8>>,
) -> (String, Vec<EmbeddedImage>) {
    let mut paragraphs_xml = String::new();
    let mut images: Vec<EmbeddedImage> = Vec::new();
    let mut next_para_id: u32 = 1_000_000_001;
    let mut next_obj_id: u32 = 100;
    let mut sec_pr_written = false;

    for block in blocks {
        match block {
            Block::Heading { level, text } => {
                let char_pr = match level {
                    1 => 6,
                    2 => 7,
                    3 => 8,
                    _ => 9,
                };
                let runs = vec![InlineRun {
                    text: text.clone(),
                    char_pr,
                }];
                push_paragraph(&mut paragraphs_xml, &mut next_para_id, &mut sec_pr_written, 1, format_runs_xml(&runs));
            }
            Block::Paragraph { text } => {
                let runs = parse_inline_runs(text, 0);
                push_paragraph(&mut paragraphs_xml, &mut next_para_id, &mut sec_pr_written, 0, format_runs_xml(&runs));
            }
            Block::ListItem { text } => {
                let runs = parse_inline_runs(text, 0);
                push_paragraph(&mut paragraphs_xml, &mut next_para_id, &mut sec_pr_written, 2, format_runs_xml(&runs));
            }
            Block::Blockquote { text } => {
                for line in text.lines() {
                    let runs = parse_inline_runs(line, 0);
                    push_paragraph(&mut paragraphs_xml, &mut next_para_id, &mut sec_pr_written, 3, format_runs_xml(&runs));
                }
            }
            Block::CodeBlock { text } => {
                for line in text.lines() {
                    let runs = vec![InlineRun {
                        text: line.to_string(),
                        char_pr: 4,
                    }];
                    push_paragraph(&mut paragraphs_xml, &mut next_para_id, &mut sec_pr_written, 4, format_runs_xml(&runs));
                }
                if text.is_empty() {
                    push_paragraph(
                        &mut paragraphs_xml,
                        &mut next_para_id,
                        &mut sec_pr_written,
                        4,
                        "<hp:run charPrIDRef=\"4\"><hp:t/></hp:run>".to_string(),
                    );
                }
            }
            Block::HorizontalRule => {
                let runs = vec![InlineRun {
                    text: "────────────────────────────────────────".to_string(),
                    char_pr: 0,
                }];
                push_paragraph(&mut paragraphs_xml, &mut next_para_id, &mut sec_pr_written, 0, format_runs_xml(&runs));
            }
            Block::Table { headers, rows } => {
                let tbl_id = next_obj_id;
                next_obj_id += 1;
                let tbl = build_table_xml(headers, rows, tbl_id, &mut next_para_id);
                push_paragraph(
                    &mut paragraphs_xml,
                    &mut next_para_id,
                    &mut sec_pr_written,
                    0,
                    format!("<hp:run charPrIDRef=\"0\">{tbl}</hp:run>"),
                );
            }
            Block::Image { alt, target } => {
                if let Some(bytes) = resolve_image_bytes(target, source_dir, staged_map) {
                    let (media_type, ext) = image_media_type_and_ext(target, &bytes);
                    let (width_px, height_px) = detect_image_dimensions(&bytes);
                    let idx = images.len() + 1;
                    let id = format!("image{idx}");
                    let zip_path = format!("BinData/{id}.{ext}");
                    let embedded = EmbeddedImage {
                        id,
                        zip_path,
                        media_type,
                        bytes,
                        width_px,
                        height_px,
                    };
                    let pic_id = next_obj_id;
                    next_obj_id += 1;
                    let pic_xml = build_pic_xml(&embedded, pic_id);
                    images.push(embedded);
                    push_paragraph(
                        &mut paragraphs_xml,
                        &mut next_para_id,
                        &mut sec_pr_written,
                        0,
                        format!("<hp:run charPrIDRef=\"0\">{pic_xml}</hp:run>"),
                    );
                } else {
                    let fallback = if alt.trim().is_empty() {
                        format!("[Image: {target}]")
                    } else {
                        format!("[Image: {alt}]")
                    };
                    let runs = vec![InlineRun {
                        text: fallback,
                        char_pr: 2,
                    }];
                    push_paragraph(&mut paragraphs_xml, &mut next_para_id, &mut sec_pr_written, 0, format_runs_xml(&runs));
                }
            }
        }
    }

    if !sec_pr_written {
        push_paragraph(
            &mut paragraphs_xml,
            &mut next_para_id,
            &mut sec_pr_written,
            0,
            "<hp:run charPrIDRef=\"0\"><hp:t/></hp:run>".to_string(),
        );
    }

    let sec_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<hs:sec xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hhs="http://www.hancom.co.kr/hwpml/2011/history" xmlns:hm="http://www.hancom.co.kr/hwpml/2011/master-page">{paragraphs_xml}
</hs:sec>"#
    );

    (sec_xml, images)
}

/// Exports Markdown content (plus pre-rendered diagram/local assets) into a valid KS X 6101 `.hwpx` package.
pub fn export_markdown_to_hwpx(
    source_path: Option<&str>,
    staged_markdown: &str,
    output_path: &str,
    assets: &[PandocAsset],
) -> Result<PandocExportResult, String> {
    let mut staged_map: HashMap<String, Vec<u8>> = HashMap::new();
    for asset in assets {
        let key = asset.relative_path.trim().replace('\\', "/");
        if key.is_empty() {
            continue;
        }
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(asset.base64_data.trim())
            .map_err(|e| format!("Invalid staged HWPX asset '{}': {e}", asset.relative_path))?;
        staged_map.insert(key, decoded);
    }

    let source_dir = source_path
        .filter(|s| !s.trim().is_empty())
        .and_then(|s| Path::new(s).parent());
    let default_title = source_path
        .and_then(|s| Path::new(s).file_stem())
        .map(|s| s.to_string_lossy().into_owned())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "SuperMark Document".to_string());

    let (fm_title, body_md) = extract_frontmatter(staged_markdown);
    let doc_title = fm_title.unwrap_or(default_title);
    let blocks = parse_markdown_blocks(&body_md);
    let (section0_xml, images) = build_section0_xml(&blocks, source_dir, &staged_map);
    let content_hpf = build_content_hpf(&doc_title, &images);

    let out = Path::new(output_path);
    if let Some(parent) = out.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create output folder: {e}"))?;
    }

    let file = File::create(out).map_err(|e| format!("Failed to create HWPX file: {e}"))?;
    let mut zip = ZipWriter::new(file);
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let deflated = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    // OWPML requires `mimetype` as the first entry, stored uncompressed.
    zip.start_file("mimetype", stored)
        .map_err(|e| format!("Failed writing HWPX mimetype: {e}"))?;
    zip.write_all(b"application/hwp+zip")
        .map_err(|e| format!("Failed writing HWPX mimetype bytes: {e}"))?;

    for (name, body) in [
        ("version.xml", build_version_xml().as_bytes()),
        ("META-INF/container.xml", build_container_xml().as_bytes()),
        ("META-INF/manifest.xml", build_manifest_xml().as_bytes()),
        ("Contents/content.hpf", content_hpf.as_bytes()),
        ("Contents/header.xml", build_header_xml().as_bytes()),
        ("Contents/section0.xml", section0_xml.as_bytes()),
    ] {
        zip.start_file(name, deflated)
            .map_err(|e| format!("Failed creating HWPX entry '{name}': {e}"))?;
        zip.write_all(body)
            .map_err(|e| format!("Failed writing HWPX entry '{name}': {e}"))?;
    }

    for img in &images {
        zip.start_file(&img.zip_path, deflated)
            .map_err(|e| format!("Failed creating HWPX asset '{}': {e}", img.zip_path))?;
        zip.write_all(&img.bytes)
            .map_err(|e| format!("Failed writing HWPX asset '{}': {e}", img.zip_path))?;
    }

    zip.finish()
        .map_err(|e| format!("Failed finalizing HWPX archive: {e}"))?;

    Ok(PandocExportResult {
        output_path: output_path.to_string(),
        format: "hwpx".to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;
    use zip::ZipArchive;

    #[test]
    fn exports_valid_hwpx_archive_with_markdown_tables_and_images() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let out_path = tmp.path().join("sample.hwpx");

        // Tiny 1x1 PNG encoded as base64
        let mut png_bytes = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut png_bytes, 16, 12);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            let mut writer = encoder.write_header().expect("png header");
            writer.write_image_data(&vec![255u8; 16 * 12 * 4]).expect("png data");
        }
        let png_b64 = base64::engine::general_purpose::STANDARD.encode(&png_bytes);

        let md = "---\ntitle: \"한글 문서 테스트\"\n---\n\n# 제목 1\n\n본문 **굵게** 그리고 `코드`와 ~~취소선~~.\n\n> 인용문 테스트\n\n- [x] 완료 항목\n\n| 이름 | 설명 |\n| --- | --- |\n| SuperMark | Markdown Editor |\n\n![다이어그램](__supermark_assets__/diagram-1.png)\n";
        let assets = vec![PandocAsset {
            relative_path: "__supermark_assets__/diagram-1.png".to_string(),
            base64_data: png_b64,
        }];

        let res = export_markdown_to_hwpx(
            None,
            md,
            &out_path.to_string_lossy(),
            &assets,
        )
        .expect("hwpx export");
        assert_eq!(res.format, "hwpx");
        assert!(out_path.is_file());

        let file = File::open(&out_path).expect("open hwpx");
        let mut archive = ZipArchive::new(file).expect("zip archive");
        {
            let mut mime = archive.by_index(0).expect("mimetype first entry");
            assert_eq!(mime.name(), "mimetype");
            assert_eq!(mime.compression(), CompressionMethod::Stored);
            let mut text = String::new();
            mime.read_to_string(&mut text).unwrap();
            assert_eq!(text, "application/hwp+zip");
        }

        let read_entry = |arch: &mut ZipArchive<File>, name: &str| -> String {
            let mut f = arch.by_name(name).unwrap_or_else(|_| panic!("missing {name}"));
            let mut s = String::new();
            f.read_to_string(&mut s).unwrap();
            s
        };

        assert!(read_entry(&mut archive, "META-INF/container.xml").contains("Contents/content.hpf"));
        assert!(read_entry(&mut archive, "version.xml").contains("WORDPROCESSOR"));
        assert!(read_entry(&mut archive, "Contents/header.xml").contains("hh:head"));

        let hpf = read_entry(&mut archive, "Contents/content.hpf");
        assert!(hpf.contains("한글 문서 테스트"));
        assert!(hpf.contains("BinData/image1.png"));
        assert!(hpf.contains("isEmbeded=\"1\""));

        let sec = read_entry(&mut archive, "Contents/section0.xml");
        assert!(sec.contains("hp:secPr"));
        assert!(sec.contains("제목 1"));
        assert!(sec.contains("hp:tbl"));
        assert!(sec.contains("hp:pic"));
        assert!(sec.contains("binaryItemIDRef=\"image1\""));
        assert!(archive.by_name("BinData/image1.png").is_ok());
    }
}
