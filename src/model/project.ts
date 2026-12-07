import { z } from "zod";

/** `.slidr` project format version. v1 was the retired slide-editor deck format. */
export const PROJECT_VERSION = 2 as const;

export const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "heic", "heif", "webp", "gif"] as const;
export const VIDEO_EXTENSIONS = ["mp4", "m4v", "mov", "webm"] as const;
export const AUDIO_EXTENSIONS = ["mp3", "m4a", "aac", "wav", "ogg", "flac"] as const;

export const fitModes = ["fit", "fill", "blur"] as const;
export const transitions = ["crossfade", "slide", "zoom", "none"] as const;
export const videoModes = ["full", "first", "loop"] as const;

/**
 * A file reference. `path` is relative to the project file's folder (always with `/`), or absolute
 * when the file is elsewhere (another drive) or the project is not saved yet.
 */
export const mediaRefSchema = z.object({
  path: z.string().min(1),
});

export const mediaItemSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["image", "video"]),
  src: mediaRefSchema,
  /** File name, kept for display and relinking. */
  name: z.string(),
  /** Bytes; 0 when unknown. Used to match files when relinking. */
  size: z.number().int().min(0),
  /** File modification time (ISO 8601), for "sort by date". */
  modifiedAt: z.string(),
  /** Video length in ms, measured on import (null until known). */
  durationMs: z.number().int().min(0).nullable(),
  /** Image display time override in ms; null = show default. */
  imageDurationMs: z.number().int().min(500).max(3_600_000).nullable(),
  video: z.object({
    /** full: play to the end · first: play the first `seconds` · loop: loop for `seconds`. */
    mode: z.enum(videoModes),
    seconds: z.number().min(1).max(3600),
    muted: z.boolean(),
  }),
  /** null = show default. */
  fit: z.enum(fitModes).nullable(),
  caption: z.string(),
});

export const showSettingsSchema = z.object({
  imageDurationMs: z.number().int().min(500).max(3_600_000),
  transition: z.enum(transitions),
  transitionMs: z.number().int().min(0).max(5000),
  /** Slow pan-and-zoom on photos. */
  kenBurns: z.boolean(),
  fit: z.enum(fitModes),
  shuffle: z.boolean(),
  loop: z.boolean(),
  showCaptions: z.boolean(),
  music: mediaRefSchema.nullable(),
  musicVolume: z.number().min(0).max(1),
  exportResolution: z.enum(["1080p", "4k"]),
});

export const githubLinkSchema = z.object({
  owner: z.string().min(1),
  repo: z.string().min(1),
  branch: z.string().min(1),
  /** Path of the .slidr file in the repo. */
  path: z.string().min(1),
});

export const projectSchema = z.object({
  format: z.literal("slidr"),
  version: z.literal(PROJECT_VERSION),
  name: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  settings: showSettingsSchema,
  items: z.array(mediaItemSchema),
  github: githubLinkSchema.optional(),
});

export type MediaRef = z.infer<typeof mediaRefSchema>;
export type MediaItem = z.infer<typeof mediaItemSchema>;
export type MediaKind = MediaItem["kind"];
export type FitMode = (typeof fitModes)[number];
export type Transition = (typeof transitions)[number];
export type VideoMode = (typeof videoModes)[number];
export type ShowSettings = z.infer<typeof showSettingsSchema>;
export type GithubLink = z.infer<typeof githubLinkSchema>;
export type Project = z.infer<typeof projectSchema>;

export const DEFAULT_SETTINGS: ShowSettings = {
  imageDurationMs: 5000,
  transition: "crossfade",
  transitionMs: 900,
  kenBurns: true,
  fit: "blur",
  shuffle: false,
  loop: true,
  showCaptions: true,
  music: null,
  musicVolume: 0.6,
  exportResolution: "1080p",
};

export function createProject(name = "Untitled show", now = new Date()): Project {
  const iso = now.toISOString();
  return { format: "slidr", version: PROJECT_VERSION, name, createdAt: iso, updatedAt: iso, settings: { ...DEFAULT_SETTINGS }, items: [] };
}

export function extensionOf(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const i = base.lastIndexOf(".");
  return i > 0 ? base.slice(i + 1).toLowerCase() : "";
}

export function kindFromName(name: string): MediaKind | null {
  const ext = extensionOf(name);
  if ((IMAGE_EXTENSIONS as readonly string[]).includes(ext)) return "image";
  if ((VIDEO_EXTENSIONS as readonly string[]).includes(ext)) return "video";
  return null;
}

export function isAudioName(name: string): boolean {
  return (AUDIO_EXTENSIONS as readonly string[]).includes(extensionOf(name));
}

/** Effective display time of an item in ms (videos: per play mode; null when the length is unknown). */
export function itemDurationMs(item: MediaItem, settings: ShowSettings): number | null {
  if (item.kind === "image") return item.imageDurationMs ?? settings.imageDurationMs;
  const s = item.video.seconds * 1000;
  switch (item.video.mode) {
    case "full":
      return item.durationMs;
    case "first":
      return item.durationMs === null ? s : Math.min(s, item.durationMs);
    case "loop":
      return s;
  }
}

export function totalDurationMs(project: Project): number {
  return project.items.reduce((t, i) => t + (itemDurationMs(i, project.settings) ?? 0), 0);
}
