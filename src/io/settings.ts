/** Persistent app settings: plugin-store in the app, localStorage in the browser build. */
import { isTauri } from "../platform";

export interface Settings {
  recentFiles: string[];
  autosave: boolean;
  githubClientId: string;
  /** Last synced remote sha + content hash per linked file (see github/sync.ts). */
  githubBases: Record<string, { sha: string; hash: string }>;
  /** Name of the display to play on; null = the display the window is on. */
  playDisplay: string | null;
  /** ffmpeg chosen by the user ("" = find it automatically). */
  ffmpegPath: string;
}

const DEFAULTS: Settings = { recentFiles: [], autosave: true, githubClientId: "", githubBases: {}, playDisplay: null, ffmpegPath: "" };
const MAX_RECENT = 10;

type StoreLike = { get<T>(key: string): Promise<T | undefined>; set(key: string, value: unknown): Promise<void>; save(): Promise<void> };
let storePromise: Promise<StoreLike> | null = null;

function store(): Promise<StoreLike> {
  if (!storePromise) {
    storePromise = import("@tauri-apps/plugin-store").then(({ load }) => load("settings.json", { defaults: {}, autoSave: false }));
  }
  return storePromise;
}

export async function getSetting<K extends keyof Settings>(key: K): Promise<Settings[K]> {
  if (isTauri) return ((await (await store()).get<Settings[K]>(key)) ?? DEFAULTS[key]);
  const raw = localStorage.getItem(`slidr.${key}`);
  return raw ? (JSON.parse(raw) as Settings[K]) : DEFAULTS[key];
}

export async function setSetting<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> {
  if (isTauri) {
    const s = await store();
    await s.set(key, value);
    await s.save();
  } else {
    localStorage.setItem(`slidr.${key}`, JSON.stringify(value));
  }
  listeners.forEach((l) => l(key));
}

const listeners = new Set<(key: keyof Settings) => void>();
export function onSettingChange(cb: (key: keyof Settings) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function pushRecent(list: readonly string[], path: string): string[] {
  return [path, ...list.filter((p) => p !== path)].slice(0, MAX_RECENT);
}

export async function addRecentFile(path: string): Promise<void> {
  await setSetting("recentFiles", pushRecent(await getSetting("recentFiles"), path));
}

export async function removeRecentFile(path: string): Promise<void> {
  await setSetting("recentFiles", (await getSetting("recentFiles")).filter((p) => p !== path));
}
