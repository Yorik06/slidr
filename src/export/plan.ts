/**
 * MP4 export as a list of ffmpeg steps (pure, so it is unit-tested and the same plan runs in the
 * app and in the integration test):
 *
 *  1. one segment per item, already scaled/framed/captioned, with a silent track if needed;
 *     every segment but the last is `transition` longer so neighbours can overlap;
 *  2. segments joined with xfade/acrossfade (in chunks, so huge shows don't open hundreds of
 *     decoders at once) or, without transitions, concatenated losslessly;
 *  3. background music looped, faded and mixed under the video's own sound.
 *
 * The result runs `sum(item durations)`, the same as one pass of the slideshow.
 */
import type { FitMode, MediaItem, ShowSettings, Transition } from "../model/project";
import { kenBurns } from "../player/kenburns";

export const RESOLUTIONS = { "1080p": { width: 1920, height: 1080 }, "4k": { width: 3840, height: 2160 } } as const;
export const FPS = 30;
const CHUNK = 12;

export interface ExportItem {
  item: MediaItem;
  /** Absolute path of the media file. */
  path: string;
  /** Display time in ms. */
  durationMs: number;
  /** The source video has an audio stream (and is not muted). */
  audio: boolean;
  /** Transparent PNG with the caption drawn at output size, if any. */
  captionPng: string | null;
}

export interface ExportInput {
  items: ExportItem[];
  settings: Pick<ShowSettings, "fit" | "kenBurns" | "transition" | "transitionMs" | "musicVolume">;
  width: number;
  height: number;
  encoder: string;
  tempDir: string;
  output: string;
  musicPath: string | null;
}

export interface Step {
  label: string;
  args: string[];
  /** Length of this step's output, for progress. */
  outMs: number;
}

export interface Plan {
  steps: Step[];
  /** Text files to write before running (concat lists). */
  files: Array<{ path: string; contents: string }>;
  totalMs: number;
}

const sec = (ms: number) => (Math.max(0, ms) / 1000).toFixed(3);
const join = (dir: string, name: string) => `${dir.replace(/[\\/]+$/, "")}/${name}`;
const XFADE: Record<Exclude<Transition, "none">, string> = { crossfade: "fade", slide: "slideleft", zoom: "zoomin" };

export function encoderArgs(encoder: string, height: number): string[] {
  const bitrate = height > 1080 ? "40M" : "12M";
  switch (encoder) {
    case "libx264":
      return ["-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p"];
    case "mpeg4":
      return ["-c:v", "mpeg4", "-q:v", "2", "-pix_fmt", "yuv420p"];
    default:
      return ["-c:v", encoder, "-b:v", bitrate, "-pix_fmt", "yuv420p"];
  }
}

const AUDIO_OUT = ["-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2"];

/** Filter chain that frames input `[in]` at W×H as `[out]`. */
export function fitFilter(fit: FitMode, w: number, h: number, input: string, out: string): string {
  switch (fit) {
    case "fit":
      return `[${input}]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black,setsar=1[${out}]`;
    case "fill":
      return `[${input}]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1[${out}]`;
    case "blur": {
      const bw = Math.round(w / 8 / 2) * 2;
      const bh = Math.round(h / 8 / 2) * 2;
      return (
        `[${input}]split[fb0][ff0];` +
        `[fb0]scale=${bw}:${bh}:force_original_aspect_ratio=increase,crop=${bw}:${bh},boxblur=8:2,scale=${w}:${h},eq=brightness=-0.12:saturation=1.15[fb1];` +
        `[ff0]scale=${w}:${h}:force_original_aspect_ratio=decrease[ff1];` +
        `[fb1][ff1]overlay=(W-w)/2:(H-h)/2,setsar=1[${out}]`
      );
    }
  }
}

