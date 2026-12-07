//! Git LFS for show media: hashing local files and moving objects with the LFS batch API.
//!
//! Files are streamed from and to disk (never held in memory whole). Downloads are checked
//! against their SHA-256 before they replace anything.

use std::path::{Path, PathBuf};

use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use futures_util::StreamExt;
use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::github::{encode_path, github_message, http, Api, ErrorKind, GhError, GhResult};

/// Largest object GitHub LFS accepts on standard plans.
pub const MAX_OBJECT: u64 = 2 * 1024 * 1024 * 1024;
const BATCH: usize = 100;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FileHash {
    pub path: String,
    pub oid: String,
    pub size: u64,
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

async fn hash_file(path: &Path) -> std::io::Result<(String, u64)> {
    let mut f = tokio::fs::File::open(path).await?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1 << 20];
    let mut size = 0u64;
    loop {
        let n = f.read(&mut buf).await?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        size += n as u64;
    }
    Ok((hex(&hasher.finalize()), size))
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    phase: &'static str,
    done_bytes: u64,
    total_bytes: u64,
    file: String,
}

/// SHA-256 and size of local files (LFS object ids).
#[tauri::command]
pub async fn lfs_hash_files(app: AppHandle, paths: Vec<String>) -> Result<Vec<FileHash>, String> {
    let mut out = Vec::with_capacity(paths.len());
    for (i, p) in paths.iter().enumerate() {
        let (oid, size) = hash_file(Path::new(p)).await.map_err(|e| format!("Cannot read {p}: {e}"))?;
        let _ = app.emit("lfs:progress", Progress { phase: "hash", done_bytes: i as u64 + 1, total_bytes: paths.len() as u64, file: p.clone() });
        out.push(FileHash { path: p.clone(), oid, size });
    }
    Ok(out)
}

#[derive(Debug, Deserialize)]
pub struct LfsObject {
    pub oid: String,
    pub size: u64,
    /// Local file to upload from / download to.
    pub path: String,
}

fn batch_url(owner: &str, repo: &str) -> String {
    format!("https://github.com/{}/{}.git/info/lfs/objects/batch", encode_path(owner), encode_path(repo))
}

fn basic(api: &Api) -> String {
    format!("Basic {}", B64.encode(format!("x-access-token:{}", api.token.expose())))
}

async fn batch(api: &Api, owner: &str, repo: &str, operation: &str, objects: &[&LfsObject]) -> GhResult<Vec<Value>> {
    let body = json!({
        "operation": operation,
        "transfers": ["basic"],
        "hash_algo": "sha256",
        "objects": objects.iter().map(|o| json!({ "oid": o.oid, "size": o.size })).collect::<Vec<_>>(),
    });
    let res = http()?
        .post(batch_url(owner, repo))
        .header("Authorization", basic(api))
        .header("Accept", "application/vnd.git-lfs+json")
        .header("Content-Type", "application/vnd.git-lfs+json")
        .body(body.to_string())
        .send()
        .await
        .map_err(|e| GhError::new(ErrorKind::Network, format!("Could not reach GitHub LFS: {e}")))?;
    let status = res.status();
    let text = res.text().await.unwrap_or_default();
    if !status.is_success() {
        let kind = match status.as_u16() {
            401 | 403 => ErrorKind::Auth,
            404 => ErrorKind::NotFound,
            _ => ErrorKind::Other,
        };
        let msg = match status.as_u16() {
            413 => "GitHub LFS refused a file that is too large.".to_string(),
            507 | 509 => "Your GitHub LFS storage or bandwidth quota is used up.".to_string(),
            _ => format!("GitHub LFS: {}", github_message(&text)),
        };
        return Err(GhError::new(kind, msg));
    }
    let v: Value = serde_json::from_str(&text).map_err(|_| GhError::new(ErrorKind::Other, "Unexpected response from GitHub LFS."))?;
    let objs = v.get("objects").and_then(Value::as_array).cloned().unwrap_or_default();
    for o in &objs {
        if let Some(err) = o.get("error") {
            let msg = err.get("message").and_then(Value::as_str).unwrap_or("error");
            return Err(GhError::new(ErrorKind::Other, format!("GitHub LFS: {msg}")));
        }
    }
    Ok(objs)
}

