//! Local diagram rendering with installed command-line tools (PlantUML, D2).
//!
//! The preview's diagram plugins call `diagram_render_local`; when a tool is not installed the
//! web side falls back to the diagram server (in "auto" mode). The diagram source is passed on
//! stdin and the SVG read from stdout, so nothing is written to disk and no shell is involved.

use serde::Serialize;
use std::collections::{HashMap, HashSet, VecDeque};
use std::ffi::OsString;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

/// How long a single render may take before the process is killed.
pub const RENDER_TIMEOUT: Duration = Duration::from_secs(30);
const JAVA_CACHE_TTL: Duration = Duration::from_secs(60);
const RENDER_CACHE_MAX_ENTRIES: usize = 128;
const PLANTUML_PIPE_DELIM: &str = "___SUPERMARK_PLANTUML_DELIM_9F3A7C___";

#[derive(Debug, Clone, PartialEq)]
pub enum LocalRenderError {
    /// The tool could not be found or started; callers may try another renderer.
    NotInstalled(String),
    /// The tool ran but failed (usually a syntax error in the diagram).
    Failed(String),
}

impl LocalRenderError {
    /// Error string sent to the web side; the prefix tells unavailable tools from failures.
    pub fn to_bridge_string(&self) -> String {
        match self {
            Self::NotInstalled(message) => format!("not-installed: {message}"),
            Self::Failed(message) => format!("failed: {message}"),
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ToolStatus {
    pub tool: String,
    pub command: String,
    pub resolved_path: Option<String>,
    pub available: bool,
    pub version: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JavaInstallation {
    pub java_home: String,
    pub executable: String,
    pub version: Option<String>,
    pub source: String,
}

#[derive(Debug)]
struct ProcessOutput {
    stdout: Vec<u8>,
    stderr: Vec<u8>,
}

fn java_binary_name() -> &'static str {
    if cfg!(windows) {
        "java.exe"
    } else {
        "java"
    }
}

fn infer_java_home(executable: &Path) -> PathBuf {
    let resolved = fs::canonicalize(executable).unwrap_or_else(|_| executable.to_path_buf());
    if let Some(parent) = resolved.parent() {
        if parent.file_name().and_then(|n| n.to_str()) == Some("bin") {
            if let Some(home) = parent.parent() {
                return home.to_path_buf();
            }
        }
        return parent.to_path_buf();
    }
    resolved
}

/// Resolves a user-supplied JDK folder, macOS `.jdk` bundle, or `java` binary into `(executable, java_home)`.
pub fn resolve_java_path_spec(spec: &Path) -> Option<(PathBuf, PathBuf)> {
    if spec.as_os_str().is_empty() {
        return None;
    }

    if spec.is_file() {
        let home = infer_java_home(spec);
        return Some((spec.to_path_buf(), home));
    }

    let bin_name = java_binary_name();
    let direct_bin = spec.join("bin").join(bin_name);
    if direct_bin.is_file() {
        return Some((direct_bin, spec.to_path_buf()));
    }

    let mac_home = spec.join("Contents").join("Home");
    let mac_bin = mac_home.join("bin").join(bin_name);
    if mac_bin.is_file() {
        return Some((mac_bin, mac_home));
    }

    let same_dir_bin = spec.join(bin_name);
    if same_dir_bin.is_file() {
        let home = spec
            .file_name()
            .and_then(|n| n.to_str())
            .filter(|n| *n == "bin")
            .and_then(|_| spec.parent())
            .unwrap_or(spec)
            .to_path_buf();
        return Some((same_dir_bin, home));
    }

    None
}

fn executable_extensions(prefer_windows_exts: bool) -> &'static [&'static str] {
    if prefer_windows_exts {
        // Prefer real Win32 executables and batch shims over extensionless POSIX shell shims
        // (e.g. Scoop installs both `plantuml` [#!/bin/sh] and `plantuml.cmd` in shims/).
        &[".exe", ".cmd", ".bat", ".com", ""]
    } else {
        &[""]
    }
}

fn is_posix_shebang_script(path: &Path) -> bool {
    let Ok(mut file) = fs::File::open(path) else {
        return false;
    };
    let mut header = [0u8; 2];
    matches!(file.read_exact(&mut header), Ok(()) if header == *b"#!")
}

fn append_extension(base: &Path, ext: &str) -> PathBuf {
    if ext.is_empty() {
        return base.to_path_buf();
    }
    let mut os = base.as_os_str().to_os_string();
    os.push(ext);
    PathBuf::from(os)
}

fn resolve_explicit_executable(candidate: &Path, prefer_windows_exts: bool) -> Option<PathBuf> {
    if prefer_windows_exts && candidate.extension().is_none() {
        for ext in executable_extensions(true) {
            let full = append_extension(candidate, ext);
            if full.is_file() && (!ext.is_empty() || !is_posix_shebang_script(&full)) {
                return Some(full);
            }
        }
        return None;
    }

    if prefer_windows_exts && candidate.extension().is_none() && is_posix_shebang_script(candidate) {
        return None;
    }

    candidate.is_file().then(|| candidate.to_path_buf())
}

fn collect_executables_in_dirs(
    name: &str,
    dirs: &[PathBuf],
    prefer_windows_exts: bool,
    first_only: bool,
) -> Vec<PathBuf> {
    let mut results = Vec::new();
    let candidate = Path::new(name);
    if candidate.components().count() > 1 || candidate.is_absolute() {
        if let Some(resolved) = resolve_explicit_executable(candidate, prefer_windows_exts) {
            results.push(resolved);
        }
        return results;
    }

    let extensions = executable_extensions(prefer_windows_exts);
    for dir in dirs {
        for ext in extensions {
            let full = dir.join(format!("{name}{ext}"));
            if !full.is_file() {
                continue;
            }
            if prefer_windows_exts && ext.is_empty() && is_posix_shebang_script(&full) {
                continue;
            }
            results.push(full);
            if first_only {
                return results;
            }
        }
    }

    results
}

fn path_search_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|path_var| std::env::split_paths(&path_var).collect())
        .unwrap_or_default();