/** zoompan expression matching the player's CSS Ken Burns (scale + translate over the item). */
export function kenBurnsFilter(id: string, w: number, h: number, frames: number, input: string, out: string): string {
  const k = kenBurns(id);
  const n = Math.max(1, frames - 1);
  const lerp = (a: number, b: number) => `(${a}+(${b - a})*on/${n})`;
  const z = lerp(k.fromScale, k.toScale);
  // Visible window is iw/zoom wide; CSS translate moves the picture, so the window moves the other way.
  const x = `max(0,min(iw-iw/zoom,iw/2-iw/zoom/2-${lerp(k.fromX, k.toX)}/100*iw/zoom))`;
  const y = `max(0,min(ih-ih/zoom,ih/2-ih/zoom/2-${lerp(k.fromY, k.toY)}/100*ih/zoom))`;
  // Upscale first so the 1-pixel steps of zoompan don't make the motion judder.
  return `[${input}]scale=${w * 2}:${h * 2},zoompan=z='${z}':x='${x}':y='${y}':d=${frames}:s=${w}x${h}:fps=${FPS}[${out}]`;
}

export function segmentLengths(items: readonly ExportItem[], transitionMs: number): number[] {
  return items.map((it, i) => it.durationMs + (i < items.length - 1 ? transitionMs : 0));
}

export function segmentStep(it: ExportItem, lenMs: number, index: number, input: ExportInput): Step {
  const { width: w, height: h } = input;
  const { item } = it;
  const fit = item.fit ?? input.settings.fit;
  const L = sec(lenMs);
  const args: string[] = ["-y"];
  const isImage = item.kind === "image";
  const kb = isImage && input.settings.kenBurns;
  const frames = Math.max(1, Math.round((lenMs / 1000) * FPS));

  if (isImage && kb) args.push("-i", it.path);
  else if (isImage) args.push("-loop", "1", "-framerate", String(FPS), "-t", L, "-i", it.path);
  else if (item.video.mode === "loop") args.push("-stream_loop", "-1", "-t", L, "-i", it.path);
  else if (item.video.mode === "first") args.push("-t", L, "-i", it.path);
  else args.push("-i", it.path);

  let next = 1;
  const capIdx = it.captionPng ? next++ : -1;
  if (it.captionPng) args.push("-loop", "1", "-framerate", String(FPS), "-t", L, "-i", it.captionPng);
  const silentIdx = it.audio ? -1 : next++;
  if (!it.audio) args.push("-f", "lavfi", "-t", L, "-i", "anullsrc=r=48000:cl=stereo");

  const chain: string[] = [];
  // Animated GIFs etc.: Ken Burns works on the first frame.
  chain.push(kb ? `[0:v]trim=end_frame=1,setpts=PTS-STARTPTS[src]` : `[0:v]setpts=PTS-STARTPTS[src]`);
  chain.push(fitFilter(fit, w, h, "src", "framed"));
  let v = "framed";
  if (kb) {
    chain.push(kenBurnsFilter(item.id, w, h, frames, v, "kb"));
    v = "kb";
  }
  // Hold the last frame if the source is shorter than the slot, then cut to length.
  chain.push(`[${v}]fps=${FPS},tpad=stop_mode=clone:stop_duration=${L},trim=duration=${L},setpts=PTS-STARTPTS,format=yuv420p[base]`);
  v = "base";
  if (capIdx >= 0) {
    chain.push(`[${v}][${capIdx}:v]overlay=0:0:format=auto,format=yuv420p[cap]`);
    v = "cap";
  }
  const a = it.audio ? "0:a" : `${silentIdx}:a`;
  chain.push(`[${a}]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=duration=${L},asetpts=PTS-STARTPTS[aout]`);

  args.push("-filter_complex", chain.join(";"), "-map", `[${v}]`, "-map", "[aout]");
  args.push(...encoderArgs(input.encoder, h), "-r", String(FPS), ...AUDIO_OUT, "-t", L, "-movflags", "+faststart");
  args.push(join(input.tempDir, `seg-${String(index + 1).padStart(4, "0")}.mp4`));
  return { label: `Preparing ${item.name}`, args, outMs: lenMs };
}

interface Clip {
  path: string;
  lenMs: number;
}

