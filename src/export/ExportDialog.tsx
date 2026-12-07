/** Export to MP4: choose resolution and file, check ffmpeg, show progress. */
import { useEffect, useState } from "react";
import { isTauri, isMac } from "../platform";
import { useApp } from "../state/store";
import { useMedia } from "../library/actions";
import { pickSavePath } from "../io/dialogs";
import { setSetting } from "../io/settings";
import { dirname } from "../model/paths";
import { formatDuration } from "../library/logic";
import { totalDurationMs } from "../model/project";
import { cancelExport, findFfmpeg, runExport, useExport, type FfmpegInfo } from "./run";

const INSTALL_HELP = isMac
  ? "Install it with Homebrew (brew install ffmpeg) or download it from ffmpeg.org, then press Check again."
  : navigator.userAgent.includes("Windows")
    ? "Install it with winget install ffmpeg (or download a build from ffmpeg.org), then press Check again."
    : "Install it with your package manager (for example sudo apt install ffmpeg), then press Check again.";

export function ExportDialog() {
  const open = useExport((s) => s.open);
  const phase = useExport((s) => s.phase);
  const project = useApp((s) => s.project);
  const filePath = useApp((s) => s.filePath);
  const update = useApp((s) => s.update);
  const missing = useMedia((s) => s.missing);
  const [ff, setFf] = useState<FfmpegInfo | null | "checking">("checking");
  const [output, setOutput] = useState<string | null>(null);

  const check = () => {
    setFf("checking");
    void findFfmpeg()
      .then(setFf)
      .catch(() => setFf(null));
  };
  useEffect(() => {
    if (open && isTauri) check();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") useExport.getState().phase.kind !== "running" && useExport.setState({ open: false, phase: { kind: "idle" } });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;
  const close = () => phase.kind !== "running" && useExport.setState({ open: false, phase: { kind: "idle" } });
  const res = project.settings.exportResolution;
  const running = phase.kind === "running";

  const chooseOutput = async () => {
    const base = `${project.name.trim() || "Slideshow"}.mp4`;
    const p = await pickSavePath(filePath ? `${dirname(filePath)}/${base}` : base, [{ name: "MP4 video", extensions: ["mp4"] }]);
    if (p) setOutput(p.toLowerCase().endsWith(".mp4") ? p : `${p}.mp4`);
    return p;
  };
  const start = async () => {
    if (!ff || ff === "checking") return;
    const out = output ?? (await chooseOutput());
    if (!out) return;
    await runExport(project, filePath, out.toLowerCase().endsWith(".mp4") ? out : `${out}.mp4`, ff);
  };
  const chooseFfmpeg = async () => {
    const { open: pick } = await import("@tauri-apps/plugin-dialog");
    const p = await pick({ multiple: false, directory: false });
    if (typeof p === "string") {
      await setSetting("ffmpegPath", p);
      check();
    }
  };
  const reveal = async (path: string) => {
    const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
    await revealItemInDir(path);
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal" role="dialog" aria-label="Export video">
        <h2>Export video</h2>
        {!isTauri ? (
          <p className="muted">Exporting needs the desktop app.</p>
        ) : (
          <>
            <p className="muted small">
              {project.items.length - missing.size} items · {formatDuration(totalDurationMs(project))} · H.264 MP4, 30 fps
              {project.settings.shuffle ? " · in library order (shuffle is not applied)" : ""}
            </p>
            {missing.size > 0 && <p className="error small">{missing.size} missing files will be left out.</p>}

            <div className="field">
              <span>Resolution</span>
              <div className="segmented">
                {(["1080p", "4k"] as const).map((r) => (
                  <button key={r} type="button" disabled={running} className={res === r ? "on" : ""} onClick={() => update((d) => void (d.settings.exportResolution = r))}>
                    {r === "4k" ? "4K (3840×2160)" : "1080p (1920×1080)"}
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <span>Save to</span>
              <div className="row nowrap">
                <span className="path" title={output ?? ""}>
                  {output ? (output.split(/[\\/]/).pop() ?? output) : "Choose when you export"}
                </span>
                <button type="button" disabled={running} onClick={() => void chooseOutput()}>
                  Choose…
                </button>
              </div>
            </div>
            <div className="field">
              <span>ffmpeg</span>
              {ff === "checking" ? (
                <span className="muted">Looking for ffmpeg…</span>
              ) : ff ? (
                <span className="small" title={ff.path}>
                  {ff.version} · {ff.encoder}
                </span>
              ) : (
                <div className="ffmpeg-missing">
                  <p className="error">ffmpeg was not found. Slidr uses it to make videos.</p>
                  <p className="muted small">{INSTALL_HELP}</p>
                  <div className="row">
                    <button type="button" onClick={check}>
                      Check again
                    </button>
                    <button type="button" onClick={() => void chooseFfmpeg()}>
                      Choose ffmpeg…
                    </button>
                  </div>
                </div>
              )}
            </div>

            {phase.kind === "running" && (
              <div className="progress-block">
                <div className="progress">
                  <span style={{ width: `${Math.round(phase.fraction * 100)}%` }} />
                </div>
                <p className="small muted">
                  {phase.label} — {Math.round(phase.fraction * 100)}%
                </p>
              </div>
            )}
            {phase.kind === "done" && (
              <p className="small">
                Exported in {formatDuration(phase.seconds * 1000)}.{" "}
                <button type="button" className="link" onClick={() => void reveal(phase.output)}>
                  {isMac ? "Show in Finder" : "Show in folder"}
                </button>
              </p>
            )}
            {phase.kind === "failed" && <pre className="error small export-error">{phase.message}</pre>}
            {phase.kind === "cancelled" && <p className="muted small">Export cancelled.</p>}
          </>
        )}
        <div className="row modal-actions">
          {running ? (
            <button type="button" onClick={() => void cancelExport()}>
              Cancel export
            </button>
          ) : (
            <>
              <button type="button" onClick={close}>
                Close
              </button>
              {isTauri && (
                <button type="button" className="primary" disabled={!ff || ff === "checking" || project.items.length === missing.size} onClick={() => void start()}>
                  Export
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
