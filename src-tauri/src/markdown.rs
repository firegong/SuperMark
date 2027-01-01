//! Fast linear-time native Rust Markdown parser & HTML renderer (`PERF-001` Phase 4).
//!
//! Designed as a safe, zero-dependency accelerator for large Markdown documents that use
//! CommonMark, GFM (tables, strikethrough, task lists), GitHub callouts (`[!NOTE]`, …),
//! highlight (`==…==`), and SuperMark preview block/scroll-sync contracts (`data-line`).
//!
//! Documents that rely on stateful or custom SuperMark Format features (YAML/MMD frontmatter,
//! `@include`/`@import`, `[[wikilink]]`, `![[embed]]`, math `$...$`, citations `@key`,
//! footnotes `[^id]`, fenced divs `:::`, grid tables, merged table cells, captions, labels,
//! syntax-highlighted / diagram fences, or executable chunks) immediately return
//! `handled = false` so the TypeScript `SuperMarkdownEngine` handles them identically.

use serde::Serialize;
use std::collections::HashMap;
use std::fmt::Write as _;
use std::time::Instant;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeRenderResult {
    pub handled: bool,
    pub html: String,
    pub elapsed_ms: f64,
    pub bytes: usize,
    pub blocks: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeBenchmarkReport {
    pub lines: usize,
    pub bytes: usize,
    pub blocks: usize,
    pub elapsed_ms: f64,
    pub throughput_mb_per_sec: f64,
}

/// Checks in a single linear scan whether `markdown` is eligible for the zero-overhead
/// native Rust fast path. Any SuperMark Format extension syntax returns `false` so the
/// TypeScript `SuperMarkdownEngine` renders those documents without divergence.
pub fn supports_native_fast_path(markdown: &str) -> bool {
    if markdown.is_empty() {
        return true;
    }

    let mut lines = markdown.split('\n');
    let Some(first_raw) = lines.next() else {
        return true;
    };
    let first = first_raw.trim_end_matches('\r');
    let first_trimmed = first.trim();
    if first_trimmed == "---" || looks_like_mmd_metadata_line(first) {
        return false;
    }

    let mut in_fence: Option<(char, usize)> = None;
    let mut prev_non_blank_paragraph_candidate = false;

    for raw in markdown.split('\n') {
        let line = raw.trim_end_matches('\r');
        let trimmed = line.trim();

        if let Some((fence_char, fence_len)) = in_fence {
            if is_fence_close(trimmed, fence_char, fence_len) {
                in_fence = None;
            }
            prev_non_blank_paragraph_candidate = false;
            continue;
        }

        if let Some((fc, flen, info)) = parse_fence_open(line) {
            // Defer highlighted code fences, diagrams (`mermaid`, `plantuml`, `d2`, `dot`,
            // `drawio`), and execution chunks (`{python}`, …) to TS plugins/highlighters.
            if !info.trim().is_empty() {
                return false;
            }
            in_fence = Some((fc, flen));
            prev_non_blank_paragraph_candidate = false;
            continue;
        }

        if trimmed.is_empty() {
            prev_non_blank_paragraph_candidate = false;
            continue;
        }

        // Indented top-level blocks (4+ spaces or leading tab) could be indented code or
        // nested list continuations; let TS handle documents with leading tabs or indented
        // standalone code outside lists cleanly.
        if line.starts_with('\t') {
            return false;
        }

        if trimmed.starts_with("@include")
            || trimmed.starts_with("@import")
            || trimmed.starts_with(":::")
            || trimmed.starts_with("+---")
            || trimmed.starts_with("+===")
            || trimmed.starts_with("<!--")
            || trimmed.starts_with("![")
            || trimmed.starts_with(':')
        {
            return false;
        }

        // Standalone HTML block check.
        if trimmed.starts_with('<') && !looks_like_autolink(trimmed) {
            return false;
        }

        // Setext heading underline after paragraph text -> delegate to TS.
        if prev_non_blank_paragraph_candidate && is_setext_underline(trimmed) {
            return false;
        }

        // Reference link definition `[id]: url`.
        if looks_like_ref_definition(trimmed) {
            return false;
        }

        // Fast substring scan for SuperMark extensions anywhere in the line.
        if line.contains("[[")
            || line.contains('$')
            || line.contains("[^")
            || line.contains("{{")
            || line.contains("}}")
            || line.contains("{#")
            || line.contains("{=")
            || line.contains("{+")
            || line.contains("{--")
            || line.contains("{>>")
            || line.contains("\\@")
            || line.contains("^^")
            || line.contains("<<")
            || line.contains("[#")
            || line.contains("][")
            || line.contains("{title=")
            || line.contains("{caption=")
            || line.contains("[Table:")
            || line.contains("[Figure:")
            || line.contains("[Listing:")
            || line.contains("[Equation:")
            || line.contains("[TOC")
            || line.contains(" ^")
            || has_citekey_candidate(line)
        {
            return false;
        }

        // Trailing block-level standalone image/figure check or attribute block.
        if trimmed.starts_with('!') && trimmed.contains("](") {
            return false;
        }

        prev_non_blank_paragraph_candidate = !is_atx_heading(line)
            && !is_thematic_break(trimmed)
            && !trimmed.starts_with('>')
            && parse_list_marker(line).is_none()
            && !trimmed.starts_with('|');
    }

    true
}

/// Parses and renders `markdown` natively in Rust when `supports_native_fast_path` holds.
pub fn render_markdown_native(markdown: &str) -> NativeRenderResult {
    let start = Instant::now();
    if !supports_native_fast_path(markdown) {
        return NativeRenderResult {
            handled: false,
            html: String::new(),
            elapsed_ms: start.elapsed().as_secs_f64() * 1000.0,
            bytes: markdown.len(),
            blocks: 0,
        };
    }

    let cleaned = if markdown.contains('\u{E000}') || markdown.contains('\u{E001}') {
        Some(markdown.replace(['\u{E000}', '\u{E001}'], ""))
    } else {
        None
    };
    let source = cleaned.as_deref().unwrap_or(markdown);

    let mut lines: Vec<(usize, &str)> = Vec::with_capacity(source.bytes().filter(|&b| b == b'\n').count() + 1);
    for (idx, raw) in source.split('\n').enumerate() {
        lines.push((idx, raw.trim_end_matches('\r')));
    }

    let mut html = String::with_capacity(source.len().saturating_mul(2).max(256));
    let mut used_ids: HashMap<String, usize> = HashMap::new();
    let mut blocks = 0usize;

    render_blocks(&lines, false, 0, &mut used_ids, &mut html, &mut blocks);

    NativeRenderResult {
        handled: true,
        html,
        elapsed_ms: start.elapsed().as_secs_f64() * 1000.0,
        bytes: markdown.len(),
        blocks,
    }
}

/// Generates a synthetic document with `line_count` lines and benchmarks `render_markdown_native`.
pub fn benchmark_native_markdown(line_count: usize) -> NativeBenchmarkReport {
    let target_lines = line_count.clamp(100, 200_000);
    let mut doc = String::with_capacity(target_lines * 56);
    doc.push_str("# Native Rust Benchmark Document\n\n");
    let mut lines_written = 2usize;
    let mut section = 1usize;
    while lines_written < target_lines {
        if lines_written % 40 == 2 {
            let _ = writeln!(doc, "## Section {section}\n");
            section += 1;
            lines_written += 2;
        } else {
            let _ = writeln!(
                doc,
                "Paragraph {lines_written}: SuperMark **native** Rust parser keeps *large* `documents` fast.\n"
            );
            lines_written += 2;
        }
    }

    let result = render_markdown_native(&doc);
    let secs = (result.elapsed_ms / 1000.0).max(1e-6);
    let mb_per_sec = (result.bytes as f64 / (1024.0 * 1024.0)) / secs;
    NativeBenchmarkReport {
        lines: target_lines,
        bytes: result.bytes,
        blocks: result.blocks,
        elapsed_ms: result.elapsed_ms,
        throughput_mb_per_sec: (mb_per_sec * 100.0).round() / 100.0,
    }
}

fn looks_like_mmd_metadata_line(line: &str) -> bool {
    let Some(colon) = line.find(':') else {
        return false;
    };
    if colon == 0 || colon > 40 {
        return false;
    }
    let key = &line[..colon];
    let after = &line[colon + 1..];
    if !after.is_empty() && !after.starts_with(' ') && !after.starts_with('\t') {
        return false;
    }
    let mut chars = key.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    if !first.is_alphanumeric() && first != '_' {
        return false;
    }
    chars.all(|c| c.is_alphanumeric() || matches!(c, ' ' | '_' | '.' | '-'))
}

fn looks_like_autolink(trimmed: &str) -> bool {
    if let Some(rest) = trimmed.strip_prefix('<') {
        if let Some(close) = rest.find('>') {
            let inner = &rest[..close];
            return inner.starts_with("http://")
                || inner.starts_with("https://")
                || inner.starts_with("mailto:");
        }
    }
    false
}

fn is_setext_underline(trimmed: &str) -> bool {
    if trimmed.is_empty() {
        return false;
    }
    let first = trimmed.as_bytes()[0];
    (first == b'=' || first == b'-') && trimmed.bytes().all(|b| b == first)
}

fn looks_like_ref_definition(trimmed: &str) -> bool {
    if !trimmed.starts_with('[') {
        return false;
    }
    if let Some(end) = trimmed[1..].find("]:") {
        let label = &trimmed[1..1 + end];
        return !label.is_empty() && !label.contains('[');
    }
    false
}

fn has_citekey_candidate(line: &str) -> bool {
    let bytes = line.as_bytes();
    for (idx, &b) in bytes.iter().enumerate() {
        if b == b'@' && idx + 1 < bytes.len() && bytes[idx + 1].is_ascii_alphabetic() {
            if idx == 0 {
                return true;
            }
            let prev = bytes[idx - 1];
            if prev.is_ascii_whitespace() || matches!(prev, b'[' | b'(' | b';' | b'-') {
                return true;
            }
        }
    }
    false
}

fn parse_fence_open(line: &str) -> Option<(char, usize, &str)> {
    let trimmed_start = line.trim_start_matches(' ');
    let leading = line.len() - trimmed_start.len();
    if leading > 3 {
        return None;
    }
    let first = trimmed_start.chars().next()?;
    if first != '`' && first != '~' {
        return None;
    }
    let count = trimmed_start.bytes().take_while(|&b| b as char == first).count();
    if count < 3 {
        return None;
    }
    let info = &trimmed_start[count..];
    if first == '`' && info.contains('`') {
        return None;
    }
    Some((first, count, info))
}

fn is_fence_close(trimmed: &str, fence_char: char, min_len: usize) -> bool {
    if trimmed.is_empty() {
        return false;
    }
    let count = trimmed.bytes().take_while(|&b| b as char == fence_char).count();
    count >= min_len && count == trimmed.len()
}

fn is_atx_heading(line: &str) -> bool {
    parse_atx_heading(line).is_some()
}

fn parse_atx_heading(line: &str) -> Option<(usize, &str)> {
    let trimmed_start = line.trim_start_matches(' ');
    if line.len() - trimmed_start.len() > 3 {
        return None;
    }
    let level = trimmed_start.bytes().take_while(|&b| b == b'#').count();
    if level == 0 || level > 6 {
        return None;
    }
    let rest = &trimmed_start[level..];
    if rest.is_empty() {
        return Some((level, ""));
    }
    if !rest.starts_with(' ') && !rest.starts_with('\t') {
        return None;
    }
    let mut content = rest.trim();
    // Strip optional closing ` ###` sequence when preceded by whitespace.
    let no_trailing = content.trim_end_matches('#');
    if no_trailing.len() < content.len() && (no_trailing.is_empty() || no_trailing.ends_with([' ', '\t'])) {
        content = no_trailing.trim_end();
    }
    Some((level, content))
}

fn is_thematic_break(trimmed: &str) -> bool {
    let mut marker: Option<u8> = None;
    let mut count = 0usize;
    for b in trimmed.bytes() {
        if b == b' ' || b == b'\t' {
            continue;
        }
        if matches!(b, b'-' | b'*' | b'_') {
            if let Some(m) = marker {
                if m != b {
                    return false;
                }
            } else {
                marker = Some(b);
            }
            count += 1;
        } else {
            return false;
        }
    }
    count >= 3
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ListKind {
    Bullet,
    Ordered,
}

#[derive(Debug, Clone, Copy)]
struct ListMarker {
    kind: ListKind,
    start: usize,
    content_indent: usize,
    marker_char: char,
}

fn parse_list_marker(line: &str) -> Option<ListMarker> {
    let indent = line.bytes().take_while(|&b| b == b' ').count();
    if indent > 3 {
        // Nested list items are parsed recursively after stripping parent indent.
        return None;
    }
    let rest = &line[indent..];
    let first = rest.chars().next()?;
    if matches!(first, '-' | '*' | '+') {
        let after = &rest[1..];
        if after.is_empty() {
            return Some(ListMarker {
                kind: ListKind::Bullet,
                start: 1,
                content_indent: indent + 1,
                marker_char: first,
            });
        }
        if after.starts_with(' ') {
            return Some(ListMarker {
                kind: ListKind::Bullet,
                start: 1,
                content_indent: indent + 2,
                marker_char: first,
            });
        }
        return None;
    }

    if first.is_ascii_digit() {
        let digits = rest.bytes().take_while(|b| b.is_ascii_digit()).count();
        if digits == 0 || digits > 9 {
            return None;
        }
        let delim = *rest.as_bytes().get(digits)?;
        if delim != b'.' && delim != b')' {
            return None;
        }
        let after = &rest[digits + 1..];
        if !after.is_empty() && !after.starts_with(' ') {
            return None;
        }
        let start = rest[..digits].parse::<usize>().ok()?;
        let body_offset = if after.is_empty() { indent + digits + 1 } else { indent + digits + 2 };
        return Some(ListMarker {
            kind: ListKind::Ordered,
            start,
            content_indent: body_offset,
            marker_char: delim as char,
        });
    }

    None
}

const MAX_BLOCK_DEPTH: usize = 32;

fn render_blocks(
    lines: &[(usize, &str)],
    tight: bool,
    depth: usize,
    used_ids: &mut HashMap<String, usize>,
    out: &mut String,
    blocks: &mut usize,
) {
    let mut index = 0usize;
    while index < lines.len() {
        let (line_num, text) = lines[index];
        let trimmed = text.trim();

        if trimmed.is_empty() {
            index += 1;
            continue;
        }

        if let Some((level, heading_text)) = parse_atx_heading(text) {
            render_heading(level, heading_text, line_num, used_ids, out);
            *blocks += 1;
            index += 1;
            continue;
        }

        if let Some((fc, flen, _info)) = parse_fence_open(text) {
            let mut end = index + 1;
            while end < lines.len() && !is_fence_close(lines[end].1.trim(), fc, flen) {
                end += 1;
            }
            let code_end = end.min(lines.len());
            render_code_block(&lines[index + 1..code_end], line_num, out);
            *blocks += 1;
            index = if end < lines.len() { end + 1 } else { lines.len() };
            continue;
        }

        if is_thematic_break(trimmed) {
            let _ = write!(out, "<hr class=\"markedit-preview-block\" data-line=\"{line_num}\">");
            *blocks += 1;
            index += 1;
            continue;
        }

        if depth < MAX_BLOCK_DEPTH && trimmed.starts_with('>') {
            let consumed = render_blockquote(&lines[index..], depth + 1, used_ids, out, blocks);
            index += consumed.max(1);
            continue;
        }

        if let Some(consumed) = try_render_pipe_table(&lines[index..], out) {
            *blocks += 1;
            index += consumed;
            continue;
        }

        if depth < MAX_BLOCK_DEPTH && parse_list_marker(text).is_some() {
            let consumed = render_list(&lines[index..], depth + 1, used_ids, out, blocks);
            index += consumed.max(1);
            continue;
        }

        // Paragraph
        let mut end = index + 1;
        while end < lines.len() {
            let next_text = lines[end].1;
            let next_trimmed = next_text.trim();
            if next_trimmed.is_empty() || interrupts_paragraph(lines, end) {
                break;
            }
            end += 1;
        }

        if tight {
            render_paragraph_inline(&lines[index..end], out);
        } else {
            let _ = write!(out, "<div class=\"markedit-preview-block\" data-line=\"{line_num}\"><p>");
            render_paragraph_inline(&lines[index..end], out);
            out.push_str("</p></div>");
        }
        *blocks += 1;
        index = end;
    }
}

fn interrupts_paragraph(lines: &[(usize, &str)], index: usize) -> bool {
    let text = lines[index].1;
    let trimmed = text.trim();
    is_atx_heading(text)
        || parse_fence_open(text).is_some()
        || is_thematic_break(trimmed)
        || trimmed.starts_with('>')
        || parse_list_marker(text).is_some()
        || is_pipe_table_start(lines, index)
}

fn render_heading(
    level: usize,
    source: &str,
    line_num: usize,
    used_ids: &mut HashMap<String, usize>,
    out: &mut String,
) {
    let base_slug = slugify_unicode(source);
    let count = used_ids.get(&base_slug).copied().unwrap_or(0);
    let id = if count == 0 {
        base_slug.clone()
    } else {
        format!("{base_slug}-{count}")
    };
    used_ids.insert(base_slug, count + 1);

    let _ = write!(
        out,
        "<div class=\"markedit-preview-block\" data-line=\"{line_num}\"><h{level} id=\""
    );
    push_escaped_html(&id, out);
    out.push_str("\" class=\"markedit-preview-heading\"><a class=\"markedit-preview-anchor\" href=\"#");
    push_escaped_html(&id, out);
    out.push_str("\" aria-hidden=\"true\">#</a>");
    render_inline(source, out);
    let _ = write!(out, "</h{level}></div>");
}

fn render_code_block(code_lines: &[(usize, &str)], line_num: usize, out: &mut String) {
    let _ = write!(
        out,
        "<div class=\"markedit-preview-block\" data-line=\"{line_num}\"><div class=\"markedit-preview-code-block\"><button type=\"button\" class=\"markedit-preview-code-copy\">Copy</button><pre><code>"
    );
    for (idx, (_, raw)) in code_lines.iter().enumerate() {
        if idx > 0 {
            out.push('\n');
        }
        push_escaped_html(raw, out);
    }
    out.push_str("</code></pre></div></div>");
}

fn strip_blockquote_prefix(line: &str) -> Option<&str> {
    let trimmed = line.trim_start_matches(' ');
    if line.len() - trimmed.len() > 3 || !trimmed.starts_with('>') {
        return None;
    }
    let after = &trimmed[1..];
    Some(after.strip_prefix(' ').unwrap_or(after))
}

fn render_blockquote(
    lines: &[(usize, &str)],
    depth: usize,
    used_ids: &mut HashMap<String, usize>,
    out: &mut String,
    blocks: &mut usize,
) -> usize {
    let mut content: Vec<(usize, &str)> = Vec::new();
    let mut cursor = 0usize;
    let mut last_was_text = false;

    while cursor < lines.len() {
        let (line_num, text) = lines[cursor];
        if let Some(quoted) = strip_blockquote_prefix(text) {
            content.push((line_num, quoted));
            last_was_text = !quoted.trim().is_empty() && parse_fence_open(quoted).is_none();
            cursor += 1;
        } else if last_was_text && !text.trim().is_empty() && !interrupts_paragraph(lines, cursor) {
            content.push((line_num, text));
            cursor += 1;
        } else {
            break;
        }
    }

    if content.is_empty() {
        return 1;
    }

    let first_line_num = lines[0].0;
    if let Some((callout_type, fold, title)) = parse_callout_header(content[0].1) {
        let style = match callout_type.as_str() {
            "note" | "info" | "todo" | "abstract" | "summary" | "tldr" => "note",
            "tip" | "hint" | "success" | "check" | "done" | "example" => "tip",
            "important" | "question" | "help" | "faq" | "quote" | "cite" => "important",
            "warning" | "attention" => "warning",
            "caution" | "danger" | "error" | "failure" | "fail" | "missing" | "bug" => "caution",
            _ => "note",
        };
        let symbol = match style {
            "tip" => "\u{2726}",
            "important" => "\u{203C}\u{FE0E}",
            "warning" => "\u{26A0}\u{FE0E}",
            "caution" => "\u{2298}",
            _ => "\u{24D8}",
        };
        let _ = write!(
            out,
            "<div class=\"markedit-preview-block\" data-line=\"{first_line_num}\">"
        );
        if let Some(fold_char) = fold {
            let open_attr = if fold_char == '+' { " open" } else { "" };
            let _ = write!(
                out,
                "<details class=\"markedit-preview-alert msm-callout is-{style} msm-callout-{callout_type}\" data-callout=\"{callout_type}\"{open_attr}><summary class=\"markedit-preview-alert-title\"><span class=\"markedit-preview-alert-icon\">{symbol}</span> "
            );
            render_inline(&title, out);
            out.push_str("</summary><div class=\"markedit-preview-alert-content\">");
            render_blocks(&content[1..], false, depth, used_ids, out, blocks);
            out.push_str("</div></details></div>");
        } else {
            let _ = write!(
                out,
                "<div class=\"markedit-preview-alert msm-callout is-{style} msm-callout-{callout_type}\" data-callout=\"{callout_type}\"><div class=\"markedit-preview-alert-title\"><span class=\"markedit-preview-alert-icon\">{symbol}</span> "
            );
            render_inline(&title, out);
            out.push_str("</div><div class=\"markedit-preview-alert-content\">");
            render_blocks(&content[1..], false, depth, used_ids, out, blocks);
            out.push_str("</div></div></div>");
        }
        *blocks += 1;
        return cursor;
    }

    let _ = write!(
        out,
        "<div class=\"markedit-preview-block\" data-line=\"{first_line_num}\"><blockquote class=\"markedit-preview-blockquote\">"
    );
    render_blocks(&content, false, depth, used_ids, out, blocks);
    out.push_str("</blockquote></div>");
    *blocks += 1;
    cursor
}

fn parse_callout_header(line: &str) -> Option<(String, Option<char>, String)> {
    let trimmed = line.trim();
    let after_open = trimmed.strip_prefix("[!")?;
    let close = after_open.find(']')?;
    let raw_type = &after_open[..close];
    if raw_type.is_empty() || !raw_type.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
        return None;
    }
    let mut rest = &after_open[close + 1..];
    let mut fold = None;
    if let Some(ch) = rest.chars().next() {
        if ch == '+' || ch == '-' {
            fold = Some(ch);
            rest = &rest[1..];
        }
    }
    let rest_trimmed = rest.trim();
    let lower = raw_type.to_ascii_lowercase();
    let title = if rest_trimmed.is_empty() {
        let mut chars = lower.chars();
        match chars.next() {
            Some(c) => format!("{}{}", c.to_ascii_uppercase(), chars.as_str()),
            None => String::new(),
        }
    } else {
        rest_trimmed.to_string()
    };
    Some((lower, fold, title))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Align {
    None,
    Left,
    Center,
    Right,
}

fn split_table_cells(row: &str) -> Vec<&str> {
    let trimmed = row.trim();
    let inner = trimmed.strip_prefix('|').unwrap_or(trimmed);
    let inner = inner.strip_suffix('|').unwrap_or(inner);
    inner.split('|').map(|c| c.trim()).collect()
}

fn parse_table_delimiter(row: &str) -> Option<Vec<Align>> {
    let trimmed = row.trim();
    if !trimmed.contains('|') && !trimmed.contains('-') {
        return None;
    }
    let cells = split_table_cells(row);
    if cells.is_empty() {
        return None;
    }
    let mut aligns = Vec::with_capacity(cells.len());
    for cell in cells {
        if cell.is_empty() {
            return None;
        }
        let left = cell.starts_with(':');
        let right = cell.ends_with(':');
        let core = cell
            .strip_prefix(':')
            .unwrap_or(cell)
            .strip_suffix(':')
            .unwrap_or(cell.strip_prefix(':').unwrap_or(cell));
        if core.is_empty() || !core.bytes().all(|b| b == b'-') {
            return None;
        }
        aligns.push(match (left, right) {
            (true, true) => Align::Center,
            (true, false) => Align::Left,
            (false, true) => Align::Right,
            (false, false) => Align::None,
        });
    }
    Some(aligns)
}

fn is_pipe_table_start(lines: &[(usize, &str)], index: usize) -> bool {
    if index + 1 >= lines.len() {
        return false;
    }
    let header = lines[index].1.trim();
    if !header.contains('|') {
        return false;
    }
    let Some(aligns) = parse_table_delimiter(lines[index + 1].1) else {
        return false;
    };
    !split_table_cells(header).is_empty() && !aligns.is_empty()
}

fn try_render_pipe_table(lines: &[(usize, &str)], out: &mut String) -> Option<usize> {
    if !is_pipe_table_start(lines, 0) {
        return None;
    }
    let aligns = parse_table_delimiter(lines[1].1)?;
    let headers = split_table_cells(lines[0].1);
    let col_count = aligns.len().max(headers.len());

    let mut cursor = 2usize;
    while cursor < lines.len() {
        let trimmed = lines[cursor].1.trim();
        if trimmed.is_empty() || !trimmed.contains('|') {
            break;
        }
        cursor += 1;
    }

    let first_line = lines[0].0;
    let _ = write!(
        out,
        "<div class=\"markedit-preview-block\" data-line=\"{first_line}\"><table class=\"markedit-preview-table\"><thead><tr data-line=\"{first_line}\">"
    );
    for col in 0..col_count {
        let align_attr = align_style(aligns.get(col).copied().unwrap_or(Align::None));
        let _ = write!(out, "<th{align_attr}>");
        if let Some(cell) = headers.get(col) {
            render_inline(cell, out);
        }
        out.push_str("</th>");
    }
    out.push_str("</tr></thead><tbody>");

    for &(rline, row_text) in &lines[2..cursor] {
        let cells = split_table_cells(row_text);
        let _ = write!(out, "<tr data-line=\"{rline}\">");
        for col in 0..col_count {
            let align_attr = align_style(aligns.get(col).copied().unwrap_or(Align::None));
            let _ = write!(out, "<td{align_attr}>");
            if let Some(cell) = cells.get(col) {
                render_inline(cell, out);
            }
            out.push_str("</td>");
        }
        out.push_str("</tr>");
    }
    out.push_str("</tbody></table></div>");
    Some(cursor)
}

fn align_style(align: Align) -> &'static str {
    match align {
        Align::Left => " style=\"text-align: left\"",
        Align::Center => " style=\"text-align: center\"",
        Align::Right => " style=\"text-align: right\"",
        Align::None => "",
    }
}

fn render_list(
    lines: &[(usize, &str)],
    depth: usize,
    used_ids: &mut HashMap<String, usize>,
    out: &mut String,
    blocks: &mut usize,
) -> usize {
    let Some(first_marker) = parse_list_marker(lines[0].1) else {
        return 1;
    };

    struct Item<'a> {
        line_num: usize,
        lines: Vec<(usize, &'a str)>,
    }

    let mut items: Vec<Item<'_>> = Vec::new();
    let mut cursor = 0usize;
    let mut loose = false;

    while cursor < lines.len() {
        let mut saw_blank = false;
        let mut probe = cursor;
        while probe < lines.len() && lines[probe].1.trim().is_empty() {
            saw_blank = true;
            probe += 1;
        }
        if probe >= lines.len() {
            break;
        }
        let Some(marker) = parse_list_marker(lines[probe].1) else {
            break;
        };
        if marker.kind != first_marker.kind || marker.marker_char != first_marker.marker_char {
            break;
        }
        if saw_blank && !items.is_empty() {
            loose = true;
        }
        cursor = probe;

        let item_line = lines[cursor].0;
        let line_str = lines[cursor].1;
        let first_body = &line_str[marker.content_indent.min(line_str.len())..];
        let mut item_lines = vec![(item_line, first_body)];
        cursor += 1;

        while cursor < lines.len() {
            let (ln, txt) = lines[cursor];
            if txt.trim().is_empty() {
                if cursor + 1 < lines.len() {
                    let next_indent = lines[cursor + 1].1.bytes().take_while(|&b| b == b' ').count();
                    if next_indent >= marker.content_indent {
                        loose = true;
                        item_lines.push((ln, ""));
                        cursor += 1;
                        continue;
                    }
                }
                break;
            }

            let indent = txt.bytes().take_while(|&b| b == b' ').count();
            if indent >= marker.content_indent {
                item_lines.push((ln, strip_up_to_spaces(txt, marker.content_indent)));
                cursor += 1;
                continue;
            }

            if parse_list_marker(txt).is_some() || interrupts_paragraph(lines, cursor) {
                break;
            }
            // Lazy continuation line inside item.
            item_lines.push((ln, txt.trim_start()));
            cursor += 1;
        }

        items.push(Item {
            line_num: item_line,
            lines: item_lines,
        });
    }

    let tag = if first_marker.kind == ListKind::Ordered { "ol" } else { "ul" };
    let mut items_html = String::new();
    let mut has_tasks = false;

    for mut item in items {
        let mut checkbox = String::new();
        let mut item_class = String::new();
        if let Some((state_char, state_name, checked, rest)) = parse_task_prefix(item.lines[0].1) {
            has_tasks = true;
            item_class = format!(" markedit-preview-task-item msm-task-{state_name}");
            let checked_attr = if checked { " checked" } else { "" };
            let _ = write!(
                checkbox,
                "<input type=\"checkbox\" class=\"markedit-preview-task-checkbox msm-task-checkbox is-{state_name}\" data-line=\"{}\" data-state=\"{state_char}\"{checked_attr}>",
                item.line_num
            );
            item.lines[0].1 = rest;
        }

        let _ = write!(
            items_html,
            "<li class=\"markedit-preview-block{item_class}\" data-line=\"{}\">{checkbox}",
            item.line_num
        );
        if checkbox.is_empty() {
            items_html.push(' ');
        }
        render_blocks(&item.lines, !loose, depth, used_ids, &mut items_html, blocks);
        items_html.push_str("</li>");
    }

    let list_class = if has_tasks {
        "markedit-preview-list markedit-preview-task-list"
    } else {
        "markedit-preview-list"
    };
    let start_attr = if first_marker.kind == ListKind::Ordered && first_marker.start != 1 {
        format!(" start=\"{}\"", first_marker.start)
    } else {
        String::new()
    };

    let _ = write!(out, "<{tag} class=\"{list_class}\"{start_attr}>{items_html}</{tag}>");
    *blocks += 1;
    cursor
}

fn strip_up_to_spaces(line: &str, max_spaces: usize) -> &str {
    let mut n = 0usize;
    for b in line.bytes() {
        if b == b' ' && n < max_spaces {
            n += 1;
        } else {
            break;
        }
    }
    &line[n..]
}

fn parse_task_prefix(text: &str) -> Option<(char, &'static str, bool, &str)> {
    let bytes = text.as_bytes();
    if bytes.len() < 3 || bytes[0] != b'[' || bytes[2] != b']' {
        return None;
    }
    let marker = bytes[1] as char;
    let (state_name, checked) = match marker {
        ' ' => ("open", false),
        'x' | 'X' => ("done", true),
        '/' => ("doing", false),
        '-' => ("cancelled", false),
        _ => return None,
    };
    let rest = &text[3..];
    if !rest.is_empty() && !rest.starts_with(' ') && !rest.starts_with('\t') {
        return None;
    }
    Some((marker, state_name, checked, rest.trim_start_matches([' ', '\t'])))
}

fn render_paragraph_inline(lines: &[(usize, &str)], out: &mut String) {
    for (idx, (_, raw)) in lines.iter().enumerate() {
        let trimmed_start = raw.trim_start_matches([' ', '\t']);
        if idx + 1 < lines.len() {
            if let Some(without_slash) = trimmed_start.strip_suffix('\\') {
                render_inline(without_slash, out);
                out.push_str("<br>");
            } else if trimmed_start.ends_with("  ") {
                render_inline(trimmed_start.trim_end_matches(' '), out);
                out.push_str("<br>");
            } else {
                render_inline(trimmed_start.trim_end(), out);
                out.push('\n');
            }
        } else {
            render_inline(trimmed_start.trim_end(), out);
        }
    }
}

fn render_inline(text: &str, out: &mut String) {
    let bytes = text.as_bytes();
    let len = bytes.len();
    let mut i = 0usize;

    while i < len {
        let b = bytes[i];

        // Backslash escape
        if b == b'\\' && i + 1 < len {
            let next = bytes[i + 1];
            if next.is_ascii_punctuation() {
                push_escaped_char(next as char, out);
                i += 2;
                continue;
            }
        }

        // Inline code span
        if b == b'`' {
            let tick_len = bytes[i..].iter().take_while(|&&c| c == b'`').count();
            if let Some(close_rel) = find_closing_ticks(&text[i + tick_len..], tick_len) {
                let raw_code = &text[i + tick_len..i + tick_len + close_rel];
                let code = if raw_code.len() >= 2
                    && raw_code.starts_with(' ')
                    && raw_code.ends_with(' ')
                    && !raw_code.bytes().all(|c| c == b' ')
                {
                    &raw_code[1..raw_code.len() - 1]
                } else {
                    raw_code
                };
                out.push_str("<code>");
                push_escaped_html(code, out);
                out.push_str("</code>");
                i += tick_len * 2 + close_rel;
                continue;
            }
        }

        // Inline image `![alt](url)`
        if b == b'!' && i + 1 < len && bytes[i + 1] == b'[' {
            if let Some((alt, url, title, consumed)) = parse_link_or_image(&text[i + 1..]) {
                let safe = sanitize_url(url);
                out.push_str("<img src=\"");
                push_escaped_html(&safe, out);
                out.push_str("\" alt=\"");
                push_escaped_html(alt, out);
                out.push('"');
                if let Some(t) = title {
                    out.push_str(" title=\"");
                    push_escaped_html(t, out);
                    out.push('"');
                }
                out.push('>');
                i += 1 + consumed;
                continue;
            }
        }

        // Inline link `[label](url)`
        if b == b'[' {
            if let Some((label, url, title, consumed)) = parse_link_or_image(&text[i..]) {
                let safe = sanitize_url(url);
                out.push_str("<a href=\"");
                push_escaped_html(&safe, out);
                out.push('"');
                if let Some(t) = title {
                    out.push_str(" title=\"");
                    push_escaped_html(t, out);
                    out.push('"');
                }
                out.push('>');
                render_inline(label, out);
                out.push_str("</a>");
                i += consumed;
                continue;
            }
        }

        // Autolink `<https://...>`
        if b == b'<' {
            if let Some(close_rel) = text[i + 1..].find('>') {
                let inner = &text[i + 1..i + 1 + close_rel];
                if inner.starts_with("http://") || inner.starts_with("https://") || inner.starts_with("mailto:") {
                    let safe = sanitize_url(inner);
                    out.push_str("<a href=\"");
                    push_escaped_html(&safe, out);
                    out.push_str("\">");
                    push_escaped_html(inner.strip_prefix("mailto:").unwrap_or(inner), out);
                    out.push_str("</a>");
                    i += close_rel + 2;
                    continue;
                }
            }
        }

        // Strikethrough `~~...~~`
        if b == b'~' && i + 1 < len && bytes[i + 1] == b'~' {
            if let Some(end_rel) = find_closing_delim(&text[i + 2..], "~~") {
                if end_rel > 0 {
                    out.push_str("<del>");
                    render_inline(&text[i + 2..i + 2 + end_rel], out);
                    out.push_str("</del>");
                    i += end_rel + 4;
                    continue;
                }
            }
        }

        // Highlight `==...==`
        if b == b'=' && i + 1 < len && bytes[i + 1] == b'=' {
            if let Some(end_rel) = find_closing_delim(&text[i + 2..], "==") {
                if end_rel > 0 {
                    out.push_str("<mark>");
                    render_inline(&text[i + 2..i + 2 + end_rel], out);
                    out.push_str("</mark>");
                    i += end_rel + 4;
                    continue;
                }
            }
        }

        // Strong + Em (`***...***`)
        if (b == b'*' || b == b'_')
            && i + 2 < len
            && bytes[i + 1] == b
            && bytes[i + 2] == b
        {
            let delim = if b == b'*' { "***" } else { "___" };
            if let Some(end_rel) = find_closing_delim(&text[i + 3..], delim) {
                if end_rel > 0 && can_open_delim(bytes, i) {
                    out.push_str("<strong><em>");
                    render_inline(&text[i + 3..i + 3 + end_rel], out);
                    out.push_str("</em></strong>");
                    i += end_rel + 6;
                    continue;
                }
            }
        }

        // Strong (`**...**` or `__...__`)
        if (b == b'*' || b == b'_') && i + 1 < len && bytes[i + 1] == b {
            let delim = if b == b'*' { "**" } else { "__" };
            if let Some(end_rel) = find_closing_delim(&text[i + 2..], delim) {
                if end_rel > 0 && (b == b'*' || can_open_underscore(bytes, i, i + 2 + end_rel + 2)) {
                    out.push_str("<strong>");
                    render_inline(&text[i + 2..i + 2 + end_rel], out);
                    out.push_str("</strong>");
                    i += end_rel + 4;
                    continue;
                }
            }
        }

        // Emphasis (`*...*` or `_..._`)
        if b == b'*' || b == b'_' {
            if let Some(end_rel) = find_closing_single(bytes, i + 1, b) {
                if end_rel > 0 && (b == b'*' || can_open_underscore(bytes, i, i + 1 + end_rel + 1)) {
                    out.push_str("<em>");
                    render_inline(&text[i + 1..i + 1 + end_rel], out);
                    out.push_str("</em>");
                    i += end_rel + 2;
                    continue;
                }
            }
        }

        // Copy plain UTF-8 character safely
        let ch = text[i..].chars().next().unwrap();
        push_escaped_char(ch, out);
        i += ch.len_utf8();
    }
}

fn can_open_delim(bytes: &[u8], idx: usize) -> bool {
    if bytes[idx] == b'*' {
        return true;
    }
    idx == 0 || !bytes[idx - 1].is_ascii_alphanumeric()
}

fn can_open_underscore(bytes: &[u8], open_idx: usize, after_close_idx: usize) -> bool {
    let before_ok = open_idx == 0 || !bytes[open_idx - 1].is_ascii_alphanumeric();
    let after_ok = after_close_idx >= bytes.len() || !bytes[after_close_idx].is_ascii_alphanumeric();
    before_ok && after_ok
}

fn find_closing_ticks(haystack: &str, tick_len: usize) -> Option<usize> {
    let bytes = haystack.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'`' {
            let run = bytes[i..].iter().take_while(|&&b| b == b'`').count();
            if run == tick_len {
                return Some(i);
            }
            i += run;
        } else {
            i += 1;
        }
    }
    None
}

