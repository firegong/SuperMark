pub mod i18n;

use crate::bridge::generated::MenuItem as UserMenuItemSpec;
use crate::bridge::WebBridge;
use crate::create_editor_window;
use crate::document::{DocumentManager, LineEndings};
use crate::extensions::ExtensionManager;
use rfd::{MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
use serde_json::json;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI32, Ordering};
use std::sync::Mutex;
use tauri::{
    menu::{CheckMenuItemBuilder, Menu, MenuBuilder, MenuItemBuilder, MenuItemKind, PredefinedMenuItem, Submenu, SubmenuBuilder},
    AppHandle, Manager, Runtime,
};

static ZOOM_PERCENT: AtomicI32 = AtomicI32::new(100);

/// Editor view state shown as checkmarks in the View menu (Edit / Hybrid View / Preview /
/// Split View, Markdown Parser, Sync Preview Scroll). The editor reports it whenever it changes and
/// when a window gains focus, so the app-wide menu reflects the focused window.
#[derive(Debug, Clone, PartialEq)]
pub struct ViewState {
    pub mode: String,
    pub renderer: String,
    pub sync_scroll: bool,
}

static VIEW_STATE: Mutex<Option<ViewState>> = Mutex::new(None);

/// Markdown parsers offered in View → Markdown Parser (id, label).
pub const MARKDOWN_PARSERS: &[(&str, &str)] = &[
    ("super", "SuperMark Format"),
    ("extended", "Extended Markdown"),
    ("gfm", "GitHub Flavored Markdown"),
    ("commonmark", "CommonMark"),
    ("micromark", "micromark"),
    ("gmarkdown", "gMarkdown"),
];

/// Parsers provided by an installed extension: (parser id, extension id).
const EXTENSION_PARSERS: &[(&str, &str)] = &[
    ("extended", "supermark-parser-extended"),
    ("gfm", "supermark-parser-gfm"),
    ("commonmark", "supermark-parser-commonmark"),
    ("micromark", "supermark-parser-micromark"),
    ("gmarkdown", "supermark-parser-gmarkdown"),
];

/// Whether View → Markdown Parser offers `parser_id` right now.
fn parser_available(parser_id: &str, extensions: Option<&ExtensionManager>) -> bool {
    if let Some(builtin) = crate::extensions::builtin_for_parser(parser_id) {
        return extensions.is_none_or(|mgr| mgr.is_builtin_enabled(builtin));
    }
    if let Some((_, extension_id)) = EXTENSION_PARSERS.iter().find(|(id, _)| *id == parser_id) {
        return extensions.is_some_and(|mgr| {
            mgr.config()
                .read()
                .installed
                .iter()
                .any(|record| record.id == *extension_id && record.is_enabled())
        });
    }
    true
}

pub const VIEW_MODES: &[&str] = &["editor", "preview", "split"];

pub fn current_view_state() -> ViewState {
    VIEW_STATE
        .lock()
        .ok()
        .and_then(|state| state.clone())
        .unwrap_or_else(|| {
            let settings = crate::settings::SettingsManager::new().load_user_settings();
            ViewState {
                mode: "editor".to_string(),
                renderer: settings.markdown_renderer,
                sync_scroll: true,
            }
        })
}

fn find_menu_item<R: Runtime>(items: Vec<MenuItemKind<R>>, id: &str) -> Option<MenuItemKind<R>> {
    for item in items {
        if item.id() == id {
            return Some(item);
        }
        if let MenuItemKind::Submenu(submenu) = &item {
            if let Some(found) = submenu.items().ok().and_then(|children| find_menu_item(children, id)) {
                return Some(found);
            }
        }
    }
    None
}

fn set_menu_checked<R: Runtime>(app: &AppHandle<R>, id: &str, checked: bool) {
    let Some(menu) = app.menu() else {
        return;
    };
    if let Some(item) = menu.items().ok().and_then(|items| find_menu_item(items, id)) {
        if let Some(check) = item.as_check_menuitem() {
            let _ = check.set_checked(checked);
        }
    }
}

/// Updates the stored view state and the View menu checkmarks.
pub fn apply_view_state<R: Runtime>(app: &AppHandle<R>, state: ViewState) {
    for mode in VIEW_MODES {
        set_menu_checked(app, &format!("view.mode.{mode}"), state.mode == *mode);
    }
    for (id, _) in MARKDOWN_PARSERS {
        set_menu_checked(app, &format!("view.parser.{id}"), state.renderer == *id);
    }
    set_menu_checked(app, "view.preview_sync", state.sync_scroll);
    if let Ok(mut stored) = VIEW_STATE.lock() {
        *stored = Some(state);
    }
}

/// Keeps the View -> Light Mode / Dark Mode checkmarks in sync with active settings.
pub fn sync_theme_mode_menu<R: Runtime>(app: &AppHandle<R>, is_dark: bool) {
    set_menu_checked(app, "view.theme.light", !is_dark);
    set_menu_checked(app, "view.theme.dark", is_dark);
}

/// Keeps all settings-backed View menu checkmarks in sync with active settings.
pub fn sync_settings_menu<R: Runtime>(app: &AppHandle<R>, settings: &crate::settings::UserSettings) {
    set_menu_checked(app, "view.line_numbers", settings.show_line_numbers);
    set_menu_checked(app, "view.active_line", settings.show_active_line_indicator);
    set_menu_checked(app, "view.line_wrapping", settings.line_wrapping);
    set_menu_checked(app, "view.invisibles", settings.invisibles_behavior != "never");
    set_menu_checked(app, "view.typewriter", settings.typewriter_mode);
    set_menu_checked(app, "view.focus", settings.focus_mode);
    sync_theme_mode_menu(app, settings.appearance == "dark");
}

/// Keeps View -> Slide Preview checkmark in sync with active preview mode.
pub fn sync_slide_preview_menu<R: Runtime>(app: &AppHandle<R>, enabled: bool) {
    set_menu_checked(app, "view.slide_preview", enabled);
}
static FLOAT_ON_TOP: AtomicBool = AtomicBool::new(false);

pub const REOPEN_ENCODINGS: &[(&str, &str)] = &[
    ("UTF-8", "UTF-8"),
    ("UTF-8-BOM", "UTF-8 with BOM"),
    ("UTF-16LE", "UTF-16 LE"),
    ("UTF-16BE", "UTF-16 BE"),
    ("EUC-KR", "Korean (EUC-KR / CP949)"),
    ("Shift_JIS", "Japanese (Shift_JIS)"),
    ("GB18030", "Chinese Simplified (GB18030)"),
    ("windows-1252", "Western (Windows-1252)"),
];

pub const PANDOC_FORMATS: &[(&str, &str)] = &[
    ("html", "HTML"),
    ("pdf", "PDF"),
    ("docx", "Word (DOCX)"),
    ("rtf", "RTF"),
    ("epub", "EPUB"),
];

pub fn build_pandoc_command(path: &Path, format: &str) -> String {
    let input_path = path.to_string_lossy();
    let out_path = path.with_extension(format);
    let output_str = out_path.to_string_lossy();
    if format == "pdf" {
        // Pandoc rejects `-t pdf`; PDF output is selected by the `.pdf` extension of `-o`.
        return format!("pandoc \"{input_path}\" -o \"{output_str}\"");
    }
    format!("pandoc \"{input_path}\" -t {format} -o \"{output_str}\"")
}

fn build_user_submenu<R: Runtime>(
    app: &AppHandle<R>,
    spec: &UserMenuItemSpec,
    idx_prefix: &str,
) -> tauri::Result<Submenu<R>> {
    let title = spec.title.as_deref().unwrap_or("Extension Menu");
    let mut sub = SubmenuBuilder::new(app, title);
    if let Some(children) = &spec.children {
        for (i, child) in children.iter().enumerate() {
            let child_prefix = format!("{idx_prefix}_{i}");
            if child.separator.unwrap_or(false) {
                sub = sub.separator();
            } else if child.children.as_ref().is_some_and(|c| !c.is_empty()) {
                let nested = build_user_submenu(app, child, &child_prefix)?;
                sub = sub.item(&nested);
            } else {
                let item_title = child.title.as_deref().unwrap_or("Action");
                let id = if let Some(action_id) = &child.action_id {
                    format!("user_ext_action.{action_id}")
                } else {
                    format!("user_ext_noop.{child_prefix}")
                };
                let mut builder = MenuItemBuilder::with_id(id, item_title);
                if let Some(accel) = format_user_accelerator(child) {
                    builder = builder.accelerator(accel);
                }
                sub = sub.item(&builder.build(app)?);
            }
        }
    }
    sub.build()
}

/// Shortcuts an extension menu item may not take: standard editing keys (an extension's
/// "Command+V" would become Ctrl+V on Windows and replace Paste) and the app's own accelerators.
fn is_reserved_accelerator(accelerator: &str) -> bool {
    const EDITING: &[&str] = &[
        "CmdOrCtrl+C", "CmdOrCtrl+V", "CmdOrCtrl+X", "CmdOrCtrl+A", "CmdOrCtrl+Z", "CmdOrCtrl+Y",
        "CmdOrCtrl+Shift+Z", "Ctrl+C", "Ctrl+V", "Ctrl+X", "Ctrl+A", "Ctrl+Z", "Ctrl+Y",
    ];
    let normalized = accelerator.to_ascii_lowercase();
    if EDITING.iter().any(|reserved| reserved.to_ascii_lowercase() == normalized) {
        return true;
    }
    app_accelerators().iter().any(|own| own.to_ascii_lowercase() == normalized)
}

/// Accelerators registered by the built-in menu (read from this file's builder calls).
fn app_accelerators() -> &'static [String] {
    static CACHE: std::sync::OnceLock<Vec<String>> = std::sync::OnceLock::new();
    CACHE.get_or_init(|| {
        let source = include_str!("mod.rs");
        let needle = concat!(".accel", "erator(\"");
        source
            .match_indices(needle)
            .filter_map(|(start, _)| {
                let rest = &source[start + needle.len()..];
                rest.find('"').map(|end| rest[..end].to_string())
            })
            .collect()
    })
}

fn format_user_accelerator(spec: &UserMenuItemSpec) -> Option<String> {
    let key = spec.key.as_ref()?.trim();
    if key.is_empty() {
        return None;
    }
    let mut parts: Vec<String> = Vec::new();
    if let Some(mods) = &spec.modifiers {
        for m in mods {
            match m.to_ascii_lowercase().as_str() {
                "command" | "cmd" | "meta" | "mod" => parts.push("CmdOrCtrl".to_string()),
                "control" | "ctrl" => parts.push("Ctrl".to_string()),
                "shift" => parts.push("Shift".to_string()),
                "option" | "alt" => parts.push("Alt".to_string()),
                _ => {}
            }
        }
    }
    parts.push(key.to_string());
    let accelerator = parts.join("+");
    if is_reserved_accelerator(&accelerator) {
        crate::diagnostics::log(&format!(
            "extension menu item {:?}: shortcut {accelerator} conflicts with a built-in shortcut and was not registered",
            spec.title
        ));
        return None;
    }
    Some(accelerator)
}

pub fn refresh_app_menu<R: Runtime>(app: &AppHandle<R>) {
    let app_handle = app.clone();
    if let Err(err) = app.run_on_main_thread(move || {
        match build_app_menu(&app_handle) {
            Ok(menu) => {
                if let Err(err) = app_handle.set_menu(menu) {
                    crate::diagnostics::log(&format!("refresh_app_menu set_menu failed: {err}"));
                } else {
                    apply_view_state(&app_handle, current_view_state());
                    crate::windows_theme::reattach_after_menu_refresh(&app_handle);
                }
            }
            Err(err) => {
                crate::diagnostics::log(&format!("refresh_app_menu build_app_menu failed: {err}"));
            }
        }
    }) {
        crate::diagnostics::log(&format!("refresh_app_menu run_on_main_thread failed: {err}"));
    }
}

