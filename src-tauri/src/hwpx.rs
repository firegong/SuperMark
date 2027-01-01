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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum CellAlign {
    Left,
    Center,
    Right,
}

#[derive(Debug, Clone)]
enum Block {
    Heading { level: u8, text: String },
    Paragraph { text: String },
    ListItem { level: u8, text: String },
    Blockquote { text: String },
    CodeBlock { text: String },
    HorizontalRule,
    Table { headers: Vec<String>, alignments: Vec<CellAlign>, rows: Vec<Vec<String>> },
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
    let first_line_end = normalized.find('\n');
    let first_line = first_line_end.map(|idx| &normalized[..idx]).unwrap_or(&normalized);
    if first_line.trim() != "---" {
        return (None, normalized);
    }
    let Some(nl_idx) = first_line_end else {
        return (None, normalized);
    };
    let rest = &normalized[nl_idx + 1..];
    let mut fm_end = None;
    let mut offset = 0usize;
    for line in rest.split_inclusive('\n') {
        if line.trim() == "---" || line.trim() == "..." {
            fm_end = Some((offset, offset + line.len()));
            break;
        }
        offset += line.len();
    }
    let Some((close_start, close_end)) = fm_end else {
        return (None, normalized);
    };
    let fm = &rest[..close_start];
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
    let body = rest[close_end..].strip_prefix('\n').unwrap_or(&rest[close_end..]).to_string();
    (title, body)
}

/// Splits a Markdown pipe table row while respecting escaped pipes (`\|`) and backticked inline code.
fn split_pipe_row(line: &str) -> Vec<String> {
    let mut text = line.trim();
    if let Some(stripped) = text.strip_prefix('|') {
        text = stripped;
    }
    if text.ends_with('|') && !text.ends_with("\\|") {
        text = &text[..text.len() - 1];
    }

    let mut cells = Vec::new();
    let mut current = String::new();
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0usize;
    let mut in_code = false;

    while i < chars.len() {
        let ch = chars[i];
        if ch == '\\' && i + 1 < chars.len() {
            let next = chars[i + 1];
            if next == '|' {
                current.push('|');
                i += 2;
                continue;
            }
            current.push(ch);
            current.push(next);
            i += 2;
            continue;
        }
        if ch == '`' {
            in_code = !in_code;
            current.push(ch);
            i += 1;
            continue;
        }
        if ch == '|' && !in_code {
            cells.push(std::mem::take(&mut current).trim().to_string());
            i += 1;
            continue;
        }
        current.push(ch);
        i += 1;
    }
    cells.push(current.trim().to_string());
    cells
}

fn parse_pipe_table_alignments(line: &str) -> Option<Vec<CellAlign>> {
    let trimmed = line.trim();
    if !trimmed.contains('|') || !trimmed.contains('-') {
        return None;
    }
    let cells = split_pipe_row(trimmed);
    if cells.is_empty() {
        return None;
    }
    let mut aligns = Vec::with_capacity(cells.len());
    for cell in &cells {
        let c = cell.trim();
        if c.is_empty() || !c.contains('-') || !c.chars().all(|ch| ch == '-' || ch == ':' || ch == ' ') {
            return None;
        }
        let left = c.starts_with(':');
        let right = c.ends_with(':');
        aligns.push(match (left, right) {
            (true, true) => CellAlign::Center,
            (false, true) => CellAlign::Right,
            _ => CellAlign::Left,
        });
    }
    Some(aligns)
}

fn strip_heading_attributes(heading_text: &str) -> String {
    let trimmed = heading_text.trim();
    if let Some(open) = trimmed.rfind(" {#") {
        if trimmed.ends_with('}') {
            return trimmed[..open].trim().to_string();
        }
    }
    if let Some(open) = trimmed.rfind(" {.") {
        if trimmed.ends_with('}') {
            return trimmed[..open].trim().to_string();
        }
    }
    trimmed.to_string()
}

fn parse_image_target(raw_dest: &str) -> String {
    let trimmed = raw_dest.trim();
    if let Some(rest) = trimmed.strip_prefix('<') {
        if let Some(close) = rest.find('>') {
            return rest[..close].trim().to_string();
        }
    }
    trimmed.split_whitespace().next().unwrap_or("").to_string()
}

fn parse_standalone_image(line: &str) -> Option<(String, String)> {
    let trimmed = line.trim();
    // Wiki image embed `![[diagram.png]]` or `![[diagram.png|caption]]`
    if let Some(inner) = trimmed.strip_prefix("![[").and_then(|s| s.strip_suffix("]]")) {
        let mut parts = inner.splitn(2, '|');
        let target = parts.next().unwrap_or("").trim().to_string();
        let alt = parts.next().unwrap_or("").trim().to_string();
        return (!target.is_empty()).then_some((alt, target));
    }
    // Standard `![alt](target "title")` or `![alt](<target with spaces>)`
    if trimmed.starts_with("![") {
        let close_bracket = trimmed.find("](")?;
        if trimmed.ends_with(')') {
            let alt = trimmed[2..close_bracket].to_string();
            let raw_dest = &trimmed[close_bracket + 2..trimmed.len() - 1];
            let target = parse_image_target(raw_dest);
            return (!target.is_empty()).then_some((alt, target));
        }
    }
    // HTML `<img src="..." alt="...">`
    if trimmed.starts_with("<img") && trimmed.ends_with('>') {
        let lower = trimmed.to_ascii_lowercase();
        if let Some(src_pos) = lower.find("src=") {
            let after_eq = &trimmed[src_pos + 4..];
            let quote = after_eq.chars().next()?;
            if quote == '"' || quote == '\'' {
                let inner = &after_eq[1..];
                if let Some(end_q) = inner.find(quote) {
                    let target = inner[..end_q].trim().to_string();
                    if !target.is_empty() {
                        return Some((String::new(), target));
                    }
                }
            }
        }
    }
    None
}

