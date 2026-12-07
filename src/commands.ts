/**
 * Central command registry. Commands are triggered by the native menu, keyboard shortcuts
 * and toolbar buttons. A short de-duplication window prevents a shortcut from firing twice when
 * both the native menu accelerator and the webview keydown handler see the same key press.
 */
export type CommandId =
  | "new"
  | "open"
  | "save"
  | "saveAs"
  | "undo"
  | "redo"
  | "present"
  | "presenter"
  | "exportPdf"
  | "exportPng"
  | "exportPptx"
  | "github"
  | "newSlide"
  | "duplicateSlide"
  | "deleteSlide";

type Handler = () => void | Promise<void>;

const handlers = new Map<CommandId, Handler>();
const lastRun = new Map<CommandId, number>();
const DEDUPE_MS = 200;

export function registerCommand(id: CommandId, handler: Handler): () => void {
  handlers.set(id, handler);
  return () => {
    if (handlers.get(id) === handler) handlers.delete(id);
  };
}

export function runCommand(id: CommandId): void {
  const now = performance.now();
  const prev = lastRun.get(id) ?? -Infinity;
  if (now - prev < DEDUPE_MS) return;
  lastRun.set(id, now);
  const h = handlers.get(id);
  if (!h) return;
  Promise.resolve(h()).catch((e: unknown) => {
    console.error(`Command ${id} failed`, e);
    window.alert(e instanceof Error ? e.message : String(e));
  });
}

interface Shortcut {
  key: string;
  mod: boolean;
  shift?: boolean;
  /** Allowed while typing in a text field. */
  inText?: boolean;
}

const SHORTCUTS: ReadonlyArray<[Shortcut, CommandId]> = [
  [{ key: "n", mod: true }, "new"],
  [{ key: "o", mod: true, inText: true }, "open"],
  [{ key: "s", mod: true, inText: true }, "save"],
  [{ key: "s", mod: true, shift: true, inText: true }, "saveAs"],
  [{ key: "z", mod: true }, "undo"],
  [{ key: "z", mod: true, shift: true }, "redo"],
  [{ key: "y", mod: true }, "redo"],
  [{ key: "Enter", mod: true }, "present"],
  [{ key: "Enter", mod: true, shift: true }, "presenter"],
  [{ key: "m", mod: true, shift: true }, "newSlide"],
  [{ key: "e", mod: true, shift: true }, "exportPdf"],
];

function isTyping(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA");
}

export function matchShortcut(e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey">, typing: boolean): CommandId | null {
  const mod = e.metaKey || e.ctrlKey;
  for (const [s, id] of SHORTCUTS) {
    if (s.key.toLowerCase() !== e.key.toLowerCase()) continue;
    if (s.mod !== mod || Boolean(s.shift) !== e.shiftKey) continue;
    if (typing && !s.inText) continue;
    return id;
  }
  return null;
}

export function installShortcutListener(): () => void {
  const onKey = (e: KeyboardEvent) => {
    const id = matchShortcut(e, isTyping(e.target));
    if (!id || !handlers.has(id)) return;
    e.preventDefault();
    runCommand(id);
  };
  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}
