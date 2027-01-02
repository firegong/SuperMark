//! Small diagnostic log: `<config dir>/MarkEdit/logs/markedit.log` (on Windows
//! `%APPDATA%\MarkEdit\logs\markedit.log`). Records startup arguments, document loads and
//! failures so problems like "the file opens but shows nothing" can be traced on the user's
//! machine. Kept under ~1 MB by rotating to `markedit.log.1`.

use serde::Serialize;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::OnceLock;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

const MAX_LOG_BYTES: u64 = 1024 * 1024;

static PROCESS_START: OnceLock<Instant> = OnceLock::new();
static SETUP_COMPLETE_US: AtomicU64 = AtomicU64::new(0);
static WINDOW_DID_LOAD_US: AtomicU64 = AtomicU64::new(0);
static LAST_NATIVE_RENDER_US: AtomicU64 = AtomicU64::new(0);
static LAST_NATIVE_RENDER_BYTES: AtomicU64 = AtomicU64::new(0);
static TOTAL_NATIVE_RENDERS: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PerfSnapshot {
    pub setup_ms: f64,
    pub window_did_load_ms: f64,
    pub last_native_render_ms: f64,
    pub last_native_render_bytes: u64,
    pub total_native_renders: u64,
}

pub fn record_startup_start() {
    let _ = PROCESS_START.set(Instant::now());
}

fn elapsed_us_since_start() -> u64 {
    PROCESS_START
        .get()
        .map(|t| t.elapsed().as_micros() as u64)
        .unwrap_or(0)
}

pub fn record_setup_complete() {
    let _ = SETUP_COMPLETE_US.compare_exchange(
        0,
        elapsed_us_since_start().max(1),
        Ordering::Relaxed,
        Ordering::Relaxed,
    );
}

pub fn record_window_did_load() {
    let _ = WINDOW_DID_LOAD_US.compare_exchange(
        0,
        elapsed_us_since_start().max(1),
        Ordering::Relaxed,
        Ordering::Relaxed,
    );
}

pub fn record_native_markdown_render(bytes: usize, elapsed_ms: f64) {
    let us = (elapsed_ms * 1000.0).round().max(1.0) as u64;
    LAST_NATIVE_RENDER_US.store(us, Ordering::Relaxed);
    LAST_NATIVE_RENDER_BYTES.store(bytes as u64, Ordering::Relaxed);
    TOTAL_NATIVE_RENDERS.fetch_add(1, Ordering::Relaxed);
}

pub fn perf_snapshot() -> PerfSnapshot {
    PerfSnapshot {
        setup_ms: SETUP_COMPLETE_US.load(Ordering::Relaxed) as f64 / 1000.0,
        window_did_load_ms: WINDOW_DID_LOAD_US.load(Ordering::Relaxed) as f64 / 1000.0,
        last_native_render_ms: LAST_NATIVE_RENDER_US.load(Ordering::Relaxed) as f64 / 1000.0,
        last_native_render_bytes: LAST_NATIVE_RENDER_BYTES.load(Ordering::Relaxed),
        total_native_renders: TOTAL_NATIVE_RENDERS.load(Ordering::Relaxed),
    }
}

pub fn log_dir() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("SuperMark-Edit")
        .join("logs")
}

pub fn log_file() -> PathBuf {
    log_dir().join("supermark-edit.log")
}

/// Appends a timestamped line. Never fails the caller.
pub fn log(message: &str) {
    // Unit tests exercise these code paths; keep them out of the user's real log.
    if cfg!(test) {
        return;
    }
    let _ = write_line(message);
    if cfg!(debug_assertions) {
        eprintln!("[SuperMark-Edit] {message}");
    }
}

fn write_line(message: &str) -> std::io::Result<()> {
    let dir = log_dir();
    fs::create_dir_all(&dir)?;
    let path = log_file();

    if fs::metadata(&path).map(|m| m.len() > MAX_LOG_BYTES).unwrap_or(false) {
        let _ = fs::rename(&path, dir.join("markedit.log.1"));
    }

    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let mut file = OpenOptions::new().create(true).append(true).open(path)?;
    writeln!(file, "[{secs}] {message}")
}