pub fn build_app_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let lang = i18n::active_menu_language();
    let mt = |key: &'static str| i18n::translate_menu(lang, key);

    let app_menu = SubmenuBuilder::new(app, "SuperMark-Edit")
        .item(&MenuItemBuilder::with_id("app.about", mt("About SuperMark-Edit")).build(app)?)
        .item(&MenuItemBuilder::with_id("app.updates", mt("Check for Updates...")).build(app)?)
        .separator()
        .item(
            &MenuItemBuilder::with_id("app.settings", mt("Settings..."))
                .accelerator("CmdOrCtrl+,")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("app.open_settings_file", mt("Open settings.json..."))
                .build(app)?,
        )
        .separator()
        .item(
            &MenuItemBuilder::with_id("app.quit", mt("Quit SuperMark-Edit"))
                .accelerator("CmdOrCtrl+Q")
                .build(app)?,
        )
        .build()?;

    let mut recent_builder = SubmenuBuilder::new(app, mt("Open Recent"));
    let recent_paths = app
        .try_state::<DocumentManager>()
        .map(|mgr| mgr.recent_paths_strings())
        .unwrap_or_default();

    if recent_paths.is_empty() {
        recent_builder = recent_builder.item(
            &MenuItemBuilder::with_id("file.recent_empty", mt("No Recent Documents"))
                .enabled(false)
                .build(app)?,
        );
    } else {
        for (idx, path_str) in recent_paths.iter().take(10).enumerate() {
            let label = Path::new(path_str)
                .file_name()
                .and_then(|n| n.to_str())
                .map(|name| format!("{}. {} — {}", idx + 1, name, path_str))
                .unwrap_or_else(|| format!("{}. {}", idx + 1, path_str));
            recent_builder = recent_builder.item(
                &MenuItemBuilder::with_id(format!("file.recent.{path_str}"), label).build(app)?,
            );
        }
    }
    let recent_submenu = recent_builder
        .separator()
        .item(&MenuItemBuilder::with_id("file.clear_recents", mt("Clear Menu")).build(app)?)
        .build()?;

    let mut reopen_enc_builder = SubmenuBuilder::new(app, mt("Reopen with Encoding"));
    for (enc_id, enc_label) in REOPEN_ENCODINGS {
        reopen_enc_builder = reopen_enc_builder.item(
            &MenuItemBuilder::with_id(format!("file.reopen_encoding.{enc_id}"), *enc_label)
                .build(app)?,
        );
    }
    let reopen_encoding_submenu = reopen_enc_builder.build()?;

    let versions_submenu = SubmenuBuilder::new(app, mt("Version History"))
        .item(
            &MenuItemBuilder::with_id("file.versions.browse", mt("Browse Local Versions..."))
                .build(app)?,
        )
        .separator()
        .item(
            &MenuItemBuilder::with_id("file.versions.delete", mt("Delete Local Versions..."))
                .build(app)?,
        )
        .build()?;

    let copy_path_submenu = SubmenuBuilder::new(app, mt("Copy Path"))
        .item(&MenuItemBuilder::with_id("file.copy_file_path", mt("Copy File Path")).build(app)?)
        .item(&MenuItemBuilder::with_id("file.copy_folder_path", mt("Copy Folder Path")).build(app)?)
        .build()?;

    let mut pandoc_builder = SubmenuBuilder::new(app, mt("Copy Pandoc Command"));
    for (fmt_id, fmt_label) in PANDOC_FORMATS {
        pandoc_builder = pandoc_builder.item(
            &MenuItemBuilder::with_id(format!("file.pandoc.{fmt_id}"), *fmt_label).build(app)?,
        );
    }
    let pandoc_submenu = pandoc_builder
        .separator()
        // (MarkEdit wiki link removed)
        .build()?;

    let mut export_builder = SubmenuBuilder::new(app, mt("Export"))
        .item(&MenuItemBuilder::with_id("file.exportPdf", mt("PDF...")).build(app)?)
        .item(&MenuItemBuilder::with_id("file.exportPng", mt("PNG...")).build(app)?)
        .item(&MenuItemBuilder::with_id("file.exportJpg", mt("JPG...")).build(app)?)
        .item(&MenuItemBuilder::with_id("file.exportHtml", mt("HTML...")).build(app)?);

    let exporter_items = app
        .try_state::<DocumentManager>()
        .map(|mgr| mgr.exporter_menu_items())
        .unwrap_or_default();
    if !exporter_items.is_empty() {
        export_builder = export_builder.separator();
        for exp in &exporter_items {
            let label = format!("{}...", exp.name.trim_end_matches("..."));
            export_builder = export_builder.item(
                &MenuItemBuilder::with_id(format!("file.export_ext.{}", exp.id), label).build(app)?,
            );
        }
    }
    let export_submenu = export_builder.build()?;

    let file_menu = SubmenuBuilder::new(app, mt("File"))
        .item(
            &MenuItemBuilder::with_id("file.new", mt("New"))
                .accelerator("CmdOrCtrl+N")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("file.new_from_clipboard", mt("New File from Clipboard"))
                .accelerator("CmdOrCtrl+Shift+N")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("file.new_from_template", mt("New from Template..."))
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("file.open", mt("Open..."))
                .accelerator("CmdOrCtrl+O")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("file.open_folder", mt("Open Folder..."))
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("file.open_git_repo", mt("Open from Git Server..."))
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("file.open_textbundle", mt("Open TextBundle..."))
                .build(app)?,
        )
        .item(
            &CheckMenuItemBuilder::with_id(
                "file.autosave",
                mt("Auto Save"),
            )
            .checked(crate::settings::SettingsManager::new().load_user_settings().autosave)
            .build(app)?,
        )
        .item(&recent_submenu)
        .item(&reopen_encoding_submenu)
        .separator()
        .item(
            &MenuItemBuilder::with_id("file.close", mt("Fold Close"))
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("file.save", mt("Save"))
                .accelerator("CmdOrCtrl+S")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("file.save_as", mt("Save As..."))
                .accelerator("CmdOrCtrl+Shift+S")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("file.save_all", mt("Save All"))
                .build(app)?,
        )
        .item(&MenuItemBuilder::with_id("file.revert", mt("Revert to Saved")).build(app)?)
        .item(&versions_submenu)
        .separator()
        .item(
            &MenuItemBuilder::with_id("file.reveal_in_folder", mt("Reveal in File Manager"))
                .build(app)?,
        )
        .item(&copy_path_submenu)
        .item(&pandoc_submenu)
        .item(&export_submenu)
        .separator()
        .item(
            &MenuItemBuilder::with_id("file.print", mt("Print..."))
                .accelerator("CmdOrCtrl+P")
                .build(app)?,
        )
        .separator()
        .item(&MenuItemBuilder::with_id("file.exit", mt("Exit")).build(app)?)
        .build()?;

    let find_submenu = SubmenuBuilder::new(app, mt("Find"))
        .item(
            &shortcut_item("edit.find", mt("Find..."), "Ctrl+F")
                .build(app)?,
        )
        .item(
            &shortcut_item("edit.replace", mt("Find and Replace..."), "Ctrl+H")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("edit.find_next", mt("Find Next"))
                .accelerator("F3")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("edit.find_previous", mt("Find Previous"))
                .accelerator("Shift+F3")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("edit.find_selection", mt("Use Selection for Find"))
                .accelerator("CmdOrCtrl+E")
                .build(app)?,
        )
        .separator()
        .item(
            &MenuItemBuilder::with_id("edit.select_next_occurrence", mt("Select Next Occurrence"))
                .accelerator("CmdOrCtrl+D")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("edit.select_all_occurrences", mt("Select All Occurrences"))
                .build(app)?,
        )
        .separator()
        .item(
            &MenuItemBuilder::with_id("edit.scroll_to_selection", mt("Scroll to Selection"))
                .accelerator("CmdOrCtrl+J")
                .build(app)?,
        )
        .build()?;

    let selection_lines_submenu = SubmenuBuilder::new(app, mt("Selection & Lines"))
        .item(
            &MenuItemBuilder::with_id("edit.expand_selection", mt("Expand Selection"))
                .accelerator("CmdOrCtrl+Shift+Up")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("edit.shrink_selection", mt("Shrink Selection"))
                .accelerator("CmdOrCtrl+Shift+Down")
                .build(app)?,
        )
        .item(&MenuItemBuilder::with_id("edit.select_line", mt("Select Line")).build(app)?)
        .separator()
        .item(
            &shortcut_item("edit.move_line_up", mt("Move Line Up"), "Alt+Up")
                .build(app)?,
        )
        .item(
            &shortcut_item("edit.move_line_down", mt("Move Line Down"), "Alt+Down")
                .build(app)?,
        )
        .item(
            &shortcut_item("edit.copy_line_up", mt("Copy Line Up"), "Shift+Alt+Up")
                .build(app)?,
        )
        .item(
            &shortcut_item("edit.copy_line_down", mt("Copy Line Down"), "Shift+Alt+Down")
                .build(app)?,
        )
        .item(&shortcut_item("edit.delete_line", mt("Delete Line"), "Ctrl+Shift+K").build(app)?)
        .item(&MenuItemBuilder::with_id("edit.insert_blank_line", mt("Insert Blank Line")).build(app)?)
        .item(&shortcut_item("edit.split_line", mt("Split Line"), "Ctrl+Enter").build(app)?)
        .separator()
        .item(
            &shortcut_item("edit.indent_more", mt("Indent More"), "Ctrl+]")
                .build(app)?,
        )
        .item(
            &shortcut_item("edit.indent_less", mt("Indent Less"), "Ctrl+[")
                .build(app)?,
        )
        .separator()
        .item(
            &shortcut_item("edit.toggle_comment", mt("Toggle Line Comment"), "Ctrl+/")
                .build(app)?,
        )
        .item(
            &shortcut_item("edit.toggle_block_comment", mt("Toggle Block Comment"), "Shift+Alt+A")
                .build(app)?,
        )
        .separator()
        .item(
            &MenuItemBuilder::with_id("edit.format_document", mt("Format Document"))
                .accelerator("Shift+Alt+F")
                .build(app)?,
        )
        .build()?;

    let font_submenu = SubmenuBuilder::new(app, mt("Font"))
        .item(&MenuItemBuilder::with_id("edit.font.customize", mt("Customize Font...")).build(app)?)
        .separator()
        .item(
            &MenuItemBuilder::with_id("edit.font.bigger", mt("Bigger"))
                .accelerator("CmdOrCtrl+Shift+=")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("edit.font.smaller", mt("Smaller"))
                .accelerator("CmdOrCtrl+Shift+-")
                .build(app)?,
        )
        .item(&MenuItemBuilder::with_id("edit.font.reset", mt("Reset Font Size")).build(app)?)
        .build()?;

    let toc_submenu = SubmenuBuilder::new(app, mt("Table of Contents"))
        .item(
            &shortcut_item("view.toc", mt("Show Table of Contents"), "Ctrl+Shift+O")
                .build(app)?,
        )
        .separator()
        .item(
            &shortcut_item("go.prev_section", mt("Select Previous Section"), "Ctrl+Up")
                .build(app)?,
        )
        .item(
            &shortcut_item("go.next_section", mt("Select Next Section"), "Ctrl+Down")
                .build(app)?,
        )
        .build()?;

    let edit_menu = SubmenuBuilder::new(app, mt("Edit"))
        .item(
            &MenuItemBuilder::with_id("edit.undo", mt("Undo"))
                .accelerator("CmdOrCtrl+Z")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("edit.redo", mt("Redo"))
                .accelerator("CmdOrCtrl+Y")
                .build(app)?,
        )
        .separator()
        .item(&PredefinedMenuItem::cut(app, Some(mt("Cut")))?)
        .item(&PredefinedMenuItem::copy(app, Some(mt("Copy")))?)
        .item(&PredefinedMenuItem::paste(app, Some(mt("Paste")))?)
        .item(&PredefinedMenuItem::select_all(app, Some(mt("Select All")))?)
        .separator()
        .item(&find_submenu)
        .item(&selection_lines_submenu)
        .item(&font_submenu)
        .item(&toc_submenu)
        .separator()
        .item(&MenuItemBuilder::with_id("edit.read_only", mt("Toggle Read Only Mode")).build(app)?)
        .separator()
        .item(
            &shortcut_item("view.stats", mt("Statistics..."), "Ctrl+Shift+I")
                .build(app)?,
        )
        .build()?;

    let headers_submenu = SubmenuBuilder::new(app, mt("Headings"))
        .item(
            &MenuItemBuilder::with_id("format.h1", mt("Heading 1"))
                .accelerator("CmdOrCtrl+1")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("format.h2", mt("Heading 2"))
                .accelerator("CmdOrCtrl+2")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("format.h3", mt("Heading 3"))
                .accelerator("CmdOrCtrl+3")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("format.h4", mt("Heading 4"))
                .accelerator("CmdOrCtrl+4")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("format.h5", mt("Heading 5"))
                .accelerator("CmdOrCtrl+5")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("format.h6", mt("Heading 6"))
                .accelerator("CmdOrCtrl+6")
                .build(app)?,
        )
        .build()?;

    // SuperMark Format categorized submenus
    let text_format_submenu = SubmenuBuilder::new(app, mt("Text"))
        .item(&MenuItemBuilder::with_id("format.subscript", mt("Subscript")).build(app)?)
        .item(&MenuItemBuilder::with_id("format.superscript", mt("Superscript")).build(app)?)
        .item(&MenuItemBuilder::with_id("format.highlight", mt("Highlight")).build(app)?)
        .item(&MenuItemBuilder::with_id("format.underline", mt("Underline")).build(app)?)
        .build()?;

    let blocks_submenu = SubmenuBuilder::new(app, mt("Blocks"))
        .item(&MenuItemBuilder::with_id("format.callout", mt("Callout")).build(app)?)
        .item(&MenuItemBuilder::with_id("format.fenced_div", mt("Fenced Div")).build(app)?)
        .item(&MenuItemBuilder::with_id("format.tabset", mt("Tab Set")).build(app)?)
        .item(&MenuItemBuilder::with_id("format.page_break", mt("Page Break")).build(app)?)
        .build()?;

    let links_submenu = SubmenuBuilder::new(app, mt("Links"))
        .item(&MenuItemBuilder::with_id("format.wikilink", mt("Wikilink")).build(app)?)
        .item(&MenuItemBuilder::with_id("format.footnote", mt("Footnote")).build(app)?)
        .item(&MenuItemBuilder::with_id("format.toc", mt("Table of Contents")).build(app)?)
        .item(&MenuItemBuilder::with_id("format.crossref", mt("Cross Reference")).build(app)?)
        .build()?;

    let advanced_submenu = SubmenuBuilder::new(app, mt("Advanced"))
        .item(&MenuItemBuilder::with_id("format.variable", mt("Variable Substitution")).build(app)?)
        .item(&MenuItemBuilder::with_id("format.include", mt("File Inclusion")).build(app)?)
        .item(&MenuItemBuilder::with_id("format.keyboard", mt("Keyboard Key")).build(app)?)
        .item(&MenuItemBuilder::with_id("format.exec_chunk", mt("Execution Chunk")).build(app)?)
        .item(&MenuItemBuilder::with_id("format.render_chunk", mt("Diagram Chunk")).build(app)?)
        .item(&MenuItemBuilder::with_id("format.math_number", mt("Math Numbering")).build(app)?)
        .item(&MenuItemBuilder::with_id("format.def_list", mt("Definition List")).build(app)?)
        .build()?;

    let format_menu = SubmenuBuilder::new(app, mt("Format"))
        .item(&headers_submenu)
        .separator()
        .item(
            &MenuItemBuilder::with_id("format.bold", mt("Bold"))
                .accelerator("CmdOrCtrl+B")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("format.italic", mt("Italic"))
                .accelerator("CmdOrCtrl+I")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("format.strikethrough", mt("Strikethrough"))
                .accelerator("CmdOrCtrl+Shift+X")
                .build(app)?,
        )
        .separator()
        .item(
            &MenuItemBuilder::with_id("format.bullet", mt("Bullet List"))
                .accelerator("CmdOrCtrl+L")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("format.numbering", mt("Numbered List"))
                .accelerator("CmdOrCtrl+Shift+L")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("format.todo", mt("Todo List"))
                .accelerator("CmdOrCtrl+Shift+T")
                .build(app)?,
        )
        .separator()
        .item(&MenuItemBuilder::with_id("format.inline_code", mt("Inline Code")).build(app)?)
        .item(
            &MenuItemBuilder::with_id("format.code_block", mt("Code Block"))
                .accelerator("CmdOrCtrl+Shift+C")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("format.inline_math", mt("Inline Math"))
                .accelerator("CmdOrCtrl+Shift+E")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("format.math_block", mt("Math Block"))
                .accelerator("CmdOrCtrl+Shift+M")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("format.blockquote", mt("Blockquote"))
                .accelerator("CmdOrCtrl+Shift+Q")
                .build(app)?,
        )
        .separator()
        .item(
            &MenuItemBuilder::with_id("format.link", mt("Insert Hyperlink"))
                .accelerator("CmdOrCtrl+K")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("format.image", mt("Insert Image"))
                .accelerator("CmdOrCtrl+Shift+G")
                .build(app)?,
        )
        .item(&MenuItemBuilder::with_id("format.table", mt("Insert Table")).build(app)?)
        .item(&MenuItemBuilder::with_id("format.hr", mt("Horizontal Rule")).build(app)?)
        .separator()
        .item(&text_format_submenu)
        .item(&blocks_submenu)
        .item(&links_submenu)
        .item(&advanced_submenu)
        .build()?;

    let line_endings_submenu = SubmenuBuilder::new(app, mt("Line Endings"))
        .item(&MenuItemBuilder::with_id("view.le_crlf", "Windows (CRLF)").build(app)?)
        .item(&MenuItemBuilder::with_id("view.le_lf", "Unix / macOS (LF)").build(app)?)
        .item(&MenuItemBuilder::with_id("view.le_cr", "Classic Mac (CR)").build(app)?)
        .build()?;

    // View controls that used to be floating buttons in the page live here as native check
    // items, so the window shows only the editor and preview.
    let view_state = current_view_state();
    let mut parser_builder = SubmenuBuilder::new(app, mt("Markdown Parser"));
    let extensions = app.try_state::<DocumentManager>().map(|mgr| mgr.extensions().clone());
    for (id, label) in MARKDOWN_PARSERS {
        // Parsers from built-in or installed extensions are listed only while those are enabled.
        if !parser_available(id, extensions.as_ref()) {
            continue;
        }
        parser_builder = parser_builder.item(
            &CheckMenuItemBuilder::with_id(format!("view.parser.{id}"), *label)
                .checked(view_state.renderer == *id)
                .build(app)?,
        );
    }
    let parser_submenu = parser_builder.build()?;

    let view_menu = SubmenuBuilder::new(app, mt("View"))
        .item(
            &CheckMenuItemBuilder::with_id("view.mode.editor", mt("Edit"))
                .checked(view_state.mode == "editor")
                .build(app)?,
        )
        .item(
            &CheckMenuItemBuilder::with_id("view.mode.preview", mt("Preview"))
                .accelerator("CmdOrCtrl+Shift+V")
                .checked(view_state.mode == "preview")
                .build(app)?,
        )
        .item(
            &CheckMenuItemBuilder::with_id("view.mode.split", mt("Split View"))
                .accelerator("CmdOrCtrl+Shift+P")
                .checked(view_state.mode == "split")
                .build(app)?,
        )
        .separator()
        .item(&parser_submenu)
        .item(
            &CheckMenuItemBuilder::with_id("view.preview_sync", mt("Sync Preview Scroll"))
                .checked(view_state.sync_scroll)
                .build(app)?,
        )
        .item(&MenuItemBuilder::with_id("view.preview_copy_html", mt("Copy Preview HTML")).build(app)?)
        .item(
            &CheckMenuItemBuilder::with_id("view.slide_preview", mt("Slide Preview"))
                .checked(false)
                .build(app)?,
        )
        .separator()
        .item(&MenuItemBuilder::with_id("view.toc", mt("Table of Contents")).build(app)?)
        .item(&MenuItemBuilder::with_id("view.stats", mt("Document Statistics")).build(app)?)
        .item(&MenuItemBuilder::with_id("view.knowledge_graph", mt("Knowledge Graph...")).build(app)?)
        .item(&MenuItemBuilder::with_id("view.reference_pane", mt("Toggle Reference Note Pane")).build(app)?)
        .item(&MenuItemBuilder::with_id("view.diagnostics", mt("Workspace Link & Asset Check...")).build(app)?)
        .separator()
        .item(&CheckMenuItemBuilder::with_id("view.line_numbers", mt("Toggle Line Numbers")).checked(crate::settings::SettingsManager::new().load_user_settings().show_line_numbers).build(app)?)
        .item(&CheckMenuItemBuilder::with_id("view.active_line", mt("Toggle Active Line Indicator")).checked(crate::settings::SettingsManager::new().load_user_settings().show_active_line_indicator).build(app)?)
        .item(&CheckMenuItemBuilder::with_id("view.line_wrapping", mt("Toggle Line Wrapping")).checked(crate::settings::SettingsManager::new().load_user_settings().line_wrapping).build(app)?)
        .item(&CheckMenuItemBuilder::with_id("view.invisibles", mt("Toggle Invisible Characters")).checked(crate::settings::SettingsManager::new().load_user_settings().invisibles_behavior != "never").build(app)?)
        .item(&CheckMenuItemBuilder::with_id("view.typewriter", mt("Toggle Typewriter Mode")).checked(crate::settings::SettingsManager::new().load_user_settings().typewriter_mode).build(app)?)
        .item(&CheckMenuItemBuilder::with_id("view.focus", mt("Toggle Focus Mode")).checked(crate::settings::SettingsManager::new().load_user_settings().focus_mode).build(app)?)
        .separator()
        .item(&CheckMenuItemBuilder::with_id("view.theme.light", mt("Light Mode")).checked(crate::settings::SettingsManager::new().load_user_settings().appearance != "dark").build(app)?)
        .item(&CheckMenuItemBuilder::with_id("view.theme.dark", mt("Dark Mode")).checked(crate::settings::SettingsManager::new().load_user_settings().appearance == "dark").build(app)?)
        .separator()
        .item(
            &MenuItemBuilder::with_id("view.zoom_in", mt("Zoom In"))
                .accelerator("CmdOrCtrl+=")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("view.zoom_out", mt("Zoom Out"))
                .accelerator("CmdOrCtrl+-")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("view.zoom_reset", mt("Actual Size"))
                .accelerator("CmdOrCtrl+0")
                .build(app)?,
        )
        .separator()
        .item(
            &MenuItemBuilder::with_id("view.fullscreen", mt("Toggle Full Screen"))
                .accelerator("F11")
                .build(app)?,
        )
        .separator()
        .item(
            &MenuItemBuilder::with_id("view.toggle_sidebar", mt("Toggle Sidebar"))
                .accelerator("CmdOrCtrl+Shift+B")
                .build(app)?,
        )
        .separator()
        .item(&line_endings_submenu)
        .build()?;

    let go_menu = SubmenuBuilder::new(app, mt("Go"))
        .item(&MenuItemBuilder::with_id("go.back", mt("Go Back")).build(app)?)
        .item(
            &shortcut_item("edit.goto_line", mt("Go to Line..."), "Ctrl+G")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("go.header", mt("Go to Header..."))
                .accelerator("CmdOrCtrl+Shift+H")
                .build(app)?,
        )
        .separator()
        .item(&MenuItemBuilder::with_id("go.prev_section", mt("Previous Section")).build(app)?)
        .item(&MenuItemBuilder::with_id("go.next_section", mt("Next Section")).build(app)?)
        .build()?;

    let mut extensions_builder = SubmenuBuilder::new(app, mt("Extensions"))
        .item(
            &MenuItemBuilder::with_id("extensions.manage", mt("Manage Theme...")).build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("extensions.manage_parsers", mt("Manage Parsers...")).build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("extensions.manage_exporters", mt("Manage Exporters...")).build(app)?,
        )
        .item(&MenuItemBuilder::with_id("extensions.check_updates", mt("Check for Updates...")).build(app)?)
        .item(
            &MenuItemBuilder::with_id("extensions.install_url", mt("Install Extension from URL..."))
                .build(app)?,
        )
        .separator()
        .item(
            &MenuItemBuilder::with_id("extensions.open_folder", mt("Open Extensions Folder"))
                .build(app)?,
        )
        .item(&MenuItemBuilder::with_id("extensions.reload", mt("Reload Extensions")).build(app)?);

    let user_items = app
        .try_state::<DocumentManager>()
        .map(|mgr| mgr.user_menu_items())
        .unwrap_or_default();
    if !user_items.is_empty() {
        extensions_builder = extensions_builder.separator();
        for (idx, spec) in user_items.iter().enumerate() {
            let prefix = format!("u_{idx}");
            if spec.separator.unwrap_or(false) {
                extensions_builder = extensions_builder.separator();
            } else if spec.children.as_ref().is_some_and(|c| !c.is_empty()) {
                let sub = build_user_submenu(app, spec, &prefix)?;
                extensions_builder = extensions_builder.item(&sub);
            } else {
                let title = spec.title.as_deref().unwrap_or("Extension Action");
                let id = if let Some(action_id) = &spec.action_id {
                    format!("user_ext_action.{action_id}")
                } else {
                    format!("user_ext_noop.{prefix}")
                };
                let mut builder = MenuItemBuilder::with_id(id, title);
                if let Some(accel) = format_user_accelerator(spec) {
                    builder = builder.accelerator(accel);
                }
                extensions_builder = extensions_builder.item(&builder.build(app)?);
            }
        }
    }
    let extensions_menu = extensions_builder.build()?;

    let window_menu = SubmenuBuilder::new(app, mt("Window"))
        .item(
            &MenuItemBuilder::with_id("window.minimize", mt("Minimize"))
                .build(app)?,
        )
        .item(&MenuItemBuilder::with_id("window.zoom", mt("Zoom")).build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id("window.float_on_top", mt("Toggle Float on Top")).build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id("window.front", mt("Bring All to Front")).build(app)?)
        .build()?;

    let help_menu = SubmenuBuilder::new(app, mt("Help"))
        .item(&MenuItemBuilder::with_id("help.manual", mt("User Manual...")).build(app)?)
        .item(&MenuItemBuilder::with_id("help.homepage", mt("SuperMark-Edit Home Page")).build(app)?)
        .item(&MenuItemBuilder::with_id("help.releases", mt("Version History & Releases")).build(app)?)
        .item(&MenuItemBuilder::with_id("help.issue", mt("Report an Issue...")).build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id("help.licenses", mt("Licenses...")).build(app)?)
        .build()?;

    MenuBuilder::new(app)
        .items(&[
            &app_menu,
            &file_menu,
            &edit_menu,
            &format_menu,
            &view_menu,
            &go_menu,
            &extensions_menu,
            &window_menu,
            &help_menu,
        ])
        .build()
}

