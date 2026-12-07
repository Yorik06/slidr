//! Video export through ffmpeg: locating it, probing media, and running encode steps with progress
//! and cancellation.
//!
//! The webview only ever passes ffmpeg *arguments*. The program that runs is the ffmpeg found or
//! chosen here and verified with `-version`, so page code cannot launch arbitrary programs.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegInfo {
    pub path: String,
    pub version: String,
    /// H.264 encoder to use: libx264 when available, else a hardware/system encoder.
    pub encoder: String,
}

#[derive(Default)]
pub struct ExportState {
    ffmpeg: Mutex<Option<FfmpegInfo>>,
    jobs: Mutex<HashMap<String, Arc<Mutex<Child>>>>,
}

#[cfg(windows)]
const EXE: &str = "ffmpeg.exe";
#[cfg(not(windows))]
const EXE: &str = "ffmpeg";

#[cfg(windows)]
fn no_window(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
}
#[cfg(not(windows))]
fn no_window(_cmd: &mut Command) {}

fn command(program: &Path) -> Command {
    let mut c = Command::new(program);
    no_window(&mut c);
    c
}

/// Places to look for ffmpeg, in order: user setting, SLIDR_FFMPEG, next to the app (bundled),
/// PATH, then common install locations (GUI apps on macOS don't inherit the shell's PATH).
pub fn candidates(custom: Option<&str>, env_override: Option<String>, exe_dir: Option<PathBuf>, path_var: Option<String>) -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Some(c) = custom.filter(|c| !c.trim().is_empty()) {
        out.push(PathBuf::from(c));
    }
    if let Some(e) = env_override.filter(|e| !e.trim().is_empty()) {
        out.push(PathBuf::from(e));
    }
    if let Some(dir) = exe_dir {
        out.push(dir.join(EXE));
        out.push(dir.join("../Resources").join(EXE));
    }
    if let Some(p) = path_var {
        out.extend(std::env::split_paths(&p).map(|d| d.join(EXE)));
    }
    for d in [
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/usr/bin",
        "/snap/bin",
        "C:\\ffmpeg\\bin",
        "C:\\Program Files\\ffmpeg\\bin",
        "C:\\ProgramData\\chocolatey\\bin",
    ] {
        out.push(Path::new(d).join(EXE));
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        out.push(Path::new(&local).join("Microsoft\\WinGet\\Links").join(EXE));
    }
    let mut seen = std::collections::HashSet::new();
    out.retain(|p| seen.insert(p.clone()));
    out
}

pub fn parse_version(stdout: &str) -> Option<String> {
    let first = stdout.lines().next()?;
    let rest = first.strip_prefix("ffmpeg version ")?;
    Some(rest.split_whitespace().next().unwrap_or("").to_string())
}

pub fn pick_encoder(encoders: &str) -> String {
    let has = |name: &str| encoders.lines().any(|l| l.split_whitespace().nth(1) == Some(name));
    for e in ["libx264", "h264_videotoolbox", "h264_mf", "h264_nvenc", "h264_qsv", "h264_vaapi"] {
        if has(e) {
            return e.to_string();
        }
    }
    "mpeg4".to_string()
}

fn verify(path: &Path) -> Option<FfmpegInfo> {
    if !path.is_file() {
        return None;
    }
    let out = command(path).arg("-hide_banner").arg("-version").stdin(Stdio::null()).output().ok()?;
    let version = parse_version(&String::from_utf8_lossy(&out.stdout))?;
    let enc = command(path).args(["-hide_banner", "-encoders"]).stdin(Stdio::null()).output().ok()?;
    Some(FfmpegInfo {
        path: path.to_string_lossy().into_owned(),
        version,
        encoder: pick_encoder(&String::from_utf8_lossy(&enc.stdout)),
    })
}

