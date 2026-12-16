//! Document template discovery from user/workspace template folders (`M9.3`).

use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DocumentTemplate {
    pub id: String,
    pub name: String,
    pub source: String,
    pub path: Option<String>,
    pub content: String,
}

pub fn user_templates_dir() -> PathBuf {
    let base = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
    base.join("MarkEdit").join("templates")
}

pub fn ensure_user_templates_dir() -> Result<PathBuf, String> {
    let dir = user_templates_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create templates directory: {e}"))?;
    Ok(dir)
}

fn load_templates_from_dir(dir: &Path, source: &str, seen_names: &mut HashSet<String>) -> Vec<DocumentTemplate> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut files: Vec<PathBuf> = entries
        .filter_map(|e| e.ok().map(|entry| entry.path()))
        .filter(|path| {
            path.is_file()
                && path
                    .extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|ext| matches!(ext.to_ascii_lowercase().as_str(), "md" | "markdown"))
        })
        .collect();
    files.sort();

    let mut out = Vec::new();
    for path in files {
        let Ok(content) = fs::read_to_string(&path) else {
            continue;
        };
        let stem = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Template")
            .to_string();
        let key = stem.to_ascii_lowercase();
        if !seen_names.insert(key) {
            continue;
        }
        out.push(DocumentTemplate {
            id: format!("{source}:{}", path.file_name().and_then(|n| n.to_str()).unwrap_or(&stem)),
            name: stem,
            source: source.to_string(),
            path: Some(path.to_string_lossy().into_owned()),
            content,
        });
    }
    out
}

fn builtin_templates(seen_names: &HashSet<String>) -> Vec<DocumentTemplate> {
    let starters = [
        (
            "builtin:meeting-notes",
            "Meeting Notes",
            "---\ntitle: {{title}}\ndate: {{date}}\ntags: [meeting]\n---\n\n# {{title}}\n\n- **Date**: {{datetime}}\n- **Attendees**: \n\n## Agenda\n\n1. {{cursor}}\n\n## Action Items\n\n- [ ] \n",
        ),
        (
            "builtin:technical-spec",
            "Technical Spec",
            "---\ntitle: {{title}}\ndate: {{date}}\ntags: [spec, design]\n---\n\n# {{title}}\n\n> [!NOTE]\n> Summary of goals and scope.\n\n## 1. Context\n\n{{cursor}}\n\n## 2. Architecture\n\n```mermaid\nflowchart LR\n  Client --> Service\n```\n\n## 3. Trade-offs & Risks\n\n| Option | Pros | Cons |\n| --- | --- | --- |\n| A | | |\n",
        ),
        (
            "builtin:daily-note",
            "Daily Note",
            "---\ntitle: {{date}} Daily Note\ndate: {{date}}\ntags: [daily]\n---\n\n# {{date}}\n\n## Top Priorities\n\n- [ ] {{cursor}}\n\n## Notes\n\n",
        ),
    ];

    starters
        .into_iter()
        .filter(|(_, name, _)| !seen_names.contains(&name.to_ascii_lowercase()))
        .map(|(id, name, content)| DocumentTemplate {
            id: id.to_string(),
            name: name.to_string(),
            source: "Built-in".to_string(),
            path: None,
            content: content.to_string(),
        })
        .collect()
}

pub fn list_templates(workspace_folder: Option<&str>) -> Vec<DocumentTemplate> {
    let mut seen = HashSet::new();
    let mut templates = Vec::new();

    if let Some(ws) = workspace_folder.filter(|w| !w.trim().is_empty()) {
        let ws_dir = Path::new(ws).join(".supermark").join("templates");
        templates.extend(load_templates_from_dir(&ws_dir, "Workspace", &mut seen));
    }

    let user_dir = user_templates_dir();
    templates.extend(load_templates_from_dir(&user_dir, "User", &mut seen));
    templates.extend(builtin_templates(&seen));
    templates
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_workspace_templates_and_falls_back_to_builtins() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let ws_tpl = tmp.path().join(".supermark").join("templates");
        fs::create_dir_all(&ws_tpl).expect("mkdir");
        fs::write(ws_tpl.join("RFC.md"), "# {{title}}\n\n{{date}}\n").expect("write");

        let list = list_templates(Some(&tmp.path().to_string_lossy()));
        assert!(list.iter().any(|t| t.name == "RFC" && t.source == "Workspace"));
        assert!(list.iter().any(|t| t.name == "Meeting Notes" && t.source == "Built-in"));
    }
}