/// Resolves Help menu external URLs according to the active UI language (`en`, `ko`, `ja`,
/// `zh-Hans`, `zh-Hant`, `es`, `fr`, `de`, or `system`).
pub fn help_url_for_language(menu_id: &str, lang: &str) -> Option<&'static str> {
    let resolved = crate::settings::resolve_ui_language(lang);
    match menu_id {
        "help.manual" => Some(match resolved {
            "ko" => "https://github.com/firegong/SuperMark/blob/main/manual/ko/README.md",
            "ja" => "https://github.com/firegong/SuperMark/blob/main/manual/ja/README.md",
            "zh-Hans" => "https://github.com/firegong/SuperMark/blob/main/manual/zh-CN/README.md",
            "zh-Hant" => "https://github.com/firegong/SuperMark/blob/main/manual/zh-TW/README.md",
            "es" => "https://github.com/firegong/SuperMark/blob/main/manual/es/README.md",
            "fr" => "https://github.com/firegong/SuperMark/blob/main/manual/fr/README.md",
            "de" => "https://github.com/firegong/SuperMark/blob/main/manual/de/README.md",
            _ => "https://github.com/firegong/SuperMark/blob/main/manual/README.md",
        }),
        "help.homepage" => Some(match resolved {
            "ko" => "https://github.com/firegong/SuperMark/blob/main/README.ko.md",
            "ja" => "https://github.com/firegong/SuperMark/blob/main/README.ja.md",
            "zh-Hans" => "https://github.com/firegong/SuperMark/blob/main/README.zh-CN.md",
            "zh-Hant" => "https://github.com/firegong/SuperMark/blob/main/README.zh-TW.md",
            "es" => "https://github.com/firegong/SuperMark/blob/main/README.es.md",
            "fr" => "https://github.com/firegong/SuperMark/blob/main/README.fr.md",
            "de" => "https://github.com/firegong/SuperMark/blob/main/README.de.md",
            _ => "https://github.com/firegong/SuperMark",
        }),
        "help.releases" => Some(crate::updates::RELEASES_PAGE),
        "help.issue" => Some("https://github.com/firegong/SuperMark/issues"),
        _ => None,
    }
}

