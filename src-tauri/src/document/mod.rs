pub mod textbundle;
pub mod versions;
pub mod watcher;

use crate::bridge::secret_storage::SecretStorageManager;
use crate::extensions::ExtensionManager;
use chardetng::EncodingDetector;
use encoding_rs::{Encoding, UTF_16BE, UTF_16LE, UTF_8};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use textbundle::{
    is_textbundle_path, is_textpack_path, read_textbundle, read_textpack, write_textbundle,
    write_textpack,
};
use versions::VersionManager;

/// Extensions for Markdown and TextBundle/TextPack documents (`"md"` is listed first so Windows
/// Save dialogs keep `"md"` as the default extension).
pub const MARKDOWN_OPEN_EXTENSIONS: &[&str] = &[
    "md", "markdown", "mdown", "mkd", "mkdn", "textpack", "textbundle",
];

/// Plain-text, configuration, and source-code extensions supported alongside Markdown.
pub const SOURCE_AND_TEXT_EXTENSIONS: &[&str] = &[
    "txt", "text", "log", "csv", "tsv",
    "rs", "c", "h", "cpp", "cc", "cxx", "hpp", "hh", "hxx", "ino",
    "py", "pyw", "pyi", "py3", "gyp",
    "js", "jsx", "mjs", "cjs", "ts", "tsx", "mts", "cts",
    "json", "jsonc", "json5", "geojson",
    "yaml", "yml", "toml", "ini", "cfg", "conf", "properties", "env",
    "html", "htm", "xhtml", "xml", "svg", "css", "scss", "less", "sass",
    "sh", "bash", "zsh", "ksh", "fish", "ps1", "psm1",
    "go", "java", "kt", "kts", "cs", "swift", "dart", "rb", "php",
    "sql", "lua", "pl", "pm", "r", "hs", "scala", "sc", "m", "mm",
    "cmake", "proto", "diff", "patch", "tex", "v", "sv", "vhd", "vhdl",
    "clj", "cljs", "edn", "lisp", "el", "rkt", "ml", "fs", "erl", "elm", "jl", "d",
    "f90", "f95", "pas", "tcl",
];

/// Every extension accepted as an editable text document (Markdown first, then source/text).
pub const ALL_SUPPORTED_TEXT_EXTENSIONS: &[&str] = &[
    "md", "markdown", "mdown", "mkd", "mkdn", "textpack", "textbundle",
    "txt", "text", "log", "csv", "tsv",
    "rs", "c", "h", "cpp", "cc", "cxx", "hpp", "hh", "hxx", "ino",
    "py", "pyw", "pyi", "py3", "gyp",
    "js", "jsx", "mjs", "cjs", "ts", "tsx", "mts", "cts",
    "json", "jsonc", "json5", "geojson",
    "yaml", "yml", "toml", "ini", "cfg", "conf", "properties", "env",
    "html", "htm", "xhtml", "xml", "svg", "css", "scss", "less", "sass",
    "sh", "bash", "zsh", "ksh", "fish", "ps1", "psm1",
    "go", "java", "kt", "kts", "cs", "swift", "dart", "rb", "php",
    "sql", "lua", "pl", "pm", "r", "hs", "scala", "sc", "m", "mm",
    "cmake", "proto", "diff", "patch", "tex", "v", "sv", "vhd", "vhdl",
    "clj", "cljs", "edn", "lisp", "el", "rkt", "ml", "fs", "erl", "elm", "jl", "d",
    "f90", "f95", "pas", "tcl",
];

/// Image file extensions supported by SuperMark's read-only Image Viewer tab.
pub const IMAGE_FILE_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico", "avif", "tif", "tiff",
];

/// Extensionless or dotfile basenames accepted as editable text documents.
pub const SUPPORTED_BASENAMES: &[&str] = &[
    "dockerfile", "containerfile", "makefile", "cmakelists.txt",
    "cargo.lock", "gemfile", "rakefile", "podfile",
    "license", "readme", "changelog", "notice", "authors",
    ".gitignore", ".gitattributes", ".editorconfig", ".env",
    ".bashrc", ".zshrc", ".bash_profile", ".profile",
];

/// True when `path` is a normal directory (not a `.textbundle` document package) that should be
/// opened in SuperMark's Explorer sidebar rather than loaded as a single file.
pub fn is_openable_folder_path(path: &Path) -> bool {
    path.is_dir() && !is_textbundle_path(path)
}

/// True when `path` is a Markdown, TextBundle/TextPack, plain-text, or source-code file that
/// SuperMark can safely load as a document.
pub fn is_supported_document_path(path: &Path) -> bool {
    if is_textbundle_path(path) || is_textpack_path(path) {
        return true;
    }
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        if ALL_SUPPORTED_TEXT_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()) {
            return true;
        }
    }
    if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
        return SUPPORTED_BASENAMES.contains(&name.to_ascii_lowercase().as_str());
    }
    false
}

/// True when `path` is a viewable raster or SVG image file handled by SuperMark's Image Viewer.
pub fn is_image_file_path(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    IMAGE_FILE_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str())
}

fn is_likely_binary_bytes(bytes: &[u8]) -> bool {
    !bytes.starts_with(&[0xFF, 0xFE]) && !bytes.starts_with(&[0xFE, 0xFF]) && bytes.contains(&0)
}

/// Resolves the extension filter groups shared by sync and async file dialogs.
fn document_file_filters(include_textbundle: bool) -> (Vec<&'static str>, Vec<&'static str>) {
    let all_exts: Vec<&'static str> = ALL_SUPPORTED_TEXT_EXTENSIONS
        .iter()
        .copied()
        .filter(|ext| include_textbundle || *ext != "textbundle")
        .collect();
    let md_exts: Vec<&'static str> = MARKDOWN_OPEN_EXTENSIONS
        .iter()
        .copied()
        .filter(|ext| include_textbundle || *ext != "textbundle")
        .collect();
    (all_exts, md_exts)
}

/// Attaches the shared Open/Save file-type filters (Markdown, Text & Source Code).
pub fn add_document_file_filters(dialog: rfd::FileDialog, include_textbundle: bool) -> rfd::FileDialog {
    let (all_exts, md_exts) = document_file_filters(include_textbundle);
    let dialog = dialog
        .add_filter("Markdown, Text & Code", &all_exts)
        .add_filter("Markdown & TextPack", &md_exts)
        .add_filter("Text & Source Code", SOURCE_AND_TEXT_EXTENSIONS);
    #[cfg(target_os = "windows")]
    let dialog = dialog.add_filter("All Files", &["*"]);
    dialog
}

/// Attaches Open dialog filters including Markdown, Text & Source Code, and Images.
pub fn add_open_file_filters(dialog: rfd::FileDialog, include_textbundle: bool) -> rfd::FileDialog {
    let (mut combined_exts, md_exts) = document_file_filters(include_textbundle);
    combined_exts.extend_from_slice(IMAGE_FILE_EXTENSIONS);
    let dialog = dialog
        .add_filter("Documents & Images", &combined_exts)
        .add_filter("Images", IMAGE_FILE_EXTENSIONS)
        .add_filter("Markdown & TextPack", &md_exts)
        .add_filter("Text & Source Code", SOURCE_AND_TEXT_EXTENSIONS);
    #[cfg(target_os = "windows")]
    let dialog = dialog.add_filter("All Files", &["*"]);
    dialog
}

