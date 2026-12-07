/**
 * Document lifecycle: new, open, save, save as, recent files, autosave and crash recovery.
 */
import { createDeck } from "../model/factory";
import { FILE_EXTENSION, baseName, ensureExtension, parseDeck, serializeDeck, suggestedFileName } from "../model/format";
import type { Deck } from "../model/schema";
import { isTauri } from "../platform";
import { selectIsDirty, useEditor } from "../state/store";
import { setStatus, timeNow } from "../state/status";
import { confirmDialog, errorDialog, pickOpenPath, pickSavePath } from "./dialogs";
import { downloadBlob, fileExists, readTextFile, removeFile, writeTextFile } from "./fs";
import { addRecentFile, getSetting, removeRecentFile } from "./settings";

const FILTERS = [{ name: "Slidr deck", extensions: [FILE_EXTENSION] }];
const AUTOSAVE_DELAY_MS = 2500;

export function displayName(): string {
  const { filePath, deck } = useEditor.getState();
  return filePath ? baseName(filePath) : deck.meta.title || "Untitled deck";
}

/** Ask before throwing away unsaved changes. Returns true if it is OK to continue. */
export async function confirmDiscard(action: string): Promise<boolean> {
  const st = useEditor.getState();
  if (!selectIsDirty(st)) return true;
  if (st.filePath) {
    // Saved decks are simply saved first.
    return saveDeck();
  }
  return confirmDialog(`"${displayName()}" has unsaved changes. Discard them and ${action}?`, { okLabel: "Discard", cancelLabel: "Cancel" });
}

export async function newDeck(): Promise<void> {
  if (!(await confirmDiscard("create a new deck"))) return;
  useEditor.getState().loadDeck(createDeck(), null);
  await clearRecovery();
  setStatus("New deck");
}

export function loadFromText(text: string, path: string | null): Deck {
  const deck = parseDeck(text);
  useEditor.getState().loadDeck(deck, path);
  return deck;
}

export async function openDeckAt(path: string): Promise<void> {
  if (!(await confirmDiscard("open another deck"))) return;
  try {
    loadFromText(await readTextFile(path), path);
    await addRecentFile(path);
    setStatus(`Opened ${baseName(path)}`);
  } catch (e) {
    if (!(await fileExists(path).catch(() => false))) await removeRecentFile(path);
    await errorDialog(`Could not open ${baseName(path)}.\n\n${e instanceof Error ? e.message : String(e)}`);
  }
}

function pickBrowserFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = `.${FILE_EXTENSION},application/json`;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

export async function openDeck(): Promise<void> {
  if (isTauri) {
    const path = await pickOpenPath(FILTERS);
    if (path) await openDeckAt(path);
    return;
  }
  if (!(await confirmDiscard("open another deck"))) return;
  const file = await pickBrowserFile();
  if (!file) return;
  try {
    loadFromText(await file.text(), null);
    setStatus(`Opened ${file.name}`);
  } catch (e) {
    await errorDialog(e instanceof Error ? e.message : String(e));
  }
}

async function writeDeck(path: string, deck: Deck): Promise<void> {
  await writeTextFile(path, serializeDeck(deck));
}

export async function saveDeckAs(): Promise<boolean> {
  const { deck } = useEditor.getState();
  if (!isTauri) {
    downloadBlob(suggestedFileName(deck.meta.title), new Blob([serializeDeck(deck)], { type: "application/json" }));
    useEditor.getState().markSaved(suggestedFileName(deck.meta.title), deck);
    return true;
  }
  const picked = await pickSavePath(suggestedFileName(deck.meta.title), FILTERS);
  if (!picked) return false;
  const path = ensureExtension(picked);
  try {
    await writeDeck(path, deck);
  } catch (e) {
    await errorDialog(String(e));
    return false;
  }
  useEditor.getState().markSaved(path, deck);
  await addRecentFile(path);
  await clearRecovery();
  setStatus(`Saved ${timeNow()}`);
  return true;
}