pub fn menu_id_to_web_script(menu_id: &str) -> Option<String> {
    if let Some(action_id) = menu_id.strip_prefix("user_ext_action.") {
        return Some(WebBridge::format_call(
            "api",
            "handleMainMenuAction",
            Some(json!({ "id": action_id })),
        ));
    }

    if let Some(exporter_id) = menu_id.strip_prefix("file.export_ext.") {
        return Some(WebBridge::format_chrome_call(
            "runExporterExtension",
            Some(json!(exporter_id)),
        ));
    }

    match menu_id {
        "app.about" => Some(WebBridge::format_chrome_call(
            "openAbout",
            Some(json!({ "version": env!("CARGO_PKG_VERSION"), "author": "firegong" })),
        )),
        "help.licenses" => Some(WebBridge::format_chrome_call(
            "openLicenses",
            Some(json!({
                "version": env!("CARGO_PKG_VERSION"),
                "licensesText": crate::licenses::all_licenses_text(),
            })),
        )),
        "app.settings" => Some(WebBridge::format_chrome_call(
            "openSettings",
            Some(json!("general")),
        )),
        "edit.font.customize" => Some(WebBridge::format_chrome_call(
            "openSettings",
            Some(json!("editor")),
        )),
        "file.new" => Some(WebBridge::reset_editor("")), 
        "file.close" => Some("if (window.chromeUI?.closeWorkspaceFolder) { window.chromeUI.closeWorkspaceFolder(); } else { window.__markeditCloseFolder?.(); }".to_string()),
        "file.save" => Some(
            "window.__TAURI_INTERNALS__?.invoke('save_document_content', { text: window.webModules?.core?.getEditorText?.() ?? '', saveAs: false });"
                .to_string(),
        ),
        "file.save_as" => Some(
            "window.__TAURI_INTERNALS__?.invoke('save_document_content', { text: window.webModules?.core?.getEditorText?.() ?? '', saveAs: true });"
                .to_string(),
        ),
        "file.versions.browse" => Some(WebBridge::format_chrome_call("openVersionHistory", None)),
        // The preview pane scrolls inside the window, so native print would capture only the
        // visible part. The frontend lays the whole document out before exporting.
        "file.new_from_template" => Some("window.chromeUI?.openTemplatesModal?.();".to_string()),
        "file.exportPdf" => Some("window.chromeUI?.exportPdf?.();".to_string()),
        "file.exportPng" => Some("window.chromeUI?.exportPng?.();".to_string()),
        "file.exportJpg" => Some("window.chromeUI?.exportJpg?.();".to_string()),
        "file.exportHtml" => Some("window.chromeUI?.exportHtml?.();".to_string()),
        "file.exportDocx" => Some("window.chromeUI?.exportWithPandoc?.('docx');".to_string()),
        "file.exportEpub" => Some("window.chromeUI?.exportWithPandoc?.('epub');".to_string()),
        "file.exportHwpx" => Some("window.chromeUI?.exportWithPandoc?.('hwpx');".to_string()),
        "file.exportPages" => Some("window.chromeUI?.exportWithPandoc?.('pages');".to_string()),
        "file.exportPandocHtml" => Some("window.chromeUI?.exportWithPandoc?.('html');".to_string()),
        "edit.undo" => Some(WebBridge::format_call("history", "undo", None)),
        "edit.redo" => Some(WebBridge::format_call("history", "redo", None)),
        "edit.find" => Some(WebBridge::format_chrome_call("openFindBar", Some(json!(false)))),
        "edit.replace" => Some(WebBridge::format_chrome_call("openFindBar", Some(json!(true)))),
        "edit.find_next" => Some(
            "(function(){ const input = document.querySelector('.markedit-chrome-findbar-input'); const q = (input && input.value) || window.webModules?.selection?.getText?.() || ''; if (q) { window.webModules?.search?.findNext?.({ search: q }); } else { window.chromeUI?.openFindBar?.(false); } })();".to_string(),
        ),
        "edit.find_previous" => Some(
            "(function(){ const input = document.querySelector('.markedit-chrome-findbar-input'); const q = (input && input.value) || window.webModules?.selection?.getText?.() || ''; if (q) { window.webModules?.search?.findPrevious?.({ search: q }); } else { window.chromeUI?.openFindBar?.(false); } })();".to_string(),
        ),
        "edit.find_selection" => Some(
            "(function(){ const sel = window.webModules?.selection?.getText?.() || ''; window.chromeUI?.openFindBar?.(false); const input = document.querySelector('.markedit-chrome-findbar-input'); if (input && sel) { input.value = sel; input.dispatchEvent(new Event('input', { bubbles: true })); } })();".to_string(),
        ),
        "edit.select_next_occurrence" => {
            Some(WebBridge::format_call("search", "selectNextOccurrence", None))
        }
        "edit.select_all_occurrences" => {
            Some(WebBridge::format_call("search", "selectAllOccurrences", None))
        }
        "edit.scroll_to_selection" => {
            Some(WebBridge::format_call("selection", "scrollToSelection", None))
        }
        "edit.goto_line" => Some(WebBridge::format_chrome_call("openGotoLine", None)),
        "edit.expand_selection" => Some(WebBridge::format_call(
            "format",
            "performEditCommand",
            Some(json!({ "command": "expandSelection" })),
        )),
        "edit.shrink_selection" => Some(WebBridge::format_call(
            "format",
            "performEditCommand",
            Some(json!({ "command": "shrinkSelection" })),
        )),
        "edit.select_line" => Some(WebBridge::format_call(
            "format",
            "performEditCommand",
            Some(json!({ "command": "selectLine" })),
        )),
        "edit.move_line_up" => Some(WebBridge::format_call(
            "format",
            "performEditCommand",
            Some(json!({ "command": "moveLineUp" })),
        )),
        "edit.move_line_down" => Some(WebBridge::format_call(
            "format",
            "performEditCommand",
            Some(json!({ "command": "moveLineDown" })),
        )),
        "edit.copy_line_up" => Some(WebBridge::format_call(
            "format",
            "performEditCommand",
            Some(json!({ "command": "copyLineUp" })),
        )),
        "edit.copy_line_down" => Some(WebBridge::format_call(
            "format",
            "performEditCommand",
            Some(json!({ "command": "copyLineDown" })),
        )),
        "edit.indent_more" => Some(WebBridge::format_call(
            "format",
            "performEditCommand",
            Some(json!({ "command": "indentMore" })),
        )),
        "edit.indent_less" => Some(WebBridge::format_call(
            "format",
            "performEditCommand",
            Some(json!({ "command": "indentLess" })),
        )),
        "edit.toggle_comment" => Some(WebBridge::format_call(
            "format",
            "performEditCommand",
            Some(json!({ "command": "toggleLineComment" })),
        )),
        "edit.toggle_block_comment" => Some(WebBridge::format_call(
            "format",
            "performEditCommand",
            Some(json!({ "command": "toggleBlockComment" })),
        )),
        "edit.delete_line" => Some(WebBridge::format_call(
            "format",
            "performEditCommand",
            Some(json!({ "command": "deleteLine" })),
        )),
        "edit.insert_blank_line" => Some(WebBridge::format_call(
            "format",
            "performEditCommand",
            Some(json!({ "command": "insertBlankLine" })),
        )),
        "edit.split_line" => Some(WebBridge::format_call(
            "format",
            "performEditCommand",
            Some(json!({ "command": "splitLine" })),
        )),
        "edit.format_document" => Some(WebBridge::format_call(
            "format",
            "formatContent",
            Some(json!({
                "insertFinalNewline": true,
                "trimTrailingWhitespace": true,
                "userInitiated": true
            })),
        )),
        "edit.font.bigger" => Some(
            "window.config.fontSize = Math.min(72, (window.config.fontSize || 15) + 1); window.webModules?.config?.setFontSize?.({ fontSize: window.config.fontSize }); window.__TAURI_INTERNALS__?.invoke('settings_update', { patch: { 'editor.fontSize': window.config.fontSize } });"
                .to_string(),
        ),
        "edit.font.smaller" => Some(
            "window.config.fontSize = Math.max(9, (window.config.fontSize || 15) - 1); window.webModules?.config?.setFontSize?.({ fontSize: window.config.fontSize }); window.__TAURI_INTERNALS__?.invoke('settings_update', { patch: { 'editor.fontSize': window.config.fontSize } });"
                .to_string(),
        ),
        "edit.font.reset" => Some(
            "window.config.fontSize = 15; window.webModules?.config?.setFontSize?.({ fontSize: 15 }); window.__TAURI_INTERNALS__?.invoke('settings_update', { patch: { 'editor.fontSize': 15 } });"
                .to_string(),
        ),
        "edit.read_only" => Some(
            "window.config.readOnlyMode = !window.config.readOnlyMode; window.webModules?.config?.setReadOnlyMode?.({ enabled: window.config.readOnlyMode });"
                .to_string(),
        ),
        "format.h1" => Some(WebBridge::format_call(
            "format",
            "toggleHeading",
            Some(json!({ "level": 1 })),
        )),
        "format.h2" => Some(WebBridge::format_call(
            "format",
            "toggleHeading",
            Some(json!({ "level": 2 })),
        )),
        "format.h3" => Some(WebBridge::format_call(
            "format",
            "toggleHeading",
            Some(json!({ "level": 3 })),
        )),
        "format.h4" => Some(WebBridge::format_call(
            "format",
            "toggleHeading",
            Some(json!({ "level": 4 })),
        )),
        "format.h5" => Some(WebBridge::format_call(
            "format",
            "toggleHeading",
            Some(json!({ "level": 5 })),
        )),
        "format.h6" => Some(WebBridge::format_call(
            "format",
            "toggleHeading",
            Some(json!({ "level": 6 })),
        )),
        "format.bold" => Some(WebBridge::format_call("format", "toggleBold", None)),
        "format.italic" => Some(WebBridge::format_call("format", "toggleItalic", None)),
        "format.strikethrough" => {
            Some(WebBridge::format_call("format", "toggleStrikethrough", None))
        }
        "format.bullet" => Some(WebBridge::format_call("format", "toggleBullet", None)),
        "format.numbering" => Some(WebBridge::format_call("format", "toggleNumbering", None)),
        "format.todo" => Some(WebBridge::format_call("format", "toggleTodo", None)),
        "format.inline_code" => Some(WebBridge::format_call("format", "toggleInlineCode", None)),
        "format.code_block" => Some(WebBridge::format_call("format", "insertCodeBlock", None)),
        "format.inline_math" => Some(WebBridge::format_call("format", "toggleInlineMath", None)),
        "format.math_block" => Some(WebBridge::format_call("format", "insertMathBlock", None)),
        "format.blockquote" => Some(WebBridge::format_call("format", "toggleBlockquote", None)),
        "format.link" => Some(WebBridge::format_call(
            "format",
            "insertHyperLink",
            Some(json!({ "title": "Link", "url": "https://" })),
        )),
        "format.image" => Some(WebBridge::format_call(
            "format",
            "insertHyperLink",
            Some(json!({ "title": "Image", "url": "https://", "prefix": "!" })),
        )),
        "format.table" => Some(WebBridge::format_call(
            "format",
            "insertTable",
            Some(json!({ "columnName": "Column", "itemName": "Item" })),
        )),
        "format.hr" => Some(WebBridge::format_call("format", "insertHorizontalRule", None)),
        "format.subscript" => Some(WebBridge::format_call("format", "toggleSubscript", None)),
        "format.superscript" => Some(WebBridge::format_call("format", "toggleSuperscript", None)),
        "format.highlight" => Some(WebBridge::format_call("format", "toggleHighlight", None)),
        "format.underline" => Some(WebBridge::format_call("format", "toggleUnderline", None)),
        "format.callout" => Some(WebBridge::format_call("format", "insertText", Some(json!({ "text": "> [!NOTE] Title\n> content" })))),
        "format.fenced_div" => Some(WebBridge::format_call("format", "insertText", Some(json!({ "text": ":::{.warning title=caution}\ncontent\n:::" })))),
        "format.tabset" => Some(WebBridge::format_call("format", "insertText", Some(json!({ "text": "::::{.tabset}\n:::{.tab title=Python}\ncontent\n:::\n::::" })))),
        "format.page_break" => Some(WebBridge::format_call("format", "insertText", Some(json!({ "text": "<!-- pagebreak -->" })))),
        "format.wikilink" => Some(WebBridge::format_call("format", "insertText", Some(json!({ "text": "[[doc]]" })))),
        "format.footnote" => Some(WebBridge::format_call("format", "insertText", Some(json!({ "text": "[^1]\n\n[^1]: content" })))),
        "format.toc" => Some(WebBridge::format_call("format", "insertText", Some(json!({ "text": "[TOC]" })))),
        "format.crossref" => Some(WebBridge::format_call("format", "insertText", Some(json!({ "text": "[#label]" })))),
        "format.variable" => Some(WebBridge::format_call("format", "insertText", Some(json!({ "text": "{{key}}" })))),
        "format.include" => Some(WebBridge::format_call("format", "insertText", Some(json!({ "text": "@include path" })))),
        "format.keyboard" => Some(WebBridge::format_call("format", "insertText", Some(json!({ "text": "[Ctrl]+[S]" })))),
        "format.exec_chunk" => Some(WebBridge::format_call("format", "insertText", Some(json!({ "text": "```{python run}\n#| echo: true\nprint(1 + 2)\n```" })))),
        "format.render_chunk" => Some(WebBridge::format_call("format", "insertText", Some(json!({ "text": "```{plantuml render caption=\"flow\"}\n#| echo: false\n@startuml\nA -> B\n@enduml\n```" })))),
        "format.math_number" => Some(WebBridge::format_call("format", "insertText", Some(json!({ "text": "$$\nE = mc^2\n$$ [#eq:energy]" })))),
        "format.def_list" => Some(WebBridge::format_call("format", "insertText", Some(json!({ "text": "term\n: definition" })))),

        "view.mode.editor" => Some(WebBridge::format_chrome_call("setMarkdownPreviewMode", Some(json!("editor")))),
        "view.mode.preview" => Some(WebBridge::format_chrome_call("setMarkdownPreviewMode", Some(json!("preview")))),
        "view.mode.split" => Some(WebBridge::format_chrome_call("setMarkdownPreviewMode", Some(json!("split")))),
        "view.preview_sync" => Some(WebBridge::format_chrome_call("togglePreviewSyncScroll", None)),
        "view.preview_copy_html" => Some(WebBridge::format_chrome_call("copyPreviewHtml", None)),
        "view.slide_preview" => Some("window.chromeUI?.toggleSlidePreview?.();".to_string()),
        "view.toc" | "go.header" => Some(WebBridge::format_chrome_call("toggleToc", None)),
        "view.stats" => Some(WebBridge::format_chrome_call("toggleStatistics", None)),
        "view.knowledge_graph" => Some("window.chromeUI?.openGraphModal?.();".to_string()),
        "view.reference_pane" => Some("window.chromeUI?.toggleReferencePane?.();".to_string()),
        "view.diagnostics" => Some("window.chromeUI?.openDiagnosticsModal?.();".to_string()),
        "view.line_numbers" => Some(
            "window.config.showLineNumbers = !window.config.showLineNumbers; window.webModules?.config?.setShowLineNumbers?.({ enabled: window.config.showLineNumbers }); window.__TAURI_INTERNALS__?.invoke('settings_update', { patch: { showLineNumbers: window.config.showLineNumbers } });"
                .to_string(),
        ),
        "view.active_line" => Some(
            "window.config.showActiveLineIndicator = !window.config.showActiveLineIndicator; window.webModules?.config?.setShowActiveLineIndicator?.({ enabled: window.config.showActiveLineIndicator }); window.__TAURI_INTERNALS__?.invoke('settings_update', { patch: { showActiveLineIndicator: window.config.showActiveLineIndicator } });"
                .to_string(),
        ),
        "view.line_wrapping" => Some(
            "window.config.lineWrapping = !window.config.lineWrapping; window.webModules?.config?.setLineWrapping?.({ enabled: window.config.lineWrapping }); window.__TAURI_INTERNALS__?.invoke('settings_update', { patch: { lineWrapping: window.config.lineWrapping } });"
                .to_string(),
        ),
        "view.invisibles" => Some(
            "window.config.invisiblesBehavior = window.config.invisiblesBehavior === 'never' ? 'always' : 'never'; window.webModules?.config?.setInvisiblesBehavior?.({ behavior: window.config.invisiblesBehavior }); window.__TAURI_INTERNALS__?.invoke('settings_update', { patch: { invisiblesBehavior: window.config.invisiblesBehavior } });"
                .to_string(),
        ),
        "view.typewriter" => Some(
            "window.config.typewriterMode = !window.config.typewriterMode; window.webModules?.config?.setTypewriterMode?.({ enabled: window.config.typewriterMode }); window.__TAURI_INTERNALS__?.invoke('settings_update', { patch: { typewriterMode: window.config.typewriterMode } });"
                .to_string(),
        ),
        "view.focus" => Some(
            "window.config.focusMode = !window.config.focusMode; window.webModules?.config?.setFocusMode?.({ enabled: window.config.focusMode }); window.__TAURI_INTERNALS__?.invoke('settings_update', { patch: { focusMode: window.config.focusMode } });"
                .to_string(),
        ),
        "view.theme.light" => Some(
            "if (window.chromeUI?.setThemeMode) { window.chromeUI.setThemeMode('light'); } else { window.config.theme = 'supermark-light'; window.webModules?.config?.setTheme?.({ name: window.config.theme }); window.__TAURI_INTERNALS__?.invoke('settings_update', { patch: { theme: window.config.theme, appearance: 'light' } }); }"
                .to_string(),
        ),
        "view.theme.dark" => Some(
            "if (window.chromeUI?.setThemeMode) { window.chromeUI.setThemeMode('dark'); } else { window.config.theme = 'supermark-dark'; window.webModules?.config?.setTheme?.({ name: window.config.theme }); window.__TAURI_INTERNALS__?.invoke('settings_update', { patch: { theme: window.config.theme, appearance: 'dark' } }); }"
                .to_string(),
        ),
        "view.theme" => Some(
            "if (window.chromeUI?.toggleDarkLightTheme) { window.chromeUI.toggleDarkLightTheme(); } else { window.config.theme = /-dark$/.test(window.config.theme) ? 'supermark-light' : 'supermark-dark'; window.webModules?.config?.setTheme?.({ name: window.config.theme }); window.__TAURI_INTERNALS__?.invoke('settings_update', { patch: { theme: window.config.theme } }); }"
                .to_string(),
        ),
        "view.le_crlf" => Some(WebBridge::format_call(
            "lineEndings",
            "setLineEndings",
            Some(json!({ "lineEndings": 2 })),
        )),
        "view.le_lf" => Some(WebBridge::format_call(
            "lineEndings",
            "setLineEndings",
            Some(json!({ "lineEndings": 1 })),
        )),
        "view.le_cr" => Some(WebBridge::format_call(
            "lineEndings",
            "setLineEndings",
            Some(json!({ "lineEndings": 3 })),
        )),
        "go.back" => Some(WebBridge::format_call("selection", "navigateGoBack", None)),
        "file.open_git_repo" => Some("window.chromeUI?.openGitCloneModal?.();".to_string()),
        "go.next_section" => Some(WebBridge::format_call("toc", "selectNextSection", None)),
        "go.prev_section" => Some(WebBridge::format_call("toc", "selectPreviousSection", None)),
        _ => None,
    }
}

