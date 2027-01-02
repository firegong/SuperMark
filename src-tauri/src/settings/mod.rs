use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WebFontFace {
    pub family: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub weight: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub style: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EditorLocalizable {
    pub control_character: String,
    pub folded_lines: String,
    pub unfolded_lines: String,
    pub folded_code: String,
    pub unfold: String,
    pub fold_line: String,
    pub unfold_line: String,
    pub preview_button_title: String,
    pub close_button_title: String,
    pub cmd_click_to_follow: String,
    pub cmd_click_to_toggle_todo: String,
}

impl Default for EditorLocalizable {
    fn default() -> Self {
        Self {
            control_character: "Control Character".to_string(),
            folded_lines: "Folded Lines".to_string(),
            unfolded_lines: "Unfolded Lines".to_string(),
            folded_code: "Folded Code".to_string(),
            unfold: "Unfold".to_string(),
            fold_line: "Fold Line".to_string(),
            unfold_line: "Unfold Line".to_string(),
            preview_button_title: "Preview".to_string(),
            close_button_title: "Close".to_string(),
            cmd_click_to_follow: "Ctrl+Click to follow link".to_string(),
            cmd_click_to_toggle_todo: "Ctrl+Click to toggle todo".to_string(),
        }
    }
}

/// Per-element toggle map for Live Preview in Editor (Hybrid View).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct LivePreviewElements {
    #[serde(default = "default_true")]
    pub tables: bool,
    #[serde(default = "default_true")]
    pub images: bool,
    #[serde(default = "default_true")]
    pub diagrams: bool,
    #[serde(default = "default_true")]
    pub math: bool,
    #[serde(default = "default_true")]
    pub embeds: bool,
    #[serde(default = "default_true")]
    pub callouts: bool,
    #[serde(default = "default_true")]
    pub tasks: bool,
    #[serde(default = "default_true")]
    pub inline_syntax: bool,
}

impl Default for LivePreviewElements {
    fn default() -> Self {
        Self {
            tables: true,
            images: true,
            diagrams: true,
            math: true,
            embeds: true,
            callouts: true,
            tasks: true,
            inline_syntax: true,
        }
    }
}

/// Matches `CoreEditor/src/config.ts` `Config` interface.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EditorConfig {
    pub host: String,
    pub text: String,
    pub theme: String,
    pub font_face: WebFontFace,
    pub font_size: f64,
    pub show_line_numbers: bool,
    pub show_active_line_indicator: bool,
    pub invisibles_behavior: String,
    pub read_only_mode: bool,
    pub typewriter_mode: bool,
    pub focus_mode: bool,
    #[serde(default = "default_focus_mode_scope")]
    pub focus_mode_scope: String,
    /// Render tables, math, diagrams and other elements inside the editor (off: plain source).
    #[serde(default)]
    pub live_preview: bool,
    #[serde(default)]
    pub live_preview_elements: LivePreviewElements,
    /// Theme extension (script file name) applied over the theme; empty: built-in theme only.
    #[serde(default)]
    pub theme_extension: String,
    pub line_wrapping: bool,
    pub line_height: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_line_break: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tab_key_behavior: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub indent_unit: Option<String>,
    pub suggest_while_typing: bool,
    pub auto_character_pairs: bool,
    pub smart_quotes_enabled: bool,
    #[serde(default = "default_image_paste_folder")]
    pub image_paste_folder: String,
    pub indent_behavior: String,
    pub localizable: EditorLocalizable,
}

fn default_image_paste_folder() -> String {
    "assets".to_string()
}

fn default_true() -> bool {
    true
}

fn default_focus_mode_scope() -> String {
    "line".to_string()
}

fn default_code_execution_timeout_secs() -> u32 {
    5
}

impl Default for EditorConfig {
    fn default() -> Self {
        UserSettings::default().to_editor_config()
    }
}

fn default_language() -> String {
    "system".to_string()
}

fn map_locale_code(raw: &str) -> Option<&'static str> {
    let norm = raw.trim().replace('_', "-").to_ascii_lowercase();
    let code = norm.split('.').next().unwrap_or(&norm).trim();
    if code.is_empty() || code == "c" || code == "posix" || code == "system" {
        return None;
    }
    if code == "ko" || code.starts_with("ko-") {
        return Some("ko");
    }
    if code == "ja" || code.starts_with("ja-") {
        return Some("ja");
    }
    if code.starts_with("zh-hant")
        || code.starts_with("zh-tw")
        || code.starts_with("zh-hk")
        || code.starts_with("zh-mo")
    {
        return Some("zh-Hant");
    }
    if code == "zh" || code.starts_with("zh-") {
        return Some("zh-Hans");
    }
    if code == "es" || code.starts_with("es-") {
        return Some("es");
    }
    if code == "fr" || code.starts_with("fr-") {
        return Some("fr");
    }
    if code == "de" || code.starts_with("de-") {
        return Some("de");
    }
    if code == "en" || code.starts_with("en-") {
        return Some("en");
    }
    None
}

#[cfg(target_os = "macos")]
fn detect_os_ui_locale() -> Option<String> {
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send};
    use objc2_foundation::NSString;

    unsafe {
        let langs: *mut AnyObject = msg_send![class!(NSLocale), preferredLanguages];
        if langs.is_null() {
            return None;
        }
        let first: *mut NSString = msg_send![langs, firstObject];
        if first.is_null() {
            return None;
        }
        Some((*first).to_string())
    }
}

#[cfg(windows)]
fn detect_os_ui_locale() -> Option<String> {
    extern "system" {
        fn GetUserDefaultUILanguage() -> u16;
    }
    let lang_id = unsafe { GetUserDefaultUILanguage() };
    let primary = lang_id & 0x03FF;
    let code = match primary {
        0x12 => "ko",
        0x11 => "ja",
        0x04 => match lang_id {
            0x0404 | 0x0C04 | 0x1404 | 0x7C04 => "zh-Hant",
            _ => "zh-Hans",
        },
        0x0A => "es",
        0x0C => "fr",
        0x07 => "de",
        0x09 => "en",
        _ => return None,
    };
    Some(code.to_string())
}

#[cfg(not(any(target_os = "macos", windows)))]
fn detect_os_ui_locale() -> Option<String> {
    None
}

pub fn resolve_ui_language(raw: &str) -> &'static str {
    if let Some(mapped) = map_locale_code(raw) {
        return mapped;
    }
    for env_key in ["LC_ALL", "LC_MESSAGES", "LANG"] {
        if let Ok(val) = std::env::var(env_key) {
            if let Some(mapped) = map_locale_code(&val) {
                return mapped;
            }
        }
    }
    if let Some(os_locale) = detect_os_ui_locale() {
        if let Some(mapped) = map_locale_code(&os_locale) {
            return mapped;
        }
    }
    "en"
}

