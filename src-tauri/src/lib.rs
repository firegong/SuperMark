pub mod bridge;
pub mod citations;
pub mod clipboard_image;
pub mod code_exec;
pub mod diagnostics;
pub mod diagrams;
pub mod document;
pub mod drag_drop;
pub mod extensions;
pub mod git;
pub mod hwpx;
pub mod knowledge;
pub mod licenses;
pub mod markdown;
pub mod menu;
pub mod links;
pub mod pages;
pub mod pandoc;
pub mod pdf;
pub mod platform_integration;
pub mod settings;
pub mod search;
pub mod templates;
pub mod updates;
pub mod windows_theme;

use base64::Engine as _;
use bridge::{dispatch_bridge_message, BridgeMessage, WebBridge};
use document::DocumentManager;
use rfd::{MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
use serde_json::{json, Value};
use settings::SettingsManager;
use std::path::PathBuf;
use tauri::{
    AppHandle, DragDropEvent, Manager, RunEvent, Runtime, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

/// Whether a file on disk is the text the session already has in memory. The session keeps
/// newline-normalized text without a BOM, while the file uses the document's line endings
/// (CRLF by default), so a byte comparison would treat our own saves as external edits.
fn same_document_text(disk: &str, cached: &str) -> bool {
    let normalized = disk.replace("\r\n", "\n").replace('\r', "\n");
    normalized.strip_prefix('\u{feff}').unwrap_or(&normalized) == cached
}

/// Opens a clicked link safely (see links.rs): web and mail links in the system, documents in the
/// app (or the window that already has them), other files only revealed, unsafe links ignored.
/// Async: dialogs are shown with rfd's async API, which is safe off the main thread on macOS.
async fn follow_link<R: Runtime>(window: &WebviewWindow<R>, href: &str) {
    let app = window.app_handle();
    let doc_mgr = app.state::<DocumentManager>();
    let base_dir = doc_mgr.with_session(window.label(), |s| {
        s.file_path.as_ref().and_then(|path| path.parent().map(PathBuf::from))
    });
    match links::resolve_link(href, base_dir.as_deref()) {
        links::LinkTarget::External(url) => menu::open_in_shell(&url),
        links::LinkTarget::Document(path) => menu::open_document_path(app, path),
        links::LinkTarget::Reveal(path) => links::reveal_in_file_manager(&path),
        links::LinkTarget::NotFound(path) => {
            let message = if base_dir.is_none() && path.is_relative() {
                format!("Save this document first to follow relative links:\n{}", path.display())
            } else {
                format!("The linked file was not found:\n{}", path.display())
            };
            rfd::AsyncMessageDialog::new()
                .set_title("SuperMark-Edit")
                .set_description(message)
                .set_level(MessageLevel::Warning)
                .set_buttons(MessageButtons::Ok)
                .show()
                .await;
        }
        links::LinkTarget::Ignored => {}
    }
}

/// Standard buttons for `count` requested buttons (custom labels need a Windows feature rfd does
/// not enable here): 1 → OK, 2 → OK/Cancel, 3+ → Yes/No/Cancel. The result is the index of the
/// clicked button in the requested order.
fn alert_buttons(count: usize) -> MessageButtons {
    match count {
        0 | 1 => MessageButtons::Ok,
        2 => MessageButtons::OkCancel,
        _ => MessageButtons::YesNoCancel,
    }
}

fn alert_result_index(result: &MessageDialogResult) -> i64 {
    match result {
        MessageDialogResult::Ok | MessageDialogResult::Yes => 0,
        MessageDialogResult::No => 1,
        MessageDialogResult::Cancel => 1,
        MessageDialogResult::Custom(_) => 0,
    }
}

async fn show_alert(params: &Value) -> i64 {
    let text = |key: &str| params.get(key).and_then(Value::as_str).unwrap_or("").to_string();
    let buttons = params.get("buttons").and_then(Value::as_array).map(Vec::len).unwrap_or(0);
    let title = text("title");
    let result = rfd::AsyncMessageDialog::new()
        .set_title(if title.is_empty() { "SuperMark-Edit" } else { title.as_str() })
        .set_description(text("message"))
        .set_level(MessageLevel::Info)
        .set_buttons(alert_buttons(buttons))
        .show()
        .await;
    // Yes/No/Cancel: Cancel is the third button.
    if buttons >= 3 && result == MessageDialogResult::Cancel {
        return 2;
    }
    alert_result_index(&result)
}

async fn show_open_panel(window: &WebviewWindow, params: &Value) -> Option<Vec<String>> {
    let options = params.get("options").unwrap_or(params);
    let title = options
        .get("title")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty());
    let selection_type = options
        .get("selectionType")
        .and_then(Value::as_str)
        .unwrap_or("files");
    let allows_multiple = options
        .get("allowsMultipleSelection")
        .and_then(Value::as_bool)
        .unwrap_or(false);

    let mut dialog = rfd::AsyncFileDialog::new().set_parent(window);
    if let Some(title) = title {
        dialog = dialog.set_title(title);
    }

    if selection_type == "directories" {
        if allows_multiple {
            dialog.pick_folders().await.map(|handles| {
                handles
                    .into_iter()
                    .map(|h| h.path().to_string_lossy().into_owned())
                    .collect()
            })
        } else {
            dialog
                .pick_folder()
                .await
                .map(|h| vec![h.path().to_string_lossy().into_owned()])
        }
    } else if allows_multiple {
        dialog.pick_files().await.map(|handles| {
            handles
                .into_iter()
                .map(|h| h.path().to_string_lossy().into_owned())
                .collect()
        })
    } else {
        dialog
            .pick_file()
            .await
            .map(|h| vec![h.path().to_string_lossy().into_owned()])
    }
}

async fn show_save_panel(window: &WebviewWindow, params: &Value) -> bool {
    let options = params.get("options").unwrap_or(params);
    let mut dialog = rfd::AsyncFileDialog::new().set_parent(window);
    if let Some(file_name) = options
        .get("fileName")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
    {
        dialog = dialog.set_file_name(file_name);
    }

    let Some(handle) = dialog.save_file().await else {
        return false;
    };
    let path = handle.path();

    let bytes = if let Some(text) = options.get("string").and_then(Value::as_str) {
        text.as_bytes().to_vec()
    } else if let Some(b64) = options.get("data").and_then(Value::as_str) {
        match base64::engine::general_purpose::STANDARD.decode(b64.trim()) {
            Ok(decoded) => decoded,
            Err(_) => return false,
        }
    } else {
        Vec::new()
    };

    std::fs::write(path, bytes).is_ok()
}

fn play_system_beep() {
    #[cfg(target_os = "windows")]
    unsafe {
        use windows::Win32::System::Diagnostics::Debug::MessageBeep;
        use windows::Win32::UI::WindowsAndMessaging::MB_OK;
        let _ = MessageBeep(MB_OK);
    }
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("osascript")
            .args(["-e", "beep"])
            .spawn();
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        eprint!("\x07");
    }
}

/// Renders Markdown natively in Rust on a blocking worker thread (`PERF-001` Phase 4).
/// Returns `handled: false` immediately when SuperMark Format extensions require the TS engine.
#[tauri::command]
async fn render_markdown_native(markdown: String) -> Result<markdown::NativeRenderResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let res = markdown::render_markdown_native(&markdown);
        if res.handled {
            diagnostics::record_native_markdown_render(res.bytes, res.elapsed_ms);
        }
        res
    })
    .await
    .map_err(|e| format!("native markdown worker failed: {e}"))
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct PerfDiagnosticsReport {
    startup: diagnostics::PerfSnapshot,
    benchmark: Option<markdown::NativeBenchmarkReport>,
    platform: &'static str,
}

/// Returns desktop startup timing milestones, last native render metrics, and an optional
/// Rust Markdown throughput benchmark (`benchmark_lines` lines).
#[tauri::command]
async fn perf_diagnostics(benchmark_lines: Option<usize>) -> Result<PerfDiagnosticsReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let benchmark = benchmark_lines.map(markdown::benchmark_native_markdown);
        PerfDiagnosticsReport {
            startup: diagnostics::perf_snapshot(),
            benchmark,
            platform: std::env::consts::OS,
        }
    })
    .await
    .map_err(|e| format!("perf diagnostics failed: {e}"))
}

/// A link clicked in the preview.
#[tauri::command]
async fn open_link(window: WebviewWindow, href: String) -> Result<(), String> {
    follow_link(&window, &href).await;
    Ok(())
}

#[tauri::command]
async fn handle_bridge_message(
    window: WebviewWindow,
    doc_mgr: State<'_, DocumentManager>,
    message: BridgeMessage,
) -> Result<Value, String> {
    let label = window.label().to_string();

    // MarkEdit.openDocument (extensions): like File > Open — a new window, or the one that
    // already shows the file — never replacing this window's (possibly unsaved) document.
    if message.module_name == "api" && message.method_name == "openDocument" {
        let path = serde_json::from_str::<Value>(&message.parameters)
            .ok()
            .and_then(|params| params.get("path").and_then(Value::as_str).map(PathBuf::from));
        let Some(path) = path.filter(|path| path.exists()) else {
            return Ok(json!(false));
        };
        menu::open_document_path(window.app_handle(), path);
        menu::refresh_app_menu(window.app_handle());
        return Ok(json!(true));
    }

    // MarkEdit.showAlert (extensions): a real dialog; returns the index of the clicked button.
    if message.module_name == "api" && message.method_name == "showAlert" {
        let params = serde_json::from_str::<Value>(&message.parameters).unwrap_or(Value::Null);
        return Ok(json!(show_alert(&params).await));
    }

    if message.module_name == "api" && message.method_name == "showOpenPanel" {
        let params = serde_json::from_str::<Value>(&message.parameters).unwrap_or(Value::Null);
        return Ok(json!(show_open_panel(&window, &params).await));
    }

    if message.module_name == "api" && message.method_name == "showSavePanel" {
        let params = serde_json::from_str::<Value>(&message.parameters).unwrap_or(Value::Null);
        return Ok(json!(show_save_panel(&window, &params).await));
    }

    if message.module_name == "api" && message.method_name == "terminateApp" {
        window.app_handle().exit(0);
        return Ok(Value::Null);
    }

    if message.module_name == "api" && message.method_name == "relaunchApp" {
        window.app_handle().restart();
    }

    if message.module_name == "api" && message.method_name == "playSystemBeep" {
        play_system_beep();
        return Ok(Value::Null);
    }

    if message.module_name == "core" && message.method_name == "notifyWindowDidLoad" {
        diagnostics::record_window_did_load();
    }

    let (response, followup_js) = dispatch_bridge_message(&label, &message, &doc_mgr)?;

    // Ctrl+click on a link in the editor.
    if message.module_name == "core" && message.method_name == "notifyLinkClicked" {
        let link = serde_json::from_str::<Value>(&message.parameters)
            .ok()
            .and_then(|params| params.get("link").and_then(Value::as_str).map(str::to_string));
        if let Some(link) = link {
            follow_link(&window, &link).await;
        }
    }

    if message.module_name == "core" && message.method_name == "notifyViewDidUpdate" {
        let new_title = doc_mgr.with_session(&label, |s| s.display_title());
        let _ = window.set_title(&new_title);
    }

    if message.module_name == "api"
        && (message.method_name == "addMainMenuItems" || message.method_name == "openDocument")
    {
        menu::refresh_app_menu(window.app_handle());
    }

    if let Some(script) = followup_js {
        let _ = window.eval(&script);
    }

    // `window.close()` in the editor is bridged to `core.notifyWindowClose` (index.ts). Close
    // the window for real; CloseRequested still prompts if the document has unsaved changes.
    // This is also what closes the window after "Yes" (save) in the close prompt.
    if message.module_name == "core" && message.method_name == "notifyWindowClose" {
        let _ = window.close();
    }

    Ok(response)
}

#[tauri::command]
async fn save_document_content(
    window: WebviewWindow,
    doc_mgr: State<'_, DocumentManager>,
    text: String,
    save_as: bool,
    silent: Option<bool>,
) -> Result<bool, String> {
    let label = window.label().to_string();
    let existing_path = doc_mgr.with_session(&label, |s| s.file_path.clone());
    let silent = silent.unwrap_or(false);
    let user_settings = SettingsManager::new().load_user_settings();

    let target_path = if save_as || existing_path.is_none() {
        let ext = user_settings
            .new_filename_extension
            .trim()
            .trim_start_matches('.');
        let ext = if ext.is_empty() { "md" } else { ext };
        // Parent the dialog to the window so it is modal and the editor cannot change underneath it.
        crate::document::add_document_file_filters_async(
            rfd::AsyncFileDialog::new().set_parent(&window),
            true,
        )
        .set_file_name(format!("Untitled.{ext}"))
        .save_file()
        .await
        .map(|handle| handle.path().to_path_buf())
    } else {
        existing_path
    };

    let Some(path) = target_path else {
        return Ok(false);
    };

    // Mark this path as ignored so our own write doesn't trigger a reload prompt.
    let app = window.app_handle();
    if let Some(watcher) = app.try_state::<crate::document::watcher::ExternalFileWatcher>() {
        watcher.ignore(&path);
    }

    let saved_editor_text = text.clone();
    let mut formatted_text = text;
    if user_settings.trim_trailing_whitespace {
        formatted_text = formatted_text
            .split('\n')
            .map(|line| line.trim_end_matches([' ', '\t', '\r']))
            .collect::<Vec<_>>()
            .join("\n");
    }
    if user_settings.insert_final_newline && !formatted_text.is_empty() && !formatted_text.ends_with('\n') {
        formatted_text.push('\n');
    }

    let (new_title, encoding, line_endings) = doc_mgr.with_session(&label, |s| {
        s.save_as(&path, &formatted_text)?;
        Ok::<(String, String, &'static str), String>((
            s.display_title(),
            s.display_encoding(),
            s.line_ending_label(),
        ))
    })?;

    let is_workspace_bookmark_file = path
        .to_string_lossy()
        .replace('\\', "/")
        .ends_with("/.supermark/bookmark.json");
    let _ = doc_mgr.versions().record_version(&path, &formatted_text);
    doc_mgr.push_recent(path);
    doc_mgr.clear_backup_snapshot(&label);
    if !silent {
        menu::refresh_app_menu(window.app_handle());
        let _ = window.set_title(&new_title);
    }
    if !silent {
        persist_last_session(window.app_handle(), None);
    }
    // Only mark the buffer clean if it still holds exactly what was saved; edits made while the
    // save was in progress must keep the document dirty so closing still prompts.
    let bookmark_reload_stmt = if is_workspace_bookmark_file {
        "window.dispatchEvent(new CustomEvent('markedit-reload-bookmarks'));"
    } else {
        ""
    };
    let saved_json = serde_json::to_string(&saved_editor_text).unwrap_or_else(|_| "null".to_string());
    let _ = window.eval(&format!(
        "(function() {{ const saved = {saved_json}; const current = window.webModules?.core?.getEditorText?.(); if (current === undefined || current === saved) {{ {} }} {} {} }})();",
        WebBridge::mark_content_clean(),
        WebBridge::document_meta_changed(&encoding, line_endings),
        bookmark_reload_stmt
    ));
    Ok(true)
}

/// The editor reports its view mode, Markdown parser and preview scroll sync so the View
/// menu can show them as checkmarks. Only the focused window's state is shown.
#[tauri::command]
async fn view_state_changed(
    window: WebviewWindow,
    mode: String,
    renderer: String,
    sync_scroll: bool,
) -> Result<(), String> {
    let others_focused = window
        .app_handle()
        .webview_windows()
        .values()
        .any(|other| other.label() != window.label() && other.is_focused().unwrap_or(false));
    if !others_focused {
        menu::apply_view_state(
            window.app_handle(),
            menu::ViewState {
                mode,
                renderer,
                sync_scroll,
            },
        );
    }
    Ok(())
}

/// Renders a PlantUML / D2 / Graphviz diagram with the locally installed tool (see `diagrams`).
/// Errors start with `not-installed:` (try another renderer) or `failed:` (diagram error).
#[tauri::command]
async fn diagram_render_local(
    lang: String,
    source: String,
    format: Option<String>,
) -> Result<String, String> {
    let settings = SettingsManager::new().load_user_settings();
    let requested_format = format.unwrap_or_else(|| "svg".to_string());
    tauri::async_runtime::spawn_blocking(move || {
        diagrams::render_local_with_java_and_format(
            &lang,
            &source,
            &requested_format,
            |tool| match tool {
                "plantuml" => settings.plantuml_command.clone(),
                "d2" => settings.d2_command.clone(),
                "graphviz" => {
                    if settings.graphviz_command.trim().is_empty() {
                        "dot".to_string()
                    } else {
                        settings.graphviz_command.clone()
                    }
                }
                other => other.to_string(),
            },
            &settings.java_home,
        )
        .map_err(|err| err.to_bridge_string())
    })
    .await
    .map_err(|err| format!("failed: {err}"))?
}