/// Script for View → Markdown Parser items; the choice is saved and synced to every window.
fn parser_menu_script(menu_id: &str) -> Option<String> {
    let id = menu_id.strip_prefix("view.parser.")?;
    MARKDOWN_PARSERS.iter().find(|(known, _)| *known == id)?;
    let id_json = serde_json::to_string(id).ok()?;
    Some(format!(
        "window.chromeUI?.setMarkdownRenderer?.({id_json}); window.__TAURI_INTERNALS__?.invoke('settings_update', {{ patch: {{ markdownRenderer: {id_json} }} }});"
    ))
}

/// Check items toggle themselves when clicked; show the state the click asks for right away
/// (the editor then reports its actual state).
fn apply_expected_view_state<R: Runtime>(app: &AppHandle<R>, menu_id: &str) {
    let mut state = current_view_state();
    if let Some(mode) = menu_id.strip_prefix("view.mode.") {
        state.mode = mode.to_string();
    } else if let Some(id) = menu_id.strip_prefix("view.parser.") {
        state.renderer = id.to_string();
    } else if menu_id == "view.preview_sync" {
        state.sync_scroll = !state.sync_scroll;
    } else if menu_id == "view.theme.light" {
        sync_theme_mode_menu(app, false);
        crate::windows_theme::apply_app_theme(app, false);
        return;
    } else if menu_id == "view.theme.dark" {
        sync_theme_mode_menu(app, true);
        crate::windows_theme::apply_app_theme(app, true);
        return;
    } else {
        return;
    }
    apply_view_state(app, state);
}

pub fn handle_menu_event<R: Runtime>(app: &AppHandle<R>, menu_id: &str) {
    apply_expected_view_state(app, menu_id);
    if let Some(script) = parser_menu_script(menu_id) {
        if let Some(webview) = focused_webview(app) {
            let _ = webview.eval(&script);
        }
        return;
    }

    let active_label = focused_webview(app)
        .map(|w| w.label().to_string())
        .unwrap_or_else(|| "main".to_string());

    if menu_id == "app.quit" || menu_id == "file.exit" {
        // Close windows one by one so each unsaved document gets its save prompt;
        // the app exits once the last window is gone.
        for (_, window) in app.webview_windows() {
            let _ = window.close();
        }
        return;
    }

    if menu_id == "file.print" {
        if let Some(webview) = focused_webview(app) {
            let _ = webview.print();
        }
        return;
    }

    if menu_id == "file.open" {
        // Capture the window that had focus before the modal dialog steals it,
        // so the chosen file opens in the window the user is actually working in.
        let target = focused_webview(app);
        if let Some(path) = crate::document::add_open_file_filters(rfd::FileDialog::new(), true)
            .pick_file()
        {
            // Open directly into the captured window instead of creating a new one.
            if let Some(w) = target {
                if crate::document::is_image_file_path(&path) {
                    open_image_in_webview(app, &w, &path);
                    return;
                }
                let label = w.label().to_string();
                let doc_mgr = app.state::<DocumentManager>();
                let is_dirty = doc_mgr.with_session(&label, |s| s.is_dirty);
                if is_dirty {
                    let result = rfd::MessageDialog::new()
                        .set_title("SuperMark-Edit")
                        .set_description("The current document has unsaved changes. Discard them and open the selected file?")
                        .set_level(rfd::MessageLevel::Warning)
                        .set_buttons(rfd::MessageButtons::OkCancel)
                        .show();
                    if result != rfd::MessageDialogResult::Ok {
                        return;
                    }
                }
                let loaded = doc_mgr.with_session(&label, |s| {
                    let text = s.load_from_path(&path)?;
                    Ok::<(String, String), String>((text, s.display_title()))
                });
                if let Ok((text, title)) = loaded {
                    doc_mgr.push_recent(path.clone());
                    if let Some(watcher) = app.try_state::<crate::document::watcher::ExternalFileWatcher>() {
                        let _ = watcher.watch(&path);
                    }
                    let _ = w.set_title(&title);
                    let _ = w.set_focus();
                    let _ = w.eval(&crate::bridge::WebBridge::set_document_path(Some(&path)));
                    let _ = w.eval(&crate::bridge::WebBridge::reset_editor(&text));
                    let _ = w.eval(&crate::bridge::WebBridge::reload_document());
                    crate::persist_last_session(app, None);
                }
            } else {
                open_document_path(app, path);
            }
        }
        return;
    }

    if menu_id == "file.open_folder" {
        if let Some(path) = rfd::FileDialog::new().pick_folder() {
            // Notify the focused window's frontend to show the folder in the sidebar.
            let doc_mgr = app.state::<DocumentManager>();
            let target_label = focused_webview(app)
                .map(|w| w.label().to_string())
                .unwrap_or_else(|| "main".to_string());
            if let Some(webview) = app.get_webview_window(&target_label) {
                let path_json = serde_json::to_string(&path.to_string_lossy().into_owned())
                    .unwrap_or_else(|_| "null".to_string());
                let _ = webview.eval(&format!("window.__markeditOpenFolder?.({path_json});"));
            }
            let _ = doc_mgr; // keep
        }
        return;
    }

    if menu_id == "file.open_textbundle" {
        if let Some(path) = rfd::FileDialog::new()
            .set_title("Open TextBundle Folder")
            .pick_folder()
        {
            if crate::document::textbundle::is_textbundle_path(&path) {
                open_document_path(app, path);
                refresh_app_menu(app);
            } else {
                let _ = MessageDialog::new()
                    .set_title("SuperMark-Edit")
                    .set_description("Please choose a `.textbundle` folder.")
                    .set_level(MessageLevel::Info)
                    .set_buttons(MessageButtons::Ok)
                    .show();
            }
        }
        return;
    }

    if menu_id == "file.autosave" {
        let mgr = crate::settings::SettingsManager::new();
        let mut settings = mgr.load_user_settings();
        settings.autosave = !settings.autosave;
        if let Some(watcher) = app.try_state::<crate::document::watcher::ExternalFileWatcher>() {
            watcher.ignore(mgr.settings_file_path());
        }
        let _ = mgr.save_user_settings(&settings);
        // Update checkmark
        if let Some(item) = app.menu().and_then(|m| m.get("file.autosave")) {
            if let Some(check) = item.as_check_menuitem() {
                let _ = check.set_checked(settings.autosave);
            }
        }
        // Notify frontend
        let script = format!(
            "if (window.MarkEdit?.userSettings) {{ window.MarkEdit.userSettings.autosave = {}; }}",
            settings.autosave
        );
        if let Some(webview) = focused_webview(app) {
            let _ = webview.eval(&script);
        }
        return;
    }

    if menu_id == "file.new" {
        let doc_mgr = app.state::<DocumentManager>();
        let is_busy = doc_mgr.with_session(&active_label, |s| {
            s.is_dirty || s.file_path.is_some() || !s.content_cache.is_empty()
        });

        if is_busy {
            let _ = create_editor_window(app, None);
        } else if let Some(webview) = focused_webview(app) {
            let title = doc_mgr.with_session(&active_label, |s| {
                *s = crate::document::DocumentSession::new(&active_label);
                s.display_title()
            });
            let _ = webview.set_title(&title);
            let _ = webview.eval(&WebBridge::reset_editor(""));
        }
        return;
    }

    if menu_id == "file.new_from_clipboard" {
        let clip_text = arboard::Clipboard::new()
            .ok()
            .and_then(|mut cb| cb.get_text().ok())
            .unwrap_or_default();
        let doc_mgr = app.state::<DocumentManager>();
        let is_busy = doc_mgr.with_session(&active_label, |s| {
            s.is_dirty || s.file_path.is_some() || !s.content_cache.is_empty()
        });

        if is_busy {
            if let Ok(win) = create_editor_window(app, None) {
                let new_label = win.label().to_string();
                let title = doc_mgr.with_session(&new_label, |s| {
                    s.content_cache = clip_text.clone();
                    s.is_dirty = !clip_text.is_empty();
                    s.display_title()
                });
                let _ = win.set_title(&title);
                let _ = win.eval(&WebBridge::reset_editor(&clip_text));
            }
        } else if let Some(webview) = focused_webview(app) {
            let title = doc_mgr.with_session(&active_label, |s| {
                *s = crate::document::DocumentSession::new(&active_label);
                s.content_cache = clip_text.clone();
                s.is_dirty = !clip_text.is_empty();
                s.display_title()
            });
            let _ = webview.set_title(&title);
            let _ = webview.eval(&WebBridge::reset_editor(&clip_text));
        }
        return;
    }

    if let Some(recent_path) = menu_id.strip_prefix("file.recent.") {
        open_document_path(app, PathBuf::from(recent_path));
        return;
    }

    if menu_id == "file.clear_recents" {
        app.state::<DocumentManager>().clear_recents();
        refresh_app_menu(app);
        return;
    }

    if let Some(enc_label) = menu_id.strip_prefix("file.reopen_encoding.") {
        let doc_mgr = app.state::<DocumentManager>();
        let current_path = doc_mgr.with_session(&active_label, |s| s.file_path.clone());
        if current_path.is_some() && !confirm_discard_changes(app, &active_label) {
            return;
        }
        let Some(path) = current_path else {
            let _ = MessageDialog::new()
                .set_title("SuperMark-Edit")
                .set_description("Save or open a file on disk before reopening with a specific encoding.")
                .set_level(MessageLevel::Info)
                .set_buttons(MessageButtons::Ok)
                .show();
            return;
        };
        let loaded = doc_mgr.with_session(&active_label, |s| {
            let text = s.load_from_path_with_encoding(&path, enc_label)?;
            Ok::<(String, String), String>((text, s.display_title()))
        });
        match loaded {
            Ok((_text, title)) => {
                if let Some(webview) = focused_webview(app) {
                    let _ = webview.set_title(&title);
                    let _ = webview.eval(&WebBridge::reload_document());
                }
            }
            Err(error) => crate::report_open_failure(&path, &error),
        }
        return;
    }

    if menu_id == "file.save_all" {
        // Only documents with unsaved changes; clean or empty untitled windows would otherwise
        // each open a Save As dialog at the same time.
        let script = "window.__TAURI_INTERNALS__?.invoke('save_document_content', { text: window.webModules?.core?.getEditorText?.() ?? '', saveAs: false });";
        let doc_mgr = app.state::<DocumentManager>();
        for (label, webview) in app.webview_windows() {
            if doc_mgr.with_session(&label, |s| s.is_dirty) {
                let _ = webview.eval(script);
            }
        }
        return;
    }

    if menu_id == "file.revert" {
        let has_path = app
            .state::<DocumentManager>()
            .with_session(&active_label, |s| s.file_path.is_some());
        if !has_path {
            show_info("This document has not been saved to disk yet, so there is nothing to revert to.");
            return;
        }
        if confirm_discard_changes(app, &active_label) {
            revert_to_saved(app, &active_label);
        }
        return;
    }

    if menu_id == "file.versions.delete" {
        let doc_mgr = app.state::<DocumentManager>();
        let current_path = doc_mgr.with_session(&active_label, |s| s.file_path.clone());
        if let Some(path) = current_path {
            let count = doc_mgr.versions().list_versions(&path).len();
            if count == 0 {
                let _ = MessageDialog::new()
                    .set_title("SuperMark-Edit")
                    .set_description("No local versions exist for this document.")
                    .set_level(MessageLevel::Info)
                    .set_buttons(MessageButtons::Ok)
                    .show();
                return;
            }
            let choice = MessageDialog::new()
                .set_title("SuperMark-Edit")
                .set_description(format!(
                    "Delete all {count} local version snapshot(s) for this document?"
                ))
                .set_level(MessageLevel::Warning)
                .set_buttons(MessageButtons::OkCancel)
                .show();
            if matches!(choice, MessageDialogResult::Ok | MessageDialogResult::Yes) {
                let _ = doc_mgr.versions().delete_local_versions(&path);
            }
        }
        return;
    }

    if menu_id == "file.reveal_in_folder" {
        let doc_mgr = app.state::<DocumentManager>();
        if let Some(path) = doc_mgr.with_session(&active_label, |s| s.file_path.clone()) {
            reveal_in_file_manager(&path);
        } else {
            let _ = MessageDialog::new()
                .set_title("SuperMark-Edit")
                .set_description("This document has not been saved to disk yet.")
                .set_level(MessageLevel::Info)
                .set_buttons(MessageButtons::Ok)
                .show();
        }
        return;
    }

    if menu_id == "file.copy_file_path" {
        let doc_mgr = app.state::<DocumentManager>();
        if let Some(path) = doc_mgr.with_session(&active_label, |s| s.file_path.clone()) {
            copy_to_clipboard(&path.to_string_lossy());
        } else {
            show_info("This document has not been saved to disk yet.");
        }
        return;
    }

    if menu_id == "file.copy_folder_path" {
        let doc_mgr = app.state::<DocumentManager>();
        if let Some(folder) = doc_mgr.with_session(&active_label, |s| {
            s.file_path
                .as_ref()
                .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        }) {
            copy_to_clipboard(&folder.to_string_lossy());
        } else {
            show_info("This document has not been saved to disk yet.");
        }
        return;
    }

    if let Some(pandoc_fmt) = menu_id.strip_prefix("file.pandoc.") {
        let doc_mgr = app.state::<DocumentManager>();
        if let Some(path) = doc_mgr.with_session(&active_label, |s| s.file_path.clone()) {
            let cmd = build_pandoc_command(&path, pandoc_fmt);
            copy_to_clipboard(&cmd);
        } else {
            let _ = MessageDialog::new()
                .set_title("SuperMark-Edit")
                .set_description("Please save the document first before generating a Pandoc command.")
                .set_level(MessageLevel::Info)
                .set_buttons(MessageButtons::Ok)
                .show();
        }
        return;
    }

    if matches!(menu_id, "view.le_crlf" | "view.le_lf" | "view.le_cr") {
        let doc_mgr = app.state::<DocumentManager>();
        let next = match menu_id {
            "view.le_crlf" => LineEndings::CRLF,
            "view.le_lf" => LineEndings::LF,
            _ => LineEndings::CR,
        };
        let (encoding, line_endings) = doc_mgr.with_session(&active_label, |s| {
            s.line_endings = next;
            (s.display_encoding(), s.line_ending_label())
        });
        if let Some(webview) = focused_webview(app) {
            let _ = webview.eval(&WebBridge::document_meta_changed(&encoding, line_endings));
        }
    }

    if matches!(menu_id, "view.zoom_in" | "view.zoom_out" | "view.zoom_reset") {
        let next = match menu_id {
            "view.zoom_in" => (ZOOM_PERCENT.load(Ordering::Relaxed) + 10).min(300),
            "view.zoom_out" => (ZOOM_PERCENT.load(Ordering::Relaxed) - 10).max(50),
            _ => 100,
        };
        ZOOM_PERCENT.store(next, Ordering::Relaxed);
        let factor = f64::from(next) / 100.0;
        for (_, webview) in app.webview_windows() {
            let _ = webview.set_zoom(factor);
        }
        return;
    }

    if menu_id == "view.fullscreen" {
        if let Some(webview) = focused_webview(app) {
            let current = webview.is_fullscreen().unwrap_or(false);
            let _ = webview.set_fullscreen(!current);
        }
        return;
    }

    if menu_id == "window.minimize" {
        if let Some(webview) = focused_webview(app) {
            let _ = webview.minimize();
        }
        return;
    }

    if menu_id == "window.zoom" {
        if let Some(webview) = focused_webview(app) {
            if webview.is_maximized().unwrap_or(false) {
                let _ = webview.unmaximize();
            } else {
                let _ = webview.maximize();
            }
        }
        return;
    }

    if menu_id == "window.float_on_top" {
        if let Some(webview) = focused_webview(app) {
            let next = !FLOAT_ON_TOP.load(Ordering::Relaxed);
            FLOAT_ON_TOP.store(next, Ordering::Relaxed);
            let _ = webview.set_always_on_top(next);
        }
        return;
    }

    if menu_id == "window.front" {
        for (_, webview) in app.webview_windows() {
            let _ = webview.show();
            let _ = webview.set_focus();
        }
        return;
    }

    if menu_id == "app.about" {
        if let Some(webview) = focused_webview(app) {
            if let Some(script) = menu_id_to_web_script("app.about") {
                let _ = webview.eval(&script);
                return;
            }
        }
        let _ = MessageDialog::new()
            .set_title("About SuperMark-Edit")
            .set_description(format!(
                "SuperMark-Edit v{}\n\n{}\n\nCreated by firegong",
                env!("CARGO_PKG_VERSION"),
                "Fast, lightweight Markdown editor powered by Tauri v2 (Rust) and CodeMirror 6 CoreEditor.",
            ))
            .set_level(MessageLevel::Info)
            .set_buttons(MessageButtons::Ok)
            .show();
        return;
    }

    if menu_id == "help.licenses" {
        if let Some(webview) = focused_webview(app) {
            if let Some(script) = menu_id_to_web_script("help.licenses") {
                let _ = webview.eval(&script);
                return;
            }
        }
        let _ = MessageDialog::new()
            .set_title("Open Source Licenses — SuperMark-Edit")
            .set_description(crate::licenses::all_licenses_text())
            .set_level(MessageLevel::Info)
            .set_buttons(MessageButtons::Ok)
            .show();
        return;
    }

    if menu_id == "app.updates" {
        crate::updates::check_for_updates(app.clone(), true);
        return;
    }

    if let Some(url) = help_url_for_language(menu_id, i18n::active_menu_language()) {
        open_in_shell(url);
        return;
    }

    if menu_id == "app.open_settings_file" {
        let mgr = crate::settings::SettingsManager::new();
        let path = mgr.settings_file_path();
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if !path.exists() {
            let _ = mgr.save(&mgr.load_or_default());
        }
        open_in_shell(&path.to_string_lossy());
        return;
    }

    if menu_id == "view.toggle_sidebar" {
        if let Some(webview) = focused_webview(app) {
            let _ = webview.eval("window.__markeditToggleSidebar?.();");
        }
        return;
    }

    if handle_extension_menu_event(app, menu_id) {
        return;
    }

    if let Some(script) = menu_id_to_web_script(menu_id) {
        // Toggle checkmark for view toggle items (read current state from settings, flip it).
        let new_checked = match menu_id {
            "view.line_numbers" => {
                let s = crate::settings::SettingsManager::new().load_user_settings();
                Some(!s.show_line_numbers)
            }
            "view.active_line" => {
                let s = crate::settings::SettingsManager::new().load_user_settings();
                Some(!s.show_active_line_indicator)
            }
            "view.line_wrapping" => {
                let s = crate::settings::SettingsManager::new().load_user_settings();
                Some(!s.line_wrapping)
            }
            "view.invisibles" => {
                let s = crate::settings::SettingsManager::new().load_user_settings();
                Some(s.invisibles_behavior == "never")
            }
            "view.typewriter" => {
                let s = crate::settings::SettingsManager::new().load_user_settings();
                Some(!s.typewriter_mode)
            }
            "view.focus" => {
                let s = crate::settings::SettingsManager::new().load_user_settings();
                Some(!s.focus_mode)
            }
            _ => None,
        };
        if let Some(checked) = new_checked {
            set_menu_checked(app, menu_id, checked);
        }
        if let Some(webview) = focused_webview(app) {
            let _ = webview.eval(&script);
        }
    }
}

