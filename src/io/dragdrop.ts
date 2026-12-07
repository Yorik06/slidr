/** Native drag-and-drop of files onto the window (Tauri). The browser build uses HTML drop on the canvas. */
import { isTauri } from "../platform";
import { readBinaryFile } from "./fs";
import { insertMedia, mimeFromName } from "./images";
import { addMediaSlideshow, type MediaFile } from "../editor/mediaSlideshow";
import { openDeckAt } from "./files";
import { FILE_EXTENSION, baseName } from "../model/format";
import { setStatus } from "../state/status";
import { useEditor } from "../state/store";

export async function handleDroppedPaths(paths: readonly string[]): Promise<void> {
  const deckFile = paths.find((p) => p.toLowerCase().endsWith(`.${FILE_EXTENSION}`));
  if (deckFile) {
    await openDeckAt(deckFile);
    return;
  }
  if (useEditor.getState().mode !== "edit") return;
  const media: MediaFile[] = [];
  for (const p of paths) {
    const mime = mimeFromName(p);
    if (mime) media.push({ name: baseName(p), mime, bytes: await readBinaryFile(p) });
  }
  if (!media.length) {
    setStatus("Only photos, videos and .slidr files can be dropped", "error");
    return;
  }
  // One file goes onto the current slide; several become full-screen slideshow slides.
  if (media.length === 1) {
    const m = media[0]!;
    await insertMedia(m.name, m.mime, m.bytes);
    setStatus(`Added ${m.name}`);
  } else {
    await addMediaSlideshow(media);
  }
}

export async function installNativeDragDrop(onHover: (active: boolean) => void): Promise<() => void> {
  if (!isTauri) return () => undefined;
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");
  return getCurrentWebview().onDragDropEvent((event) => {
    const p = event.payload;
    if (p.type === "enter" || p.type === "over") onHover(true);
    else if (p.type === "leave") onHover(false);
    else if (p.type === "drop") {
      onHover(false);
      void handleDroppedPaths(p.paths).catch((e: unknown) => setStatus(String(e), "error"));
    }
  });
}

/** Files passed by the OS (double-click in Finder/Explorer, "Open with", CLI argument). */
export async function installOpenFileHandler(): Promise<() => void> {
  if (!isTauri) return () => undefined;
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  const unlisten = await listen<string>("slidr://open-file", (e) => void openDeckAt(e.payload));
  const pending = await invoke<string | null>("take_pending_open");
  if (pending) await openDeckAt(pending);
  return unlisten;
}