fn find_closing_delim(haystack: &str, delim: &str) -> Option<usize> {
    let bytes = haystack.as_bytes();
    let dbytes = delim.as_bytes();
    let mut i = 0usize;
    while i + dbytes.len() <= bytes.len() {
        if bytes[i] == b'\\' && i + 1 < bytes.len() {
            i += 2;
            continue;
        }
        if bytes[i] == b'`' {
            let run = bytes[i..].iter().take_while(|&&b| b == b'`').count();
            if let Some(close) = find_closing_ticks(&haystack[i + run..], run) {
                i += run * 2 + close;
                continue;
            }
        }
        if &bytes[i..i + dbytes.len()] == dbytes && !haystack[..i].ends_with(' ') {
            return Some(i);
        }
        i += 1;
    }
    None
}

fn find_closing_single(bytes: &[u8], start: usize, delim: u8) -> Option<usize> {
    let mut i = start;
    if i >= bytes.len() || bytes[i] == b' ' {
        return None;
    }
    while i < bytes.len() {
        if bytes[i] == b'\\' && i + 1 < bytes.len() {
            i += 2;
            continue;
        }
        if bytes[i] == b'`' {
            let run = bytes[i..].iter().take_while(|&&b| b == b'`').count();
            let rest = std::str::from_utf8(&bytes[i + run..]).unwrap_or("");
            if let Some(close) = find_closing_ticks(rest, run) {
                i += run * 2 + close;
                continue;
            }
        }
        if bytes[i] == delim {
            if bytes.get(i + 1) == Some(&delim) {
                i += 2;
                continue;
            }
            if i > start && bytes[i - 1] != b' ' {
                return Some(i - start);
            }
        }
        i += 1;
    }
    None
}

