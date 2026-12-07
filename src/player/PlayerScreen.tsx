/** The player inside the main window (same display) and the standalone player window. */
import { useCallback, useEffect, useState } from "react";
import { parseProject } from "../model/format";
import type { Project } from "../model/project";
import { useApp } from "../state/store";
import { useMedia } from "../library/actions";
import { enterFullscreen, type PlayerLoad } from "./host";
import { Player } from "./Player";

function useFullscreen() {
  useEffect(() => {
    let restore: (() => void) | undefined;
    let dead = false;
    void enterFullscreen().then((r) => (dead ? r() : (restore = r)));
    return () => {
      dead = true;
      restore?.();
    };
  }, []);
}

export function PlayerScreen() {
  const project = useApp((s) => s.project);
  const filePath = useApp((s) => s.filePath);
  const start = useApp((s) => s.playStart);
  const missing = useMedia((s) => s.missing);
  const exit = useCallback(() => useApp.getState().setMode("library"), []);
  useFullscreen();
  return <Player project={project} filePath={filePath} start={start} missing={missing} onExit={exit} />;
}

/** Root of the separate player window opened on another display. */
export function PlayerWindowApp() {
  const [load, setLoad] = useState<{ project: Project; filePath: string | null; start: number; missing: Set<string> } | null>(null);
  useFullscreen();
  useEffect(() => {
    let off: (() => void) | undefined;
    void (async () => {
      const { listen, emit } = await import("@tauri-apps/api/event");
      off = await listen<PlayerLoad>("player:load", (e) => {
        try {
          setLoad({ project: parseProject(e.payload.project), filePath: e.payload.filePath, start: e.payload.start, missing: new Set(e.payload.missing) });
        } catch (err) {
          console.error(err);
          void close();
        }
      });
      await emit("player:ready");
    })();
    return () => off?.();
  }, []);
  const close = useCallback(async () => {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().close();
  }, []);
  if (!load) return <div className="player" />;
  return <Player project={load.project} filePath={load.filePath} start={load.start} missing={load.missing} onExit={() => void close()} />;
}