    // GUI apps on macOS start with a minimal PATH; check the usual package-manager locations.
    if cfg!(target_os = "macos") {
        dirs.push(PathBuf::from("/opt/homebrew/bin"));
        dirs.push(PathBuf::from("/usr/local/bin"));
        dirs.push(PathBuf::from("/opt/local/bin"));
    } else if cfg!(windows) {
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            let local_path = PathBuf::from(&local);
            dirs.push(local_path.join("Programs"));
            dirs.push(local_path.join("Microsoft").join("WinGet").join("Links"));
            dirs.push(local_path.join("Pandoc"));
        }
        if let Some(profile) = std::env::var_os("USERPROFILE") {
            dirs.push(PathBuf::from(profile).join("scoop").join("shims"));
        }
        if let Some(pd) = std::env::var_os("ProgramData") {
            dirs.push(PathBuf::from(pd).join("chocolatey").join("bin"));
        }
        for env_var in ["ProgramFiles", "ProgramW6432", "ProgramFiles(x86)"] {
            if let Some(pf) = std::env::var_os(env_var) {
                let pf_path = PathBuf::from(pf);
                dirs.push(pf_path.join("Pandoc"));
                dirs.push(pf_path.join("Graphviz").join("bin"));
                dirs.push(pf_path.join("D2"));
                dirs.push(pf_path.join("PlantUML"));
                dirs.push(pf_path.join("Git").join("cmd"));
            }
        }
    } else {
        dirs.push(PathBuf::from("/usr/local/bin"));
        dirs.push(PathBuf::from("/usr/bin"));
        dirs.push(PathBuf::from("/snap/bin"));
        if let Ok(home) = std::env::var("HOME") {
            dirs.push(PathBuf::from(home).join(".local").join("bin"));
        }
    }

    dirs
}

fn find_plantuml_jar_fallback() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if cfg!(target_os = "macos") {
        candidates.push(PathBuf::from("/opt/homebrew/opt/plantuml/libexec/plantuml.jar"));
        candidates.push(PathBuf::from("/usr/local/opt/plantuml/libexec/plantuml.jar"));
    } else if cfg!(windows) {
        if let Some(profile) = std::env::var_os("USERPROFILE") {
            candidates.push(
                PathBuf::from(profile)
                    .join("scoop")
                    .join("apps")
                    .join("plantuml")
                    .join("current")
                    .join("plantuml.jar"),
            );
        }
        if let Some(pf) = std::env::var_os("ProgramFiles") {
            candidates.push(PathBuf::from(pf).join("PlantUML").join("plantuml.jar"));
        }
    } else {
        candidates.push(PathBuf::from("/usr/share/plantuml/plantuml.jar"));
        candidates.push(PathBuf::from("/usr/local/share/plantuml/plantuml.jar"));
    }
    candidates.into_iter().find(|p| p.is_file())
}

/// Searches standard install locations and PATH for PlantUML (binary or `plantuml.jar`).
pub fn detect_plantuml_command() -> Option<PathBuf> {
    find_executable("plantuml").or_else(find_plantuml_jar_fallback)
}

fn find_all_executables(name: &str) -> Vec<PathBuf> {
    let dirs = path_search_dirs();
    collect_executables_in_dirs(name, &dirs, cfg!(windows), false)
}

/// Splits a command line into words, honouring double and single quotes
/// (`"C:\Program Files\PlantUML\plantuml.jar"`).
pub fn split_command(spec: &str) -> Vec<String> {
    let mut words = Vec::new();
    let mut current = String::new();
    let mut quote: Option<char> = None;
    let mut has_word = false;

    for ch in spec.chars() {
        match (quote, ch) {
            (Some(q), c) if c == q => quote = None,
            (Some(_), c) => current.push(c),
            (None, '"' | '\'') => {
                quote = Some(ch);
                has_word = true;
            }
            (None, c) if c.is_whitespace() => {
                if has_word {
                    words.push(std::mem::take(&mut current));
                    has_word = false;
                }
            }
            (None, c) => {
                current.push(c);
                has_word = true;
            }
        }
    }
    if has_word {
        words.push(current);
    }
    words
}

/// Finds an executable by name on PATH. On Windows prefers `.exe`, `.cmd`, `.bat`, `.com` over
/// extensionless POSIX shims (like Scoop's `plantuml` shell script next to `plantuml.cmd`).
pub fn find_executable(name: &str) -> Option<PathBuf> {
    let dirs = path_search_dirs();
    collect_executables_in_dirs(name, &dirs, cfg!(windows), true).into_iter().next()
}

/// Resolves a configured command (`plantuml`, `C:\tools\plantuml.jar`, `java -jar x.jar`, `d2`)
/// to a program and its leading arguments.
pub fn resolve_command(spec: &str) -> Result<(PathBuf, Vec<String>), LocalRenderError> {
    let (program, args, _) = resolve_command_with_java(spec, "")?;
    Ok((program, args))
}

fn java_env_overrides(java: &JavaInstallation) -> Vec<(String, OsString)> {
    let mut envs = vec![("JAVA_HOME".to_string(), OsString::from(&java.java_home))];
    if let Some(bin_dir) = Path::new(&java.executable).parent() {
        let mut paths = vec![bin_dir.to_path_buf()];
        if let Some(existing) = std::env::var_os("PATH") {
            paths.extend(std::env::split_paths(&existing));
        }
        if let Ok(joined) = std::env::join_paths(paths) {
            envs.push(("PATH".to_string(), joined));
        }
    }
    envs
}

/// Resolves a configured command plus optional `preview.javaHome` OpenJDK setting into
/// `(program, args, env_overrides)`.
pub fn resolve_command_with_java(
    spec: &str,
    java_home: &str,
) -> Result<(PathBuf, Vec<String>, Vec<(String, OsString)>), LocalRenderError> {
    let words = split_command(spec.trim());
    let Some((first, rest)) = words.split_first() else {
        return Err(LocalRenderError::NotInstalled("no command configured".to_string()));
    };

    if first.to_lowercase().ends_with(".jar") {
        if !Path::new(first).is_file() {
            return Err(LocalRenderError::NotInstalled(format!("{first} not found")));
        }
        let java = resolve_java_cached(java_home)?;
        let envs = java_env_overrides(&java);
        let mut args = vec!["-jar".to_string(), first.clone()];
        args.extend(rest.iter().cloned());
        return Ok((PathBuf::from(java.executable), args, envs));
    }

    let first_lower = first.to_ascii_lowercase();
    if first_lower == "java" || first_lower == "java.exe" {
        let java = resolve_java_cached(java_home)?;
        let envs = java_env_overrides(&java);
        return Ok((PathBuf::from(java.executable), rest.to_vec(), envs));
    }

    let program = if let Some(found) = find_executable(first) {
        found
    } else if first.eq_ignore_ascii_case("plantuml") {
        if let Some(jar) = find_plantuml_jar_fallback() {
            let java = resolve_java_cached(java_home)?;
            let envs = java_env_overrides(&java);
            let mut args = vec!["-jar".to_string(), jar.to_string_lossy().into_owned()];
            args.extend(rest.iter().cloned());
            return Ok((PathBuf::from(java.executable), args, envs));
        }
        return Err(LocalRenderError::NotInstalled(format!(
            "'{first}' was not found on PATH"
        )));
    } else {
        return Err(LocalRenderError::NotInstalled(format!(
            "'{first}' was not found on PATH"
        )));
    };

    let is_plantuml_cmd = Path::new(first)
        .file_stem()
        .and_then(|s| s.to_str())
        .is_some_and(|stem| stem.eq_ignore_ascii_case("plantuml"));

    let mut envs = Vec::new();
    if is_plantuml_cmd {
        if !java_home.trim().is_empty() {
            let java = resolve_java_cached(java_home)?;
            envs = java_env_overrides(&java);
        } else if let Some(java) = cached_first_java() {
            envs = java_env_overrides(&java);
        }
    }

    Ok((program, rest.to_vec(), envs))
}

