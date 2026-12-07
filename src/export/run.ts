/** Runs an export: probes media, draws captions, then runs the ffmpeg plan step by step. */
import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { itemDurationMs, type Project } from "../model/project";
import { absolutePath } from "../library/logic";
import { useMedia } from "../library/actions";
import { writeBinaryFile, writeTextFile, removeFile } from "../io/fs";
import { getSetting } from "../io/settings";
import { newId } from "../model/ids";
import { planExport, RESOLUTIONS, type ExportItem } from "./plan";

export interface FfmpegInfo {
  path: string;
  version: string;
  encoder: string;
}

export type ExportPhase =
  | { kind: "idle" }
  | { kind: "running"; label: string; fraction: number; job: string }
  | { kind: "done"; output: string; seconds: number }
  | { kind: "failed"; message: string }
  | { kind: "cancelled" };

export const useExport = create<{ open: boolean; phase: ExportPhase }>()(() => ({ open: false, phase: { kind: "idle" } }));

export async function findFfmpeg(): Promise<FfmpegInfo | null> {
  return invoke<FfmpegInfo | null>("find_ffmpeg", { custom: (await getSetting("ffmpegPath")) || null });
}

/** Caption drawn as the player shows it, on a transparent frame at output size. */
async function captionPng(text: string, width: number, height: number): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  const size = Math.round(height * 0.032);
  ctx.font = `500 ${size}px -apple-system, "Segoe UI", system-ui, sans-serif`;
  const maxW = width * 0.8 - size * 2;
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      const t = line ? `${line} ${word}` : word;
      if (ctx.measureText(t).width > maxW && line) {
        lines.push(line);
        line = word;
      } else line = t;
    }
    lines.push(line);
  }
  const lh = size * 1.3;
  const boxW = Math.min(width * 0.8, Math.max(...lines.map((l) => ctx.measureText(l).width)) + size * 1.4);
  const boxH = lines.length * lh + size * 0.6;
  const x = (width - boxW) / 2;
  const y = height * 0.93 - boxH;
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.beginPath();
  ctx.roundRect(x, y, boxW, boxH, size * 0.4);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.shadowBlur = 3;
  lines.forEach((l, i) => ctx.fillText(l, width / 2, y + size * 0.3 + lh * (i + 0.5)));
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Cannot draw caption"))), "image/png"));
  return new Uint8Array(await blob.arrayBuffer());
}

let cancelled = false;

export async function cancelExport(): Promise<void> {
  const p = useExport.getState().phase;
  cancelled = true;
  if (p.kind === "running") await invoke("cancel_ffmpeg", { job: p.job });
}

export async function runExport(project: Project, filePath: string | null, output: string, ff: FfmpegInfo): Promise<void> {
  cancelled = false;
  const job = newId("x");
  const set = (label: string, fraction: number) => useExport.setState({ phase: { kind: "running", label, fraction, job } });
  set("Getting ready…", 0);
  const { width, height } = RESOLUTIONS[project.settings.exportResolution];
  const missing = useMedia.getState().missing;
  const tempDir = await invoke<string>("export_temp_dir");
  let unlisten: (() => void) | undefined;
  const started = performance.now();
  try {
    const items: ExportItem[] = [];
    const usable = project.items.filter((i) => !missing.has(i.id));
    if (!usable.length) throw new Error("None of the show’s files can be found.");
    for (const [n, item] of usable.entries()) {
      if (cancelled) throw new Error("cancelled");
      set(`Reading ${item.name}`, 0);
      const path = absolutePath(item.src, filePath);
      let durationMs = itemDurationMs(item, project.settings) ?? 0;
      let audio = false;
      if (item.kind === "video") {
        const probe = await invoke<{ durationMs: number | null; hasAudio: boolean }>("probe_media", { path });
        const len = probe.durationMs ?? item.durationMs ?? 0;
        durationMs = item.video.mode === "full" ? len : item.video.mode === "first" ? Math.min(item.video.seconds * 1000, len || Infinity) : item.video.seconds * 1000;
        audio = probe.hasAudio && !item.video.muted;
        if (durationMs < 100) throw new Error(`Can’t read the length of ${item.name}.`);
      }
      let cap: string | null = null;
      if (project.settings.showCaptions && item.caption.trim()) {
        cap = `${tempDir}/cap-${n + 1}.png`;
        await writeBinaryFile(cap, await captionPng(item.caption.trim(), width, height));
      }
      items.push({ item, path, durationMs, audio, captionPng: cap });
    }
    const music = project.settings.music && !useMedia.getState().musicMissing ? absolutePath(project.settings.music, filePath) : null;
    const plan = planExport({ items, settings: project.settings, width, height, encoder: ff.encoder, tempDir, output, musicPath: music });
    for (const f of plan.files) await writeTextFile(f.path, f.contents);

    const totalWork = plan.steps.reduce((t, s) => t + s.outMs, 0);
    let done = 0;
    let current = plan.steps[0]!;
    const { listen } = await import("@tauri-apps/api/event");
    unlisten = await listen<{ job: string; outMs: number }>("export:progress", (e) => {
      if (e.payload.job !== job) return;
      set(current.label, Math.min(1, (done + Math.min(e.payload.outMs, current.outMs)) / totalWork));
    });
    for (const step of plan.steps) {
      if (cancelled) throw new Error("cancelled");
      current = step;
      set(step.label, done / totalWork);
      await invoke("run_ffmpeg", { job, args: step.args });
      done += step.outMs;
    }
    useExport.setState({ phase: { kind: "done", output, seconds: Math.round((performance.now() - started) / 1000) } });
  } catch (e) {
    await removeFile(output).catch(() => undefined);
    if (cancelled) useExport.setState({ phase: { kind: "cancelled" } });
    else useExport.setState({ phase: { kind: "failed", message: e instanceof Error ? e.message : String(e) } });
  } finally {
    unlisten?.();
    await invoke("remove_temp_dir", { path: tempDir }).catch(() => undefined);
  }
}
