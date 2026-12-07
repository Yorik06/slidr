/**
 * Bridge to media files. In the app, files are read by path through Tauri's asset protocol
 * (Rust grants access per file). In the browser build (tests), files are held as blob URLs
 * under `web:` keys.
 */
import { convertFileSrc, invoke as tauriInvoke } from "@tauri-apps/api/core";
import { newId } from "../model/ids";
import { isTauri } from "../platform";
import { WEB_PREFIX, type ScannedFile } from "./logic";

const webFiles = new Map<string, { url: string; file: File }>();

export function registerWebFile(file: File): ScannedFile {
  const path = `${WEB_PREFIX}${newId()}/${file.name}`;
  webFiles.set(path, { url: URL.createObjectURL(file), file });
  return { path, name: file.name, size: file.size, modifiedMs: file.lastModified };
}

/** URL the webview can load for an absolute path or web: key. */
export function mediaUrl(path: string): string | null {
  if (path.startsWith(WEB_PREFIX)) return webFiles.get(path)?.url ?? null;
  return isTauri ? convertFileSrc(path) : null;
}

function invoke<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
  return tauriInvoke<T>(cmd, args);
}

/** Expand files and folders into media files (recursively, sorted by name). */
export function scanPaths(paths: string[]): Promise<ScannedFile[]> {
  if (!isTauri) return Promise.resolve([]);
  return invoke<ScannedFile[]>("scan_media", { paths });
}

/** Let the webview load these files. */
export async function allowPaths(paths: string[]): Promise<void> {
  if (isTauri && paths.length) await invoke("allow_media", { paths });
}

/** Size/mtime for each path, or null when the file is missing. */
export async function statPaths(paths: string[]): Promise<Array<{ size: number; modifiedMs: number } | null>> {
  if (!isTauri) return paths.map((p) => (webFiles.has(p) ? { size: webFiles.get(p)!.file.size, modifiedMs: 0 } : null));
  return invoke("stat_files", { paths });
}

/** Media files named one of `names` anywhere under `root`. */
export function findMedia(root: string, names: string[]): Promise<ScannedFile[]> {
  if (!isTauri) return Promise.resolve([]);
  return invoke<ScannedFile[]>("find_media", { root, names });
}

/** Length of a video in ms, or null if it cannot be read. */
export function probeVideoDuration(url: string, timeoutMs = 15_000): Promise<number | null> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    let done = false;
    const finish = (ms: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      v.removeAttribute("src");
      v.load();
      resolve(ms);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    v.preload = "metadata";
    v.muted = true;
    v.onloadedmetadata = () => finish(Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : null);
    v.onerror = () => finish(null);
    v.src = url;
  });
}

/** Browser file picker (used in the web build). */
export function pickWebFiles(accept: string, multiple = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.click();
  });
}
