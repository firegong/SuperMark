use regex::RegexBuilder;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchMatch {
    pub line_number: usize, // 1-based
    pub line_text: String,
    pub start: usize, // char offset in line
    pub end: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileMatches {
    pub path: String,
    pub matches: Vec<SearchMatch>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchResult {
    pub files: Vec<FileMatches>,
    pub total_matches: usize,
    pub files_searched: usize,
}

#[derive(Debug, Clone, Copy)]
pub struct SearchOptions {
    pub case_sensitive: bool,
    pub whole_word: bool,
    pub use_regex: bool,
}

fn is_text_file(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase());
    // Skip obvious binaries by extension.
    let binary_exts = [
        "png", "jpg", "jpeg", "gif", "bmp", "ico", "webp", "pdf", "zip", "tar", "gz", "7z", "exe",
        "dll", "so", "dylib", "bin", "woff", "woff2", "ttf", "otf", "mp3", "mp4", "mov", "avi",
    ];
    if let Some(e) = ext {
        if binary_exts.contains(&e.as_str()) {
            return false;
        }
    }
    // Sniff for null bytes.
    if let Ok(bytes) = fs::read(path) {
        let sample = &bytes[..bytes.len().min(8192)];
        if sample.contains(&0u8) {
            return false;
        }
    }
    true
}

fn build_regex(query: &str, opts: SearchOptions) -> Result<regex::Regex, String> {
    let pattern = if opts.use_regex {
        query.to_string()
    } else {
        regex::escape(query)
    };
    let pattern = if opts.whole_word {
        format!(r"\b{}\b", pattern)
    } else {
        pattern
    };
    RegexBuilder::new(&pattern)
        .case_insensitive(!opts.case_sensitive)
        .build()
        .map_err(|e| e.to_string())
}

fn is_ignored_dir(entry: &walkdir::DirEntry) -> bool {
    if !entry.file_type().is_dir() || entry.depth() == 0 {
        return false;
    }
    let name = entry.file_name().to_string_lossy();
    name.starts_with('.') || name == "node_modules" || name == "target"
}

fn byte_to_utf16_col(line: &str, byte_offset: usize) -> usize {
    line.get(..byte_offset)
        .map(|prefix| prefix.encode_utf16().count())
        .unwrap_or_else(|| line.encode_utf16().count())
}

pub fn search_in_folder(
    folder: &str,
    query: &str,
    opts: SearchOptions,
    max_results: usize,
) -> Result<SearchResult, String> {
    if query.is_empty() {
        return Ok(SearchResult {
            files: vec![],
            total_matches: 0,
            files_searched: 0,
        });
    }
    let re = build_regex(query, opts)?;
    let root = PathBuf::from(folder);
    if !root.is_dir() {
        return Err("not a directory".to_string());
    }

    let mut files: Vec<FileMatches> = Vec::new();
    let mut total = 0usize;
    let mut searched = 0usize;

    for entry in WalkDir::new(&root)
        .into_iter()
        .filter_entry(|e| !is_ignored_dir(e))
        .filter_map(|e| e.ok())
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        if !is_text_file(path) {
            continue;
        }
        // skip hidden
        if path
            .file_name()
            .and_then(|n| n.to_str())
            .map(|n| n.starts_with('.'))
            .unwrap_or(false)
        {
            continue;
        }
        searched += 1;
        let Ok(content) = fs::read_to_string(path) else {
            continue;
        };
        let mut matches: Vec<SearchMatch> = Vec::new();
        for (i, line) in content.lines().enumerate() {
            for m in re.find_iter(line) {
                matches.push(SearchMatch {
                    line_number: i + 1,
                    line_text: line.to_string(),
                    start: byte_to_utf16_col(line, m.start()),
                    end: byte_to_utf16_col(line, m.end()),
                });
                total += 1;
                if total >= max_results {
                    break;
                }
            }
            if total >= max_results {
                break;
            }
        }
        if !matches.is_empty() {
            files.push(FileMatches {
                path: path.to_string_lossy().into_owned(),
                matches,
            });
        }
        if total >= max_results {
            break;
        }
    }

    Ok(SearchResult {
        files,
        total_matches: total,
        files_searched: searched,
    })
}