#[tauri::command]
pub async fn find_ffmpeg(state: State<'_, ExportState>, custom: Option<String>) -> Result<Option<FfmpegInfo>, String> {
    let exe_dir = std::env::current_exe().ok().and_then(|p| p.parent().map(Path::to_path_buf));
    let list = candidates(custom.as_deref(), std::env::var("SLIDR_FFMPEG").ok(), exe_dir, std::env::var("PATH").ok());
    let found = tauri::async_runtime::spawn_blocking(move || list.iter().find_map(|p| verify(p)))
        .await
        .map_err(|e| e.to_string())?;
    *state.ffmpeg.lock().map_err(|e| e.to_string())? = found.clone();
    Ok(found)
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Probe {
    pub duration_ms: Option<u64>,
    pub has_audio: bool,
}

/// Read duration and audio presence from `ffmpeg -i` output (no ffprobe needed).
pub fn parse_probe(stderr: &str) -> Probe {
    let duration_ms = stderr.lines().find_map(|l| {
        let t = l.trim().strip_prefix("Duration: ")?;
        let hms = t.split(',').next()?;
        let mut parts = hms.split(':');
        let h: f64 = parts.next()?.parse().ok()?;
        let m: f64 = parts.next()?.parse().ok()?;
        let s: f64 = parts.next()?.parse().ok()?;
        Some(((h * 3600.0 + m * 60.0 + s) * 1000.0).round() as u64)
    });
    let has_audio = stderr.lines().any(|l| l.trim_start().starts_with("Stream #") && l.contains(": Audio:"));
    Probe { duration_ms, has_audio }
}

fn current(state: &State<'_, ExportState>) -> Result<FfmpegInfo, String> {
    state
        .ffmpeg
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or_else(|| "ffmpeg was not found. Install it or choose it in the export window.".into())
}

#[tauri::command]
pub async fn probe_media(state: State<'_, ExportState>, path: String) -> Result<Probe, String> {
    let ff = current(&state)?;
    tauri::async_runtime::spawn_blocking(move || {
        let out = command(Path::new(&ff.path))
            .args(["-hide_banner", "-i", &path])
            .stdin(Stdio::null())
            .output()
            .map_err(|e| format!("Cannot run ffmpeg: {e}"))?;
        Ok(parse_probe(&String::from_utf8_lossy(&out.stderr)))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProgressEvent {
    job: String,
    out_ms: u64,
}

/// `out_time_us=1234567` / `out_time_ms=…` lines from `-progress` (both are microseconds).
pub fn parse_progress(line: &str) -> Option<u64> {
    let v = line.strip_prefix("out_time_us=").or_else(|| line.strip_prefix("out_time_ms="))?;
    v.trim().parse::<i64>().ok().filter(|n| *n >= 0).map(|us| us as u64 / 1000)
}

/// Run one ffmpeg step. Emits `export:progress` events; fails with the tail of ffmpeg's log.
#[tauri::command]
pub async fn run_ffmpeg(app: AppHandle, state: State<'_, ExportState>, job: String, args: Vec<String>) -> Result<(), String> {
    let ff = current(&state)?;
    let mut child = command(Path::new(&ff.path))
        .args(["-hide_banner", "-nostdin", "-nostats", "-progress", "pipe:1", "-loglevel", "error"])
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Cannot start ffmpeg: {e}"))?;
    let stdout = child.stdout.take().ok_or("no stdout")?;
    let mut stderr = child.stderr.take().ok_or("no stderr")?;
    let child = Arc::new(Mutex::new(child));
    state.jobs.lock().map_err(|e| e.to_string())?.insert(job.clone(), child.clone());

    let app2 = app.clone();
    let job2 = job.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let err_thread = std::thread::spawn(move || {
            let mut s = String::new();
            let _ = stderr.read_to_string(&mut s);
            s
        });
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Some(ms) = parse_progress(&line) {
                let _ = app2.emit("export:progress", ProgressEvent { job: job2.clone(), out_ms: ms });
            }
        }
        let status = child.lock().map_err(|e| e.to_string())?.wait().map_err(|e| e.to_string())?;
        let log = err_thread.join().unwrap_or_default();
        if status.success() {
            Ok(())
        } else {
            let tail: Vec<&str> = log.lines().rev().take(12).collect();
            let tail: Vec<&str> = tail.into_iter().rev().collect();
            Err(if tail.is_empty() { format!("ffmpeg stopped ({status})") } else { tail.join("\n") })
        }
    })
    .await
    .map_err(|e| e.to_string())?;
    if let Ok(mut jobs) = app.state::<ExportState>().jobs.lock() {
        jobs.remove(&job);
    }
    result
}

#[tauri::command]
pub fn cancel_ffmpeg(state: State<'_, ExportState>, job: String) {
    if let Some(child) = state.jobs.lock().ok().and_then(|mut j| j.remove(&job)) {
        if let Ok(mut c) = child.lock() {
            let _ = c.kill();
        }
    }
}

/// A fresh folder for intermediate files.
#[tauri::command]
pub fn export_temp_dir() -> Result<String, String> {
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let dir = std::env::temp_dir().join(format!("slidr-export-{}-{stamp}", std::process::id()));
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.to_string_lossy().into_owned())
}