/// Comprehensive settings model matching upstream MarkEdit Settings tabs
/// (`Editor`, `Assistant`, `General`, `Window`) and `MarkEdit.userSettings`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct UserSettings {
    #[serde(rename = "editor.fontFamily")]
    pub font_family: String,
    #[serde(rename = "editor.fontSize")]
    pub font_size: f64,
    #[serde(rename = "editor.lightTheme")]
    pub light_theme: String,
    #[serde(rename = "editor.darkTheme")]
    pub dark_theme: String,
    /// Installed theme extension (script file name, e.g. `markedit-theme-one-dark.js`) whose
    /// colors apply over the theme. Empty: the built-in theme as chosen, no extension colors.
    #[serde(rename = "editor.themeExtension")]
    pub theme_extension: String,
    #[serde(rename = "editor.showLineNumbers")]
    pub show_line_numbers: bool,
    #[serde(rename = "editor.showActiveLineIndicator")]
    pub show_active_line_indicator: bool,
    #[serde(rename = "editor.invisiblesBehavior")]
    pub invisibles_behavior: String,
    #[serde(rename = "editor.typewriterMode")]
    pub typewriter_mode: bool,
    #[serde(rename = "editor.focusMode")]
    pub focus_mode: bool,
    #[serde(rename = "editor.focusModeScope")]
    #[serde(default = "default_focus_mode_scope")]
    pub focus_mode_scope: String,
    /// Render tables, math, diagrams and other elements inside the editor. Off by default:
    /// the editor shows Markdown source; the preview renders it.
    #[serde(rename = "editor.livePreview")]
    pub live_preview: bool,
    /// Per-element selection for Live Preview in Editor (all enabled by default).
    #[serde(rename = "editor.livePreviewElements")]
    #[serde(default)]
    pub live_preview_elements: LivePreviewElements,
    #[serde(rename = "editor.lineWrapping")]
    pub line_wrapping: bool,
    #[serde(rename = "editor.lineHeight")]
    pub line_height: f64,
    #[serde(rename = "editor.tabKeyBehavior")]
    pub tab_key_behavior: i64,
    #[serde(rename = "editor.indentUnit")]
    pub indent_unit: String,
    /// Save the document to disk automatically when the editor becomes idle.
    #[serde(rename = "editor.autosave")]
    pub autosave: bool,

    #[serde(rename = "editor.autoArrows")]
    #[serde(default)]
    pub auto_arrows: bool,

    #[serde(rename = "editor.arrowReplacements")]
    #[serde(default)]
    pub arrow_replacements: String,

    #[serde(rename = "assistant.insertFinalNewline")]
    pub insert_final_newline: bool,
    #[serde(rename = "assistant.trimTrailingWhitespace")]
    pub trim_trailing_whitespace: bool,
    #[serde(rename = "assistant.wordsInDocument")]
    pub suggest_while_typing: bool,
    #[serde(rename = "assistant.autoCharacterPairs")]
    pub auto_character_pairs: bool,
    #[serde(rename = "assistant.smartQuotes")]
    pub smart_quotes_enabled: bool,
    #[serde(rename = "assistant.selectionToolbar")]
    #[serde(default = "default_true")]
    pub selection_toolbar: bool,
    /// Folder (relative to the document or using VS Code tokens like `${documentBaseName}`) where pasted images are saved.
    #[serde(rename = "editor.imagePasteFolder")]
    pub image_paste_folder: String,

    #[serde(rename = "general.appearance")]
    pub appearance: String,
    #[serde(rename = "general.language", default = "default_language")]
    pub language: String,
    #[serde(rename = "general.newFilenameExtension")]
    pub new_filename_extension: String,
    #[serde(rename = "general.defaultTextEncoding")]
    pub default_text_encoding: String,
    #[serde(rename = "general.defaultLineBreak")]
    pub default_line_break: String,
    /// What to show when the app starts without files: `newDocument` (default) opens an empty
    /// document, `lastSession` reopens the windows (and unsaved changes) of the last session.
    #[serde(rename = "general.startupBehavior")]
    pub startup_behavior: String,
    /// Look for a new release at startup (see `updates.rs`).
    #[serde(rename = "general.checkForUpdates")]
    pub check_for_updates: bool,
    /// A version the user chose to skip; the automatic check does not offer it again.
    #[serde(rename = "general.skippedUpdateVersion")]
    pub skipped_update_version: String,
    /// Custom path to `git` executable (`""` = auto-detect).
    #[serde(rename = "general.gitCommand", default)]
    pub git_command: String,

    /// Opaque panels (no frosted glass). On by default: on Windows, text over translucent,
    /// blurred layers loses ClearType and looks rough.
    #[serde(rename = "window.reduceTransparency")]
    pub reduce_transparency: bool,
    /// Custom UI chrome font size in px (`0.0` = follow OS system display font size).
    #[serde(rename = "window.uiFontSize", default)]
    pub ui_font_size: f64,
    /// Custom UI chrome font family (`""` = OS system UI font).
    #[serde(rename = "window.uiFontFamily", default)]
    pub ui_font_family: String,
    /// Custom Folder Tree / Sidebar font size in px (`0.0` = follow UI font size).
    #[serde(rename = "window.sidebarFontSize", default)]
    pub sidebar_font_size: f64,
    /// Custom Folder Tree / Sidebar font family (`""` = follow UI font family).
    #[serde(rename = "window.sidebarFontFamily", default)]
    pub sidebar_font_family: String,

    #[serde(rename = "keyboard.keybindings")]
    #[serde(default)]
    pub keybindings: String,

    /// Markdown parser used by the preview: `extended`, `super`, `gfm`, `commonmark` or a
    /// renderer registered by an extension.
    #[serde(rename = "preview.markdownRenderer")]
    pub markdown_renderer: String,

    /// Kroki-compatible server used by the PlantUML / D2 (and advanced Mermaid) diagram
    /// plugins. Empty turns online diagram rendering off; diagram sources are sent here.
    #[serde(rename = "preview.diagramServer")]
    pub diagram_server: String,
    /// `auto` (local tools first, then the diagram server), `local` or `server`.
    #[serde(rename = "preview.diagramRendering")]
    pub diagram_rendering: String,
    /// Command for local PlantUML: `plantuml`, a path to `plantuml.jar`, or `java -jar …`.
    #[serde(rename = "preview.plantumlCommand")]
    pub plantuml_command: String,
    /// OpenJDK / Java installation directory or `java` binary path for PlantUML (`""` = auto-detect).
    #[serde(rename = "preview.javaHome")]
    pub java_home: String,
    /// Command for local D2.
    #[serde(rename = "preview.d2Command")]
    pub d2_command: String,
    /// Command for local Graphviz (`dot`, `""` = auto-detect).
    #[serde(rename = "preview.graphvizCommand", default)]
    pub graphviz_command: String,
    /// Executable path for Pandoc (`""` = auto-detect).
    #[serde(rename = "tools.pandocCommand", default)]
    pub pandoc_command: String,
    /// Preview typography per theme (font, size, weight and color of the body text, headings,
    /// links, code and blockquotes), keyed by theme id or `extension:<script file name>`.
    #[serde(rename = "preview.themeStyles")]
    pub preview_theme_styles: Value,
    /// Enable SuperMark Caption Guidelines (captions for diagrams, tables, code blocks, and
    /// figures) in SuperMark Format without introducing incompatible core syntax.
    #[serde(rename = "preview.supermarkCaptionGuidelines")]
    pub supermark_caption_guidelines: bool,
    /// Opt-in execution of `{lang run}` chunks when document frontmatter sets `execute: true`.
    #[serde(rename = "preview.enableCodeExecution")]
    pub enable_code_execution: bool,
    /// Maximum runtime in seconds before killing an executable chunk.
    #[serde(
        rename = "preview.codeExecutionTimeoutSeconds",
        default = "default_code_execution_timeout_secs"
    )]
    pub code_execution_timeout_seconds: u32,

    /// Version of the settings file format, for one-time migrations (see `migrate_settings`).
    #[serde(rename = "meta.settingsRevision")]
    pub settings_revision: u32,
}

/// Current settings file revision.
/// 2: `window.reduceTransparency` defaults to on; files from before keep `false` written out
///    only because every field is saved, so they are switched once.
/// 3: the editor font defaults to D2Coding; the old default (never offered in Settings, so never
///    chosen by hand) is switched once.
/// 4: SuperMark has its own built-in theme; an untouched GitHub light/dark pair moves
///    to the SuperMark pair.
/// 5: Non-SuperMark built-in themes are retired in favor of theme extensions; migrate any
///    previously selected retired built-in theme pair to SuperMark.
/// 6: Default font size matches the system display root font size (16.0px on desktop); migrate
///    untouched legacy 15.0px default once.
pub const SETTINGS_REVISION: u32 = 6;

/// Default editor / UI display baseline font size matching macOS (`NSFont::systemFontSize()` = 13.0).
pub const DEFAULT_FONT_SIZE: f64 = 13.0;

