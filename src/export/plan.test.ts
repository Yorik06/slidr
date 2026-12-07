import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createProject, type MediaItem } from "../model/project";
import { newItem } from "../library/logic";
import { planExport, segmentLengths, type ExportInput, type ExportItem } from "./plan";

function item(name: string, patch: Partial<MediaItem> = {}): MediaItem {
  return { ...newItem({ path: `/m/${name}`, name, size: 1, modifiedMs: 0 }, null)!, ...patch };
}

function input(items: ExportItem[], patch: Partial<ExportInput> = {}): ExportInput {
  const s = createProject().settings;
  return { items, settings: s, width: 1920, height: 1080, encoder: "libx264", tempDir: "/tmp/x", output: "/out/show.mp4", musicPath: null, ...patch };
}

const ex = (name: string, durationMs: number, p: Partial<ExportItem> = {}): ExportItem => ({ item: item(name), path: `/m/${name}`, durationMs, audio: false, captionPng: null, ...p });

describe("export plan", () => {
  it("extends every segment but the last by the transition", () => {
    expect(segmentLengths([ex("a.jpg", 5000), ex("b.jpg", 3000), ex("c.jpg", 4000)], 900)).toEqual([5900, 3900, 4000]);
  });

  it("joins with xfade at offsets that keep each item's display time", () => {
    const plan = planExport(input([ex("a.jpg", 5000), ex("b.jpg", 3000), ex("c.jpg", 4000)]));
    expect(plan.totalMs).toBe(12_000);
    const join = plan.steps.at(-1)!;
    const fc = join.args[join.args.indexOf("-filter_complex") + 1]!;
    expect(fc).toContain("xfade=transition=fade:duration=0.900:offset=5.000");
    expect(fc).toContain("xfade=transition=fade:duration=0.900:offset=8.000");
    expect(fc).toContain("acrossfade=d=0.900");
    expect(join.outMs).toBe(12_000);
    expect(join.args.at(-1)).toBe("/out/show.mp4");
  });

  it("concatenates losslessly without transitions", () => {
    const s = { ...createProject().settings, transition: "none" as const };
    const plan = planExport(input([ex("a.jpg", 1000), ex("b.jpg", 2000)], { settings: s }));
    expect(plan.files[0]!.contents).toBe("file '/tmp/x/seg-0001.mp4'\nfile '/tmp/x/seg-0002.mp4'\n");
    expect(plan.steps.at(-1)!.args).toEqual(expect.arrayContaining(["-f", "concat", "-c", "copy"]));
  });

  it("joins big shows in chunks", () => {
    const items = Array.from({ length: 30 }, (_, i) => ex(`p${i}.jpg`, 1000));
    const plan = planExport(input(items));
    const joins = plan.steps.filter((s) => s.label === "Joining clips");
    expect(joins).toHaveLength(4); // 12 + 12 + 6, then the 3 chunks
    expect(joins.at(-1)!.outMs).toBe(30_000);
    expect(Math.max(...joins.map((j) => j.args.filter((a) => a === "-i").length))).toBeLessThanOrEqual(12);
  });

  it("frames, captions and silences each segment", () => {
    const vid = ex("v.mov", 4000, { item: item("v.mov", { kind: "video", video: { mode: "loop", seconds: 4, muted: false }, fit: "fill" }), audio: true });
    const img = ex("a.jpg", 5000, { captionPng: "/tmp/x/cap-1.png" });
    const plan = planExport(input([img, vid]));
    const [s1, s2] = plan.steps;
    const fc1 = s1!.args[s1!.args.indexOf("-filter_complex") + 1]!;
    expect(fc1).toContain("boxblur"); // show default: blurred background
    expect(fc1).toContain("zoompan="); // Ken Burns
    expect(fc1).toContain("[base][1:v]overlay=0:0"); // caption
    expect(s1!.args).toContain("anullsrc=r=48000:cl=stereo");
    const fc2 = s2!.args[s2!.args.indexOf("-filter_complex") + 1]!;
    expect(s2!.args.slice(0, 7)).toEqual(["-y", "-stream_loop", "-1", "-t", "4.000", "-i", "/m/v.mov"]);
    expect(fc2).toContain("crop=1920:1080");
    expect(fc2).toContain("[0:a]aresample");
    expect(s2!.args).not.toContain("anullsrc=r=48000:cl=stereo");
  });

  it("mixes looping music under the video sound", () => {
    const plan = planExport(input([ex("a.jpg", 3000), ex("b.jpg", 3000)], { musicPath: "/music/song.mp3" }));
    const last = plan.steps.at(-1)!;
    expect(last.args).toEqual(expect.arrayContaining(["-stream_loop", "-1", "-i", "/music/song.mp3", "-c:v", "copy", "-t", "6.000"]));
    expect(last.args.join(" ")).toContain("sidechaincompress");
    expect(plan.steps.at(-2)!.args.at(-1)).toBe("/tmp/x/joined.mp4");
  });

  it("uses hardware encoders by bitrate", () => {
    const plan = planExport(input([ex("a.jpg", 1000)], { encoder: "h264_videotoolbox", height: 2160, width: 3840 }));
    expect(plan.steps[0]!.args).toEqual(expect.arrayContaining(["-c:v", "h264_videotoolbox", "-b:v", "40M"]));
  });
});