fn push_dir_children(out: &mut Vec<(PathBuf, &'static str)>, parent: &Path, source: &'static str, prefix_filter: Option<&str>) {
    let Ok(entries) = fs::read_dir(parent) else {
        return;
    };
    let mut children: Vec<PathBuf> = entries
        .filter_map(|e| e.ok().map(|entry| entry.path()))
        .filter(|path| match prefix_filter {
            Some(prefix) => path
                .file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|name| name.starts_with(prefix)),
            None => true,
        })
        .collect();
    children.sort();
    children.reverse();
    for child in children {
        out.push((child, source));
    }
}

fn probe_java_executable(executable: &Path) -> Option<String> {
    let output = run_process_with_env(
        executable,
        &["-version".to_string()],
        b"",
        &[],
        Duration::from_secs(5),
    )
    .ok()?;

    let err_line = String::from_utf8_lossy(&output.stderr)
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(|line| line.chars().take(120).collect::<String>());
    err_line.or_else(|| {
        String::from_utf8_lossy(&output.stdout)
            .lines()
            .map(str::trim)
            .find(|line| !line.is_empty())
            .map(|line| line.chars().take(120).collect::<String>())
    })
}

fn collect_java_candidates() -> Vec<(PathBuf, &'static str)> {
    let mut candidates: Vec<(PathBuf, &'static str)> = Vec::new();

    if let Some(env_home) = std::env::var_os("JAVA_HOME") {
        candidates.push((PathBuf::from(env_home), "JAVA_HOME"));
    }

    for exe in find_all_executables("java") {
        candidates.push((exe, "PATH"));
    }

    if cfg!(target_os = "macos") {
        let java_home_helper = Path::new("/usr/libexec/java_home");
        if java_home_helper.is_file() {
            if let Ok(out) = run_process_with_env(java_home_helper, &[], b"", &[], Duration::from_secs(3)) {
                let detected = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !detected.is_empty() {
                    candidates.push((PathBuf::from(detected), "macOS java_home"));
                }
            }
        }
        for brew_opt in ["/opt/homebrew/opt", "/usr/local/opt"] {
            push_dir_children(&mut candidates, Path::new(brew_opt), "Homebrew OpenJDK", Some("openjdk"));
        }
        push_dir_children(
            &mut candidates,
            Path::new("/Library/Java/JavaVirtualMachines"),
            "macOS JVM",
            None,
        );
        if let Ok(home) = std::env::var("HOME") {
            let home_path = Path::new(&home);
            push_dir_children(
                &mut candidates,
                &home_path.join("Library/Java/JavaVirtualMachines"),
                "User JVM",
                None,
            );
        }
    }

    if cfg!(target_os = "linux") {
        push_dir_children(&mut candidates, Path::new("/usr/lib/jvm"), "Linux JVM", None);
        push_dir_children(&mut candidates, Path::new("/usr/local/jvm"), "Linux JVM", None);
    }

    if cfg!(windows) {
        for var in ["ProgramFiles", "ProgramW6432", "LOCALAPPDATA"] {
            if let Some(base) = std::env::var_os(var) {
                let base_path = PathBuf::from(base);
                for vendor in [
                    "Eclipse Adoptium",
                    "Java",
                    "Microsoft",
                    "Amazon Corretto",
                    "Zulu",
                    "BellSoft",
                    "Semeru",
                    "Programs/Eclipse Adoptium",
                ] {
                    push_dir_children(&mut candidates, &base_path.join(vendor), "Windows JDK", None);
                }
            }
        }
        if let Ok(profile) = std::env::var("USERPROFILE") {
            let scoop = PathBuf::from(&profile).join("scoop").join("apps");
            push_dir_children(&mut candidates, &scoop, "Scoop OpenJDK", Some("openjdk"));
            if let Some(current_entries) = fs::read_dir(&scoop).ok() {
                for entry in current_entries.flatten() {
                    if entry.file_name().to_string_lossy().contains("openjdk") {
                        candidates.push((entry.path().join("current"), "Scoop OpenJDK"));
                    }
                }
            }
        }
    }

    if let Ok(home) = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")) {
        let home_path = PathBuf::from(home);
        candidates.push((home_path.join(".sdkman/candidates/java/current"), "SDKMAN"));
        push_dir_children(&mut candidates, &home_path.join(".sdkman/candidates/java"), "SDKMAN", None);
        push_dir_children(&mut candidates, &home_path.join(".jdks"), "User JDKs", None);
        push_dir_children(&mut candidates, &home_path.join(".local/share/mise/installs/java"), "Mise", None);
        push_dir_children(&mut candidates, &home_path.join(".asdf/installs/java"), "ASDF", None);
    }

    candidates
}

fn scan_java_installations(first_only: bool) -> Vec<JavaInstallation> {
    let mut seen: HashSet<PathBuf> = HashSet::new();
    let mut found = Vec::new();
    for (candidate, source) in collect_java_candidates() {
        let Some((exe, _raw_home)) = resolve_java_path_spec(&candidate) else {
            continue;
        };
        let canonical_exe = fs::canonicalize(&exe).unwrap_or_else(|_| exe.clone());
        if !seen.insert(canonical_exe.clone()) {
            continue;
        }
        let Some(version) = probe_java_executable(&canonical_exe) else {
            continue;
        };
        let resolved_home = infer_java_home(&canonical_exe);
        found.push(JavaInstallation {
            java_home: resolved_home.to_string_lossy().into_owned(),
            executable: canonical_exe.to_string_lossy().into_owned(),
            version: Some(version),
            source: source.to_string(),
        });
        if first_only {
            break;
        }
    }
    found
}

/// Discovers runnable OpenJDK / Java installations across JAVA_HOME, PATH, and standard OS locations.
pub fn discover_java_installations() -> Vec<JavaInstallation> {
    scan_java_installations(false)
}

fn cached_first_java() -> Option<JavaInstallation> {
    resolve_java_cached("").ok()
}