fn parse_link_or_image(slice: &str) -> Option<(&str, &str, Option<&str>, usize)> {
    let bytes = slice.as_bytes();
    if bytes.first() != Some(&b'[') {
        return None;
    }
    let mut depth = 1usize;
    let mut i = 1usize;
    while i < bytes.len() && depth > 0 {
        if bytes[i] == b'\\' && i + 1 < bytes.len() {
            i += 2;
            continue;
        }
        if bytes[i] == b'[' {
            depth += 1;
        } else if bytes[i] == b']' {
            depth -= 1;
            if depth == 0 {
                break;
            }
        }
        i += 1;
    }
    if depth != 0 || i + 1 >= bytes.len() || bytes[i + 1] != b'(' {
        return None;
    }
    let label = &slice[1..i];
    let url_start = i + 2;
    let mut paren_depth = 1usize;
    let mut j = url_start;
    while j < bytes.len() && paren_depth > 0 {
        if bytes[j] == b'\\' && j + 1 < bytes.len() {
            j += 2;
            continue;
        }
        if bytes[j] == b'(' {
            paren_depth += 1;
        } else if bytes[j] == b')' {
            paren_depth -= 1;
            if paren_depth == 0 {
                break;
            }
        }
        j += 1;
    }
    if paren_depth != 0 {
        return None;
    }
    let dest = slice[url_start..j].trim();
    if let Some((url, title)) = split_url_and_title(dest) {
        Some((label, url, Some(title), j + 1))
    } else {
        let url = dest.strip_prefix('<').and_then(|s| s.strip_suffix('>')).unwrap_or(dest);
        Some((label, url, None, j + 1))
    }
}