/// Resolves the OS display/system UI body font size in CSS px/pt.
/// On macOS this reads AppKit's system font size (13pt by default, scaling with Accessibility);
/// on Windows and other desktop platforms it uses the matching 13.0px desktop UI baseline so
/// UI typography, panels, tabs, and dialogs keep identical proportions across platforms.
pub fn system_display_font_size() -> f64 {
    #[cfg(target_os = "macos")]
    {
        let pt = objc2_app_kit::NSFont::systemFontSize();
        if pt.is_finite() && pt > 0.0 {
            return pt.clamp(11.0, 32.0);
        }
    }
    DEFAULT_FONT_SIZE
}

/// Default editor font, bundled with the editor.
pub const DEFAULT_FONT_FAMILY: &str = "D2Coding";

/// The default editor font before revision 3.
const PREVIOUS_DEFAULT_FONT_FAMILY: &str = "Cascadia Mono, Consolas, ui-monospace, monospace";

fn is_retired_builtin_theme(theme: &str) -> bool {
    matches!(
        theme,
        "github-light"
            | "github-dark"
            | "xcode-light"
            | "xcode-dark"
            | "winter-is-coming-light"
            | "winter-is-coming-dark"
            | "minimal-light"
            | "minimal-dark"
            | "rose-pine-dawn"
            | "rose-pine"
            | "solarized-light"
            | "solarized-dark"
            | "dracula"
            | "cobalt"
            | "synthwave84"
            | "night-owl"
    )
}

/// Brings settings loaded from an older file (`stored` holds its raw keys) up to date.
fn migrate_settings(settings: &mut UserSettings, stored: &serde_json::Map<String, Value>) {
    let revision = stored
        .get("meta.settingsRevision")
        .and_then(Value::as_u64)
        .unwrap_or(1);
    if revision < 2 {
        settings.reduce_transparency = true;
    }
    if revision < 3 && settings.font_family == PREVIOUS_DEFAULT_FONT_FAMILY {
        settings.font_family = DEFAULT_FONT_FAMILY.to_string();
    }
    if revision < 5 && settings.theme_extension.is_empty() {
        if is_retired_builtin_theme(&settings.light_theme) {
            settings.light_theme = "supermark-light".to_string();
        }
        if is_retired_builtin_theme(&settings.dark_theme) {
            settings.dark_theme = "supermark-dark".to_string();
        }
    }
    if revision < 6 && (settings.font_size - 15.0).abs() < f64::EPSILON {
        settings.font_size = system_display_font_size();
    }
    settings.settings_revision = SETTINGS_REVISION;
}

impl Default for UserSettings {
    fn default() -> Self {
        Self {
            // Bundled with the editor (dist/fonts): Hangul is exactly two columns wide.
            font_family: DEFAULT_FONT_FAMILY.to_string(),
            font_size: system_display_font_size(),
            light_theme: "supermark-light".to_string(),
            dark_theme: "supermark-dark".to_string(),
            theme_extension: String::new(),
            show_line_numbers: true,
            show_active_line_indicator: true,
            invisibles_behavior: "selection".to_string(),
            typewriter_mode: false,
            focus_mode: false,
            focus_mode_scope: default_focus_mode_scope(),
            live_preview: false,
            live_preview_elements: LivePreviewElements::default(),
            line_wrapping: true,
            line_height: 1.5,
            tab_key_behavior: 0,
            indent_unit: "  ".to_string(),
            autosave: true,
            auto_arrows: true,
            arrow_replacements: String::new(),
            insert_final_newline: false,
            trim_trailing_whitespace: false,
            suggest_while_typing: false,
            auto_character_pairs: true,
            smart_quotes_enabled: true,
            selection_toolbar: true,
            image_paste_folder: default_image_paste_folder(),
            appearance: "system".to_string(),
            language: default_language(),
            new_filename_extension: "md".to_string(),
            default_text_encoding: "UTF-8".to_string(),
            default_line_break: "\r\n".to_string(),
            startup_behavior: "newDocument".to_string(),
            check_for_updates: true,
            skipped_update_version: String::new(),
            git_command: String::new(),
            reduce_transparency: true,
            ui_font_size: 0.0,
            ui_font_family: String::new(),
            sidebar_font_size: 0.0,
            sidebar_font_family: String::new(),
            keybindings: "{}".to_string(),
            markdown_renderer: "extended".to_string(),
            diagram_server: "https://kroki.io".to_string(),
            diagram_rendering: "auto".to_string(),
            plantuml_command: "plantuml".to_string(),
            java_home: String::new(),
            d2_command: "d2".to_string(),
            graphviz_command: String::new(),
            pandoc_command: String::new(),
            preview_theme_styles: json!({}),
            supermark_caption_guidelines: true,
            enable_code_execution: false,
            code_execution_timeout_seconds: default_code_execution_timeout_secs(),
            settings_revision: SETTINGS_REVISION,
        }
    }
}

impl UserSettings {
    pub fn effective_theme(&self) -> String {
        match self.appearance.as_str() {
            "dark" => self.dark_theme.clone(),
            _ => self.light_theme.clone(),
        }
    }

    pub fn to_editor_config(&self) -> EditorConfig {
        EditorConfig {
            host: "mainApp".to_string(),
            text: String::new(),
            theme: self.effective_theme(),
            font_face: WebFontFace {
                family: self.font_family.clone(),
                weight: Some("normal".to_string()),
                style: Some("normal".to_string()),
            },
            font_size: self.font_size,
            show_line_numbers: self.show_line_numbers,
            show_active_line_indicator: self.show_active_line_indicator,
            invisibles_behavior: self.invisibles_behavior.clone(),
            read_only_mode: false,
            typewriter_mode: self.typewriter_mode,
            focus_mode: self.focus_mode,
            focus_mode_scope: self.focus_mode_scope.clone(),
            live_preview: self.live_preview,
            live_preview_elements: self.live_preview_elements.clone(),
            theme_extension: self.theme_extension.clone(),
            line_wrapping: self.line_wrapping,
            line_height: self.line_height,
            default_line_break: Some(self.default_line_break.clone()),
            tab_key_behavior: Some(self.tab_key_behavior),
            indent_unit: Some(self.indent_unit.clone()),
            suggest_while_typing: self.suggest_while_typing,
            auto_character_pairs: self.auto_character_pairs,
            smart_quotes_enabled: self.smart_quotes_enabled,
            image_paste_folder: self.image_paste_folder.clone(),
            indent_behavior: "paragraph".to_string(),
            localizable: EditorLocalizable::default(),
        }
    }

