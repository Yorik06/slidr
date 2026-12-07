/** Library actions: add, remove, sort, missing-file checks, relinking and background music. */
import { create } from "zustand";
import { errorDialog, pickFolder } from "../io/dialogs";
import { AUDIO_EXTENSIONS, IMAGE_EXTENSIONS, VIDEO_EXTENSIONS, isAudioName } from "../model/project";
import { isTauri } from "../platform";
import { setStatus } from "../state/status";
import { useApp } from "../state/store";
import { absolutePath, itemsFromFiles, matchRelinks, refFor, sortItems, type ScannedFile, type SortKey } from "./logic";
import { allowPaths, findMedia, mediaUrl, pickWebFiles, probeVideoDuration, registerWebFile, scanPaths, statPaths } from "./media";

interface MediaState {
  /** Ids of items whose file could not be found. */
  missing: ReadonlySet<string>;
  musicMissing: boolean;
  /** Bumped after relinking so thumbnails reload. */
  generation: number;
}

export const useMedia = create<MediaState>()(() => ({ missing: new Set(), musicMissing: false, generation: 0 }));

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** Add files to the show (after the selection, or at the end) and select them. */
export function addFiles(files: ScannedFile[]): number {
  const st = useApp.getState();
  const items = itemsFromFiles(files, st.project, st.filePath);
  if (!items.length) {
    if (files.length) setStatus("Those files are already in the show or are not photos or videos.");
    return 0;
  }
  const last = st.selectedIds.length ? Math.max(...st.selectedIds.map((id) => st.project.items.findIndex((i) => i.id === id))) : -1;
  const at = last >= 0 ? last + 1 : st.project.items.length;
  st.update((d) => {
    d.items.splice(at, 0, ...items);
  });
  st.select(
    items.map((i) => i.id),
    items[0]!.id,
  );
  setStatus(`Added ${plural(items.length, "item")}`);
  void measureVideos(items.filter((i) => i.kind === "video").map((i) => i.id));
  return items.length;
}

/** Measure video lengths in the background (not an undoable edit). */
async function measureVideos(ids: string[]): Promise<void> {
  for (const id of ids) {
    const st = useApp.getState();
    const item = st.project.items.find((i) => i.id === id);
    if (!item) continue;
    const url = mediaUrl(absolutePath(item.src, st.filePath));
    if (!url) continue;
    const ms = await probeVideoDuration(url);
    if (ms === null) continue;
    useApp.getState().patch((d) => {
      const it = d.items.find((i) => i.id === id);
      if (it) it.durationMs = ms;
    });
  }
}

/** Add dropped or picked paths: folders are scanned, a .slidr opens, audio becomes the music. */
export async function addPaths(paths: string[]): Promise<void> {
  const audio = paths.filter(isAudioName);
  if (audio.length) await setMusicPath(audio[0]!);
  const rest = paths.filter((p) => !isAudioName(p));
  if (!rest.length) return;
  const files = (await scanPaths(rest)).filter((f) => !isAudioName(f.name));
  if (!files.length) {
    setStatus("No photos or videos found there.");
    return;
  }
  addFiles(files);
}

export function addWebFiles(files: File[]): void {
  const audio = files.find((f) => isAudioName(f.name));
  if (audio) setMusic(registerWebFile(audio).path);
  addFiles(files.filter((f) => !isAudioName(f.name)).map(registerWebFile));
}

const MEDIA_FILTER = { name: "Photos and videos", extensions: [...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS].flatMap((e) => [e, e.toUpperCase()]) };

export async function addMediaDialog(): Promise<void> {
  if (!isTauri) {
    addWebFiles(await pickWebFiles("image/*,video/*,.heic,.heif"));
    return;
  }
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ multiple: true, directory: false, filters: [MEDIA_FILTER] });
  if (Array.isArray(r) && r.length) await addPaths(r);
}

export async function addFolderDialog(): Promise<void> {
  const dir = await pickFolder();
  if (dir) await addPaths([dir]);
}

export function removeSelected(): void {
  const st = useApp.getState();
  if (!st.selectedIds.length) return;
  const gone = new Set(st.selectedIds);
  const idx = st.project.items.findIndex((i) => gone.has(i.id));
  st.update((d) => {
    d.items = d.items.filter((i) => !gone.has(i.id));
  });
  const after = useApp.getState().project.items;
  const next = after[Math.min(idx, after.length - 1)];
  st.select(next ? [next.id] : [], next?.id ?? null);
  setStatus(`Removed ${plural(gone.size, "item")}`);
}

export function sortBy(key: SortKey, descending: boolean): void {
  useApp.getState().update((d) => {
    d.items = sortItems(d.items, key, descending);
  });
}

// ---- Missing files ----

const granted = new Set<string>();