/// Executes an allowlisted SuperMark Format code chunk (`{lang run}`) when explicitly enabled in
/// Settings → Preview (`enableCodeExecution`), optionally reusing `.cache/<label>.json`.
#[tauri::command]
async fn execute_code_chunk(
    lang: String,
    code: String,
    label: Option<String>,
    use_cache: Option<bool>,
    document_path: Option<String>,
) -> Result<String, String> {
    let settings = SettingsManager::new().load_user_settings();
    if !settings.enable_code_execution {
        return Err("disabled: Code chunk execution is disabled in Settings → Preview.".to_string());
    }

    let doc_dir = document_path
        .as_deref()
        .map(std::path::PathBuf::from)
        .and_then(|p| p.parent().map(std::path::Path::to_path_buf));
    let working_dir = doc_dir.clone().unwrap_or_else(std::env::temp_dir);
    let cache_enabled = use_cache.unwrap_or(true);
    let timeout_secs = u64::from(settings.code_execution_timeout_seconds);

    tauri::async_runtime::spawn_blocking(move || {
        if cache_enabled {
            if let (Some(dir), Some(lbl)) = (doc_dir.as_deref(), label.as_deref()) {
                if let Some(cached) = code_exec::read_chunk_cache(dir, lbl, "chunk", &lang, &code) {
                    return Ok(cached);
                }
            }
        }

        let output = code_exec::execute_chunk_process(&lang, &code, &working_dir, timeout_secs)?;
        if cache_enabled {
            if let (Some(dir), Some(lbl)) = (doc_dir.as_deref(), label.as_deref()) {
                let _ = code_exec::write_chunk_cache(dir, lbl, "chunk", &lang, &code, &output);
            }
        }
        Ok(output)
    })
    .await
    .map_err(|err| format!("Execution task failed: {err}"))?
}

#[tauri::command]
async fn doc_cache_read(
    document_path: String,
    label: String,
    kind: String,
    key: String,
    content: String,
) -> Result<Option<String>, String> {
    let Some(doc_dir) = std::path::PathBuf::from(document_path)
        .parent()
        .map(std::path::Path::to_path_buf)
    else {
        return Ok(None);
    };
    Ok(code_exec::read_chunk_cache(&doc_dir, &label, &kind, &key, &content))
}

#[tauri::command]
async fn doc_cache_write(
    document_path: String,
    label: String,
    kind: String,
    key: String,
    content: String,
    output: String,
) -> Result<(), String> {
    let Some(doc_dir) = std::path::PathBuf::from(document_path)
        .parent()
        .map(std::path::Path::to_path_buf)
    else {
        return Ok(());
    };
    code_exec::write_chunk_cache(&doc_dir, &label, &kind, &key, &content, &output)
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ExternalToolEntry {
    tool: String,
    setting_key: String,
    configured_path: String,
    resolved_path: Option<String>,
    available: bool,
    version: Option<String>,
    error: Option<String>,
    auto_connected: bool,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ExternalToolsSnapshot {
    tools: Vec<ExternalToolEntry>,
    settings: Value,
}

fn is_unset_or_default_tool_value(tool: &str, value: &str) -> bool {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return true;
    }
    match tool {
        "pandoc" => trimmed.eq_ignore_ascii_case("pandoc"),
        "plantuml" => trimmed.eq_ignore_ascii_case("plantuml"),
        "d2" => trimmed.eq_ignore_ascii_case("d2"),
        "graphviz" => trimmed.eq_ignore_ascii_case("dot") || trimmed.eq_ignore_ascii_case("graphviz"),
        "git" => trimmed.eq_ignore_ascii_case("git"),
        _ => false,
    }
}

fn inspect_and_connect_external_tools_sync(
    app: Option<&AppHandle>,
    auto_connect: bool,
    force_redetect: bool,
) -> Result<ExternalToolsSnapshot, String> {
    let mgr = SettingsManager::new();
    inspect_and_connect_external_tools_with_mgr(&mgr, app, auto_connect, force_redetect)
}

fn inspect_and_connect_external_tools_with_mgr(
    mgr: &SettingsManager,
    app: Option<&AppHandle>,
    auto_connect: bool,
    force_redetect: bool,
) -> Result<ExternalToolsSnapshot, String> {
    let mut settings = mgr.load_user_settings();
    let mut patch = serde_json::Map::new();
    let mut tools = Vec::new();

    // 1. Pandoc
    let pandoc_configured = settings.pandoc_command.trim().to_string();
    let mut pandoc_status = pandoc::pandoc_status_with_command(&pandoc_configured);
    let mut pandoc_connected = false;
    if auto_connect
        && ((is_unset_or_default_tool_value("pandoc", &pandoc_configured) && (!pandoc_status.available || pandoc_configured != pandoc_status.command))
            || (force_redetect && !pandoc_status.available))
    {
        let detected = pandoc::pandoc_status_with_command("");
        if detected.available && !detected.command.trim().is_empty() {
            if detected.command != pandoc_configured {
                patch.insert("pandocCommand".to_string(), json!(detected.command));
                settings.pandoc_command = detected.command.clone();
                pandoc_connected = true;
            }
            pandoc_status = detected;
        }
    }
    tools.push(ExternalToolEntry {
        tool: "pandoc".to_string(),
        setting_key: "pandocCommand".to_string(),
        configured_path: settings.pandoc_command.clone(),
        resolved_path: if pandoc_status.available {
            Some(pandoc_status.command.clone())
        } else {
            None
        },
        available: pandoc_status.available,
        version: pandoc_status.version,
        error: pandoc_status.error,
        auto_connected: pandoc_connected,
    });

    // 2. Java (OpenJDK) - check before PlantUML so PlantUML uses connected OpenJDK
    let java_configured = settings.java_home.trim().to_string();
    let mut java_status = diagrams::java_tool_status(&java_configured);
    let mut java_connected = false;
    if auto_connect
        && (java_configured.is_empty() || (force_redetect && !java_status.available))
    {
        let detected = diagrams::java_tool_status("");
        if detected.available {
            if let Some(ref resolved) = detected.resolved_path {
                if resolved != &java_configured {
                    patch.insert("javaHome".to_string(), json!(resolved));
                    settings.java_home = resolved.clone();
                    java_connected = true;
                }
            }
            java_status = detected;
        }
    }
    tools.push(ExternalToolEntry {
        tool: "java".to_string(),
        setting_key: "javaHome".to_string(),
        configured_path: settings.java_home.clone(),
        resolved_path: java_status.resolved_path.clone(),
        available: java_status.available,
        version: java_status.version,
        error: java_status.error,
        auto_connected: java_connected,
    });

    // 3. PlantUML
    let puml_configured = settings.plantuml_command.trim().to_string();
    let mut puml_status = diagrams::tool_status_with_java("plantuml", &puml_configured, &settings.java_home);
    let mut puml_connected = false;
    if auto_connect
        && (is_unset_or_default_tool_value("plantuml", &puml_configured)
            || (force_redetect && !puml_status.available))
    {
        let detected = diagrams::tool_status_with_java("plantuml", "", &settings.java_home);
        if detected.available {
            if let Some(ref resolved) = detected.resolved_path {
                if resolved != &puml_configured {
                    patch.insert("plantumlCommand".to_string(), json!(resolved));
                    settings.plantuml_command = resolved.clone();
                    puml_connected = true;
                }
            }
            puml_status = detected;
        }
    }
    tools.push(ExternalToolEntry {
        tool: "plantuml".to_string(),
        setting_key: "plantumlCommand".to_string(),
        configured_path: settings.plantuml_command.clone(),
        resolved_path: puml_status.resolved_path.clone(),
        available: puml_status.available,
        version: puml_status.version,
        error: puml_status.error,
        auto_connected: puml_connected,
    });

    // 4. D2
    let d2_configured = settings.d2_command.trim().to_string();
    let mut d2_status = diagrams::tool_status("d2", &d2_configured);
    let mut d2_connected = false;
    if auto_connect
        && (is_unset_or_default_tool_value("d2", &d2_configured)
            || (force_redetect && !d2_status.available))
    {
        let detected = diagrams::tool_status("d2", "");
        if detected.available {
            if let Some(ref resolved) = detected.resolved_path {
                if resolved != &d2_configured {
                    patch.insert("d2Command".to_string(), json!(resolved));
                    settings.d2_command = resolved.clone();
                    d2_connected = true;
                }
            }
            d2_status = detected;
        }
    }
    tools.push(ExternalToolEntry {
        tool: "d2".to_string(),
        setting_key: "d2Command".to_string(),
        configured_path: settings.d2_command.clone(),
        resolved_path: d2_status.resolved_path.clone(),
        available: d2_status.available,
        version: d2_status.version,
        error: d2_status.error,
        auto_connected: d2_connected,
    });

    // 5. Graphviz (dot)
    let gv_configured = settings.graphviz_command.trim().to_string();
    let mut gv_status = diagrams::tool_status("graphviz", &gv_configured);
    let mut gv_connected = false;
    if auto_connect
        && (is_unset_or_default_tool_value("graphviz", &gv_configured)
            || (force_redetect && !gv_status.available))
    {
        let detected = diagrams::tool_status("graphviz", "");
        if detected.available {
            if let Some(ref resolved) = detected.resolved_path {
                if resolved != &gv_configured {
                    patch.insert("graphvizCommand".to_string(), json!(resolved));
                    settings.graphviz_command = resolved.clone();
                    gv_connected = true;
                }
            }
            gv_status = detected;
        }
    }
    tools.push(ExternalToolEntry {
        tool: "graphviz".to_string(),
        setting_key: "graphvizCommand".to_string(),
        configured_path: settings.graphviz_command.clone(),
        resolved_path: gv_status.resolved_path.clone(),
        available: gv_status.available,
        version: gv_status.version,
        error: gv_status.error,
        auto_connected: gv_connected,
    });

    // 6. Git
    let git_configured = settings.git_command.trim().to_string();
    let mut git_status = git::git_tool_status(&git_configured);
    let mut git_connected = false;
    if auto_connect
        && (is_unset_or_default_tool_value("git", &git_configured)
            || (force_redetect && !git_status.available))
    {
        let detected = git::git_tool_status("");
        if detected.available {
            if let Some(ref resolved) = detected.resolved_path {
                if resolved != &git_configured {
                    patch.insert("gitCommand".to_string(), json!(resolved));
                    settings.git_command = resolved.clone();
                    git_connected = true;
                }
            }
            git_status = detected;
        }
    }
    tools.push(ExternalToolEntry {
        tool: "git".to_string(),
        setting_key: "gitCommand".to_string(),
        configured_path: settings.git_command.clone(),
        resolved_path: git_status.resolved_path.clone(),
        available: git_status.available,
        version: git_status.version,
        error: git_status.error,
        auto_connected: git_connected,
    });

    if !patch.is_empty() {
        if let Some(handle) = app {
            if let Some(watcher) = handle.try_state::<crate::document::watcher::ExternalFileWatcher>() {
                watcher.ignore(mgr.settings_file_path());
            }
        }
        let updated = mgr.update_user_settings(&Value::Object(patch))?;
        git::set_git_command(&updated.git_command);
        if let Some(handle) = app {
            let sync_js = mgr.build_live_sync_js(&updated);
            for (_, webview) in handle.webview_windows() {
                let _ = webview.eval(&sync_js);
            }
        }
        settings = updated;
    } else {
        git::set_git_command(&settings.git_command);
    }

    Ok(ExternalToolsSnapshot {
        tools,
        settings: settings.to_frontend_value(),
    })
}

/// Reports which local diagram & export tools are installed (Settings → Check Local Tools).
#[tauri::command]
async fn diagram_tools_status() -> Result<Vec<diagrams::ToolStatus>, String> {
    let settings = SettingsManager::new().load_user_settings();
    tauri::async_runtime::spawn_blocking(move || {
        vec![
            diagrams::java_tool_status(&settings.java_home),
            diagrams::tool_status_with_java("plantuml", &settings.plantuml_command, &settings.java_home),
            diagrams::tool_status("d2", &settings.d2_command),
            diagrams::tool_status("graphviz", &settings.graphviz_command),
        ]
    })
    .await
    .map_err(|err| err.to_string())
}

/// Auto-detects non-embedded external tools (Pandoc, OpenJDK, PlantUML, D2, Graphviz, Git),
/// optionally connects found paths into user settings, and returns detailed status + settings.
#[tauri::command]
async fn inspect_external_tools(
    app: AppHandle,
    auto_connect: Option<bool>,
    force_redetect: Option<bool>,
) -> Result<ExternalToolsSnapshot, String> {
    let should_connect = auto_connect.unwrap_or(true);
    let force = force_redetect.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        inspect_and_connect_external_tools_sync(Some(&app), should_connect, force)
    })
    .await
    .map_err(|err| err.to_string())?
}

/// Opens a native file or folder picker for connecting a non-embedded external executable/runtime.
#[tauri::command]
async fn pick_tool_executable(
    window: WebviewWindow,
    tool: String,
) -> Result<Option<String>, String> {
    let title = match tool.as_str() {
        "pandoc" => "Select Pandoc Executable",
        "java" => "Select OpenJDK / Java Folder",
        "plantuml" => "Select PlantUML Executable or plantuml.jar",
        "d2" => "Select D2 Executable",
        "graphviz" => "Select Graphviz (dot) Executable",
        "git" => "Select Git Executable",
        _ => "Select External Tool Executable",
    };

    if tool == "java" {
        return Ok(rfd::AsyncFileDialog::new()
            .set_title(title)
            .set_parent(&window)
            .pick_folder()
            .await
            .map(|handle| handle.path().to_string_lossy().into_owned()));
    }

    #[allow(unused_mut)]
    let mut dialog = rfd::AsyncFileDialog::new()
        .set_title(title)
        .set_parent(&window);
    #[cfg(windows)]
    {
        if tool == "plantuml" {
            dialog = dialog.add_filter("Executable or JAR", &["jar", "exe", "cmd", "bat"]);
        } else {
            dialog = dialog.add_filter("Executable", &["exe", "cmd", "bat"]);
        }
    }
    Ok(dialog
        .pick_file()
        .await
        .map(|handle| handle.path().to_string_lossy().into_owned()))
}

/// Searches the system for installed OpenJDK / Java runtimes (Settings → Find OpenJDK).
#[tauri::command]
async fn find_java_installations() -> Result<Vec<diagrams::JavaInstallation>, String> {
    tauri::async_runtime::spawn_blocking(diagrams::discover_java_installations)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
async fn save_idle_backup(
    window: WebviewWindow,
    doc_mgr: State<'_, DocumentManager>,
    text: String,
) -> Result<(), String> {
    let label = window.label().to_string();
    let is_dirty = doc_mgr.with_session(&label, |s| {
        s.content_cache = text.clone();
        s.is_dirty
    });
    if is_dirty {
        doc_mgr.save_backup_snapshot(&label, &text)?;
        persist_last_session(window.app_handle(), None);
    }
    Ok(())
}

#[tauri::command]
async fn install_extension_from_url(
    window: WebviewWindow,
    doc_mgr: State<'_, DocumentManager>,
    url: String,
) -> Result<crate::extensions::config::Installed, String> {
    let mgr = doc_mgr.extensions().clone();
    let installed = std::thread::spawn(move || {
        let _ = mgr.ensure_directories();
        let app_version = env!("CARGO_PKG_VERSION").to_string();
        crate::extensions::downloader::install_url(
            url.trim(),
            &mgr.config(),
            &mgr.scripts_dir(),
            &app_version,
        )
    })
    .join()
    .map_err(|_| "Failed to join extension URL install worker".to_string())??;

    reload_extensions_everywhere(&window, doc_mgr.extensions());
    Ok(installed)
}

#[tauri::command]
async fn extensions_get_state(
    doc_mgr: State<'_, DocumentManager>,
    force_refresh: Option<bool>,
    mode: Option<String>,
) -> Result<crate::extensions::ExtensionsManagerState, String> {
    let mgr = doc_mgr.extensions().clone();
    let force = force_refresh.unwrap_or(false);
    let state = std::thread::spawn(move || {
        mgr.get_manager_state_for_mode(force, mode.as_deref(), env!("CARGO_PKG_VERSION"))
    })
    .join()
    .map_err(|_| "Failed to join extension state worker".to_string())?;
    Ok(state)
}

#[tauri::command]
async fn sync_window_exporters(
    app: AppHandle,
    doc_mgr: State<'_, DocumentManager>,
    exporters: Vec<crate::document::ExporterMenuSpec>,
) -> Result<(), String> {
    if doc_mgr.set_exporter_menu_items(exporters) {
        menu::refresh_app_menu(&app);
    }
    Ok(())
}

#[tauri::command]
async fn save_exported_file(
    window: WebviewWindow,
    default_file_name: String,
    extension: String,
    filter_name: Option<String>,
    base64_data: String,
) -> Result<Option<String>, String> {
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(base64_data.trim())
        .map_err(|e| format!("Invalid export payload encoding: {e}"))?;

    let clean_ext = extension.trim().trim_start_matches('.').to_ascii_lowercase();
    let label = filter_name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("{} File", clean_ext.to_uppercase()));

    let mut dialog = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_file_name(&default_file_name);
    if !clean_ext.is_empty() {
        dialog = dialog.add_filter(&label, &[clean_ext.as_str()]);
    }
    #[cfg(target_os = "windows")]
    {
        dialog = dialog.add_filter("All Files", &["*"]);
    }

    let Some(handle) = dialog.save_file().await else {
        return Ok(None);
    };
    let out_path = handle.path().to_path_buf();
    std::fs::write(&out_path, &bytes).map_err(|e| format!("Failed to save export file: {e}"))?;
    Ok(Some(out_path.to_string_lossy().into_owned()))
}