fn resolve_java_cached(configured_java_home: &str) -> Result<JavaInstallation, LocalRenderError> {
    static CACHE: OnceLock<Mutex<HashMap<String, (Instant, Result<JavaInstallation, LocalRenderError>)>>> = OnceLock::new();
    let key = configured_java_home.trim().to_string();
    let cache = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(guard) = cache.lock() {
        if let Some((stored_at, result)) = guard.get(&key) {
            if stored_at.elapsed() < JAVA_CACHE_TTL {
                return result.clone();
            }
        }
    }

    let fresh = if key.is_empty() {
        scan_java_installations(true).into_iter().next().ok_or_else(|| {
            LocalRenderError::NotInstalled(
                "OpenJDK / Java was not found (install OpenJDK or set OpenJDK Path in Settings)".to_string(),
            )
        })
    } else {
        resolve_java(&key)
    };

    if let Ok(mut guard) = cache.lock() {
        if guard.len() > 16 {
            guard.clear();
        }
        guard.insert(key, (Instant::now(), fresh.clone()));
    }
    fresh
}

/// Resolves the configured OpenJDK path, or auto-detects the first runnable installation when empty.
pub fn resolve_java(configured_java_home: &str) -> Result<JavaInstallation, LocalRenderError> {
    let trimmed = configured_java_home.trim();
    if !trimmed.is_empty() {
        let (exe, home) = resolve_java_path_spec(Path::new(trimmed)).ok_or_else(|| {
            LocalRenderError::NotInstalled(format!(
                "configured OpenJDK/Java path was not found: {trimmed}"
            ))
        })?;
        let canonical_exe = fs::canonicalize(&exe).unwrap_or(exe);
        let version = probe_java_executable(&canonical_exe).ok_or_else(|| {
            LocalRenderError::NotInstalled(format!(
                "configured OpenJDK/Java executable could not run: {}",
                canonical_exe.display()
            ))
        })?;
        let canonical_home = fs::canonicalize(&home).unwrap_or(home);
        return Ok(JavaInstallation {
            java_home: canonical_home.to_string_lossy().into_owned(),
            executable: canonical_exe.to_string_lossy().into_owned(),
            version: Some(version),
            source: "Configured".to_string(),
        });
    }

    discover_java_installations().into_iter().next().ok_or_else(|| {
        LocalRenderError::NotInstalled(
            "OpenJDK / Java was not found (install OpenJDK or set OpenJDK Path in Settings)".to_string(),
        )
    })
}

/// Reports OpenJDK / Java availability cleanly for Settings diagnostics.
pub fn java_tool_status(configured_java_home: &str) -> ToolStatus {
    match resolve_java(configured_java_home) {
        Ok(inst) => {
            let ver = inst.version.unwrap_or_else(|| "Java".to_string());
            ToolStatus {
                tool: "java".to_string(),
                command: inst.java_home.clone(),
                resolved_path: Some(inst.java_home.clone()),
                available: true,
                version: Some(format!("{ver} — {}", inst.java_home)),
                error: None,
            }
        }
        Err(err) => ToolStatus {
            tool: "java".to_string(),
            command: configured_java_home.trim().to_string(),
            resolved_path: None,
            available: false,
            version: None,
            error: Some(err.to_bridge_string()),
        },
    }
}

/// Runs a program with `input` on stdin and returns stdout, killing it after `timeout`.
pub fn run_with_timeout(
    program: &Path,
    args: &[String],
    input: &[u8],
    timeout: Duration,
) -> Result<Vec<u8>, LocalRenderError> {
    let output = run_process_with_env(program, args, input, &[], timeout)?;
    Ok(output.stdout)
}

fn run_process_with_env(
    program: &Path,
    args: &[String],
    input: &[u8],
    env_overrides: &[(String, OsString)],
    timeout: Duration,
) -> Result<ProcessOutput, LocalRenderError> {
    let mut command = Command::new(program);
    command
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    for (key, value) in env_overrides {
        command.env(key, value);
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW: do not flash a console window for every render.
        command.creation_flags(0x0800_0000);
    }

    let mut child = command
        .spawn()
        .map_err(|e| LocalRenderError::NotInstalled(format!("could not start {}: {e}", program.display())))?;

    // Feed stdin and drain stdout/stderr on threads so a large diagram cannot deadlock the pipes.
    let mut stdin = child.stdin.take();
    let payload = input.to_vec();
    let writer = std::thread::spawn(move || {
        if let Some(pipe) = stdin.as_mut() {
            let _ = pipe.write_all(&payload);
        }
        drop(stdin);
    });
    let mut stdout = child.stdout.take();
    let reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(pipe) = stdout.as_mut() {
            let _ = pipe.read_to_end(&mut buf);
        }
        buf
    });
    let mut stderr = child.stderr.take();
    let err_reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(pipe) = stderr.as_mut() {
            let _ = pipe.read_to_end(&mut buf);
        }
        buf
    });

    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if started.elapsed() > timeout => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(LocalRenderError::Failed(format!(
                    "timed out after {} seconds",
                    timeout.as_secs()
                )));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(15)),
            Err(e) => return Err(LocalRenderError::Failed(e.to_string())),
        }
    };

    let _ = writer.join();
    let output = reader.join().unwrap_or_default();
    let errors = err_reader.join().unwrap_or_default();

    if !status.success() {
        let message = String::from_utf8_lossy(&errors).trim().to_string();
        let message = if message.is_empty() {
            String::from_utf8_lossy(&output).trim().to_string()
        } else {
            message
        };
        return Err(LocalRenderError::Failed(if message.is_empty() {
            format!("exited with {status}")
        } else {
            message.chars().take(600).collect()
        }));
    }
    Ok(ProcessOutput { stdout: output, stderr: errors })
}

/// Extracts the `<svg>…</svg>` document from tool output (tools may print an XML prolog).
fn extract_svg(output: &[u8]) -> Result<String, LocalRenderError> {
    let text = String::from_utf8_lossy(output);
    let start = text.find("<svg");
    let end = text.rfind("</svg>");
    match (start, end) {
        (Some(start), Some(end)) if end > start => Ok(text[start..end + 6].to_string()),
        _ => Err(LocalRenderError::Failed(
            "the tool did not return an SVG image".to_string(),
        )),
    }
}

/// Arguments that make each tool read the diagram from stdin and write SVG (or PNG) to stdout.
pub fn tool_arguments(tool: &str) -> Option<Vec<String>> {
    tool_arguments_for_format(tool, "svg")
}