fn split_url_and_title(dest: &str) -> Option<(&str, &str)> {
    let trimmed = dest.trim();
    if !trimmed.ends_with('"') && !trimmed.ends_with('\'') {
        return None;
    }
    let quote = trimmed.as_bytes()[trimmed.len() - 1] as char;
    let before = &trimmed[..trimmed.len() - 1];
    let open = before.rfind(quote)?;
    let url_part = before[..open].trim();
    if url_part.is_empty() {
        return None;
    }
    let url = url_part
        .strip_prefix('<')
        .and_then(|s| s.strip_suffix('>'))
        .unwrap_or(url_part);
    Some((url, &before[open + 1..]))
}

fn sanitize_url(raw: &str) -> String {
    let trimmed = raw.trim();
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("javascript:") || lower.starts_with("vbscript:") || lower.starts_with("data:text/html") {
        return "#".to_string();
    }
    trimmed.to_string()
}

fn slugify_unicode(text: &str) -> String {
    let mut slug = String::with_capacity(text.len());
    let mut prev_dash = false;
    for ch in text.trim().chars() {
        if ch.is_alphanumeric() {
            for lc in ch.to_lowercase() {
                slug.push(lc);
            }
            prev_dash = false;
        } else if (ch == '-' || ch == '_' || ch.is_whitespace()) && !slug.is_empty() && !prev_dash {
            slug.push('-');
            prev_dash = true;
        }
    }
    while slug.ends_with('-') {
        slug.pop();
    }
    if slug.is_empty() {
        "section".to_string()
    } else {
        slug
    }
}