#[tauri::command]
async fn extensions_install(
    window: WebviewWindow,
    doc_mgr: State<'_, DocumentManager>,
    id: String,
    mode: Option<String>,
) -> Result<crate::extensions::ExtensionsManagerState, String> {
    let mgr = doc_mgr.extensions().clone();
    let state = std::thread::spawn(move || {
        mgr.install_catalog_entry_for_mode(&id, mode.as_deref(), env!("CARGO_PKG_VERSION"))
    })
    .join()
    .map_err(|_| "Failed to join extension install worker".to_string())??;

    reload_extensions_everywhere(&window, doc_mgr.extensions());
    Ok(state)
}

#[tauri::command]
async fn extensions_install_url(
    window: WebviewWindow,
    doc_mgr: State<'_, DocumentManager>,
    url: String,
    mode: Option<String>,
) -> Result<crate::extensions::ExtensionsManagerState, String> {
    let mgr = doc_mgr.extensions().clone();
    let state = std::thread::spawn(move || {
        mgr.install_from_url_state_for_mode(&url, mode.as_deref(), env!("CARGO_PKG_VERSION"))
    })
    .join()
    .map_err(|_| "Failed to join extension URL install worker".to_string())??;

    reload_extensions_everywhere(&window, doc_mgr.extensions());
    Ok(state)
}

#[tauri::command]
async fn extensions_uninstall(
    window: WebviewWindow,
    doc_mgr: State<'_, DocumentManager>,
    id: String,
    mode: Option<String>,
) -> Result<crate::extensions::ExtensionsManagerState, String> {
    let mgr = doc_mgr.extensions();
    let state = mgr.uninstall_extension_for_mode(&id, mode.as_deref(), env!("CARGO_PKG_VERSION"))?;
    reload_extensions_everywhere(&window, mgr);
    Ok(state)
}

#[tauri::command]
async fn extensions_set_enabled(
    window: WebviewWindow,
    doc_mgr: State<'_, DocumentManager>,
    id: String,
    enabled: bool,
    mode: Option<String>,
) -> Result<crate::extensions::ExtensionsManagerState, String> {
    let mgr = doc_mgr.extensions();
    let state = mgr.set_extension_enabled_for_mode(
        &id,
        enabled,
        mode.as_deref(),
        env!("CARGO_PKG_VERSION"),
    )?;
    reload_extensions_everywhere(&window, mgr);
    Ok(state)
}

#[tauri::command]
async fn extensions_update(
    window: WebviewWindow,
    doc_mgr: State<'_, DocumentManager>,
    id: Option<String>,
    mode: Option<String>,
) -> Result<crate::extensions::ExtensionsManagerState, String> {
    let mgr = doc_mgr.extensions().clone();
    let state = std::thread::spawn(move || {
        mgr.update_extensions_for_mode(id.as_deref(), mode.as_deref(), env!("CARGO_PKG_VERSION"))
    })
    .join()
    .map_err(|_| "Failed to join extension update worker".to_string())??;

    reload_extensions_everywhere(&window, doc_mgr.extensions());
    Ok(state)
}

#[tauri::command]
async fn extensions_set_update_behavior(
    doc_mgr: State<'_, DocumentManager>,
    behavior: crate::extensions::UpdateBehavior,
    mode: Option<String>,
) -> Result<crate::extensions::ExtensionsManagerState, String> {
    let mgr = doc_mgr.extensions();
    mgr.set_update_behavior_for_mode(behavior, mode.as_deref(), env!("CARGO_PKG_VERSION"))
}

#[tauri::command]
async fn extensions_open_folder(
    doc_mgr: State<'_, DocumentManager>,
) -> Result<(), String> {
    let mgr = doc_mgr.extensions();
    let _ = mgr.ensure_directories();
    menu::open_in_shell(&mgr.scripts_dir().to_string_lossy());
    Ok(())
}

#[tauri::command]
async fn extensions_create_sample_theme(
    window: WebviewWindow,
    doc_mgr: State<'_, DocumentManager>,
) -> Result<Value, String> {
    let (path, state) = doc_mgr
        .extensions()
        .create_sample_theme(env!("CARGO_PKG_VERSION"))?;
    reload_extensions_everywhere(&window, doc_mgr.extensions());
    Ok(json!({
        "path": path.to_string_lossy(),
        "state": state,
    }))
}

#[tauri::command]
async fn extensions_open_homepage(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if trimmed.starts_with("https://") || trimmed.starts_with("http://") {
        menu::open_in_shell(trimmed);
    }
    Ok(())
}

#[tauri::command]
async fn settings_get_state() -> Result<Value, String> {
    Ok(SettingsManager::new().load_user_settings().to_frontend_value())
}

#[tauri::command]
async fn settings_update(
    app: AppHandle,
    patch: Value,
) -> Result<Value, String> {
    let mgr = SettingsManager::new();
    if let Some(watcher) = app.try_state::<crate::document::watcher::ExternalFileWatcher>() {
        watcher.ignore(mgr.settings_file_path());
    }
    let updated = mgr.update_user_settings(&patch)?;
    git::set_git_command(&updated.git_command);
    if patch.get("language").is_some() || patch.get("general.language").is_some() {
        menu::refresh_app_menu(&app);
    } else {
        menu::sync_settings_menu(&app, &updated);
    }
    windows_theme::apply_app_theme(&app, windows_theme::is_dark_for_settings(&updated));
    let sync_js = mgr.build_live_sync_js(&updated);
    for (_, webview) in app.webview_windows() {
        let _ = webview.eval(&sync_js);
    }
    Ok(updated.to_frontend_value())
}

#[tauri::command]
async fn settings_reset(app: AppHandle) -> Result<Value, String> {
    let mgr = SettingsManager::new();
    if let Some(watcher) = app.try_state::<crate::document::watcher::ExternalFileWatcher>() {
        watcher.ignore(mgr.settings_file_path());
    }
    let defaults = mgr.reset_user_settings()?;
    git::set_git_command(&defaults.git_command);
    menu::refresh_app_menu(&app);
    windows_theme::apply_app_theme(&app, windows_theme::is_dark_for_settings(&defaults));
    let sync_js = mgr.build_live_sync_js(&defaults);
    for (_, webview) in app.webview_windows() {
        let _ = webview.eval(&sync_js);
    }
    Ok(defaults.to_frontend_value())
}

#[tauri::command]
async fn sync_window_chrome_theme(app: AppHandle, is_dark: bool) {
    windows_theme::apply_app_theme(&app, is_dark);
}

/// Opens a native Save dialog filtered to `extensions`, starting in the Markdown file's folder
/// and defaulting to `file_name`. Returns `None` when cancelled.
#[tauri::command]
async fn choose_export_path(
    filter_name: String,
    extensions: Vec<String>,
    default_directory: Option<String>,
    file_name: Option<String>,
) -> Result<Option<String>, String> {
    let default_ext = extensions
        .first()
        .map(String::as_str)
        .filter(|s| !s.is_empty())
        .unwrap_or("pdf");
    let ext_refs: Vec<&str> = extensions.iter().map(String::as_str).collect();

    let mut dialog = rfd::AsyncFileDialog::new()
        .add_filter(&filter_name, &ext_refs)
        .set_file_name(file_name.unwrap_or_else(|| format!("Untitled.{default_ext}")));
    if let Some(directory) = default_directory {
        if !directory.is_empty() {
            let dir_path = std::path::Path::new(&directory);
            if dir_path.is_dir() {
                dialog = dialog.set_directory(dir_path);
            }
        }
    }

    let Some(handle) = dialog.save_file().await else {
        return Ok(None);
    };
    let mut path = handle.path().to_path_buf();
    if path.extension().is_none() {
        path.set_extension(default_ext);
    }
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// Writes a base64 payload (used by the canvas fallback for PNG/JPG exports) to `path`.
#[tauri::command]
async fn write_file_base64(path: String, data: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        use base64::Engine;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(data.as_bytes())
            .map_err(|error| error.to_string())?;
        std::fs::write(&path, bytes).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Writes a UTF-8 text document (used by self-contained HTML exports) to `path`.
#[tauri::command]
async fn write_file_text(path: String, content: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        std::fs::write(&path, content.as_bytes()).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[derive(serde::Serialize)]
struct AppLicenseInfo {
    version: String,
    author: String,
    #[serde(rename = "licensesText")]
    licenses_text: String,
}

/// Returns application metadata (version, author) and license notices for About / Help dialogs.
#[tauri::command]
fn get_app_license_info() -> AppLicenseInfo {
    AppLicenseInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        author: "firegong".to_string(),
        licenses_text: crate::licenses::all_licenses_text(),
    }
}

/// Opens a Help resource (`manual`, `homepage`, `releases`, `issue`) localized to the active UI language.
#[tauri::command]
fn open_help_link(kind: String) -> Result<String, String> {
    let menu_id = format!("help.{}", kind.trim());
    let url = menu::help_url_for_language(&menu_id, menu::i18n::active_menu_language())
        .ok_or_else(|| format!("Unknown help link: {kind}"))?;
    menu::open_in_shell(url);
    Ok(url.to_string())
}

const DEFAULT_BOOKMARK_STORE_JSON: &str = r##"{
  "version": 1,
  "tags": [
    {
      "id": "reading",
      "label": "다음 읽을 곳",
      "icon": "📍",
      "mode": "single",
      "color": "#2563eb"
    },
    {
      "id": "revisit",
      "label": "다시 보기",
      "icon": "🔖",
      "mode": "multi",
      "color": "#d97706"
    },
    {
      "id": "important",
      "label": "중요",
      "icon": "⭐",
      "mode": "multi",
      "color": "#dc2626"
    },
    {
      "id": "todo",
      "label": "확인 필요",
      "icon": "❓",
      "mode": "multi",
      "color": "#7c3aed"
    }
  ],
  "bookmarks": []
}
"##;

fn load_workspace_bookmark_store(folder: &str) -> Result<String, String> {
    let folder_path = std::path::Path::new(folder);
    let dir = folder_path.join(".supermark");
    let path = dir.join("bookmark.json");
    match std::fs::read_to_string(&path) {
        Ok(content) => Ok(content),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            let legacy_path = dir.join("bookmarks.json");
            match std::fs::read_to_string(&legacy_path) {
                Ok(legacy) => {
                    let _ = std::fs::create_dir_all(&dir);
                    let _ = std::fs::write(&path, legacy.as_bytes());
                    Ok(legacy)
                }
                Err(legacy_err) if legacy_err.kind() == std::io::ErrorKind::NotFound => {
                    if folder_path.is_dir() {
                        std::fs::create_dir_all(&dir).map_err(|err| err.to_string())?;
                        std::fs::write(&path, DEFAULT_BOOKMARK_STORE_JSON.as_bytes())
                            .map_err(|err| err.to_string())?;
                        Ok(DEFAULT_BOOKMARK_STORE_JSON.to_string())
                    } else {
                        Ok(String::new())
                    }
                }
                Err(legacy_err) => Err(legacy_err.to_string()),
            }
        }
        Err(error) => Err(error.to_string()),
    }
}

fn save_workspace_bookmark_store(folder: &str, content: &str) -> Result<(), String> {
    let dir = std::path::Path::new(folder).join(".supermark");
    std::fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    let path = dir.join("bookmark.json");
    std::fs::write(&path, content.as_bytes()).map_err(|error| error.to_string())
}

/// Loads workspace reading-position bookmarks and tag presets from `<folder>/.supermark/bookmark.json`.
/// Migrates legacy `<folder>/.supermark/bookmarks.json` automatically and initializes a default
/// `bookmark.json` inside `<folder>/.supermark/` when opening an existing folder.
#[tauri::command]
async fn workspace_bookmarks_load(folder: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || load_workspace_bookmark_store(&folder))
        .await
        .map_err(|error| error.to_string())?
}

/// Saves workspace reading-position bookmarks and tag presets to `<folder>/.supermark/bookmark.json`.
#[tauri::command]
async fn workspace_bookmarks_save(folder: String, content: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || save_workspace_bookmark_store(&folder, &content))
        .await
        .map_err(|error| error.to_string())?
}

/// Paginates the full document rendered in the webview into a temporary PDF and returns its page count & thumbnails.
#[tauri::command]
async fn prepare_pdf_export(
    window: WebviewWindow,
    pdf_store: State<'_, pdf::PdfExportStore>,
    paper_size: Option<String>,
    orientation: Option<String>,
) -> Result<pdf::PdfPrepareResponse, String> {
    pdf::prepare_webview_pdf(
        &window,
        &pdf_store,
        paper_size.as_deref(),
        orientation.as_deref(),
    )
    .await
}

/// Renders additional page thumbnails for large documents.
#[tauri::command]
async fn render_pdf_thumbnails(
    pdf_store: State<'_, pdf::PdfExportStore>,
    export_id: String,
    start_page: usize,
    count: usize,
) -> Result<Vec<Option<String>>, String> {
    pdf::render_pdf_thumbnails(&pdf_store, &export_id, start_page, count).await
}

