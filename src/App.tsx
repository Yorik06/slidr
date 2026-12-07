import { useEffect } from "react";
import { installShortcutListener, registerCommand } from "./commands";
import { useApp } from "./state/store";
import { checkRecovery, installCloseGuard, installOpenFileListener, newShow, openProject, saveProject, saveProjectAs, startAutosave, startTitleSync } from "./io/files";
import { installAppMenu } from "./menu/appMenu";
import { Library } from "./library/Library";
import { PlayerScreen } from "./player/PlayerScreen";
import { play } from "./player/host";
import { ExportDialog } from "./export/ExportDialog";
import { useExport } from "./export/run";
import { GitHubDialog, useGitHubDialog } from "./github/GitHubDialog";
import { addMediaDialog, relinkMissing, removeSelected, startMissingWatch } from "./library/actions";

function isTextField(el: Element | null): boolean {
  return el instanceof HTMLElement && (el.isContentEditable || el.tagName === "INPUT" || el.tagName === "TEXTAREA");
}

/** The native menu owns ⌘Z/⌘A, so text fields get theirs through execCommand. */
function editCommand(kind: "undo" | "redo" | "selectAll", fallback: () => void) {
  if (isTextField(document.activeElement)) document.execCommand(kind);
  else fallback();
}

function useInstall(install: () => Promise<() => void> | (() => void)) {
  useEffect(() => {
    let off: (() => void) | undefined;
    let dead = false;
    void Promise.resolve(install()).then((f) => {
      if (dead) f();
      else off = f;
    });
    return () => {
      dead = true;
      off?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

function useCoreCommands() {
  useEffect(() => {
    const offs = [
      registerCommand("undo", () => editCommand("undo", () => useApp.getState().undo())),
      registerCommand("redo", () => editCommand("redo", () => useApp.getState().redo())),
      registerCommand("selectAll", () => editCommand("selectAll", () => useApp.getState().select(useApp.getState().project.items.map((i) => i.id)))),
      registerCommand("new", newShow),
      registerCommand("open", openProject),
      registerCommand("save", async () => void (await saveProject())),
      registerCommand("saveAs", async () => void (await saveProjectAs())),
      registerCommand("addMedia", addMediaDialog),
      registerCommand("removeSelected", () => void (isTextField(document.activeElement) || removeSelected())),
      registerCommand("relink", relinkMissing),
      registerCommand("play", () => play()),
      registerCommand("github", () => useGitHubDialog.setState({ open: true })),
      registerCommand("exportVideo", () => {
        if (useApp.getState().project.items.length) useExport.setState({ open: true, phase: { kind: "idle" } });
      }),
      installShortcutListener(),
    ];
    return () => offs.forEach((off) => off());
  }, []);
}

export function App() {
  useCoreCommands();
  useInstall(startAutosave);
  useInstall(startTitleSync);
  useInstall(installCloseGuard);
  useInstall(installAppMenu);
  useInstall(startMissingWatch);
  useInstall(installOpenFileListener);
  useInstall(async () => {
    await checkRecovery();
    return () => undefined;
  });
  const mode = useApp((s) => s.mode);
  return (
    <>
      <Library />
      <ExportDialog />
      <GitHubDialog />
      {mode === "play" && <PlayerScreen />}
    </>
  );
}
