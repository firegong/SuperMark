//! Workspace knowledge graph indexer for backlinks, unlinked mentions, and `#tag` filtering (`M9.1`).

use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::OnceLock;
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BacklinkMatch {
    pub source_path: String,
    pub source_name: String,
    pub relative_path: String,
    pub line: usize,
    pub excerpt: String,
    pub link_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UnlinkedMention {
    pub source_path: String,
    pub source_name: String,
    pub relative_path: String,
    pub line: usize,
    pub excerpt: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BacklinksReport {
    pub target_path: String,
    pub target_name: String,
    pub incoming_links: Vec<BacklinkMatch>,
    pub unlinked_mentions: Vec<UnlinkedMention>,
    pub file_tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TagFileHit {
    pub path: String,
    pub name: String,
    pub relative_path: String,
    pub line: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceTag {
    pub tag: String,
    pub count: usize,
    pub files: Vec<TagFileHit>,
}

fn is_markdown_file(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|ext| matches!(ext.to_ascii_lowercase().as_str(), "md" | "markdown" | "mdown" | "mkd"))
}

fn should_skip_entry(path: &Path, root: &Path) -> bool {
    let Ok(rel) = path.strip_prefix(root) else {
        return false;
    };
    for comp in rel.components() {
        if let Component::Normal(name) = comp {
            let s = name.to_string_lossy();
            if s.starts_with('.') || matches!(s.as_ref(), "node_modules" | "target" | "dist" | "build") {
                return true;
            }
        }
    }
    false
}

fn normalize_tag(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_start_matches('#').trim_end_matches('/');
    if trimmed.is_empty() {
        return None;
    }
    // Skip pure numbers (e.g. issue #123 or markdown list numbers) and hex color literals (#fff / #ffffff).
    if trimmed.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    if matches!(trimmed.len(), 3 | 6 | 8) && trimmed.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    Some(trimmed.to_string())
}

fn strip_inline_code_and_urls(line: &str) -> String {
    static INLINE_CODE_RE: OnceLock<Regex> = OnceLock::new();
    static URL_RE: OnceLock<Regex> = OnceLock::new();
    let code_re = INLINE_CODE_RE.get_or_init(|| Regex::new(r"`[^`]*`").expect("inline code regex"));
    let url_re = URL_RE.get_or_init(|| Regex::new(r"https?://[^\s)>\]]+").expect("url regex"));
    let without_code = code_re.replace_all(line, " ");
    url_re.replace_all(&without_code, " ").into_owned()
}

fn extract_frontmatter(lines: &[&str]) -> (usize, Option<String>, Vec<(String, usize)>) {
    if lines.first().map(|l| l.trim()) != Some("---") {
        return (0, None, Vec::new());
    }
    let mut title: Option<String> = None;
    let mut tags: Vec<(String, usize)> = Vec::new();
    let mut in_tags_list = false;
    let mut end_idx = 0usize;

    for (idx, line) in lines.iter().enumerate().skip(1) {
        let trimmed = line.trim();
        if trimmed == "---" || trimmed == "..." {
            end_idx = idx + 1;
            break;
        }
        if let Some(rest) = trimmed.strip_prefix("title:") {
            in_tags_list = false;
            let val = rest.trim().trim_matches('"').trim_matches('\'').trim();
            if !val.is_empty() {
                title = Some(val.to_string());
            }
            continue;
        }
        if let Some(rest) = trimmed.strip_prefix("tags:") {
            let val = rest.trim();
            if val.is_empty() {
                in_tags_list = true;
            } else {
                in_tags_list = false;
                let inner = val.trim_start_matches('[').trim_end_matches(']');
                for part in inner.split([',', ' ']) {
                    let clean = part.trim().trim_matches('"').trim_matches('\'');
                    if let Some(tag) = normalize_tag(clean) {
                        tags.push((tag, idx + 1));
                    }
                }
            }
            continue;
        }
        if in_tags_list {
            if let Some(item) = trimmed.strip_prefix("- ") {
                let clean = item.trim().trim_matches('"').trim_matches('\'');
                if let Some(tag) = normalize_tag(clean) {
                    tags.push((tag, idx + 1));
                }
            } else if !trimmed.is_empty() {
                in_tags_list = false;
            }
        }
    }

    if end_idx == 0 {
        return (0, None, Vec::new());
    }
    (end_idx, title, tags)
}

#[derive(Debug, Clone)]
struct ParsedLink {
    target: String,
    display: String,
    line: usize,
    excerpt: String,
}

#[derive(Debug, Clone)]
struct IndexedNote {
    path: PathBuf,
    path_str: String,
    name: String,
    stem: String,
    title: Option<String>,
    relative_path: String,
    links: Vec<ParsedLink>,
    tags: Vec<(String, usize)>,
    searchable_lines: Vec<(usize, String)>,
}

fn parse_note(path: &Path, root: &Path) -> Option<IndexedNote> {
    let content = fs::read_to_string(path).ok()?;
    let rel = path
        .strip_prefix(root)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/");
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_string();
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_string();

    static WIKILINK_RE: OnceLock<Regex> = OnceLock::new();
    static MD_LINK_RE: OnceLock<Regex> = OnceLock::new();
    static TAG_RE: OnceLock<Regex> = OnceLock::new();

    let wiki_re = WIKILINK_RE.get_or_init(|| Regex::new(r"!?\[\[([^\[\]\n]+)\]\]").expect("wikilink regex"));
    let md_re = MD_LINK_RE.get_or_init(|| Regex::new(r"!?\[([^\]]*)\]\(([^)\s]+)(?:\s+[^)]*)?\)").expect("md link regex"));
    let tag_re = TAG_RE.get_or_init(|| {
        Regex::new(r"(?:^|[\s(])#([A-Za-z\u{AC00}-\u{D7AF}0-9_][A-Za-z\u{AC00}-\u{D7AF}0-9_\-/]*)")
            .expect("tag regex")
    });

    let lines: Vec<&str> = content.lines().collect();
    let (body_start, title, mut tags) = extract_frontmatter(&lines);

    let mut links = Vec::new();
    let mut searchable_lines = Vec::new();
    let mut fence: Option<(char, usize)> = None;

    for (idx, raw_line) in lines.iter().enumerate().skip(body_start) {
        let trimmed = raw_line.trim_start();
        if let Some((fence_char, fence_len)) = fence {
            let count = trimmed.chars().take_while(|&c| c == fence_char).count();
            if count >= fence_len && trimmed[count..].trim().is_empty() {
                fence = None;
            }
            continue;
        } else if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            let fence_char = trimmed.chars().next().unwrap_or('`');
            let count = trimmed.chars().take_while(|&c| c == fence_char).count();
            if count >= 3 {
                fence = Some((fence_char, count));
                continue;
            }
        }

        let line_num = idx + 1;
        let excerpt: String = raw_line.trim().chars().take(160).collect();
        let cleaned = strip_inline_code_and_urls(raw_line);

        for cap in wiki_re.captures_iter(&cleaned) {
            let inner = cap.get(1).map(|m| m.as_str()).unwrap_or("").trim();
            let (target_part, alias_part) = inner.split_once('|').unwrap_or((inner, ""));
            let target_base = target_part.split('#').next().unwrap_or("").trim();
            if target_base.is_empty() {
                continue;
            }
            let display = if alias_part.trim().is_empty() {
                target_part.trim().to_string()
            } else {
                alias_part.trim().to_string()
            };
            links.push(ParsedLink {
                target: target_base.to_string(),
                display,
                line: line_num,
                excerpt: excerpt.clone(),
            });
        }

        for cap in md_re.captures_iter(&cleaned) {
            let href = cap.get(2).map(|m| m.as_str()).unwrap_or("").trim();
            if href.is_empty()
                || href.starts_with('#')
                || href.contains("://")
                || href.starts_with("mailto:")
            {
                continue;
            }
            let target_base = href.split(['#', '?']).next().unwrap_or("").trim();
            if target_base.is_empty() {
                continue;
            }
            let label = cap.get(1).map(|m| m.as_str()).unwrap_or("").trim();
            links.push(ParsedLink {
                target: target_base.to_string(),
                display: if label.is_empty() {
                    target_base.to_string()
                } else {
                    label.to_string()
                },
                line: line_num,
                excerpt: excerpt.clone(),
            });
        }

        // Ignore heading prefixes (`# Title`), but extract inline `#tags` on non-heading text or after spaces.
        let tag_scan = if trimmed.starts_with('#') {
            let after_hashes = trimmed.trim_start_matches('#');
            if after_hashes.is_empty() || after_hashes.starts_with(' ') || after_hashes.starts_with('\t') {
                ""
            } else {
                cleaned.as_str()
            }
        } else {
            cleaned.as_str()
        };
        if !tag_scan.is_empty() {
            for cap in tag_re.captures_iter(tag_scan) {
                if let Some(m) = cap.get(1) {
                    if let Some(tag) = normalize_tag(m.as_str()) {
                        tags.push((tag, line_num));
                    }
                }
            }
        }

        if !excerpt.is_empty() {
            searchable_lines.push((line_num, excerpt));
        }
    }

    Some(IndexedNote {
        path: path.to_path_buf(),
        path_str: path.to_string_lossy().into_owned(),
        name,
        stem,
        title,
        relative_path: rel,
        links,
        tags,
        searchable_lines,
    })
}

fn scan_workspace_notes(root: &Path) -> Vec<IndexedNote> {
    if !root.is_dir() {
        return Vec::new();
    }
    let mut notes = Vec::new();
    for entry in WalkDir::new(root)
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || !should_skip_entry(e.path(), root))
        .filter_map(|e| e.ok())
    {
        if entry.file_type().is_file() && is_markdown_file(entry.path()) {
            if let Some(note) = parse_note(entry.path(), root) {
                notes.push(note);
            }
        }
    }
    notes.sort_by(|a, b| a.relative_path.cmp(&b.relative_path));
    notes
}

fn normalize_path_key(path: &Path) -> String {
    fs::canonicalize(path)
        .unwrap_or_else(|_| path.to_path_buf())
        .to_string_lossy()
        .replace('\\', "/")
        .to_ascii_lowercase()
}

fn normalize_link_target_name(raw: &str) -> String {
    raw.trim()
        .replace('\\', "/")
        .trim_start_matches("./")
        .to_ascii_lowercase()
}

fn link_matches_target(source: &IndexedNote, link_target: &str, target_note: &IndexedNote) -> bool {
    let norm = normalize_link_target_name(link_target);
    if norm.is_empty() {
        return false;
    }

    let target_stem = target_note.stem.to_ascii_lowercase();
    let target_name = target_note.name.to_ascii_lowercase();
    let target_rel = target_note.relative_path.to_ascii_lowercase();
    let target_rel_no_ext = target_rel
        .strip_suffix(".md")
        .or_else(|| target_rel.strip_suffix(".markdown"))
        .unwrap_or(&target_rel);

    if norm == target_stem || norm == target_name || norm == target_rel || norm == target_rel_no_ext {
        return true;
    }

    // Also resolve relative path from the source document's directory.
    if let Some(parent) = source.path.parent() {
        let joined = parent.join(link_target.replace('\\', "/"));
        if joined.exists() && normalize_path_key(&joined) == normalize_path_key(&target_note.path) {
            return true;
        }
        if joined.extension().is_none() {
            let with_md = joined.with_extension("md");
            if with_md.exists() && normalize_path_key(&with_md) == normalize_path_key(&target_note.path) {
                return true;
            }
        }
    }

    false
}

/// Computes backlinks, unlinked mentions, and tags for `target_path` inside `folder`.
pub fn workspace_backlinks(folder: &str, target_path: &str) -> Result<BacklinksReport, String> {
    let root = PathBuf::from(folder);
    if !root.is_dir() {
        return Err("workspace folder is not a directory".to_string());
    }
    let notes = scan_workspace_notes(&root);
    let target_norm = normalize_path_key(Path::new(target_path));

    let target_note = notes
        .iter()
        .find(|n| normalize_path_key(&n.path) == target_norm)
        .cloned()
        .or_else(|| parse_note(Path::new(target_path), &root));

    let Some(target) = target_note else {
        let target_name = Path::new(target_path)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Untitled")
            .to_string();
        return Ok(BacklinksReport {
            target_path: target_path.to_string(),
            target_name,
            incoming_links: Vec::new(),
            unlinked_mentions: Vec::new(),
            file_tags: Vec::new(),
        });
    };

    let target_display = target
        .title
        .clone()
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| target.stem.clone());

    let mut mention_terms: Vec<String> = Vec::new();
    if target.stem.chars().count() >= 2 {
        mention_terms.push(target.stem.clone());
    }
    if let Some(title) = &target.title {
        if title.chars().count() >= 2 && !title.eq_ignore_ascii_case(&target.stem) {
            mention_terms.push(title.clone());
        }
    }
    let mention_re = if mention_terms.is_empty() {
        None
    } else {
        let joined = mention_terms
            .iter()
            .map(|t| regex::escape(t))
            .collect::<Vec<_>>()
            .join("|");
        Regex::new(&format!(r"(?i)(?:^|[^\p{{L}}\p{{N}}_])({joined})(?:$|[^\p{{L}}\p{{N}}_])")).ok()
    };

    let mut incoming_links = Vec::new();
    let mut unlinked_mentions = Vec::new();

    for source in &notes {
        if normalize_path_key(&source.path) == target_norm {
            continue;
        }
        let mut linked_lines = BTreeSet::new();
        for link in &source.links {
            if link_matches_target(source, &link.target, &target) {
                linked_lines.insert(link.line);
                incoming_links.push(BacklinkMatch {
                    source_path: source.path_str.clone(),
                    source_name: source.name.clone(),
                    relative_path: source.relative_path.clone(),
                    line: link.line,
                    excerpt: link.excerpt.clone(),
                    link_text: link.display.clone(),
                });
            }
        }

        if let Some(re) = &mention_re {
            for (line_num, excerpt) in &source.searchable_lines {
                if linked_lines.contains(line_num) {
                    continue;
                }
                if re.is_match(excerpt) {
                    unlinked_mentions.push(UnlinkedMention {
                        source_path: source.path_str.clone(),
                        source_name: source.name.clone(),
                        relative_path: source.relative_path.clone(),
                        line: *line_num,
                        excerpt: excerpt.clone(),
                    });
                }
            }
        }
    }

    let mut unique_file_tags = BTreeSet::new();
    for (tag, _) in &target.tags {
        unique_file_tags.insert(tag.clone());
    }

    Ok(BacklinksReport {
        target_path: target.path_str,
        target_name: target_display,
        incoming_links,
        unlinked_mentions,
        file_tags: unique_file_tags.into_iter().collect(),
    })
}