/// Attaches Open dialog filters to an async `rfd::AsyncFileDialog`, including Images.
pub fn add_open_file_filters_async(
    dialog: rfd::AsyncFileDialog,
    include_textbundle: bool,
) -> rfd::AsyncFileDialog {
    let (mut combined_exts, md_exts) = document_file_filters(include_textbundle);
    combined_exts.extend_from_slice(IMAGE_FILE_EXTENSIONS);
    let dialog = dialog
        .add_filter("Documents & Images", &combined_exts)
        .add_filter("Images", IMAGE_FILE_EXTENSIONS)
        .add_filter("Markdown & TextPack", &md_exts)
        .add_filter("Text & Source Code", SOURCE_AND_TEXT_EXTENSIONS);
    #[cfg(target_os = "windows")]
    let dialog = dialog.add_filter("All Files", &["*"]);
    dialog
}

/// Attaches the shared Open/Save file-type filters to an async `rfd::AsyncFileDialog`.
pub fn add_document_file_filters_async(dialog: rfd::AsyncFileDialog, include_textbundle: bool) -> rfd::AsyncFileDialog {
    let (all_exts, md_exts) = document_file_filters(include_textbundle);
    let dialog = dialog
        .add_filter("Markdown, Text & Code", &all_exts)
        .add_filter("Markdown & TextPack", &md_exts)
        .add_filter("Text & Source Code", SOURCE_AND_TEXT_EXTENSIONS);
    #[cfg(target_os = "windows")]
    let dialog = dialog.add_filter("All Files", &["*"]);
    dialog
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum LineEndings {
    #[serde(rename = "\n")]
    LF,
    #[serde(rename = "\r\n")]
    CRLF,
    #[serde(rename = "\r")]
    CR,
}

impl LineEndings {
    pub fn detect(text: &str) -> Self {
        if text.contains("\r\n") {
            Self::CRLF
        } else if text.contains('\r') {
            Self::CR
        } else {
            Self::LF
        }
    }

    pub fn apply(self, text: &str) -> String {
        let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
        match self {
            Self::LF => normalized,
            Self::CRLF => normalized.replace('\n', "\r\n"),
            Self::CR => normalized.replace('\n', "\r"),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub enum BomKind {
    None,
    Utf8,
    Utf16Le,
    Utf16Be,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupMetadata {
    pub window_label: String,
    pub original_path: Option<PathBuf>,
    pub timestamp_secs: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SavedTabEntry {
    pub tab_id: String,
    pub path: Option<PathBuf>,
    #[serde(default)]
    pub pinned: bool,
}

/// One window of the previous session (`last-session.json`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LastSessionEntry {
    pub label: String,
    pub path: Option<PathBuf>,
    #[serde(default)]
    pub tabs: Vec<SavedTabEntry>,
    #[serde(default)]
    pub active_tab_id: Option<String>,
}

/// A document to reopen at startup: the file to load and/or unsaved text from a backup.
#[derive(Debug, Clone, PartialEq)]
pub struct RestoreItem {
    pub previous_label: String,
    pub path: Option<PathBuf>,
    pub backup_text: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentSession {
    pub window_label: String,
    pub file_path: Option<PathBuf>,
    pub bom: BomKind,
    pub encoding_name: String,
    pub line_endings: LineEndings,
    pub is_dirty: bool,
    pub content_cache: String,
    pub last_modified_secs: Option<u64>,
    /// Unsaved text recovered from a backup. It is applied as an edit on top of
    /// `content_cache` once the editor has loaded, so the document shows as modified and the
    /// user can undo back to the file on disk.
    #[serde(default)]
    pub pending_restore_text: Option<String>,
}

impl DocumentSession {
    pub fn new(window_label: impl Into<String>) -> Self {
        Self {
            window_label: window_label.into(),
            file_path: None,
            bom: BomKind::None,
            encoding_name: "UTF-8".to_string(),
            line_endings: LineEndings::CRLF,
            is_dirty: false,
            content_cache: String::new(),
            last_modified_secs: None,
            pending_restore_text: None,
        }
    }

    pub fn display_encoding(&self) -> String {
        if self.bom == BomKind::None {
            self.encoding_name.clone()
        } else {
            format!("{} with BOM", self.encoding_name)
        }
    }

    pub fn line_ending_label(&self) -> &'static str {
        match self.line_endings {
            LineEndings::CRLF => "CRLF",
            LineEndings::LF => "LF",
            LineEndings::CR => "CR",
        }
    }

    pub fn display_title(&self) -> String {
        let file_name = self
            .file_path
            .as_ref()
            .and_then(|p| p.file_name())
            .and_then(|n| n.to_str())
            .unwrap_or("Untitled");

        if self.is_dirty {
            format!("● {file_name} — SuperMark-Edit")
        } else {
            format!("{file_name} — SuperMark-Edit")
        }
    }

    /// Loads an initial file into the session, accepting either editable text documents or
    /// read-only image files (images populate metadata cleanly without reading binary bytes).
    pub fn load_initial_path(&mut self, path: impl AsRef<Path>) -> Result<(), String> {
        let path_ref = path.as_ref();
        if is_image_file_path(path_ref) {
            if !path_ref.is_file() {
                return Err(format!("Image file not found: {}", path_ref.display()));
            }
            self.file_path = Some(path_ref.to_path_buf());
            self.bom = BomKind::None;
            self.encoding_name = "IMG".to_string();
            self.is_dirty = false;
            self.content_cache.clear();
            self.last_modified_secs = file_mtime_secs(path_ref);
            return Ok(());
        }
        self.load_from_path(path_ref).map(|_| ())
    }

    pub fn load_from_path(&mut self, path: impl AsRef<Path>) -> Result<String, String> {
        let path_ref = path.as_ref();

        if !is_supported_document_path(path_ref) {
            return Err(format!("Unsupported file type: {}", path_ref.display()));
        }

        if is_textbundle_path(path_ref) {
            let raw_text = read_textbundle(path_ref)?;
            let line_endings = LineEndings::detect(&raw_text);
            let normalized = raw_text.replace("\r\n", "\n").replace('\r', "\n");
            self.file_path = Some(path_ref.to_path_buf());
            self.bom = BomKind::None;
            self.encoding_name = "UTF-8".to_string();
            self.line_endings = line_endings;
            self.is_dirty = false;
            self.content_cache = normalized.clone();
            self.last_modified_secs = file_mtime_secs(path_ref);
            return Ok(normalized);
        }

        if is_textpack_path(path_ref) {
            let raw_text = read_textpack(path_ref)?;
            let line_endings = LineEndings::detect(&raw_text);
            let normalized = raw_text.replace("\r\n", "\n").replace('\r', "\n");
            self.file_path = Some(path_ref.to_path_buf());
            self.bom = BomKind::None;
            self.encoding_name = "UTF-8".to_string();
            self.line_endings = line_endings;
            self.is_dirty = false;
            self.content_cache = normalized.clone();
            self.last_modified_secs = file_mtime_secs(path_ref);
            return Ok(normalized);
        }

        let bytes = fs::read(path_ref).map_err(|e| e.to_string())?;
        if is_likely_binary_bytes(&bytes) {
            return Err(format!("Cannot open binary file: {}", path_ref.display()));
        }
        let (bom, encoding, raw_text) = decode_bytes(&bytes);

        let line_endings = LineEndings::detect(&raw_text);
        let normalized_text = raw_text.replace("\r\n", "\n").replace('\r', "\n");

        self.file_path = Some(path_ref.to_path_buf());
        self.bom = bom;
        self.encoding_name = encoding.name().to_string();
        self.line_endings = line_endings;
        self.is_dirty = false;
        self.content_cache = normalized_text.clone();
        self.last_modified_secs = file_mtime_secs(path_ref);

        Ok(normalized_text)
    }

    pub fn load_from_path_with_encoding(
        &mut self,
        path: impl AsRef<Path>,
        encoding_label: &str,
    ) -> Result<String, String> {
        let path_ref = path.as_ref();
        if !is_supported_document_path(path_ref) {
            return Err(format!("Unsupported file type: {}", path_ref.display()));
        }
        if is_textbundle_path(path_ref) || is_textpack_path(path_ref) {
            return self.load_from_path(path_ref);
        }

        let bytes = fs::read(path_ref).map_err(|e| e.to_string())?;
        if is_likely_binary_bytes(&bytes) {
            return Err(format!("Cannot open binary file: {}", path_ref.display()));
        }
        let upper = encoding_label.trim().to_ascii_uppercase();
        let (bom, encoding_name, raw_text) = match upper.as_str() {
            "UTF-8-BOM" => {
                let slice = if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
                    &bytes[3..]
                } else {
                    &bytes[..]
                };
                let (cow, _, _) = UTF_8.decode(slice);
                (BomKind::Utf8, "UTF-8".to_string(), cow.into_owned())
            }
            "UTF-16LE" => {
                let slice = if bytes.starts_with(&[0xFF, 0xFE]) {
                    &bytes[2..]
                } else {
                    &bytes[..]
                };
                let (cow, _, _) = UTF_16LE.decode(slice);
                (BomKind::Utf16Le, "UTF-16LE".to_string(), cow.into_owned())
            }
            "UTF-16BE" => {
                let slice = if bytes.starts_with(&[0xFE, 0xFF]) {
                    &bytes[2..]
                } else {
                    &bytes[..]
                };
                let (cow, _, _) = UTF_16BE.decode(slice);
                (BomKind::Utf16Be, "UTF-16BE".to_string(), cow.into_owned())
            }
            _ => {
                let slice = if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
                    &bytes[3..]
                } else {
                    &bytes[..]
                };
                let enc = Encoding::for_label(encoding_label.trim().as_bytes()).unwrap_or(UTF_8);
                let (cow, _, _) = enc.decode(slice);
                (BomKind::None, enc.name().to_string(), cow.into_owned())
            }
        };

        let line_endings = LineEndings::detect(&raw_text);
        let normalized_text = raw_text.replace("\r\n", "\n").replace('\r', "\n");

        self.file_path = Some(path_ref.to_path_buf());
        self.bom = bom;
        self.encoding_name = encoding_name;
        self.line_endings = line_endings;
        self.is_dirty = false;
        self.content_cache = normalized_text.clone();
        self.last_modified_secs = file_mtime_secs(path_ref);

        Ok(normalized_text)
    }

    pub fn save_to_disk(&mut self, editor_text: &str) -> Result<PathBuf, String> {
        let target_path = self
            .file_path
            .clone()
            .ok_or_else(|| "No file path associated with document session".to_string())?;

        self.save_as(&target_path, editor_text)?;
        Ok(target_path)
    }

    pub fn save_as(&mut self, path: impl AsRef<Path>, editor_text: &str) -> Result<(), String> {
        let target_path = path.as_ref();
        let formatted = self.line_endings.apply(editor_text);

        if is_textbundle_path(target_path) {
            write_textbundle(target_path, &formatted)?;
            self.file_path = Some(target_path.to_path_buf());
            self.is_dirty = false;
            self.content_cache = editor_text.replace("\r\n", "\n").replace('\r', "\n");
            self.last_modified_secs = file_mtime_secs(target_path);
            return Ok(());
        }

        if is_textpack_path(target_path) {
            write_textpack(target_path, &formatted)?;
            self.file_path = Some(target_path.to_path_buf());
            self.is_dirty = false;
            self.content_cache = editor_text.replace("\r\n", "\n").replace('\r', "\n");
            self.last_modified_secs = file_mtime_secs(target_path);
            return Ok(());
        }

        if let Some(parent) = target_path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }

        let out_bytes = encode_text(&formatted, &self.encoding_name, &self.bom);

        let temp_path = target_path.with_extension("markedit.tmp");
        fs::write(&temp_path, &out_bytes).map_err(|e| e.to_string())?;
        fs::rename(&temp_path, target_path).map_err(|e| e.to_string())?;

        self.file_path = Some(target_path.to_path_buf());
        self.is_dirty = false;
        self.content_cache = editor_text.replace("\r\n", "\n").replace('\r', "\n");
        self.last_modified_secs = file_mtime_secs(target_path);
        Ok(())
    }
}

pub(crate) fn decode_bytes(bytes: &[u8]) -> (BomKind, &'static Encoding, String) {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        let (cow, _, _) = UTF_8.decode(&bytes[3..]);
        return (BomKind::Utf8, UTF_8, cow.into_owned());
    }
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let (cow, _, _) = UTF_16LE.decode(&bytes[2..]);
        return (BomKind::Utf16Le, UTF_16LE, cow.into_owned());
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let (cow, _, _) = UTF_16BE.decode(&bytes[2..]);
        return (BomKind::Utf16Be, UTF_16BE, cow.into_owned());
    }
    if let Ok(valid_utf8) = std::str::from_utf8(bytes) {
        return (BomKind::None, UTF_8, valid_utf8.to_string());
    }

    let mut detector = EncodingDetector::new();
    detector.feed(bytes, true);
    let encoding = detector.guess(None, true);
    let (cow, _, _) = encoding.decode(bytes);
    (BomKind::None, encoding, cow.into_owned())
}

