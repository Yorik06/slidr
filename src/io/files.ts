/**
 * Document lifecycle: new, open, save, save as, recent files, autosave and crash recovery.
 */
import { FILE_EXTENSION, baseName, ensureExtension, parseProject, rebaseProject, serializeProject, suggestedFileName } from "../model/format";
import { createProject, type Project } from "../model/project";
import { isTauri } from "../platform";
import { selectIsDirty, useApp } from "../state/store";
import { setStatus, timeNow } from "../state/status";
import { confirmDialog, errorDialog, pickOpenPath, pickSavePath } from "./dialogs";
import { downloadBlob, fileExists, readTextFile, removeFile, writeTextFile } from "./fs";
import { addRecentFile, getSetting, removeRecentFile } from "./settings";

const FILTERS = [{ name: "Slidr show", extensions: [FILE_EXTENSION] }];
const AUTOSAVE_DELAY_MS = 2500;

export function displayName(): string {
  const { filePath, project } = useApp.getState();
  return filePath ? baseName(filePath) : project.name || "Untitled show";
}

/** Ask before throwing away unsaved changes. Returns true if it is OK to continue. */
export async function confirmDiscard(action: string): Promise<boolean> {
  const st = useApp.getState();
  if (!selectIsDirty(st)) return true;
  if (st.filePath) {
    // Saved projects are simply saved first.
    return saveProject();
  }
  return confirmDialog(`"${displayName()}" has unsaved changes. Discard them and ${action}?`, { okLabel: "Discard", cancelLabel: "Cancel" });
}

export async function newShow(): Promise<void> {
  if (!(await confirmDiscard("create a new show"))) return;
  useApp.getState().loadProject(createProject(), null);
  await clearRecovery();
  setStatus("New project");
}

export function loadFromText(text: string, path: string | null): Project {
  const project = parseProject(text);
  useApp.getState().loadProject(project, path);
  return project;
}

export async function openProjectAt(path: string): Promise<void> {
  if (!(await confirmDiscard("open another show"))) return;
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

export async function openProject(): Promise<void> {
  if (isTauri) {
    const path = await pickOpenPath(FILTERS);
    if (path) await openProjectAt(path);
    return;
  }
  if (!(await confirmDiscard("open another show"))) return;
  const file = await pickBrowserFile();
  if (!file) return;
  try {
    loadFromText(await file.text(), null);
    setStatus(`Opened ${file.name}`);
  } catch (e) {
    await errorDialog(e instanceof Error ? e.message : String(e));
  }
}

async function writeProject(path: string, project: Project): Promise<void> {
  await writeTextFile(path, serializeProject(project));
}

export async function saveProjectAs(): Promise<boolean> {
  const { project } = useApp.getState();
  if (!isTauri) {
    downloadBlob(suggestedFileName(project.name), new Blob([serializeProject(project)], { type: "application/json" }));
    useApp.getState().markSaved(suggestedFileName(project.name), project);
    return true;
  }
  const picked = await pickSavePath(suggestedFileName(project.name), FILTERS);
  if (!picked) return false;
  const path = ensureExtension(picked);
  // Media paths are stored relative to the project file, so re-point them for the new location.
  const oldPath = useApp.getState().filePath;
  const rebased = rebaseProject(project, oldPath, path);
  try {
    await writeProject(path, rebased);
  } catch (e) {
    await errorDialog(String(e));
    return false;
  }
  if (rebased === project || JSON.stringify(rebased) === JSON.stringify(project)) useApp.getState().markSaved(path, project);
  else useApp.getState().loadProject(rebased, path);
  await addRecentFile(path);
  await clearRecovery();
  setStatus(`Saved ${timeNow()}`);
  return true;
}

export async function saveProject(): Promise<boolean> {
  const { filePath, project } = useApp.getState();
  if (!filePath || !isTauri) return saveProjectAs();
  try {
    await writeProject(filePath, project);
  } catch (e) {
    await errorDialog(String(e));
    return false;
  }
  useApp.getState().markSaved(filePath, project);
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
 * Autosave after a short pause in editing. Projects with a file are saved in place (if the
 * "Autosave" setting is on); unsaved projects go to a recovery file in the app data folder.
 */
export function startAutosave(): () => void {
  if (!isTauri) return () => undefined;
  let timer: number | undefined;
  let running = false;
  const run = async () => {
    if (running) return;
    const st = useApp.getState();
    if (!selectIsDirty(st) || st.mode !== "library") return;
    running = true;
    const project = st.project;
    try {
      if (st.filePath && (await getSetting("autosave"))) {
        await writeProject(st.filePath, project);
        // Only mark clean if this is still the file being edited.
        if (useApp.getState().filePath === st.filePath) useApp.getState().markSaved(st.filePath, project);
        setStatus(`Autosaved ${timeNow()}`);
      } else {
        await writeProject(await recoveryPath(), project);
        setStatus(st.filePath ? `Unsaved changes (recovery copy ${timeNow()})` : `Recovery copy saved ${timeNow()}`);
      }
    } catch (e) {
      setStatus(`Autosave failed: ${String(e)}`, "error");
    } finally {
      running = false;
    }
  };
  const unsub = useApp.subscribe((s, prev) => {
    if (s.project === prev.project) return;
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
    const project = parseProject(await readTextFile(path));
    const ok = await confirmDialog(`Slidr found unsaved changes to "${project.name}" from a previous session. Restore them?`, {
      okLabel: "Restore",
      cancelLabel: "Discard",
    });
    if (ok) {
      // Loaded as an unsaved project so the user chooses where to save it.
      const st = useApp.getState();
      st.loadProject(project, null);
      useApp.setState({ savedProject: createProject() });
      setStatus("Restored unsaved project. Save it to keep it.");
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
    const st = useApp.getState();
    const title = `${displayName()}${selectIsDirty(st) ? " •" : ""} — Slidr`;
    if (title === last) return;
    last = title;
    document.title = title;
    if (isTauri) {
      void import("@tauri-apps/api/window").then(({ getCurrentWindow }) => getCurrentWindow().setTitle(title));
    }
  };
  apply();
  return useApp.subscribe(apply);
}

/** Save or confirm before the main window closes. */
export async function installCloseGuard(): Promise<() => void> {
  if (!isTauri) {
    const handler = (e: BeforeUnloadEvent) => {
      if (selectIsDirty(useApp.getState())) e.preventDefault();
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

/** Shows opened from Finder/Explorer (double-click, "Open With", or a path argument). */
export async function installOpenFileListener(): Promise<() => void> {
  if (!isTauri) return () => undefined;
  const { listen } = await import("@tauri-apps/api/event");
  const { invoke } = await import("@tauri-apps/api/core");
  const unlisten = await listen<string>("slidr://open-file", (e) => void openProjectAt(e.payload));
  const pending = await invoke<string | null>("take_pending_open");
  if (pending) await openProjectAt(pending);
  return unlisten;
}