/// Lists all `#tags` (including YAML `tags`) across `.md` files in `folder`.
pub fn workspace_tags(folder: &str) -> Result<Vec<WorkspaceTag>, String> {
    let root = PathBuf::from(folder);
    if !root.is_dir() {
        return Err("workspace folder is not a directory".to_string());
    }
    let notes = scan_workspace_notes(&root);
    let mut by_tag: BTreeMap<String, Vec<TagFileHit>> = BTreeMap::new();

    for note in &notes {
        let mut seen_in_file = BTreeSet::new();
        for (tag, line) in &note.tags {
            if !seen_in_file.insert(tag.clone()) {
                continue;
            }
            by_tag.entry(tag.clone()).or_default().push(TagFileHit {
                path: note.path_str.clone(),
                name: note.name.clone(),
                relative_path: note.relative_path.clone(),
                line: *line,
            });
        }
    }

    let mut tags: Vec<WorkspaceTag> = by_tag
        .into_iter()
        .map(|(tag, files)| WorkspaceTag {
            tag,
            count: files.len(),
            files,
        })
        .collect();
    tags.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.tag.cmp(&b.tag)));
    Ok(tags)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn indexes_wikilinks_markdown_links_unlinked_mentions_and_tags() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let root = tmp.path();
        fs::create_dir_all(root.join("notes")).expect("mkdir");

        let arch = root.join("notes").join("architecture.md");
        fs::write(
            &arch,
            "---\ntitle: System Architecture\ntags: [design, project/core]\n---\n\n# System Architecture\n\nCore architecture note.\n",
        )
        .expect("write arch");

        let readme = root.join("readme.md");
        fs::write(
            &readme,
            "# Overview\n\nSee [[architecture#layers|Arch]] and [Guide](notes/architecture.md) for details.\nAlso mention architecture casually here.\nUse #project/core and #docs-v2 but ignore `#notatag` and #ffffff and https://example.com/#frag.\n\n```\n[[architecture]] #fake\n```\n",
        )
        .expect("write readme");

        let report = workspace_backlinks(
            &root.to_string_lossy(),
            &arch.to_string_lossy(),
        )
        .expect("backlinks");

        assert_eq!(report.target_name, "System Architecture");
        assert_eq!(report.file_tags, vec!["design", "project/core"]);
        assert_eq!(report.incoming_links.len(), 2);
        assert_eq!(report.incoming_links[0].line, 3);
        assert_eq!(report.incoming_links[0].link_text, "Arch");
        assert_eq!(report.incoming_links[1].link_text, "Guide");
        assert_eq!(report.unlinked_mentions.len(), 1);
        assert_eq!(report.unlinked_mentions[0].line, 4);

        let tags = workspace_tags(&root.to_string_lossy()).expect("tags");
        let core_tag = tags.iter().find(|t| t.tag == "project/core").expect("project/core");
        assert_eq!(core_tag.count, 2);
        assert!(tags.iter().any(|t| t.tag == "docs-v2"));
        assert!(!tags.iter().any(|t| t.tag == "notatag"));
        assert!(!tags.iter().any(|t| t.tag == "ffffff"));
        assert!(!tags.iter().any(|t| t.tag == "frag"));
        assert!(!tags.iter().any(|t| t.tag == "fake"));
    }
}