// ---- Integration: run the plan with the real ffmpeg (skipped when it isn't installed) ----

function ffmpegPath(): string | null {
  for (const p of [process.env.SLIDR_FFMPEG, "/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"]) {
    if (!p) continue;
    try {
      execFileSync(p, ["-version"], { stdio: "ignore" });
      return p;
    } catch {
      // try the next one
    }
  }
  return null;
}
const ffmpeg = ffmpegPath();
const FIX = path.join(process.cwd(), "e2e", "fixtures");

function probe(file: string): { ms: number; video: string; audio: boolean } {
  let err = "";
  try {
    execFileSync(ffmpeg!, ["-hide_banner", "-i", file], { stdio: ["ignore", "ignore", "pipe"] });
  } catch (e) {
    err = String((e as { stderr: Buffer }).stderr);
  }
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(err)!;
  return { ms: (Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3])) * 1000, video: /Video: .*?(\d{3,4}x\d{3,4})/.exec(err)?.[1] ?? "", audio: /Audio:/.test(err) };
}

function run(plan: ReturnType<typeof planExport>) {
  for (const f of plan.files) writeFileSync(f.path, f.contents);
  for (const s of plan.steps) execFileSync(ffmpeg!, ["-hide_banner", "-loglevel", "error", "-nostdin", ...s.args], { stdio: ["ignore", "ignore", "pipe"] });
}

describe.skipIf(!ffmpeg)("export with ffmpeg", () => {
  it(
    "renders photos, a video, captions, transitions and music to an MP4 of the right length",
    () => {
      const dir = mkdtempSync(path.join(tmpdir(), "slidr-export-test-"));
      try {
        const cap = path.join(dir, "cap.png");
        execFileSync(ffmpeg!, ["-loglevel", "error", "-f", "lavfi", "-i", "color=c=white@0.0:s=640x360,format=rgba,drawbox=x=170:y=290:w=300:h=40:color=black@0.5:t=fill", "-frames:v", "1", cap]);
        const music = path.join(dir, "music.m4a");
        execFileSync(ffmpeg!, ["-loglevel", "error", "-f", "lavfi", "-i", "sine=f=330:d=2", "-c:a", "aac", music]);
        const clip = item("clip.mp4", { kind: "video", video: { mode: "full", seconds: 10, muted: false } });
        const items: ExportItem[] = [
          { item: item("sunset.jpg"), path: path.join(FIX, "sunset.jpg"), durationMs: 1000, audio: false, captionPng: cap },
          { item: item("forest.png", { fit: "fit" }), path: path.join(FIX, "forest.png"), durationMs: 1000, audio: false, captionPng: null },
          { item: clip, path: path.join(FIX, "clip.mp4"), durationMs: 3000, audio: true, captionPng: null },
          { item: item("fractal.jpg", { fit: "fill" }), path: path.join(FIX, "fractal.jpg"), durationMs: 1000, audio: false, captionPng: null },
        ];
        const out = path.join(dir, "show.mp4");
        const settings = { ...createProject().settings, transitionMs: 400 };
        run(planExport({ items, settings, width: 640, height: 360, encoder: "libx264", tempDir: dir, output: out, musicPath: music }));
        const p = probe(out);
        expect(p.video).toBe("640x360");
        expect(p.audio).toBe(true);
        expect(Math.abs(p.ms - 6000)).toBeLessThan(150);

        const plain = path.join(dir, "plain.mp4");
        run(planExport({ items, settings: { ...settings, transition: "none", kenBurns: false }, width: 640, height: 360, encoder: "libx264", tempDir: dir, output: plain, musicPath: null }));
        expect(Math.abs(probe(plain).ms - 6000)).toBeLessThan(150);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    120_000,
  );
});