/// Delete a folder made by `export_temp_dir` (refuses anything else).
#[tauri::command]
pub fn remove_temp_dir(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    let inside_temp = p.starts_with(std::env::temp_dir());
    let ours = p.file_name().map(|n| n.to_string_lossy().starts_with("slidr-export-")).unwrap_or(false);
    if !(inside_temp && ours) {
        return Err("Refusing to delete that folder".into());
    }
    std::fs::remove_dir_all(&p).or_else(|e| if e.kind() == std::io::ErrorKind::NotFound { Ok(()) } else { Err(e.to_string()) })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_version_and_encoder() {
        assert_eq!(parse_version("ffmpeg version 9.0.2 Copyright (c) 2000-2026\nbuilt with"), Some("9.0.2".into()));
        assert_eq!(parse_version("ffmpeg version n7.1-3-gabc Copyright"), Some("n7.1-3-gabc".into()));
        assert_eq!(parse_version("bash: not ffmpeg"), None);
        let enc = " V....D libx264rgb  libx264 RGB\n V....D h264_videotoolbox  VideoToolbox\n";
        assert_eq!(pick_encoder(enc), "h264_videotoolbox");
        assert_eq!(pick_encoder(" V....D libx264  x\n V....D h264_videotoolbox  y"), "libx264");
        assert_eq!(pick_encoder(""), "mpeg4");
    }

    #[test]
    fn parses_probe_output() {
        let s = "Input #0, mov,mp4\n  Duration: 00:01:03.50, start: 0.000000, bitrate: 339 kb/s\n  Stream #0:0[0x1](und): Video: h264\n  Stream #0:1[0x2](und): Audio: aac (LC), 44100 Hz\n";
        assert_eq!(parse_probe(s), Probe { duration_ms: Some(63_500), has_audio: true });
        let img = "  Duration: N/A, bitrate: N/A\n  Stream #0:0: Video: png, rgba";
        assert_eq!(parse_probe(img), Probe { duration_ms: None, has_audio: false });
    }

    #[test]
    fn parses_progress_lines() {
        assert_eq!(parse_progress("out_time_us=2500000"), Some(2500));
        assert_eq!(parse_progress("out_time_ms=1000000"), Some(1000));
        assert_eq!(parse_progress("out_time_us=-9223372036854775807"), None);
        assert_eq!(parse_progress("frame=12"), None);
    }

    #[test]
    fn candidate_order() {
        let c = candidates(Some("/custom/ffmpeg"), Some("/env/ffmpeg".into()), Some(PathBuf::from("/app")), Some("/opt/homebrew/bin".into()));
        assert_eq!(c[0], PathBuf::from("/custom/ffmpeg"));
        assert_eq!(c[1], PathBuf::from("/env/ffmpeg"));
        assert_eq!(c[2], PathBuf::from("/app").join(EXE));
        assert_eq!(c.iter().filter(|p| **p == Path::new("/opt/homebrew/bin").join(EXE)).count(), 1, "deduplicated");
    }

    #[test]
    fn refuses_to_delete_other_folders() {
        assert!(remove_temp_dir("/Users".into()).is_err());
        let d = export_temp_dir().unwrap();
        std::fs::write(Path::new(&d).join("x"), b"1").unwrap();
        remove_temp_dir(d.clone()).unwrap();
        assert!(!Path::new(&d).exists());
    }
}
