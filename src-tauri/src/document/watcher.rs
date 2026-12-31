use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// Normalizes a path so that the same file is recognized regardless of
/// Windows UNC prefixes (`\\?\C:\...` vs `C:\...`) or separator differences.
pub fn normalize_path(path: &Path) -> PathBuf {
    let s = path.to_string_lossy();
    let s = s.strip_prefix(r"\\?\").unwrap_or(&s);
    // UNC server paths: \\?\UNC\server\share → \\server\share
    let s = s.strip_prefix("UNC\\").map(|rest| format!(r"\\{rest}")).unwrap_or_else(|| s.to_string());
    // Normalize separators to forward slashes for comparison stability.
    PathBuf::from(s.replace('\\', "/"))
}

/// Image files the preview can show; changes to these refresh the open previews.
pub fn is_preview_image(path: &Path) -> bool {
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    matches!(
        extension.as_str(),
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "bmp" | "avif" | "ico" | "tif" | "tiff"
    )
}

/// Returns true for noisy internal paths that should not trigger a folder-tree refresh.
pub fn is_noisy_workspace_path(path: &Path) -> bool {
    let norm = normalize_path(path).to_string_lossy().into_owned();
    if norm.ends_with("/.DS_Store") || norm == ".DS_Store" {
        return true;
    }
    norm.contains("/.git/objects/")
        || norm.contains("/.git/logs/")
        || norm.contains("/.git/refs/")
        || norm.ends_with("/.git/index.lock")
        || norm.ends_with("/.git/HEAD.lock")
        || norm.contains("/node_modules/")
}

pub struct ExternalFileWatcher {
    watcher: Mutex<Option<RecommendedWatcher>>,
    watched_paths: Arc<Mutex<std::collections::HashSet<PathBuf>>>,
    watched_workspaces: Arc<Mutex<std::collections::HashSet<PathBuf>>>,
    workspace_last_notified: Arc<Mutex<HashMap<PathBuf, Instant>>>,
    /// Paths we recently saved ourselves; the watcher ignores them for ~2s
    /// so our own writes do not trigger a reload prompt.
    ignored: Arc<Mutex<HashMap<PathBuf, Instant>>>,
}

impl ExternalFileWatcher {
    pub fn new<F>(on_modified: F) -> Result<Self, String>
    where
        F: Fn(PathBuf) + Send + Sync + 'static,
    {
        let watched_paths = Arc::new(Mutex::new(std::collections::HashSet::new()));
        let watched_workspaces = Arc::new(Mutex::new(std::collections::HashSet::new()));
        let workspace_last_notified = Arc::new(Mutex::new(HashMap::new()));
        let ignored = Arc::new(Mutex::new(HashMap::new()));
        let ignored_cb = ignored.clone();
        let callback = Arc::new(on_modified);

        let watcher = RecommendedWatcher::new(
            move |res: Result<Event, notify::Error>| {
                if let Ok(event) = res {
                    if event.kind.is_modify() || event.kind.is_create() || event.kind.is_remove() {
                        for path in event.paths {
                            let norm = normalize_path(&path);
                            // First filter: ignore self-saves.
                            {
                                let mut guard = ignored_cb.lock().expect("ignored lock");
                                // Expire old entries.
                                let now = Instant::now();
                                guard.retain(|_, expiry| *expiry > now);
                                if guard.contains_key(&norm) {
                                    continue;
                                }
                            }
                            callback(norm);
                        }
                    }
                }
            },
            Config::default(),
        )
        .map_err(|e| e.to_string())?;

        Ok(Self {
            watcher: Mutex::new(Some(watcher)),
            watched_paths,
            watched_workspaces,
            workspace_last_notified,
            ignored,
        })
    }

    pub fn watch_workspace(&self, folder: impl AsRef<Path>) -> Result<(), String> {
        let folder_path = folder.as_ref();
        if !folder_path.is_dir() {
            return Err(format!("not a directory: {}", folder_path.display()));
        }
        let target = normalize_path(folder_path);
        let mut guard = self.watcher.lock().expect("watcher lock");
        if let Some(watcher) = guard.as_mut() {
            let mut ws = self.watched_workspaces.lock().expect("watched_workspaces lock");
            if !ws.contains(&target) {
                watcher
                    .watch(folder_path, RecursiveMode::Recursive)
                    .map_err(|e| e.to_string())?;
                ws.insert(target);
            }
        }
        Ok(())
    }

    pub fn unwatch_workspace(&self, folder: impl AsRef<Path>) -> Result<(), String> {
        let target = normalize_path(folder.as_ref());
        let mut ws = self.watched_workspaces.lock().expect("watched_workspaces lock");
        if ws.remove(&target) {
            let mut guard = self.watcher.lock().expect("watcher lock");
            if let Some(watcher) = guard.as_mut() {
                let _ = watcher.unwatch(folder.as_ref());
            }
            self.workspace_last_notified
                .lock()
                .expect("workspace_last_notified lock")
                .remove(&target);
        }
        Ok(())
    }

    pub fn is_watching_workspace(&self, folder: impl AsRef<Path>) -> bool {
        let target = normalize_path(folder.as_ref());
        self.watched_workspaces
            .lock()
            .expect("watched_workspaces lock")
            .contains(&target)
    }

    /// Returns the matching workspace root if `event_path` belongs to a watched workspace,
    /// is not a noisy internal file, and the workspace has not been notified in the last 250ms.
    pub fn matching_workspace_for_event(&self, event_path: &Path) -> Option<PathBuf> {
        if is_noisy_workspace_path(event_path) {
            return None;
        }
        let norm_event = normalize_path(event_path);
        let event_str = norm_event.to_string_lossy();
        let matched = {
            let ws = self.watched_workspaces.lock().expect("watched_workspaces lock");
            ws.iter()
                .find(|root| {
                    let root_str = root.to_string_lossy();
                    let root_trimmed = root_str.trim_end_matches('/');
                    event_str == root_trimmed
                        || event_str.starts_with(&format!("{root_trimmed}/"))
                })
                .cloned()
        }?;

        let now = Instant::now();
        let mut last_map = self
            .workspace_last_notified
            .lock()
            .expect("workspace_last_notified lock");
        if let Some(prev) = last_map.get(&matched) {
            if now.duration_since(*prev) < Duration::from_millis(250) {
                return None;
            }
        }
        last_map.insert(matched.clone(), now);
        Some(matched)
    }

    pub fn watch(&self, path: impl AsRef<Path>) -> Result<(), String> {
        let target = normalize_path(path.as_ref());
        let mut guard = self.watcher.lock().expect("watcher lock");
        if let Some(watcher) = guard.as_mut() {
            // Watch the parent directory as well as the file. Atomic saves replace the file
            // (rename), which would leave a watch on the old inode silent; directory events
            // still reach us when that happens.
            if let Some(parent) = path.as_ref().parent() {
                let _ = watcher.watch(parent, RecursiveMode::NonRecursive);
            }
            watcher
                .watch(path.as_ref(), RecursiveMode::NonRecursive)
                .map_err(|e| e.to_string())?;
            self.watched_paths
                .lock()
                .expect("watched_paths lock")
                .insert(target);
        }
        Ok(())
    }

    /// Watch the user settings file and its parent directory so manual edits on disk
    /// (including atomic saves and first-time creation) trigger live reloads.
    pub fn watch_settings_file(&self, path: impl AsRef<Path>) -> Result<(), String> {
        let path = path.as_ref();
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let target = normalize_path(path);
        let mut guard = self.watcher.lock().expect("watcher lock");
        if let Some(watcher) = guard.as_mut() {
            if let Some(parent) = path.parent() {
                watcher
                    .watch(parent, RecursiveMode::NonRecursive)
                    .map_err(|e| e.to_string())?;
            }
            if path.exists() {
                let _ = watcher.watch(path, RecursiveMode::NonRecursive);
            }
            self.watched_paths
                .lock()
                .expect("watched_paths lock")
                .insert(target);
        }
        Ok(())
    }

    pub fn unwatch(&self, path: impl AsRef<Path>) -> Result<(), String> {
        let target = normalize_path(path.as_ref());
        let mut guard = self.watcher.lock().expect("watcher lock");
        if let Some(watcher) = guard.as_mut() {
            let _ = watcher.unwatch(path.as_ref());
            self.watched_paths
                .lock()
                .expect("watched_paths lock")
                .remove(&target);
        }
        Ok(())
    }

    pub fn is_watching(&self, path: impl AsRef<Path>) -> bool {
        let target = normalize_path(path.as_ref());
        self.watched_paths
            .lock()
            .expect("watched_paths lock")
            .contains(&target)
    }

    /// Mark a path as recently saved by us; the watcher ignores it for ~2s.
    pub fn ignore(&self, path: impl AsRef<Path>) {
        let target = normalize_path(path.as_ref());
        let mut guard = self.ignored.lock().expect("ignored lock");
        guard.insert(target, Instant::now() + Duration::from_secs(2));
    }

    /// Check if a path is currently ignored (self-save).
    pub fn is_ignored(&self, path: impl AsRef<Path>) -> bool {
        let target = normalize_path(path.as_ref());
        let mut guard = self.ignored.lock().expect("ignored lock");
        let now = Instant::now();
        guard.retain(|_, expiry| *expiry > now);
        guard.contains_key(&target)
    }
}

#[cfg(test)]
mod tests {
    use super::{is_preview_image, normalize_path, ExternalFileWatcher};
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn watch_settings_file_registers_normalized_target_and_creates_parent() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("time")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("supermark-watch-test-{unique}"));
        let settings_path = dir.join("settings.json");

        let watcher = ExternalFileWatcher::new(|_| {}).expect("watcher");
        watcher
            .watch_settings_file(&settings_path)
            .expect("watch_settings_file");
        assert!(dir.is_dir());
        assert!(watcher.is_watching(&settings_path));

        watcher.ignore(&settings_path);
        assert!(watcher.is_ignored(&settings_path));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn preview_images_are_recognized_case_insensitively() {
        assert!(is_preview_image(std::path::Path::new("/tmp/photo.PNG")));
        assert!(is_preview_image(std::path::Path::new("/tmp/diagram.svg")));
        assert!(!is_preview_image(std::path::Path::new("/tmp/notes.md")));
        assert!(!is_preview_image(std::path::Path::new("/tmp/no-extension")));
    }

    #[test]
    fn workspace_watcher_matches_files_filters_noise_and_throttles() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("time")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("supermark-ws-watch-{unique}"));
        std::fs::create_dir_all(&dir).expect("create dir");

        let watcher = ExternalFileWatcher::new(|_| {}).expect("watcher");
        watcher.watch_workspace(&dir).expect("watch_workspace");
        assert!(watcher.is_watching_workspace(&dir));

        // Noisy internal files are ignored.
        assert!(watcher.matching_workspace_for_event(&dir.join(".DS_Store")).is_none());
        assert!(watcher
            .matching_workspace_for_event(&dir.join(".git/objects/ab/cdef"))
            .is_none());

        // Real workspace file triggers a match, then throttles immediate repeat bursts.
        let note = dir.join("note.md");
        assert!(watcher.matching_workspace_for_event(&note).is_some());
        assert!(watcher.matching_workspace_for_event(&dir.join("other.md")).is_none());

        watcher.unwatch_workspace(&dir).expect("unwatch_workspace");
        assert!(!watcher.is_watching_workspace(&dir));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn normalize_strips_unc_prefix() {
        let p = PathBuf::from(r"\\?\C:\foo\bar.md");
        assert_eq!(normalize_path(&p), PathBuf::from("C:/foo/bar.md"));
    }

    #[test]
    fn normalize_converts_backslashes() {
        let p = PathBuf::from(r"C:\foo\bar\baz.md");
        assert_eq!(normalize_path(&p), PathBuf::from("C:/foo/bar/baz.md"));
    }

    #[test]
    fn normalize_unc_server_path() {
        let p = PathBuf::from(r"\\?\UNC\server\share\file.md");
        assert_eq!(normalize_path(&p), PathBuf::from("//server/share/file.md"));
    }

    #[test]
    fn normalize_leaves_forward_slashes() {
        let p = PathBuf::from("/tmp/foo.md");
        assert_eq!(normalize_path(&p), PathBuf::from("/tmp/foo.md"));
    }
}