/// The `href` and headers of an action (`upload`, `verify`, `download`) in a batch response.
pub fn action(obj: &Value, name: &str) -> Option<(String, Vec<(String, String)>)> {
    let a = obj.get("actions")?.get(name)?;
    let href = a.get("href")?.as_str()?.to_string();
    let headers = a
        .get("header")
        .and_then(Value::as_object)
        .map(|m| m.iter().filter_map(|(k, v)| v.as_str().map(|v| (k.clone(), v.to_string()))).collect())
        .unwrap_or_default();
    Some((href, headers))
}

fn request(method: Method, href: &str, headers: &[(String, String)]) -> GhResult<reqwest::RequestBuilder> {
    let mut r = http()?.request(method, href);
    for (k, v) in headers {
        r = r.header(k, v);
    }
    Ok(r)
}

fn net(e: impl std::fmt::Display) -> GhError {
    GhError::new(ErrorKind::Network, format!("Transfer failed: {e}"))
}

/// Upload objects GitHub doesn't have yet. Returns how many were uploaded.
#[tauri::command]
pub async fn lfs_upload(app: AppHandle, owner: String, repo: String, objects: Vec<LfsObject>) -> GhResult<usize> {
    let emit = move |phase, done, total, file: &str| {
        let _ = app.emit("lfs:progress", Progress { phase, done_bytes: done, total_bytes: total, file: file.to_string() });
    };
    upload(&Api::signed_in()?, &owner, &repo, &objects, std::sync::Arc::new(emit)).await
}

