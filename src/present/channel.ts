/**
 * Messaging between the presenter (main window) and the audience window.
 * Tauri: app-wide events. Browser: BroadcastChannel (same origin popup).
 */
import type { Deck } from "../model/schema";
import { isTauri } from "../platform";

export type PresentMessage =
  | { type: "ready" }
  | { type: "deck"; deck: Deck }
  | { type: "goto"; index: number; black: boolean }
  | { type: "nav"; action: NavAction }
  | { type: "end" };

export type NavAction = "next" | "prev" | "first" | "last" | "black" | "end";

const EVENT = "slidr://present";

export interface Channel {
  send: (msg: PresentMessage) => void;
  close: () => void;
}

export function openChannel(onMessage: (msg: PresentMessage) => void): Channel {
  if (isTauri) {
    let unlisten: (() => void) | null = null;
    let closed = false;
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen<PresentMessage>(EVENT, (e) => onMessage(e.payload)).then((u) => {
        if (closed) u();
        else unlisten = u;
      }),
    );
    return {
      send: (msg) => void import("@tauri-apps/api/event").then(({ emit }) => emit(EVENT, msg)),
      close: () => {
        closed = true;
        unlisten?.();
      },
    };
  }
  const bc = new BroadcastChannel(EVENT);
  bc.onmessage = (e: MessageEvent<PresentMessage>) => onMessage(e.data);
  return { send: (msg) => bc.postMessage(msg), close: () => bc.close() };
}

/** Map a key press to a navigation action. Shared by all presentation views. */
export function keyToNav(key: string): NavAction | null {
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
    case "PageDown":
    case " ":
    case "Enter":
    case "n":
      return "next";
    case "ArrowLeft":
    case "ArrowUp":
    case "PageUp":
    case "Backspace":
    case "p":
      return "prev";
    case "Home":
      return "first";
    case "End":
      return "last";
    case "b":
    case "B":
    case ".":
      return "black";
    case "Escape":
      return "end";
    default:
      return null;
  }
}

export function applyNav(index: number, count: number, action: NavAction, loop = false): number {
  switch (action) {
    case "next":
      return loop && index >= count - 1 ? 0 : Math.min(index + 1, count - 1);
    case "prev":
      return Math.max(index - 1, 0);
    case "first":
      return 0;
    case "last":
      return count - 1;
    default:
      return index;
  }
}
