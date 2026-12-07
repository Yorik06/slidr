/**
 * How a show is laid out in a GitHub repository:
 *
 *   shows/trip.slidr          the project, media paths relative to its folder
 *   shows/trip.media.json     manifest: path, size, sha256 and kind of every media file
 *   shows/<media paths>       Git LFS pointer files (the media itself lives in LFS)
 *   .gitattributes            routes the media extensions to LFS
 *
 * Media inside the project's folder keep their relative paths; media elsewhere go under
 * `media/` next to the show.
 */
import { z } from "zod";
import { absolutePath, projectDir } from "../library/logic";
import { basename, dirname, relativePath } from "../model/paths";
import { AUDIO_EXTENSIONS, IMAGE_EXTENSIONS, VIDEO_EXTENSIONS, extensionOf, type GithubLink, type MediaRef, type Project } from "../model/project";

export interface LayoutFile {
  /** Local absolute path. */
  abs: string;
  /** Path relative to the show's folder (as stored in the repo's .slidr). */
  rel: string;
  /** Path in the repository. */
  repoPath: string;
  kind: "image" | "video" | "audio";
}

export interface Layout {
  /** The project as committed (repo-relative media paths, link set). */
  project: Project;
  files: LayoutFile[];
}

export function repoJoin(dir: string, rel: string): string {
  return dir ? `${dir}/${rel}` : rel;
}

export function manifestPath(showPath: string): string {
  return showPath.replace(/\.slidr$/i, "") + ".media.json";
}

function uniqueName(name: string, taken: Set<string>): string {
  if (!taken.has(name.toLowerCase())) return name;
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let i = 2; ; i++) {
    const n = `${stem} (${i})${ext}`;
    if (!taken.has(n.toLowerCase())) return n;
  }
}

export function repoLayout(project: Project, filePath: string | null, link: GithubLink): Layout {
  const dir = projectDir(filePath);
  const showDir = dirname(link.path) === "/" ? "" : dirname(link.path);
  const byAbs = new Map<string, LayoutFile>();
  const taken = new Set<string>();
  const files: LayoutFile[] = [];

  const map = (ref: MediaRef, kind: LayoutFile["kind"]): MediaRef => {
    const abs = absolutePath(ref, filePath);
    let f = byAbs.get(abs);
    if (!f) {
      const local = dir ? relativePath(dir, abs) : null;
      const rel = local && !local.startsWith("../") ? local : `media/${uniqueName(basename(abs), taken)}`;
      taken.add(rel.toLowerCase().replace(/^media\//, ""));
      taken.add(rel.toLowerCase());
      f = { abs, rel, repoPath: repoJoin(showDir, rel), kind };
      byAbs.set(abs, f);
      files.push(f);
    }
    return { path: f.rel };
  };

  const items = project.items.map((i) => ({ ...i, src: map(i.src, i.kind) }));
  const music = project.settings.music ? map(project.settings.music, "audio") : null;
  return { project: { ...project, items, settings: { ...project.settings, music }, github: link }, files };
}

export const manifestSchema = z.object({
  format: z.literal("slidr-media"),
  version: z.literal(1),
  files: z.array(z.object({ path: z.string(), size: z.number().int().min(0), sha256: z.string().regex(/^[0-9a-f]{64}$/), kind: z.enum(["image", "video", "audio"]) })),
});
export type Manifest = z.infer<typeof manifestSchema>;

export function buildManifest(files: ReadonlyArray<LayoutFile & { oid: string; size: number }>): string {
  const m: Manifest = {
    format: "slidr-media",
    version: 1,
    files: files.map((f) => ({ path: f.rel, size: f.size, sha256: f.oid, kind: f.kind })).sort((a, b) => a.path.localeCompare(b.path)),
  };
  return JSON.stringify(m, null, 2) + "\n";
}

export function parseManifest(text: string): Manifest {
  return manifestSchema.parse(JSON.parse(text));
}

export function lfsPointer(oid: string, size: number): string {
  return `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize ${size}\n`;
}

const LFS_EXTENSIONS = [...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS];

/** .gitattributes with LFS rules for media (both cases), keeping existing lines. */
export function mergeGitattributes(existing: string | null): string {
  const lines = (existing ?? "").split("\n").filter((l, i, a) => l.trim() !== "" || i < a.length - 1);
  const have = new Set(lines.map((l) => l.trim().split(/\s+/)[0]));
  const add: string[] = [];
  for (const ext of LFS_EXTENSIONS) {
    for (const e of [ext, ext.toUpperCase()]) {
      const pattern = `*.${e}`;
      if (!have.has(pattern)) add.push(`${pattern} filter=lfs diff=lfs merge=lfs -text`);
    }
  }
  if (!add.length && existing !== null) return existing;
  const head = lines.join("\n").trimEnd();
  return `${head ? `${head}\n` : ""}# Slidr media (Git LFS)\n${add.join("\n")}\n`;
}

/** Git's blob id for text content: sha1("blob <bytes>\0" + content). */
export async function gitBlobSha(text: string): Promise<string> {
  const body = new TextEncoder().encode(text);
  const head = new TextEncoder().encode(`blob ${body.length}\0`);
  const all = new Uint8Array(head.length + body.length);
  all.set(head);
  all.set(body, head.length);
  const d = await crypto.subtle.digest("SHA-1", all);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const WARN_FILE_BYTES = 50 * 1024 * 1024;
export const WARN_TOTAL_BYTES = 200 * 1024 * 1024;
export const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;

const mb = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;

/** Warnings before pushing media (error = can't push). */
export function sizeCheck(files: ReadonlyArray<{ rel: string; size: number }>): { error: string | null; warning: string | null; totalBytes: number } {
  const total = files.reduce((t, f) => t + f.size, 0);
  const tooBig = files.filter((f) => f.size > MAX_FILE_BYTES);
  if (tooBig.length) return { error: `${tooBig.map((f) => f.rel).join(", ")} ${tooBig.length === 1 ? "is" : "are"} over 2 GB, the Git LFS file limit.`, warning: null, totalBytes: total };
  const large = files.filter((f) => f.size > WARN_FILE_BYTES);
  if (!large.length && total <= WARN_TOTAL_BYTES) return { error: null, warning: null, totalBytes: total };
  const parts = [];
  if (large.length) parts.push(`${large.length} large ${large.length === 1 ? "file" : "files"} (${large.slice(0, 3).map((f) => `${basename(f.rel)} ${mb(f.size)}`).join(", ")}${large.length > 3 ? ", …" : ""})`);
  parts.push(`${mb(total)} of media in total`);
  return {
    error: null,
    warning: `This show has ${parts.join(" and ")}. Media is stored with Git LFS, which counts against your GitHub LFS storage and bandwidth quota. Files already on GitHub are not uploaded again.`,
    totalBytes: total,
  };
}

/** Repo paths listed in the old manifest that the new one no longer has (to delete). */
export function stalePaths(oldManifest: Manifest | null, showPath: string, files: readonly LayoutFile[]): string[] {
  if (!oldManifest) return [];
  const showDir = dirname(showPath) === "/" ? "" : dirname(showPath);
  const keep = new Set(files.map((f) => f.repoPath));
  return oldManifest.files.map((f) => repoJoin(showDir, f.path)).filter((p) => !keep.has(p));
}

export function isMediaPath(p: string): boolean {
  return (LFS_EXTENSIONS as readonly string[]).includes(extensionOf(p));
}