type OnProgress = std::sync::Arc<dyn Fn(&'static str, u64, u64, &str) + Send + Sync>;

pub(crate) async fn upload(api: &Api, owner: &str, repo: &str, objects: &[LfsObject], progress: OnProgress) -> GhResult<usize> {
    if let Some(big) = objects.iter().find(|o| o.size > MAX_OBJECT) {
        return Err(GhError::new(ErrorKind::Other, format!("{} is larger than 2 GB, the Git LFS limit.", big.path)));
    }
    let total: u64 = objects.iter().map(|o| o.size).sum();
    let mut done = 0u64;
    let mut uploaded = 0;
    let by_oid = |oid: &str| objects.iter().find(|o| o.oid == oid);
    let refs: Vec<&LfsObject> = objects.iter().collect();
    for chunk in refs.chunks(BATCH) {
        for obj in batch(api, owner, repo, "upload", chunk).await? {
            let oid = obj.get("oid").and_then(Value::as_str).unwrap_or_default();
            let Some(local) = by_oid(oid) else { continue };
            let Some((href, headers)) = action(&obj, "upload") else {
                done += local.size; // already on GitHub
                continue;
            };
            let file = tokio::fs::File::open(&local.path).await.map_err(|e| GhError::new(ErrorKind::Other, format!("Cannot read {}: {e}", local.path)))?;
            let progress2 = progress.clone();
            let name = local.path.clone();
            let start = done;
            let mut sent = 0u64;
            let stream = tokio_util::io::ReaderStream::with_capacity(file, 1 << 20).map(move |chunk| {
                if let Ok(c) = &chunk {
                    sent += c.len() as u64;
                    progress2("upload", start + sent, total, &name);
                }
                chunk
            });
            let res = request(Method::PUT, &href, &headers)?
                .header("Content-Type", "application/octet-stream")
                .header("Content-Length", local.size.to_string())
                .body(reqwest::Body::wrap_stream(stream))
                .send()
                .await
                .map_err(net)?;
            if !res.status().is_success() {
                return Err(GhError::new(ErrorKind::Other, format!("Upload of {} failed ({}).", local.path, res.status())));
            }
            if let Some((vhref, vheaders)) = action(&obj, "verify") {
                let v = request(Method::POST, &vhref, &vheaders)?
                    .header("Accept", "application/vnd.git-lfs+json")
                    .header("Content-Type", "application/vnd.git-lfs+json")
                    .body(json!({ "oid": local.oid, "size": local.size }).to_string())
                    .send()
                    .await
                    .map_err(net)?;
                if !v.status().is_success() {
                    return Err(GhError::new(ErrorKind::Other, format!("GitHub could not verify {}.", local.path)));
                }
            }
            done += local.size;
            uploaded += 1;
        }
    }
    Ok(uploaded)
}

async fn local_matches(path: &Path, oid: &str, size: u64) -> bool {
    match tokio::fs::metadata(path).await {
        Ok(m) if m.len() == size => hash_file(path).await.map(|(h, _)| h == oid).unwrap_or(false),
        _ => false,
    }
}

/// Download objects to their local paths (skipping files that are already there and intact).
/// Returns how many were downloaded.
#[tauri::command]
pub async fn lfs_download(app: AppHandle, owner: String, repo: String, objects: Vec<LfsObject>) -> GhResult<usize> {
    let emit = move |phase, done, total, file: &str| {
        let _ = app.emit("lfs:progress", Progress { phase, done_bytes: done, total_bytes: total, file: file.to_string() });
    };
    download(&Api::signed_in()?, &owner, &repo, &objects, std::sync::Arc::new(emit)).await
}

pub(crate) async fn download(api: &Api, owner: &str, repo: &str, objects: &[LfsObject], progress: OnProgress) -> GhResult<usize> {
    let mut needed = Vec::new();
    for o in objects {
        if !local_matches(Path::new(&o.path), &o.oid, o.size).await {
            needed.push(o);
        }
    }
    let total: u64 = needed.iter().map(|o| o.size).sum();
    let mut done = 0u64;
    let mut count = 0;
    for chunk in needed.chunks(BATCH) {
        for obj in batch(api, owner, repo, "download", chunk).await? {
            let oid = obj.get("oid").and_then(Value::as_str).unwrap_or_default();
            let Some(local) = chunk.iter().find(|o| o.oid == oid) else { continue };
            let (href, headers) = action(&obj, "download").ok_or_else(|| GhError::new(ErrorKind::NotFound, format!("{} is not on GitHub LFS.", local.path)))?;
            let dest = PathBuf::from(&local.path);
            if let Some(parent) = dest.parent() {
                tokio::fs::create_dir_all(parent).await.map_err(|e| GhError::new(ErrorKind::Other, e.to_string()))?;
            }
            let tmp = dest.with_extension(format!("{}.slidr-part", dest.extension().map(|e| e.to_string_lossy()).unwrap_or_default()));
            let res = request(Method::GET, &href, &headers)?.send().await.map_err(net)?;
            if !res.status().is_success() {
                return Err(GhError::new(ErrorKind::Other, format!("Download of {} failed ({}).", local.path, res.status())));
            }
            let mut file = tokio::fs::File::create(&tmp).await.map_err(|e| GhError::new(ErrorKind::Other, e.to_string()))?;
            let mut hasher = Sha256::new();
            let mut stream = res.bytes_stream();
            while let Some(chunk) = stream.next().await {
                let chunk = chunk.map_err(net)?;
                hasher.update(&chunk);
                file.write_all(&chunk).await.map_err(|e| GhError::new(ErrorKind::Other, e.to_string()))?;
                done += chunk.len() as u64;
                progress("download", done, total, &local.path);
            }
            file.flush().await.map_err(|e| GhError::new(ErrorKind::Other, e.to_string()))?;
            drop(file);
            if hex(&hasher.finalize()) != local.oid {
                let _ = tokio::fs::remove_file(&tmp).await;
                return Err(GhError::new(ErrorKind::Other, format!("{} was corrupted in transfer.", local.path)));
            }
            tokio::fs::rename(&tmp, &dest).await.map_err(|e| GhError::new(ErrorKind::Other, e.to_string()))?;
            count += 1;
        }
    }
    Ok(count)
}

#[cfg(test)]
pub(crate) mod tests_support {
    pub async fn hash(path: &std::path::Path) -> (String, u64) {
        super::hash_file(path).await.unwrap()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_batch_actions() {
        let obj = json!({"oid": "x", "size": 1, "actions": {"upload": {"href": "https://u", "header": {"Authorization": "RemoteAuth t"}}}});
        assert_eq!(action(&obj, "upload"), Some(("https://u".into(), vec![("Authorization".into(), "RemoteAuth t".into())])));
        assert_eq!(action(&obj, "verify"), None);
        assert_eq!(action(&json!({"oid": "x"}), "upload"), None);
    }

    #[test]
    fn batch_url_is_escaped() {
        assert_eq!(batch_url("me", "my repo"), "https://github.com/me/my%20repo.git/info/lfs/objects/batch");
    }

    #[tokio::test(flavor = "current_thread")]
    async fn hashes_files_like_git_lfs() {
        let p = std::env::temp_dir().join(format!("slidr-lfs-{}.bin", std::process::id()));
        std::fs::write(&p, b"hello\n").unwrap();
        let (oid, size) = hash_file(&p).await.unwrap();
        // `printf 'hello\n' | shasum -a 256`
        assert_eq!(oid, "5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03");
        assert_eq!(size, 6);
        assert!(local_matches(&p, &oid, 6).await);
        assert!(!local_matches(&p, &oid, 7).await);
        std::fs::remove_file(p).unwrap();
    }
}
