/**
 * Starting and stopping playback: fullscreen in the main window when playing on the window's own
 * display, or a separate fullscreen "player" window on another display.
 */
import { create } from "zustand";
import { serializeProject } from "../model/format";
import { isTauri } from "../platform";
import { getSetting, setSetting } from "../io/settings";
import { errorDialog } from "../io/dialogs";
import { useApp } from "../state/store";
import { useMedia } from "../library/actions";

export interface Display {
  name: string;
  label: string;
  current: boolean;
}

export const PLAYER_LABEL = "player";

/** Message sent to the player window once it is ready. */
export interface PlayerLoad {
  project: string;
  filePath: string | null;
  start: number;
  missing: string[];
}

interface HostState {
  /** Name of the display a separate player window is on, while it is open. */
  remote: string | null;
}
export const useHost = create<HostState>()(() => ({ remote: null }));

export async function listDisplays(): Promise<Display[]> {
  if (!isTauri) return [];
  const { availableMonitors, currentMonitor } = await import("@tauri-apps/api/window");
  const [all, cur] = await Promise.all([availableMonitors(), currentMonitor()]);
  return all.map((m, i) => ({
    name: m.name ?? `Display ${i + 1}`,
    label: `${m.name ?? `Display ${i + 1}`} (${m.size.width}×${m.size.height})`,
    current: cur !== null && m.name === cur.name && m.position.x === cur.position.x && m.position.y === cur.position.y,
  }));
}

export async function chooseDisplay(name: string | null): Promise<void> {
  await setSetting("playDisplay", name);
}

function startIndex(): number {
  const { project, selectedIds } = useApp.getState();
  const i = selectedIds.length ? project.items.findIndex((x) => x.id === selectedIds[0]) : 0;
  return Math.max(0, i);
}

/** Play from `start` (default: the first selected item) on the chosen display. */
export async function play(start = startIndex()): Promise<void> {
  const st = useApp.getState();
  if (!st.project.items.length || st.mode === "play" || useHost.getState().remote) return;
  const missing = useMedia.getState().missing;
  if (st.project.items.every((i) => missing.has(i.id))) {
    await errorDialog("None of the files in this show can be found. Relink them first.");
    return;
  }
  const wanted = isTauri ? await getSetting("playDisplay") : null;
  if (wanted) {
    const displays = await listDisplays();
    const target = displays.find((d) => d.name === wanted);
    if (target && !target.current) {
      await openPlayerWindow(target.name, start);
      return;
    }
  }
  wasFullscreen = await readFullscreen().catch(() => false);
  st.setMode("play", start);
}

async function openPlayerWindow(displayName: string, start: number): Promise<void> {
  const { availableMonitors } = await import("@tauri-apps/api/window");
  const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  const { emitTo, once } = await import("@tauri-apps/api/event");
  const monitor = (await availableMonitors()).find((m) => m.name === displayName);
  if (!monitor) return useApp.getState().setMode("play", start);
  const pos = monitor.position.toLogical(monitor.scaleFactor);
  const size = monitor.size.toLogical(monitor.scaleFactor);

  const st = useApp.getState();
  const load: PlayerLoad = { project: serializeProject(st.project), filePath: st.filePath, start, missing: [...useMedia.getState().missing] };
  const unlisten = await once("player:ready", () => void emitTo(PLAYER_LABEL, "player:load", load));
  const win = new WebviewWindow(PLAYER_LABEL, {
    url: "index.html#player",
    title: "Slidr",
    x: pos.x,
    y: pos.y,
    width: size.width,
    height: size.height,
    decorations: false,
    focus: true,
    backgroundColor: "#000000",
  });
  useHost.setState({ remote: displayName });
  void win.once("tauri://error", (e) => {
    unlisten();
    useHost.setState({ remote: null });
    void errorDialog(`Could not open the player on ${displayName}: ${String(e.payload)}`);
  });
  void win.once("tauri://destroyed", () => {
    unlisten();
    useHost.setState({ remote: null });
  });
}

export async function stopRemote(): Promise<void> {
  const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  const w = await WebviewWindow.getByLabel(PLAYER_LABEL);
  await w?.close();
  useHost.setState({ remote: null });
}

let wasFullscreen = false;

async function readFullscreen(): Promise<boolean> {
  if (!isTauri) return document.fullscreenElement !== null;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  return getCurrentWindow().isFullscreen();
}

/**
 * Make the window this code runs in fullscreen. Returns a function that puts it back the way it
 * was when playback started (safe to call enter/restore repeatedly, e.g. under StrictMode).
 */
export async function enterFullscreen(): Promise<() => void> {
  if (isTauri) {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const w = getCurrentWindow();
    await w.setFullscreen(true);
    return () => void w.setFullscreen(wasFullscreen);
  }
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
  } catch {
    // Browsers refuse fullscreen without a user gesture; the player still fills the window.
  }
  return () => {
    if (!wasFullscreen && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  };
}
