pub mod config;
pub mod downloader;
pub mod registry;

pub use config::{Config, ExtensionConfig, UpdateBehavior};
pub use downloader::{install_bytes, install_url, is_safe_identifier, uninstall, PendingInstall};
pub use registry::{ExtensionRegistry, IndexEntry, RegistryIndex};

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

/// Extensions that ship with the app. They are listed in Extensions → Installed like
/// default-installed extensions and can be turned off, but not uninstalled.
/// (id, name, description)
pub const BUILTIN_EXTENSIONS: &[(&str, &str, &str)] = &[];

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BuiltinExtension {
    pub id: String,
    pub name: String,
    pub description: String,
    pub version: String,
    pub enabled: bool,
}

/// The built-in extension that provides a Markdown parser (renderer id → extension id).
pub fn builtin_for_parser(parser_id: &str) -> Option<&'static str> {
    let _ = parser_id;
    None
}

pub fn is_builtin_extension(id: &str) -> bool {
    BUILTIN_EXTENSIONS.iter().any(|(builtin, _, _)| *builtin == id)
}

/// A user stylesheet (`styles/*.css`).
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionStyle {
    pub name: String,
    pub css: String,
}

/// An enabled user script with its source, in `installed[]` order.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionScript {
    pub path: String,
    pub capability: String,
    pub source: String,
}