    pub fn to_frontend_value(&self) -> Value {
        let mut val = serde_json::to_value(self).unwrap_or_else(|_| json!({}));
        if let Some(obj) = val.as_object_mut() {
            let active_theme = self.effective_theme();
            obj.insert("theme".to_string(), json!(active_theme));
            obj.insert("lightTheme".to_string(), json!(self.light_theme));
            obj.insert("darkTheme".to_string(), json!(self.dark_theme));
            obj.insert("themeExtension".to_string(), json!(self.theme_extension));
            obj.insert("fontFamily".to_string(), json!(self.font_family));
            obj.insert("fontSize".to_string(), json!(self.font_size));
            obj.insert("showLineNumbers".to_string(), json!(self.show_line_numbers));
            obj.insert(
                "showActiveLineIndicator".to_string(),
                json!(self.show_active_line_indicator),
            );
            obj.insert(
                "invisiblesBehavior".to_string(),
                json!(self.invisibles_behavior),
            );
            obj.insert("typewriterMode".to_string(), json!(self.typewriter_mode));
            obj.insert("focusMode".to_string(), json!(self.focus_mode));
            obj.insert("focusModeScope".to_string(), json!(self.focus_mode_scope));
            obj.insert("livePreview".to_string(), json!(self.live_preview));
            obj.insert(
                "livePreviewElements".to_string(),
                json!(self.live_preview_elements),
            );
            obj.insert("lineWrapping".to_string(), json!(self.line_wrapping));
            obj.insert("lineHeight".to_string(), json!(self.line_height));
            obj.insert("tabKeyBehavior".to_string(), json!(self.tab_key_behavior));
            obj.insert("indentUnit".to_string(), json!(self.indent_unit));
            obj.insert("autosave".to_string(), json!(self.autosave));
            obj.insert("autoArrows".to_string(), json!(self.auto_arrows));
            obj.insert("arrowReplacements".to_string(), json!(self.arrow_replacements));
            obj.insert("keybindings".to_string(), json!(self.keybindings));
            obj.insert(
                "insertFinalNewline".to_string(),
                json!(self.insert_final_newline),
            );
            obj.insert(
                "trimTrailingWhitespace".to_string(),
                json!(self.trim_trailing_whitespace),
            );
            obj.insert(
                "suggestWhileTyping".to_string(),
                json!(self.suggest_while_typing),
            );
            obj.insert(
                "autoCharacterPairs".to_string(),
                json!(self.auto_character_pairs),
            );
            obj.insert(
                "smartQuotesEnabled".to_string(),
                json!(self.smart_quotes_enabled),
            );
            obj.insert(
                "selectionToolbar".to_string(),
                json!(self.selection_toolbar),
            );
            obj.insert(
                "imagePasteFolder".to_string(),
                json!(self.image_paste_folder),
            );
            obj.insert("appearance".to_string(), json!(self.appearance));
            obj.insert("language".to_string(), json!(self.language));
            obj.insert(
                "newFilenameExtension".to_string(),
                json!(self.new_filename_extension),
            );
            obj.insert(
                "defaultTextEncoding".to_string(),
                json!(self.default_text_encoding),
            );
            obj.insert(
                "defaultLineBreak".to_string(),
                json!(self.default_line_break),
            );
            obj.insert(
                "startupBehavior".to_string(),
                json!(self.startup_behavior),
            );
            obj.insert(
                "reduceTransparency".to_string(),
                json!(self.reduce_transparency),
            );
            obj.insert("uiFontSize".to_string(), json!(self.ui_font_size));
            obj.insert("uiFontFamily".to_string(), json!(self.ui_font_family));
            obj.insert("sidebarFontSize".to_string(), json!(self.sidebar_font_size));
            obj.insert("sidebarFontFamily".to_string(), json!(self.sidebar_font_family));
            obj.insert(
                "markdownRenderer".to_string(),
                json!(self.markdown_renderer),
            );
            obj.insert("diagramServer".to_string(), json!(self.diagram_server));
            obj.insert("diagramRendering".to_string(), json!(self.diagram_rendering));
            obj.insert("plantumlCommand".to_string(), json!(self.plantuml_command));
            obj.insert("javaHome".to_string(), json!(self.java_home));
            obj.insert("d2Command".to_string(), json!(self.d2_command));
            obj.insert("graphvizCommand".to_string(), json!(self.graphviz_command));
            obj.insert("pandocCommand".to_string(), json!(self.pandoc_command));
            obj.insert("gitCommand".to_string(), json!(self.git_command));
            obj.insert(
                "previewThemeStyles".to_string(),
                self.preview_theme_styles.clone(),
            );
            obj.insert(
                "supermarkCaptionGuidelines".to_string(),
                json!(self.supermark_caption_guidelines),
            );
            obj.insert(
                "enableCodeExecution".to_string(),
                json!(self.enable_code_execution),
            );
            obj.insert(
                "codeExecutionTimeoutSeconds".to_string(),
                json!(self.code_execution_timeout_seconds),
            );
        }
        val
    }
}

fn canonical_setting_key(key: &str) -> Option<&'static str> {
    match key {
        "editor.fontFamily" | "fontFamily" => Some("editor.fontFamily"),
        "editor.fontSize" | "fontSize" => Some("editor.fontSize"),
        "editor.lightTheme" | "lightTheme" => Some("editor.lightTheme"),
        "editor.darkTheme" | "darkTheme" => Some("editor.darkTheme"),
        "editor.themeExtension" | "themeExtension" => Some("editor.themeExtension"),
        "editor.showLineNumbers" | "showLineNumbers" => Some("editor.showLineNumbers"),
        "editor.showActiveLineIndicator" | "showActiveLineIndicator" => {
            Some("editor.showActiveLineIndicator")
        }
        "editor.invisiblesBehavior" | "invisiblesBehavior" => Some("editor.invisiblesBehavior"),
        "editor.typewriterMode" | "typewriterMode" => Some("editor.typewriterMode"),
        "editor.focusMode" | "focusMode" => Some("editor.focusMode"),
        "editor.focusModeScope" | "focusModeScope" => Some("editor.focusModeScope"),
        "editor.livePreview" | "livePreview" => Some("editor.livePreview"),
        "editor.livePreviewElements" | "livePreviewElements" => {
            Some("editor.livePreviewElements")
        }
        "editor.lineWrapping" | "lineWrapping" => Some("editor.lineWrapping"),
        "editor.lineHeight" | "lineHeight" => Some("editor.lineHeight"),
        "editor.tabKeyBehavior" | "tabKeyBehavior" => Some("editor.tabKeyBehavior"),
        "editor.indentUnit" | "indentUnit" => Some("editor.indentUnit"),
        "assistant.insertFinalNewline" | "insertFinalNewline" => {
            Some("assistant.insertFinalNewline")
        }
        "assistant.trimTrailingWhitespace" | "trimTrailingWhitespace" => {
            Some("assistant.trimTrailingWhitespace")
        }
        "assistant.wordsInDocument" | "wordsInDocument" | "suggestWhileTyping" => {
            Some("assistant.wordsInDocument")
        }
        "assistant.autoCharacterPairs" | "autoCharacterPairs" => {
            Some("assistant.autoCharacterPairs")
        }
        "assistant.smartQuotes" | "smartQuotes" | "smartQuotesEnabled" => {
            Some("assistant.smartQuotes")
        }
        "assistant.selectionToolbar" | "selectionToolbar" => {
            Some("assistant.selectionToolbar")
        }
        "editor.imagePasteFolder" | "imagePasteFolder" => Some("editor.imagePasteFolder"),
        "general.appearance" | "appearance" => Some("general.appearance"),
        "general.language" | "language" => Some("general.language"),
        "general.newFilenameExtension" | "newFilenameExtension" => {
            Some("general.newFilenameExtension")
        }
        "general.defaultTextEncoding" | "defaultTextEncoding" => {
            Some("general.defaultTextEncoding")
        }
        "general.defaultLineBreak" | "defaultLineBreak" => Some("general.defaultLineBreak"),
        "general.startupBehavior" | "startupBehavior" => Some("general.startupBehavior"),
        "general.checkForUpdates" | "checkForUpdates" => Some("general.checkForUpdates"),
        "general.skippedUpdateVersion" | "skippedUpdateVersion" => Some("general.skippedUpdateVersion"),
        "general.gitCommand" | "gitCommand" => Some("general.gitCommand"),
        "window.reduceTransparency" | "reduceTransparency" => Some("window.reduceTransparency"),
        "window.uiFontSize" | "uiFontSize" => Some("window.uiFontSize"),
        "window.uiFontFamily" | "uiFontFamily" => Some("window.uiFontFamily"),
        "window.sidebarFontSize" | "sidebarFontSize" => Some("window.sidebarFontSize"),
        "window.sidebarFontFamily" | "sidebarFontFamily" => Some("window.sidebarFontFamily"),
        "editor.autosave" | "autosave" => Some("editor.autosave"),
        "editor.autoArrows" | "autoArrows" => Some("editor.autoArrows"),
        "editor.arrowReplacements" | "arrowReplacements" => Some("editor.arrowReplacements"),
        "keyboard.keybindings" | "keybindings" => Some("keyboard.keybindings"),
        "preview.markdownRenderer" | "markdownRenderer" => Some("preview.markdownRenderer"),
        "preview.diagramServer" | "diagramServer" => Some("preview.diagramServer"),
        "preview.diagramRendering" | "diagramRendering" => Some("preview.diagramRendering"),
        "preview.plantumlCommand" | "plantumlCommand" => Some("preview.plantumlCommand"),
        "preview.javaHome" | "javaHome" => Some("preview.javaHome"),
        "preview.d2Command" | "d2Command" => Some("preview.d2Command"),
        "preview.graphvizCommand" | "graphvizCommand" => Some("preview.graphvizCommand"),
        "tools.pandocCommand" | "pandocCommand" => Some("tools.pandocCommand"),
        "preview.themeStyles" | "previewThemeStyles" => Some("preview.themeStyles"),
        "preview.supermarkCaptionGuidelines" | "supermarkCaptionGuidelines" => {
            Some("preview.supermarkCaptionGuidelines")
        }
        "preview.enableCodeExecution" | "enableCodeExecution" => {
            Some("preview.enableCodeExecution")
        }
        "preview.codeExecutionTimeoutSeconds" | "codeExecutionTimeoutSeconds" => {
            Some("preview.codeExecutionTimeoutSeconds")
        }
        "meta.settingsRevision" => Some("meta.settingsRevision"),
        _ => None,
    }
}