/// Writes the selected 1-based pages from a prepared PDF export to `path`.
#[tauri::command]
async fn save_pdf_pages(
    window: WebviewWindow,
    pdf_store: State<'_, pdf::PdfExportStore>,
    export_id: String,
    path: String,
    pages: Vec<usize>,
    decorations: Option<pdf::PdfDecorationOptions>,
) -> Result<(), String> {
    pdf::save_selected_pdf_pages(
        &window,
        &pdf_store,
        &export_id,
        std::path::Path::new(&path),
        &pages,
        decorations.as_ref(),
    )
    .await
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct PickedPdfImagePayload {
    file_name: String,
    data_url: String,
}

/// Opens a native PNG/JPG image picker and returns a validated base64 data URL for PDF headers/footers.
#[tauri::command]
async fn pick_pdf_decoration_image(
    window: WebviewWindow,
) -> Result<Option<PickedPdfImagePayload>, String> {
    let handle = rfd::AsyncFileDialog::new()
        .set_title("Select Header/Footer Image (PNG / JPG)")
        .add_filter("PNG / JPG Images", &["png", "jpg", "jpeg"])
        .set_parent(&window)
        .pick_file()
        .await;
    let Some(file) = handle else {
        return Ok(None);
    };
    let path = file.path().to_path_buf();
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("image.png")
        .to_string();
    let bytes = std::fs::read(&path).map_err(|e| format!("Failed to read image: {e}"))?;
    if bytes.len() > 10 * 1024 * 1024 {
        return Err("Image file is too large (maximum 10 MB).".to_string());
    }
    let data_url = pdf::encode_png_or_jpg_bytes(&bytes, Some(&file_name))?;
    Ok(Some(PickedPdfImagePayload {
        file_name,
        data_url,
    }))
}

/// Builds `@page` margin-box CSS and watermark HTML for print-based WebView2 PDF export.
#[tauri::command]
fn build_pdf_decoration_injection_cmd(
    decorations: pdf::PdfDecorationOptions,
) -> pdf::PdfDecorationInjection {
    pdf::build_pdf_decoration_injection(&decorations)
}

/// Writes selected pages of a prepared paginated PDF as PNG or JPG image files.
#[tauri::command]
async fn save_pdf_pages_as_images(
    pdf_store: State<'_, pdf::PdfExportStore>,
    export_id: String,
    path: String,
    pages: Vec<usize>,
    format: Option<String>,
    scale: Option<f64>,
    quality: Option<f64>,
) -> Result<Vec<String>, String> {
    let parsed_format = pdf::ExportImageFormat::parse(format.as_deref())?;
    pdf::save_pdf_pages_as_images(
        &pdf_store,
        &export_id,
        std::path::Path::new(&path),
        &pages,
        parsed_format,
        scale.unwrap_or(2.0),
        quality.unwrap_or(0.9),
    )
    .await
}

/// Captures the full-height webview page natively for crisp continuous PNG/JPG export.
#[tauri::command]
async fn prepare_image_export(
    window: WebviewWindow,
    pdf_store: State<'_, pdf::PdfExportStore>,
    width: usize,
    height: usize,
    scale: Option<f64>,
    background: Option<String>,
) -> Result<pdf::ImagePrepareResponse, String> {
    pdf::prepare_webview_image(
        &window,
        &pdf_store,
        width,
        height,
        scale.unwrap_or(2.0),
        background.as_deref(),
    )
    .await
}

/// Saves a previously prepared continuous image export to `path` as PNG or JPG.
#[tauri::command]
async fn save_image_export(
    pdf_store: State<'_, pdf::PdfExportStore>,
    export_id: String,
    path: String,
    format: Option<String>,
    scale: Option<f64>,
    quality: Option<f64>,
) -> Result<(), String> {
    let parsed_format = pdf::ExportImageFormat::parse(format.as_deref())?;
    pdf::save_prepared_image(
        &pdf_store,
        &export_id,
        std::path::Path::new(&path),
        parsed_format,
        scale.unwrap_or(2.0),
        quality.unwrap_or(0.9),
    )
    .await
}

/// Releases the temporary PDF or image held for an export session.
#[tauri::command]
async fn discard_pdf_export(
    pdf_store: State<'_, pdf::PdfExportStore>,
    export_id: String,
) -> Result<(), String> {
    pdf_store.discard(&export_id);
    Ok(())
}

#[tauri::command]
async fn settings_open_file() -> Result<(), String> {
    let mgr = SettingsManager::new();
    let path = mgr.settings_file_path();
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if !path.exists() {
        let _ = mgr.save(&mgr.load_or_default());
    }
    menu::open_in_shell(&path.to_string_lossy());
    Ok(())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct VersionsListResponse {
    path: Option<String>,
    versions: Vec<String>,
}

#[tauri::command]
async fn versions_list(
    window: WebviewWindow,
    doc_mgr: State<'_, DocumentManager>,
) -> Result<VersionsListResponse, String> {
    let label = window.label().to_string();
    let current_path = doc_mgr.with_session(&label, |s| s.file_path.clone());
    let versions = current_path
        .as_deref()
        .map(|p| doc_mgr.versions().list_versions(p))
        .unwrap_or_default();
    Ok(VersionsListResponse {
        path: current_path.map(|p| p.to_string_lossy().into_owned()),
        versions,
    })
}

#[tauri::command]
async fn versions_get_content(
    window: WebviewWindow,
    doc_mgr: State<'_, DocumentManager>,
    version: String,
) -> Result<Option<String>, String> {
    let label = window.label().to_string();
    let current_path = doc_mgr.with_session(&label, |s| s.file_path.clone());
    Ok(current_path
        .as_deref()
        .and_then(|p| doc_mgr.versions().get_version_content(p, &version)))
}

#[tauri::command]
async fn versions_restore(
    window: WebviewWindow,
    doc_mgr: State<'_, DocumentManager>,
    version: String,
) -> Result<bool, String> {
    let label = window.label().to_string();
    let Some(path) = doc_mgr.with_session(&label, |s| s.file_path.clone()) else {
        return Ok(false);
    };
    let restored = doc_mgr.restore_version(&label, &path, &version)?;
    let new_title = doc_mgr.with_session(&label, |s| s.display_title());
    let _ = window.set_title(&new_title);
    let _ = window.eval(&WebBridge::reset_editor(&restored));
    Ok(true)
}

#[tauri::command]
async fn versions_delete_all(
    window: WebviewWindow,
    doc_mgr: State<'_, DocumentManager>,
) -> Result<bool, String> {
    let label = window.label().to_string();
    let Some(path) = doc_mgr.with_session(&label, |s| s.file_path.clone()) else {
        return Ok(false);
    };
    doc_mgr.versions().delete_local_versions(&path)
}

pub fn build_bootstrap_script() -> String {
    let runtime_info_json = json!({
        "appVersion": env!("CARGO_PKG_VERSION"),
        "appBuild": env!("CARGO_PKG_VERSION"),
        "osVersion": format!("{} {}", std::env::consts::OS, std::env::consts::ARCH),
        "webkitVersion": "",
    })
    .to_string();
    let mgr = SettingsManager::new();
    let settings = mgr.load_or_default();
    let user_settings = mgr.load_user_settings();
    let config_json = serde_json::to_string(&settings).unwrap_or_else(|_| "{}".to_string());
    let user_settings_json =
        serde_json::to_string(&user_settings.to_frontend_value()).unwrap_or_else(|_| "{}".to_string());
    let appearance_json =
        serde_json::to_string(&user_settings.appearance).unwrap_or_else(|_| "\"system\"".to_string());
    let initial_theme_mode = if windows_theme::is_dark_for_settings(&user_settings) {
        "dark"
    } else {
        "light"
    };
    let reduce_trans_str = if user_settings.reduce_transparency {
        "true"
    } else {
        "false"
    };
    let system_font_size = settings::system_display_font_size();
    let system_ui_lang_json =
        serde_json::to_string(settings::resolve_ui_language("system")).unwrap_or_else(|_| "\"en\"".to_string());
    let effective_ui_font = if user_settings.ui_font_size >= 10.0 && user_settings.ui_font_size <= 28.0 {
        user_settings.ui_font_size.round()
    } else {
        system_font_size
    };
    let ui_font_sm = (effective_ui_font * 0.92).round().max(10.0);
    let ui_font_xs = (effective_ui_font * 0.85).round().max(10.0);
    let ui_font_caption = (effective_ui_font * 0.78).round().max(9.0);
    let system_ui_stack = "-apple-system, BlinkMacSystemFont, 'Segoe UI Variable Text', 'Segoe UI', 'Apple SD Gothic Neo', 'Pretendard Variable', 'Malgun Gothic', system-ui, sans-serif";
    let custom_ui_family = user_settings.ui_font_family.trim();
    let effective_ui_family = if custom_ui_family.is_empty() {
        system_ui_stack.to_string()
    } else {
        format!("{custom_ui_family}, {system_ui_stack}")
    };
    let ui_family_json = serde_json::to_string(&effective_ui_family)
        .unwrap_or_else(|_| "\"system-ui, sans-serif\"".to_string());
    let sidebar_size_js = if user_settings.sidebar_font_size >= 10.0 && user_settings.sidebar_font_size <= 28.0 {
        let s = user_settings.sidebar_font_size.round();
        let cap = (s * 0.82).round().max(9.0);
        format!(
            "document.documentElement.style.setProperty('--chrome-sidebar-font-size', '{s}px'); document.documentElement.style.setProperty('--chrome-sidebar-font-caption', '{cap}px');"
        )
    } else {
        String::new()
    };
    let custom_sidebar_family = user_settings.sidebar_font_family.trim();
    let sidebar_family_js = if custom_sidebar_family.is_empty() {
        String::new()
    } else {
        let resolved = if custom_sidebar_family == "system-ui" {
            system_ui_stack.to_string()
        } else {
            format!("{custom_sidebar_family}, {system_ui_stack}")
        };
        let encoded = serde_json::to_string(&resolved)
            .unwrap_or_else(|_| "\"system-ui, sans-serif\"".to_string());
        format!("document.documentElement.style.setProperty('--chrome-sidebar-font-family', {encoded});")
    };

    format!(
        r#"
        // Settings JSON merged over whatever the page provided; host is required
        // by the editor entrypoint and defaults are merged there for any gaps.
        window.config = Object.assign({{}}, window.config, (function() {{ try {{ return {config_json}; }} catch (_) {{ return {{}}; }} }})());
        if (typeof window.config !== 'object' || window.config === null) {{ window.config = {{}}; }}
        if (!window.config.host) {{ window.config.host = 'mainApp'; }}
        window.__SUPERMARK_SYSTEM_FONT_SIZE__ = {system_font_size};
        window.__SUPERMARK_SYSTEM_UI_LANGUAGE__ = {system_ui_lang_json};
        // MarkEdit.runtimeInfo(); webkitVersion is read from the WebView (api/methods.ts).
        window.config.runtimeInfo = {runtime_info_json};
        window.MarkEdit = window.MarkEdit || {{
            editorConfig: window.config,
            userSettings: {user_settings_json}
        }};
        window.MarkEdit.userSettings = {user_settings_json};
        if (typeof document !== 'undefined' && document.documentElement) {{
            document.documentElement.dataset.appearance = {appearance_json};
            document.documentElement.dataset.themeMode = "{initial_theme_mode}";
            document.documentElement.dataset.reduceTransparency = "{reduce_trans_str}";
            document.documentElement.style.setProperty('--chrome-ui-font-family', {ui_family_json});
            document.documentElement.style.setProperty('--chrome-ui-font-size', '{effective_ui_font}px');
            document.documentElement.style.setProperty('--chrome-ui-font-sm', '{ui_font_sm}px');
            document.documentElement.style.setProperty('--chrome-ui-font-xs', '{ui_font_xs}px');
            document.documentElement.style.setProperty('--chrome-ui-font-caption', '{ui_font_caption}px');
            {sidebar_size_js}
            {sidebar_family_js}
        }}
        // Always route the bridge through Tauri IPC: on Windows WebView2 there is no
        // native window.webkit, and on macOS WKWebView Tauri does not register a
        // messageHandlers.bridge handler, so the polyfill must take over in both hosts.
        window.webkit = {{
            messageHandlers: {{
                bridge: {{
                    postMessage: function(message) {{
                        return window.__TAURI_INTERNALS__.invoke('handle_bridge_message', {{ message: message }});
                    }}
                }}
            }}
        }};
        "#
    )
}

/// Re-applies extensions in every window and rebuilds the menu: extensions (and built-in
/// extensions) decide which Markdown parsers View → Markdown Parser offers.
fn reload_extensions_everywhere(window: &WebviewWindow, mgr: &extensions::ExtensionManager) {
    for webview in window.app_handle().webview_windows().values() {
        let _ = webview.eval(&menu::extensions_reload_script(mgr));
    }
    menu::refresh_app_menu(window.app_handle());
}

/// Logs a document that could not be read and tells the user (instead of an empty window).
pub fn report_open_failure(path: &std::path::Path, error: &str) {
    diagnostics::log(&format!("failed to open {}: {error}", path.display()));
    let _ = MessageDialog::new()
        .set_title("SuperMark-Edit")
        .set_description(format!("The document could not be opened:\n{}\n\n{error}", path.display()))
        .set_level(MessageLevel::Error)
        .set_buttons(MessageButtons::Ok)
        .show();
}

/// The window's current document text, pulled by the editor after File > Open and similar
/// (`window.__markeditReloadDocument__`), so large files are not pushed through `eval`.
#[derive(serde::Serialize)]
struct FolderNode {
    name: String,
    path: String,
    is_dir: bool,
    children: Vec<FolderNode>,
}


fn folder_children(root: &std::path::Path) -> Vec<FolderNode> {
    let mut children = Vec::new();
    if let Ok(entries) = std::fs::read_dir(root) {
        let mut dirs: Vec<std::path::PathBuf> = Vec::new();
        let mut files: Vec<std::path::PathBuf> = Vec::new();
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                dirs.push(path);
            } else {
                files.push(path);
            }
        }
        dirs.sort();
        files.sort();
        for d in dirs {
            children.push(FolderNode {
                name: d.file_name().unwrap_or_default().to_string_lossy().into_owned(),
                path: d.to_string_lossy().into_owned(),
                is_dir: true,
                children: Vec::new(),
            });
        }
        for f in files {
            children.push(FolderNode {
                name: f.file_name().unwrap_or_default().to_string_lossy().into_owned(),
                path: f.to_string_lossy().into_owned(),
                is_dir: false,
                children: Vec::new(),
            });
        }
    }
    children
}

/// Builds only the root's immediate children. Subdirectories are loaded on demand by
/// `list_folder_children`, so opening a large folder is instant instead of walking the
/// whole tree up front.
fn build_folder_tree(root: &std::path::Path) -> FolderNode {
    FolderNode {
        name: root.file_name().unwrap_or_default().to_string_lossy().into_owned(),
        path: root.to_string_lossy().into_owned(),
        is_dir: true,
        children: folder_children(root),
    }
}

#[tauri::command]
async fn list_folder_tree(folder: String) -> Result<FolderNode, String> {
    let root = std::path::PathBuf::from(&folder);
    if !root.exists() {
        return Err(format!("path does not exist: {}", folder));
    }
    if !root.is_dir() {
        return Err(format!("not a directory: {}", folder));
    }
    Ok(build_folder_tree(&root))
}

#[derive(serde::Serialize)]
struct WorkspaceFileEntry {
    name: String,
    path: String,
    relative_path: String,
}

fn should_skip_workspace_dir(name: &str) -> bool {
    name.starts_with('.')
        || matches!(
            name,
            "node_modules" | "target" | "dist" | "build" | "out" | "__pycache__" | ".git"
        )
}

fn collect_workspace_files(root: &std::path::Path, max_files: usize) -> Vec<WorkspaceFileEntry> {
    let mut entries = Vec::new();
    let mut queue = std::collections::VecDeque::new();
    queue.push_back(root.to_path_buf());

    while let Some(dir) = queue.pop_front() {
        if entries.len() >= max_files {
            break;
        }
        let Ok(read_dir) = std::fs::read_dir(&dir) else {
            continue;
        };
        let mut child_dirs = Vec::new();
        let mut child_files = Vec::new();
        for item in read_dir.flatten() {
            let path = item.path();
            let name = item.file_name().to_string_lossy().into_owned();
            if path.is_dir() {
                if !should_skip_workspace_dir(&name) {
                    child_dirs.push(path);
                }
            } else if !name.starts_with('.')
                && (crate::document::is_supported_document_path(&path)
                    || crate::document::is_image_file_path(&path))
            {
                child_files.push(path);
            }
        }
        child_dirs.sort();
        child_files.sort();
        for d in child_dirs {
            queue.push_back(d);
        }
        for f in child_files {
            if entries.len() >= max_files {
                break;
            }
            let rel = f
                .strip_prefix(root)
                .unwrap_or(&f)
                .to_string_lossy()
                .replace('\\', "/");
            let name = f
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned();
            entries.push(WorkspaceFileEntry {
                name,
                path: f.to_string_lossy().into_owned(),
                relative_path: rel,
            });
        }
    }

    entries.sort_by(|a, b| {
        a.relative_path
            .to_ascii_lowercase()
            .cmp(&b.relative_path.to_ascii_lowercase())
    });
    entries
}

#[tauri::command]
async fn list_folder_children(folder: String) -> Result<Vec<FolderNode>, String> {
    let root = std::path::PathBuf::from(&folder);
    if !root.is_dir() {
        return Err(format!("not a directory: {}", folder));
    }
    Ok(folder_children(&root))
}

#[tauri::command]
async fn workspace_file_index(folder: String) -> Result<Vec<WorkspaceFileEntry>, String> {
    let root = std::path::PathBuf::from(&folder);
    if !root.is_dir() {
        return Err(format!("not a directory: {}", folder));
    }
    Ok(collect_workspace_files(&root, 5000))
}

#[tauri::command]
async fn pick_folder(window: WebviewWindow) -> Result<Option<String>, String> {
    Ok(rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .pick_folder()
        .await
        .map(|handle| handle.path().to_string_lossy().into_owned()))
}