fn copy_to_clipboard(text: &str) {
    if let Ok(mut cb) = arboard::Clipboard::new() {
        let _ = cb.set_text(text.to_string());
    }
}

pub fn reveal_in_file_manager(path: &Path) {
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("open")
            .arg("-R")
            .arg(path)
            .spawn();
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("explorer")
            .raw_arg(format!("/select,\"{}\"", path.display()))
            .spawn();
    }
    #[cfg(target_os = "linux")]
    {
        if let Some(parent) = path.parent() {
            let _ = std::process::Command::new("xdg-open").arg(parent).spawn();
        }
    }
}

/// Menu label that shows a keyboard shortcut handled by the editor page itself.
///
/// These keys are not registered as menu accelerators: the page already handles them, and an
/// accelerator as well could run the action twice. On Windows, text after a tab is drawn as the
/// item's shortcut column, like a real accelerator.
/// Menu item that shows `shortcut` in the native, right-aligned accelerator column.
///
/// macOS renders accelerators as symbols (⌃F) in their own column, so the label stays clean and
/// the shortcut also works from the menu. Windows keeps the tab-separated hint in the label,
/// which is how Win32 menus display shortcuts and what users there are used to.
fn shortcut_item(id: &str, label: &str, shortcut: &str) -> MenuItemBuilder {
    if cfg!(target_os = "windows") {
        return MenuItemBuilder::with_id(id.to_string(), shortcut_hint(label, shortcut));
    }

    MenuItemBuilder::with_id(id.to_string(), label.to_string()).accelerator(shortcut)
}

fn shortcut_hint(label: &str, shortcut: &str) -> String {
    if cfg!(target_os = "windows") {
        format!("{label}\t{shortcut}")
    } else {
        // Show the shortcut as native-looking symbols instead of text in parentheses.
        let symbols = shortcut
            .split('+')
            .map(|part| match part.trim() {
                "CmdOrCtrl" | "Cmd" => "⌘",
                "Ctrl" => "⌃",
                "Shift" => "⇧",
                "Alt" | "Option" => "⌥",
                other => other,
            })
            .collect::<Vec<_>>()
            .join("");
        format!("{label}  {symbols}")
    }
}

fn show_info(message: &str) {
    let _ = MessageDialog::new()
        .set_title("SuperMark-Edit")
        .set_description(message)
        .set_level(MessageLevel::Info)
        .set_buttons(MessageButtons::Ok)
        .show();
}

/// Asks before an action replaces the editor content with the file on disk.
/// Returns `true` when there are no unsaved changes or the user agreed to discard them.
fn confirm_discard_changes<R: Runtime>(app: &AppHandle<R>, label: &str) -> bool {
    let is_dirty = app.state::<DocumentManager>().with_session(label, |s| s.is_dirty);
    if !is_dirty {
        return true;
    }

    let choice = MessageDialog::new()
        .set_title("SuperMark-Edit")
        .set_description("This document has unsaved changes. Discard them and reload the file?")
        .set_level(MessageLevel::Warning)
        .set_buttons(MessageButtons::OkCancel)
        .show();
    matches!(choice, MessageDialogResult::Ok | MessageDialogResult::Yes)
}

fn focused_webview<R: Runtime>(app: &AppHandle<R>) -> Option<tauri::WebviewWindow<R>> {
    app.webview_windows()
        .into_values()
        .find(|w| w.is_focused().unwrap_or(false))
        .or_else(|| app.get_webview_window("main"))
}

pub fn open_in_shell(target: &str) {
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("open").arg(target).spawn();
    }
    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("explorer").arg(target).spawn();
    }
    #[cfg(target_os = "linux")]
    {
        let _ = std::process::Command::new("xdg-open").arg(target).spawn();
    }
}

/// Opens a folder in SuperMark's Explorer sidebar (identical to File -> Open Folder).
/// If no window has finished mounting its frontend yet, queues the folder for `notifyWindowDidLoad`.
pub fn open_folder_path<R: Runtime>(
    app: &AppHandle<R>,
    path: PathBuf,
    preferred_label: Option<&str>,
) {
    if !path.is_dir() {
        return;
    }

    let doc_mgr = app.state::<DocumentManager>();
    let target = preferred_label
        .and_then(|label| app.get_webview_window(label))
        .or_else(|| focused_webview(app))
        .or_else(|| app.get_webview_window("main"));

    if let Some(webview) = target {
        let label = webview.label().to_string();
        if doc_mgr.is_window_loaded(&label) {
            let path_json = serde_json::to_string(&path.to_string_lossy().into_owned())
                .unwrap_or_else(|_| "null".to_string());
            let _ = webview.unminimize();
            let _ = webview.set_focus();
            let _ = webview.eval(&format!("window.__markeditOpenFolder?.({path_json});"));
            crate::diagnostics::log(&format!(
                "opened folder {} in window {label}",
                path.display()
            ));
            return;
        }
    }

    doc_mgr.push_pending_open_folder(path);
}

pub fn open_document_path<R: Runtime>(app: &AppHandle<R>, path: PathBuf) {
    open_document_path_from(app, path, None);
}

/// Same as [`open_document_path`], but prefers `preferred_label` as the window to reuse when
/// the caller knows which window the action came from (a drop lands on a specific window).
pub fn open_document_path_from<R: Runtime>(
    app: &AppHandle<R>,
    path: PathBuf,
    preferred_label: Option<&str>,
) {
    if crate::document::is_openable_folder_path(&path) {
        open_folder_path(app, path, preferred_label);
        return;
    }

    // Already open: bring that window forward instead of opening the file twice.
    let doc_mgr = app.state::<DocumentManager>();
    if let Some(window) = doc_mgr
        .windows_for_path(&path)
        .into_iter()
        .find_map(|label| app.get_webview_window(&label))
    {
        let _ = window.unminimize();
        let _ = window.set_focus();
        return;
    }

    if !path.exists() {
        let _ = MessageDialog::new()
            .set_title("SuperMark-Edit")
            .set_description(format!("File not found:\n{}", path.display()))
            .set_level(MessageLevel::Warning)
            .set_buttons(MessageButtons::Ok)
            .show();
        return;
    }

    let doc_mgr = app.state::<DocumentManager>();
    let target = preferred_label
        .and_then(|label| app.get_webview_window(label))
        .or_else(|| focused_webview(app));
    let target_label = target
        .as_ref()
        .map(|w| w.label().to_string())
        .unwrap_or_else(|| "main".to_string());
    let is_busy = doc_mgr.with_session(&target_label, |s| {
        s.is_dirty || s.file_path.is_some() || !s.content_cache.is_empty()
    });

    if target.is_none() {
        // macOS hands the document over via `RunEvent::Opened` before the main window
        // is built (see `setup`); queue it instead of creating a second window.
        doc_mgr.push_pending_open(path);
        return;
    }

    // Open image files directly as an Image Viewer tab in the target window.
    if crate::document::is_image_file_path(&path) {
        if let Some(webview) = target {
            open_image_in_webview(app, &webview, &path);
        } else {
            doc_mgr.push_pending_open(path);
        }
        return;
    }

    // Reuse the focused window only while it is still an empty, untouched document;
    // otherwise open the file in a new window.
    if is_busy {
        let _ = create_editor_window(app, Some(path));
        refresh_app_menu(app);
    } else if let Some(webview) = target {
        let loaded = doc_mgr.with_session(&target_label, |s| {
            let text = s.load_from_path(&path)?;
            Ok::<(String, String), String>((text, s.display_title()))
        });

        match loaded {
            Ok((text, title)) => {
                crate::diagnostics::log(&format!("opened {} in window {target_label} ({} chars)", path.display(), text.chars().count()));
                let _ = webview.eval(&WebBridge::set_document_path(Some(&path)));
                doc_mgr.push_recent(path.clone());
                if let Some(watcher) = app.try_state::<crate::document::watcher::ExternalFileWatcher>() {
                    let _ = watcher.watch(&path);
                }
                refresh_app_menu(app);
                let _ = webview.set_title(&title);
                let _ = webview.set_focus();
                let _ = webview.eval(&WebBridge::reset_editor(&text));
                let _ = webview.eval(&WebBridge::reload_document());
                crate::persist_last_session(app, None);
            }
            Err(error) => crate::report_open_failure(&path, &error),
        }
    }
}

/// Opens an image file directly as an Image Viewer tab in the target webview window.
pub fn open_image_in_webview<R: Runtime>(
    app: &AppHandle<R>,
    webview: &tauri::WebviewWindow<R>,
    path: &std::path::Path,
) {
    let doc_mgr = app.state::<DocumentManager>();
    doc_mgr.push_recent(path.to_path_buf());
    if let Some(watcher) = app.try_state::<crate::document::watcher::ExternalFileWatcher>() {
        let _ = watcher.watch(path);
    }
    refresh_app_menu(app);

    let title = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Image")
        .to_string();
    let payload_json = serde_json::json!({
        "text": "",
        "filePath": path.to_string_lossy().into_owned(),
        "encoding": "IMG",
        "lineEndings": "",
        "title": title,
        "kind": "image",
    })
    .to_string();
    let _ = webview.set_title(&title);
    let _ = webview.set_focus();
    let _ = webview.eval(&format!("window.__markeditOpenDocumentTab__?.({payload_json});"));
    crate::persist_last_session(app, None);
}

