//! Academic bibliography (`.bib` & CSL-JSON) indexer and citation lookup (`M10.4`).

use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashSet};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::OnceLock;
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CitationEntry {
    pub key: String,
    pub title: String,
    pub authors: String,
    pub year: String,
    pub venue: String,
    pub entry_type: String,
    pub source_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CitationsIndex {
    pub entries: Vec<CitationEntry>,
    pub bibliography_files: Vec<String>,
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

fn clean_bib_value(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut prev_space = false;
    for ch in raw.chars() {
        if ch == '{' || ch == '}' {
            continue;
        }
        if ch.is_whitespace() {
            if !prev_space {
                out.push(' ');
                prev_space = true;
            }
        } else {
            out.push(ch);
            prev_space = false;
        }
    }
    out.trim().to_string()
}

fn parse_bib_field_value(bytes: &[u8], mut idx: usize) -> (String, usize) {
    while idx < bytes.len() && bytes[idx].is_ascii_whitespace() {
        idx += 1;
    }
    if idx >= bytes.len() {
        return (String::new(), idx);
    }

    let mut parts: Vec<String> = Vec::new();
    loop {
        while idx < bytes.len() && bytes[idx].is_ascii_whitespace() {
            idx += 1;
        }
        if idx >= bytes.len() {
            break;
        }
        match bytes[idx] {
            b'{' => {
                idx += 1;
                let start = idx;
                let mut depth = 1usize;
                while idx < bytes.len() && depth > 0 {
                    if bytes[idx] == b'\\' && idx + 1 < bytes.len() {
                        idx += 2;
                        continue;
                    }
                    if bytes[idx] == b'{' {
                        depth += 1;
                    } else if bytes[idx] == b'}' {
                        depth -= 1;
                        if depth == 0 {
                            break;
                        }
                    }
                    idx += 1;
                }
                let raw = String::from_utf8_lossy(&bytes[start..idx]).into_owned();
                parts.push(clean_bib_value(&raw));
                if idx < bytes.len() && bytes[idx] == b'}' {
                    idx += 1;
                }
            }
            b'"' => {
                idx += 1;
                let start = idx;
                while idx < bytes.len() {
                    if bytes[idx] == b'\\' && idx + 1 < bytes.len() {
                        idx += 2;
                        continue;
                    }
                    if bytes[idx] == b'"' {
                        break;
                    }
                    idx += 1;
                }
                let raw = String::from_utf8_lossy(&bytes[start..idx]).into_owned();
                parts.push(clean_bib_value(&raw));
                if idx < bytes.len() && bytes[idx] == b'"' {
                    idx += 1;
                }
            }
            _ => {
                let start = idx;
                while idx < bytes.len()
                    && bytes[idx] != b','
                    && bytes[idx] != b'}'
                    && bytes[idx] != b')'
                    && bytes[idx] != b'#'
                {
                    idx += 1;
                }
                let raw = String::from_utf8_lossy(&bytes[start..idx]).trim().to_string();
                if !raw.is_empty() {
                    parts.push(raw);
                }
            }
        }
        while idx < bytes.len() && bytes[idx].is_ascii_whitespace() {
            idx += 1;
        }
        if idx < bytes.len() && bytes[idx] == b'#' {
            idx += 1;
            continue;
        }
        break;
    }

    (parts.join(" "), idx)
}

pub fn parse_bibtex_entries(content: &str, source_path: &str) -> Vec<CitationEntry> {
    let bytes = content.as_bytes();
    let mut entries = Vec::new();
    let mut i = 0usize;

    while i < bytes.len() {
        if bytes[i] != b'@' {
            i += 1;
            continue;
        }
        i += 1;
        let type_start = i;
        while i < bytes.len() && (bytes[i].is_ascii_alphanumeric() || bytes[i] == b'_' || bytes[i] == b'-') {
            i += 1;
        }
        let entry_type = String::from_utf8_lossy(&bytes[type_start..i]).to_ascii_lowercase();
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() || (bytes[i] != b'{' && bytes[i] != b'(') {
            continue;
        }
        let open_delim = bytes[i];
        let close_delim = if open_delim == b'{' { b'}' } else { b')' };
        i += 1;

        let body_start = i;
        let mut depth = 1usize;
        let mut in_quotes = false;
        while i < bytes.len() && depth > 0 {
            if bytes[i] == b'\\' && i + 1 < bytes.len() {
                i += 2;
                continue;
            }
            if bytes[i] == b'"' && depth == 1 {
                in_quotes = !in_quotes;
            } else if !in_quotes {
                if bytes[i] == open_delim {
                    depth += 1;
                } else if bytes[i] == close_delim {
                    depth -= 1;
                    if depth == 0 {
                        break;
                    }
                }
            }
            i += 1;
        }
        let body = &bytes[body_start..i];
        if i < bytes.len() && bytes[i] == close_delim {
            i += 1;
        }

        if matches!(entry_type.as_str(), "comment" | "preamble" | "string" | "") {
            continue;
        }

        let Some(comma) = body.iter().position(|&b| b == b',') else {
            continue;
        };
        let key = String::from_utf8_lossy(&body[..comma]).trim().to_string();
        if key.is_empty() {
            continue;
        }

        let mut title = String::new();
        let mut authors = String::new();
        let mut year = String::new();
        let mut venue = String::new();

        let mut p = comma + 1;
        while p < body.len() {
            while p < body.len() && (body[p].is_ascii_whitespace() || body[p] == b',') {
                p += 1;
            }
            if p >= body.len() {
                break;
            }
            let name_start = p;
            while p < body.len() && (body[p].is_ascii_alphanumeric() || body[p] == b'_' || body[p] == b'-') {
                p += 1;
            }
            let field_name = String::from_utf8_lossy(&body[name_start..p]).to_ascii_lowercase();
            while p < body.len() && body[p].is_ascii_whitespace() {
                p += 1;
            }
            if p >= body.len() || body[p] != b'=' {
                while p < body.len() && body[p] != b',' {
                    p += 1;
                }
                continue;
            }
            p += 1;
            let (val, next_p) = parse_bib_field_value(body, p);
            p = next_p;
            match field_name.as_str() {
                "title" if title.is_empty() => title = val,
                "author" | "editor" if authors.is_empty() => authors = val,
                "year" if year.is_empty() => year = val,
                "date" if year.is_empty() => {
                    year = val.split('-').next().unwrap_or(&val).trim().to_string();
                }
                "journal" | "journaltitle" | "booktitle" | "publisher" if venue.is_empty() => {
                    venue = val;
                }
                _ => {}
            }
        }

        entries.push(CitationEntry {
            key,
            title,
            authors,
            year,
            venue,
            entry_type,
            source_path: source_path.to_string(),
        });
    }

    entries
}

pub fn parse_csl_json_entries(content: &str, source_path: &str) -> Option<Vec<CitationEntry>> {
    let parsed: serde_json::Value = serde_json::from_str(content).ok()?;
    let arr = parsed.as_array()?;
    if arr.is_empty() {
        return None;
    }

    let mut entries = Vec::new();
    for item in arr {
        let obj = item.as_object()?;
        let Some(key) = obj.get("id").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) else {
            return None;
        };
        let has_csl_shape = obj.contains_key("title") || obj.contains_key("author") || obj.contains_key("type");
        if !has_csl_shape {
            return None;
        }
        let title = obj
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let entry_type = obj
            .get("type")
            .and_then(|v| v.as_str())
            .unwrap_or("article")
            .trim()
            .to_string();
        let venue = obj
            .get("container-title")
            .or_else(|| obj.get("publisher"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();

        let authors = obj
            .get("author")
            .and_then(|v| v.as_array())
            .map(|list| {
                list.iter()
                    .filter_map(|a| {
                        a.get("literal")
                            .and_then(|v| v.as_str())
                            .map(str::to_string)
                            .or_else(|| {
                                let family = a.get("family").and_then(|v| v.as_str()).unwrap_or("").trim();
                                let given = a.get("given").and_then(|v| v.as_str()).unwrap_or("").trim();
                                if family.is_empty() && given.is_empty() {
                                    None
                                } else if given.is_empty() {
                                    Some(family.to_string())
                                } else if family.is_empty() {
                                    Some(given.to_string())
                                } else {
                                    Some(format!("{family}, {given}"))
                                }
                            })
                    })
                    .collect::<Vec<_>>()
                    .join(" and ")
            })
            .unwrap_or_default();

        let year = obj
            .get("issued")
            .and_then(|v| v.get("date-parts"))
            .and_then(|v| v.as_array())
            .and_then(|outer| outer.first())
            .and_then(|inner| inner.as_array())
            .and_then(|parts| parts.first())
            .map(|y| match y {
                serde_json::Value::Number(n) => n.to_string(),
                serde_json::Value::String(s) => s.clone(),
                _ => String::new(),
            })
            .unwrap_or_default();

        entries.push(CitationEntry {
            key: key.to_string(),
            title,
            authors,
            year,
            venue,
            entry_type,
            source_path: source_path.to_string(),
        });
    }

    Some(entries)
}

fn collect_bib_candidates(dir: &Path, root: &Path, out: &mut BTreeSet<PathBuf>) {
    if !dir.is_dir() {
        return;
    }
    for entry in WalkDir::new(dir)
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || !should_skip_entry(e.path(), root))
        .filter_map(|e| e.ok())
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let Some(ext) = entry.path().extension().and_then(|e| e.to_str()) else {
            continue;
        };
        if matches!(ext.to_ascii_lowercase().as_str(), "bib" | "json") {
            out.insert(entry.path().to_path_buf());
        }
    }
}

/// Discovers `.bib` and CSL-JSON bibliography files and parses all entries in `folder` (and
/// optionally around `current_doc_path`).
pub fn workspace_citations(folder: Option<&str>, current_doc_path: Option<&str>) -> CitationsIndex {
    let mut candidate_files: BTreeSet<PathBuf> = BTreeSet::new();

    if let Some(ws) = folder.filter(|s| !s.trim().is_empty()) {
        let root = PathBuf::from(ws);
        collect_bib_candidates(&root, &root, &mut candidate_files);
    }

    if let Some(doc) = current_doc_path.filter(|s| !s.trim().is_empty()) {
        if let Some(parent) = Path::new(doc).parent() {
            if let Ok(entries) = fs::read_dir(parent) {
                for entry in entries.filter_map(|e| e.ok()) {
                    let path = entry.path();
                    if !path.is_file() {
                        continue;
                    }
                    if path
                        .extension()
                        .and_then(|e| e.to_str())
                        .is_some_and(|ext| matches!(ext.to_ascii_lowercase().as_str(), "bib" | "json"))
                    {
                        candidate_files.insert(path);
                    }
                }
            }
        }
    }

    let mut entries = Vec::new();
    let mut bibliography_files = Vec::new();
    let mut seen_keys: HashSet<String> = HashSet::new();

    for path in candidate_files {
        let Ok(content) = fs::read_to_string(&path) else {
            continue;
        };
        let path_str = path.to_string_lossy().into_owned();
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();

        let parsed = if ext == "bib" {
            let list = parse_bibtex_entries(&content, &path_str);
            if list.is_empty() {
                continue;
            }
            list
        } else if ext == "json" {
            let Some(list) = parse_csl_json_entries(&content, &path_str) else {
                continue;
            };
            list
        } else {
            continue;
        };

        bibliography_files.push(path_str);
        for entry in parsed {
            if seen_keys.insert(entry.key.clone()) {
                entries.push(entry);
            }
        }
    }

    entries.sort_by(|a, b| a.key.cmp(&b.key));
    CitationsIndex {
        entries,
        bibliography_files,
    }
}

pub fn markdown_has_citations(markdown: &str) -> bool {
    static CITE_RE: OnceLock<Regex> = OnceLock::new();
    let re = CITE_RE.get_or_init(|| {
        Regex::new(r"\[[^\[\]\n]*?@[A-Za-z0-9_][A-Za-z0-9_.:-]*[^\[\]\n]*\]").expect("cite regex")
    });
    re.is_match(markdown)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_bibtex_and_csl_json_and_ignores_unrelated_json() {
        let tmp = tempfile::tempdir().expect("tempdir");
        fs::write(
            tmp.path().join("refs.bib"),
            r#"
@article{knuth1984,
  author = {Donald E. Knuth},
  title = {{Literate Programming}},
  journal = {The Computer Journal},
  year = {1984}
}

@inproceedings{vaswani2017,
  author = "Ashish Vaswani and others",
  title = "Attention Is All You Need",
  booktitle = "NeurIPS",
  year = 2017
}
"#,
        )
        .expect("write bib");

        fs::write(
            tmp.path().join("extra.json"),
            r#"[{"id":"lamport1994","type":"book","title":"LaTeX: A Document Preparation System","author":[{"family":"Lamport","given":"Leslie"}],"issued":{"date-parts":[[1994]]},"publisher":"Addison-Wesley"}]"#,
        )
        .expect("write csl");

        fs::write(tmp.path().join("package.json"), r#"{"name":"ignored"}"#).expect("write pkg");

        let index = workspace_citations(Some(&tmp.path().to_string_lossy()), None);
        assert_eq!(index.bibliography_files.len(), 2);
        assert_eq!(index.entries.len(), 3);
        let knuth = index.entries.iter().find(|e| e.key == "knuth1984").expect("knuth");
        assert_eq!(knuth.title, "Literate Programming");
        assert_eq!(knuth.year, "1984");
        let lamport = index.entries.iter().find(|e| e.key == "lamport1994").expect("lamport");
        assert_eq!(lamport.authors, "Lamport, Leslie");
    }
}
