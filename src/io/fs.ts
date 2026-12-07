/** Thin typed wrappers around the native file commands in src-tauri/src/fsio.rs. */
import { invoke } from "@tauri-apps/api/core";

export function readTextFile(path: string): Promise<string> {
  return invoke<string>("read_text_file", { path });
}

export function writeTextFile(path: string, contents: string): Promise<void> {
  return invoke<void>("write_text_file", { path, contents });
}

export async function readBinaryFile(path: string): Promise<Uint8Array> {
  const buf = await invoke<ArrayBuffer>("read_binary_file", { path });
  return new Uint8Array(buf);
}

export function writeBinaryFile(path: string, bytes: Uint8Array): Promise<void> {
  return invoke<void>("write_binary_file", bytes, { headers: { "x-path": encodeURIComponent(path) } });
}

export function fileExists(path: string): Promise<boolean> {
  return invoke<boolean>("file_exists", { path });
}

export function removeFile(path: string): Promise<void> {
  return invoke<void>("remove_file", { path });
}

/** Browser fallback: trigger a download of the given bytes. */
export function downloadBlob(name: string, data: Blob): void {
  const url = URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