fn paired_theme_family(theme: &str) -> Option<(&'static str, &'static str, bool)> {
    match theme {
        "supermark-light" => Some(("supermark-light", "supermark-dark", false)),
        "supermark-dark" => Some(("supermark-light", "supermark-dark", true)),
        _ => None,
    }
}

fn apply_settings_patch_map(
    target_map: &mut serde_json::Map<String, Value>,
    patch_map: &serde_json::Map<String, Value>,
) {
    let has_explicit_appearance = patch_map.contains_key("appearance")
        || patch_map.contains_key("general.appearance");
    for (k, v) in patch_map {
        if k == "theme" || k == "editor.theme" {
            if let Some((light, dark, is_dark)) = v.as_str().and_then(paired_theme_family) {
                target_map.insert("editor.lightTheme".to_string(), json!(light));
                target_map.insert("editor.darkTheme".to_string(), json!(dark));
                if !has_explicit_appearance {
                    target_map.insert(
                        "general.appearance".to_string(),
                        json!(if is_dark { "dark" } else { "light" }),
                    );
                }
            } else {
                target_map.insert("editor.lightTheme".to_string(), v.clone());
                target_map.insert("editor.darkTheme".to_string(), v.clone());
            }
        } else if let Some(canonical) = canonical_setting_key(k) {
            target_map.insert(canonical.to_string(), v.clone());
        } else {
            target_map.insert(k.clone(), v.clone());
        }
    }
}

pub struct SettingsManager {
    pub config_dir: PathBuf,
}

impl Default for SettingsManager {
    fn default() -> Self {
        Self::new()
    }
}

impl SettingsManager {
    pub fn new() -> Self {
        let base = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
        Self {
            config_dir: base.join("SuperMark-Edit"),
        }
    }

    pub fn with_dir(config_dir: impl Into<PathBuf>) -> Self {
        Self {
            config_dir: config_dir.into(),
        }
    }

    pub fn settings_file_path(&self) -> PathBuf {
        self.config_dir.join("settings.json")
    }

    pub fn load_user_settings(&self) -> UserSettings {
        self.try_load_valid_user_settings().unwrap_or_default()
    }

    /// Parses `settings.json` only when the file exists and contains valid JSON.
    /// Used by the file watcher so a half-written editor save never resets active settings.
    pub fn try_load_valid_user_settings(&self) -> Option<UserSettings> {
        let path = self.settings_file_path();
        let raw = fs::read_to_string(&path).ok()?;

        if let Ok(val) = serde_json::from_str::<Value>(&raw) {
            if let Some(obj) = val.as_object() {
                if obj.keys().any(|k| canonical_setting_key(k).is_some() || k == "theme")
                    && !obj.contains_key("fontFace")
                {
                    let mut base_val = serde_json::to_value(UserSettings::default())
                        .unwrap_or_else(|_| json!({}));
                    if let Some(target_map) = base_val.as_object_mut() {
                        apply_settings_patch_map(target_map, obj);
                    }
                    if let Ok(mut settings) = serde_json::from_value::<UserSettings>(base_val) {
                        migrate_settings(&mut settings, obj);
                        return Some(settings);
                    }
                }
            }
        }

        if let Ok(legacy) = serde_json::from_str::<EditorConfig>(&raw) {
            let mut s = UserSettings::default();
            s.font_family = legacy.font_face.family;
            s.font_size = legacy.font_size;
            s.light_theme = legacy.theme;
            s.show_line_numbers = legacy.show_line_numbers;
            s.show_active_line_indicator = legacy.show_active_line_indicator;
            s.invisibles_behavior = legacy.invisibles_behavior;
            s.typewriter_mode = legacy.typewriter_mode;
            s.focus_mode = legacy.focus_mode;
            s.live_preview = legacy.live_preview;
            s.theme_extension = legacy.theme_extension;
            s.line_wrapping = legacy.line_wrapping;
            s.line_height = legacy.line_height;
            if let Some(lb) = legacy.default_line_break {
                s.default_line_break = lb;
            }
            if let Some(tk) = legacy.tab_key_behavior {
                s.tab_key_behavior = tk;
            }
            if let Some(iu) = legacy.indent_unit {
                s.indent_unit = iu;
            }
            s.suggest_while_typing = legacy.suggest_while_typing;
            s.auto_character_pairs = legacy.auto_character_pairs;
            s.smart_quotes_enabled = legacy.smart_quotes_enabled;
            return Some(s);
        }

        None
    }