/** Check every item's file. Grants the webview access to the files that exist. */
export async function checkMissing(): Promise<void> {
  const { project, filePath } = useApp.getState();
  const paths = project.items.map((i) => absolutePath(i.src, filePath));
  const musicPath = project.settings.music ? absolutePath(project.settings.music, filePath) : null;
  const all = musicPath ? [...paths, musicPath] : paths;
  const fresh = all.filter((p) => !granted.has(p));
  await allowPaths(fresh);
  fresh.forEach((p) => granted.add(p));
  // Tiles that tried to load before access was granted reload now.
  if (fresh.length) useMedia.setState((s) => ({ generation: s.generation + 1 }));
  const stats = await statPaths(all);
  // Ignore the result if the show changed underneath us.
  if (useApp.getState().project.items !== project.items) return;
  const missing = new Set(project.items.filter((_, i) => !stats[i]).map((i) => i.id));
  const musicMissing = musicPath ? !stats[paths.length] : false;
  const prev = useMedia.getState();
  if (!sameSet(prev.missing, missing) || prev.musicMissing !== musicMissing) useMedia.setState({ missing, musicMissing });
  const unmeasured = project.items.filter((i) => i.kind === "video" && i.durationMs === null && !missing.has(i.id)).map((i) => i.id);
  if (unmeasured.length) void measureVideos(unmeasured);
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((x) => b.has(x));
}

/** Re-check files when a show is opened, items change, or the window regains focus. */
export function startMissingWatch(): () => void {
  let timer: number | undefined;
  const schedule = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void checkMissing(), 150);
  };
  schedule();
  const unsub = useApp.subscribe((s, prev) => {
    if (s.project.items !== prev.project.items || s.filePath !== prev.filePath || s.project.settings.music !== prev.project.settings.music) schedule();
  });
  window.addEventListener("focus", schedule);
  return () => {
    unsub();
    window.removeEventListener("focus", schedule);
    window.clearTimeout(timer);
  };
}

function relinkTo(id: string, file: ScannedFile): (d: import("../model/project").Project) => void {
  const filePath = useApp.getState().filePath;
  return (d) => {
    const it = d.items.find((i) => i.id === id);
    if (!it) return;
    it.src = refFor(file.path, filePath);
    it.name = file.name;
    it.size = file.size;
  };
}

/** Search a folder for missing files by name (and size) and point the items at them. */
export async function relinkMissing(): Promise<void> {
  const { missing } = useMedia.getState();
  const items = useApp.getState().project.items.filter((i) => missing.has(i.id));
  if (!items.length) {
    setStatus("No missing files.");
    return;
  }
  if (!isTauri) {
    await errorDialog("Relinking needs the desktop app.");
    return;
  }
  const root = await pickFolder();
  if (!root) return;
  setStatus("Searching…");
  const candidates = await findMedia(
    root,
    [...new Set(items.map((i) => i.name))],
  );
  const matches = matchRelinks(items, candidates);
  if (matches.size) {
    useApp.getState().update((d) => {
      for (const [id, f] of matches) relinkTo(id, f)(d);
    });
    useMedia.setState((s) => ({ generation: s.generation + 1 }));
  }
  const left = items.length - matches.size;
  setStatus(
    matches.size
      ? `Relinked ${plural(matches.size, "file")}${left ? `; ${left} still missing` : ""}`
      : `None of the missing files were found in that folder.`,
    left && !matches.size ? "error" : "info",
  );
  await checkMissing();
}

/** Point one item at a file the user picks. */
export async function locateItem(id: string): Promise<void> {
  if (!isTauri) return;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ multiple: false, directory: false, filters: [MEDIA_FILTER] });
  if (typeof r !== "string") return;
  const [file] = await scanPaths([r]);
  if (!file) return;
  useApp.getState().update(relinkTo(id, file));
  useMedia.setState((s) => ({ generation: s.generation + 1 }));
  await checkMissing();
}

// ---- Music ----

function setMusic(abs: string | null): void {
  const filePath = useApp.getState().filePath;
  useApp.getState().update((d) => {
    d.settings.music = abs ? refFor(abs, filePath) : null;
  });
}

async function setMusicPath(path: string): Promise<void> {
  await allowPaths([path]);
  setMusic(path);
  setStatus("Background music set");
}

export async function chooseMusic(): Promise<void> {
  if (!isTauri) {
    const [f] = await pickWebFiles("audio/*", false);
    if (f) setMusic(registerWebFile(f).path);
    return;
  }
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ multiple: false, directory: false, filters: [{ name: "Audio", extensions: [...AUDIO_EXTENSIONS] }] });
  if (typeof r === "string") await setMusicPath(r);
}

export function clearMusic(): void {
  setMusic(null);
}
