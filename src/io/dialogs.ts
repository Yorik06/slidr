/** Native dialogs with browser fallbacks. */
import { isTauri } from "../platform";

export async function confirmDialog(message: string, opts: { title?: string; okLabel?: string; cancelLabel?: string } = {}): Promise<boolean> {
  if (!isTauri) return window.confirm(message);
  const { ask } = await import("@tauri-apps/plugin-dialog");
  return ask(message, { title: opts.title ?? "Slidr", kind: "warning", okLabel: opts.okLabel ?? "OK", cancelLabel: opts.cancelLabel ?? "Cancel" });
}

export async function errorDialog(message: string): Promise<void> {
  if (!isTauri) {
    window.alert(message);
    return;
  }
  const { message: show } = await import("@tauri-apps/plugin-dialog");
  await show(message, { title: "Slidr", kind: "error" });
}

export async function pickOpenPath(filters: Array<{ name: string; extensions: string[] }>): Promise<string | null> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ multiple: false, directory: false, filters });
  return typeof r === "string" ? r : null;
}

export async function pickSavePath(defaultPath: string, filters: Array<{ name: string; extensions: string[] }>): Promise<string | null> {
  const { save } = await import("@tauri-apps/plugin-dialog");
  return save({ defaultPath, filters });
}

export async function pickFolder(): Promise<string | null> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ directory: true, multiple: false });
  return typeof r === "string" ? r : null;
}