/// Command-line flags for the requested output format (`"svg"` or `"png"`).
pub fn tool_arguments_for_format(tool: &str, format: &str) -> Option<Vec<String>> {
    let is_png = format.eq_ignore_ascii_case("png");
    match tool {
        "plantuml" => Some(vec![
            if is_png { "-tpng".into() } else { "-tsvg".into() },
            "-pipe".into(),
            "-charset".into(),
            "UTF-8".into(),
        ]),
        "d2" => Some(vec!["-".into(), "-".into()]),
        // Graphviz reads the graph from stdin when no file is given.
        "graphviz" => Some(vec![if is_png { "-Tpng".into() } else { "-Tsvg".into() }]),
        _ => None,
    }
}

fn extract_png_data_url(bytes: &[u8]) -> Result<String, LocalRenderError> {
    const PNG_SIGNATURE: &[u8] = b"\x89PNG\r\n\x1a\n";
    if bytes.starts_with(PNG_SIGNATURE) {
        use base64::Engine as _;
        let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
        return Ok(format!("data:image/png;base64,{encoded}"));
    }
    Err(LocalRenderError::Failed(
        String::from_utf8_lossy(bytes)
            .chars()
            .take(500)
            .collect(),
    ))
}

/// Maps a fenced-code language to the local tool that renders it.
pub fn tool_for_language(lang: &str) -> Option<&'static str> {
    match lang.to_ascii_lowercase().as_str() {
        "plantuml" | "puml" | "uml" => Some("plantuml"),
        "d2" => Some("d2"),
        "dot" | "graphviz" => Some("graphviz"),
        _ => None,
    }
}

/// Renders `source` with the local tool for `lang`, using the configured command for that tool.
pub fn render_local(lang: &str, source: &str, command_for: impl Fn(&str) -> String) -> Result<String, LocalRenderError> {
    render_local_with_java(lang, source, command_for, "")
}

/// Persistent PlantUML JVM worker using `-pipedelimitor` so repeated diagrams render in ~12ms.
struct PlantUmlWorker {
    child: Child,
    stdin: ChildStdin,
    lines_rx: mpsc::Receiver<Option<String>>,
    stderr_lines: Arc<Mutex<Vec<String>>>,
}

#[derive(Default)]
struct PlantUmlWorkerPool {
    workers: HashMap<String, Arc<Mutex<Option<PlantUmlWorker>>>>,
    order: VecDeque<String>,
    unsupported_keys: HashSet<String>,
}

fn prepare_plantuml_pipe_payload(source: &str) -> Option<String> {
    if source.contains(PLANTUML_PIPE_DELIM) {
        return None;
    }
    let trimmed = source.trim();
    if trimmed.is_empty() {
        return None;
    }
    let start_count = trimmed
        .lines()
        .filter(|line| line.trim_start().to_ascii_lowercase().starts_with("@start"))
        .count();
    if start_count == 1 {
        let has_end = trimmed
            .lines()
            .last()
            .is_some_and(|line| line.trim_start().to_ascii_lowercase().starts_with("@end"));
        if !has_end {
            return None;
        }
        Some(format!("{trimmed}\n{PLANTUML_PIPE_DELIM}\n"))
    } else if start_count == 0 {
        Some(format!("@startuml\n{trimmed}\n@enduml\n{PLANTUML_PIPE_DELIM}\n"))
    } else {
        None
    }
}

fn spawn_plantuml_worker(
    program: &Path,
    leading_args: &[String],
    env_overrides: &[(String, OsString)],
) -> Option<PlantUmlWorker> {
    let mut command = Command::new(program);
    command
        .args(leading_args)
        .args([
            "-pipedelimitor",
            PLANTUML_PIPE_DELIM,
            "-tsvg",
            "-pipe",
            "-charset",
            "UTF-8",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    for (k, v) in env_overrides {
        command.env(k, v);
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }

    let mut child = command.spawn().ok()?;
    let stdin = child.stdin.take()?;
    let stdout = child.stdout.take()?;
    let stderr = child.stderr.take()?;

    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        loop {
            let mut line = String::new();
            match reader.read_line(&mut line) {
                Ok(0) | Err(_) => {
                    let _ = tx.send(None);
                    break;
                }
                Ok(_) => {
                    if tx.send(Some(line)).is_err() {
                        break;
                    }
                }
            }
        }
    });

    let stderr_lines = Arc::new(Mutex::new(Vec::<String>::new()));
    let stderr_buf = Arc::clone(&stderr_lines);
    std::thread::spawn(move || {
        let reader = BufReader::new(stderr);
        for line in reader.lines().map_while(Result::ok) {
            if let Ok(mut guard) = stderr_buf.lock() {
                if guard.len() > 64 {
                    guard.drain(..32);
                }
                guard.push(line);
            }
        }
    });

    Some(PlantUmlWorker {
        child,
        stdin,
        lines_rx: rx,
        stderr_lines,
    })
}

fn worker_key(program: &Path, leading_args: &[String], env_overrides: &[(String, OsString)]) -> String {
    let java_home = env_overrides
        .iter()
        .find(|(k, _)| k == "JAVA_HOME")
        .map(|(_, v)| v.to_string_lossy().into_owned())
        .unwrap_or_default();
    format!("{}|{}|{}", program.display(), leading_args.join(" "), java_home)
}