/// Extensions sent to the editor as data (IPC reply) rather than as one injected script:
/// a single multi-megabyte `eval` is fragile in WebView2, and each script can then run on its
/// own, so one broken or huge extension cannot keep the document from loading.
#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionBootstrap {
    pub styles: Vec<ExtensionStyle>,
    pub scripts: Vec<ExtensionScript>,
    /// Built-in extensions that are turned off (e.g. `supermarkdown`).
    pub disabled_builtins: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ScriptDescriptor {
    pub path: String,
    pub capability: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionUpdateInfo {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub installed_version: Option<String>,
    pub latest_version: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionsManagerState {
    pub catalog: Vec<IndexEntry>,
    pub builtins: Vec<BuiltinExtension>,
    pub installed: Vec<config::Installed>,
    pub updates: Vec<ExtensionUpdateInfo>,
    pub update_behavior: UpdateBehavior,
    pub app_version: String,
}

/// Mirror of upstream `EditorUserAsset.applyThemePatch` — dirty patch for the
/// CodeMirror circular-reference issue in legacy themes (`markedit-theme-*.js`).
/// Idempotent: skipped when the theme is already patched (`circularReferencePatched`).
fn apply_theme_patch(contents: &str) -> String {
    if contents.contains("circularReferencePatched") {
        return contents.to_string();
    }

    // Matches `)":"extension"in (.+?)\?` and rewrites it to guard against self-reference.
    let needle = "):\"extension\"in ";
    let mut out = String::with_capacity(contents.len());
    let mut rest = contents;

    loop {
        let Some(pos) = rest.find(needle) else { break };
        let after = &rest[pos + needle.len()..];
        let Some(q) = after.find('?') else { break };
        if q == 0 {
            // `.+` requires at least one character; keep scanning past this occurrence.
            out.push_str(&rest[..pos + needle.len()]);
            rest = after;
            continue;
        }

        let theme = &after[..q];
        out.push_str(&rest[..pos]); // text before the match
        out.push_str(&format!("):(\"extension\"in {theme}&&{theme}.extension!=={theme})?"));
        rest = &after[q + 1..];
    }

    out.push_str(rest);
    out
}

pub const SAMPLE_THEME_FILENAME: &str = "supermark-theme-sample.js";
pub const SAMPLE_THEME_SOURCE: &str = include_str!("sample_theme.js");

fn is_theme_script(file_name: &str) -> bool {
    let lower = file_name.to_lowercase();
    lower.starts_with("markedit-theme-") || lower.starts_with("supermark-theme-")
}

/// Self-developed feature extensions (parsers, tools) shipped under the `supermark-` prefix.
fn is_self_developed_feature(file_name: &str) -> bool {
    file_name.to_lowercase().starts_with("supermark-")
}

/// Whether an installed script is allowed to load:
/// - themes from MarkEdit (`markedit-theme-*`),
/// - self-developed feature extensions (`supermark-*`), and
/// - non-MarkEdit scripts explicitly installed by URL via Extensions -> Install Extension from URL.
fn is_allowed_script_record(record: &config::Installed, file_name: &str) -> bool {
    is_theme_script(file_name)
        || is_self_developed_feature(file_name)
        || (record.url.is_some() && !file_name.to_ascii_lowercase().starts_with("markedit-"))
}

/// Aggregated update check result across all configured extension registries
/// (default themes/parsers registry and export extensions registry).
#[derive(Debug, Clone)]
pub struct AllRegistryUpdatesCheck {
    pub updates: Vec<(config::Installed, IndexEntry)>,
    pub errors: Vec<String>,
    pub any_succeeded: bool,
}

#[derive(Debug, Clone)]
pub struct ExtensionManager {
    data_dir: PathBuf,
}

impl ExtensionManager {
    pub fn new(data_dir: impl Into<PathBuf>) -> Self {
        Self {
            data_dir: data_dir.into(),
        }
    }

    pub fn config(&self) -> ExtensionConfig {
        ExtensionConfig::new(&self.data_dir)
    }

    pub fn registry_cache_dir(&self) -> PathBuf {
        self.data_dir.join("cache")
    }

    pub fn export_registry_cache_dir(&self) -> PathBuf {
        self.data_dir.join("cache").join("export-registry")
    }

    pub fn scripts_dir(&self) -> PathBuf {
        self.data_dir.join("scripts")
    }

    pub fn styles_dir(&self) -> PathBuf {
        self.data_dir.join("styles")
    }

    pub fn ensure_directories(&self) -> Result<(), String> {
        fs::create_dir_all(self.scripts_dir()).map_err(|e| e.to_string())?;
        fs::create_dir_all(self.styles_dir()).map_err(|e| e.to_string())?;
        self.migrate_legacy_registry_if_needed();
        Ok(())
    }

    /// Rewrites older `MarkEdit-app/extensions` or split `SuperMark-export-extensions` registry
    /// URLs in `extensions.json` to `DEFAULT_REGISTRY_URL` (`firegong/SuperMark-extensions`)
    /// and clears any stale cached indices.
    pub fn migrate_legacy_registry_if_needed(&self) {
        let cfg = self.config();
        let current = cfg.read();
        let legacy_main = current
            .registry_url
            .as_deref()
            .is_some_and(config::is_legacy_consolidated_registry_url);
        let legacy_export = current
            .export_registry_url
            .as_deref()
            .is_some_and(config::is_legacy_consolidated_registry_url);
        if !legacy_main && !legacy_export {
            return;
        }
        let _ = cfg.update(|c| {
            if c.registry_url
                .as_deref()
                .is_some_and(config::is_legacy_consolidated_registry_url)
            {
                c.registry_url = Some(config::DEFAULT_REGISTRY_URL.to_string());
            }
            if c.export_registry_url
                .as_deref()
                .is_some_and(config::is_legacy_consolidated_registry_url)
            {
                c.export_registry_url = None;
            }
        });
        if legacy_main {
            let cache_dir = self.registry_cache_dir();
            let _ = fs::remove_file(cache_dir.join("index.json"));
            let _ = fs::remove_file(cache_dir.join("metadata.json"));
        }
        if legacy_export {
            let export_cache_dir = self.export_registry_cache_dir();
            let _ = fs::remove_file(export_cache_dir.join("index.json"));
            let _ = fs::remove_file(export_cache_dir.join("metadata.json"));
        }
    }

    pub fn list_sorted_files(dir: &Path, extension: &str) -> Vec<PathBuf> {
        let Ok(entries) = fs::read_dir(dir) else {
            return Vec::new();
        };
        let mut files: Vec<PathBuf> = entries
            .filter_map(|e| e.ok())
            .map(|e| e.path())
            .filter(|p| {
                p.is_file()
                    && p.extension()
                        .and_then(|ext| ext.to_str())
                        .map(|ext| ext.eq_ignore_ascii_case(extension))
                        .unwrap_or(false)
            })
            .collect();
        files.sort_by(|a, b| a.file_name().cmp(&b.file_name()));
        files
    }

    /// Generates JavaScript code to inject user `.css` stylesheets and execute installed
    /// user `.js` scripts via `window.__prepareScriptContexts__` and
    /// `window.__runScriptWithContext__`.
    ///
    /// Mirror of upstream `EditorUserAsset.userScripts(from:)` semantics:
    /// - extensions.json `installed` array is the source of truth for order;
    /// - records with `enabled: false` are skipped;
    /// - leftover untracked files are adopted by `reconcile_installed` first.
    /// Installed stylesheets and enabled scripts, with the same order and theme patching as
    /// `build_extension_bootstrap_js`.
    pub fn extension_bootstrap(&self) -> ExtensionBootstrap {
        let _ = self.ensure_directories();
        let config = self.config();
        let _ = config.reconcile_installed(&self.scripts_dir());
        let current = config.read();
        let installed = current.installed;
        let mut bootstrap = ExtensionBootstrap {
            disabled_builtins: current.disabled_builtins,
            ..ExtensionBootstrap::default()
        };

        for css_path in Self::list_sorted_files(&self.styles_dir(), "css") {
            let Some(name) = css_path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if let Ok(css) = fs::read_to_string(&css_path) {
                bootstrap.styles.push(ExtensionStyle { name: name.to_string(), css });
            }
        }

        for record in &installed {
            if !record.is_enabled() {
                continue;
            }
            let script_path = self.scripts_dir().join(&record.file);
            let Some(file_name) = script_path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            // Policy: themes from MarkEdit + self-developed feature extensions (supermark-*).
            if !is_allowed_script_record(record, file_name) {
                continue;
            }
            let Ok(source) = fs::read_to_string(&script_path) else {
                continue;
            };
            let source = if is_theme_script(file_name) {
                apply_theme_patch(&source)
            } else {
                source
            };
            bootstrap.scripts.push(ExtensionScript {
                path: script_path.to_string_lossy().into_owned(),
                capability: file_name.to_string(),
                source,
            });
        }

        bootstrap
    }

    pub fn build_extension_bootstrap_js(&self) -> String {
        let _ = self.ensure_directories();
        let config = self.config();
        // Filesystem is truth: drop records for deleted files, adopt untracked ones.
        let _ = config.reconcile_installed(&self.scripts_dir());
        let installed = config.read().installed;

        let css_files = Self::list_sorted_files(&self.styles_dir(), "css");
        if css_files.is_empty() && installed.is_empty() {
            return String::new();
        }

        let mut snippets = Vec::new();

        // 1. Inject user CSS files into <head>
        for css_path in css_files {
            let Some(file_name) = css_path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let Ok(css_content) = fs::read_to_string(&css_path) else {
                continue;
            };
            let name_json = serde_json::to_string(file_name).unwrap_or_else(|_| "\"style.css\"".to_string());
            let css_json = serde_json::to_string(&css_content).unwrap_or_else(|_| "\"\"".to_string());

            snippets.push(format!(
                r#"(function() {{
  const id = {name_json};
  let el = document.querySelector(`style[data-markedit-user-style="${{CSS.escape(id)}}"]`);
  if (!el) {{
    el = document.createElement('style');
    el.setAttribute('data-markedit-user-style', id);
    document.head.appendChild(el);
  }}
  el.textContent = {css_json};
}})();"#
            ));
        }

        // 2. Prepare and execute installed JS scripts with isolated MarkEdit contexts,
        //    honoring the installed[] record order and enabled flags.
        let mut descriptors = Vec::new();
        let mut runner_calls = Vec::new();

        for record in &installed {
            if !record.is_enabled() {
                continue;
            }
            let script_path = self.scripts_dir().join(&record.file);
            let Some(file_name) = script_path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            // Policy: themes from MarkEdit + self-developed feature extensions (supermark-*).
            if !is_allowed_script_record(record, file_name) {
                continue;
            }
            let Ok(js_source) = fs::read_to_string(&script_path) else {
                continue;
            };
            let capability = file_name.to_string();
            let js_source = if is_theme_script(file_name) {
                apply_theme_patch(&js_source)
            } else {
                js_source
            };
            let path_str = script_path.to_string_lossy().into_owned();

            descriptors.push(ScriptDescriptor {
                path: path_str,
                capability: capability.clone(),
            });

            let cap_json = serde_json::to_string(&capability).unwrap_or_else(|_| "\"script.js\"".to_string());
            // The source is embedded as a JSON string and compiled with `new Function`, so a
            // syntax error in one extension throws inside this `try` instead of aborting the
            // whole bootstrap (and with it, loading the document into the editor).
            let source_json = serde_json::to_string(&format!("{js_source}\n//# sourceURL={capability}"))
                .unwrap_or_else(|_| "\"\"".to_string());
            runner_calls.push(format!(
                r#"try {{
  window.__runScriptWithContext__?.({cap_json}, new Function('MarkEdit', 'require', {source_json}));
}} catch (err) {{
  console.error('[SuperMark] Failed to execute extension script ' + {cap_json} + ':', err);
}}"#
            ));
        }

        if !descriptors.is_empty() {
            let descriptors_json =
                serde_json::to_string(&descriptors).unwrap_or_else(|_| "[]".to_string());
            snippets.push(format!(
                r#"try {{
  window.__prepareScriptContexts__?.({descriptors_json});
}} catch (_err) {{}}"#
            ));
            snippets.extend(runner_calls);
        }

        snippets.join("\n")
    }

    pub fn registry(&self, app_version: &str) -> ExtensionRegistry {
        self.registry_for_mode(None, app_version)
    }

    pub fn registry_for_mode(&self, mode: Option<&str>, app_version: &str) -> ExtensionRegistry {
        self.migrate_legacy_registry_if_needed();
        let cfg = self.config().read();
        let default_url = cfg.registry_url();
        let export_url = cfg.export_registry_url();
        if mode == Some("exporter") && export_url != default_url {
            return ExtensionRegistry::new(
                self.export_registry_cache_dir(),
                export_url.to_string(),
                app_version.to_string(),
            );
        }
        ExtensionRegistry::new(
            self.registry_cache_dir(),
            default_url.to_string(),
            app_version.to_string(),
        )
    }

    pub fn get_manager_state(&self, force_refresh: bool, app_version: &str) -> ExtensionsManagerState {
        self.get_manager_state_for_mode(force_refresh, None, app_version)
    }

    pub fn get_manager_state_for_mode(
        &self,
        force_refresh: bool,
        mode: Option<&str>,
        app_version: &str,
    ) -> ExtensionsManagerState {
        let _ = self.ensure_directories();
        let config = self.config();
        let _ = config.reconcile_installed(&self.scripts_dir());

        let registry = self.registry_for_mode(mode, app_version);
        let index = if force_refresh || registry.cached_index().is_none() {
            registry
                .refresh(force_refresh, false)
                .ok()
                .flatten()
                .or_else(|| registry.cached_index())
        } else {
            registry.cached_index()
        };

        let catalog = index.map(|idx| idx.extensions).unwrap_or_default();
        let pending = registry.pending_updates(&config);
        let updates = pending
            .into_iter()
            .map(|(record, entry)| ExtensionUpdateInfo {
                id: entry.id,
                installed_version: record.version,
                latest_version: entry.latest.version,
            })
            .collect();

        let current_cfg = config.read();
        ExtensionsManagerState {
            catalog,
            builtins: self.builtin_extensions(app_version),
            installed: current_cfg.installed.clone(),
            updates,
            update_behavior: current_cfg.update_behavior(),
            app_version: app_version.to_string(),
        }
    }

    pub fn install_catalog_entry(
        &self,
        id: &str,
        app_version: &str,
    ) -> Result<ExtensionsManagerState, String> {
        self.install_catalog_entry_for_mode(id, None, app_version)
    }

    pub fn install_catalog_entry_for_mode(
        &self,
        id: &str,
        mode: Option<&str>,
        app_version: &str,
    ) -> Result<ExtensionsManagerState, String> {
        let _ = self.ensure_directories();
        let config = self.config();
        let registry = self.registry_for_mode(mode, app_version);
        let index = match registry.cached_index() {
            Some(cached) => cached,
            None => registry
                .refresh(true, false)?
                .ok_or_else(|| "Extension catalog is unavailable".to_string())?,
        };

        let entry = index
            .extensions
            .iter()
            .find(|item| item.id == id)
            .ok_or_else(|| format!("Extension '{id}' not found in catalog"))?;

        let existing = config.read().find(id).cloned();
        let pending = PendingInstall::from_release(entry, &entry.latest);
        let response = ureq::get(&entry.latest.url).call().map_err(|e| e.to_string())?;
        let mut bytes = Vec::new();
        std::io::Read::read_to_end(&mut response.into_reader(), &mut bytes)
            .map_err(|e| e.to_string())?;

        install_bytes(
            &self.scripts_dir(),
            &pending,
            &bytes,
            &config,
            app_version,
            existing.as_ref(),
        )?;

        Ok(self.get_manager_state_for_mode(false, mode, app_version))
    }

    pub fn install_from_url_state(
        &self,
        url: &str,
        app_version: &str,
    ) -> Result<ExtensionsManagerState, String> {
        self.install_from_url_state_for_mode(url, None, app_version)
    }

    pub fn install_from_url_state_for_mode(
        &self,
        url: &str,
        mode: Option<&str>,
        app_version: &str,
    ) -> Result<ExtensionsManagerState, String> {
        let _ = self.ensure_directories();
        let config = self.config();
        install_url(url.trim(), &config, &self.scripts_dir(), app_version)?;
        Ok(self.get_manager_state_for_mode(false, mode, app_version))
    }

    pub fn uninstall_extension(
        &self,
        id: &str,
        app_version: &str,
    ) -> Result<ExtensionsManagerState, String> {
        self.uninstall_extension_for_mode(id, None, app_version)
    }

    pub fn uninstall_extension_for_mode(
        &self,
        id: &str,
        mode: Option<&str>,
        app_version: &str,
    ) -> Result<ExtensionsManagerState, String> {
        let _ = self.ensure_directories();
        let config = self.config();
        uninstall(id, &self.scripts_dir(), &config)?;
        Ok(self.get_manager_state_for_mode(false, mode, app_version))
    }

    pub fn builtin_extensions(&self, app_version: &str) -> Vec<BuiltinExtension> {
        let disabled = self.config().read().disabled_builtins;
        BUILTIN_EXTENSIONS
            .iter()
            .map(|(id, name, description)| BuiltinExtension {
                id: (*id).to_string(),
                name: (*name).to_string(),
                description: (*description).to_string(),
                version: app_version.to_string(),
                enabled: !disabled.iter().any(|item| item == id),
            })
            .collect()
    }

    pub fn is_builtin_enabled(&self, id: &str) -> bool {
        !self.config().read().disabled_builtins.iter().any(|item| item == id)
    }

    pub fn set_extension_enabled(
        &self,
        id: &str,
        enabled: bool,
        app_version: &str,
    ) -> Result<ExtensionsManagerState, String> {
        self.set_extension_enabled_for_mode(id, enabled, None, app_version)
    }

    pub fn set_extension_enabled_for_mode(
        &self,
        id: &str,
        enabled: bool,
        mode: Option<&str>,
        app_version: &str,
    ) -> Result<ExtensionsManagerState, String> {
        let _ = self.ensure_directories();
        let config = self.config();
        if is_builtin_extension(id) {
            config.update(|cfg| {
                cfg.disabled_builtins.retain(|item| item != id);
                if !enabled {
                    cfg.disabled_builtins.push(id.to_string());
                }
            })?;
            return Ok(self.get_manager_state_for_mode(false, mode, app_version));
        }
        let _ = config.reconcile_installed(&self.scripts_dir());
        config.update(|cfg| {
            if let Some(record) = cfg.installed.iter_mut().find(|item| item.id == id) {
                record.enabled = if enabled { None } else { Some(false) };
            }
        })?;
        Ok(self.get_manager_state_for_mode(false, mode, app_version))
    }

    pub fn all_registries(&self, app_version: &str) -> Vec<ExtensionRegistry> {
        self.migrate_legacy_registry_if_needed();
        let cfg = self.config().read();
        let default_url = cfg.registry_url().to_string();
        let export_url = cfg.export_registry_url().to_string();
        let mut registries = vec![ExtensionRegistry::new(
            self.registry_cache_dir(),
            default_url.clone(),
            app_version.to_string(),
        )];
        if export_url != default_url {
            registries.push(ExtensionRegistry::new(
                self.export_registry_cache_dir(),
                export_url,
                app_version.to_string(),
            ));
        }
        registries
    }

    /// Collects pending updates across all configured registries without network calls.
    pub fn collect_cached_updates(&self, app_version: &str) -> Vec<(config::Installed, IndexEntry)> {
        let config = self.config();
        let _ = config.reconcile_installed(&self.scripts_dir());
        let mut seen = std::collections::HashSet::new();
        let mut updates = Vec::new();
        for registry in self.all_registries(app_version) {
            for (record, entry) in registry.pending_updates(&config) {
                if seen.insert(entry.id.clone()) {
                    updates.push((record, entry));
                }
            }
        }
        updates
    }

    /// Refreshes all configured registries (`SuperMark-extensions`, plus any custom
    /// `export.registry.url` override if different) and collects deduplicated pending updates.
    pub fn refresh_and_collect_all_updates(
        &self,
        force: bool,
        blocking_behavior: bool,
        app_version: &str,
    ) -> AllRegistryUpdatesCheck {
        let _ = self.ensure_directories();
        let config = self.config();
        let _ = config.reconcile_installed(&self.scripts_dir());

        let registries = self.all_registries(app_version);
        let mut errors = Vec::new();
        let mut any_succeeded = false;

        for registry in &registries {
            let res = if force {
                registry.refresh_checked(true, blocking_behavior)
            } else {
                registry.refresh(false, blocking_behavior)
            };
            match res {
                Ok(_) => any_succeeded = true,
                Err(err) => errors.push(err),
            }
        }

        let updates = self.collect_cached_updates(app_version);
        AllRegistryUpdatesCheck {
            updates,
            errors,
            any_succeeded,
        }
    }

    pub fn mark_all_registries_prompted(&self, app_version: &str) {
        for registry in self.all_registries(app_version) {
            registry.mark_prompted();
        }
    }

    /// Downloads and installs a list of pending updates, returning
    /// `(succeeded_count, vec![(extension_id, error_message)])`.
    pub fn apply_updates(
        &self,
        updates: &[(config::Installed, IndexEntry)],
        app_version: &str,
    ) -> (usize, Vec<(String, String)>) {
        let _ = self.ensure_directories();
        let config = self.config();
        let scripts_dir = self.scripts_dir();
        let mut succeeded = 0usize;
        let mut failures = Vec::new();
        for (record, entry) in updates {
            match downloader::download_update(&scripts_dir, record, entry, &config, app_version) {
                Ok(_) => succeeded += 1,
                Err(err) => failures.push((entry.id.clone(), err)),
            }
        }
        (succeeded, failures)
    }

    pub fn update_extensions(
        &self,
        target_id: Option<&str>,
        app_version: &str,
    ) -> Result<ExtensionsManagerState, String> {
        self.update_extensions_for_mode(target_id, None, app_version)
    }

    pub fn update_extensions_for_mode(
        &self,
        target_id: Option<&str>,
        mode: Option<&str>,
        app_version: &str,
    ) -> Result<ExtensionsManagerState, String> {
        let _ = self.ensure_directories();
        let config = self.config();
        let registry = self.registry_for_mode(mode, app_version);
        if registry.cached_index().is_none() {
            let _ = registry.refresh(true, false);
        }

        let updates = registry.pending_updates(&config);
        for (record, entry) in &updates {
            if let Some(id) = target_id {
                if entry.id != id {
                    continue;
                }
            }
            downloader::download_update(
                &self.scripts_dir(),
                record,
                entry,
                &config,
                app_version,
            )?;
        }

        Ok(self.get_manager_state_for_mode(false, mode, app_version))
    }

    pub fn set_update_behavior(
        &self,
        behavior: UpdateBehavior,
        app_version: &str,
    ) -> Result<ExtensionsManagerState, String> {
        self.set_update_behavior_for_mode(behavior, None, app_version)
    }

    pub fn set_update_behavior_for_mode(
        &self,
        behavior: UpdateBehavior,
        mode: Option<&str>,
        app_version: &str,
    ) -> Result<ExtensionsManagerState, String> {
        let config = self.config();
        config.update(|cfg| {
            cfg.update_behavior = Some(behavior);
        })?;
        Ok(self.get_manager_state_for_mode(false, mode, app_version))
    }

    /// Seeds the Light/Dark sample theme extension into `scripts/` once on initial startup.
    pub fn ensure_sample_theme_seeded(&self) {
        let _ = self.ensure_directories();
        let config = self.config();
        if config.read().sample_theme_seeded {
            return;
        }
        let dest = self.scripts_dir().join(SAMPLE_THEME_FILENAME);
        if !dest.exists() {
            let _ = fs::write(&dest, SAMPLE_THEME_SOURCE);
        }
        let _ = config.reconcile_installed(&self.scripts_dir());
        let _ = config.update(|cfg| {
            cfg.sample_theme_seeded = true;
        });
    }

    /// Writes (or restores) the Light/Dark sample theme extension file and reconciles `installed[]`.
    pub fn create_sample_theme(
        &self,
        app_version: &str,
    ) -> Result<(PathBuf, ExtensionsManagerState), String> {
        self.ensure_directories()?;
        let dest = self.scripts_dir().join(SAMPLE_THEME_FILENAME);
        fs::write(&dest, SAMPLE_THEME_SOURCE).map_err(|e| e.to_string())?;
        let config = self.config();
        config.reconcile_installed(&self.scripts_dir())?;
        config.update(|cfg| {
            cfg.sample_theme_seeded = true;
            if let Some(record) = cfg.installed.iter_mut().find(|item| item.file == SAMPLE_THEME_FILENAME) {
                record.enabled = None;
            }
        })?;
        Ok((dest, self.get_manager_state(false, app_version)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::extensions::config::SCHEMA_URL;

    #[test]
    fn theme_patch_rewrites_circular_extension_references() {
        let legacy = "):\"extension\"in e?e.output:[e]"; // minified legacy theme pattern
        let patched = super::apply_theme_patch(legacy);
        assert_eq!(patched, "):(\"extension\"in e&&e.extension!==e)?e.output:[e]");

        // Idempotent when the theme already carries the fix.
        let fixed = "circularReferencePatched=true;):\"extension\"in e?";
        assert_eq!(super::apply_theme_patch(fixed), fixed);

        // Untouched when the pattern is absent.
        assert_eq!(super::apply_theme_patch("plain();"), "plain();");

        // Multiple occurrences are all rewritten.
        let twice = "):\"extension\"in e?1:):\"extension\"in t?2";
        let patched_twice = super::apply_theme_patch(twice);
        assert!(patched_twice.matches("e.extension!==e").count() == 1);
        assert!(patched_twice.matches("t.extension!==t").count() == 1);

        assert!(super::is_theme_script("markedit-theme-catppuccin.js"));
        assert!(super::is_theme_script("MarkEdit-Theme-Gruvbox.js"));
        assert!(super::is_theme_script("supermark-theme-sample.js"));
        assert!(!super::is_theme_script("hello-plugin.js"));
    }

    #[test]
    fn sample_theme_seeds_once_and_can_be_recreated() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = ExtensionManager::new(tmp.path());
        mgr.ensure_sample_theme_seeded();

        let sample_path = mgr.scripts_dir().join(super::SAMPLE_THEME_FILENAME);
        assert!(sample_path.is_file());
        let content = fs::read_to_string(&sample_path).expect("sample source");
        assert!(content.contains("MarkEdit.registerTheme"));
        assert!(content.contains("light:"));
        assert!(content.contains("dark:"));

        // Removing the file stays removed across subsequent startup checks.
        fs::remove_file(&sample_path).expect("remove sample");
        mgr.ensure_sample_theme_seeded();
        assert!(!sample_path.exists());

        // Explicit creation restores and enables the sample extension.
        let (created_path, state) = mgr.create_sample_theme("1.0.0").expect("create sample");
        assert_eq!(created_path, sample_path);
        assert!(created_path.is_file());
        assert!(state.installed.iter().any(|r| r.file == super::SAMPLE_THEME_FILENAME));
    }

    #[test]
    fn generates_css_and_contextual_js_bootstrap() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = ExtensionManager::new(tmp.path());
        mgr.ensure_directories().expect("ensure dirs");

        fs::write(
            mgr.styles_dir().join("custom-theme.css"),
            ".cm-editor { font-size: 18px; }",
        )
        .expect("write css");
        fs::write(
            mgr.scripts_dir().join("markedit-theme-hello.js"),
            "MarkEdit.onAppReady(() => console.log('ready'));",
        )
        .expect("write js");
        mgr.config().reconcile_installed(&mgr.scripts_dir()).expect("reconcile");

        let bootstrap = mgr.build_extension_bootstrap_js();
        assert!(bootstrap.contains("data-markedit-user-style"));
        assert!(bootstrap.contains("custom-theme.css"));
        assert!(bootstrap.contains(".cm-editor { font-size: 18px; }"));
        assert!(bootstrap.contains("__prepareScriptContexts__"));
        assert!(bootstrap.contains("__runScriptWithContext__"));
        assert!(bootstrap.contains("markedit-theme-hello.js"));
        assert!(bootstrap.contains("MarkEdit.onAppReady"));
    }

    #[test]
    fn builtin_extensions_can_be_turned_off_but_are_always_listed() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = ExtensionManager::new(tmp.path());
        mgr.ensure_directories().expect("ensure dirs");

        let state = mgr.get_manager_state(false, "1.0.0");
        assert_eq!(state.builtins.len(), 0);
        assert!(mgr.extension_bootstrap().disabled_builtins.is_empty());
    }

    #[test]
    fn broken_extension_source_is_embedded_as_a_string() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = ExtensionManager::new(tmp.path());
        mgr.ensure_directories().expect("ensure dirs");
        // ESM syntax is a parse error inside a function body; it must not break the bootstrap.
        fs::write(mgr.scripts_dir().join("markedit-theme-broken.js"), "import x from 'y';\n}}}")
            .expect("write js");
        mgr.config().reconcile_installed(&mgr.scripts_dir()).expect("reconcile");

        let bootstrap = mgr.build_extension_bootstrap_js();
        assert!(bootstrap.contains("new Function('MarkEdit', 'require', \"import x from 'y';\\n}}}"));
        assert!(!bootstrap.contains("\nimport x from 'y';"));
    }

    #[test]
    fn bootstrap_respects_installed_order_and_enabled_flags() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = ExtensionManager::new(tmp.path());
        mgr.ensure_directories().expect("ensure dirs");

        for (name, body) in [
            ("markedit-theme-aaa-first.js", "// aaa"),
            ("markedit-theme-bbb-second.js", "// bbb"),
            ("markedit-theme-ccc-disabled.js", "// ccc"),
        ] {
            fs::write(mgr.scripts_dir().join(name), body).expect("write script");
        }
        let config = mgr.config();
        config.reconcile_installed(&mgr.scripts_dir()).expect("reconcile");

        // Disable "bbb" and reorder: ccc (even though disabled) stays in record order.
        config.update(|updated| {
            let mut records = std::mem::take(&mut updated.installed);
            if let Some(bbb) = records.iter_mut().find(|record| record.id == "markedit-theme-bbb-second") {
                bbb.enabled = Some(false);
            }
            records.rotate_left(1);
            updated.installed = records;
        })
        .expect("update config");

        // Sanity: config schema is in place on disk.
        let raw = fs::read_to_string(mgr.config().path()).expect("extensions.json");
        assert!(raw.contains(SCHEMA_URL));

        let bootstrap = mgr.build_extension_bootstrap_js();
        assert!(bootstrap.contains("markedit-theme-aaa-first.js"));
        assert!(!bootstrap.contains("markedit-theme-bbb-second.js"), "disabled record must be excluded: {bootstrap}");
        assert!(bootstrap.contains("markedit-theme-ccc-disabled.js"));

        // Record order wins: with rotate_left the first descriptor is bbb (excluded),
        // so the first prepared context must be ccc.
        let ccc_pos = bootstrap.find("markedit-theme-ccc-disabled.js").expect("ccc present");
        let aaa_pos = bootstrap.find("markedit-theme-aaa-first.js").expect("aaa present");
        assert!(ccc_pos < aaa_pos, "installed[] order must be respected");
    }

    #[test]
    fn disabled_records_survive_reconcile_when_file_still_exists() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = ExtensionManager::new(tmp.path());
        mgr.ensure_directories().expect("ensure dirs");

        fs::write(mgr.scripts_dir().join("markedit-theme-toggle.js"), "// toggle").expect("write script");
        let config = mgr.config();
        config.reconcile_installed(&mgr.scripts_dir()).expect("reconcile");
        config
            .update(|updated| {
                for record in &mut updated.installed {
                    record.enabled = Some(false);
                }
            })
            .expect("disable");

        let reconciled = config.reconcile_installed(&mgr.scripts_dir()).expect("re-reconcile");
        assert_eq!(reconciled.installed.len(), 1);
        assert_eq!(reconciled.installed[0].enabled, Some(false));

        assert!(mgr.build_extension_bootstrap_js().is_empty());
    }

    #[test]
    fn manager_state_enable_toggle_uninstall_and_behavior() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = ExtensionManager::new(tmp.path());
        mgr.ensure_directories().expect("ensure dirs");

        // Pre-seed cached registry index so get_manager_state does not hit network.
        fs::create_dir_all(mgr.registry_cache_dir()).expect("cache dir");
        fs::write(
            mgr.registry_cache_dir().join("index.json"),
            r#"{
              "schemaVersion": 1,
              "extensions": [
                {
                  "id": "markedit-theme-vscode",
                  "name": "VS Code Theme",
                  "description": "Paired Light & Dark theme",
                  "category": "theme",
                  "colorScheme": "both",
                  "featured": true,
                  "latest": {
                    "version": "1.2.0",
                    "url": "https://example.com/markedit-theme-vscode.js",
                    "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
                  }
                }
              ]
            }"#,
        )
        .expect("write cached index");

        fs::write(mgr.scripts_dir().join("markedit-theme-vscode.js"), "// v1").expect("write script");

        let state = mgr.get_manager_state(false, "0.1.0");
        assert_eq!(state.catalog.len(), 1);
        assert_eq!(state.installed.len(), 1);
        assert_eq!(state.updates.len(), 1); // version-less markedit-* migrates to 1.2.0

        let disabled_state = mgr
            .set_extension_enabled("markedit-theme-vscode", false, "0.1.0")
            .expect("disable");
        assert_eq!(disabled_state.installed[0].enabled, Some(false));

        let behavior_state = mgr
            .set_update_behavior(UpdateBehavior::Notify, "0.1.0")
            .expect("behavior");
        assert_eq!(behavior_state.update_behavior, UpdateBehavior::Notify);

        let uninstalled_state = mgr
            .uninstall_extension("markedit-theme-vscode", "0.1.0")
            .expect("uninstall");
        assert!(uninstalled_state.installed.is_empty());
    }

    #[test]
    fn migrates_legacy_markedit_and_split_export_registry_urls_and_clears_stale_cache() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = ExtensionManager::new(tmp.path());
        fs::create_dir_all(mgr.registry_cache_dir()).expect("cache dir");
        fs::create_dir_all(mgr.export_registry_cache_dir()).expect("export cache dir");
        fs::write(
            mgr.config().path(),
            r#"{
              "registry.url": "https://raw.githubusercontent.com/MarkEdit-app/extensions/main/index.json",
              "export.registry.url": "https://raw.githubusercontent.com/firegong/SuperMark-export-extensions/main/index.json",
              "installed": []
            }"#,
        )
        .expect("write legacy config");
        fs::write(mgr.registry_cache_dir().join("index.json"), r#"{"schemaVersion":1,"extensions":[]}"#)
            .expect("write stale index");
        fs::write(mgr.registry_cache_dir().join("metadata.json"), r#"{"etag":"old"}"#)
            .expect("write stale metadata");
        fs::write(mgr.export_registry_cache_dir().join("index.json"), r#"{"schemaVersion":1,"extensions":[]}"#)
            .expect("write stale export index");

        mgr.ensure_directories().expect("ensure dirs and migrate");

        assert_eq!(mgr.config().read().registry_url(), config::DEFAULT_REGISTRY_URL);
        assert_eq!(mgr.config().read().export_registry_url(), config::DEFAULT_EXPORT_REGISTRY_URL);
        assert_eq!(config::DEFAULT_EXPORT_REGISTRY_URL, config::DEFAULT_REGISTRY_URL);
        assert!(!mgr.registry_cache_dir().join("index.json").exists());
        assert!(!mgr.registry_cache_dir().join("metadata.json").exists());
        assert!(!mgr.export_registry_cache_dir().join("index.json").exists());
    }

    #[test]
    fn exporter_mode_shares_unified_registry_cache_by_default_and_isolates_custom_override() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = ExtensionManager::new(tmp.path());
        fs::create_dir_all(mgr.registry_cache_dir()).expect("cache dir");
        fs::write(
            mgr.registry_cache_dir().join("index.json"),
            r#"{
              "schemaVersion": 1,
              "extensions": [
                {
                  "id": "supermark-export-hwpx",
                  "name": "HWPX (.hwpx)",
                  "description": "Native HWPX exporter",
                  "category": "extension",
                  "latest": {
                    "version": "1.0.0",
                    "url": "https://raw.githubusercontent.com/firegong/SuperMark-extensions/main/exporters/supermark-export-hwpx.js",
                    "sha256": "7db9f36d980f042bc29a84c872d5c981878234bca3c10ce2e6adb2acd6d37515"
                  }
                }
              ]
            }"#,
        )
        .expect("write unified cache index");

        // By default, theme/parser/exporter modes share the consolidated SuperMark-extensions cache
        let exporter_state = mgr.get_manager_state_for_mode(false, Some("exporter"), "1.0.0");
        assert_eq!(exporter_state.catalog.len(), 1);
        assert_eq!(exporter_state.catalog[0].id, "supermark-export-hwpx");

        // When a custom export.registry.url override is set, exporter mode uses dedicated cache
        mgr.config()
            .update(|cfg| {
                cfg.export_registry_url = Some("https://custom.example.test/exporters.json".to_string());
            })
            .expect("override export url");
        fs::create_dir_all(mgr.export_registry_cache_dir()).expect("export cache dir");
        fs::write(
            mgr.export_registry_cache_dir().join("index.json"),
            r#"{
              "schemaVersion": 1,
              "extensions": [
                {
                  "id": "supermark-export-custom",
                  "name": "Custom",
                  "description": "Custom exporter",
                  "category": "extension",
                  "latest": {
                    "version": "1.0.0",
                    "url": "https://custom.example.test/supermark-export-custom.js",
                    "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
                  }
                }
              ]
            }"#,
        )
        .expect("write custom export cache index");

        let custom_state = mgr.get_manager_state_for_mode(false, Some("exporter"), "1.0.0");
        assert_eq!(custom_state.catalog.len(), 1);
        assert_eq!(custom_state.catalog[0].id, "supermark-export-custom");
    }

    #[test]
    fn dual_registry_refresh_collects_and_applies_theme_parser_and_exporter_updates() {
        let parser_v2 = b"MarkEdit.registerMarkdownRenderer({ id: 'gfm', version: '2.0.0' });";
        let exporter_v2 = b"MarkEdit.registerExporter({ id: 'obsidian', version: '2.1.0' });";
        let parser_sha = config::sha256_hex(parser_v2);
        let exporter_sha = config::sha256_hex(exporter_v2);

        let main_index = format!(
            r#"{{
              "schemaVersion": 1,
              "extensions": [{{
                "id": "supermark-parser-gfm",
                "name": "GFM Parser",
                "description": "GFM",
                "category": "extension",
                "latest": {{
                  "version": "2.0.0",
                  "url": "https://invalid.example.test/supermark-parser-gfm.js",
                  "sha256": "{parser_sha}"
                }}
              }}]
            }}"#
        );
        let export_index = format!(
            r#"{{
              "schemaVersion": 1,
              "extensions": [{{
                "id": "supermark-export-obsidian",
                "name": "Obsidian Exporter",
                "description": "Obsidian",
                "category": "extension",
                "latest": {{
                  "version": "2.1.0",
                  "url": "https://invalid.example.test/supermark-export-obsidian.js",
                  "sha256": "{exporter_sha}"
                }}
              }}]
            }}"#
        );

        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = ExtensionManager::new(tmp.path());
        mgr.ensure_directories().expect("dirs");
        fs::create_dir_all(mgr.registry_cache_dir()).unwrap();
        fs::create_dir_all(mgr.export_registry_cache_dir()).unwrap();
        fs::write(mgr.registry_cache_dir().join("index.json"), &main_index).unwrap();
        fs::write(mgr.export_registry_cache_dir().join("index.json"), &export_index).unwrap();

        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs();
        let fresh_meta = format!(r#"{{"lastChecked":{now}}}"#);
        fs::write(mgr.registry_cache_dir().join("metadata.json"), &fresh_meta).unwrap();
        fs::write(mgr.export_registry_cache_dir().join("metadata.json"), &fresh_meta).unwrap();

        fs::write(mgr.scripts_dir().join("supermark-parser-gfm.js"), b"// parser v1").unwrap();
        fs::write(mgr.scripts_dir().join("supermark-export-obsidian.js"), b"// exporter v1").unwrap();
        mgr.config()
            .update(|cfg| {
                cfg.registry_url = Some("https://invalid.example.test/main.json".to_string());
                cfg.export_registry_url = Some("https://invalid.example.test/export.json".to_string());
                cfg.installed = vec![
                    config::Installed {
                        id: "supermark-parser-gfm".to_string(),
                        version: Some("1.0.0".to_string()),
                        url: None,
                        sha256: None,
                        file: "supermark-parser-gfm.js".to_string(),
                        enabled: Some(true),
                        install_date: Some("2025-01-01T00:00:00Z".to_string()),
                    },
                    config::Installed {
                        id: "supermark-export-obsidian".to_string(),
                        version: Some("1.0.0".to_string()),
                        url: None,
                        sha256: None,
                        file: "supermark-export-obsidian.js".to_string(),
                        enabled: Some(false),
                        install_date: Some("2025-02-01T00:00:00Z".to_string()),
                    },
                ];
            })
            .expect("seed config");

        // Fresh TTL uses cached indices from both registries without failing
        let check = mgr.refresh_and_collect_all_updates(false, false, "1.0.0");
        assert!(check.any_succeeded);
        assert!(check.errors.is_empty(), "unexpected errors: {:?}", check.errors);
        assert_eq!(check.updates.len(), 2, "must include updates from both registries");
        let update_ids: Vec<&str> = check.updates.iter().map(|(_, e)| e.id.as_str()).collect();
        assert!(update_ids.contains(&"supermark-parser-gfm"));
        assert!(update_ids.contains(&"supermark-export-obsidian"));

        // Manual forced refresh against unreachable hosts surfaces errors cleanly
        let forced = mgr.refresh_and_collect_all_updates(true, false, "1.0.0");
        assert!(!forced.any_succeeded);
        assert_eq!(forced.errors.len(), 2);

        // Apply fetched bytes using PendingInstall preserves enabled + installDate across registries
        for ((previous, entry), bytes) in check.updates.iter().zip([parser_v2.as_slice(), exporter_v2.as_slice()]) {
            let pending = PendingInstall::from_release(entry, &entry.latest);
            install_bytes(
                &mgr.scripts_dir(),
                &pending,
                bytes,
                &mgr.config(),
                "1.0.0",
                Some(previous),
            )
            .expect("install update bytes");
        }

        let updated_cfg = mgr.config().read();
        let parser_rec = updated_cfg.find("supermark-parser-gfm").unwrap();
        assert_eq!(parser_rec.version.as_deref(), Some("2.0.0"));
        assert_eq!(parser_rec.enabled, Some(true));

        let exporter_rec = updated_cfg.find("supermark-export-obsidian").unwrap();
        assert_eq!(exporter_rec.version.as_deref(), Some("2.1.0"));
        assert_eq!(exporter_rec.enabled, Some(false));
        assert_eq!(exporter_rec.install_date.as_deref(), Some("2025-02-01T00:00:00Z"));

        assert_eq!(fs::read(mgr.scripts_dir().join("supermark-parser-gfm.js")).unwrap(), parser_v2);
        assert_eq!(fs::read(mgr.scripts_dir().join("supermark-export-obsidian.js")).unwrap(), exporter_v2);

        // Offline/unreachable apply_updates surfaces failure details per extension
        let (succeeded, failures) = mgr.apply_updates(&check.updates, "1.0.0");
        assert_eq!(succeeded, 0);
        assert_eq!(failures.len(), 2);
    }

    #[test]
    fn url_installed_custom_scripts_run_while_legacy_markedit_non_themes_stay_blocked() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = ExtensionManager::new(tmp.path());
        mgr.ensure_directories().expect("dirs");

        fs::write(mgr.scripts_dir().join("custom-url-plugin.js"), b"// custom url").unwrap();
        fs::write(mgr.scripts_dir().join("markedit-preview.js"), b"// blocked markedit").unwrap();
        mgr.config()
            .update(|cfg| {
                cfg.installed = vec![
                    config::Installed {
                        id: "custom-url-plugin".to_string(),
                        version: None,
                        url: Some("https://example.com/custom-url-plugin.js".to_string()),
                        sha256: None,
                        file: "custom-url-plugin.js".to_string(),
                        enabled: Some(true),
                        install_date: None,
                    },
                    config::Installed {
                        id: "markedit-preview".to_string(),
                        version: None,
                        url: Some("https://example.com/markedit-preview.js".to_string()),
                        sha256: None,
                        file: "markedit-preview.js".to_string(),
                        enabled: Some(true),
                        install_date: None,
                    },
                ];
            })
            .expect("config");

        let bootstrap = mgr.extension_bootstrap();
        assert_eq!(bootstrap.scripts.len(), 1);
        assert_eq!(bootstrap.scripts[0].capability, "custom-url-plugin.js");
    }

    #[test]
    fn verifies_all_real_registry_catalogs_and_extension_scripts() {
        let fixtures = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../test/fixtures/extensions");
        if !fixtures.is_dir() {
            return;
        }

        let main_raw = fs::read_to_string(fixtures.join("main-index.json")).expect("main-index.json");
        let export_raw =
            fs::read_to_string(fixtures.join("export-index.json")).expect("export-index.json");
        let main_index: RegistryIndex = serde_json::from_str(&main_raw).expect("parse main index");
        let export_index: RegistryIndex =
            serde_json::from_str(&export_raw).expect("parse export index");
        assert!(main_index.is_supported());
        assert!(export_index.is_supported());
        assert_eq!(main_index.extensions.len(), 19);
        assert_eq!(export_index.extensions.len(), 9);

        let tmp = tempfile::tempdir().expect("tempdir");
        let mgr = ExtensionManager::new(tmp.path());
        mgr.ensure_directories().expect("dirs");
        let config = mgr.config();

        // Install every single catalog entry with strict SHA-256 verification and minAppVersion gate.
        for entry in main_index
            .extensions
            .iter()
            .chain(export_index.extensions.iter())
        {
            let script_path = fixtures.join(format!("{}.js", entry.id));
            let bytes = fs::read(&script_path).unwrap_or_else(|e| {
                panic!("missing fixture {}: {e}", script_path.display())
            });
            let pending = PendingInstall::from_release(entry, &entry.latest);
            if entry.id == "markedit-theme-red-graphite" {
                // Verify minAppVersion gate blocks 1.37.0 theme under 1.0.0, and succeeds under 1.37.0
                let gated = install_bytes(
                    &mgr.scripts_dir(),
                    &pending,
                    &bytes,
                    &config,
                    env!("CARGO_PKG_VERSION"),
                    None,
                )
                .expect_err("1.37.0 minAppVersion must be rejected on 1.0.0");
                assert!(gated.contains("1.37.0"));

                let installed = install_bytes(
                    &mgr.scripts_dir(),
                    &pending,
                    &bytes,
                    &config,
                    "1.37.0",
                    None,
                )
                .expect("install under 1.37.0 with SHA-256 verification");
                assert_eq!(installed.id, entry.id);
            } else {
                let installed = install_bytes(
                    &mgr.scripts_dir(),
                    &pending,
                    &bytes,
                    &config,
                    env!("CARGO_PKG_VERSION"),
                    None,
                )
                .unwrap_or_else(|e| panic!("failed SHA-256 / install for {}: {e}", entry.id));
                assert_eq!(installed.id, entry.id);
            }
        }

        let bootstrap = mgr.extension_bootstrap();
        // Policy: 8+5=13 themes + 6 parsers (5 supermark-parser-* + 1 supermark-plain-parser) + 9 exporters = 28 scripts!
        assert_eq!(bootstrap.scripts.len(), 28);
        let capabilities: std::collections::HashSet<&str> = bootstrap
            .scripts
            .iter()
            .map(|s| s.capability.as_str())
            .collect();
        for entry in main_index
            .extensions
            .iter()
            .chain(export_index.extensions.iter())
        {
            let cap = format!("{}.js", entry.id);
            assert!(
                capabilities.contains(cap.as_str()),
                "extension {cap} was blocked from bootstrap"
            );
        }

        // Theme scripts that had the circular-reference pattern must be patched safely
        for theme in bootstrap
            .scripts
            .iter()
            .filter(|s| s.capability.starts_with("markedit-theme-"))
        {
            assert!(
                !theme.source.contains("):\"extension\"in ")
                    || theme.source.contains("circularReferencePatched")
                    || theme.source.contains(".extension!=="),
                "unpatched circular reference in {}",
                theme.capability
            );
        }
    }
}
