//! Workspace knowledge graph indexer for backlinks, unlinked mentions, and `#tag` filtering (`M9.1`).

use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};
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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GraphNode {
    pub id: String,
    pub label: String,
    pub relative_path: String,
    pub kind: String,
    pub in_degree: usize,
    pub out_degree: usize,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GraphEdge {
    pub source: String,
    pub target: String,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceGraph {
    pub nodes: Vec<GraphNode>,
    pub edges: Vec<GraphEdge>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TagRenameReport {
    pub modified_files: usize,
    pub replacements: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LinkRefactorReport {
    pub modified_files: usize,
    pub updated_links: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticIssue {
    pub source_path: String,
    pub relative_path: String,
    pub line: usize,
    pub target: String,
    pub excerpt: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OrphanAsset {
    pub path: String,
    pub relative_path: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceDiagnostics {
    pub broken_links: Vec<DiagnosticIssue>,
    pub missing_images: Vec<DiagnosticIssue>,
    pub orphan_assets: Vec<OrphanAsset>,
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
    is_image: bool,
    is_wiki: bool,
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
            let full = cap.get(0).map(|m| m.as_str()).unwrap_or("");
            let is_embed = full.starts_with('!');
            let inner = cap.get(1).map(|m| m.as_str()).unwrap_or("").trim();
            let (target_part, alias_part) = inner.split_once('|').unwrap_or((inner, ""));
            let target_base = target_part.split('#').next().unwrap_or("").trim();
            if target_base.is_empty() {
                continue;
            }
            let lower = target_base.to_ascii_lowercase();
            let is_image = is_embed && is_image_extension(&lower);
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
                is_image,
                is_wiki: true,
            });
        }

        for cap in md_re.captures_iter(&cleaned) {
            let full = cap.get(0).map(|m| m.as_str()).unwrap_or("");
            let is_image = full.starts_with('!');
            let href = cap.get(2).map(|m| m.as_str()).unwrap_or("").trim();
            if href.is_empty()
                || href.starts_with('#')
                || href.contains("://")
                || href.starts_with("mailto:")
                || href.starts_with("data:")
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
                is_image,
                is_wiki: false,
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

fn is_image_extension(path_str: &str) -> bool {
    let lower = path_str.to_ascii_lowercase();
    [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp", ".ico", ".avif"]
        .iter()
        .any(|ext| lower.ends_with(ext))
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

/// Builds the workspace or local knowledge graph (`M10.2`).
pub fn workspace_graph(
    folder: &str,
    center_path: Option<&str>,
    depth: Option<usize>,
    include_tags: bool,
) -> Result<WorkspaceGraph, String> {
    let root = PathBuf::from(folder);
    if !root.is_dir() {
        return Err("workspace folder is not a directory".to_string());
    }
    let notes = scan_workspace_notes(&root);
    let mut path_by_norm: HashMap<String, usize> = HashMap::new();
    for (idx, note) in notes.iter().enumerate() {
        path_by_norm.insert(normalize_path_key(&note.path), idx);
    }

    let mut edge_set: BTreeSet<(String, String, String)> = BTreeSet::new();
    let mut in_deg: HashMap<String, usize> = HashMap::new();
    let mut out_deg: HashMap<String, usize> = HashMap::new();

    for source in &notes {
        for link in &source.links {
            if link.is_image {
                continue;
            }
            for target in &notes {
                if source.path_str == target.path_str {
                    continue;
                }
                if link_matches_target(source, &link.target, target) {
                    if edge_set.insert((source.path_str.clone(), target.path_str.clone(), "link".to_string())) {
                        *out_deg.entry(source.path_str.clone()).or_default() += 1;
                        *in_deg.entry(target.path_str.clone()).or_default() += 1;
                    }
                    break;
                }
            }
        }
    }

    let mut tag_nodes: BTreeMap<String, Vec<String>> = BTreeMap::new();
    if include_tags {
        for note in &notes {
            let mut seen = BTreeSet::new();
            for (tag, _) in &note.tags {
                if seen.insert(tag.clone()) {
                    let tag_id = format!("tag:{tag}");
                    tag_nodes.entry(tag.clone()).or_default().push(note.path_str.clone());
                    if edge_set.insert((note.path_str.clone(), tag_id.clone(), "tag".to_string())) {
                        *out_deg.entry(note.path_str.clone()).or_default() += 1;
                        *in_deg.entry(tag_id).or_default() += 1;
                    }
                }
            }
        }
    }

    let mut nodes: Vec<GraphNode> = notes
        .iter()
        .map(|n| {
            let mut tags: Vec<String> = n.tags.iter().map(|(t, _)| t.clone()).collect();
            tags.sort();
            tags.dedup();
            GraphNode {
                id: n.path_str.clone(),
                label: n
                    .title
                    .clone()
                    .filter(|t| !t.is_empty())
                    .unwrap_or_else(|| n.stem.clone()),
                relative_path: n.relative_path.clone(),
                kind: "note".to_string(),
                in_degree: *in_deg.get(&n.path_str).unwrap_or(&0),
                out_degree: *out_deg.get(&n.path_str).unwrap_or(&0),
                tags,
            }
        })
        .collect();

    for (tag, _) in &tag_nodes {
        let id = format!("tag:{tag}");
        nodes.push(GraphNode {
            id: id.clone(),
            label: format!("#{tag}"),
            relative_path: String::new(),
            kind: "tag".to_string(),
            in_degree: *in_deg.get(&id).unwrap_or(&0),
            out_degree: 0,
            tags: vec![tag.clone()],
        });
    }

    let mut edges: Vec<GraphEdge> = edge_set
        .into_iter()
        .map(|(source, target, kind)| GraphEdge { source, target, kind })
        .collect();

    if let Some(center) = center_path.filter(|s| !s.trim().is_empty()) {
        let center_norm = normalize_path_key(Path::new(center));
        if let Some(&center_idx) = path_by_norm.get(&center_norm) {
            let center_id = notes[center_idx].path_str.clone();
            let max_depth = depth.unwrap_or(1).clamp(1, 3);
            let mut adj: HashMap<String, Vec<String>> = HashMap::new();
            for e in &edges {
                adj.entry(e.source.clone()).or_default().push(e.target.clone());
                adj.entry(e.target.clone()).or_default().push(e.source.clone());
            }

            let mut keep: HashSet<String> = HashSet::new();
            let mut queue: VecDeque<(String, usize)> = VecDeque::new();
            keep.insert(center_id.clone());
            queue.push_back((center_id, 0));

            while let Some((curr, d)) = queue.pop_front() {
                if d >= max_depth {
                    continue;
                }
                if let Some(neighbors) = adj.get(&curr) {
                    for next in neighbors {
                        if keep.insert(next.clone()) {
                            queue.push_back((next.clone(), d + 1));
                        }
                    }
                }
            }

            nodes.retain(|n| keep.contains(&n.id));
            edges.retain(|e| keep.contains(&e.source) && keep.contains(&e.target));
        }
    }

    Ok(WorkspaceGraph { nodes, edges })
}

fn rewrite_markdown_lines<F>(content: &str, mut transform_line: F) -> (String, usize)
where
    F: FnMut(&str, bool) -> (String, usize),
{
    let has_crlf = content.contains("\r\n");
    let line_sep = if has_crlf { "\r\n" } else { "\n" };
    let trailing_newline = content.ends_with('\n');
    let raw_lines: Vec<&str> = content.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)).collect();

    let mut out_lines: Vec<String> = Vec::with_capacity(raw_lines.len());
    let mut changes = 0usize;
    let mut in_frontmatter = raw_lines.first().map(|l| l.trim()) == Some("---");
    let mut fence: Option<(char, usize)> = None;

    for (idx, line) in raw_lines.iter().enumerate() {
        if idx > 0 && in_frontmatter {
            if line.trim() == "---" || line.trim() == "..." {
                in_frontmatter = false;
                out_lines.push((*line).to_string());
                continue;
            }
            let (next, count) = transform_line(line, true);
            changes += count;
            out_lines.push(next);
            continue;
        }
        if idx == 0 && in_frontmatter {
            out_lines.push((*line).to_string());
            continue;
        }

        let trimmed = line.trim_start();
        if let Some((fc, fl)) = fence {
            let count = trimmed.chars().take_while(|&c| c == fc).count();
            if count >= fl && trimmed[count..].trim().is_empty() {
                fence = None;
            }
            out_lines.push((*line).to_string());
            continue;
        } else if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            let fc = trimmed.chars().next().unwrap_or('`');
            let count = trimmed.chars().take_while(|&c| c == fc).count();
            if count >= 3 {
                fence = Some((fc, count));
                out_lines.push((*line).to_string());
                continue;
            }
        }

        let (next, count) = transform_line(line, false);
        changes += count;
        out_lines.push(next);
    }

    let mut joined = out_lines.join(line_sep);
    if trailing_newline && !joined.ends_with('\n') {
        joined.push_str(line_sep);
    }
    (joined, changes)
}

/// Renames a workspace `#tag` (or nested tag prefix `#parent` -> `#newparent`) across `.md` files (`M10.5`).
pub fn rename_workspace_tag(folder: &str, old_tag: &str, new_tag: &str) -> Result<TagRenameReport, String> {
    let root = PathBuf::from(folder);
    if !root.is_dir() {
        return Err("workspace folder is not a directory".to_string());
    }
    let old_clean = normalize_tag(old_tag).ok_or_else(|| "Invalid source tag".to_string())?;
    let new_clean = normalize_tag(new_tag).ok_or_else(|| "Invalid target tag".to_string())?;
    if old_clean == new_clean {
        return Ok(TagRenameReport {
            modified_files: 0,
            replacements: 0,
        });
    }

    let escaped = regex::escape(&old_clean);
    let inline_re = Regex::new(&format!(
        r"(?P<prefix>^|[\s(])#{escaped}(?P<subtag>/[A-Za-z\u{{AC00}}-\u{{D7AF}}0-9_\-/]*)?"
    ))
    .map_err(|e| e.to_string())?;
    let fm_item_re = Regex::new(&format!(
        r#"^(?P<prefix>\s*(?:-\s*)?["']?)#?{escaped}(?P<subtag>/[^"'\s,\]]*)?(?P<suffix>["']?\s*(?:,|$))"#
    ))
    .map_err(|e| e.to_string())?;

    let mut modified_files = 0usize;
    let mut replacements = 0usize;

    for entry in WalkDir::new(&root)
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || !should_skip_entry(e.path(), &root))
        .filter_map(|e| e.ok())
    {
        if !entry.file_type().is_file() || !is_markdown_file(entry.path()) {
            continue;
        }
        let Ok(content) = fs::read_to_string(entry.path()) else {
            continue;
        };
        let (updated, count) = rewrite_markdown_lines(&content, |line, in_fm| {
            if in_fm {
                if let Some(rest_idx) = line.find("tags:") {
                    let head = &line[..rest_idx + 5];
                    let tail = &line[rest_idx + 5..];
                    let mut n = 0usize;
                    let replaced_tail = Regex::new(&format!(
                        r#"(?P<pre>^|[\s\[,"'])#?{escaped}(?P<sub>/[^"'\s,\]]*)?(?P<post>$|[\s\],"'])"#
                    ))
                    .ok()
                    .map(|re| {
                        re.replace_all(tail, |caps: &regex::Captures| {
                            n += 1;
                            let pre = caps.name("pre").map(|m| m.as_str()).unwrap_or("");
                            let sub = caps.name("sub").map(|m| m.as_str()).unwrap_or("");
                            let post = caps.name("post").map(|m| m.as_str()).unwrap_or("");
                            format!("{pre}{new_clean}{sub}{post}")
                        })
                        .into_owned()
                    })
                    .unwrap_or_else(|| tail.to_string());
                    return (format!("{head}{replaced_tail}"), n);
                }
                if fm_item_re.is_match(line) {
                    let mut n = 0usize;
                    let out = fm_item_re
                        .replace(line, |caps: &regex::Captures| {
                            n += 1;
                            let pre = caps.name("prefix").map(|m| m.as_str()).unwrap_or("");
                            let sub = caps.name("subtag").map(|m| m.as_str()).unwrap_or("");
                            let post = caps.name("suffix").map(|m| m.as_str()).unwrap_or("");
                            format!("{pre}{new_clean}{sub}{post}")
                        })
                        .into_owned();
                    return (out, n);
                }
                return (line.to_string(), 0);
            }

            let trimmed = line.trim_start();
            if trimmed.starts_with('#') {
                let after = trimmed.trim_start_matches('#');
                if after.is_empty() || after.starts_with(' ') || after.starts_with('\t') {
                    return (line.to_string(), 0);
                }
            }

            let mut n = 0usize;
            let mut out = String::with_capacity(line.len());
            let mut last = 0usize;
            for caps in inline_re.captures_iter(line) {
                let full = caps.get(0).expect("full");
                let after_char = line[full.end()..].chars().next();
                let valid_end = after_char.is_none_or(|c| {
                    !(c.is_ascii_alphanumeric()
                        || ('\u{AC00}'..='\u{D7AF}').contains(&c)
                        || matches!(c, '_' | '-' | '/'))
                });
                if !valid_end {
                    continue;
                }
                // Skip if preceded by an odd number of backticks on this line.
                let backticks_before = line[..full.start()].chars().filter(|&c| c == '`').count();
                if backticks_before % 2 == 1 {
                    continue;
                }
                out.push_str(&line[last..full.start()]);
                let pre = caps.name("prefix").map(|m| m.as_str()).unwrap_or("");
                let sub = caps.name("subtag").map(|m| m.as_str()).unwrap_or("");
                out.push_str(pre);
                out.push('#');
                out.push_str(&new_clean);
                out.push_str(sub);
                last = full.end();
                n += 1;
            }
            out.push_str(&line[last..]);
            (out, n)
        });

        if count > 0 && updated != content {
            fs::write(entry.path(), updated).map_err(|e| e.to_string())?;
            modified_files += 1;
            replacements += count;
        }
    }

    Ok(TagRenameReport {
        modified_files,
        replacements,
    })
}

fn compute_relative_link(from_dir: &Path, target_file: &Path) -> String {
    let from_comps: Vec<_> = from_dir.components().collect();
    let to_comps: Vec<_> = target_file.components().collect();
    let mut common = 0usize;
    while common < from_comps.len() && common < to_comps.len() && from_comps[common] == to_comps[common] {
        common += 1;
    }
    let mut parts = Vec::new();
    for _ in common..from_comps.len() {
        parts.push("..".to_string());
    }
    for comp in &to_comps[common..] {
        parts.push(comp.as_os_str().to_string_lossy().into_owned());
    }
    parts.join("/")
}

/// Updates `[[wikilink]]` and relative `[...](file.md)` links across the workspace when a file is renamed (`M10.5`).
pub fn update_links_for_rename(folder: &str, old_path: &str, new_path: &str) -> Result<LinkRefactorReport, String> {
    let root = PathBuf::from(folder);
    if !root.is_dir() {
        return Err("workspace folder is not a directory".to_string());
    }
    let old_p = PathBuf::from(old_path);
    let new_p = PathBuf::from(new_path);
    let old_stem = old_p.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
    let new_stem = new_p.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
    let old_name = old_p.file_name().and_then(|s| s.to_str()).unwrap_or("").to_string();
    let old_rel = old_p.strip_prefix(&root).unwrap_or(&old_p).to_string_lossy().replace('\\', "/");
    let old_rel_no_ext = old_rel
        .strip_suffix(".md")
        .or_else(|| old_rel.strip_suffix(".markdown"))
        .unwrap_or(&old_rel)
        .to_string();
    let new_rel = new_p.strip_prefix(&root).unwrap_or(&new_p).to_string_lossy().replace('\\', "/");
    let new_rel_no_ext = new_rel
        .strip_suffix(".md")
        .or_else(|| new_rel.strip_suffix(".markdown"))
        .unwrap_or(&new_rel)
        .to_string();

    if old_stem.is_empty() || new_stem.is_empty() {
        return Ok(LinkRefactorReport {
            modified_files: 0,
            updated_links: 0,
        });
    }

    static WIKI_RE: OnceLock<Regex> = OnceLock::new();
    static MD_RE: OnceLock<Regex> = OnceLock::new();
    let wiki_re = WIKI_RE.get_or_init(|| Regex::new(r"(!?\[\[)([^\[\]\n]+)(\]\])").expect("wiki"));
    let md_re = MD_RE.get_or_init(|| Regex::new(r"(!?\[[^\]]*\]\()([^)\s]+)([^)]*\))").expect("md"));

    let mut modified_files = 0usize;
    let mut updated_links = 0usize;

    for entry in WalkDir::new(&root)
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || !should_skip_entry(e.path(), &root))
        .filter_map(|e| e.ok())
    {
        if !entry.file_type().is_file() || !is_markdown_file(entry.path()) {
            continue;
        }
        let Ok(content) = fs::read_to_string(entry.path()) else {
            continue;
        };
        let source_dir = entry.path().parent().unwrap_or(&root);
        let expected_old_rel = compute_relative_link(source_dir, &old_p);
        let expected_new_rel = compute_relative_link(source_dir, &new_p);

        let (updated, count) = rewrite_markdown_lines(&content, |line, in_fm| {
            if in_fm {
                return (line.to_string(), 0);
            }
            let mut n = 0usize;
            let pass1 = wiki_re
                .replace_all(line, |caps: &regex::Captures| {
                    let open = &caps[1];
                    let inner = &caps[2];
                    let close = &caps[3];
                    let (target_part, alias_part) = match inner.split_once('|') {
                        Some((t, a)) => (t, Some(a)),
                        None => (inner, None),
                    };
                    let (base, anchor) = match target_part.split_once('#') {
                        Some((b, h)) => (b.trim(), Some(h)),
                        None => (target_part.trim(), None),
                    };
                    let norm_base = normalize_link_target_name(base);
                    let replacement_base = if norm_base == old_stem.to_ascii_lowercase()
                        || norm_base == old_name.to_ascii_lowercase()
                    {
                        Some(new_stem.as_str())
                    } else if norm_base == old_rel_no_ext.to_ascii_lowercase()
                        || norm_base == old_rel.to_ascii_lowercase()
                    {
                        Some(new_rel_no_ext.as_str())
                    } else {
                        None
                    };
                    if let Some(next_base) = replacement_base {
                        n += 1;
                        let mut rebuilt = next_base.to_string();
                        if let Some(h) = anchor {
                            rebuilt.push('#');
                            rebuilt.push_str(h);
                        }
                        if let Some(a) = alias_part {
                            rebuilt.push('|');
                            rebuilt.push_str(a);
                        }
                        format!("{open}{rebuilt}{close}")
                    } else {
                        caps[0].to_string()
                    }
                })
                .into_owned();

            let pass2 = md_re
                .replace_all(&pass1, |caps: &regex::Captures| {
                    let open = &caps[1];
                    let href = &caps[2];
                    let tail = &caps[3];
                    let (base, frag) = match href.split_once('#') {
                        Some((b, f)) => (b, Some(format!("#{f}"))),
                        None => (href, None),
                    };
                    let norm_href = normalize_link_target_name(base);
                    let norm_expected = normalize_link_target_name(&expected_old_rel);
                    let norm_old_rel = normalize_link_target_name(&old_rel);
                    if norm_href == norm_expected || norm_href == norm_old_rel {
                        n += 1;
                        let frag_str = frag.as_deref().unwrap_or("");
                        let new_href = if norm_href == norm_expected {
                            &expected_new_rel
                        } else {
                            &new_rel
                        };
                        format!("{open}{new_href}{frag_str}{tail}")
                    } else {
                        caps[0].to_string()
                    }
                })
                .into_owned();

            (pass2, n)
        });

        if count > 0 && updated != content {
            fs::write(entry.path(), updated).map_err(|e| e.to_string())?;
            modified_files += 1;
            updated_links += count;
        }
    }

    Ok(LinkRefactorReport {
        modified_files,
        updated_links,
    })
}

fn resolve_non_note_target(source_dir: &Path, root: &Path, target: &str) -> Option<PathBuf> {
    let decoded = target.trim().replace('\\', "/");
    let candidate = source_dir.join(&decoded);
    if candidate.is_file() {
        return Some(candidate);
    }
    let root_candidate = root.join(decoded.trim_start_matches('/'));
    if root_candidate.is_file() {
        return Some(root_candidate);
    }
    None
}

/// Checks broken links, missing images, and unreferenced assets across `folder` (`M10.5`).
pub fn workspace_diagnostics(folder: &str) -> Result<WorkspaceDiagnostics, String> {
    let root = PathBuf::from(folder);
    if !root.is_dir() {
        return Err("workspace folder is not a directory".to_string());
    }
    let notes = scan_workspace_notes(&root);
    let mut referenced_assets: HashSet<String> = HashSet::new();
    let mut all_asset_files: Vec<(PathBuf, String, u64)> = Vec::new();
    let mut all_files_by_name: HashMap<String, PathBuf> = HashMap::new();

    for entry in WalkDir::new(&root)
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || !should_skip_entry(e.path(), &root))
        .filter_map(|e| e.ok())
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path().to_path_buf();
        let rel = path
            .strip_prefix(&root)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/");
        if let Some(fname) = path.file_name().and_then(|n| n.to_str()) {
            all_files_by_name.insert(fname.to_ascii_lowercase(), path.clone());
        }
        if is_image_extension(&rel) {
            let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
            all_asset_files.push((path, rel, size));
        }
    }

    let mut broken_links = Vec::new();
    let mut missing_images = Vec::new();

    for source in &notes {
        let source_dir = source.path.parent().unwrap_or(&root);
        for link in &source.links {
            if link.is_image {
                let resolved = resolve_non_note_target(source_dir, &root, &link.target).or_else(|| {
                    if link.is_wiki {
                        all_files_by_name.get(&link.target.to_ascii_lowercase()).cloned()
                    } else {
                        None
                    }
                });
                if let Some(found) = resolved {
                    referenced_assets.insert(normalize_path_key(&found));
                } else {
                    missing_images.push(DiagnosticIssue {
                        source_path: source.path_str.clone(),
                        relative_path: source.relative_path.clone(),
                        line: link.line,
                        target: link.target.clone(),
                        excerpt: link.excerpt.clone(),
                    });
                }
                continue;
            }

            let matched_note = notes
                .iter()
                .any(|target| link_matches_target(source, &link.target, target));
            if matched_note {
                continue;
            }
            if let Some(found_file) = resolve_non_note_target(source_dir, &root, &link.target) {
                referenced_assets.insert(normalize_path_key(&found_file));
                continue;
            }

            broken_links.push(DiagnosticIssue {
                source_path: source.path_str.clone(),
                relative_path: source.relative_path.clone(),
                line: link.line,
                target: link.target.clone(),
                excerpt: link.excerpt.clone(),
            });
        }
    }

    let mut orphan_assets = Vec::new();
    for (path, rel, size_bytes) in all_asset_files {
        let key = normalize_path_key(&path);
        if !referenced_assets.contains(&key) {
            orphan_assets.push(OrphanAsset {
                path: path.to_string_lossy().into_owned(),
                relative_path: rel,
                size_bytes,
            });
        }
    }

    Ok(WorkspaceDiagnostics {
        broken_links,
        missing_images,
        orphan_assets,
    })
}

/// Safely deletes unreferenced orphan assets that reside within `folder`.
pub fn delete_orphan_assets(folder: &str, paths: &[String]) -> Result<usize, String> {
    let root = fs::canonicalize(folder).map_err(|e| e.to_string())?;
    let mut deleted = 0usize;
    for raw in paths {
        let Ok(canon) = fs::canonicalize(raw) else {
            continue;
        };
        if !canon.starts_with(&root) || !canon.is_file() {
            continue;
        }
        if fs::remove_file(&canon).is_ok() {
            deleted += 1;
        }
    }
    Ok(deleted)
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

    #[test]
    fn builds_graph_renames_tags_updates_links_and_reports_diagnostics() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let root = tmp.path();
        fs::create_dir_all(root.join("notes")).expect("mkdir notes");
        fs::create_dir_all(root.join("assets")).expect("mkdir assets");

        let used_img = root.join("assets").join("used.png");
        let orphan_img = root.join("assets").join("orphan.png");
        fs::write(&used_img, b"png").expect("used img");
        fs::write(&orphan_img, b"png").expect("orphan img");

        let note_a = root.join("notes").join("alpha.md");
        fs::write(
            &note_a,
            "---\ntags: [work/api, other]\n---\n\n# Alpha\n\nSee [[beta]] and ![pic](../assets/used.png) #work/api #work/api/v2.\n",
        )
        .expect("write alpha");

        let note_b = root.join("beta.md");
        fs::write(
            &note_b,
            "# Beta\n\nBack to [Alpha](notes/alpha.md) and [[alpha#Section|A]] and [[missing-note]] and ![bad](assets/missing.png).\n",
        )
        .expect("write beta");

        let ws = root.to_string_lossy().into_owned();
        let graph = workspace_graph(&ws, None, None, true).expect("graph");
        assert!(graph.nodes.iter().any(|n| n.kind == "note" && n.label == "alpha"));
        assert!(graph.nodes.iter().any(|n| n.kind == "tag" && n.label == "#work/api"));
        assert!(graph.edges.iter().any(|e| e.kind == "link"));

        let local = workspace_graph(&ws, Some(&note_a.to_string_lossy()), Some(1), false).expect("local");
        assert_eq!(local.nodes.len(), 2);

        let diag = workspace_diagnostics(&ws).expect("diag");
        assert_eq!(diag.broken_links.len(), 1);
        assert_eq!(diag.broken_links[0].target, "missing-note");
        assert_eq!(diag.missing_images.len(), 1);
        assert_eq!(diag.missing_images[0].target, "assets/missing.png");
        assert_eq!(diag.orphan_assets.len(), 1);
        assert_eq!(diag.orphan_assets[0].relative_path, "assets/orphan.png");

        let renamed_tags = rename_workspace_tag(&ws, "work/api", "eng/backend").expect("rename tag");
        assert_eq!(renamed_tags.modified_files, 1);
        let alpha_after_tag = fs::read_to_string(&note_a).expect("read alpha");
        assert!(alpha_after_tag.contains("eng/backend"));
        assert!(alpha_after_tag.contains("#eng/backend/v2"));

        let note_a_new = root.join("notes").join("alpha-renamed.md");
        fs::rename(&note_a, &note_a_new).expect("rename file");
        let refactored = update_links_for_rename(
            &ws,
            &note_a.to_string_lossy(),
            &note_a_new.to_string_lossy(),
        )
        .expect("refactor links");
        assert_eq!(refactored.modified_files, 1);
        let beta_after = fs::read_to_string(&note_b).expect("read beta");
        assert!(beta_after.contains("(notes/alpha-renamed.md)"));
        assert!(beta_after.contains("[[alpha-renamed#Section|A]]"));
    }
}