fn render_plantuml_via_worker(
    program: &Path,
    leading_args: &[String],
    env_overrides: &[(String, OsString)],
    source: &str,
) -> Option<Result<String, LocalRenderError>> {
    static POOL: OnceLock<Mutex<PlantUmlWorkerPool>> = OnceLock::new();
    let payload = prepare_plantuml_pipe_payload(source)?;
    let key = worker_key(program, leading_args, env_overrides);

    let pool_mutex = POOL.get_or_init(|| Mutex::new(PlantUmlWorkerPool::default()));
    let worker_slot = {
        let mut pool = pool_mutex.lock().ok()?;
        if pool.unsupported_keys.contains(&key) {
            return None;
        }
        if let Some(existing) = pool.workers.get(&key) {
            Arc::clone(existing)
        } else {
            while pool.order.len() >= 4 {
                if let Some(evict_key) = pool.order.pop_front() {
                    if let Some(evicted) = pool.workers.remove(&evict_key) {
                        if let Ok(mut guard) = evicted.lock() {
                            if let Some(mut old) = guard.take() {
                                let _ = old.child.kill();
                                let _ = old.child.wait();
                            }
                        }
                    }
                }
            }
            let slot = Arc::new(Mutex::new(None));
            pool.order.push_back(key.clone());
            pool.workers.insert(key.clone(), Arc::clone(&slot));
            slot
        }
    };

    let mut slot_guard = worker_slot.lock().ok()?;
    if slot_guard.is_none() {
        *slot_guard = spawn_plantuml_worker(program, leading_args, env_overrides);
    }

    let worker = slot_guard.as_mut()?;
    if let Ok(mut guard) = worker.stderr_lines.lock() {
        guard.clear();
    }

    if worker.stdin.write_all(payload.as_bytes()).is_err() || worker.stdin.flush().is_err() {
        if let Some(mut dead) = slot_guard.take() {
            let _ = dead.child.kill();
            let _ = dead.child.wait();
        }
        return None;
    }

    let started = Instant::now();
    let mut collected = String::new();

    loop {
        let remaining = RENDER_TIMEOUT.saturating_sub(started.elapsed());
        if remaining.is_zero() {
            if let Some(mut timed_out) = slot_guard.take() {
                let _ = timed_out.child.kill();
                let _ = timed_out.child.wait();
            }
            return Some(Err(LocalRenderError::Failed(format!(
                "timed out after {} seconds",
                RENDER_TIMEOUT.as_secs()
            ))));
        }

        match worker.lines_rx.recv_timeout(remaining) {
            Ok(Some(line)) => {
                if let Some(pos) = line.find(PLANTUML_PIPE_DELIM) {
                    collected.push_str(&line[..pos]);
                    break;
                }
                collected.push_str(&line);
            }
            Ok(None) => {
                if let Some(mut ended) = slot_guard.take() {
                    let _ = ended.child.wait();
                }
                if let Ok(mut pool) = pool_mutex.lock() {
                    pool.unsupported_keys.insert(key);
                }
                if let Ok(svg) = extract_svg(collected.as_bytes()) {
                    return Some(Ok(svg));
                }
                return None;
            }
            Err(_) => {
                if let Some(mut timed_out) = slot_guard.take() {
                    let _ = timed_out.child.kill();
                    let _ = timed_out.child.wait();
                }
                return Some(Err(LocalRenderError::Failed(format!(
                    "timed out after {} seconds",
                    RENDER_TIMEOUT.as_secs()
                ))));
            }
        }
    }

    if collected.contains("Syntax Error?") {
        let err_msg = worker
            .stderr_lines
            .lock()
            .ok()
            .map(|lines| lines.join("\n").trim().to_string())
            .filter(|msg| !msg.is_empty())
            .unwrap_or_else(|| "Syntax Error?".to_string());
        return Some(Err(LocalRenderError::Failed(
            err_msg.chars().take(600).collect(),
        )));
    }

    Some(extract_svg(collected.as_bytes()))
}

#[derive(Clone, PartialEq, Eq)]
struct RenderCacheKey {
    tool: String,
    command_spec: String,
    java_home: String,
    output_format: String,
    source: String,
}

fn render_cache_get(key: &RenderCacheKey) -> Option<String> {
    static CACHE: OnceLock<Mutex<VecDeque<(RenderCacheKey, String)>>> = OnceLock::new();
    let cache = CACHE.get_or_init(|| Mutex::new(VecDeque::new()));
    let mut guard = cache.lock().ok()?;
    let idx = guard.iter().position(|(k, _)| k == key)?;
    let entry = guard.remove(idx)?;
    let svg = entry.1.clone();
    guard.push_back(entry);
    Some(svg)
}

fn render_cache_put(key: RenderCacheKey, svg: &str) {
    static CACHE: OnceLock<Mutex<VecDeque<(RenderCacheKey, String)>>> = OnceLock::new();
    let cache = CACHE.get_or_init(|| Mutex::new(VecDeque::new()));
    if let Ok(mut guard) = cache.lock() {
        if let Some(idx) = guard.iter().position(|(k, _)| k == &key) {
            guard.remove(idx);
        }
        while guard.len() >= RENDER_CACHE_MAX_ENTRIES {
            guard.pop_front();
        }
        guard.push_back((key, svg.to_string()));
    }
}

/// Renders `source` with the local tool for `lang`, injecting the configured/discovered OpenJDK.
pub fn render_local_with_java(
    lang: &str,
    source: &str,
    command_for: impl Fn(&str) -> String,
    java_home: &str,
) -> Result<String, LocalRenderError> {
    render_local_with_java_and_format(lang, source, "svg", command_for, java_home)
}

/// Renders `source` with the local tool for `lang` in the requested format (`"svg"` or `"png"`).
pub fn render_local_with_java_and_format(
    lang: &str,
    source: &str,
    format: &str,
    command_for: impl Fn(&str) -> String,
    java_home: &str,
) -> Result<String, LocalRenderError> {
    let tool = tool_for_language(lang)
        .ok_or_else(|| LocalRenderError::NotInstalled(format!("no local renderer for '{lang}'")))?;
    let wants_png = format.eq_ignore_ascii_case("png");
    let native_png = wants_png && matches!(tool, "plantuml" | "graphviz");
    let effective_format = if native_png { "png" } else { "svg" };

    let command_spec = command_for(tool);
    let cache_key = RenderCacheKey {
        tool: tool.to_string(),
        command_spec: command_spec.clone(),
        java_home: java_home.trim().to_string(),
        output_format: effective_format.to_string(),
        source: source.to_string(),
    };
    if let Some(cached) = render_cache_get(&cache_key) {
        return Ok(cached);
    }

    let (program, leading_args, env) = resolve_command_with_java(&command_spec, java_home)?;
    let rendered = if tool == "plantuml" && !native_png {
        if let Some(result) = render_plantuml_via_worker(&program, &leading_args, &env, source) {
            result?
        } else {
            let mut args = leading_args;
            args.extend(tool_arguments_for_format(tool, effective_format).unwrap_or_default());
            let output = run_process_with_env(&program, &args, source.as_bytes(), &env, RENDER_TIMEOUT)?;
            extract_svg(&output.stdout)?
        }
    } else {
        let mut args = leading_args;
        args.extend(tool_arguments_for_format(tool, effective_format).unwrap_or_default());
        let output = run_process_with_env(&program, &args, source.as_bytes(), &env, RENDER_TIMEOUT)?;
        if native_png {
            extract_png_data_url(&output.stdout)?
        } else {
            extract_svg(&output.stdout)?
        }
    };

    render_cache_put(cache_key, &rendered);
    Ok(rendered)
}

/// Reports whether each local tool can be found and which version it is.
pub fn tool_status(tool: &str, command_spec: &str) -> ToolStatus {
    tool_status_with_java(tool, command_spec, "")
}