pub fn replace_in_files(
    folder: &str,
    query: &str,
    replacement: &str,
    opts: SearchOptions,
    target_file: Option<&str>,
) -> Result<usize, String> {
    if query.is_empty() {
        return Ok(0);
    }
    let re = build_regex(query, opts)?;
    let root = PathBuf::from(folder);
    let mut total = 0usize;

        let walk: Vec<PathBuf> = if let Some(tf) = target_file {
        vec![PathBuf::from(tf)]
    } else {
        WalkDir::new(&root)
            .into_iter()
            .filter_entry(|e| !is_ignored_dir(e))
            .filter_map(|e| e.ok())
            .filter(|e| e.file_type().is_file())
            .map(|e| e.into_path())
            .collect()
    };

    for path in walk {
        if !path.is_file() || !is_text_file(&path) {
            continue;
        }
        let Ok(content) = fs::read_to_string(&path) else {
            continue;
        };
        let new_content = re.replace_all(&content, replacement).into_owned();
        if new_content != content {
            // count matches
            let count = re.find_iter(&content).count();
            total += count;
            let _ = fs::write(&path, new_content);
        }
    }
    Ok(total)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn finds_matches_in_files() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join("a.md"), "hello world\nfoo bar\n").unwrap();
        fs::write(dir.path().join("b.txt"), "no match here\n").unwrap();
        let res = search_in_folder(dir.path().to_str().unwrap(), "hello", SearchOptions { case_sensitive: false, whole_word: false, use_regex: false }, 100).unwrap();
        assert_eq!(res.total_matches, 1);
        assert_eq!(res.files.len(), 1);
        assert_eq!(res.files[0].matches[0].line_number, 1);
    }

    #[test]
    fn case_sensitive_and_regex() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join("a.md"), "Hello HELLO hello\n").unwrap();
        let res = search_in_folder(dir.path().to_str().unwrap(), "hello", SearchOptions { case_sensitive: true, whole_word: false, use_regex: false }, 100).unwrap();
        assert_eq!(res.total_matches, 1);
        let res2 = search_in_folder(dir.path().to_str().unwrap(), "H(e|a)llo", SearchOptions { case_sensitive: false, whole_word: false, use_regex: true }, 100).unwrap();
        assert_eq!(res2.total_matches, 3);
    }

    #[test]
    fn replace_in_files_works() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join("a.md"), "foo bar foo\n").unwrap();
        let n = replace_in_files(dir.path().to_str().unwrap(), "foo", "baz", SearchOptions { case_sensitive: false, whole_word: false, use_regex: false }, None).unwrap();
        assert_eq!(n, 2);
        let content = fs::read_to_string(dir.path().join("a.md")).unwrap();
        assert_eq!(content, "baz bar baz\n");
    }

    #[test]
    fn computes_utf16_offsets_for_korean_and_skips_ignored_dirs_across_many_files() {
        let dir = tempdir().unwrap();
        fs::create_dir_all(dir.path().join(".git/objects")).unwrap();
        fs::create_dir_all(dir.path().join("node_modules/pkg")).unwrap();
        fs::create_dir_all(dir.path().join("chapters")).unwrap();

        fs::write(dir.path().join(".git/objects/ignored.md"), "한글 검색어 테스트\n").unwrap();
        fs::write(dir.path().join("node_modules/pkg/ignored.md"), "한글 검색어 테스트\n").unwrap();
        fs::write(dir.path().join("binary.bin"), b"\x00\x01\x02\x03").unwrap();

        for i in 1..=25 {
            fs::write(
                dir.path().join(format!("chapters/doc-{i:02}.md")),
                format!("# Chapter {i}\n안녕 검색어 테스트 #{i}\n"),
            )
            .unwrap();
        }

        let res = search_in_folder(
            dir.path().to_str().unwrap(),
            "검색어",
            SearchOptions {
                case_sensitive: false,
                whole_word: false,
                use_regex: false,
            },
            500,
        )
        .unwrap();

        assert_eq!(res.files_searched, 25);
        assert_eq!(res.total_matches, 25);
        assert_eq!(res.files.len(), 25);

        let first_match = &res.files[0].matches[0];
        assert_eq!(first_match.line_number, 2);
        // UTF-16 slice in JS (`"안녕 "` = 3 UTF-16 units, `"검색어"` = 3 UTF-16 units)
        let utf16: Vec<u16> = first_match.line_text.encode_utf16().collect();
        let extracted = String::from_utf16(&utf16[first_match.start..first_match.end]).unwrap();
        assert_eq!(extracted, "검색어");
    }
}
