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

pub struct ExternalFileWatcher {
    watcher: Mutex<Option<RecommendedWatcher>>,
    watched_paths: Arc<Mutex<std::collections::HashSet<PathBuf>>>,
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
            ignored,
        })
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