fn revert_to_saved<R: Runtime>(app: &AppHandle<R>, label: &str) {
    let doc_mgr = app.state::<DocumentManager>();
    let existing = doc_mgr.with_session(label, |s| s.file_path.clone());
    let Some(path) = existing else {
        return;
    };
    let loaded = doc_mgr.with_session(label, |s| {
        let text = s.load_from_path(&path)?;
        Ok::<(String, String), String>((text, s.display_title()))
    });
    if let Ok((text, title)) = loaded {
        if let Some(webview) = app.get_webview_window(label) {
            let _ = webview.set_title(&title);
            let _ = webview.eval(&WebBridge::reset_editor(&text));
        }
    }
}

/// Asks the editor to fetch (`extensions_bootstrap`) and re-apply the installed extensions.
pub fn extensions_reload_script(_mgr: &ExtensionManager) -> String {
    "window.__markeditReloadExtensions__?.();".to_string()
}

/// Evaluates the Extensions -> Install Extension from URL prompt with error & success feedback.
pub fn extensions_install_url_script() -> &'static str {
    r#"(function() {
  var ui = window.chromeUI;
  if (!ui || typeof ui.showTextBox !== 'function') { return; }
  ui.showTextBox({
    title: 'Install Extension from URL',
    placeholder: 'https://example.com/supermark-extension.js'
  }).then(function(rawUrl) {
    var trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!trimmed) { return; }
    var invoker = window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke;
    if (typeof invoker !== 'function') { return; }
    return invoker('install_extension_from_url', { url: trimmed }).then(function(installed) {
      var label = installed && (installed.id || installed.file) ? (installed.id || installed.file) : trimmed;
      if (typeof ui.showAlert === 'function') {
        ui.showAlert({
          title: 'SuperMark-Edit',
          message: 'Installed extension "' + label + '".',
          buttons: ['OK']
        });
      }
    }, function(err) {
      var msg = err && err.message ? err.message : String(err);
      if (typeof ui.showAlert === 'function') {
        ui.showAlert({
          title: 'SuperMark-Edit',
          message: 'Failed to install extension from URL:\n\n' + msg,
          buttons: ['OK']
        });
      }
    });
  });
})();"#
}

fn handle_extension_menu_event<R: Runtime>(app: &AppHandle<R>, menu_id: &str) -> bool {
    if !menu_id.starts_with("extensions.") {
        return false;
    }

    let doc_mgr = app.state::<DocumentManager>();
    let mgr = doc_mgr.extensions().clone();
    let webview = focused_webview(app);

    match menu_id {
        "extensions.manage" => {
            if let Some(w) = webview {
                let _ = w.eval("window.chromeUI?.openExtensionsManager?.('discover', 'theme');");
            }
            true
        }
        "extensions.manage_parsers" => {
            if let Some(w) = webview {
                let _ = w.eval("window.chromeUI?.openExtensionsManager?.('discover', 'parser');");
            }
            true
        }
        "extensions.manage_exporters" => {
            if let Some(w) = webview {
                let _ = w.eval("window.chromeUI?.openExtensionsManager?.('discover', 'exporter');");
            }
            true
        }
        "extensions.check_updates" => {
            // Registry refresh and downloads are network calls; keep them off the UI thread.
            let app = app.clone();
            std::thread::spawn(move || check_extension_updates(&app, mgr, webview));
            true
        }
        "extensions.install_url" => {
            if let Some(w) = webview {
                let _ = w.eval(extensions_install_url_script());
            }
            true
        }
        "extensions.open_folder" => {
            let _ = mgr.ensure_directories();
            let dir = mgr.scripts_dir();
            open_in_shell(&dir.to_string_lossy());
            true
        }
        "extensions.reload" => {
            if let Some(w) = webview {
                let script = extensions_reload_script(&mgr);
                let _ = w.eval(&script);
            }
            true
        }
        _ => false,
    }
}