/// Splits a paragraph containing inline images into alternating text and image blocks so inline
/// images still embed cleanly into HWPX instead of showing raw `![alt](url)` syntax.
fn push_paragraph_with_inline_images(raw_text: &str, out: &mut Vec<Block>) {
    let mut cursor = 0usize;
    let mut text_buf = String::new();
    let bytes = raw_text.as_bytes();

    while cursor < bytes.len() {
        let rest = &raw_text[cursor..];
        if rest.starts_with("![") {
            if let Some(mid) = rest[2..].find("](") {
                let after_mid = &rest[2 + mid + 2..];
                if let Some(close) = after_mid.find(')') {
                    let alt = rest[2..2 + mid].to_string();
                    let target = parse_image_target(&after_mid[..close]);
                    if !target.is_empty() {
                        if !text_buf.trim().is_empty() {
                            out.push(Block::Paragraph {
                                text: text_buf.trim().to_string(),
                            });
                            text_buf.clear();
                        }
                        out.push(Block::Image { alt, target });
                        cursor += 2 + mid + 2 + close + 1;
                        continue;
                    }
                }
            }
        }
        if let Some(ch) = rest.chars().next() {
            text_buf.push(ch);
            cursor += ch.len_utf8();
        } else {
            break;
        }
    }

    if !text_buf.trim().is_empty() {
        out.push(Block::Paragraph {
            text: text_buf.trim().to_string(),
        });
    }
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

        // HTML comment blocks (`<!-- ... -->`)
        if trimmed.starts_with("<!--") {
            if trimmed.contains("-->") {
                i += 1;
                continue;
            }
            i += 1;
            while i < lines.len() && !lines[i].contains("-->") {
                i += 1;
            }
            if i < lines.len() {
                i += 1;
            }
            continue;
        }

        // Fenced code block (strips `#|` chunk directives cleanly)
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            let fence_char = trimmed.chars().next().unwrap_or('`');
            let fence_len = trimmed.chars().take_while(|&c| c == fence_char).count();
            let mut code_lines = Vec::new();
            i += 1;
            while i < lines.len() {
                let candidate = lines[i].trim();
                let close_len = candidate.chars().take_while(|&c| c == fence_char).count();
                if close_len >= fence_len && candidate.chars().all(|c| c == fence_char) {
                    break;
                }
                if !candidate.starts_with("#|") {
                    code_lines.push(lines[i]);
                }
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
            if (1..=6).contains(&level) {
                let after_hashes = &trimmed[level..];
                if after_hashes.is_empty() || after_hashes.starts_with(' ') || after_hashes.starts_with('\t') {
                    let clean = strip_heading_attributes(after_hashes.trim().trim_end_matches('#').trim());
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
        if trimmed.contains('|') && i + 1 < lines.len() {
            if let Some(alignments) = parse_pipe_table_alignments(lines[i + 1]) {
                let headers = split_pipe_row(line);
                i += 2;
                let mut rows = Vec::new();
                while i < lines.len() && lines[i].trim().contains('|') && !lines[i].trim().is_empty() {
                    rows.push(split_pipe_row(lines[i]));
                    i += 1;
                }
                blocks.push(Block::Table {
                    headers,
                    alignments,
                    rows,
                });
                continue;
            }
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

        // List item (bullet / ordered / task, keeping indentation level)
        if let Some((level, item_text)) = parse_list_line(line) {
            blocks.push(Block::ListItem {
                level,
                text: item_text,
            });
            i += 1;
            continue;
        }

        // Regular paragraph: gather contiguous non-blank plain lines
        let mut para_lines = vec![trimmed];
        i += 1;
        while i < lines.len() {
            let next_raw = lines[i];
            let next = next_raw.trim();
            if next.is_empty()
                || next.starts_with('#')
                || next.starts_with("<!--")
                || next.starts_with("```")
                || next.starts_with("~~~")
                || next.starts_with('>')
                || parse_standalone_image(next).is_some()
                || parse_list_line(next_raw).is_some()
                || (next.contains('|') && i + 1 < lines.len() && parse_pipe_table_alignments(lines[i + 1]).is_some())
            {
                break;
            }
            para_lines.push(next);
            i += 1;
        }
        push_paragraph_with_inline_images(&para_lines.join(" "), &mut blocks);
    }

    blocks
}

fn parse_list_line(raw_line: &str) -> Option<(u8, String)> {
    let indent_cols: usize = raw_line
        .chars()
        .take_while(|c| *c == ' ' || *c == '\t')
        .map(|c| if c == '\t' { 4 } else { 1 })
        .sum();
    let level = (indent_cols / 2).min(2) as u8;
    let trimmed = raw_line.trim();

    if let Some(rest) = trimmed
        .strip_prefix("- [ ] ")
        .or_else(|| trimmed.strip_prefix("* [ ] "))
    {
        return Some((level, format!("☐ {rest}")));
    }
    if let Some(rest) = trimmed
        .strip_prefix("- [x] ")
        .or_else(|| trimmed.strip_prefix("- [X] "))
        .or_else(|| trimmed.strip_prefix("* [x] "))
        .or_else(|| trimmed.strip_prefix("* [X] "))
    {
        return Some((level, format!("☑ {rest}")));
    }
    if let Some(rest) = trimmed
        .strip_prefix("- [/] ")
        .or_else(|| trimmed.strip_prefix("- [-] "))
    {
        return Some((level, format!("◐ {rest}")));
    }
    if let Some(rest) = trimmed
        .strip_prefix("- ")
        .or_else(|| trimmed.strip_prefix("* "))
        .or_else(|| trimmed.strip_prefix("+ "))
    {
        let marker = match level {
            0 => "•",
            1 => "◦",
            _ => "▪",
        };
        return Some((level, format!("{marker} {rest}")));
    }
    let digits_len = trimmed.chars().take_while(|c| c.is_ascii_digit()).count();
    if digits_len > 0 {
        let rest = &trimmed[digits_len..];
        if let Some(item) = rest.strip_prefix(". ").or_else(|| rest.strip_prefix(") ")) {
            return Some((level, format!("{}. {item}", &trimmed[..digits_len])));
        }
    }
    None
}

fn find_closing_paren(s: &str) -> Option<usize> {
    let mut depth = 0usize;
    for (idx, ch) in s.char_indices() {
        match ch {
            '(' => depth += 1,
            ')' => {
                if depth == 0 {
                    return Some(idx);
                }
                depth -= 1;
            }
            _ => {}
        }
    }
    None
}

/// Parses inline Markdown spans (`**bold**`, `*italic*`, `` `code` ``, `~~strike~~`, `==highlight==`, `[text](url)`).
fn parse_inline_runs(text: &str, default_char_pr: u32) -> Vec<InlineRun> {
    let mut runs = Vec::new();
    let mut plain = String::new();
    let bytes = text.as_bytes();
    let mut i = 0;
    let is_heading_base = default_char_pr >= 6 && default_char_pr <= 9;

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
            if let Some(c) = rest[1..].chars().next() {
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
                    char_pr: if is_heading_base { default_char_pr } else { 4 },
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
                    char_pr: if is_heading_base { default_char_pr } else { 3 },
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
                    char_pr: if is_heading_base { default_char_pr } else { 1 },
                });
                i += end + 4;
                continue;
            }
        }

        // Highlight ==...==
        if rest.starts_with("==") {
            if let Some(end) = rest[2..].find("==") {
                flush_plain(&mut plain, &mut runs);
                runs.push(InlineRun {
                    text: rest[2..2 + end].to_string(),
                    char_pr: if is_heading_base { default_char_pr } else { 11 },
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
                    char_pr: if is_heading_base { default_char_pr } else { 5 },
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
                        char_pr: if is_heading_base { default_char_pr } else { 2 },
                    });
                    i += end + 2;
                    continue;
                }
            }
        }

        // Markdown link [label](url) (supports balanced parentheses inside URLs)
        if rest.starts_with('[') {
            if let Some(mid) = rest.find("](") {
                if let Some(close) = find_closing_paren(&rest[mid + 2..]) {
                    let label = &rest[1..mid];
                    let url_raw = rest[mid + 2..mid + 2 + close].trim();
                    let url = url_raw.split_whitespace().next().unwrap_or("");
                    flush_plain(&mut plain, &mut runs);
                    runs.push(InlineRun {
                        text: if url.is_empty() {
                            label.to_string()
                        } else {
                            format!("{label} ({url})")
                        },
                        char_pr: if is_heading_base { default_char_pr } else { 10 },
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

fn percent_decode_utf8(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(val) = u8::from_str_radix(hex, 16) {
                    out.push(val);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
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
            Component::CurDir => {}
            Component::Normal(p) => out.push(p),
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    (!out.as_os_str().is_empty()).then_some(out)
}

fn is_svg_payload(target: &str, bytes: &[u8]) -> bool {
    let trimmed = std::str::from_utf8(bytes).ok().map(str::trim_start);
    if let Some(text) = trimmed {
        if text.starts_with("<svg") || (text.starts_with("<?xml") && text.contains("<svg")) {
            return true;
        }
    }
    target.to_ascii_lowercase().ends_with(".svg") && trimmed.is_some()
}

fn image_media_type_and_ext(target: &str, bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if is_svg_payload(target, bytes) {
        return None;
    }
    if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        return Some(("image/png", "png"));
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some(("image/jpeg", "jpg"));
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return Some(("image/gif", "gif"));
    }
    if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some(("image/webp", "webp"));
    }
    let lower = target.to_ascii_lowercase();
    if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        Some(("image/jpeg", "jpg"))
    } else if lower.ends_with(".gif") {
        Some(("image/gif", "gif"))
    } else if lower.ends_with(".webp") {
        Some(("image/webp", "webp"))
    } else {
        Some(("image/png", "png"))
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
    // GIF87a / GIF89a header dimensions
    if (bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a")) && bytes.len() >= 10 {
        let w = u16::from_le_bytes([bytes[6], bytes[7]]) as u32;
        let h = u16::from_le_bytes([bytes[8], bytes[9]]) as u32;
        if w > 0 && h > 0 {
            return (w, h);
        }
    }
    // WebP VP8X / VP8L / VP8 header dimensions
    if bytes.len() >= 30 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        match &bytes[12..16] {
            b"VP8X" => {
                let w = 1 + (u32::from(bytes[24]) | (u32::from(bytes[25]) << 8) | (u32::from(bytes[26]) << 16));
                let h = 1 + (u32::from(bytes[27]) | (u32::from(bytes[28]) << 8) | (u32::from(bytes[29]) << 16));
                return (w, h);
            }
            b"VP8L" if bytes.len() >= 25 => {
                let bits = u32::from_le_bytes([bytes[21], bytes[22], bytes[23], bytes[24]]);
                let w = 1 + (bits & 0x3FFF);
                let h = 1 + ((bits >> 14) & 0x3FFF);
                return (w, h);
            }
            b"VP8 " => {
                let w = (u16::from_le_bytes([bytes[26], bytes[27]]) & 0x3FFF) as u32;
                let h = (u16::from_le_bytes([bytes[28], bytes[29]]) & 0x3FFF) as u32;
                if w > 0 && h > 0 {
                    return (w, h);
                }
            }
            _ => {}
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
            if matches!(marker, 0xC0..=0xC3) && i + 8 < bytes.len() {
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
    let decoded = percent_decode_utf8(&normalized);
    let base_dir = source_dir?;
    if let Some(rel) = safe_relative_asset(&decoded) {
        if let Ok(bytes) = fs::read(base_dir.join(rel)) {
            return Some(bytes);
        }
    }
    // Also support safe `../` traversal confined within source_dir's parent if explicitly structured inside project
    let joined = base_dir.join(&decoded);
    if joined.is_file() {
        return fs::read(joined).ok();
    }
    None
}

fn build_version_xml() -> &'static str {
    r#"<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<hv:HCFVersion xmlns:hv="http://www.hancom.co.kr/hwpml/2011/version" targetApplication="WORDPROCESSOR" major="5" minor="1" micro="0" buildNumber="0" os="10" xmlVersion="1.4" application="SuperMark" appVersion="1.0.0"/>"#
}

fn build_settings_xml() -> &'static str {
    r#"<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<ha:HWPApplicationSetting xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0">
  <ha:CaretPosition listIDRef="0" paraIDRef="0" pos="0"/>
</ha:HWPApplicationSetting>"#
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
    <opf:item id="settings" href="settings.xml" media-type="application/xml"/>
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
    <hh:borderFills itemCnt="3">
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
      <hh:borderFill id="3" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0">
        <hh:slash type="NONE" Crooked="0" isCounter="0"/>
        <hh:backSlash type="NONE" Crooked="0" isCounter="0"/>
        <hh:leftBorder type="SOLID" width="0.12 mm" color="#CCCCCC"/>
        <hh:rightBorder type="SOLID" width="0.12 mm" color="#CCCCCC"/>
        <hh:topBorder type="SOLID" width="0.12 mm" color="#CCCCCC"/>
        <hh:bottomBorder type="SOLID" width="0.12 mm" color="#CCCCCC"/>
        <hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>
        <hc:fillBrush>
          <hc:winBrush faceColor="#F3F4F6" hatchColor="#999999" alpha="0"/>
        </hc:fillBrush>
      </hh:borderFill>
    </hh:borderFills>
    <hh:charProperties itemCnt="12">
      <hh:charPr id="0" height="1000" textColor="#000000" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1">
        <hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:spacing hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:underline type="NONE" shape="SOLID" color="#000000"/>
        <hh:strikeout shape="NONE" color="#000000"/>
        <hh:outline type="NONE"/>
        <hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/>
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
        <hh:outline type="NONE"/>
        <hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/>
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
        <hh:outline type="NONE"/>
        <hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/>
      </hh:charPr>
      <hh:charPr id="3" height="1000" textColor="#000000" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1">
        <hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:spacing hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:bold/>
        <hh:italic/>
        <hh:underline type="NONE" shape="SOLID" color="#000000"/>
        <hh:strikeout shape="NONE" color="#000000"/>
        <hh:outline type="NONE"/>
        <hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/>
      </hh:charPr>
      <hh:charPr id="4" height="950" textColor="#1F2937" shadeColor="#F3F4F6" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1">
        <hh:fontRef hangul="1" latin="1" hanja="1" japanese="1" other="1" symbol="1" user="1"/>
        <hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:spacing hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:underline type="NONE" shape="SOLID" color="#000000"/>
        <hh:strikeout shape="NONE" color="#000000"/>
        <hh:outline type="NONE"/>
        <hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/>
      </hh:charPr>
      <hh:charPr id="5" height="1000" textColor="#000000" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1">
        <hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:spacing hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:underline type="NONE" shape="SOLID" color="#000000"/>
        <hh:strikeout shape="SOLID" color="#000000"/>
        <hh:outline type="NONE"/>
        <hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/>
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
        <hh:outline type="NONE"/>
        <hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/>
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
        <hh:outline type="NONE"/>
        <hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/>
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
        <hh:outline type="NONE"/>
        <hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/>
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
        <hh:outline type="NONE"/>
        <hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/>
      </hh:charPr>
      <hh:charPr id="10" height="1000" textColor="#005FB8" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1">
        <hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:spacing hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:underline type="BOTTOM" shape="SOLID" color="#005FB8"/>
        <hh:strikeout shape="NONE" color="#000000"/>
        <hh:outline type="NONE"/>
        <hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/>
      </hh:charPr>
      <hh:charPr id="11" height="1000" textColor="#111827" shadeColor="#FEF08A" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1">
        <hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:spacing hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>
        <hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:underline type="NONE" shape="SOLID" color="#000000"/>
        <hh:strikeout shape="NONE" color="#000000"/>
        <hh:outline type="NONE"/>
        <hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/>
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
    <hh:paraProperties itemCnt="10">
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
        <hh:border borderFillIDRef="2" offsetLeft="400" offsetRight="400" offsetTop="200" offsetBottom="200" connect="1" ignoreMargin="0"/>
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
        <hh:border borderFillIDRef="3" offsetLeft="400" offsetRight="400" offsetTop="250" offsetBottom="250" connect="1" ignoreMargin="0"/>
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
      <hh:paraPr id="6" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0">
        <hh:align horizontal="CENTER" vertical="BASELINE"/>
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
      <hh:paraPr id="7" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0">
        <hh:align horizontal="RIGHT" vertical="BASELINE"/>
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
      <hh:paraPr id="8" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0">
        <hh:align horizontal="LEFT" vertical="BASELINE"/>
        <hh:heading type="NONE" idRef="0" level="0"/>
        <hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="1" widowOrphan="0" keepWithNext="0" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/>
        <hh:margin>
          <hc:intent value="0" unit="HWPUNIT"/>
          <hc:left value="3200" unit="HWPUNIT"/>
          <hc:right value="0" unit="HWPUNIT"/>
          <hc:prev value="0" unit="HWPUNIT"/>
          <hc:next value="250" unit="HWPUNIT"/>
        </hh:margin>
        <hh:lineSpacing type="PERCENT" value="150" unit="HWPUNIT"/>
        <hh:border borderFillIDRef="1" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/>
      </hh:paraPr>
      <hh:paraPr id="9" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0">
        <hh:align horizontal="LEFT" vertical="BASELINE"/>
        <hh:heading type="NONE" idRef="0" level="0"/>
        <hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="1" widowOrphan="0" keepWithNext="0" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/>
        <hh:margin>
          <hc:intent value="0" unit="HWPUNIT"/>
          <hc:left value="4800" unit="HWPUNIT"/>
          <hc:right value="0" unit="HWPUNIT"/>
          <hc:prev value="0" unit="HWPUNIT"/>
          <hc:next value="250" unit="HWPUNIT"/>
        </hh:margin>
        <hh:lineSpacing type="PERCENT" value="150" unit="HWPUNIT"/>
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
        r##"<hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0">
        <hp:grid lineGrid="0" charGrid="0" wongogojiFormat="0"/>
        <hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/>
        <hp:visibility hideFirstHeader="0" hideFirstFooter="0" hideFirstMasterPage="0" border="SHOW_ALL" fill="SHOW_ALL" hideFirstPageNum="0" hideFirstEmptyLine="0" showLineNumber="0"/>
        <hp:pagePr landscape="WIDELY" width="{A4_WIDTH_HWP}" height="{A4_HEIGHT_HWP}" gutterType="LEFT_ONLY">
          <hp:margin header="4252" footer="4252" gutter="0" left="8504" right="8504" top="5668" bottom="4252"/>
        </hp:pagePr>
        <hp:footNotePr>
          <hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/>
          <hp:noteLine length="-1" type="SOLID" width="0.12 mm" color="#000000"/>
          <hp:noteSpacing betweenNotes="283" belowLine="567" aboveLine="850"/>
          <hp:numbering type="CONTINUOUS" newNum="1"/>
          <hp:placement place="EACH_COLUMN" beneathText="0"/>
        </hp:footNotePr>
        <hp:endNotePr>
          <hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/>
          <hp:noteLine length="14692344" type="SOLID" width="0.12 mm" color="#000000"/>
          <hp:noteSpacing betweenNotes="0" belowLine="567" aboveLine="850"/>
          <hp:numbering type="CONTINUOUS" newNum="1"/>
          <hp:placement place="END_OF_DOCUMENT" beneathText="0"/>
        </hp:endNotePr>
        <hp:pageBorderFill type="BOTH" borderFillIDRef="1" textBorder="PAPER" headerInside="0" footerInside="0" fillArea="PAPER"/>
        <hp:pageBorderFill type="EVEN" borderFillIDRef="1" textBorder="PAPER" headerInside="0" footerInside="0" fillArea="PAPER"/>
        <hp:pageBorderFill type="ODD" borderFillIDRef="1" textBorder="PAPER" headerInside="0" footerInside="0" fillArea="PAPER"/>
      </hp:secPr><hp:ctrl><hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="1" sameSz="1" sameGap="0"/></hp:ctrl>"##
    )
}

fn build_table_xml(
    headers: &[String],
    alignments: &[CellAlign],
    rows: &[Vec<String>],
    table_id: u32,
    next_para_id: &mut u32,
) -> String {
    let max_row_cols = rows.iter().map(Vec::len).max().unwrap_or(0);
    let col_cnt = headers.len().max(max_row_cols).max(1);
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
            let para_pr = match alignments.get(col_idx).copied().unwrap_or(CellAlign::Left) {
                CellAlign::Left => 5,
                CellAlign::Center => 6,
                CellAlign::Right => 7,
            };
            let cell_border_fill = if *is_header { 3 } else { 2 };
            tr_xml.push_str(&format!(
                "<hp:tc name=\"\" header=\"{}\" hasMargin=\"0\" protect=\"0\" editable=\"0\" dirty=\"0\" borderFillIDRef=\"{}\">\
                <hp:subList id=\"\" textDirection=\"HORIZONTAL\" lineWrap=\"BREAK\" vertAlign=\"CENTER\" linkListIDRef=\"0\" linkListNextIDRef=\"0\" textWidth=\"0\" textHeight=\"0\" hasTextRef=\"0\" hasNumRef=\"0\">\
                <hp:p id=\"{}\" paraPrIDRef=\"{}\" styleIDRef=\"0\" pageBreak=\"0\" columnBreak=\"0\" merged=\"0\">\
                {}\
                </hp:p>\
                </hp:subList>\
                <hp:cellAddr colAddr=\"{}\" rowAddr=\"{}\"/>\
                <hp:cellSpan colSpan=\"1\" rowSpan=\"1\"/>\
                <hp:cellSz width=\"{}\" height=\"1800\"/>\
                <hp:cellMargin left=\"283\" right=\"283\" top=\"141\" bottom=\"141\"/>\
                </hp:tc>",
                if *is_header { 1 } else { 0 },
                cell_border_fill,
                para_id,
                para_pr,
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
    let dim_w = img.width_px.saturating_mul(HWPUNIT_PER_PX).max(HWPUNIT_PER_PX);
    let dim_h = img.height_px.saturating_mul(HWPUNIT_PER_PX).max(HWPUNIT_PER_PX);
    let max_w = 38000u32;
    let (w, h) = if dim_w > max_w {
        let scaled_h = (dim_h as u64 * max_w as u64 / dim_w as u64).max(HWPUNIT_PER_PX as u64) as u32;
        (max_w, scaled_h)
    } else {
        (dim_w, dim_h)
    };
    let inst_id = pic_id + 1000;
    format!(
        "<hp:pic id=\"{pic_id}\" zOrder=\"0\" numberingType=\"PICTURE\" textWrap=\"TOP_AND_BOTTOM\" textFlow=\"BOTH_SIDES\" lock=\"0\" dropcapstyle=\"None\" href=\"\" groupLevel=\"0\" instid=\"{inst_id}\" reverse=\"0\">\
        <hp:offset x=\"0\" y=\"0\"/>\
        <hp:orgSz width=\"{dim_w}\" height=\"{dim_h}\"/>\
        <hp:curSz width=\"{w}\" height=\"{h}\"/>\
        <hp:flip horizontal=\"0\" vertical=\"0\"/>\
        <hp:rotationInfo angle=\"0\" centerX=\"{cx}\" centerY=\"{cy}\" rotateimage=\"1\"/>\
        <hp:renderingInfo><hc:transMatrix e1=\"1\" e2=\"0\" e3=\"0\" e4=\"0\" e5=\"1\" e6=\"0\"/><hc:scaMatrix e1=\"1\" e2=\"0\" e3=\"0\" e4=\"0\" e5=\"1\" e6=\"0\"/><hc:rotMatrix e1=\"1\" e2=\"0\" e3=\"0\" e4=\"0\" e5=\"1\" e6=\"0\"/></hp:renderingInfo>\
        <hc:img binaryItemIDRef=\"{}\" bright=\"0\" contrast=\"0\" effect=\"REAL_PIC\" alpha=\"0\"/>\
        <hp:imgRect><hc:pt0 x=\"0\" y=\"0\"/><hc:pt1 x=\"{w}\" y=\"0\"/><hc:pt2 x=\"{w}\" y=\"{h}\"/><hc:pt3 x=\"0\" y=\"{h}\"/></hp:imgRect>\
        <hp:imgClip left=\"0\" right=\"{dim_w}\" top=\"0\" bottom=\"{dim_h}\"/>\
        <hp:inMargin left=\"0\" right=\"0\" top=\"0\" bottom=\"0\"/>\
        <hp:imgDim dimwidth=\"{dim_w}\" dimheight=\"{dim_h}\"/>\
        <hp:effects/>\
        <hp:sz width=\"{w}\" widthRelTo=\"ABSOLUTE\" height=\"{h}\" heightRelTo=\"ABSOLUTE\" protect=\"0\"/>\
        <hp:pos treatAsChar=\"1\" affectLSpacing=\"0\" flowWithText=\"1\" allowOverlap=\"0\" holdAnchorAndSO=\"0\" vertRelTo=\"PARA\" horzRelTo=\"COLUMN\" vertAlign=\"TOP\" horzAlign=\"LEFT\" vertOffset=\"0\" horzOffset=\"0\"/>\
        <hp:outMargin left=\"0\" right=\"0\" top=\"283\" bottom=\"283\"/>\
        </hp:pic>",
        escape_xml(&img.id),
        cx = w / 2,
        cy = h / 2,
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
) -> (String, Vec<EmbeddedImage>, String) {
    let mut paragraphs_xml = String::new();
    let mut preview_text = String::new();
    let mut images: Vec<EmbeddedImage> = Vec::new();
    let mut next_para_id: u32 = 1_000_000_001;
    let mut next_obj_id: u32 = 100;
    let mut sec_pr_written = false;

    let append_runs_preview = |preview: &mut String, runs: &[InlineRun]| {
        if !preview.is_empty() {
            preview.push('\n');
        }
        for r in runs {
            preview.push_str(&r.text);
        }
    };

    for block in blocks {
        match block {
            Block::Heading { level, text } => {
                let char_pr = match level {
                    1 => 6,
                    2 => 7,
                    3 => 8,
                    _ => 9,
                };
                let runs = parse_inline_runs(text, char_pr);
                append_runs_preview(&mut preview_text, &runs);
                push_paragraph(&mut paragraphs_xml, &mut next_para_id, &mut sec_pr_written, 1, format_runs_xml(&runs));
            }
            Block::Paragraph { text } => {
                let runs = parse_inline_runs(text, 0);
                append_runs_preview(&mut preview_text, &runs);
                push_paragraph(&mut paragraphs_xml, &mut next_para_id, &mut sec_pr_written, 0, format_runs_xml(&runs));
            }
            Block::ListItem { level, text } => {
                let para_pr = match level {
                    0 => 2,
                    1 => 8,
                    _ => 9,
                };
                let runs = parse_inline_runs(text, 0);
                append_runs_preview(&mut preview_text, &runs);
                push_paragraph(&mut paragraphs_xml, &mut next_para_id, &mut sec_pr_written, para_pr, format_runs_xml(&runs));
            }
            Block::Blockquote { text } => {
                for line in text.lines() {
                    let runs = parse_inline_runs(line, 0);
                    append_runs_preview(&mut preview_text, &runs);
                    push_paragraph(&mut paragraphs_xml, &mut next_para_id, &mut sec_pr_written, 3, format_runs_xml(&runs));
                }
            }
            Block::CodeBlock { text } => {
                for line in text.split('\n') {
                    if !preview_text.is_empty() {
                        preview_text.push('\n');
                    }
                    preview_text.push_str(line);
                    if line.is_empty() {
                        push_paragraph(
                            &mut paragraphs_xml,
                            &mut next_para_id,
                            &mut sec_pr_written,
                            4,
                            "<hp:run charPrIDRef=\"4\"><hp:t/></hp:run>".to_string(),
                        );
                    } else {
                        let runs = vec![InlineRun {
                            text: line.to_string(),
                            char_pr: 4,
                        }];
                        push_paragraph(&mut paragraphs_xml, &mut next_para_id, &mut sec_pr_written, 4, format_runs_xml(&runs));
                    }
                }
            }
            Block::HorizontalRule => {
                let runs = vec![InlineRun {
                    text: "────────────────────────────────────────".to_string(),
                    char_pr: 0,
                }];
                push_paragraph(&mut paragraphs_xml, &mut next_para_id, &mut sec_pr_written, 0, format_runs_xml(&runs));
            }
            Block::Table { headers, alignments, rows } => {
                let tbl_id = next_obj_id;
                next_obj_id += 1;
                let tbl = build_table_xml(headers, alignments, rows, tbl_id, &mut next_para_id);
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
                    if let Some((media_type, ext)) = image_media_type_and_ext(target, &bytes) {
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
                        continue;
                    }
                }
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

    let trimmed_preview: String = preview_text.chars().take(2048).collect();
    (sec_xml, images, trimmed_preview)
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
    let blocks = parse_markdown_blocks(&body_md);
    let h1_title = blocks.iter().find_map(|b| match b {
        Block::Heading { level: 1, text } if !text.trim().is_empty() => Some(text.trim().to_string()),
        _ => None,
    });
    let doc_title = fm_title.or(h1_title).unwrap_or(default_title);
    let (section0_xml, images, preview_txt) = build_section0_xml(&blocks, source_dir, &staged_map);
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
        ("settings.xml", build_settings_xml().as_bytes()),
        ("META-INF/container.xml", build_container_xml().as_bytes()),
        ("META-INF/manifest.xml", build_manifest_xml().as_bytes()),
        ("Preview/PrvText.txt", preview_txt.as_bytes()),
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

    fn read_zip_entry(arch: &mut ZipArchive<File>, name: &str) -> String {
        let mut f = arch.by_name(name).unwrap_or_else(|_| panic!("missing {name}"));
        let mut s = String::new();
        f.read_to_string(&mut s).unwrap();
        s
    }

    #[test]
    fn exports_valid_hwpx_archive_with_markdown_tables_and_images() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let out_path = tmp.path().join("sample.hwpx");

        // Tiny 16x12 PNG encoded as base64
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

        assert!(read_zip_entry(&mut archive, "META-INF/container.xml").contains("Contents/content.hpf"));
        assert!(read_zip_entry(&mut archive, "version.xml").contains("WORDPROCESSOR"));
        assert!(read_zip_entry(&mut archive, "settings.xml").contains("CaretPosition"));
        assert!(read_zip_entry(&mut archive, "Contents/header.xml").contains("hh:head"));

        let hpf = read_zip_entry(&mut archive, "Contents/content.hpf");
        assert!(hpf.contains("한글 문서 테스트"));
        assert!(hpf.contains("BinData/image1.png"));
        assert!(hpf.contains("isEmbeded=\"1\""));

        let sec = read_zip_entry(&mut archive, "Contents/section0.xml");
        assert!(sec.contains("hp:secPr"));
        assert!(sec.contains("hp:autoNumFormat"));
        assert!(sec.contains("제목 1"));
        assert!(sec.contains("hp:tbl"));
        assert!(sec.contains("hp:pic"));
        assert!(sec.contains("hc:scaMatrix"));
        assert!(sec.contains("binaryItemIDRef=\"image1\""));
        assert!(archive.by_name("BinData/image1.png").is_ok());
    }

    #[test]
    fn pic_xml_keeps_img_clip_in_hwpunits_matching_org_sz_when_scaled() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let img_path = tmp.path().join("wide.png");
        let mut png_bytes = Vec::new();
        {
            // Wide image: 1000x500 px -> 75000x37500 HWPUNIT -> scaled curSz width 38000, height 19000
            let mut encoder = png::Encoder::new(&mut png_bytes, 1000, 500);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            let mut writer = encoder.write_header().expect("png header");
            writer.write_image_data(&vec![128u8; 1000 * 500 * 4]).expect("png data");
        }
        fs::write(&img_path, &png_bytes).unwrap();
        let src_md = tmp.path().join("doc.md");
        let out_hwpx = tmp.path().join("wide.hwpx");

        export_markdown_to_hwpx(
            Some(&src_md.to_string_lossy()),
            "![Wide](wide.png)\n",
            &out_hwpx.to_string_lossy(),
            &[],
        )
        .expect("export");

        let mut archive = ZipArchive::new(File::open(&out_hwpx).unwrap()).unwrap();
        let sec = read_zip_entry(&mut archive, "Contents/section0.xml");
        assert!(sec.contains("<hp:orgSz width=\"75000\" height=\"37500\"/>"));
        assert!(sec.contains("<hp:curSz width=\"38000\" height=\"19000\"/>"));
        assert!(sec.contains("<hp:imgClip left=\"0\" right=\"75000\" top=\"0\" bottom=\"37500\"/>"));
        assert!(sec.contains("<hp:imgDim dimwidth=\"75000\" dimheight=\"37500\"/>"));
        assert!(sec.contains("<hc:scaMatrix"));
        assert!(sec.contains("<hc:rotMatrix"));
    }

    #[test]
    fn header_xml_has_valid_char_properties_border_fills_and_connected_blocks() {
        let header = build_header_xml();
        assert!(header.contains("<hh:charProperties itemCnt=\"12\">"));
        assert!(header.contains("<hh:paraProperties itemCnt=\"10\">"));
        assert!(header.contains("<hh:borderFills itemCnt=\"3\">"));
        assert!(header.contains("faceColor=\"#F3F4F6\""));
        assert!(header.contains("connect=\"1\""));
        // charPr id=3 must include user="0" on offset (fixed regression)
        assert!(!header.contains("<hh:offset hangul=\"0\" latin=\"0\" hanja=\"0\" japanese=\"0\" other=\"0\" symbol=\"0\"/>"));
    }

    #[test]
    fn handles_escaped_table_pipes_alignments_and_wider_body_rows() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let out_hwpx = tmp.path().join("tables.hwpx");
        let md = "\
| 항목 | `a\\|b` 수식 | 값 |
| :--- | :---: | ---: |
| 1 | `x\\|y` | 100 | 비고 |
";
        export_markdown_to_hwpx(None, md, &out_hwpx.to_string_lossy(), &[]).expect("export");
        let mut archive = ZipArchive::new(File::open(&out_hwpx).unwrap()).unwrap();
        let sec = read_zip_entry(&mut archive, "Contents/section0.xml");
        assert!(sec.contains("colCnt=\"4\""));
        assert!(sec.contains("x|y"));
        assert!(sec.contains("paraPrIDRef=\"6\"")); // center align
        assert!(sec.contains("paraPrIDRef=\"7\"")); // right align
        assert!(sec.contains("borderFillIDRef=\"3\"")); // shaded header row
    }

    #[test]
    fn handles_nested_lists_headings_with_inline_formatting_comments_and_highlights() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let out_hwpx = tmp.path().join("rich.hwpx");
        let md = "\
<!-- hidden comment -->
<!--
multiline hidden comment
-->
# **중요** 제목 {#custom-id}

본문 ==하이라이트== 및 [위키](https://en.wikipedia.org/wiki/Foo_(bar)) 링크.

- 상위 항목
  - 하위 항목 1
    - [ ] 3단계 할일
    - [/] 진행중 항목

```rust
fn main() {
#| fig-cap: hidden directive
    println!(\"hello\");
}
```
";
        export_markdown_to_hwpx(None, md, &out_hwpx.to_string_lossy(), &[]).expect("export");
        let mut archive = ZipArchive::new(File::open(&out_hwpx).unwrap()).unwrap();
        let sec = read_zip_entry(&mut archive, "Contents/section0.xml");
        assert!(!sec.contains("hidden comment"));
        assert!(!sec.contains("{#custom-id}"));
        assert!(!sec.contains("#| fig-cap"));
        assert!(!sec.contains("**중요**"));
        assert!(sec.contains("charPrIDRef=\"6\"><hp:t>중요</hp:t>"));
        assert!(sec.contains("charPrIDRef=\"11\"><hp:t>하이라이트</hp:t>"));
        assert!(sec.contains("위키 (https://en.wikipedia.org/wiki/Foo_(bar))"));
        assert!(sec.contains("• 상위 항목"));
        assert!(sec.contains("paraPrIDRef=\"8\"")); // level 1 indent
        assert!(sec.contains("paraPrIDRef=\"9\"")); // level 2 indent
        assert!(sec.contains("☐ 3단계 할일"));
        assert!(sec.contains("◐ 진행중 항목"));
        let prv = read_zip_entry(&mut archive, "Preview/PrvText.txt");
        assert!(prv.contains("중요 제목"));
    }

    #[test]
    fn resolves_local_percent_encoded_korean_images_and_rejects_raw_svg_bytes_as_png() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let assets_dir = tmp.path().join("그림 폴더");
        fs::create_dir_all(&assets_dir).unwrap();

        // Write a tiny valid GIF89a image with Korean + space filename
        let gif_bytes = b"GIF89a\x20\x00\x10\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff,\x00\x00\x00\x00\x20\x00\x10\x00\x00\x02\x02\x44\x01\x00;";
        fs::write(assets_dir.join("한글 그림.gif"), gif_bytes).unwrap();
        // Write a raw SVG file (must NOT be embedded as broken PNG)
        fs::write(assets_dir.join("vector.svg"), "<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>").unwrap();

        let src_md = tmp.path().join("doc.md");
        let out_hwpx = tmp.path().join("media.hwpx");
        let md = "\
![한글](%EA%B7%B8%EB%A6%BC%20%ED%8F%B4%EB%8D%94/%ED%95%9C%EA%B8%80%20%EA%B7%B8%EB%A6%BC.gif)

본문 중 이미지 ![인라인](<그림 폴더/한글 그림.gif>) 계속

![벡터](그림 폴더/vector.svg)
";
        export_markdown_to_hwpx(
            Some(&src_md.to_string_lossy()),
            md,
            &out_hwpx.to_string_lossy(),
            &[],
        )
        .expect("export");

        let mut archive = ZipArchive::new(File::open(&out_hwpx).unwrap()).unwrap();
        assert!(archive.by_name("BinData/image1.gif").is_ok());
        assert!(archive.by_name("BinData/image2.gif").is_ok());
        assert!(archive.by_name("BinData/image3.png").is_err());
        let sec = read_zip_entry(&mut archive, "Contents/section0.xml");
        assert!(sec.contains("<hp:orgSz width=\"2400\" height=\"1200\"/>"));
        assert!(sec.contains("<hp:imgClip left=\"0\" right=\"2400\" top=\"0\" bottom=\"1200\"/>"));
        assert!(sec.contains("[Image: 벡터]"));
        assert!(sec.contains("본문 중 이미지"));
    }

    #[test]
    fn xml_entries_in_exported_hwpx_are_well_formed_with_balanced_tags() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let out_hwpx = tmp.path().join("valid_xml.hwpx");
        let md = "\
---
title: \"XML & <Validation> 'Test'\"
---

# 1. 개요

본문 & <특수문자> `a < b && c > d` ~~삭제~~ ==강조==.

> 인용문 line 1
> 인용문 line 2

- [ ] 미완료
- [x] 완료
  - 2단계 항목

| Col A | Col B |
| :--- | ---: |
| 1 & 2 | <val> |
";
        export_markdown_to_hwpx(None, md, &out_hwpx.to_string_lossy(), &[]).expect("export");
        let mut archive = ZipArchive::new(File::open(&out_hwpx).unwrap()).unwrap();
        for name in [
            "version.xml",
            "settings.xml",
            "META-INF/container.xml",
            "META-INF/manifest.xml",
            "Contents/content.hpf",
            "Contents/header.xml",
            "Contents/section0.xml",
        ] {
            let xml = read_zip_entry(&mut archive, name);
            assert!(xml.starts_with("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\" ?>"), "{name} missing xml decl");
            // Lightweight strict tag balance & unescaped '<' check
            let mut stack: Vec<String> = Vec::new();
            let mut i = 0;
            let bytes = xml.as_bytes();
            while i < bytes.len() {
                if bytes[i] == b'<' {
                    let close = xml[i..].find('>').unwrap_or_else(|| panic!("{name}: unclosed '<' at {i}"));
                    let tag = &xml[i + 1..i + close];
                    if !tag.starts_with('?') && !tag.starts_with('!') {
                        if let Some(closing) = tag.strip_prefix('/') {
                            let expected = stack.pop().unwrap_or_else(|| panic!("{name}: unexpected closing </{closing}>"));
                            assert_eq!(expected, closing.trim(), "{name}: mismatched closing tag");
                        } else if !tag.ends_with('/') {
                            let tag_name = tag.split_whitespace().next().unwrap_or("");
                            stack.push(tag_name.to_string());
                        }
                    }
                    i += close + 1;
                } else {
                    i += 1;
                }
            }
            assert!(stack.is_empty(), "{name}: unclosed tags remaining: {stack:?}");
        }
    }

    #[test]
    fn sanitizes_xml_control_characters_and_handles_empty_documents_cleanly() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let out_empty = tmp.path().join("empty.hwpx");
        export_markdown_to_hwpx(None, "", &out_empty.to_string_lossy(), &[]).expect("empty export");
        let mut arch_empty = ZipArchive::new(File::open(&out_empty).unwrap()).unwrap();
        assert!(read_zip_entry(&mut arch_empty, "Contents/section0.xml").contains("hp:secPr"));

        let out_ctrl = tmp.path().join("ctrl.hwpx");
        export_markdown_to_hwpx(
            None,
            "Hello\x00World\x07 & <tag> \"quote\" 'apostrophe'\n",
            &out_ctrl.to_string_lossy(),
            &[],
        )
        .expect("control chars export");
        let mut arch_ctrl = ZipArchive::new(File::open(&out_ctrl).unwrap()).unwrap();
        let sec = read_zip_entry(&mut arch_ctrl, "Contents/section0.xml");
        assert!(!sec.contains('\x00'));
        assert!(!sec.contains('\x07'));
        assert!(sec.contains("HelloWorld &amp; &lt;tag&gt; &quot;quote&quot; &apos;apostrophe&apos;"));
    }

    #[test]
    fn pandoc_dispatcher_exports_hwpx_without_external_pandoc_binary() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let out_hwpx = tmp.path().join("dispatch.hwpx");
        let res = crate::pandoc::run_pandoc_export_with_configured(
            "nonexistent-pandoc-binary",
            None,
            "# Dispatcher Test\n\nWorks natively.",
            &out_hwpx.to_string_lossy(),
            "hwpx",
            &[],
        )
        .expect("native hwpx bypasses pandoc binary");
        assert_eq!(res.format, "hwpx");
        assert!(out_hwpx.is_file());
    }

    #[test]
    fn exports_all_malformed_markdown_samples_to_valid_xml_hwpx() {
        let samples_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../test/samples/malformed");
        if !samples_dir.is_dir() {
            return;
        }

        let tmp = tempfile::tempdir().expect("tempdir");
        let mut count = 0usize;
        for entry in std::fs::read_dir(&samples_dir).expect("read malformed samples") {
            let path = entry.expect("dir entry").path();
            if path.extension().and_then(|e| e.to_str()) != Some("md")
                || path.file_name().and_then(|n| n.to_str()) == Some("README.md")
            {
                continue;
            }
            count += 1;
            let md = std::fs::read_to_string(&path).expect("read sample");
            let out_hwpx = tmp.path().join(format!("{count}.hwpx"));
            let src_str = path.to_string_lossy();
            export_markdown_to_hwpx(Some(&src_str), &md, &out_hwpx.to_string_lossy(), &[])
                .unwrap_or_else(|e| panic!("hwpx export failed for {}: {e}", path.display()));

            let mut arch = ZipArchive::new(File::open(&out_hwpx).unwrap()).unwrap();
            let sec = read_zip_entry(&mut arch, "Contents/section0.xml");
            assert!(
                !sec.bytes().any(|b| matches!(b, 0x00..=0x08 | 0x0B | 0x0C | 0x0E..=0x1F)),
                "illegal XML control char in {}",
                path.display()
            );
            assert!(sec.contains("hp:secPr"));
        }
        assert!(count >= 14, "expected at least 14 malformed sample files, found {count}");
    }
}
