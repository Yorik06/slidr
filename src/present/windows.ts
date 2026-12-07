/** Native window helpers for presenting (fullscreen, audience window, monitors). */
import { isTauri } from "../platform";

export async function setFullscreen(on: boolean): Promise<void> {
  if (isTauri) {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().setFullscreen(on);
    return;
  }
  try {
    if (on && !document.fullscreenElement) await document.documentElement.requestFullscreen();
    if (!on && document.fullscreenElement) await document.exitFullscreen();
  } catch {
    // Fullscreen may be refused without a user gesture (e.g. automated tests); presenting still works.
  }
}

export interface MonitorInfo {
  count: number;
  /** Index of the monitor the audience window is on. */
  audienceMonitor: number;
}

let webPopup: Window | null = null;

/**
 * Open (or move) the audience window. With several monitors it goes fullscreen on a monitor other
 * than the presenter's; with one monitor it opens as a normal window the user can drag to a projector.
 * `monitorOffset` cycles through the other monitors ("swap displays").
 */
export async function openAudienceWindow(monitorOffset = 0): Promise<MonitorInfo> {
  if (!isTauri) {
    if (!webPopup || webPopup.closed) webPopup = window.open("?view=audience", "slidr-audience", "popup,width=1280,height=720");
    return { count: 1, audienceMonitor: 0 };
  }
  const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  const { availableMonitors, currentMonitor, LogicalPosition, LogicalSize } = await import("@tauri-apps/api/window");
  const monitors = await availableMonitors();
  const mine = await currentMonitor();
  const others = monitors.filter((m) => !mine || m.name !== mine.name || m.position.x !== mine.position.x || m.position.y !== mine.position.y);
  const multi = others.length > 0;
  const target = multi ? others[monitorOffset % others.length]! : (mine ?? monitors[0]);

  let win = await WebviewWindow.getByLabel("audience");
  if (!win) {
    win = new WebviewWindow("audience", {
      url: "index.html?view=audience",
      title: "Slidr – Audience",
      width: 1280,
      height: 720,
      focus: false,
      visible: true,
    });
    await new Promise<void>((resolve, reject) => {
      void win!.once("tauri://created", () => resolve());
      void win!.once("tauri://error", (e) => reject(new Error(String(e.payload))));
    });
  }
  if (target) {
    const sf = target.scaleFactor || 1;
    await win.setFullscreen(false);
    await win.setPosition(new LogicalPosition(target.position.x / sf + 40, target.position.y / sf + 40));
    if (!multi) await win.setSize(new LogicalSize(1280, 720));
  }
  if (multi) await win.setFullscreen(true);
  const idx = target ? monitors.findIndex((m) => m.name === target.name && m.position.x === target.position.x) : 0;
  return { count: monitors.length, audienceMonitor: Math.max(idx, 0) };
}

export async function closeAudienceWindow(): Promise<void> {
  if (!isTauri) {
    webPopup?.close();
    webPopup = null;
    return;
  }
  const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  const win = await WebviewWindow.getByLabel("audience");
  await win?.destroy();
}