/** One xfade/acrossfade step joining `clips`. Returns the step and the joined length. */
export function xfadeStep(clips: readonly Clip[], transition: Exclude<Transition, "none">, tMs: number, out: string, encoder: string, height: number): Step {
  const args: string[] = ["-y"];
  for (const c of clips) args.push("-i", c.path);
  const T = sec(tMs);
  const f: string[] = [];
  let running = clips[0]!.lenMs;
  let v = "0:v";
  let a = "0:a";
  for (let k = 1; k < clips.length; k++) {
    const offset = running - tMs;
    const last = k === clips.length - 1;
    const vo = last ? "vout" : `v${k}`;
    const ao = last ? "aout" : `a${k}`;
    f.push(`[${v}][${k}:v]xfade=transition=${XFADE[transition]}:duration=${T}:offset=${sec(offset)}[${vo}]`);
    f.push(`[${a}][${k}:a]acrossfade=d=${T}:c1=tri:c2=tri[${ao}]`);
    v = vo;
    a = ao;
    running += clips[k]!.lenMs - tMs;
  }
  args.push("-filter_complex", f.join(";"), "-map", "[vout]", "-map", "[aout]");
  args.push(...encoderArgs(encoder, height), "-r", String(FPS), ...AUDIO_OUT, "-movflags", "+faststart", out);
  return { label: "Joining clips", args, outMs: running };
}

function concatList(paths: readonly string[]): string {
  return paths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n") + "\n";
}

export function planExport(input: ExportInput): Plan {
  const { items, settings } = input;
  if (!items.length) throw new Error("The show is empty.");
  const tMs = settings.transition === "none" || items.length < 2 ? 0 : Math.min(settings.transitionMs, ...items.map((i) => i.durationMs));
  const lens = segmentLengths(items, tMs);
  const steps: Step[] = items.map((it, i) => segmentStep(it, lens[i]!, i, input));
  const files: Plan["files"] = [];
  let clips: Clip[] = steps.map((s, i) => ({ path: s.args[s.args.length - 1]!, lenMs: lens[i]! }));
  const totalMs = items.reduce((t, i) => t + i.durationMs, 0);
  const joined = input.musicPath ? join(input.tempDir, "joined.mp4") : input.output;

  if (clips.length === 1) {
    if (!input.musicPath) steps.push({ label: "Finishing", args: ["-y", "-i", clips[0]!.path, "-c", "copy", "-movflags", "+faststart", joined], outMs: totalMs });
    else clips = [clips[0]!];
  } else if (tMs === 0) {
    const list = join(input.tempDir, "concat.txt");
    files.push({ path: list, contents: concatList(clips.map((c) => c.path)) });
    steps.push({ label: "Joining clips", args: ["-y", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", "-movflags", "+faststart", joined], outMs: totalMs });
  } else {
    const transition = settings.transition as Exclude<Transition, "none">;
    let level = 0;
    while (clips.length > 1) {
      const groups: Clip[][] = [];
      for (let i = 0; i < clips.length; i += CHUNK) groups.push(clips.slice(i, i + CHUNK));
      const final = groups.length === 1;
      clips = groups.map((g, gi) => {
        if (g.length === 1) return g[0]!;
        const out = final ? joined : join(input.tempDir, `join-${level}-${gi}.mp4`);
        const step = xfadeStep(g, transition, tMs, out, input.encoder, input.height);
        steps.push(step);
        return { path: out, lenMs: step.outMs };
      });
      level++;
    }
  }

  if (input.musicPath) {
    const source = items.length === 1 ? clips[0]!.path : joined;
    const fadeOut = Math.max(0, totalMs - 2000);
    const filter =
      `[1:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${settings.musicVolume.toFixed(2)},` +
      `afade=t=in:d=1,afade=t=out:st=${sec(fadeOut)}:d=2[m];` +
      // Duck the music while the video's own sound plays (like the player does).
      `[0:a]asplit[va][sc];[m][sc]sidechaincompress=threshold=0.03:ratio=8:attack=40:release=600[md];` +
      `[va][md]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]`;
    steps.push({
      label: "Adding music",
      args: ["-y", "-i", source, "-stream_loop", "-1", "-i", input.musicPath, "-filter_complex", filter, "-map", "0:v", "-map", "[aout]", "-c:v", "copy", ...AUDIO_OUT, "-t", sec(totalMs), "-movflags", "+faststart", input.output],
      outMs: totalMs,
    });
  }
  return { steps, files, totalMs };
}
