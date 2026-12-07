//! Media files: folder scanning, file stats for missing-file detection, relink search, and
//! granting the webview's asset protocol access to individual media files.
//!
//! The asset protocol scope starts empty; files are added one at a time, and only files with a
//! known image/video/audio extension, so a crafted project file cannot expose other files.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;
use tauri::{AppHandle, Manager};

pub const IMAGE_EXT: &[&str] = &["jpg", "jpeg", "png", "heic", "heif", "webp", "gif"];
pub const VIDEO_EXT: &[&str] = &["mp4", "m4v", "mov", "webm"];
pub const AUDIO_EXT: &[&str] = &["mp3", "m4a", "aac", "wav", "ogg", "flac"];

const MAX_DEPTH: usize = 16;
const MAX_FILES: usize = 20_000;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MediaFile {
    pub path: String,
    pub name: String,
    pub size: u64,
    /// Modification time, ms since the Unix epoch (0 when unknown).
    pub modified_ms: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FileStat {
    pub size: u64,
    pub modified_ms: u64,
}

fn extension(path: &Path) -> String {
    path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default()
}

pub fn is_media(path: &Path) -> bool {
    let ext = extension(path);
    IMAGE_EXT.contains(&ext.as_str()) || VIDEO_EXT.contains(&ext.as_str()) || AUDIO_EXT.contains(&ext.as_str())
}

fn is_hidden(path: &Path) -> bool {
    path.file_name().map(|n| n.to_string_lossy().starts_with('.')).unwrap_or(false)
}

fn stat(path: &Path) -> Option<FileStat> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() {
        return None;
    }
    let modified_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    Some(FileStat { size: meta.len(), modified_ms })
}

fn media_file(path: &Path) -> Option<MediaFile> {
    let st = stat(path)?;
    Some(MediaFile {
        path: path.to_string_lossy().into_owned(),
        name: path.file_name()?.to_string_lossy().into_owned(),
        size: st.size,
        modified_ms: st.modified_ms,
    })
}

/// Walk `dir` (depth-first, entries sorted by name), calling `visit` for each non-hidden file.
fn walk(dir: &Path, depth: usize, count: &mut usize, visit: &mut dyn FnMut(&Path)) {
    if depth > MAX_DEPTH || *count >= MAX_FILES {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else { return };
    let mut paths: Vec<PathBuf> = entries.filter_map(|e| e.ok().map(|e| e.path())).collect();
    paths.sort_by_key(|p| p.file_name().map(|n| n.to_string_lossy().to_lowercase()));
    for p in paths {
        if is_hidden(&p) {
            continue;
        }
        // Don't follow symlinked folders (avoids cycles).
        let Ok(meta) = fs::symlink_metadata(&p) else { continue };
        if meta.is_dir() {
            walk(&p, depth + 1, count, visit);
        } else {
            *count += 1;
            if *count > MAX_FILES {
                return;
            }
            visit(&p);
        }
    }
}

/// Expand dropped/picked files and folders into the media files they contain, in order.
pub fn scan(paths: &[String]) -> Vec<MediaFile> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let mut count = 0;
    for p in paths {
        let path = Path::new(p);
        if path.is_dir() {
            walk(path, 0, &mut count, &mut |f| {
                if is_media(f) && seen.insert(f.to_path_buf()) {
                    if let Some(m) = media_file(f) {
                        out.push(m);
                    }
                }
            });
        } else if is_media(path) && seen.insert(path.to_path_buf()) {
            if let Some(m) = media_file(path) {
                out.push(m);
            }
        }
    }
    out
}

/// Media files under `root` whose name (case-insensitive) is one of `names`.
pub fn find_named(root: &Path, names: &[String]) -> Vec<MediaFile> {
    let wanted: HashSet<String> = names.iter().map(|n| n.to_lowercase()).collect();
    let mut out = Vec::new();
    let mut count = 0;
    walk(root, 0, &mut count, &mut |f| {
        let name = f.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
        if wanted.contains(&name) && is_media(f) {
            if let Some(m) = media_file(f) {
                out.push(m);
            }
        }
    });
    out
}

fn allow(app: &AppHandle, path: &str) {
    let p = Path::new(path);
    if is_media(p) {
        let _ = app.asset_protocol_scope().allow_file(p);
    }
}

#[tauri::command]
pub async fn scan_media(app: AppHandle, paths: Vec<String>) -> Vec<MediaFile> {
    let files = tauri::async_runtime::spawn_blocking(move || scan(&paths)).await.unwrap_or_default();
    for f in &files {
        allow(&app, &f.path);
    }
    files
}

#[tauri::command]
pub fn allow_media(app: AppHandle, paths: Vec<String>) {
    for p in &paths {
        allow(&app, p);
    }
}

#[tauri::command]
pub async fn stat_files(paths: Vec<String>) -> Vec<Option<FileStat>> {
    tauri::async_runtime::spawn_blocking(move || paths.iter().map(|p| stat(Path::new(p))).collect())
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn find_media(app: AppHandle, root: String, names: Vec<String>) -> Vec<MediaFile> {
    let files = tauri::async_runtime::spawn_blocking(move || find_named(Path::new(&root), &names))
        .await
        .unwrap_or_default();
    for f in &files {
        allow(&app, &f.path);
    }
    files
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tree() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("slidr-media-{}-{}", std::process::id(), rand_suffix()));
        fs::create_dir_all(dir.join("trip/day2")).unwrap();
        fs::create_dir_all(dir.join(".hidden")).unwrap();
        for (p, bytes) in [
            ("trip/b.JPG", 3),
            ("trip/a.png", 2),
            ("trip/notes.txt", 1),
            ("trip/day2/clip.mov", 5),
            ("trip/.DS_Store", 1),
            (".hidden/x.jpg", 1),
            ("song.mp3", 4),
        ] {
            fs::write(dir.join(p), vec![0u8; bytes]).unwrap();
        }
        dir
    }

    fn rand_suffix() -> u128 {
        std::time::SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()
    }

    #[test]
    fn scans_folders_in_order_and_skips_non_media() {
        let dir = tree();
        let files = scan(&[dir.join("trip").to_string_lossy().into_owned(), dir.join("trip/a.png").to_string_lossy().into_owned()]);
        let names: Vec<_> = files.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(names, ["a.png", "b.JPG", "clip.mov"], "sorted, recursive, deduped, no hidden/txt");
        assert_eq!(files[2].size, 5);
        assert!(files[0].modified_ms > 0);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn finds_files_by_name_case_insensitively() {
        let dir = tree();
        let found = find_named(&dir, &["B.jpg".into(), "clip.mov".into(), "missing.png".into(), "notes.txt".into()]);
        let mut names: Vec<_> = found.iter().map(|f| f.name.clone()).collect();
        names.sort();
        assert_eq!(names, ["b.JPG", "clip.mov"]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn media_extensions() {
        assert!(is_media(Path::new("/a/B.HEIC")));
        assert!(is_media(Path::new("x.m4a")));
        assert!(!is_media(Path::new("/home/me/.ssh/id_rsa")));
        assert!(!is_media(Path::new("deck.slidr")));
    }
}