#[tauri::command]
async fn search_in_folder(
    folder: String,
    query: String,
    case_sensitive: bool,
    whole_word: bool,
    use_regex: bool,
) -> Result<search::SearchResult, String> {
    let opts = search::SearchOptions {
        case_sensitive,
        whole_word,
        use_regex,
    };
    search::search_in_folder(&folder, &query, opts, 5000)
}

#[tauri::command]
async fn replace_in_files(
    folder: String,
    query: String,
    replacement: String,
    case_sensitive: bool,
    whole_word: bool,
    use_regex: bool,
    target_file: Option<String>,
) -> Result<usize, String> {
    let opts = search::SearchOptions {
        case_sensitive,
        whole_word,
        use_regex,
    };
    search::replace_in_files(&folder, &query, &replacement, opts, target_file.as_deref())
}

#[tauri::command]
async fn git_status(folder: String) -> Result<git::GitStatus, String> {
    git::status(&folder)
}

#[tauri::command]
async fn git_diff(folder: String, path: String, staged: bool) -> Result<String, String> {
    git::diff(&folder, &path, staged)
}

#[tauri::command]
async fn git_file_head_content(folder: Option<String>, path: String) -> git::GitFileHeadContent {
    git::file_head_content(folder.as_deref(), &path)
}

#[tauri::command]
async fn git_stage(folder: String, paths: Vec<String>) -> Result<(), String> {
    git::stage(&folder, &paths)
}

#[tauri::command]
async fn git_unstage(folder: String, paths: Vec<String>) -> Result<(), String> {
    git::unstage(&folder, &paths)
}

#[tauri::command]
async fn git_commit(
    folder: String,
    message: String,
    amend: Option<bool>,
    all: Option<bool>,
) -> Result<String, String> {
    git::commit_with_options(&folder, &message, amend.unwrap_or(false), all.unwrap_or(false))
}

#[tauri::command]
async fn git_init_repo(folder: String) -> Result<String, String> {
    git::init_repo(&folder)
}

#[tauri::command]
async fn git_stage_all(folder: String) -> Result<(), String> {
    git::stage_all(&folder)
}

#[tauri::command]
async fn git_unstage_all(folder: String) -> Result<(), String> {
    git::unstage_all(&folder)
}

#[tauri::command]
async fn git_discard_all(folder: String) -> Result<(), String> {
    git::discard_all(&folder)
}

#[tauri::command]
async fn git_undo_last_commit(folder: String) -> Result<String, String> {
    git::undo_last_commit(&folder)
}

#[tauri::command]
async fn git_create_branch(
    folder: String,
    name: String,
    switch_to: Option<bool>,
    start_point: Option<String>,
) -> Result<(), String> {
    git::create_branch(&folder, &name, switch_to.unwrap_or(true), start_point.as_deref())
}

#[tauri::command]
async fn git_delete_branch(
    folder: String,
    name: String,
    force: Option<bool>,
) -> Result<(), String> {
    git::delete_branch(&folder, &name, force.unwrap_or(false))
}

#[tauri::command]
async fn git_merge_branch(folder: String, branch: String) -> Result<String, String> {
    git::merge_branch(&folder, &branch)
}

const GIT_TOKEN_SECRET_PREFIX: &str = "supermark.git.token.";

fn saved_git_token_for_folder(doc_mgr: &DocumentManager, folder: &str) -> Option<String> {
    let remote_url = git::remote_url_for_current_branch(folder)?;
    let host = git::extract_host_from_url(&remote_url)?;
    doc_mgr
        .secrets()
        .get(&format!("{GIT_TOKEN_SECRET_PREFIX}{host}"))
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
}

#[tauri::command]
async fn git_fetch(folder: String, doc_mgr: State<'_, DocumentManager>) -> Result<String, String> {
    let token = saved_git_token_for_folder(&doc_mgr, &folder);
    tauri::async_runtime::spawn_blocking(move || git::fetch_with_token(&folder, token.as_deref()))
        .await
        .map_err(|e| format!("git fetch failed: {e}"))?
}

#[tauri::command]
async fn git_pull(folder: String, doc_mgr: State<'_, DocumentManager>) -> Result<String, String> {
    let token = saved_git_token_for_folder(&doc_mgr, &folder);
    tauri::async_runtime::spawn_blocking(move || git::pull_with_token(&folder, token.as_deref()))
        .await
        .map_err(|e| format!("git pull failed: {e}"))?
}

#[tauri::command]
async fn git_auto_pull_on_open(
    folder: String,
    has_unsaved_edits: Option<bool>,
    doc_mgr: State<'_, DocumentManager>,
) -> Result<git::GitAutoPullOutcome, String> {
    let token = saved_git_token_for_folder(&doc_mgr, &folder);
    let dirty_flag = has_unsaved_edits.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        git::auto_pull_on_open_with_token(&folder, token.as_deref(), dirty_flag)
    })
    .await
    .map_err(|e| format!("git auto-pull failed: {e}"))
}

#[tauri::command]
async fn git_push(folder: String, doc_mgr: State<'_, DocumentManager>) -> Result<String, String> {
    let token = saved_git_token_for_folder(&doc_mgr, &folder);
    tauri::async_runtime::spawn_blocking(move || git::push_with_token(&folder, token.as_deref()))
        .await
        .map_err(|e| format!("git push failed: {e}"))?
}

#[tauri::command]
async fn git_sync(folder: String, doc_mgr: State<'_, DocumentManager>) -> Result<String, String> {
    let token = saved_git_token_for_folder(&doc_mgr, &folder);
    tauri::async_runtime::spawn_blocking(move || git::sync_with_token(&folder, token.as_deref()))
        .await
        .map_err(|e| format!("git sync failed: {e}"))?
}

#[tauri::command]
async fn git_get_config(folder: String) -> Result<git::GitAuthorConfig, String> {
    git::get_config(&folder)
}

#[tauri::command]
async fn git_set_config(
    folder: String,
    user_name: String,
    user_email: String,
    save_as_default: Option<bool>,
) -> Result<git::GitAuthorConfig, String> {
    git::set_config(&folder, &user_name, &user_email, save_as_default.unwrap_or(false))
}

#[tauri::command]
async fn git_remotes(folder: String) -> Result<Vec<git::GitRemoteInfo>, String> {
    git::remotes(&folder)
}

#[tauri::command]
async fn git_set_remote(
    folder: String,
    name: String,
    url: String,
) -> Result<Vec<git::GitRemoteInfo>, String> {
    git::set_remote(&folder, &name, &url)
}

#[tauri::command]
async fn git_remove_remote(folder: String, name: String) -> Result<Vec<git::GitRemoteInfo>, String> {
    git::remove_remote(&folder, &name)
}

#[tauri::command]
async fn git_list_tokens(doc_mgr: State<'_, DocumentManager>) -> Result<Vec<git::GitTokenEntry>, String> {
    let mut entries: Vec<git::GitTokenEntry> = doc_mgr
        .secrets()
        .keys()
        .into_iter()
        .filter_map(|key| {
            let host = key.strip_prefix(GIT_TOKEN_SECRET_PREFIX)?.trim().to_string();
            if host.is_empty() {
                return None;
            }
            let raw = doc_mgr.secrets().get(&key)?;
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(git::GitTokenEntry {
                    host,
                    has_token: true,
                    masked_preview: Some(git::masked_token_preview(trimmed)),
                })
            }
        })
        .collect();
    entries.sort_by(|a, b| a.host.cmp(&b.host));
    Ok(entries)
}

#[tauri::command]
async fn git_set_token(
    host: String,
    token: String,
    doc_mgr: State<'_, DocumentManager>,
) -> Result<git::GitTokenEntry, String> {
    let normalized = git::normalize_token_host(&host)?;
    let key = format!("{GIT_TOKEN_SECRET_PREFIX}{normalized}");
    let trimmed = token.trim();
    if trimmed.is_empty() {
        doc_mgr.secrets().delete(&key);
        return Ok(git::GitTokenEntry {
            host: normalized,
            has_token: false,
            masked_preview: None,
        });
    }
    if !doc_mgr.secrets().set(&key, trimmed) {
        return Err("Failed to store Personal Access Token in secure storage.".to_string());
    }
    Ok(git::GitTokenEntry {
        host: normalized,
        has_token: true,
        masked_preview: Some(git::masked_token_preview(trimmed)),
    })
}

#[tauri::command]
async fn git_delete_token(
    host: String,
    doc_mgr: State<'_, DocumentManager>,
) -> Result<bool, String> {
    let normalized = git::normalize_token_host(&host)?;
    let key = format!("{GIT_TOKEN_SECRET_PREFIX}{normalized}");
    Ok(doc_mgr.secrets().delete(&key))
}

#[tauri::command]
async fn git_verify_token(
    host: String,
    folder: Option<String>,
    doc_mgr: State<'_, DocumentManager>,
) -> Result<git::GitTokenVerifyResult, String> {
    let normalized = git::normalize_token_host(&host)?;
    let key = format!("{GIT_TOKEN_SECRET_PREFIX}{normalized}");
    let token = doc_mgr.secrets().get(&key);
    tauri::async_runtime::spawn_blocking(move || {
        git::verify_token(&normalized, token.as_deref(), folder.as_deref())
    })
    .await
    .map_err(|e| format!("Token verification failed: {e}"))
}

#[tauri::command]
async fn git_conflict_read(folder: String, path: String) -> Result<git::GitConflictFile, String> {
    git::conflict_read(&folder, &path)
}

#[tauri::command]
async fn git_resolve_conflict(
    folder: String,
    path: String,
    strategy: String,
    content: Option<String>,
    stage: Option<bool>,
) -> Result<String, String> {
    git::resolve_conflict(
        &folder,
        &path,
        &strategy,
        content.as_deref(),
        stage.unwrap_or(true),
    )
}

#[tauri::command]
async fn git_stash_list(folder: String) -> Result<Vec<git::GitStashEntry>, String> {
    git::stash_list(&folder)
}

#[tauri::command]
async fn git_stash_push(folder: String, message: Option<String>) -> Result<String, String> {
    git::stash_push(&folder, message.as_deref())
}

#[tauri::command]
async fn git_stash_apply(folder: String, reference: String) -> Result<String, String> {
    git::stash_apply(&folder, &reference)
}

#[tauri::command]
async fn git_stash_pop(folder: String, reference: String) -> Result<String, String> {
    git::stash_pop(&folder, &reference)
}

#[tauri::command]
async fn git_stash_drop(folder: String, reference: String) -> Result<String, String> {
    git::stash_drop(&folder, &reference)
}

#[tauri::command]
async fn git_log(folder: String, limit: Option<usize>) -> Result<Vec<git::GitCommitEntry>, String> {
    git::log(&folder, limit.unwrap_or(25))
}

#[tauri::command]
async fn git_commit_diff(
    folder: String,
    hash: String,
    path: Option<String>,
) -> Result<String, String> {
    git::commit_diff(&folder, &hash, path.as_deref())
}

#[tauri::command]
async fn git_graph(
    folder: String,
    limit: Option<usize>,
    skip: Option<usize>,
    scope: Option<String>,
) -> Result<git::GitGraphResponse, String> {
    git::graph(
        &folder,
        limit.unwrap_or(50),
        skip.unwrap_or(0),
        scope.as_deref().unwrap_or("all"),
    )
}

#[tauri::command]
async fn git_commit_detail(folder: String, hash: String) -> Result<git::GitCommitDetail, String> {
    git::commit_detail(&folder, &hash)
}

#[tauri::command]
fn git_default_clone_dir() -> String {
    git::default_clone_dir().to_string_lossy().into_owned()
}

#[tauri::command]
fn clear_workspace_folder(app: AppHandle, folder: Option<String>) {
    if let Some(dir) = folder.filter(|p| !p.trim().is_empty()) {
        if let Some(watcher) = app.try_state::<crate::document::watcher::ExternalFileWatcher>() {
            let _ = watcher.unwatch_workspace(dir);
        }
    }
}

#[tauri::command]
async fn watch_workspace_folder(
    app: AppHandle,
    folder: String,
    _expanded_dirs: Option<Vec<String>>,
) -> Result<(), String> {
    if folder.trim().is_empty() {
        return Ok(());
    }
    if let Some(watcher) = app.try_state::<crate::document::watcher::ExternalFileWatcher>() {
        watcher.watch_workspace(std::path::PathBuf::from(folder))?;
    }
    Ok(())
}

#[tauri::command]
async fn unwatch_workspace_folder(app: AppHandle, folder: Option<String>) -> Result<(), String> {
    if let Some(dir) = folder.filter(|p| !p.trim().is_empty()) {
        if let Some(watcher) = app.try_state::<crate::document::watcher::ExternalFileWatcher>() {
            let _ = watcher.unwatch_workspace(dir);
        }
    }
    Ok(())
}

#[tauri::command]
fn git_list_cloned_repos() -> Vec<git::ClonedRepoSummary> {
    git::list_cloned_repos()
}