/// Reports whether a local tool can be found and run using the configured OpenJDK path.
pub fn tool_status_with_java(tool: &str, command_spec: &str, java_home: &str) -> ToolStatus {
    if tool == "java" {
        return java_tool_status(java_home);
    }

    let default_cmd = match tool {
        "graphviz" => "dot",
        other => other,
    };
    let effective_spec = if command_spec.trim().is_empty() {
        default_cmd
    } else {
        command_spec.trim()
    };

    let mut status = ToolStatus {
        tool: tool.to_string(),
        command: effective_spec.to_string(),
        resolved_path: None,
        available: false,
        version: None,
        error: None,
    };

    match resolve_command_with_java(effective_spec, java_home) {
        Ok((program, mut args, env)) => {
            // If `-jar <path>` was resolved (either directly or via plantuml.jar fallback),
            // expose the jar path as resolved_path rather than only the java host binary.
            let detected_target = if args.len() >= 2 && args[0] == "-jar" {
                args[1].clone()
            } else {
                program.to_string_lossy().into_owned()
            };
            args.push(match tool {
                "plantuml" => "-version".into(),
                "graphviz" => "-V".into(),
                _ => "--version".into(),
            });
            match run_process_with_env(&program, &args, b"", &env, Duration::from_secs(20)) {
                Ok(output) => {
                    status.available = true;
                    status.resolved_path = Some(detected_target.clone());
                    if command_spec.trim().is_empty() || command_spec.trim() == default_cmd {
                        status.command = detected_target;
                    }
                    status.version = String::from_utf8_lossy(&output.stdout)
                        .lines()
                        .chain(String::from_utf8_lossy(&output.stderr).lines())
                        .map(str::trim)
                        .find(|line| !line.is_empty())
                        .map(|line| line.chars().take(120).collect());
                }
                Err(err) => status.error = Some(err.to_bridge_string()),
            }
        }
        Err(err) => status.error = Some(err.to_bridge_string()),
    }
    status
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn graphviz_renders_dot_and_graphviz_fences_as_svg_from_stdin() {
        assert_eq!(tool_for_language("dot"), Some("graphviz"));
        assert_eq!(tool_for_language("Graphviz"), Some("graphviz"));
        assert_eq!(tool_arguments("graphviz"), Some(vec!["-Tsvg".to_string()]));
    }

    #[test]
    fn splits_quoted_command_lines() {
        assert_eq!(split_command("plantuml"), vec!["plantuml"]);
        assert_eq!(
            split_command(r#"java -jar "C:\Program Files\PlantUML\plantuml.jar""#),
            vec!["java", "-jar", r"C:\Program Files\PlantUML\plantuml.jar"]
        );
        assert_eq!(split_command("  d2   --layout=elk "), vec!["d2", "--layout=elk"]);
        assert_eq!(split_command("''"), vec![""]);
        assert!(split_command("   ").is_empty());
    }

    #[test]
    fn missing_tools_are_reported_as_not_installed() {
        let err = resolve_command("definitely-not-a-real-diagram-tool-xyz").unwrap_err();
        assert!(matches!(err, LocalRenderError::NotInstalled(_)));
        assert!(err.to_bridge_string().starts_with("not-installed:"));
        assert!(matches!(resolve_command("  "), Err(LocalRenderError::NotInstalled(_))));
        assert!(matches!(resolve_command("/no/such/plantuml.jar"), Err(LocalRenderError::NotInstalled(_))));

        let err = render_local("d2", "a -> b", |_| "definitely-not-a-real-diagram-tool-xyz".to_string()).unwrap_err();
        assert!(matches!(err, LocalRenderError::NotInstalled(_)));
        assert!(matches!(render_local("python", "x", |_| "d2".to_string()), Err(LocalRenderError::NotInstalled(_))));
    }

    #[test]
    fn extracts_svg_from_tool_output() {
        let svg = extract_svg(b"<?xml version=\"1.0\"?>\n<svg a=\"1\"><g/></svg>\n").expect("svg");
        assert_eq!(svg, "<svg a=\"1\"><g/></svg>");
        assert!(extract_svg(b"error: bad diagram").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn runs_processes_with_stdin_and_timeout() {
        let cat = find_executable("cat").expect("cat");
        let output = run_with_timeout(&cat, &[], "<svg>한글</svg>".as_bytes(), Duration::from_secs(5)).expect("cat");
        assert_eq!(String::from_utf8(output).unwrap(), "<svg>한글</svg>");

        let sh = find_executable("sh").expect("sh");
        let failed = run_with_timeout(&sh, &["-c".into(), "echo bad >&2; exit 3".into()], b"", Duration::from_secs(5)).unwrap_err();
        assert_eq!(failed, LocalRenderError::Failed("bad".to_string()));

        let slow = run_with_timeout(&sh, &["-c".into(), "sleep 5".into()], b"", Duration::from_millis(200)).unwrap_err();
        assert!(matches!(slow, LocalRenderError::Failed(message) if message.contains("timed out")));
    }

    /// Exercises the real tools when they are installed (skipped otherwise).
    #[test]
    fn renders_with_installed_tools_when_available() {
        if find_executable("d2").is_some() {
            let svg = render_local("d2", "a -> b", |_| "d2".to_string()).expect("d2 render");
            assert!(svg.starts_with("<svg"));
        }
        if find_executable("plantuml").is_some() {
            let svg = render_local("plantuml", "@startuml\nA -> B: 안녕\n@enduml\n", |_| "plantuml".to_string())
                .expect("plantuml render");
            assert!(svg.starts_with("<svg") && svg.contains("안녕"));
        }
    }

    #[test]
    fn resolves_java_home_bundles_and_rejects_missing_configured_path() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let bin_name = java_binary_name();

        let mac_bundle = tmp.path().join("temurin-21.jdk");
        let mac_bin_dir = mac_bundle.join("Contents").join("Home").join("bin");
        fs::create_dir_all(&mac_bin_dir).expect("mkdir");
        fs::write(mac_bin_dir.join(bin_name), b"").expect("touch");

        let (exe, home) = resolve_java_path_spec(&mac_bundle).expect("bundle resolved");
        assert_eq!(exe, mac_bin_dir.join(bin_name));
        assert_eq!(home, mac_bundle.join("Contents").join("Home"));

        let err = resolve_java("/nonexistent/openjdk-home-xyz").unwrap_err();
        assert!(matches!(err, LocalRenderError::NotInstalled(_)));

        let status = java_tool_status("/nonexistent/openjdk-home-xyz");
        assert!(!status.available);
        assert!(status.error.unwrap_or_default().contains("not-installed:"));

        let jar_path = tmp.path().join("plantuml.jar");
        fs::write(&jar_path, b"").expect("touch jar");
        let jar_err = resolve_command_with_java(
            &format!("\"{}\"", jar_path.display()),
            "/nonexistent/openjdk-home-xyz",
        )
        .unwrap_err();
        assert!(matches!(jar_err, LocalRenderError::NotInstalled(_)));
    }

    #[cfg(unix)]
    #[test]
    fn configured_java_home_runs_plantuml_with_java_home_env() {
        use std::os::unix::fs::PermissionsExt;

        let tmp = tempfile::tempdir().expect("tempdir");
        let jdk_home = tmp.path().join("openjdk-21");
        let jdk_bin = jdk_home.join("bin");
        fs::create_dir_all(&jdk_bin).expect("mkdir");
        let fake_java = jdk_bin.join("java");
        fs::write(
            &fake_java,
            "#!/bin/sh\nif [ \"$1\" = \"-version\" ]; then echo 'openjdk version \"21.0.5\"' >&2; exit 0; fi\necho \"<svg>$JAVA_HOME</svg>\"\n",
        )
        .expect("write java");
        fs::set_permissions(&fake_java, fs::Permissions::from_mode(0o755)).expect("chmod java");

        let jar_path = tmp.path().join("plantuml.jar");
        fs::write(&jar_path, b"dummy").expect("write jar");

        let java_arg = jdk_home.to_string_lossy().to_string();
        let jar_cmd = format!("\"{}\"", jar_path.display());
        let svg = render_local_with_java("plantuml", "@startuml\n@enduml\n", |_| jar_cmd.clone(), &java_arg)
            .expect("render with configured java");
        assert!(svg.contains(&fs::canonicalize(&jdk_home).unwrap().to_string_lossy().to_string()));

        let status = java_tool_status(&java_arg);
        assert!(status.available);
        assert!(status.version.unwrap_or_default().contains("openjdk version \"21.0.5\""));
    }

    #[test]
    fn windows_resolution_prefers_cmd_over_scoop_posix_shim() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let shims_dir = tmp.path().join("shims");
        fs::create_dir_all(&shims_dir).expect("mkdir");

        let posix_shim = shims_dir.join("plantuml");
        let cmd_shim = shims_dir.join("plantuml.cmd");
        fs::write(&posix_shim, b"#!/bin/sh\njava -jar plantuml.jar \"$@\"\n").expect("write shim");
        fs::write(&cmd_shim, b"@java -jar plantuml.jar %*\r\n").expect("write cmd");

        let dirs = vec![shims_dir.clone()];
        assert_eq!(
            collect_executables_in_dirs("plantuml", &dirs, true, true),
            vec![cmd_shim.clone()]
        );
        // Explicit path without extension also resolves to `.cmd` on Windows.
        assert_eq!(
            collect_executables_in_dirs(&posix_shim.to_string_lossy(), &dirs, true, true),
            vec![cmd_shim]
        );
        // Unix keeps using the extensionless executable.
        assert_eq!(
            collect_executables_in_dirs("plantuml", &dirs, false, true),
            vec![posix_shim]
        );
    }

    #[test]
    fn windows_resolution_skips_shebang_script_when_no_cmd_exists() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let shims_dir = tmp.path().join("shims");
        let fallback_dir = tmp.path().join("bin");
        fs::create_dir_all(&shims_dir).expect("mkdir shims");
        fs::create_dir_all(&fallback_dir).expect("mkdir bin");

        fs::write(shims_dir.join("plantuml"), b"#!/bin/sh\necho hi\n").expect("write shim");
        let exe = fallback_dir.join("plantuml.exe");
        fs::write(&exe, b"MZ").expect("write exe");

        assert_eq!(
            collect_executables_in_dirs("plantuml", &[shims_dir, fallback_dir], true, true),
            vec![exe]
        );
    }

    #[test]
    fn prepares_plantuml_pipe_payloads_and_rejects_multi_diagram_or_delim_collisions() {
        let single = prepare_plantuml_pipe_payload("@startuml\nA -> B\n@enduml\n").expect("single");
        assert!(single.ends_with(&format!("{PLANTUML_PIPE_DELIM}\n")));

        let bare = prepare_plantuml_pipe_payload("A -> B").expect("bare");
        assert!(bare.starts_with("@startuml\nA -> B\n@enduml\n"));

        assert!(prepare_plantuml_pipe_payload("@startuml\nA->B\n@enduml\n@startuml\nC->D\n@enduml").is_none());
        assert!(prepare_plantuml_pipe_payload(PLANTUML_PIPE_DELIM).is_none());
        assert!(prepare_plantuml_pipe_payload("   ").is_none());
    }

    #[cfg(unix)]
    #[test]
    fn persistent_plantuml_worker_reuses_one_process_and_caches_results() {
        use std::os::unix::fs::PermissionsExt;

        let tmp = tempfile::tempdir().expect("tempdir");
        let counter_file = tmp.path().join("spawns.txt");
        let fake_plantuml = tmp.path().join("plantuml");
        fs::write(
            &fake_plantuml,
            format!(
                "#!/bin/sh\necho x >> \"{}\"\nwhile IFS= read -r line; do\n  case \"$line\" in\n    *\"{}\"*) echo \"<svg>ok</svg>{}\" ;;\n  esac\ndone\n",
                counter_file.display(),
                PLANTUML_PIPE_DELIM,
                PLANTUML_PIPE_DELIM
            ),
        )
        .expect("write script");
        fs::set_permissions(&fake_plantuml, fs::Permissions::from_mode(0o755)).expect("chmod");
        let cmd = fake_plantuml.to_string_lossy().to_string();

        let svg1 = render_local_with_java("plantuml", "@startuml\nA -> B\n@enduml", |_| cmd.clone(), "")
            .expect("first render");
        let svg2 = render_local_with_java("plantuml", "@startuml\nC -> D\n@enduml", |_| cmd.clone(), "")
            .expect("second render");
        let svg2_cached = render_local_with_java("plantuml", "@startuml\nC -> D\n@enduml", |_| cmd.clone(), "")
            .expect("cached render");

        assert_eq!(svg1, "<svg>ok</svg>");
        assert_eq!(svg2, "<svg>ok</svg>");
        assert_eq!(svg2_cached, "<svg>ok</svg>");
        let spawns = fs::read_to_string(&counter_file).expect("read spawns").lines().count();
        assert_eq!(spawns, 1, "expected 1 persistent process spawn, got {spawns}");
    }

    #[test]
    fn tool_arguments_support_png_for_plantuml_and_graphviz() {
        assert_eq!(
            tool_arguments_for_format("plantuml", "png"),
            Some(vec!["-tpng".into(), "-pipe".into(), "-charset".into(), "UTF-8".into()])
        );
        assert_eq!(
            tool_arguments_for_format("graphviz", "png"),
            Some(vec!["-Tpng".into()])
        );
        let err = extract_png_data_url(b"not-a-png").expect_err("invalid png");
        assert!(matches!(err, LocalRenderError::Failed(_)));
        let valid = extract_png_data_url(b"\x89PNG\r\n\x1a\npayload").expect("valid png");
        assert!(valid.starts_with("data:image/png;base64,"));
    }
}