    pub fn save_user_settings(&self, settings: &UserSettings) -> Result<(), String> {
        fs::create_dir_all(&self.config_dir).map_err(|e| e.to_string())?;
        let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
        let path = self.settings_file_path();
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, json).map_err(|e| e.to_string())?;
        fs::rename(&tmp, &path).map_err(|e| e.to_string())
    }

    pub fn update_user_settings(&self, patch: &Value) -> Result<UserSettings, String> {
        let current = self.load_user_settings();
        let mut current_val = serde_json::to_value(&current).map_err(|e| e.to_string())?;
        if let (Some(target_map), Some(patch_map)) =
            (current_val.as_object_mut(), patch.as_object())
        {
            apply_settings_patch_map(target_map, patch_map);
        }
        let updated: UserSettings =
            serde_json::from_value(current_val).map_err(|e| e.to_string())?;
        self.save_user_settings(&updated)?;
        Ok(updated)
    }

    pub fn reset_user_settings(&self) -> Result<UserSettings, String> {
        let defaults = UserSettings::default();
        self.save_user_settings(&defaults)?;
        Ok(defaults)
    }

    pub fn load_or_default(&self) -> EditorConfig {
        self.load_user_settings().to_editor_config()
    }

    pub fn save(&self, config: &EditorConfig) -> Result<(), String> {
        let mut user = self.load_user_settings();
        user.font_family = config.font_face.family.clone();
        user.font_size = config.font_size;
        user.light_theme = config.theme.clone();
        user.show_line_numbers = config.show_line_numbers;
        user.show_active_line_indicator = config.show_active_line_indicator;
        user.invisibles_behavior = config.invisibles_behavior.clone();
        user.typewriter_mode = config.typewriter_mode;
        user.focus_mode = config.focus_mode;
        user.live_preview = config.live_preview;
        user.theme_extension = config.theme_extension.clone();
        user.line_wrapping = config.line_wrapping;
        user.line_height = config.line_height;
        if let Some(ref lb) = config.default_line_break {
            user.default_line_break = lb.clone();
        }
        if let Some(tk) = config.tab_key_behavior {
            user.tab_key_behavior = tk;
        }
        if let Some(ref iu) = config.indent_unit {
            user.indent_unit = iu.clone();
        }
        user.suggest_while_typing = config.suggest_while_typing;
        user.auto_character_pairs = config.auto_character_pairs;
        user.smart_quotes_enabled = config.smart_quotes_enabled;
        self.save_user_settings(&user)
    }

    pub fn build_live_sync_js(&self, settings: &UserSettings) -> String {
        let editor_cfg = settings.to_editor_config();
        let cfg_json = serde_json::to_string(&editor_cfg).unwrap_or_else(|_| "{}".to_string());
        let user_json =
            serde_json::to_string(&settings.to_frontend_value()).unwrap_or_else(|_| "{}".to_string());
        let theme_arg = json!({ "name": editor_cfg.theme });
        let font_face_arg = json!({ "fontFace": editor_cfg.font_face });
        let font_size_arg = json!({ "fontSize": editor_cfg.font_size });
        let line_num_arg = json!({ "enabled": editor_cfg.show_line_numbers });
        let active_line_arg = json!({ "enabled": editor_cfg.show_active_line_indicator });
        let invisibles_arg = json!({ "behavior": editor_cfg.invisibles_behavior });
        let typewriter_arg = json!({ "enabled": editor_cfg.typewriter_mode });
        let focus_arg = json!({ "enabled": editor_cfg.focus_mode });
        let wrap_arg = json!({ "enabled": editor_cfg.line_wrapping });
        let lh_arg = json!({ "lineHeight": editor_cfg.line_height });
        let lb_arg = json!({ "lineBreak": settings.default_line_break });
        let tab_arg = json!({ "behavior": settings.tab_key_behavior });
        let indent_arg = json!({ "unit": settings.indent_unit });
        let suggest_arg = json!({ "enabled": editor_cfg.suggest_while_typing });
        let auto_pairs_arg = json!({ "enabled": editor_cfg.auto_character_pairs });
        let smart_quotes_arg = json!({ "enabled": editor_cfg.smart_quotes_enabled });
        let appearance_json =
            serde_json::to_string(&settings.appearance).unwrap_or_else(|_| "\"system\"".to_string());
        let language_json =
            serde_json::to_string(&settings.language).unwrap_or_else(|_| "\"system\"".to_string());
        let resolved_system_lang_json =
            serde_json::to_string(resolve_ui_language("system")).unwrap_or_else(|_| "\"en\"".to_string());
        let diagram_rendering_json = serde_json::to_string(&settings.diagram_rendering)
            .unwrap_or_else(|_| "\"auto\"".to_string());
        let diagram_server_json = serde_json::to_string(&settings.diagram_server)
            .unwrap_or_else(|_| "\"\"".to_string());
        let renderer_json = serde_json::to_string(&settings.markdown_renderer)
            .unwrap_or_else(|_| "\"extended\"".to_string());
        let theme_extension_json =
            serde_json::to_string(&settings.theme_extension).unwrap_or_else(|_| "\"\"".to_string());
        let preview_theme_styles_json = serde_json::to_string(&settings.preview_theme_styles)
            .unwrap_or_else(|_| "{}".to_string());
        let supermark_caption_guidelines = settings.supermark_caption_guidelines;
        let enable_code_execution = settings.enable_code_execution;
        let live_preview = settings.live_preview;
        let live_preview_elements_json = serde_json::to_string(&settings.live_preview_elements)
            .unwrap_or_else(|_| "{}".to_string());
        let reduce_trans_str = if settings.reduce_transparency {
            "true"
        } else {
            "false"
        };
        let ui_font_size = settings.ui_font_size;
        let ui_font_family_json = serde_json::to_string(&settings.ui_font_family)
            .unwrap_or_else(|_| "\"\"".to_string());
        let sidebar_font_size = settings.sidebar_font_size;
        let sidebar_font_family_json = serde_json::to_string(&settings.sidebar_font_family)
            .unwrap_or_else(|_| "\"\"".to_string());

        format!(
            r#"(function() {{
  const nextCfg = {cfg_json};
  const nextUser = {user_json};
  // In place: theme extensions hook properties of window.config (e.g. `theme`).
  if (typeof window.config !== 'object' || window.config === null) {{ window.config = {{}}; }}
  Object.assign(window.config, nextCfg);
  if (window.MarkEdit) {{
    window.MarkEdit.editorConfig = window.config;
    window.MarkEdit.userSettings = nextUser;
  }}
  if (document?.documentElement) {{
    document.documentElement.dataset.appearance = {appearance_json};
    document.documentElement.dataset.reduceTransparency = "{reduce_trans_str}";
  }}
  window.__SUPERMARK_SYSTEM_UI_LANGUAGE__ = {resolved_system_lang_json};
  window.chromeUI?.setUiFontSize?.({ui_font_size});
  window.chromeUI?.setUiFontFamily?.({ui_font_family_json});
  window.chromeUI?.setSidebarFontSize?.({sidebar_font_size});
  window.chromeUI?.setSidebarFontFamily?.({sidebar_font_family_json});
  window.chromeUI?.setUiLanguage?.({language_json});
  const c = window.webModules?.config;
  if (c) {{
    c.setTheme?.({theme_arg});
    c.setFontFace?.({font_face_arg});
    c.setFontSize?.({font_size_arg});
    c.setShowLineNumbers?.({line_num_arg});
    c.setShowActiveLineIndicator?.({active_line_arg});
    c.setInvisiblesBehavior?.({invisibles_arg});
    c.setTypewriterMode?.({typewriter_arg});
    c.setFocusMode?.({focus_arg});
    c.setLineWrapping?.({wrap_arg});
    c.setLineHeight?.({lh_arg});
    c.setDefaultLineBreak?.({lb_arg});
    c.setTabKeyBehavior?.({tab_arg});
    c.setIndentUnit?.({indent_arg});
    c.setSuggestWhileTyping?.({suggest_arg});
    c.setAutoCharacterPairs?.({auto_pairs_arg});
    c.setSmartQuotesEnabled?.({smart_quotes_arg});
  }}
  window.chromeUI?.setDiagramRendering?.({diagram_rendering_json});
  window.chromeUI?.setDiagramServer?.({diagram_server_json});
  window.chromeUI?.setMarkdownRenderer?.({renderer_json});
  window.chromeUI?.setThemeExtension?.({theme_extension_json});
  window.chromeUI?.setPreviewThemeStyles?.({preview_theme_styles_json});
  window.chromeUI?.setSupermarkCaptionGuidelines?.({supermark_caption_guidelines});
  window.chromeUI?.setCodeExecutionEnabled?.({enable_code_execution});
  window.chromeUI?.setEditorLivePreview?.({live_preview});
  window.chromeUI?.setLivePreviewElements?.({live_preview_elements_json});
  window.dispatchEvent(new Event('markedit-settings-synced'));
}})();"#
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_default_editor_config_with_camel_case_keys() {
        let config = EditorConfig::default();
        let json = serde_json::to_value(&config).expect("serialize EditorConfig");

        assert_eq!(json["host"], "mainApp");
        assert_eq!(json["showLineNumbers"], true);
        assert_eq!(json["invisiblesBehavior"], "selection");
        assert_eq!(
            json["localizable"]["cmdClickToFollow"],
            "Ctrl+Click to follow link"
        );
    }

    #[test]
    fn saves_and_reloads_settings_from_disk() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = SettingsManager::with_dir(tmp.path());
        let mut cfg = EditorConfig::default();
        cfg.theme = "github-dark".to_string();
        cfg.font_size = 17.0;

        mgr.save(&cfg).expect("save config");
        let loaded = mgr.load_or_default();
        assert_eq!(loaded.theme, "github-dark");
        assert_eq!(loaded.font_size, 17.0);

        let patched = mgr
            .update_user_settings(&json!({
                "editor.fontSize": 19.0,
                "general.appearance": "dark",
                "editor.darkTheme": "dracula"
            }))
            .expect("update user settings");
        assert_eq!(patched.font_size, 19.0);
        assert_eq!(patched.effective_theme(), "dracula");

        // Flat camelCase keys from SettingsModal UI must also patch without duplicate-field errors
        let patched_flat = mgr
            .update_user_settings(&json!({
                "theme": "synthwave84",
                "fontFamily": "Consolas",
                "fontSize": 20.0,
                "showLineNumbers": false,
                "suggestWhileTyping": true,
                "autoCharacterPairs": false,
                "smartQuotesEnabled": false,
                "reduceTransparency": true
            }))
            .expect("update user settings with flat camelCase keys");
        assert_eq!(patched_flat.effective_theme(), "synthwave84");
        assert_eq!(patched_flat.font_family, "Consolas");
        assert_eq!(patched_flat.font_size, 20.0);
        assert!(!patched_flat.show_line_numbers);
        assert!(patched_flat.suggest_while_typing);
        assert!(!patched_flat.auto_character_pairs);
        assert!(!patched_flat.smart_quotes_enabled);
        assert!(patched_flat.reduce_transparency);

        let frontend_val = patched_flat.to_frontend_value();
        assert_eq!(frontend_val["theme"], "synthwave84");
        assert_eq!(frontend_val["fontSize"], 20.0);
        assert_eq!(frontend_val["editor.fontSize"], 20.0);
        assert_eq!(frontend_val["showLineNumbers"], false);
        assert_eq!(frontend_val["suggestWhileTyping"], true);

        let sync_js = mgr.build_live_sync_js(&patched_flat);
        assert!(sync_js.contains("c.setTheme"));
        assert!(sync_js.contains("synthwave84"));

        // Markdown parser choice persists under `preview.markdownRenderer`.
        assert_eq!(patched_flat.markdown_renderer, "extended");
        let with_renderer = mgr
            .update_user_settings(&json!({ "markdownRenderer": "super" }))
            .expect("update markdown renderer");
        assert_eq!(with_renderer.markdown_renderer, "super");
        assert_eq!(mgr.load_user_settings().markdown_renderer, "super");
        assert_eq!(with_renderer.to_frontend_value()["markdownRenderer"], "super");
        assert_eq!(with_renderer.to_frontend_value()["preview.markdownRenderer"], "super");
        // Assistant / keyboard settings patch through their flat UI keys.
        let with_shortcuts = mgr
            .update_user_settings(&json!({
                "keybindings": "{\"Ctrl+Shift+K\":\"openFind\"}",
                "autoArrows": false,
                "arrowReplacements": "{\"->\":\"→\"}"
            }))
            .expect("update keyboard and arrow settings");
        assert_eq!(with_shortcuts.keybindings, "{\"Ctrl+Shift+K\":\"openFind\"}");
        assert!(!with_shortcuts.auto_arrows);
        assert_eq!(with_shortcuts.arrow_replacements, "{\"->\":\"→\"}");
        let reloaded = mgr.load_user_settings();
        assert_eq!(reloaded.keybindings, with_shortcuts.keybindings);
        assert!(!reloaded.auto_arrows);
        let frontend_shortcuts = reloaded.to_frontend_value();
        assert_eq!(frontend_shortcuts["keyboard.keybindings"], with_shortcuts.keybindings);
        assert_eq!(frontend_shortcuts["keybindings"], with_shortcuts.keybindings);
        assert_eq!(frontend_shortcuts["autoArrows"], false);
        assert_eq!(frontend_shortcuts["arrowReplacements"], "{\"->\":\"→\"}");
        assert_eq!(frontend_shortcuts["editor.autoArrows"], false);
        assert_eq!(frontend_shortcuts["editor.arrowReplacements"], "{\"->\":\"→\"}");
        assert_eq!(with_renderer.diagram_server, "https://kroki.io");
        assert_eq!(with_renderer.diagram_rendering, "auto");
        assert_eq!(with_renderer.plantuml_command, "plantuml");
        let local = mgr
            .update_user_settings(&json!({
                "diagramRendering": "local",
                "plantumlCommand": "C:\\tools\\plantuml.jar",
                "javaHome": "C:\\Program Files\\Eclipse Adoptium\\jdk-21"
            }))
            .expect("local diagrams");
        assert_eq!(local.diagram_rendering, "local");
        assert_eq!(local.plantuml_command, "C:\\tools\\plantuml.jar");
        assert_eq!(local.java_home, "C:\\Program Files\\Eclipse Adoptium\\jdk-21");
        assert_eq!(
            local.to_frontend_value()["javaHome"],
            "C:\\Program Files\\Eclipse Adoptium\\jdk-21"
        );
        assert_eq!(
            local.to_frontend_value()["preview.javaHome"],
            "C:\\Program Files\\Eclipse Adoptium\\jdk-21"
        );
        assert!(mgr.build_live_sync_js(&local).contains("setDiagramRendering?.(\"local\")"));
        let no_server = mgr
            .update_user_settings(&json!({ "diagramServer": "" }))
            .expect("turn diagram server off");
        assert_eq!(no_server.diagram_server, "");
        assert!(mgr.build_live_sync_js(&no_server).contains("setDiagramServer?.(\"\")"));
        assert_eq!(with_renderer.startup_behavior, "newDocument");
        let with_startup = mgr
            .update_user_settings(&json!({ "startupBehavior": "lastSession" }))
            .expect("update startup behavior");
        assert_eq!(with_startup.startup_behavior, "lastSession");
        assert_eq!(with_startup.to_frontend_value()["startupBehavior"], "lastSession");
        assert!(mgr
            .build_live_sync_js(&with_renderer)
            .contains("window.chromeUI?.setMarkdownRenderer?.(\"super\")"));
        assert!(with_renderer.supermark_caption_guidelines);
        let without_guidelines = mgr
            .update_user_settings(&json!({ "supermarkCaptionGuidelines": false }))
            .expect("disable SuperMark caption guidelines");
        assert!(!without_guidelines.supermark_caption_guidelines);
        assert_eq!(without_guidelines.to_frontend_value()["supermarkCaptionGuidelines"], false);
        assert_eq!(
            without_guidelines.to_frontend_value()["preview.supermarkCaptionGuidelines"],
            false
        );

        let with_image_folder = mgr
            .update_user_settings(&json!({ "imagePasteFolder": "images/${documentBaseName}" }))
            .expect("update image paste folder");
        assert_eq!(with_image_folder.image_paste_folder, "images/${documentBaseName}");
        assert_eq!(
            with_image_folder.to_frontend_value()["imagePasteFolder"],
            "images/${documentBaseName}"
        );
        assert_eq!(
            with_image_folder.to_frontend_value()["editor.imagePasteFolder"],
            "images/${documentBaseName}"
        );
        assert!(mgr
            .build_live_sync_js(&without_guidelines)
            .contains("window.chromeUI?.setSupermarkCaptionGuidelines?.(false)"));
    }

    #[test]
    fn persists_preview_theme_styles_and_syncs_them_to_windows() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = SettingsManager::with_dir(tmp.path());
        assert_eq!(mgr.load_user_settings().preview_theme_styles, json!({}));

        let styles = json!({ "dracula": { "h1": { "fontSize": 32, "color": "#ff79c6" } } });
        let updated = mgr
            .update_user_settings(&json!({ "previewThemeStyles": styles }))
            .expect("update preview theme styles");
        assert_eq!(updated.preview_theme_styles, styles);
        assert_eq!(mgr.load_user_settings().preview_theme_styles, styles);
        assert_eq!(updated.to_frontend_value()["previewThemeStyles"], styles);
        assert_eq!(updated.to_frontend_value()["preview.themeStyles"], styles);
        assert!(mgr
            .build_live_sync_js(&updated)
            .contains("setPreviewThemeStyles?.({\"dracula\""));
    }

    #[test]
    fn panels_are_opaque_by_default_and_old_files_are_migrated_once() {
        assert!(UserSettings::default().reduce_transparency);

        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = SettingsManager::with_dir(tmp.path());
        // A file from before revision 2: every field written out, transparency on.
        fs::write(
            mgr.settings_file_path(),
            r#"{ "editor.fontSize": 16.0, "window.reduceTransparency": false }"#,
        )
        .expect("write old settings");
        let migrated = mgr.load_user_settings();
        assert!(migrated.reduce_transparency);
        assert_eq!(migrated.font_size, 16.0);
        assert_eq!(migrated.settings_revision, SETTINGS_REVISION);

        // Turned off again by the user: saved with the current revision, so it stays off.
        let chosen = mgr
            .update_user_settings(&json!({ "reduceTransparency": false, "uiFontSize": 18.0 }))
            .expect("turn transparency back on");
        assert!(!chosen.reduce_transparency);
        assert_eq!(chosen.ui_font_size, 18.0);
        assert!(!mgr.load_user_settings().reduce_transparency);
        assert_eq!(mgr.load_user_settings().ui_font_size, 18.0);
        assert!(mgr.build_live_sync_js(&chosen).contains("setUiFontSize?.(18)"));
    }

    #[test]
    fn the_default_github_theme_pair_migrates_to_supermark_once() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = SettingsManager::with_dir(tmp.path());
        fs::write(
            mgr.settings_file_path(),
            r#"{ "editor.lightTheme": "github-light", "editor.darkTheme": "rose-pine", "meta.settingsRevision": 4 }"#,
        )
        .expect("write old settings");

        let migrated = mgr.load_user_settings();
        assert_eq!(migrated.light_theme, "supermark-light");
        assert_eq!(migrated.dark_theme, "supermark-dark");
        assert_eq!(migrated.settings_revision, SETTINGS_REVISION);
    }

    #[test]
    fn the_editor_font_defaults_to_d2coding_and_only_the_old_default_is_migrated() {
        assert_eq!(UserSettings::default().font_family, "D2Coding");

        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = SettingsManager::with_dir(tmp.path());
        fs::write(
            mgr.settings_file_path(),
            r#"{ "editor.fontFamily": "Cascadia Mono, Consolas, ui-monospace, monospace", "meta.settingsRevision": 2 }"#,
        )
        .unwrap();
        assert_eq!(mgr.load_user_settings().font_family, "D2Coding");

        // A font the user picked stays.
        fs::write(
            mgr.settings_file_path(),
            r#"{ "editor.fontFamily": "'JetBrains Mono', monospace", "meta.settingsRevision": 2 }"#,
        )
        .unwrap();
        assert_eq!(mgr.load_user_settings().font_family, "'JetBrains Mono', monospace");
    }

    #[test]
    fn theme_patch_keeps_light_dark_pairs_synchronized() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = SettingsManager::with_dir(tmp.path());

        let updated = mgr
            .update_user_settings(&json!({ "theme": "supermark-dark" }))
            .expect("select supermark-dark");
        assert_eq!(updated.light_theme, "supermark-light");
        assert_eq!(updated.dark_theme, "supermark-dark");
        assert_eq!(updated.appearance, "dark");
        assert_eq!(updated.effective_theme(), "supermark-dark");

        let switched = mgr
            .update_user_settings(&json!({ "appearance": "light" }))
            .expect("switch to light");
        assert_eq!(switched.effective_theme(), "supermark-light");
    }

    #[test]
    fn try_load_valid_user_settings_ignores_invalid_partial_json() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = SettingsManager::with_dir(tmp.path());

        assert!(mgr.try_load_valid_user_settings().is_none());

        fs::write(mgr.settings_file_path(), r#"{ "editor.fontSize": "#).unwrap();
        assert!(mgr.try_load_valid_user_settings().is_none());

        fs::write(
            mgr.settings_file_path(),
            r#"{ "editor.fontSize": 19, "editor.tabSize": 4 }"#,
        )
        .unwrap();
        let valid = mgr
            .try_load_valid_user_settings()
            .expect("valid settings JSON should parse");
        assert_eq!(valid.font_size, 19.0);
    }

    #[test]
    fn live_preview_elements_default_true_and_persist_partial_patches() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = SettingsManager::with_dir(tmp.path());

        let defaults = mgr.load_user_settings();
        assert!(defaults.live_preview_elements.tables);
        assert!(defaults.live_preview_elements.images);
        assert!(defaults.live_preview_elements.diagrams);

        let updated = mgr
            .update_user_settings(&json!({
                "editor.livePreview": true,
                "editor.livePreviewElements": {
                    "tables": false,
                    "images": true,
                    "diagrams": false
                }
            }))
            .expect("update livePreviewElements");

        assert!(updated.live_preview);
        assert!(!updated.live_preview_elements.tables);
        assert!(updated.live_preview_elements.images);
        assert!(!updated.live_preview_elements.diagrams);
        assert!(updated.live_preview_elements.math);

        let sync_js = mgr.build_live_sync_js(&updated);
        assert!(sync_js.contains("setLivePreviewElements"));
        assert!(sync_js.contains("\"tables\":false"));
        assert!(sync_js.contains("markedit-settings-synced"));
    }

    #[test]
    fn persists_external_app_paths_for_pandoc_graphviz_and_git() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = SettingsManager::with_dir(tmp.path());

        let updated = mgr
            .update_user_settings(&json!({
                "pandocCommand": "/opt/homebrew/bin/pandoc",
                "graphvizCommand": "/opt/homebrew/bin/dot",
                "gitCommand": "/opt/homebrew/bin/git",
            }))
            .expect("update external tool paths");

        assert_eq!(updated.pandoc_command, "/opt/homebrew/bin/pandoc");
        assert_eq!(updated.graphviz_command, "/opt/homebrew/bin/dot");
        assert_eq!(updated.git_command, "/opt/homebrew/bin/git");

        let reloaded = mgr.load_user_settings();
        assert_eq!(reloaded.pandoc_command, "/opt/homebrew/bin/pandoc");
        assert_eq!(reloaded.graphviz_command, "/opt/homebrew/bin/dot");
        assert_eq!(reloaded.git_command, "/opt/homebrew/bin/git");

        let frontend = reloaded.to_frontend_value();
        assert_eq!(frontend["pandocCommand"], "/opt/homebrew/bin/pandoc");
        assert_eq!(frontend["tools.pandocCommand"], "/opt/homebrew/bin/pandoc");
        assert_eq!(frontend["graphvizCommand"], "/opt/homebrew/bin/dot");
        assert_eq!(frontend["gitCommand"], "/opt/homebrew/bin/git");
    }

    #[test]
    fn system_display_font_size_matches_desktop_13px_baseline() {
        let size = system_display_font_size();
        assert!((11.0..=32.0).contains(&size));
        assert_eq!(DEFAULT_FONT_SIZE, 13.0);
    }

    #[test]
    fn persists_general_language_and_emits_live_sync() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = SettingsManager::with_dir(tmp.path());

        assert_eq!(mgr.load_user_settings().language, "system");
        for lang in ["en", "ko", "ja", "zh-Hans", "zh-Hant", "es", "fr", "de", "system"] {
            let updated = mgr
                .update_user_settings(&json!({ "language": lang }))
                .expect("update language");
            assert_eq!(updated.language, lang);
            let reloaded = mgr.load_user_settings();
            assert_eq!(reloaded.language, lang);
            let frontend = reloaded.to_frontend_value();
            assert_eq!(frontend["language"], lang);
            assert_eq!(frontend["general.language"], lang);
            let js = mgr.build_live_sync_js(&reloaded);
            assert!(js.contains(&format!("setUiLanguage?.(\"{lang}\")")));
        }

        assert_eq!(resolve_ui_language("ko-KR"), "ko");
        assert_eq!(resolve_ui_language("ja-JP"), "ja");
        assert_eq!(resolve_ui_language("zh-TW"), "zh-Hant");
        assert_eq!(resolve_ui_language("zh-CN"), "zh-Hans");
        assert_eq!(resolve_ui_language("es-ES"), "es");
        assert_eq!(resolve_ui_language("fr-FR"), "fr");
        assert_eq!(resolve_ui_language("de-DE"), "de");

        assert_eq!(map_locale_code("C"), None);
        assert_eq!(map_locale_code("C.UTF-8"), None);
        assert_eq!(map_locale_code("POSIX"), None);
        assert_eq!(map_locale_code("POSIX.UTF-8"), None);
        assert_eq!(map_locale_code("system"), None);
        assert_eq!(map_locale_code("ko_KR.UTF-8"), Some("ko"));
        assert_eq!(map_locale_code("zh_TW.UTF-8"), Some("zh-Hant"));
        assert!(crate::menu::i18n::MENU_LANGUAGES.contains(&resolve_ui_language("system")));
    }
}