#[tauri::command]
async fn git_clone_repo(
    url: String,
    branch: Option<String>,
    token: Option<String>,
    destination_parent: Option<String>,
    provider: Option<String>,
    doc_mgr: State<'_, DocumentManager>,
) -> Result<git::GitCloneResult, String> {
    let resolved_token = token
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .or_else(|| {
            let normalized = git::normalize_clone_url(&url, provider.as_deref()).ok()?;
            doc_mgr
                .secrets()
                .get(&format!("{GIT_TOKEN_SECRET_PREFIX}{}", normalized.host))
                .map(|t| t.trim().to_string())
                .filter(|t| !t.is_empty())
        });
    tauri::async_runtime::spawn_blocking(move || {
        git::clone_repo(
            &url,
            branch.as_deref(),
            resolved_token.as_deref(),
            destination_parent.as_deref(),
            provider.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("git clone failed: {e}"))?
}

#[tauri::command]
async fn git_branches(folder: String) -> Result<Vec<String>, String> {
    git::branches(&folder)
}

#[tauri::command]
async fn git_checkout(folder: String, branch: String) -> Result<(), String> {
    git::checkout(&folder, &branch)
}

#[tauri::command]
async fn git_discard(folder: String, paths: Vec<String>) -> Result<(), String> {
    git::discard(&folder, &paths)
}

#[tauri::command]
async fn git_is_repo(folder: String) -> Result<bool, String> {
    Ok(git::is_repo(&folder))
}

#[tauri::command]
async fn pick_file(window: WebviewWindow) -> Result<Option<String>, String> {
    Ok(crate::document::add_open_file_filters_async(
        rfd::AsyncFileDialog::new().set_parent(&window),
        true,
    )
    .pick_file()
    .await
    .map(|handle| handle.path().to_string_lossy().into_owned()))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct TabFilePayload {
    text: String,
    file_path: String,
    encoding: String,
    line_endings: String,
    title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    kind: Option<String>,
}

#[tauri::command]
async fn read_tab_file(
    window: WebviewWindow,
    app: AppHandle,
    path: String,
) -> Result<TabFilePayload, String> {
    let path_buf = std::path::PathBuf::from(&path);
    if !crate::document::is_supported_document_path(&path_buf) {
        return Err(format!("Unsupported file type: {}", path_buf.display()));
    }
    let label = window.label().to_string();
    let doc_mgr = app.state::<DocumentManager>();
    let (text, title, encoding, line_endings) = doc_mgr.with_session(&label, |s| {
        let text = s.load_from_path(&path_buf)?;
        Ok::<(String, String, String, &'static str), String>((
            text,
            s.display_title(),
            s.display_encoding(),
            s.line_ending_label(),
        ))
    })?;

    doc_mgr.push_recent(path_buf.clone());
    if let Some(watcher) = app.try_state::<crate::document::watcher::ExternalFileWatcher>() {
        let _ = watcher.watch(&path_buf);
    }
    let _ = window.set_title(&title);

    Ok(TabFilePayload {
        text,
        file_path: path_buf.to_string_lossy().into_owned(),
        encoding,
        line_endings: line_endings.to_string(),
        title,
        kind: None,
    })
}

#[tauri::command]
async fn sync_window_tabs(
    window: WebviewWindow,
    app: AppHandle,
    tabs: Vec<crate::document::SavedTabEntry>,
    active_tab_id: Option<String>,
    active_file_path: Option<String>,
    active_is_dirty: bool,
    active_encoding: Option<String>,
    active_line_endings: Option<String>,
    active_content: Option<String>,
) -> Result<(), String> {
    let label = window.label().to_string();
    let doc_mgr = app.state::<DocumentManager>();
    doc_mgr.set_window_tabs(&label, tabs, active_tab_id);

    let file_path_buf = active_file_path
        .as_deref()
        .filter(|p| !p.trim().is_empty())
        .map(std::path::PathBuf::from);
    let (title, _, _) = doc_mgr.sync_tab_into_session(
        &label,
        file_path_buf.clone(),
        active_is_dirty,
        active_encoding,
        active_line_endings.as_deref(),
        active_content,
    );
    if let Some(p) = file_path_buf {
        if let Some(watcher) = app.try_state::<crate::document::watcher::ExternalFileWatcher>() {
            let _ = watcher.watch(&p);
        }
    }
    let _ = window.set_title(&title);
    crate::persist_last_session(&app, None);
    Ok(())
}

#[tauri::command]
async fn get_restored_window_tabs(
    window: WebviewWindow,
    doc_mgr: State<'_, DocumentManager>,
) -> Result<Option<(Vec<crate::document::SavedTabEntry>, Option<String>)>, String> {
    let settings = SettingsManager::new().load_user_settings();
    if settings.startup_behavior != "lastSession" {
        return Ok(None);
    }
    Ok(doc_mgr.restored_tabs_for_label(window.label()))
}

#[tauri::command]
async fn open_document(window: WebviewWindow, app: AppHandle, path: String) -> Result<(), String> {
    let path = std::path::PathBuf::from(path);
    if crate::document::is_image_file_path(&path) {
        if !path.is_file() {
            return Err(format!("Image file not found: {}", path.display()));
        }
        menu::open_image_in_webview(&app, &window, &path);
        return Ok(());
    }
    if !crate::document::is_supported_document_path(&path) {
        return Err(format!("Unsupported file type: {}", path.display()));
    }
    let label = window.label().to_string();
    let doc_mgr = app.state::<DocumentManager>();

    let load_label = label.clone();
    let load_path = path.clone();
    let load_result = tauri::async_runtime::spawn_blocking(move || {
        let mut temp_session = crate::document::DocumentSession::new(&load_label);
        let text = temp_session.load_from_path(&load_path)?;
        Ok::<_, String>((text, temp_session))
    })
    .await
    .map_err(|error| format!("Failed to join document load task: {error}"))?;

    let (text, temp_session) = match load_result {
        Ok(loaded) => loaded,
        Err(error) => {
            let _ = rfd::AsyncMessageDialog::new()
                .set_parent(&window)
                .set_title("SuperMark-Edit")
                .set_description(format!("Failed to open file:\n{error}"))
                .set_level(rfd::MessageLevel::Error)
                .set_buttons(rfd::MessageButtons::Ok)
                .show()
                .await;
            return Err(format!("Failed to open file: {error}"));
        }
    };

    let payload = TabFilePayload {
        text: text.clone(),
        file_path: path.to_string_lossy().into_owned(),
        encoding: temp_session.display_encoding(),
        line_endings: temp_session.line_ending_label().to_string(),
        title: temp_session.display_title(),
        kind: None,
    };

    doc_mgr.push_recent(path.clone());
    if let Some(watcher) = app.try_state::<crate::document::watcher::ExternalFileWatcher>() {
        let _ = watcher.watch(&path);
    }

    let payload_json = serde_json::to_string(&payload).unwrap_or_else(|_| "null".to_string());
    let path_set_script = crate::bridge::WebBridge::set_document_path(Some(&path));
    let reset_script = crate::bridge::WebBridge::reset_editor(&text);
    let reload_script = crate::bridge::WebBridge::reload_document();

    // Update backend active session first so save/meta calls see the new file immediately.
    let (title, _, _) = doc_mgr.sync_tab_into_session(
        &label,
        Some(path.clone()),
        false,
        Some(payload.encoding.clone()),
        Some(payload.line_endings.as_str()),
        Some(text),
    );
    let _ = window.set_title(&title);
    let _ = window.set_focus();
    let _ = window.eval(&format!(
        "(function() {{ if (typeof window.__markeditOpenDocumentTab__ === 'function') {{ window.__markeditOpenDocumentTab__({payload_json}); return; }} {path_set_script} {reset_script} {reload_script} }})();"
    ));
    crate::persist_last_session(&app, None);
    Ok(())
}

#[tauri::command]
async fn watch_document(app: AppHandle, path: String) -> Result<(), String> {
    if let Some(watcher) = app.try_state::<crate::document::watcher::ExternalFileWatcher>() {
        let _ = watcher.watch(std::path::PathBuf::from(path));
    }
    Ok(())
}

/// Reads a local file the preview shows, for copying it into the clipboard as a data URL.
#[tauri::command]
async fn read_file_base64(path: String) -> Result<String, String> {
    use base64::Engine;
    let bytes = std::fs::read(&path).map_err(|error| error.to_string())?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

#[tauri::command]
async fn workspace_backlinks(
    folder: String,
    target_path: String,
) -> Result<knowledge::BacklinksReport, String> {
    tauri::async_runtime::spawn_blocking(move || knowledge::workspace_backlinks(&folder, &target_path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn workspace_tags(folder: String) -> Result<Vec<knowledge::WorkspaceTag>, String> {
    tauri::async_runtime::spawn_blocking(move || knowledge::workspace_tags(&folder))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn workspace_graph(
    folder: String,
    center_path: Option<String>,
    depth: Option<usize>,
    include_tags: Option<bool>,
) -> Result<knowledge::WorkspaceGraph, String> {
    tauri::async_runtime::spawn_blocking(move || {
        knowledge::workspace_graph(&folder, center_path.as_deref(), depth, include_tags.unwrap_or(true))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn rename_workspace_tag(
    folder: String,
    old_tag: String,
    new_tag: String,
) -> Result<knowledge::TagRenameReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        knowledge::rename_workspace_tag(&folder, &old_tag, &new_tag)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn update_links_for_rename(
    folder: String,
    old_path: String,
    new_path: String,
) -> Result<knowledge::LinkRefactorReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        knowledge::update_links_for_rename(&folder, &old_path, &new_path)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn workspace_diagnostics(folder: String) -> Result<knowledge::WorkspaceDiagnostics, String> {
    tauri::async_runtime::spawn_blocking(move || knowledge::workspace_diagnostics(&folder))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn delete_orphan_assets(folder: String, paths: Vec<String>) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || knowledge::delete_orphan_assets(&folder, &paths))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn workspace_citations(
    folder: Option<String>,
    current_doc_path: Option<String>,
) -> Result<citations::CitationsIndex, String> {
    tauri::async_runtime::spawn_blocking(move || {
        citations::workspace_citations(folder.as_deref(), current_doc_path.as_deref())
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn pandoc_status() -> Result<pandoc::PandocStatus, String> {
    let settings = SettingsManager::new().load_user_settings();
    tauri::async_runtime::spawn_blocking(move || {
        pandoc::pandoc_status_with_command(&settings.pandoc_command)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn pandoc_export(
    source_path: Option<String>,
    staged_markdown: String,
    output_path: String,
    format: String,
    assets: Vec<pandoc::PandocAsset>,
) -> Result<pandoc::PandocExportResult, String> {
    let settings = SettingsManager::new().load_user_settings();
    tauri::async_runtime::spawn_blocking(move || {
        pandoc::run_pandoc_export_with_configured(
            &settings.pandoc_command,
            source_path.as_deref(),
            &staged_markdown,
            &output_path,
            &format,
            &assets,
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_templates(
    workspace_folder: Option<String>,
) -> Result<Vec<templates::DocumentTemplate>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        templates::list_templates(workspace_folder.as_deref())
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn open_templates_folder() -> Result<String, String> {
    let dir = templates::ensure_user_templates_dir()?;
    let path_str = dir.to_string_lossy().into_owned();
    links::reveal_in_file_manager(&dir);
    Ok(path_str)
}

#[tauri::command]
fn slide_preview_state_changed(app: AppHandle, enabled: bool) {
    menu::sync_slide_preview_menu(&app, enabled);
}

/// Fetches a remote diagram/image over HTTP(S) and returns a `data:<mime>;base64,...` URL
/// when the webview's `fetch()` is blocked by CORS during preview copy.
#[tauri::command]
async fn fetch_url_data_url(url: String) -> Result<String, String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("unsupported URL scheme".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        use base64::Engine;
        use std::io::Read;
        let response = ureq::get(&url)
            .timeout(std::time::Duration::from_secs(10))
            .call()
            .map_err(|error| error.to_string())?;
        let content_type = response.content_type().to_string();
        let mime = if content_type.starts_with("image/") {
            content_type
        } else if url.contains("/svg/") || url.to_ascii_lowercase().ends_with(".svg") {
            "image/svg+xml".to_string()
        } else {
            "application/octet-stream".to_string()
        };
        const MAX_BYTES: usize = 10 * 1024 * 1024;
        let mut bytes = Vec::new();
        response
            .into_reader()
            .take((MAX_BYTES + 1) as u64)
            .read_to_end(&mut bytes)
            .map_err(|error| error.to_string())?;
        if bytes.len() > MAX_BYTES {
            return Err("remote resource exceeds 10 MiB limit".to_string());
        }
        let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
        Ok(format!("data:{mime};base64,{encoded}"))
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Writes rich preview content (styled HTML + optional single-diagram RGBA bitmap) to the OS
/// clipboard as a fallback when Web Clipboard API is unavailable or loses user activation.
#[tauri::command]
async fn copy_preview_clipboard(
    html: String,
    text: String,
    image_rgba_base64: Option<String>,
    image_width: Option<usize>,
    image_height: Option<usize>,
) -> Result<(), String> {
    use base64::Engine;
    let mut clipboard = arboard::Clipboard::new().map_err(|error| error.to_string())?;
    if let (Some(rgba_b64), Some(width), Some(height)) = (image_rgba_base64, image_width, image_height) {
        if text.trim().is_empty() && width > 0 && height > 0 {
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(rgba_b64)
                .map_err(|error| error.to_string())?;
            if bytes.len() == width.saturating_mul(height).saturating_mul(4) {
                return clipboard
                    .set_image(arboard::ImageData {
                        width,
                        height,
                        bytes: std::borrow::Cow::Owned(bytes),
                    })
                    .map_err(|error| error.to_string());
            }
        }
    }
    let alt = if text.is_empty() { None } else { Some(text.as_str()) };
    clipboard.set_html(html.as_str(), alt).map_err(|error| error.to_string())
}

/// Saves an image pasted into the editor (from WebView clipboard payload or native OS clipboard)
/// into the configured destination folder and returns its relative Markdown link path.
#[tauri::command]
async fn save_pasted_image(
    document_path: Option<String>,
    destination: String,
    image_base64: Option<String>,
    extension: Option<String>,
    file_name_hint: Option<String>,
) -> Result<clipboard_image::PastedImageResult, String> {
    let payload = clipboard_image::decode_base64_payload(image_base64, extension, file_name_hint)?;
    let doc_path = document_path
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from);
    clipboard_image::save_pasted_image_with_payload(doc_path.as_deref(), &destination, payload)
}

/// Watches images the preview shows (they may live in subfolders, not next to the document),
/// so changing one refreshes the preview.
#[tauri::command]
async fn watch_preview_assets(app: AppHandle, paths: Vec<String>) -> Result<(), String> {
    if let Some(watcher) = app.try_state::<crate::document::watcher::ExternalFileWatcher>() {
        for path in paths {
            let _ = watcher.watch(std::path::PathBuf::from(path));
        }
    }
    Ok(())
}

#[tauri::command]
async fn document_content(window: WebviewWindow, doc_mgr: State<'_, DocumentManager>) -> Result<Value, String> {
    let label = window.label().to_string();
    let (text, file_path, encoding, line_endings) = doc_mgr.with_session(&label, |s| {
        (
            s.content_cache.clone(),
            s.file_path.clone(),
            s.display_encoding(),
            s.line_ending_label(),
        )
    });
    Ok(serde_json::json!({
        "text": text,
        "filePath": file_path.map(|p| p.to_string_lossy().into_owned()),
        "encoding": encoding,
        "lineEndings": line_endings,
    }))
}

#[tauri::command]
async fn document_meta(window: WebviewWindow, doc_mgr: State<'_, DocumentManager>) -> Result<Value, String> {
    let label = window.label().to_string();
    let (encoding, line_endings) =
        doc_mgr.with_session(&label, |s| (s.display_encoding(), s.line_ending_label()));
    Ok(serde_json::json!({
        "encoding": encoding,
        "lineEndings": line_endings,
    }))
}

#[tauri::command]
async fn set_document_line_endings(
    window: WebviewWindow,
    doc_mgr: State<'_, DocumentManager>,
    line_endings: String,
) -> Result<Value, String> {
    let label = window.label().to_string();
    let next = match line_endings.trim().to_ascii_uppercase().as_str() {
        "CRLF" | "\r\n" => crate::document::LineEndings::CRLF,
        "LF" | "\n" => crate::document::LineEndings::LF,
        "CR" | "\r" => crate::document::LineEndings::CR,
        other => return Err(format!("Unsupported line endings: {other}")),
    };
    let (encoding, line_ending_label) = doc_mgr.with_session(&label, |s| {
        s.line_endings = next;
        (s.display_encoding(), s.line_ending_label())
    });
    menu::refresh_app_menu(window.app_handle());
    Ok(serde_json::json!({
        "encoding": encoding,
        "lineEndings": line_ending_label,
    }))
}

#[tauri::command]
async fn external_change_diff(window: WebviewWindow, doc_mgr: State<'_, DocumentManager>) -> Result<Value, String> {
    let label = window.label().to_string();
    let (base, file_path) = doc_mgr.with_session(&label, |s| (s.content_cache.clone(), s.file_path.clone()));
    let Some(path) = file_path else {
        return Err("No file path".to_string());
    };
    let raw_disk = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let normalized_disk = raw_disk.replace("\r\n", "\n").replace('\r', "\n");
    let disk = normalized_disk.strip_prefix('\u{feff}').unwrap_or(&normalized_disk);
    Ok(serde_json::json!({
        "base": base,
        "disk": disk,
        "filePath": path.to_string_lossy().into_owned(),
    }))
}

#[tauri::command]
async fn reload_document_from_disk(window: WebviewWindow, doc_mgr: State<'_, DocumentManager>) -> Result<Value, String> {
    let label = window.label().to_string();
    let path = doc_mgr.with_session(&label, |s| s.file_path.clone());
    let Some(path) = path else {
        return Err("No file path".to_string());
    };
    let (normalized, encoding, line_endings) = doc_mgr.with_session(&label, |s| {
        let text = s.load_from_path(&path)?;
        Ok::<(String, String, &'static str), String>((
            text,
            s.display_encoding(),
            s.line_ending_label(),
        ))
    })?;
    Ok(serde_json::json!({
        "text": normalized,
        "filePath": path.to_string_lossy().into_owned(),
        "encoding": encoding,
        "lineEndings": line_endings,
    }))
}

/// Installed extensions as data, for reloading them (`window.__markeditReloadExtensions__`).
#[tauri::command]
async fn extensions_bootstrap(
    doc_mgr: State<'_, DocumentManager>,
) -> Result<extensions::ExtensionBootstrap, String> {
    Ok(doc_mgr.extensions().extension_bootstrap())
}

/// Saves which documents are open (`last-session.json`) for the `lastSession` startup behavior.
///
/// `closing` is a window that is going away. When it is the last window the snapshot is kept
/// as it was, so quitting the app by closing its final window still reopens that window.
pub fn persist_last_session<R: Runtime>(app: &AppHandle<R>, closing: Option<&str>) {
    let mut labels: Vec<String> = app
        .webview_windows()
        .keys()
        .filter(|label| Some(label.as_str()) != closing)
        .cloned()
        .collect();
    if labels.is_empty() {
        return;
    }

    labels.sort_by_key(|label| {
        if label == "main" {
            (0, 0)
        } else {
            (1, label.trim_start_matches("doc-").parse::<u32>().unwrap_or(u32::MAX))
        }
    });
    let _ = app.state::<DocumentManager>().write_last_session(&labels);
}

/// Offers to restore unsaved changes left by a crash (with the default `newDocument` startup,
/// which does not reopen the last session). `main_is_free`: the main window has no document yet,
/// so the first recovered document can go there. Declining keeps the text in an archive folder.
fn recover_unsaved_work<R: Runtime>(app: &AppHandle<R>, main_is_free: bool) {
    let doc_mgr = app.state::<DocumentManager>();
    let plan = doc_mgr.plan_unsaved_recovery();
    if plan.is_empty() {
        return;
    }

    let names: Vec<String> = plan
        .iter()
        .map(|item| {
            item.path
                .as_ref()
                .and_then(|path| path.file_name())
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_else(|| "Untitled".to_string())
        })
        .collect();
    let answer = MessageDialog::new()
        .set_title("SuperMark-Edit")
        .set_description(format!(
            "SuperMark-Edit did not close normally. Restore unsaved changes in {} document(s)?\n\n{}",
            plan.len(),
            names.join("\n")
        ))
        .set_level(MessageLevel::Warning)
        .set_buttons(MessageButtons::YesNo)
        .show();

    if answer != MessageDialogResult::Yes {
        let labels: Vec<String> = plan.iter().map(|item| item.previous_label.clone()).collect();
        match doc_mgr.archive_backups(&labels) {
            Ok(folder) => diagnostics::log(&format!("kept declined backups in {}", folder.display())),
            Err(error) => diagnostics::log(&format!("could not archive backups: {error}")),
        }
        return;
    }

    for (index, item) in plan.iter().enumerate() {
        if index == 0 && main_is_free {
            let title = doc_mgr.apply_restore_item("main", item);
            if let Some(main_win) = app.get_webview_window("main") {
                let _ = main_win.set_title(&title);
            }
            continue;
        }
        match create_editor_window(app, None) {
            Ok(window) => {
                let title = doc_mgr.apply_restore_item(window.label(), item);
                let _ = window.set_title(&title);
            }
            Err(err) => eprintln!("[SuperMark] Failed to restore a document: {err}"),
        }
    }
}

/// Reopens the documents of the previous session. The first one goes into the main window.
fn restore_last_session<R: Runtime>(app: &AppHandle<R>) {
    let doc_mgr = app.state::<DocumentManager>();
    let plan = doc_mgr.plan_session_restore();

    for (index, item) in plan.iter().enumerate() {
        if index == 0 {
            let title = doc_mgr.apply_restore_item("main", item);
            if let Some(main_win) = app.get_webview_window("main") {
                let _ = main_win.set_title(&title);
            }
            continue;
        }

        match create_editor_window(app, None) {
            Ok(window) => {
                let title = doc_mgr.apply_restore_item(window.label(), item);
                let _ = window.set_title(&title);
            }
            Err(err) => eprintln!("[SuperMark] Failed to reopen window: {err}"),
        }
    }
}

/// Spawns a new document window with its own `DocumentSession` and bootstrap script.
pub fn create_editor_window<R: Runtime>(
    app: &AppHandle<R>,
    initial_path: Option<PathBuf>,
) -> tauri::Result<WebviewWindow<R>> {
    let doc_mgr = app.state::<DocumentManager>();
    let label = doc_mgr.next_window_label();
    let init_script = build_bootstrap_script();

    let (title, load_error) = doc_mgr.with_session(&label, |session| {
        let error = initial_path
            .as_ref()
            .and_then(|p| session.load_initial_path(p).err().map(|e| (p.clone(), e)));
        (session.display_title(), error)
    });
    if let Some((path, error)) = load_error {
        report_open_failure(&path, &error);
    }

    if let Some(p) = initial_path {
        doc_mgr.push_recent(p.clone());
        if let Some(watcher) = app.try_state::<crate::document::watcher::ExternalFileWatcher>() {
            let _ = watcher.watch(&p);
        }
    }

    let is_dark = windows_theme::is_dark_for_settings(&SettingsManager::new().load_user_settings());
    let window = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html".into()))
        .title(&title)
        .inner_size(960.0, 680.0)
        .min_inner_size(420.0, 300.0)
        .background_color(windows_theme::window_background_color(is_dark))
        .initialization_script(&init_script)
        .visible(false)
        .build()?;
    windows_theme::apply_window_theme(&window, is_dark);
    fit_window_to_screen(&window, false);
    let _ = window.show();
    drag_drop::ensure_registered(&window);
    let _ = window.set_focus();
    persist_last_session(app, None);
    Ok(window)
}

/// Initial window size for a screen: a share of its work area (taskbar excluded), within bounds
/// that keep the editor comfortable. Logical pixels, so it is the same on any DPI scale.
fn window_size_for_work_area(work_width: f64, work_height: f64) -> (f64, f64) {
    let width = (work_width * 0.6).clamp(800.0, 1400.0).min(work_width);
    let height = (work_height * 0.8).clamp(600.0, 1000.0).min(work_height);
    (width.round(), height.round())
}

/// Windows: size new windows to the monitor instead of a fixed 960×680 (too small on large
/// screens, too big on small ones at 150% scale); the first window is centered, later ones keep
/// the position Windows gives them (cascading). macOS keeps the configured size.
fn fit_window_to_screen<R: Runtime>(window: &WebviewWindow<R>, center: bool) {
    if !cfg!(target_os = "windows") {
        return;
    }
    let Ok(Some(monitor)) = window.current_monitor() else {
        return;
    };
    let scale = monitor.scale_factor();
    let area = monitor.work_area().size.to_logical::<f64>(scale);
    let (width, height) = window_size_for_work_area(area.width, area.height);
    let _ = window.set_size(tauri::LogicalSize::new(width, height));
    if center {
        let _ = window.center();
    }
}

#[cfg(target_os = "macos")]
fn set_macos_process_name() {
    use objc2_foundation::{NSProcessInfo, NSString};
    let info = NSProcessInfo::processInfo();
    info.setProcessName(&NSString::from_str("SuperMark-Edit"));
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "macos")]
    set_macos_process_name();
    diagnostics::record_startup_start();
    let init_script = build_bootstrap_script();

    tauri::Builder::default()
        .on_page_load(|webview, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                drag_drop::ensure_registered_webview(webview);
            }
        })
        // Must be the first plugin. Launching the app again (e.g. double-clicking a document in
        // Explorer while it runs) hands the files to this process instead of starting a second
        // one that would share the backup and session files.
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            // Relative paths are relative to the second launch's working directory.
            let paths: Vec<PathBuf> = args
                .iter()
                .skip(1)
                .filter(|arg| !arg.starts_with('-'))
                .map(|arg| {
                    let path = PathBuf::from(arg);
                    if path.is_relative() { PathBuf::from(&cwd).join(path) } else { path }
                })
                .filter(|path| path.exists())
                .collect();
            if paths.is_empty() {
                // Just bring the app forward.
                let window = app
                    .webview_windows()
                    .into_values()
                    .find(|window| window.is_focused().unwrap_or(false))
                    .or_else(|| app.webview_windows().into_values().next());
                if let Some(window) = window {
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
            }
            for path in paths {
                menu::open_document_path(app, path);
            }
        }))
        // In-app updates from the public releases repository (updates.rs).
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(DocumentManager::new())
        .manage(pdf::PdfExportStore::default())
        .setup(move |app| {
            app.state::<DocumentManager>()
                .extensions()
                .ensure_sample_theme_seeded();
            let app_handle = app.handle();
            let app_menu = menu::build_app_menu(app_handle)?;
            app.set_menu(app_menu)?;

            // The main window is created here (tauri.conf.json has `"create": false`) so the
            // bridge bootstrap runs as an initialization script before the page's own scripts,
            // exactly like document windows. Injecting it later with `eval` raced the page load:
            // the polyfill was lost or `notifyWindowDidLoad` was missed, so opened files never
            // reached the editor.
            let main_config = app
                .config()
                .app
                .windows
                .iter()
                .find(|window| window.label == "main")
                .cloned()
                .ok_or("tauri.conf.json has no \"main\" window")?;
            let initial_settings = SettingsManager::new().load_user_settings();
            git::set_git_command(&initial_settings.git_command);
            let initial_is_dark = windows_theme::is_dark_for_settings(&initial_settings);
            let main_window = WebviewWindowBuilder::new(app_handle, "main", WebviewUrl::App("index.html".into()))
                .title(&main_config.title)
                .inner_size(main_config.width, main_config.height)
                .min_inner_size(main_config.min_width.unwrap_or(420.0), main_config.min_height.unwrap_or(300.0))
                .resizable(main_config.resizable)
                .background_color(windows_theme::window_background_color(initial_is_dark))
                .initialization_script(&init_script)
                .visible(false)
                .build()?;
            windows_theme::apply_app_theme(app_handle, initial_is_dark);
            fit_window_to_screen(&main_window, true);
            let _ = main_window.show();
            let _ = main_window.set_focus();

            // Auto-detect and connect non-embedded external tools (Pandoc, OpenJDK, PlantUML, D2,
            // Graphviz, Git) in the background so Settings displays discovered paths immediately.
            let tools_app = app_handle.clone();
            tauri::async_runtime::spawn_blocking(move || {
                let _ = inspect_and_connect_external_tools_sync(Some(&tools_app), true, false);
            });

            let doc_mgr = app.state::<DocumentManager>();

            // Watch open documents for external changes so the editor can offer to reload.
            let watcher_app = app_handle.clone();
            if let Ok(watcher) = crate::document::watcher::ExternalFileWatcher::new(move |path: PathBuf| {
                let app = watcher_app.clone();
                let doc_mgr = app.state::<DocumentManager>();
                let watcher = app.try_state::<crate::document::watcher::ExternalFileWatcher>();

                // Double filter: ignore self-saves.
                if let Some(w) = &watcher {
                    if w.is_ignored(&path) {
                        return;
                    }
                }

                // Live-reload manual edits to settings.json across all open windows.
                let settings_mgr = crate::settings::SettingsManager::new();
                let settings_norm = crate::document::watcher::normalize_path(&settings_mgr.settings_file_path());
                if crate::document::watcher::normalize_path(&path) == settings_norm {
                    if let Some(reloaded) = settings_mgr.try_load_valid_user_settings() {
                        git::set_git_command(&reloaded.git_command);
                        menu::sync_settings_menu(&app, &reloaded);
                        windows_theme::apply_app_theme(&app, windows_theme::is_dark_for_settings(&reloaded));
                        let sync_js = settings_mgr.build_live_sync_js(&reloaded);
                        for (_, webview) in app.webview_windows() {
                            let _ = webview.eval(&sync_js);
                        }
                    }
                    return;
                }

                // Notify Explorer folder trees when external changes happen inside a watched workspace.
                if let Some(w) = &watcher {
                    if let Some(ws_root) = w.matching_workspace_for_event(&path) {
                        let ws_json = serde_json::to_string(&ws_root.to_string_lossy().into_owned())
                            .unwrap_or_else(|_| "null".to_string());
                        let ws_script = format!("window.__markeditWorkspaceChanged?.({ws_json});");
                        for (_, window) in app.webview_windows() {
                            let _ = window.eval(&ws_script);
                        }
                    }
                }

                // Find the window whose document is this file (compare normalized paths).
                let norm = crate::document::watcher::normalize_path(&path);
                let target_label = app
                    .webview_windows()
                    .keys()
                    .cloned()
                    .find(|label| {
                        doc_mgr
                            .with_session(label, |s| {
                                s.file_path.as_ref().map(|p| crate::document::watcher::normalize_path(p)) == Some(norm.clone())
                            })
                    });
                let Some(label) = target_label else {
                    // Not an open document: an image next to one may have changed. Refresh the
                    // previews that show it (the frontend checks whether it is on screen).
                    if !crate::document::watcher::is_preview_image(&path) {
                        return;
                    }
                    let path_json = serde_json::to_string(&path.to_string_lossy().into_owned())
                        .unwrap_or_else(|_| "null".to_string());
                    let script = format!("window.__markeditPreviewAssetChanged?.({path_json});");
                    for (label, window) in app.webview_windows() {
                        let has_document = doc_mgr.with_session(&label, |s| s.file_path.is_some());
                        if has_document {
                            let _ = window.eval(&script);
                        }
                    }
                    return;
                };

                // Ignore changes that match what we last saved (our own writes). The cache is
                // newline-normalized and has no BOM, while the file uses the document's line
                // endings (CRLF by default), so compare normalized text.
                if !path.exists() {
                    if let Some(w) = &watcher {
                        if w.is_ignored(&path) {
                            return;
                        }
                    }
                    if let Some(window) = app.get_webview_window(&label) {
                        let path_json = serde_json::to_string(&path.to_string_lossy().into_owned())
                            .unwrap_or_else(|_| "null".to_string());
                        let _ = window.eval(&format!(
                            "window.__markeditExternalFileMissing?.({path_json});"
                        ));
                    }
                    return;
                }

                let cached = doc_mgr.with_session(&label, |s| s.content_cache.clone());
                if let Ok(disk) = std::fs::read_to_string(&path) {
                    if same_document_text(&disk, &cached) {
                        return;
                    }
                }

                // Second filter: re-check ignored before notifying.
                if let Some(w) = &watcher {
                    if w.is_ignored(&path) {
                        return;
                    }
                }

                if let Some(window) = app.get_webview_window(&label) {
                    let path_json = serde_json::to_string(&path.to_string_lossy().into_owned())
                        .unwrap_or_else(|_| "null".to_string());
                    let _ = window.eval(&format!(
                        "window.__markeditExternalFileChanged?.({path_json});"
                    ));
                }
            }) {
                let _ = watcher.watch_settings_file(crate::settings::SettingsManager::new().settings_file_path());
                app.manage(watcher);
            }

            // macOS double-click: leave pending opens queued; `notifyWindowDidLoad`
            // loads the first one into this window when the frontend is ready, so
            // the content is reliably displayed (calling open_document_path here
            // races the frontend load and the eval can be a no-op).
            let _ = main_window.set_focus();
            let _ = doc_mgr.extensions().ensure_directories();

            // Check CLI arguments for initial file or folder paths (e.g. Finder / Explorer right-click)
            let cli_paths: Vec<PathBuf> = std::env::args()
                .skip(1)
                .filter(|arg| !arg.starts_with('-'))
                .map(PathBuf::from)
                .filter(|p| p.exists())
                .collect();

            let (cli_folders, cli_files): (Vec<PathBuf>, Vec<PathBuf>) = cli_paths
                .into_iter()
                .partition(|p| crate::document::is_openable_folder_path(p));

            diagnostics::log(&format!(
                "startup: args {:?}, folders {:?}, files {:?}",
                std::env::args().skip(1).collect::<Vec<_>>(),
                cli_folders,
                cli_files
            ));

            for folder in &cli_folders {
                doc_mgr.push_pending_open_folder(folder.clone());
            }

            if let Some(first_path) = cli_files.first() {
                let (title, load_error) = doc_mgr.with_session("main", |s| {
                    let error = s.load_initial_path(first_path).err();
                    (s.display_title(), error)
                });
                match load_error {
                    Some(error) => report_open_failure(first_path, &error),
                    None => diagnostics::log(&format!("opened {}", first_path.display())),
                }
                doc_mgr.push_recent(first_path.clone());
                if let Some(main_win) = app.get_webview_window("main") {
                    let _ = main_win.set_title(&title);
                }
                for extra_path in cli_files.iter().skip(1) {
                    let _ = create_editor_window(app_handle, Some(extra_path.clone()));
                }
                // Unsaved work from a crash goes into windows of its own.
                recover_unsaved_work(app_handle, false);
            } else if !cli_folders.is_empty() {
                // Opened a folder directly from Finder / Explorer: keep the window focused on the folder.
                recover_unsaved_work(app_handle, false);
            } else if SettingsManager::new().load_user_settings().startup_behavior == "lastSession" {
                // Reopen the previous windows, including unsaved changes kept as backups.
                restore_last_session(app_handle);
            } else {
                // `newDocument` (the default): an empty document, unless a crash left unsaved work.
                recover_unsaved_work(app_handle, true);
            }
            persist_last_session(app_handle, None);

            // Register Finder Quick Action (macOS) / Explorer folder context menu (Windows).
            std::thread::spawn(platform_integration::ensure_folder_context_menu_registered);

            // Look for a new release a little after startup (release builds; Settings → General).
            if !cfg!(debug_assertions) && SettingsManager::new().load_user_settings().check_for_updates {
                let app_for_updates = app_handle.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(5));
                    updates::check_for_updates(app_for_updates, false);
                });
            }

            // Background extension update check (upstream ExtensionRegistry semantics).
            // Quiet (default): refresh + cache only. Notify: prompt once/day.
            // Automatic: install silently. Never: skip.
            let app_handle_ext = app_handle.clone();
            std::thread::spawn(move || {
                let base = dirs::config_dir()
                    .unwrap_or_else(|| std::path::PathBuf::from("."))
                    .join("SuperMark-Edit");
                let mgr = crate::extensions::ExtensionManager::new(base);
                let config = mgr.config();
                let behavior = config.read().update_behavior();
                if behavior == crate::extensions::UpdateBehavior::Never {
                    return;
                }

                let app_version = env!("CARGO_PKG_VERSION");
                let check = mgr.refresh_and_collect_all_updates(false, false, app_version);
                let updates = check.updates;
                if updates.is_empty() {
                    return;
                }

                let primary_registry = mgr.registry(app_version);
                match behavior {
                    crate::extensions::UpdateBehavior::Notify => {
                        if !primary_registry.should_prompt_updates(behavior, updates.len()) {
                            return;
                        }
                        let thread_mgr = mgr.clone();
                        let thread_handle = app_handle_ext.clone();
                        let _ = app_handle_ext.run_on_main_thread(move || {
                            let prompt = format!(
                                "{} extension update(s) available. Install now?",
                                updates.len()
                            );
                            let result = MessageDialog::new()
                                .set_title("SuperMark-Edit")
                                .set_description(&prompt)
                                .set_level(MessageLevel::Info)
                                .set_buttons(MessageButtons::OkCancel)
                                .show();

                            if result == MessageDialogResult::Ok {
                                // Downloads are network calls: run them off the UI thread.
                                let thread_mgr = thread_mgr.clone();
                                let thread_handle = thread_handle.clone();
                                std::thread::spawn(move || {
                                    let (succeeded, failures) =
                                        thread_mgr.apply_updates(&updates, app_version);
                                    for (id, err) in failures {
                                        eprintln!(
                                            "[SuperMark] Failed to install extension update '{}': {}",
                                            id, err
                                        );
                                    }
                                    if succeeded > 0 {
                                        let script = menu::extensions_reload_script(&thread_mgr);
                                        for webview in thread_handle.webview_windows().values() {
                                            let _ = webview.eval(&script);
                                        }
                                        menu::refresh_app_menu(&thread_handle);
                                    }
                                });
                            }

                            thread_mgr.mark_all_registries_prompted(app_version);
                        });
                    }
                    crate::extensions::UpdateBehavior::Automatic => {
                        // Already on a background thread: install without blocking the UI.
                        let (succeeded, failures) = mgr.apply_updates(&updates, app_version);
                        for (id, err) in failures {
                            eprintln!(
                                "[SuperMark] Failed to install extension update '{}': {}",
                                id, err
                            );
                        }
                        if succeeded > 0 {
                            let script = menu::extensions_reload_script(&mgr);
                            for webview in app_handle_ext.webview_windows().values() {
                                let _ = webview.eval(&script);
                            }
                            menu::refresh_app_menu(&app_handle_ext);
                        }
                        mgr.mark_all_registries_prompted(app_version);
                    }
                    _ => {}
                }
            });

            diagnostics::record_setup_complete();
            Ok(())
        })
        .on_menu_event(|app, event| {
            menu::handle_menu_event(app, event.id().as_ref());
        })
        .on_window_event(|window, event| {
            // Files dropped from Finder or Explorer open exactly like a double-click. Folders
            // open in the sidebar of the window they were dropped on.
            if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
                let app = window.app_handle().clone();
                let label = window.label().to_string();
                drag_drop::handle_dropped_paths(&app, &label, paths.clone());
            }
            if matches!(event, WindowEvent::Focused(true) | WindowEvent::Resized(_)) {
                if let Some(webview) = window.app_handle().get_webview_window(window.label()) {
                    drag_drop::ensure_registered(&webview);
                }
            }
            if let WindowEvent::Destroyed = event {
                window
                    .state::<DocumentManager>()
                    .unmark_window_loaded(window.label());
                if let Some(webview) = window.app_handle().get_webview_window(window.label()) {
                    drag_drop::revoke_for_window(&webview);
                }
                persist_last_session(window.app_handle(), Some(window.label()));
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                let doc_mgr = window.state::<DocumentManager>();
                let label = window.label().to_string();
                let is_dirty = doc_mgr.with_session(&label, |s| s.is_dirty);

                if is_dirty {
                    api.prevent_close();
                    let result = MessageDialog::new()
                        .set_title("SuperMark-Edit")
                        .set_description("Do you want to save the changes made to this document?")
                        .set_level(MessageLevel::Warning)
                        .set_buttons(MessageButtons::YesNoCancel)
                        .show();

                    match result {
                        MessageDialogResult::Yes => {
                            if let Some(webview) = window.app_handle().get_webview_window(&label) {
                                let _ = webview.eval(
                                    "window.__TAURI_INTERNALS__?.invoke('save_document_content', { text: window.webModules?.core?.getEditorText?.() ?? '', saveAs: false }).then((saved) => { if (saved) window.close(); });",
                                );
                            }
                        }
                        MessageDialogResult::No => {
                            doc_mgr.with_session(&label, |s| s.is_dirty = false);
                            doc_mgr.clear_backup_snapshot(&label);
                            let _ = window.close();
                        }
                        _ => {}
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            handle_bridge_message,
            save_document_content,
            save_idle_backup,
            diagram_render_local,
            execute_code_chunk,
            doc_cache_read,
            doc_cache_write,
            view_state_changed,
            document_content,
            document_meta,
            set_document_line_endings,
            external_change_diff,
            reload_document_from_disk,
            open_document,
            pick_folder,
            pick_file,
            read_tab_file,
            sync_window_tabs,
            get_restored_window_tabs,
            watch_document,
            watch_preview_assets,
            watch_workspace_folder,
            unwatch_workspace_folder,
            read_file_base64,
            fetch_url_data_url,
            copy_preview_clipboard,
            save_pasted_image,
            choose_export_path,
            write_file_base64,
            write_file_text,
            workspace_bookmarks_load,
            workspace_bookmarks_save,
            list_folder_tree,
            list_folder_children,
            workspace_file_index,
            search_in_folder,
            replace_in_files,
            workspace_backlinks,
            workspace_tags,
            workspace_graph,
            rename_workspace_tag,
            update_links_for_rename,
            workspace_diagnostics,
            delete_orphan_assets,
            workspace_citations,
            pandoc_status,
            pandoc_export,
            list_templates,
            open_templates_folder,
            slide_preview_state_changed,
            git_status,
            git_diff,
            git_file_head_content,
            git_stage,
            git_stage_all,
            git_unstage,
            git_unstage_all,
            git_commit,
            git_undo_last_commit,
            git_init_repo,
            git_branches,
            git_checkout,
            git_create_branch,
            git_delete_branch,
            git_merge_branch,
            git_discard,
            git_discard_all,
            git_fetch,
            git_pull,
            git_auto_pull_on_open,
            git_push,
            git_sync,
            git_get_config,
            git_set_config,
            git_remotes,
            git_set_remote,
            git_remove_remote,
            git_list_tokens,
            git_set_token,
            git_delete_token,
            git_verify_token,
            git_conflict_read,
            git_resolve_conflict,
            git_stash_list,
            git_stash_push,
            git_stash_apply,
            git_stash_pop,
            git_stash_drop,
            git_log,
            git_graph,
            git_commit_detail,
            git_commit_diff,
            git_default_clone_dir,
            clear_workspace_folder,
            git_list_cloned_repos,
            git_clone_repo,
            git_is_repo,
            extensions_bootstrap,
            sync_window_exporters,
            save_exported_file,
            diagram_tools_status,
            inspect_external_tools,
            pick_tool_executable,
            find_java_installations,
            install_extension_from_url,
            extensions_get_state,
            extensions_install,
            extensions_install_url,
            extensions_uninstall,
            extensions_set_enabled,
            extensions_update,
            extensions_set_update_behavior,
            extensions_open_folder,
            extensions_create_sample_theme,
            extensions_open_homepage,
            settings_get_state,
            settings_update,
            settings_reset,
            settings_open_file,
            sync_window_chrome_theme,
            prepare_pdf_export,
            render_pdf_thumbnails,
            save_pdf_pages,
            pick_pdf_decoration_image,
            build_pdf_decoration_injection_cmd,
            save_pdf_pages_as_images,
            prepare_image_export,
            save_image_export,
            discard_pdf_export,
            versions_list,
            versions_get_content,
            versions_restore,
            versions_delete_all,
            get_app_license_info,
            open_help_link,
            render_markdown_native,
            perf_diagnostics,
            open_link
        ])
        .build(tauri::generate_context!())
        .expect("error while building SuperMark-Edit")
        .run(|app_handle, event| handle_opened_files(app_handle, event));
}

/// macOS double-click (or relaunch) hands the documents to open as `RunEvent::Opened`; open
/// them through the same path used for the startup file (see `setup` above).
#[cfg(any(target_os = "macos", target_os = "ios", target_os = "android"))]
fn handle_opened_files<R: Runtime>(app_handle: &AppHandle<R>, event: RunEvent) {
    if let RunEvent::Opened { urls } = event {
        for url in urls {
            if let Ok(path) = url.to_file_path() {
                menu::open_document_path(app_handle, path);
            }
        }
    }
}

/// Other platforms never emit `RunEvent::Opened`.
#[cfg(not(any(target_os = "macos", target_os = "ios", target_os = "android")))]
fn handle_opened_files<R: Runtime>(_app_handle: &AppHandle<R>, _event: RunEvent) {}

#[cfg(test)]
mod tests {
    #[test]
    fn saved_text_matches_the_cache_across_line_endings_and_bom() {
        use super::same_document_text;
        assert!(same_document_text("a\r\nb\r\n", "a\nb\n"));
        assert!(same_document_text("\u{feff}a\nb", "a\nb"));
        assert!(same_document_text("a\nb\r\n", "a\nb\n"));
        assert!(!same_document_text("a\nb\n", "a\nb\n\n"));
        assert!(!same_document_text("a\nb", "a\nc"));
    }

    #[test]
    fn window_size_follows_the_screen_work_area() {
        use super::window_size_for_work_area;
        // 1920x1080 at 100% (taskbar excluded): 60% x 80%.
        assert_eq!(window_size_for_work_area(1920.0, 1032.0), (1152.0, 826.0));
        // 1920x1080 at 150% is 1280x720 logical: within the minimums.
        assert_eq!(window_size_for_work_area(1280.0, 688.0), (800.0, 600.0));
        // 4K at 100%: capped.
        assert_eq!(window_size_for_work_area(3840.0, 2112.0), (1400.0, 1000.0));
        // A screen smaller than the minimum: never larger than the screen.
        assert_eq!(window_size_for_work_area(700.0, 500.0), (700.0, 500.0));
    }

    /// The main window must be created in `setup` (with the bridge bootstrap as an
    /// initialization script), not automatically from tauri.conf.json: injecting the bootstrap
    /// later with `eval` raced the page load and opened files never reached the editor.
    #[test]
    fn main_window_is_created_by_setup_with_the_bootstrap() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).expect("tauri.conf.json");
        let main = conf["app"]["windows"]
            .as_array()
            .and_then(|windows| windows.iter().find(|w| w["label"] == "main"))
            .expect("main window config");
        assert_eq!(main["create"], serde_json::json!(false));

        let source = include_str!("lib.rs");
        assert!(source.contains(".initialization_script(&init_script)"));
        assert!(!source.contains(concat!("main_win.eval(", "&init_script)")));
    }

    #[test]
    fn index_html_merges_host_config_instead_of_overwriting_it() {
        let html = include_str!("../../packages/core-editor/index.html");
        assert!(html.contains("Object.assign({}, typeof hostConfig === 'object' ? hostConfig : {}, injected)"));
        assert!(!html.contains(concat!("window.config = ", "\"{{EDITOR_CONFIG}}\";")));
    }

    #[test]
    fn workspace_file_index_filters_supported_files_and_skips_ignored_dirs() {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = dir.path();
        std::fs::create_dir_all(root.join("docs")).unwrap();
        std::fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
        std::fs::create_dir_all(root.join(".git")).unwrap();

        std::fs::write(root.join("README.md"), "# Hi").unwrap();
        std::fs::write(root.join("docs/guide.md"), "# Guide").unwrap();
        std::fs::write(root.join("main.rs"), "fn main() {}").unwrap();
        std::fs::write(root.join("image.png"), b"\x89PNG\r\n\x1a\n").unwrap();
        std::fs::write(root.join("tool.exe"), b"MZ\x00\x00").unwrap();
        std::fs::write(root.join("node_modules/pkg/index.md"), "# Skip").unwrap();
        std::fs::write(root.join(".git/COMMIT_EDITMSG"), "skip").unwrap();

        let entries = super::collect_workspace_files(root, 100);
        let rels: Vec<&str> = entries.iter().map(|e| e.relative_path.as_str()).collect();
        assert_eq!(rels, vec!["docs/guide.md", "image.png", "main.rs", "README.md"]);
    }

    #[test]
    fn folder_children_includes_dot_prefixed_folders_and_files() {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = dir.path();
        std::fs::create_dir_all(root.join(".github/workflows")).unwrap();
        std::fs::create_dir_all(root.join("docs")).unwrap();
        std::fs::write(root.join(".gitignore"), "target/\n").unwrap();
        std::fs::write(root.join("README.md"), "# Hi").unwrap();

        let children = super::folder_children(root);
        let names: Vec<&str> = children.iter().map(|c| c.name.as_str()).collect();
        assert!(names.contains(&".github"));
        assert!(names.contains(&"docs"));
        assert!(names.contains(&".gitignore"));
        assert!(names.contains(&"README.md"));
    }

    #[test]
    fn workspace_bookmark_store_initializes_and_migrates_bookmark_json() {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = dir.path();
        let root_str = root.to_string_lossy().into_owned();

        // Initializing an empty folder creates .supermark/bookmark.json with preset tags
        let created = super::load_workspace_bookmark_store(&root_str).expect("init bookmark.json");
        assert!(root.join(".supermark/bookmark.json").is_file());
        let parsed: serde_json::Value = serde_json::from_str(&created).expect("valid json");
        assert_eq!(parsed["version"], 1);
        assert!(parsed["tags"].as_array().is_some_and(|t| t.len() == 4));

        // Legacy .supermark/bookmarks.json migrates automatically when bookmark.json is missing
        let legacy_dir = tempfile::tempdir().expect("legacy tempdir");
        let legacy_root = legacy_dir.path();
        std::fs::create_dir_all(legacy_root.join(".supermark")).unwrap();
        std::fs::write(
            legacy_root.join(".supermark/bookmarks.json"),
            r#"{"version":1,"bookmarks":[]}"#,
        )
        .unwrap();
        let migrated = super::load_workspace_bookmark_store(&legacy_root.to_string_lossy())
            .expect("migrate legacy");
        assert!(migrated.contains("\"bookmarks\":[]"));
        assert!(legacy_root.join(".supermark/bookmark.json").is_file());
    }

    #[test]
    fn external_tools_inspector_preserves_custom_paths_and_connects_unset_defaults() {
        let dir = tempfile::tempdir().expect("tempdir");
        let mgr = crate::settings::SettingsManager::with_dir(dir.path());
        mgr.update_user_settings(&serde_json::json!({
            "pandocCommand": "/custom/nonexistent/pandoc-manual",
            "gitCommand": "",
        }))
        .expect("seed settings");

        // Regular auto-connect must keep explicit custom paths intact without clobbering them.
        let snapshot = super::inspect_and_connect_external_tools_with_mgr(&mgr, None, true, false)
            .expect("inspect tools");

        let pandoc_entry = snapshot
            .tools
            .iter()
            .find(|t| t.tool == "pandoc")
            .expect("pandoc entry");
        assert_eq!(pandoc_entry.configured_path, "/custom/nonexistent/pandoc-manual");
        assert!(!pandoc_entry.available);

        let git_entry = snapshot
            .tools
            .iter()
            .find(|t| t.tool == "git")
            .expect("git entry");
        if git_entry.available {
            assert!(git_entry.auto_connected);
            assert!(!git_entry.configured_path.is_empty());
            assert_eq!(mgr.load_user_settings().git_command, git_entry.configured_path);
        }
    }

    #[test]
    fn bootstrap_script_emits_theme_mode_pretendard_stack_and_window_backgrounds() {
        let script = super::build_bootstrap_script();
        assert!(script.contains("document.documentElement.dataset.themeMode ="));
        assert!(script.contains("window.__SUPERMARK_SYSTEM_UI_LANGUAGE__ ="));
        assert!(script.contains("'Pretendard Variable'"));
        assert!(script.contains("--chrome-ui-font-size"));
        assert!(script.contains("--chrome-ui-font-sm"));
        assert!(script.contains("--chrome-ui-font-xs"));
        assert!(script.contains("--chrome-ui-font-caption"));

        let source = include_str!("lib.rs");
        assert!(source.contains(".background_color(windows_theme::window_background_color("));
    }
}