fn encode_text(text: &str, encoding_name: &str, bom: &BomKind) -> Vec<u8> {
    let mut out = Vec::new();
    match bom {
        BomKind::Utf8 => {
            out.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
            out.extend_from_slice(text.as_bytes());
            return out;
        }
        BomKind::Utf16Le => {
            out.extend_from_slice(&[0xFF, 0xFE]);
            for u in text.encode_utf16() {
                out.extend_from_slice(&u.to_le_bytes());
            }
            return out;
        }
        BomKind::Utf16Be => {
            out.extend_from_slice(&[0xFE, 0xFF]);
            for u in text.encode_utf16() {
                out.extend_from_slice(&u.to_be_bytes());
            }
            return out;
        }
        BomKind::None => {}
    }

    let encoding = Encoding::for_label(encoding_name.as_bytes()).unwrap_or(UTF_8);
    if encoding == UTF_16LE {
        for u in text.encode_utf16() {
            out.extend_from_slice(&u.to_le_bytes());
        }
        return out;
    }
    if encoding == UTF_16BE {
        for u in text.encode_utf16() {
            out.extend_from_slice(&u.to_be_bytes());
        }
        return out;
    }

    let (cow, _, _) = encoding.encode(text);
    out.extend_from_slice(&cow);
    out
}