export async function saveDeck(): Promise<boolean> {
  const { filePath, deck } = useEditor.getState();
  if (!filePath || !isTauri) return saveDeckAs();
  try {
    await writeDeck(filePath, deck);
  } catch (e) {
    await errorDialog(String(e));
    return false;
  }
  useEditor.getState().markSaved(filePath, deck);
  await clearRecovery();
  setStatus(`Saved ${timeNow()}`);
  return true;
}

// ---- Autosave & recovery ----

async function recoveryPath(): Promise<string> {
  const { appDataDir, join } = await import("@tauri-apps/api/path");
  return join(await appDataDir(), "recovery.slidr");
}

async function clearRecovery(): Promise<void> {
  if (!isTauri) return;
  await removeFile(await recoveryPath()).catch(() => undefined);
}

/**
 * Autosave after a short pause in editing. Decks with a file are saved in place (if the
 * "Autosave" setting is on); unsaved decks go to a recovery file in the app data folder.
 */
export function startAutosave(): () => void {
  if (!isTauri) return () => undefined;
  let timer: number | undefined;
  let running = false;
  const run = async () => {
    if (running) return;
    const st = useEditor.getState();
    if (!selectIsDirty(st) || st.mode !== "edit") return;
    running = true;
    const deck = st.deck;
    try {
      if (st.filePath && (await getSetting("autosave"))) {
        await writeDeck(st.filePath, deck);
        // Only mark clean if this is still the file being edited.
        if (useEditor.getState().filePath === st.filePath) useEditor.getState().markSaved(st.filePath, deck);
        setStatus(`Autosaved ${timeNow()}`);
      } else {
        await writeDeck(await recoveryPath(), deck);
        setStatus(st.filePath ? `Unsaved changes (recovery copy ${timeNow()})` : `Recovery copy saved ${timeNow()}`);
      }
    } catch (e) {
      setStatus(`Autosave failed: ${String(e)}`, "error");
    } finally {
      running = false;
    }
  };
  const unsub = useEditor.subscribe((s, prev) => {
    if (s.deck === prev.deck) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void run(), AUTOSAVE_DELAY_MS);
  });
  return () => {
    unsub();
    window.clearTimeout(timer);
  };
}

/** On startup, offer to restore a recovery copy left by a previous session. */
export async function checkRecovery(): Promise<void> {
  if (!isTauri) return;
  const path = await recoveryPath();
  if (!(await fileExists(path))) return;
  try {
    const deck = parseDeck(await readTextFile(path));
    const ok = await confirmDialog(`Slidr found unsaved changes to "${deck.meta.title}" from a previous session. Restore them?`, {
      okLabel: "Restore",
      cancelLabel: "Discard",
    });
    if (ok) {
      // Loaded as an unsaved deck so the user chooses where to save it.
      const st = useEditor.getState();
      st.loadDeck(deck, null);
      useEditor.setState({ savedDeck: createDeck() });
      setStatus("Restored unsaved deck. Save it to keep it.");
    } else {
      await removeFile(path);
    }
  } catch {
    await removeFile(path).catch(() => undefined);
  }
}

/** Keep the window title in sync with the document name and dirty state. */
export function startTitleSync(): () => void {
  let last = "";
  const apply = () => {
    const st = useEditor.getState();
    const title = `${displayName()}${selectIsDirty(st) ? " •" : ""} — Slidr`;
    if (title === last) return;
    last = title;
    document.title = title;
    if (isTauri) {
      void import("@tauri-apps/api/window").then(({ getCurrentWindow }) => getCurrentWindow().setTitle(title));
    }
  };
  apply();
  return useEditor.subscribe(apply);
}

/** Save or confirm before the main window closes. */
export async function installCloseGuard(): Promise<() => void> {
  if (!isTauri) {
    const handler = (e: BeforeUnloadEvent) => {
      if (selectIsDirty(useEditor.getState())) e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  return getCurrentWindow().onCloseRequested(async (event) => {
    const ok = await confirmDiscard("quit");
    if (!ok) event.preventDefault();
    else await clearRecovery();
  });
}