fn push_escaped_html(text: &str, out: &mut String) {
    for ch in text.chars() {
        push_escaped_char(ch, out);
    }
}

fn push_escaped_char(ch: char, out: &mut String) {
    match ch {
        '&' => out.push_str("&amp;"),
        '<' => out.push_str("&lt;"),
        '>' => out.push_str("&gt;"),
        '"' => out.push_str("&quot;"),
        _ => out.push(ch),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_common_blocks_and_inline_with_supermark_markup_contract() {
        let md = "\
# Hello World

Paragraph with **bold**, *italic*, ~~strike~~, ==mark==, `code`, and [link](https://example.com \"Title\").

> [!WARNING] Watch Out
> Check `- [x]` below.

- [x] Done item
- [ ] Open item

| Name | Score |
| :--- | ---: |
| Alice | 98 |

```
plain code <tag>
```
";
        let res = render_markdown_native(md);
        assert!(res.handled);
        assert!(res.html.contains("<h1 id=\"hello-world\" class=\"markedit-preview-heading\">"));
        assert!(res.html.contains("data-line=\"0\""));
        assert!(res.html.contains("<strong>bold</strong>"));
        assert!(res.html.contains("<em>italic</em>"));
        assert!(res.html.contains("<del>strike</del>"));
        assert!(res.html.contains("<mark>mark</mark>"));
        assert!(res.html.contains("<div class=\"markedit-preview-alert msm-callout is-warning msm-callout-warning\""));
        assert!(res.html.contains("class=\"markedit-preview-task-checkbox msm-task-checkbox is-done\" data-line=\"7\" data-state=\"x\" checked"));
        assert!(res.html.contains("<table class=\"markedit-preview-table\">"));
        assert!(res.html.contains("style=\"text-align: right\""));
        assert!(res.html.contains("&lt;tag&gt;"));
    }

    #[test]
    fn falls_back_safely_for_advanced_supermark_syntax() {
        assert!(!supports_native_fast_path("---\ntitle: Spec\n---\n\n# Hi\n"));
        assert!(!supports_native_fast_path("Inline math $x^2 + y^2$ here\n"));
        assert!(!supports_native_fast_path("See [[OtherNote]] for details\n"));
        assert!(!supports_native_fast_path("@include ./chapter1.md\n"));
        assert!(!supports_native_fast_path("```mermaid\ngraph TD;\nA-->B;\n```\n"));
        assert!(!supports_native_fast_path("Footnote[^1]\n\n[^1]: note\n"));
        assert!(!supports_native_fast_path("::: note\nInside div\n:::\n"));
        assert!(!supports_native_fast_path("Citation [@knuth1984]\n"));
    }

    #[test]
    fn renders_50k_lines_quickly_in_native_rust() {
        let report = benchmark_native_markdown(50_000);
        assert!(report.bytes > 1_000_000);
        assert!(report.blocks > 20_000);
        assert!(
            report.elapsed_ms < 2_500.0,
            "expected native 50k render < 2500ms, got {:.2}ms",
            report.elapsed_ms
        );
    }

    #[test]
    fn deduplicates_unicode_and_korean_heading_slugs() {
        let md = "# 한글 제목 ###\n\n## 한글 제목\n\n### Hello_World\n\n#### Hello_World\n";
        let res = render_markdown_native(md);
        assert!(res.handled);
        assert!(res.html.contains("id=\"한글-제목\""));
        assert!(res.html.contains("id=\"한글-제목-1\""));
        assert!(res.html.contains("id=\"hello-world\""));
        assert!(res.html.contains("id=\"hello-world-1\""));
        assert!(!res.html.contains("###</h1>"));
    }

    #[test]
    fn renders_nested_blockquotes_and_foldable_callout_variants() {
        let md = "\
> Outer quote
> > Inner quote

> [!TIP]+ Expanded Tip
> Tip content

> [!CAUTION]- Collapsed Caution
> Caution content
";
        let res = render_markdown_native(md);
        assert!(res.handled);
        assert!(res.html.contains("<blockquote class=\"markedit-preview-blockquote\"><div class=\"markedit-preview-block\" data-line=\"0\"><p>Outer quote</p></div><div class=\"markedit-preview-block\" data-line=\"1\"><blockquote class=\"markedit-preview-blockquote\"><div class=\"markedit-preview-block\" data-line=\"1\"><p>Inner quote</p></div></blockquote></div></blockquote>"));
        assert!(res.html.contains("<details class=\"markedit-preview-alert msm-callout is-tip msm-callout-tip\" data-callout=\"tip\" open>"));
        assert!(res.html.contains("<details class=\"markedit-preview-alert msm-callout is-caution msm-callout-caution\" data-callout=\"caution\">"));
        assert!(!res.html.contains("msm-callout-caution\" data-callout=\"caution\" open"));
    }

    #[test]
    fn renders_ordered_start_nested_lists_and_all_task_states() {
        let md = "\
3. Third item
4. Fourth item
   - Nested bullet

- [ ] Open
- [x] DoneUpper
- [/] Doing
- [-] Cancelled
";
        let res = render_markdown_native(md);
        assert!(res.handled);
        assert!(res.html.contains("<ol class=\"markedit-preview-list\" start=\"3\">"));
        assert!(res.html.contains("<ul class=\"markedit-preview-list\">"));
        assert!(res.html.contains("Nested bullet"));
        assert!(res.html.contains("msm-task-open"));
        assert!(res.html.contains("msm-task-done"));
        assert!(res.html.contains("msm-task-doing"));
        assert!(res.html.contains("msm-task-cancelled"));
    }

    #[test]
    fn handles_inline_edge_cases_escapes_autolinks_and_xss_sanitization() {
        let md = "Escaped \\*not italic\\*, intraword foo_bar_baz, ***both***, ``code with ` tick``, <https://example.org>, [bad](javascript:alert(1)), [ok](https://safe.test/path_(1)).\n";
        let res = render_markdown_native(md);
        assert!(res.handled);
        assert!(res.html.contains("*not italic*"));
        assert!(res.html.contains("foo_bar_baz"));
        assert!(!res.html.contains("<em>bar</em>"));
        assert!(res.html.contains("<strong><em>both</em></strong>"));
        assert!(res.html.contains("<code>code with ` tick</code>"));
        assert!(res.html.contains("<a href=\"https://example.org\">https://example.org</a>"));
        assert!(res.html.contains("<a href=\"#\">bad</a>"));
        assert!(!res.html.contains("javascript:"));
        assert!(res.html.contains("<a href=\"https://safe.test/path_(1)\">ok</a>"));
    }

    #[test]
    fn validates_fast_path_boundaries_for_emails_refs_and_languages() {
        // Plain email must stay eligible for native fast path.
        assert!(supports_native_fast_path("Contact us at user@example.com for details.\n"));
        // Plain unlabeled fence stays eligible; labeled fence falls back.
        assert!(supports_native_fast_path("```\nplain\n```\n"));
        assert!(!supports_native_fast_path("```rust\nfn main() {}\n```\n"));
        // Markdown reference links, standalone images, MMD metadata, and math fall back.
        assert!(!supports_native_fast_path("Author: Alice\n\nBody\n"));
        assert!(!supports_native_fast_path("See [ref][id]\n\n[id]: https://example.com\n"));
        assert!(!supports_native_fast_path("![Diagram](assets/fig.png)\n"));
        assert!(!supports_native_fast_path("Cost is $10 and $20.\n"));
    }

    #[test]
    fn handles_deeply_nested_blocks_and_unclosed_fences_without_overflow() {
        let deep_quotes = format!("{} Deep leaf\n", "> ".repeat(120));
        let res_q = render_markdown_native(&deep_quotes);
        assert!(res_q.handled);
        assert!(res_q.html.contains("Deep leaf"));

        let deep_lists = (0..80)
            .map(|i| format!("{}- item {i}", "  ".repeat(i.min(25))))
            .collect::<Vec<_>>()
            .join("\n");
        let res_l = render_markdown_native(&deep_lists);
        assert!(res_l.handled);
        assert!(res_l.html.contains("item 79"));

        let unclosed_fence = "```\nunclosed <script>alert(1)</script>";
        let res_u = render_markdown_native(unclosed_fence);
        assert!(res_u.handled);
        assert!(res_u.html.contains("&lt;script&gt;alert(1)&lt;/script&gt;"));
        assert!(!res_u.html.contains("<script>"));
    }

    #[test]
    fn handles_all_malformed_markdown_sample_files_safely() {
        let samples_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../test/samples/malformed");
        if !samples_dir.is_dir() {
            return;
        }

        let mut count = 0usize;
        for entry in std::fs::read_dir(&samples_dir).expect("read malformed samples") {
            let path = entry.expect("dir entry").path();
            if path.extension().and_then(|e| e.to_str()) != Some("md")
                || path.file_name().and_then(|n| n.to_str()) == Some("README.md")
            {
                continue;
            }
            count += 1;
            let md = std::fs::read_to_string(&path).expect("read sample markdown");
            let res = render_markdown_native(&md);
            assert!(
                res.elapsed_ms < 2000.0,
                "slow render for {}: {}ms",
                path.display(),
                res.elapsed_ms
            );
            if res.handled {
                let lower = res.html.to_ascii_lowercase();
                assert!(
                    !lower.contains("<script"),
                    "raw <script leaked in {}:\n{}",
                    path.display(),
                    res.html
                );
                assert!(
                    !lower.contains("onerror=") && !lower.contains("onload=") && !lower.contains("ontoggle="),
                    "event handler leaked in {}",
                    path.display()
                );
                assert!(
                    !lower.contains("href=\"javascript:"),
                    "javascript: href leaked in {}",
                    path.display()
                );
            }
        }
        assert!(count >= 14, "expected at least 14 malformed sample files, found {count}");
    }
}