fn file_mtime_secs(path: &Path) -> Option<u64> {
    fs::metadata(path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExporterMenuSpec {
    pub id: String,
    pub name: String,
    pub extension: String,
    #[serde(default)]
    pub filter_name: Option<String>,
}

pub struct DocumentManager {
    sessions: Mutex<HashMap<String, DocumentSession>>,
    window_tabs: Mutex<HashMap<String, (Vec<SavedTabEntry>, Option<String>)>>,
    recent_files: Mutex<Vec<PathBuf>>,
    /// Files handed over by macOS via `RunEvent::Opened` before the main window
    /// (see `setup`); they are opened into it instead of creating a second window.
    pending_opens: Mutex<Vec<PathBuf>>,
    pending_open_folders: Mutex<Vec<PathBuf>>,
    loaded_windows: Mutex<HashSet<String>>,
    user_menu_items: Mutex<Vec<crate::bridge::generated::MenuItem>>,
    exporter_menu_items: Mutex<Vec<ExporterMenuSpec>>,
    app_data_dir: PathBuf,
    versions: VersionManager,
    extensions: ExtensionManager,
    secrets: SecretStorageManager,
}

impl Default for DocumentManager {
    fn default() -> Self {
        Self::new()
    }
}

impl DocumentManager {
    pub fn new() -> Self {
        let base = dirs::config_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("SuperMark-Edit");
        Self::with_data_dir(base)
    }

    pub fn with_data_dir(app_data_dir: PathBuf) -> Self {
        let mut map = HashMap::new();
        map.insert("main".to_string(), DocumentSession::new("main"));

        let recent_path = app_data_dir.join("recent.json");
        let recent_loaded: Vec<PathBuf> = fs::read_to_string(&recent_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<Vec<String>>(&raw).ok())
            .map(|list| list.into_iter().map(PathBuf::from).collect())
            .unwrap_or_default();

        let versions = VersionManager::new(&app_data_dir);
        let extensions = ExtensionManager::new(&app_data_dir);
        let secrets = SecretStorageManager::new(&app_data_dir);

        Self {
            sessions: Mutex::new(map),
            window_tabs: Mutex::new(HashMap::new()),
            recent_files: Mutex::new(recent_loaded),
            user_menu_items: Mutex::new(Vec::new()),
            exporter_menu_items: Mutex::new(Vec::new()),
            app_data_dir,
            versions,
            extensions,
            secrets,
            pending_opens: Mutex::new(Vec::new()),
            pending_open_folders: Mutex::new(Vec::new()),
            loaded_windows: Mutex::new(HashSet::new()),
        }
    }

    pub fn set_user_menu_items(&self, items: Vec<crate::bridge::generated::MenuItem>) {
        if let Ok(mut guard) = self.user_menu_items.lock() {
            *guard = items;
        }
    }

    pub fn user_menu_items(&self) -> Vec<crate::bridge::generated::MenuItem> {
        self.user_menu_items
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default()
    }

    pub fn set_exporter_menu_items(&self, items: Vec<ExporterMenuSpec>) -> bool {
        if let Ok(mut guard) = self.exporter_menu_items.lock() {
            if *guard == items {
                return false;
            }
            *guard = items;
            return true;
        }
        false
    }

    pub fn exporter_menu_items(&self) -> Vec<ExporterMenuSpec> {
        self.exporter_menu_items
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default()
    }

    pub fn versions(&self) -> &VersionManager {
        &self.versions
    }

    /// Restores a saved version of `path` through `DocumentSession::save_as`, so the file keeps
    /// its encoding, BOM and line endings, and `.textbundle`/`.textpack` containers keep their
    /// assets (a raw write would replace a `.textpack` zip with plain Markdown).
    ///
    /// When `path` is the window's own document, that session is updated (and marked clean);
    /// otherwise a temporary session loads the file first to learn its format.
    pub fn restore_version(&self, label: &str, path: &Path, version_id: &str) -> Result<String, String> {
        let content = self
            .versions
            .get_version_content(path, version_id)
            .ok_or_else(|| format!("Version '{version_id}' not found"))?;

        let is_current = self.with_session(label, |s| s.file_path.as_deref() == Some(path));
        if is_current {
            self.with_session(label, |s| s.save_as(path, &content))?;
        } else {
            let mut session = DocumentSession::new("version-restore");
            if path.exists() {
                session.load_from_path(path)?;
            }
            session.save_as(path, &content)?;
        }

        Ok(content.replace("\r\n", "\n").replace('\r', "\n"))
    }

    pub fn extensions(&self) -> &ExtensionManager {
        &self.extensions
    }

    pub fn secrets(&self) -> &SecretStorageManager {
        &self.secrets
    }

    pub fn with_session<F, R>(&self, label: &str, f: F) -> R
    where
        F: FnOnce(&mut DocumentSession) -> R,
    {
        let mut guard = self.sessions.lock().expect("DocumentManager lock");
        let session = guard
            .entry(label.to_string())
            .or_insert_with(|| DocumentSession::new(label));
        f(session)
    }

    /// Windows (labels) whose document is `path`, compared after resolving `.`/`..`, links and,
    /// on Windows, letter case.
    pub fn windows_for_path(&self, path: &Path) -> Vec<String> {
        let wanted = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
        let guard = self.sessions.lock().expect("DocumentManager lock");
        guard
            .iter()
            .filter(|(_, session)| {
                session.file_path.as_ref().is_some_and(|open| {
                    let open = std::fs::canonicalize(open).unwrap_or_else(|_| open.clone());
                    if cfg!(windows) {
                        open.to_string_lossy().to_lowercase() == wanted.to_string_lossy().to_lowercase()
                    } else {
                        open == wanted
                    }
                })
            })
            .map(|(label, _)| label.clone())
            .collect()
    }

    /// Whether any open document has unsaved changes.
    pub fn has_unsaved_changes(&self) -> bool {
        let guard = self.sessions.lock().expect("DocumentManager lock");
        guard.values().any(|session| session.is_dirty)
    }

    pub fn next_window_label(&self) -> String {
        let guard = self.sessions.lock().expect("DocumentManager lock");
        for idx in 2..=1000 {
            let candidate = format!("doc-{idx}");
            if !guard.contains_key(&candidate) {
                return candidate;
            }
        }
        "doc-extra".to_string()
    }

    /// Queue a document the OS handed over via `RunEvent::Opened` before the main
    /// window exists; `setup` opens them into it instead of creating a second window.
    pub fn push_pending_open(&self, path: PathBuf) {
        if let Ok(mut guard) = self.pending_opens.lock() {
            if !guard.contains(&path) {
                guard.push(path);
            }
        }
    }

    pub fn take_pending_opens(&self) -> Vec<PathBuf> {
        self.pending_opens
            .lock()
            .map(|mut guard| std::mem::take(&mut *guard))
            .unwrap_or_default()
    }

    /// Takes a single pending open (if any) without draining the whole queue.
    pub fn take_one_pending_open(&self) -> Option<PathBuf> {
        self.pending_opens
            .lock()
            .ok()
            .and_then(|mut guard| {
                if guard.is_empty() {
                    None
                } else {
                    Some(guard.remove(0))
                }
            })
    }

    /// Queues a folder handed over from Finder, Explorer, or CLI before the window frontend is
    /// mounted so `notifyWindowDidLoad` opens it in the sidebar once ready.
    pub fn push_pending_open_folder(&self, path: PathBuf) {
        if let Ok(mut guard) = self.pending_open_folders.lock() {
            if !guard.contains(&path) {
                guard.push(path);
            }
        }
    }

    /// Takes a single pending folder open (if any) without draining the queue.
    pub fn take_one_pending_open_folder(&self) -> Option<PathBuf> {
        self.pending_open_folders
            .lock()
            .ok()
            .and_then(|mut guard| {
                if guard.is_empty() {
                    None
                } else {
                    Some(guard.remove(0))
                }
            })
    }

    pub fn mark_window_loaded(&self, label: &str) {
        if let Ok(mut guard) = self.loaded_windows.lock() {
            guard.insert(label.to_string());
        }
    }

    pub fn unmark_window_loaded(&self, label: &str) {
        if let Ok(mut guard) = self.loaded_windows.lock() {
            guard.remove(label);
        }
    }

    pub fn is_window_loaded(&self, label: &str) -> bool {
        self.loaded_windows
            .lock()
            .map(|guard| guard.contains(label))
            .unwrap_or(false)
    }

    pub fn push_recent(&self, path: PathBuf) {
        let mut recent = self.recent_files.lock().expect("recent_files lock");
        recent.retain(|p| p != &path);
        recent.insert(0, path);
        recent.truncate(15);

        let _ = fs::create_dir_all(&self.app_data_dir);
        let serialized: Vec<String> = recent
            .iter()
            .map(|p| p.to_string_lossy().into_owned())
            .collect();
        if let Ok(json_str) = serde_json::to_string_pretty(&serialized) {
            let _ = fs::write(self.app_data_dir.join("recent.json"), json_str);
        }
    }

    pub fn clear_recents(&self) {
        let mut recent = self.recent_files.lock().expect("recent_files lock");
        recent.clear();
        let _ = fs::write(self.app_data_dir.join("recent.json"), "[]");
    }

    pub fn recent_paths_strings(&self) -> Vec<String> {
        let recent = self.recent_files.lock().expect("recent_files lock");
        recent
            .iter()
            .map(|p| p.to_string_lossy().into_owned())
            .collect()
    }

    pub fn backups_dir(&self) -> PathBuf {
        self.app_data_dir.join("Backups")
    }

    pub fn save_backup_snapshot(&self, label: &str, text: &str) -> Result<PathBuf, String> {
        let dir = self.backups_dir();
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;

        let md_path = dir.join(format!("{label}.md"));
        let meta_path = dir.join(format!("{label}.json"));

        let original_path = self.with_session(label, |s| s.file_path.clone());
        let now_secs = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);

        let meta = BackupMetadata {
            window_label: label.to_string(),
            original_path,
            timestamp_secs: now_secs,
        };

        fs::write(&md_path, text.as_bytes()).map_err(|e| e.to_string())?;
        let meta_json = serde_json::to_string_pretty(&meta).map_err(|e| e.to_string())?;
        fs::write(&meta_path, meta_json).map_err(|e| e.to_string())?;
        Ok(md_path)
    }

    pub fn load_backup_snapshot(&self, label: &str) -> Option<(BackupMetadata, String)> {
        let dir = self.backups_dir();
        let md_path = dir.join(format!("{label}.md"));
        let meta_path = dir.join(format!("{label}.json"));

        let text = fs::read_to_string(&md_path).ok()?;
        let meta_raw = fs::read_to_string(&meta_path).ok()?;
        let meta = serde_json::from_str::<BackupMetadata>(&meta_raw).ok()?;
        Some((meta, text))
    }

    pub fn clear_backup_snapshot(&self, label: &str) {
        let dir = self.backups_dir();
        let _ = fs::remove_file(dir.join(format!("{label}.md")));
        let _ = fs::remove_file(dir.join(format!("{label}.json")));
    }

    pub fn set_window_tabs(
        &self,
        label: &str,
        tabs: Vec<SavedTabEntry>,
        active_tab_id: Option<String>,
    ) {
        if let Ok(mut guard) = self.window_tabs.lock() {
            guard.insert(label.to_string(), (tabs, active_tab_id));
        }
    }

    pub fn get_window_tabs(&self, label: &str) -> Option<(Vec<SavedTabEntry>, Option<String>)> {
        self.window_tabs
            .lock()
            .ok()
            .and_then(|guard| guard.get(label).cloned())
    }

    pub fn restored_tabs_for_label(&self, label: &str) -> Option<(Vec<SavedTabEntry>, Option<String>)> {
        self.read_last_session()
            .into_iter()
            .find(|entry| entry.label == label && !entry.tabs.is_empty())
            .map(|entry| (entry.tabs, entry.active_tab_id))
    }

    pub fn sync_tab_into_session(
        &self,
        label: &str,
        file_path: Option<PathBuf>,
        is_dirty: bool,
        encoding_name: Option<String>,
        line_endings: Option<&str>,
        content_cache: Option<String>,
    ) -> (String, String, &'static str) {
        self.with_session(label, |s| {
            let path_changed = s.file_path != file_path;
            s.file_path = file_path;
            s.is_dirty = is_dirty;
            if let Some(enc) = encoding_name {
                s.encoding_name = enc;
            }
            if let Some(le) = line_endings {
                s.line_endings = match le {
                    "LF" => LineEndings::LF,
                    "CR" => LineEndings::CR,
                    _ => LineEndings::CRLF,
                };
            }
            if path_changed {
                s.last_modified_secs = s.file_path.as_deref().and_then(file_mtime_secs);
            }
            if let Some(content) = content_cache {
                s.content_cache = content;
            }
            (s.display_title(), s.display_encoding(), s.line_ending_label())
        })
    }

    pub fn last_session_path(&self) -> PathBuf {
        self.app_data_dir.join("last-session.json")
    }

    /// Records the documents shown in `labels` (the open windows, in order) so they can be
    /// reopened with the `lastSession` startup behavior. Untitled windows are kept only while
    /// they have an unsaved backup.
    pub fn write_last_session(&self, labels: &[String]) -> Result<(), String> {
        let tabs_map = self
            .window_tabs
            .lock()
            .map(|guard| guard.clone())
            .unwrap_or_default();

        let entries: Vec<LastSessionEntry> = labels
            .iter()
            .filter_map(|label| {
                let path = self.with_session(label, |s| s.file_path.clone());
                let has_backup = self.backups_dir().join(format!("{label}.md")).exists();
                let (tabs, active_tab_id) = tabs_map.get(label).cloned().unwrap_or_default();
                let persisted_tabs: Vec<SavedTabEntry> = tabs
                    .into_iter()
                    .filter(|tab| tab.path.as_ref().is_some_and(|p| p.exists()))
                    .collect();
                (path.is_some() || has_backup || !persisted_tabs.is_empty()).then(|| LastSessionEntry {
                    label: label.clone(),
                    path,
                    tabs: persisted_tabs,
                    active_tab_id,
                })
            })
            .collect();

        fs::create_dir_all(&self.app_data_dir).map_err(|e| e.to_string())?;
        let json = serde_json::to_string_pretty(&entries).map_err(|e| e.to_string())?;
        let target = self.last_session_path();
        let tmp = target.with_extension("json.tmp");
        fs::write(&tmp, json).map_err(|e| e.to_string())?;
        fs::rename(&tmp, &target).map_err(|e| e.to_string())
    }

    pub fn read_last_session(&self) -> Vec<LastSessionEntry> {
        fs::read_to_string(self.last_session_path())
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default()
    }

    /// Works out what to reopen for the `lastSession` startup behavior: every window of the last
    /// session whose file still exists or that has an unsaved backup. Backups of windows that
    /// were not recorded (e.g. a crash before the first snapshot) are included as well.
    pub fn plan_session_restore(&self) -> Vec<RestoreItem> {
        let mut items: Vec<RestoreItem> = Vec::new();
        let mut seen = std::collections::HashSet::new();

        for entry in self.read_last_session() {
            let backup = self.load_backup_snapshot(&entry.label);
            let path = entry
                .path
                .or_else(|| backup.as_ref().and_then(|(meta, _)| meta.original_path.clone()))
                .filter(|p| p.exists());
            let backup_text = backup.map(|(_, text)| text);
            if path.is_none() && backup_text.is_none() {
                continue;
            }
            seen.insert(entry.label.clone());
            items.push(RestoreItem { previous_label: entry.label, path, backup_text });
        }

        let mut orphan_labels = self.list_backup_labels();
        orphan_labels.sort();
        for label in orphan_labels {
            if seen.contains(&label) {
                continue;
            }
            if let Some((meta, text)) = self.load_backup_snapshot(&label) {
                items.push(RestoreItem {
                    previous_label: label,
                    path: meta.original_path.filter(|p| p.exists()),
                    backup_text: Some(text),
                });
            }
        }

        items
    }

    /// Unsaved work left by a crash: backups only exist while a document has unsaved changes
    /// (they are removed on save or when changes are discarded), so any found at startup were
    /// never saved.
    pub fn plan_unsaved_recovery(&self) -> Vec<RestoreItem> {
        self.plan_session_restore()
            .into_iter()
            .filter(|item| item.backup_text.is_some())
            .collect()
    }

    /// Moves the backups of `labels` out of the way (Backups/Discarded/<time>/) instead of
    /// deleting them, so declining recovery never loses text. Returns the folder.
    pub fn archive_backups(&self, labels: &[String]) -> Result<PathBuf, String> {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let target = self.backups_dir().join("Discarded").join(stamp.to_string());
        fs::create_dir_all(&target).map_err(|e| e.to_string())?;
        for label in labels {
            for extension in ["md", "json"] {
                let file = self.backups_dir().join(format!("{label}.{extension}"));
                if file.exists() {
                    fs::rename(&file, target.join(format!("{label}.{extension}"))).map_err(|e| e.to_string())?;
                }
            }
        }
        Ok(target)
    }

    /// Loads a planned item into the session of `label` (a freshly created window).
    /// The backup is moved to the new label so a later save clears the right file.
    pub fn apply_restore_item(&self, label: &str, item: &RestoreItem) -> String {
        let title = self.with_session(label, |s| {
            if let Some(path) = &item.path {
                if s.load_from_path(path).is_err() {
                    s.file_path = Some(path.clone());
                }
            }
            if let Some(text) = &item.backup_text {
                s.pending_restore_text = Some(text.clone());
                s.is_dirty = true;
            }
            s.display_title()
        });

        if let Some(text) = &item.backup_text {
            if item.previous_label != label {
                let _ = self.save_backup_snapshot(label, text);
                self.clear_backup_snapshot(&item.previous_label);
            }
        }

        if let Some(path) = &item.path {
            self.push_recent(path.clone());
        }
        title
    }

    pub fn list_backup_labels(&self) -> Vec<String> {
        let dir = self.backups_dir();
        let Ok(entries) = fs::read_dir(&dir) else {
            return Vec::new();
        };
        entries
            .filter_map(|e| e.ok())
            .filter_map(|e| {
                let p = e.path();
                if p.extension().and_then(|ext| ext.to_str()) == Some("json") {
                    p.file_stem()
                        .and_then(|s| s.to_str())
                        .map(|s| s.to_string())
                } else {
                    None
                }
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn last_session_round_trip_and_restore_plan() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = DocumentManager::with_data_dir(tmp.path().join("data"));
        let doc = tmp.path().join("a.md");
        fs::write(&doc, "saved").expect("write doc");

        mgr.with_session("main", |s| s.load_from_path(&doc)).expect("load");
        mgr.with_session("doc-2", |_| ()); // untitled, no backup → not recorded
        mgr.with_session("doc-3", |_| ()); // untitled with backup → recorded
        mgr.save_backup_snapshot("doc-3", "draft").expect("backup");
        mgr.save_backup_snapshot("main", "saved + edits").expect("backup main");

        mgr.write_last_session(&["main".into(), "doc-2".into(), "doc-3".into()])
            .expect("write session");
        let entries = mgr.read_last_session();
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].path.as_deref(), Some(doc.as_path()));

        let plan = mgr.plan_session_restore();
        assert_eq!(plan.len(), 2);
        assert_eq!(plan[0].path.as_deref(), Some(doc.as_path()));
        assert_eq!(plan[0].backup_text.as_deref(), Some("saved + edits"));
        assert_eq!(plan[1].path, None);
        assert_eq!(plan[1].backup_text.as_deref(), Some("draft"));

        // Applying to a new window label loads the file, keeps the edits pending and moves the backup.
        let fresh = DocumentManager::with_data_dir(tmp.path().join("data"));
        let title = fresh.apply_restore_item("doc-9", &plan[1]);
        assert!(title.starts_with("● Untitled"));
        assert_eq!(fresh.with_session("doc-9", |s| s.pending_restore_text.clone()).as_deref(), Some("draft"));
        assert!(fresh.load_backup_snapshot("doc-3").is_none());
        assert!(fresh.load_backup_snapshot("doc-9").is_some());

        fresh.apply_restore_item("main", &plan[0]);
        assert_eq!(fresh.with_session("main", |s| s.content_cache.clone()), "saved");

        // A file that disappeared and has no backup is skipped.
        fs::remove_file(&doc).expect("remove doc");
        fresh.clear_backup_snapshot("main");
        fresh.clear_backup_snapshot("doc-9");
        fresh.write_last_session(&["main".into()]).expect("write");
        assert!(fresh.plan_session_restore().is_empty());
    }

    #[test]
    fn restore_version_keeps_encoding_line_endings_and_textpack() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = DocumentManager::with_data_dir(tmp.path().join("data"));

        // UTF-16LE + BOM + CRLF file
        let doc = tmp.path().join("doc.md");
        let mut bytes = vec![0xFF, 0xFE];
        for unit in "# v1\r\nline\r\n".encode_utf16() {
            bytes.extend_from_slice(&unit.to_le_bytes());
        }
        fs::write(&doc, &bytes).expect("write doc");
        mgr.with_session("main", |s| s.load_from_path(&doc)).expect("load");
        let v1 = mgr.versions().record_version(&doc, "# v1\nline\n").expect("record");
        mgr.with_session("main", |s| s.save_as(&doc, "# v2\n")).expect("save v2");

        let restored = mgr.restore_version("main", &doc, &v1).expect("restore");
        assert_eq!(restored, "# v1\nline\n");
        assert_eq!(fs::read(&doc).expect("read"), bytes);
        assert!(!mgr.with_session("main", |s| s.is_dirty));

        // A .textpack keeps being a zip after restore, even when it is not the open document.
        let pack = tmp.path().join("notes.textpack");
        mgr.with_session("other", |s| s.save_as(&pack, "# pack v1")).expect("write pack");
        let p1 = mgr.versions().record_version(&pack, "# pack v2").expect("record pack");
        mgr.restore_version("main", &pack, &p1).expect("restore pack");
        assert_eq!(&fs::read(&pack).expect("read pack")[..2], b"PK");
        let mut check = DocumentSession::new("check");
        assert_eq!(check.load_from_path(&pack).expect("reload pack"), "# pack v2");
    }

    use super::*;

    #[test]
    fn unsaved_work_from_a_crash_is_offered_and_kept_when_declined() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = DocumentManager::with_data_dir(tmp.path().to_path_buf());
        // A crash left the unsaved text of an untitled window; another window had none.
        mgr.save_backup_snapshot("doc-3", "unsaved draft").expect("backup");
        let saved = tmp.path().join("saved.md");
        fs::write(&saved, "saved").unwrap();
        mgr.with_session("main", |s| s.file_path = Some(saved.clone()));
        mgr.write_last_session(&["main".to_string(), "doc-3".to_string()]).expect("session");

        let plan = mgr.plan_unsaved_recovery();
        assert_eq!(plan.len(), 1);
        assert_eq!(plan[0].previous_label, "doc-3");
        assert_eq!(plan[0].backup_text.as_deref(), Some("unsaved draft"));

        // Declined: moved aside, not deleted, and not offered again.
        let folder = mgr.archive_backups(&["doc-3".to_string()]).expect("archive");
        assert_eq!(fs::read_to_string(folder.join("doc-3.md")).unwrap(), "unsaved draft");
        assert!(mgr.plan_unsaved_recovery().is_empty());
        assert!(mgr.list_backup_labels().is_empty());
    }

    #[test]
    fn detects_and_preserves_crlf_and_utf8_bom() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let file_path = tmp.path().join("note.md");

        let mut raw = vec![0xEF, 0xBB, 0xBF];
        raw.extend_from_slice(b"# Title\r\n\r\n- [ ] Task 1\r\n");
        fs::write(&file_path, &raw).expect("write test file");

        let mut session = DocumentSession::new("main");
        let loaded = session.load_from_path(&file_path).expect("load_from_path");

        assert_eq!(session.bom, BomKind::Utf8);
        assert_eq!(session.line_endings, LineEndings::CRLF);
        assert_eq!(loaded, "# Title\n\n- [ ] Task 1\n");
        assert_eq!(session.display_title(), "note.md — SuperMark-Edit");

        session.is_dirty = true;
        assert_eq!(session.display_title(), "● note.md — SuperMark-Edit");

        session
            .save_to_disk("# Title\n\n- [x] Task 1\n")
            .expect("save_to_disk");
        assert!(!session.is_dirty);

        let saved_bytes = fs::read(&file_path).expect("read saved file");
        assert!(saved_bytes.starts_with(&[0xEF, 0xBB, 0xBF]));
        assert_eq!(&saved_bytes[3..], b"# Title\r\n\r\n- [x] Task 1\r\n");
    }

    #[test]
    fn detects_and_preserves_utf16le_bom_and_euckr() {
        let tmp = tempfile::tempdir().expect("tempdir");

        // 1. UTF-16LE with BOM
        let utf16_path = tmp.path().join("utf16.md");
        let sample = "# 한글 마크다운\r\n본문입니다.";
        let mut utf16_bytes = vec![0xFF, 0xFE];
        for u in sample.encode_utf16() {
            utf16_bytes.extend_from_slice(&u.to_le_bytes());
        }
        fs::write(&utf16_path, &utf16_bytes).expect("write utf16");

        let mut session = DocumentSession::new("main");
        let loaded = session.load_from_path(&utf16_path).expect("load utf16");
        assert_eq!(session.bom, BomKind::Utf16Le);
        assert_eq!(loaded, "# 한글 마크다운\n본문입니다.");

        session
            .save_to_disk("# 한글 마크다운\n본문입니다.")
            .expect("save utf16");
        let saved = fs::read(&utf16_path).expect("read saved utf16");
        assert_eq!(saved, utf16_bytes);

        // 2. EUC-KR encoding detection & roundtrip
        let euckr_path = tmp.path().join("euckr.md");
        let kor_text = "# 한국어 인코딩 테스트\n안녕하세요 반갑습니다. 마크다운 문서입니다.";
        let (encoded, _, _) = encoding_rs::EUC_KR.encode(kor_text);
        fs::write(&euckr_path, &encoded).expect("write euckr");

        let mut session2 = DocumentSession::new("main");
        let loaded2 = session2.load_from_path(&euckr_path).expect("load euckr");
        assert_eq!(loaded2, kor_text);
        assert_eq!(session2.encoding_name, "EUC-KR");
    }

    #[test]
    fn persists_recent_documents_and_hot_exit_backups() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = DocumentManager::with_data_dir(tmp.path().to_path_buf());

        let p1 = tmp.path().join("a.md");
        let p2 = tmp.path().join("b.md");
        mgr.push_recent(p1.clone());
        mgr.push_recent(p2.clone());
        mgr.push_recent(p1.clone()); // deduplicate and move to front

        let recents = mgr.recent_paths_strings();
        assert_eq!(recents.len(), 2);
        assert!(recents[0].ends_with("a.md"));
        assert!(recents[1].ends_with("b.md"));

        // Verify persistence across reload
        let mgr_reloaded = DocumentManager::with_data_dir(tmp.path().to_path_buf());
        assert_eq!(mgr_reloaded.recent_paths_strings(), recents);

        // Backup snapshot lifecycle
        mgr.with_session("main", |s| {
            s.file_path = Some(p1.clone());
            s.is_dirty = true;
        });
        mgr.save_backup_snapshot("main", "# Unsaved Draft")
            .expect("save backup");
        assert_eq!(mgr.list_backup_labels(), vec!["main".to_string()]);

        let (meta, text) = mgr.load_backup_snapshot("main").expect("load backup");
        assert_eq!(text, "# Unsaved Draft");
        assert_eq!(meta.original_path, Some(p1));

        mgr.clear_backup_snapshot("main");
        assert!(mgr.load_backup_snapshot("main").is_none());
    }

    #[test]
    fn loads_and_saves_textbundle_and_textpack_via_document_session() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let bundle_path = tmp.path().join("Doc.textbundle");
        let mut s1 = DocumentSession::new("main");
        s1.save_as(&bundle_path, "# Bundle Header\nLine 2")
            .expect("save textbundle");

        let mut s2 = DocumentSession::new("main");
        let loaded = s2.load_from_path(&bundle_path).expect("load textbundle");
        assert_eq!(loaded, "# Bundle Header\nLine 2");

        let pack_path = tmp.path().join("Doc.textpack");
        s2.save_as(&pack_path, "# Pack Header\nLine 2")
            .expect("save textpack");

        let mut s3 = DocumentSession::new("main");
        let loaded_pack = s3.load_from_path(&pack_path).expect("load textpack");
        assert_eq!(loaded_pack, "# Pack Header\nLine 2");
    }

    #[test]
    fn rejects_unsupported_and_binary_files_without_corrupting_session() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let md_path = tmp.path().join("note.md");
        let png_path = tmp.path().join("image.png");
        let exe_path = tmp.path().join("tool.exe");
        let nul_txt = tmp.path().join("corrupt.txt");

        fs::write(&md_path, "# Keep Me").unwrap();
        fs::write(&png_path, [0x89, 0x50, 0x4E, 0x47, 0x00]).unwrap();
        fs::write(&exe_path, b"MZ\x00\x00").unwrap();
        fs::write(&nul_txt, b"abc\x00def").unwrap();

        assert!(is_supported_document_path(&md_path));
        assert!(is_supported_document_path(&tmp.path().join("main.rs")));
        assert!(is_supported_document_path(&tmp.path().join("Dockerfile")));
        assert!(!is_supported_document_path(&png_path));
        assert!(!is_supported_document_path(&exe_path));

        let mut session = DocumentSession::new("main");
        session.load_from_path(&md_path).expect("load md");
        assert!(session.load_from_path(&png_path).is_err());
        assert!(session.load_from_path(&nul_txt).is_err());
        assert_eq!(session.file_path.as_deref(), Some(md_path.as_path()));
        assert_eq!(session.content_cache, "# Keep Me");
    }

    #[test]
    fn persists_and_restores_multi_tab_session_entries() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let f1 = tmp.path().join("one.md");
        let f2 = tmp.path().join("two.md");
        fs::write(&f1, "# One").unwrap();
        fs::write(&f2, "# Two").unwrap();

        let mgr = DocumentManager::with_data_dir(tmp.path().to_path_buf());
        mgr.set_window_tabs(
            "main",
            vec![
                SavedTabEntry { tab_id: "t1".into(), path: Some(f1.clone()), pinned: true },
                SavedTabEntry { tab_id: "t2".into(), path: Some(f2.clone()), pinned: false },
            ],
            Some("t2".into()),
        );
        mgr.write_last_session(&["main".into()]).expect("write last session");

        let restored = mgr.restored_tabs_for_label("main").expect("restored tabs");
        assert_eq!(restored.0.len(), 2);
        assert_eq!(restored.0[0].pinned, true);
        assert_eq!(restored.0[1].path.as_deref(), Some(f2.as_path()));
        assert_eq!(restored.1.as_deref(), Some("t2"));
    }

    #[test]
    fn classifies_openable_folders_and_queues_pending_folder_opens() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let regular_dir = tmp.path().join("notes");
        let bundle_dir = tmp.path().join("doc.textbundle");
        let file_path = tmp.path().join("readme.md");
        fs::create_dir_all(&regular_dir).unwrap();
        fs::create_dir_all(&bundle_dir).unwrap();
        fs::write(&file_path, "# Hi").unwrap();

        assert!(is_openable_folder_path(&regular_dir));
        assert!(!is_openable_folder_path(&bundle_dir));
        assert!(!is_openable_folder_path(&file_path));

        let mgr = DocumentManager::with_data_dir(tmp.path().to_path_buf());
        assert!(!mgr.is_window_loaded("main"));
        mgr.mark_window_loaded("main");
        assert!(mgr.is_window_loaded("main"));
        mgr.unmark_window_loaded("main");
        assert!(!mgr.is_window_loaded("main"));

        mgr.push_pending_open_folder(regular_dir.clone());
        mgr.push_pending_open_folder(regular_dir.clone());
        assert_eq!(mgr.take_one_pending_open_folder(), Some(regular_dir));
        assert_eq!(mgr.take_one_pending_open_folder(), None);
    }

    #[test]
    fn identifies_and_loads_initial_image_files_safely() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let png_path = tmp.path().join("photo.PNG");
        let webp_path = tmp.path().join("hero.webp");
        let svg_path = tmp.path().join("diagram.svg");
        let missing_png = tmp.path().join("missing.png");
        let md_path = tmp.path().join("note.md");

        fs::write(&png_path, [0x89, 0x50, 0x4E, 0x47]).unwrap();
        fs::write(&webp_path, b"RIFF").unwrap();
        fs::write(&svg_path, b"<svg/>").unwrap();
        fs::write(&md_path, "# Hi").unwrap();

        assert!(is_image_file_path(&png_path));
        assert!(is_image_file_path(&webp_path));
        assert!(is_image_file_path(&svg_path));
        assert!(!is_image_file_path(&md_path));
        assert!(!is_image_file_path(&tmp.path().join("manual.pdf")));
        assert!(!is_supported_document_path(&png_path));
        assert!(!is_supported_document_path(&webp_path));

        let mut session = DocumentSession::new("main");
        session.content_cache = "stale".to_string();
        session.is_dirty = true;
        session
            .load_initial_path(&png_path)
            .expect("load_initial_path should accept existing image");
        assert_eq!(session.file_path.as_deref(), Some(png_path.as_path()));
        assert_eq!(session.encoding_name, "IMG");
        assert!(!session.is_dirty);
        assert!(session.content_cache.is_empty());

        // Plain load_from_path must continue rejecting binary PNGs.
        assert!(session.load_from_path(&png_path).is_err());
        // Missing image file is rejected.
        assert!(session.load_initial_path(&missing_png).is_err());
    }

    #[test]
    fn repeated_multi_file_loads_and_tab_sync_preserve_exact_contents_and_mtimes() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = DocumentManager::with_data_dir(tmp.path().to_path_buf());

        let mut paths = Vec::new();
        for i in 1..=25 {
            let p = tmp.path().join(format!("note-{i:02}.md"));
            let body = if i % 3 == 0 {
                format!("# Note {i}\r\n한글 본문 라인 {i}\r\n")
            } else {
                format!("# Note {i}\nBody line {i}\n")
            };
            fs::write(&p, body.as_bytes()).unwrap();
            paths.push(p);
        }

        for (idx, path) in paths.iter().enumerate() {
            let mut session = DocumentSession::new("main");
            let text = session.load_from_path(path).expect("load path");
            let (title, enc, le) = mgr.sync_tab_into_session(
                "main",
                Some(path.clone()),
                false,
                Some(session.display_encoding()),
                Some(session.line_ending_label()),
                Some(text.clone()),
            );
            assert!(title.contains(&format!("note-{:02}.md", idx + 1)));
            assert_eq!(enc, "UTF-8");
            let expected_le = if (idx + 1) % 3 == 0 { "CRLF" } else { "LF" };
            assert_eq!(le, expected_le);

            let recorded_mtime = mgr.with_session("main", |s| {
                assert_eq!(s.file_path.as_deref(), Some(path.as_path()));
                assert_eq!(s.content_cache, text);
                s.last_modified_secs
            });
            assert!(recorded_mtime.is_some(), "mtime must update on tab switch");
        }

        // Loading a missing file into a temp session must leave the active DocumentManager session intact.
        let missing = tmp.path().join("deleted.md");
        let mut temp = DocumentSession::new("main");
        assert!(temp.load_from_path(&missing).is_err());
        let active_after_err = mgr.with_session("main", |s| s.file_path.clone());
        assert_eq!(active_after_err.as_deref(), Some(paths[24].as_path()));
    }
}