fn check_extension_updates<R: Runtime>(
    app: &AppHandle<R>,
    mgr: ExtensionManager,
    _webview: Option<tauri::WebviewWindow<R>>,
) {
    let app_version = env!("CARGO_PKG_VERSION");
    let check = mgr.refresh_and_collect_all_updates(true, false, app_version);

    if check.updates.is_empty() {
        if !check.any_succeeded && !check.errors.is_empty() {
            let _ = MessageDialog::new()
                .set_title("SuperMark-Edit")
                .set_description(format!(
                    "Could not check for extension updates:\n\n{}",
                    check.errors.join("\n")
                ))
                .set_level(MessageLevel::Error)
                .set_buttons(MessageButtons::Ok)
                .show();
            return;
        }

        let description = if check.errors.is_empty() {
            "All installed extensions are up to date.".to_string()
        } else {
            format!(
                "No updates found from reachable registries.\n\nSome registries failed to refresh:\n{}",
                check.errors.join("\n")
            )
        };
        let _ = MessageDialog::new()
            .set_title("SuperMark-Edit")
            .set_description(description)
            .set_level(MessageLevel::Info)
            .set_buttons(MessageButtons::Ok)
            .show();
        return;
    }

    let names: Vec<String> = check
        .updates
        .iter()
        .map(|(rec, entry)| {
            let from = rec.version.as_deref().unwrap_or("unversioned");
            format!("• {} ({} → {})", entry.name, from, entry.latest.version)
        })
        .collect();

    let confirm = MessageDialog::new()
        .set_title("SuperMark-Edit")
        .set_description(format!(
            "{} extension update(s) available:\n\n{}\n\nInstall updates now?",
            check.updates.len(),
            names.join("\n")
        ))
        .set_level(MessageLevel::Info)
        .set_buttons(MessageButtons::OkCancel)
        .show();

    mgr.mark_all_registries_prompted(app_version);

    if !matches!(confirm, MessageDialogResult::Ok | MessageDialogResult::Yes) {
        return;
    }

    let (succeeded, failures) = mgr.apply_updates(&check.updates, app_version);

    if succeeded > 0 {
        let reload = extensions_reload_script(&mgr);
        for w in app.webview_windows().values() {
            let _ = w.eval(&reload);
        }
        refresh_app_menu(app);
    }

    if !failures.is_empty() {
        let err_lines: Vec<String> = failures
            .iter()
            .map(|(id, err)| format!("• {id}: {err}"))
            .collect();
        let summary = if succeeded > 0 {
            format!(
                "Updated {succeeded} extension(s), but {} update(s) failed:\n\n{}",
                failures.len(),
                err_lines.join("\n")
            )
        } else {
            format!(
                "Failed to install extension updates:\n\n{}",
                err_lines.join("\n")
            )
        };
        let _ = MessageDialog::new()
            .set_title("SuperMark-Edit")
            .set_description(summary)
            .set_level(MessageLevel::Error)
            .set_buttons(MessageButtons::Ok)
            .show();
    } else if succeeded > 0 {
        let _ = MessageDialog::new()
            .set_title("SuperMark-Edit")
            .set_description(format!("Successfully updated {succeeded} extension(s)."))
            .set_level(MessageLevel::Info)
            .set_buttons(MessageButtons::Ok)
            .show();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_menu_ids_to_expected_web_bridge_scripts() {
        let toc_next = menu_id_to_web_script("go.next_section").expect("go.next_section");
        assert!(toc_next.contains("window.webModules?.toc?.selectNextSection"));

        let toc_prev = menu_id_to_web_script("go.prev_section").expect("go.prev_section");
        assert!(toc_prev.contains("window.webModules?.toc?.selectPreviousSection"));

        let link = menu_id_to_web_script("format.link").expect("format.link");
        assert!(link.contains("\"url\":\"https://\""));

        let img = menu_id_to_web_script("format.image").expect("format.image");
        assert!(img.contains("\"prefix\":\"!\""));

        let table = menu_id_to_web_script("format.table").expect("format.table");
        assert!(table.contains("\"itemName\":\"Item\""));

        let fmt_doc = menu_id_to_web_script("edit.format_document").expect("edit.format_document");

        let del_line = menu_id_to_web_script("edit.delete_line").expect("edit.delete_line");
        assert!(del_line.contains("\"command\":\"deleteLine\""));

        let ins_blank = menu_id_to_web_script("edit.insert_blank_line").expect("edit.insert_blank_line");
        assert!(ins_blank.contains("\"command\":\"insertBlankLine\""));

        let split = menu_id_to_web_script("edit.split_line").expect("edit.split_line");
        assert!(split.contains("\"command\":\"splitLine\""));
        assert!(fmt_doc.contains("formatContent"));

        let settings = menu_id_to_web_script("app.settings").expect("app.settings");
        assert!(settings.contains("openSettings"));
        assert!(settings.contains("\"general\""));

        let about = menu_id_to_web_script("app.about").expect("app.about");
        assert!(about.contains("openAbout"));
        assert!(about.contains("firegong"));

        let licenses = menu_id_to_web_script("help.licenses").expect("help.licenses");
        assert!(licenses.contains("openLicenses"));
        assert!(licenses.contains("Third-party licenses"));

        // View mode items set the mode (radio-like check items), not toggle it.
        for mode in VIEW_MODES {
            let script = menu_id_to_web_script(&format!("view.mode.{mode}")).expect("view mode");
            assert!(script.contains("setMarkdownPreviewMode"));
            assert!(script.contains(&format!("\"{mode}\"")));
        }
        assert!(menu_id_to_web_script("view.preview_sync").expect("sync").contains("togglePreviewSyncScroll"));
        assert!(menu_id_to_web_script("view.preview_copy_html").expect("copy").contains("copyPreviewHtml"));
        assert!(menu_id_to_web_script("view.live_preview").is_none());
        assert!(menu_id_to_web_script("view.theme.light").expect("view.theme.light").contains("setThemeMode('light')"));
        assert!(menu_id_to_web_script("view.theme.dark").expect("view.theme.dark").contains("setThemeMode('dark')"));

        // Parser items switch the renderer and persist the choice.
        let parser = parser_menu_script("view.parser.super").expect("parser");
        assert!(parser.contains("setMarkdownRenderer?.(\"super\")"));
        assert!(parser.contains("settings_update"));
        assert!(parser_menu_script("view.parser.unknown").is_none());

        let user_ext =
            menu_id_to_web_script("user_ext_action.custom_1").expect("user_ext_action");
        assert!(user_ext.contains("handleMainMenuAction"));
        assert!(user_ext.contains("custom_1"));
    }

    #[test]
    fn generates_valid_pandoc_command_for_document_path() {
        let p = Path::new("/tmp/notes/sample.md");
        // Pandoc rejects `-t pdf`; the `.pdf` output extension selects PDF output.
        let cmd = build_pandoc_command(p, "pdf");
        assert_eq!(
            cmd,
            "pandoc \"/tmp/notes/sample.md\" -o \"/tmp/notes/sample.pdf\""
        );
        assert_eq!(
            build_pandoc_command(p, "docx"),
            "pandoc \"/tmp/notes/sample.md\" -t docx -o \"/tmp/notes/sample.docx\""
        );
    }

    /// Accelerators registered in this file (the menu itself needs an AppHandle to build).
    fn registered_accelerators() -> Vec<String> {
        let source = include_str!("mod.rs");
        let needle = concat!(".accel", "erator(\"");
        source
            .match_indices(needle)
            .filter_map(|(start, _)| {
                let rest = &source[start + needle.len()..];
                rest.find('"').map(|end| rest[..end].to_string())
            })
            .collect()
    }

    #[test]
    fn menu_accelerators_are_unique_altgr_safe_and_not_owned_by_the_editor() {
        let accelerators = registered_accelerators();
        assert!(accelerators.len() > 30, "parsed {accelerators:?}");

        let mut seen = std::collections::HashSet::new();
        for acc in &accelerators {
            assert!(seen.insert(acc.to_lowercase()), "duplicate accelerator {acc}");

            // Ctrl+Alt+<character> is AltGr on many keyboard layouts (e.g. AltGr+S types "ś").
            let parts: Vec<&str> = acc.split('+').collect();
            let key = parts.last().copied().unwrap_or_default();
            let has_ctrl = parts.iter().any(|p| *p == "CmdOrCtrl" || *p == "Ctrl");
            let has_alt = parts.contains(&"Alt");
            assert!(
                !(has_ctrl && has_alt && key.chars().count() == 1),
                "AltGr-unsafe accelerator {acc}"
            );
        }

        // Keys the editor page handles itself (CodeMirror keymaps, chrome keydown handler).
        for page_key in [
            "CmdOrCtrl+F", "CmdOrCtrl+H", "CmdOrCtrl+G",
            "Alt+Up", "Alt+Down", "Shift+Alt+Up", "Shift+Alt+Down", "CmdOrCtrl+]", "CmdOrCtrl+[",
            "CmdOrCtrl+/", "Shift+Alt+A", "CmdOrCtrl+Shift+O", "CmdOrCtrl+Shift+I",
            "CmdOrCtrl+Shift+K", "CmdOrCtrl+M",
            "Ctrl+Alt+Up", "Ctrl+Alt+Down",
        ] {
            assert!(!accelerators.iter().any(|acc| acc == page_key), "{page_key} is owned by the editor");
        }
    }

    #[test]
    fn extension_parsers_are_offered_only_while_their_extension_is_enabled() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = ExtensionManager::new(tmp.path());
        mgr.ensure_directories().expect("dirs");

        assert!(parser_available("super", Some(&mgr)));
        assert!(!MARKDOWN_PARSERS.iter().any(|(id, _)| *id == "markdown-it"));
        assert!(!EXTENSION_PARSERS.iter().any(|(id, _)| *id == "markdown-it"));

        // GitHub-hosted optional SuperMark parsers stay hidden until installed.
        for (parser_id, ext_id) in [
            ("commonmark", "supermark-parser-commonmark"),
            ("gfm", "supermark-parser-gfm"),
            ("extended", "supermark-parser-extended"),
            ("micromark", "supermark-parser-micromark"),
            ("gmarkdown", "supermark-parser-gmarkdown"),
        ] {
            assert!(!parser_available(parser_id, Some(&mgr)), "{parser_id} should not be offered before install");
            std::fs::write(mgr.scripts_dir().join(format!("{ext_id}.js")), "// parser").expect("write");
            mgr.config().reconcile_installed(&mgr.scripts_dir()).expect("reconcile");
            assert!(parser_available(parser_id, Some(&mgr)), "{parser_id} should be offered after install");
            mgr.set_extension_enabled(ext_id, false, "1.0.0").expect("disable parser");
            assert!(!parser_available(parser_id, Some(&mgr)), "{parser_id} should hide when disabled");
            assert!(parser_menu_script(&format!("view.parser.{parser_id}")).is_some());
        }
    }

    #[test]
    fn extension_shortcuts_cannot_take_editing_or_app_keys() {
        let spec = |key: &str, modifiers: &[&str]| -> UserMenuItemSpec {
            serde_json::from_value(json!({
                "title": "Change Mode",
                "key": key,
                "modifiers": modifiers,
            }))
            .expect("menu item")
        };
        // markedit-preview registers "Change Mode" as Command+V: on Windows that is Paste.
        assert_eq!(format_user_accelerator(&spec("V", &["Command"])), None);
        assert_eq!(format_user_accelerator(&spec("z", &["Command"])), None);
        // Keys the app already uses stay with the app (Ctrl+B is Format › Bold).
        assert_eq!(format_user_accelerator(&spec("B", &["Command"])), None);
        // Free combinations still work.
        assert_eq!(
            format_user_accelerator(&spec("V", &["Command", "Option"])),
            Some("CmdOrCtrl+Alt+V".to_string())
        );
    }

    #[test]
    fn find_menu_items_use_existing_find_bar_and_selection_apis() {
        for id in ["edit.find_next", "edit.find_previous", "edit.find_selection"] {
            let script = menu_id_to_web_script(id).expect(id);
            assert!(script.contains(".markedit-chrome-findbar-input"), "{id}");
            assert!(script.contains("selection?.getText"), "{id}");
            assert!(!script.contains("search?.selectedText"), "{id}");
        }
        // Print is handled natively (window.print is stubbed in release builds).
        assert!(menu_id_to_web_script("file.print").is_none());
        // Export items render the whole document in the frontend before saving.
        assert!(menu_id_to_web_script("file.exportPdf")
            .expect("export pdf")
            .contains("exportPdf"));
        assert!(menu_id_to_web_script("file.exportPng")
            .expect("export png")
            .contains("exportPng"));
        assert!(menu_id_to_web_script("file.exportJpg")
            .expect("export jpg")
            .contains("exportJpg"));
        assert!(menu_id_to_web_script("file.exportHtml")
            .expect("export html")
            .contains("exportHtml"));
        assert_eq!(
            menu_id_to_web_script("file.export_ext.hwpx").as_deref(),
            Some("window.chromeUI?.runExporterExtension?.(\"hwpx\");"),
        );
        assert_eq!(
            menu_id_to_web_script("file.export_ext.obsidian-markdown").as_deref(),
            Some("window.chromeUI?.runExporterExtension?.(\"obsidian-markdown\");"),
        );
        let mgr = DocumentManager::default();
        let spec = crate::document::ExporterMenuSpec {
            id: "slides".to_string(),
            name: "Interactive Slides (.html)".to_string(),
            extension: "html".to_string(),
            filter_name: Some("Slides HTML".to_string()),
        };
        assert!(mgr.set_exporter_menu_items(vec![spec.clone()]));
        assert!(!mgr.set_exporter_menu_items(vec![spec.clone()]));
        assert_eq!(mgr.exporter_menu_items().len(), 1);
        assert!(menu_id_to_web_script("file.new_from_template")
            .expect("new from template")
            .contains("openTemplatesModal"));
        assert!(menu_id_to_web_script("file.close")
            .expect("fold close")
            .contains("closeWorkspaceFolder"));
        assert!(menu_id_to_web_script("view.slide_preview")
            .expect("slide preview")
            .contains("toggleSlidePreview"));
        // View toggles are persisted.
        assert!(menu_id_to_web_script("view.line_numbers")
            .expect("line numbers")
            .contains("settings_update"));
    }

    fn collect_static_menu_ids() -> Vec<String> {
        let source = include_str!("mod.rs");
        let build_end = source
            .find("pub fn menu_id_to_web_script")
            .expect("menu_id_to_web_script marker");
        let build_src = &source[..build_end];
        let mut ids = Vec::new();
        for needle in ["with_id(\"", "shortcut_item(\""] {
            let mut rest = build_src;
            while let Some(pos) = rest.find(needle) {
                let after = &rest[pos + needle.len()..];
                if let Some(end) = after.find('"') {
                    let id = &after[..end];
                    if !id.is_empty() && !id.contains('{') {
                        ids.push(id.to_string());
                    }
                    rest = &after[end + 1..];
                } else {
                    break;
                }
            }
        }
        ids
    }

    #[test]
    fn every_static_menu_item_is_mapped_to_handler_or_script() {
        let static_ids = collect_static_menu_ids();
        assert!(static_ids.len() >= 90, "expected >=90 menu items, got {}", static_ids.len());

        // Dynamic/native handlers handled directly inside `handle_menu_event` &
        // `handle_extension_menu_event` rather than `menu_id_to_web_script`.
        let native_handled: std::collections::HashSet<&str> = [
            "app.updates",
            "app.open_settings_file",
            "app.quit",
            "file.recent_empty",
            "file.clear_recents",
            "file.open",
            "file.open_folder",
            "file.open_textbundle",
            "file.autosave",
            "file.new_from_clipboard",
            "file.save_all",
            "file.revert",
            "file.versions.delete",
            "file.reveal_in_folder",
            "file.copy_file_path",
            "file.copy_folder_path",
            "file.print",
            "file.exit",
            "view.zoom_in",
            "view.zoom_out",
            "view.zoom_reset",
            "view.fullscreen",
            "view.toggle_sidebar",
            "extensions.manage",
            "extensions.manage_parsers",
            "extensions.manage_exporters",
            "extensions.check_updates",
            "extensions.install_url",
            "extensions.open_folder",
            "extensions.reload",
            "window.minimize",
            "window.zoom",
            "window.float_on_top",
            "window.front",
            "help.manual",
            "help.homepage",
            "help.releases",
            "help.issue",
        ]
        .into_iter()
        .collect();

        for id in &static_ids {
            let has_script = menu_id_to_web_script(id).is_some() || parser_menu_script(id).is_some();
            let has_native = native_handled.contains(id.as_str());
            assert!(
                has_script || has_native,
                "Orphaned menu item `{id}`: neither mapped in `menu_id_to_web_script` nor handled in `handle_menu_event`"
            );

            if let Some(script) = menu_id_to_web_script(id).or_else(|| parser_menu_script(id)) {
                assert!(!script.trim().is_empty(), "empty script for {id}");
                let has_known_target = script.contains("window.webModules")
                    || script.contains("window.chromeUI")
                    || script.contains("window.__TAURI_INTERNALS__")
                    || script.contains("window.__markedit")
                    || script.contains("window.config");
                assert!(has_known_target, "unexpected JS target for `{id}`: {script}");
            }
        }
    }

    #[test]
    fn format_edit_view_and_go_menu_commands_generate_valid_bridge_payloads() {
        for (id, expected_substr) in [
            ("file.new", "resetEditor"),
            ("file.save", "save_document_content"),
            ("file.save_as", "saveAs: true"),
            ("file.versions.browse", "openVersionHistory"),
            ("file.open_git_repo", "openGitCloneModal"),
            ("edit.undo", "undo"),
            ("edit.redo", "redo"),
            ("edit.find", "openFindBar"),
            ("edit.replace", "openFindBar"),
            ("edit.goto_line", "openGotoLine"),
            ("edit.indent_more", "indentMore"),
            ("edit.indent_less", "indentLess"),
            ("edit.move_line_up", "moveLineUp"),
            ("edit.move_line_down", "moveLineDown"),
            ("edit.copy_line_up", "copyLineUp"),
            ("edit.copy_line_down", "copyLineDown"),
            ("edit.toggle_comment", "toggleLineComment"),
            ("edit.toggle_block_comment", "toggleBlockComment"),
            ("edit.font.bigger", "editor.fontSize"),
            ("edit.font.smaller", "editor.fontSize"),
            ("edit.font.reset", "editor.fontSize"),
            ("edit.read_only", "setReadOnlyMode"),
            ("format.h1", "\"level\":1"),
            ("format.h6", "\"level\":6"),
            ("format.bold", "toggleBold"),
            ("format.italic", "toggleItalic"),
            ("format.strikethrough", "toggleStrikethrough"),
            ("format.bullet", "toggleBullet"),
            ("format.numbering", "toggleNumbering"),
            ("format.todo", "toggleTodo"),
            ("format.inline_code", "toggleInlineCode"),
            ("format.code_block", "insertCodeBlock"),
            ("format.inline_math", "toggleInlineMath"),
            ("format.math_block", "insertMathBlock"),
            ("format.blockquote", "toggleBlockquote"),
            ("format.hr", "insertHorizontalRule"),
            ("format.subscript", "toggleSubscript"),
            ("format.superscript", "toggleSuperscript"),
            ("format.highlight", "toggleHighlight"),
            ("format.underline", "toggleUnderline"),
            ("format.callout", "[!NOTE]"),
            ("format.fenced_div", ":::{.warning"),
            ("format.tabset", "::::{.tabset}"),
            ("format.page_break", "<!-- pagebreak -->"),
            ("format.wikilink", "[[doc]]"),
            ("format.footnote", "[^1]"),
            ("format.toc", "[TOC]"),
            ("format.crossref", "[#label]"),
            ("format.variable", "{{key}}"),
            ("format.include", "@include path"),
            ("format.keyboard", "[Ctrl]+[S]"),
            ("format.exec_chunk", "```{python run}"),
            ("format.render_chunk", "```{plantuml render"),
            ("format.math_number", "[#eq:energy]"),
            ("format.def_list", ": definition"),
            ("view.toc", "toggleToc"),
            ("view.stats", "toggleStatistics"),
            ("view.knowledge_graph", "openGraphModal"),
            ("view.reference_pane", "toggleReferencePane"),
            ("view.diagnostics", "openDiagnosticsModal"),
            ("view.active_line", "showActiveLineIndicator"),
            ("view.line_wrapping", "lineWrapping"),
            ("view.invisibles", "invisiblesBehavior"),
            ("view.typewriter", "typewriterMode"),
            ("view.focus", "focusMode"),
            ("view.le_crlf", "\"lineEndings\":2"),
            ("view.le_lf", "\"lineEndings\":1"),
            ("view.le_cr", "\"lineEndings\":3"),
            ("go.back", "navigateGoBack"),
            ("go.header", "toggleToc"),
        ] {
            let script = menu_id_to_web_script(id).unwrap_or_else(|| panic!("missing script for {id}"));
            assert!(
                script.contains(expected_substr),
                "menu `{id}` script `{script}` did not contain `{expected_substr}`"
            );
        }
    }

    #[test]
    fn extension_menu_scripts_wire_reload_and_url_install_feedback() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = ExtensionManager::new(tmp.path());
        let reload = extensions_reload_script(&mgr);
        assert_eq!(reload, "window.__markeditReloadExtensions__?.();");

        let install_url = extensions_install_url_script();
        assert!(install_url.contains("showTextBox"));
        assert!(install_url.contains("install_extension_from_url"));
        assert!(install_url.contains(".trim()"));
        assert!(install_url.contains("showAlert"));
    }

    #[test]
    fn every_mt_key_in_menu_builder_has_8_language_translations() {
        let source = include_str!("mod.rs");
        let build_end = source
            .find("pub fn menu_id_to_web_script")
            .expect("menu_id_to_web_script marker");
        let build_src = &source[..build_end];
        let mut rest = build_src;
        let mut keys = Vec::new();
        while let Some(pos) = rest.find("mt(\"") {
            let after = &rest[pos + 4..];
            if let Some(end) = after.find('"') {
                keys.push(&after[..end]);
                rest = &after[end + 1..];
            } else {
                break;
            }
        }
        assert!(keys.len() >= 100, "expected >=100 mt() calls, got {}", keys.len());
        for key in keys {
            assert!(
                i18n::has_menu_translation(key),
                "menu key '{key}' is missing from MENU_TRANSLATIONS"
            );
            for lang in i18n::MENU_LANGUAGES {
                let translated = i18n::translate_menu(lang, key);
                assert!(!translated.trim().is_empty(), "empty translation for '{key}' in {lang}");
            }
        }
    }

    #[test]
    fn help_menu_urls_follow_active_language_across_all_8_locales() {
        let repo_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("workspace root")
            .to_path_buf();

        let expected = [
            ("en", "https://github.com/firegong/SuperMark", "README.md", "manual/README.md"),
            ("ko", "https://github.com/firegong/SuperMark/blob/main/README.ko.md", "README.ko.md", "manual/ko/README.md"),
            ("ja", "https://github.com/firegong/SuperMark/blob/main/README.ja.md", "README.ja.md", "manual/ja/README.md"),
            ("zh-Hans", "https://github.com/firegong/SuperMark/blob/main/README.zh-CN.md", "README.zh-CN.md", "manual/zh-CN/README.md"),
            ("zh-Hant", "https://github.com/firegong/SuperMark/blob/main/README.zh-TW.md", "README.zh-TW.md", "manual/zh-TW/README.md"),
            ("es", "https://github.com/firegong/SuperMark/blob/main/README.es.md", "README.es.md", "manual/es/README.md"),
            ("fr", "https://github.com/firegong/SuperMark/blob/main/README.fr.md", "README.fr.md", "manual/fr/README.md"),
            ("de", "https://github.com/firegong/SuperMark/blob/main/README.de.md", "README.de.md", "manual/de/README.md"),
        ];

        for (lang, home_url, home_rel, manual_rel) in expected {
            assert_eq!(help_url_for_language("help.homepage", lang), Some(home_url));
            assert!(repo_root.join(home_rel).is_file(), "missing {home_rel}");

            let manual_url = help_url_for_language("help.manual", lang).expect("help.manual url");
            assert!(
                manual_url.ends_with(manual_rel),
                "unexpected manual URL for {lang}: {manual_url}"
            );
            assert!(repo_root.join(manual_rel).is_file(), "missing {manual_rel}");
        }

        // Locale variants resolve cleanly via settings::resolve_ui_language
        assert_eq!(
            help_url_for_language("help.manual", "ko-KR"),
            Some("https://github.com/firegong/SuperMark/blob/main/manual/ko/README.md")
        );
        assert_eq!(
            help_url_for_language("help.homepage", "zh-TW"),
            Some("https://github.com/firegong/SuperMark/blob/main/README.zh-TW.md")
        );
        assert_eq!(
            help_url_for_language("help.releases", "ko"),
            Some(crate::updates::RELEASES_PAGE)
        );
        assert_eq!(
            help_url_for_language("help.issue", "en"),
            Some("https://github.com/firegong/SuperMark/issues")
        );
        assert_eq!(help_url_for_language("help.unknown", "en"), None);
    }
}
