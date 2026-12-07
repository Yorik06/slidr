/**
 * `.slidr` project files: UTF-8 JSON documented in docs/FORMAT.md.
 * Loading: JSON.parse → version check → schema validation. Saving: stable key order.
 */
import { PROJECT_VERSION, projectSchema, type Project } from "./project";
import { dirname, resolvePath, storePath } from "./paths";

export const FILE_EXTENSION = "slidr";

export class FormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FormatError";
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function parseProject(text: string): Project {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new FormatError(`Not a valid Slidr file: ${(e as Error).message}`);
  }
  if (!isObject(data) || data.format !== "slidr") throw new FormatError('Not a Slidr file (missing "format": "slidr").');
  const v = data.version;
  if (v === 1) throw new FormatError("This file is a slide deck from the old Slidr presentation editor, which this version no longer opens.");
  if (typeof v !== "number" || !Number.isInteger(v)) throw new FormatError("Invalid or missing file version.");
  if (v > PROJECT_VERSION) throw new FormatError(`This show was made with a newer version of Slidr (format v${v}). Please update Slidr.`);
  const r = projectSchema.safeParse(data);
  if (!r.success) {
    const issue = r.error.issues[0];
    const where = issue?.path.length ? issue.path.join(".") : "document";
    throw new FormatError(`Invalid Slidr file at ${where}: ${issue?.message ?? "unknown error"}`);
  }
  const ids = new Set<string>();
  for (const it of r.data.items) {
    if (ids.has(it.id)) throw new FormatError(`Invalid Slidr file: duplicate item id "${it.id}".`);
    ids.add(it.id);
  }
  return r.data;
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (isObject(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const v = value[key];
      if (v !== undefined) out[key] = canonical(v);
    }
    return out;
  }
  return value;
}

export function serializeProject(p: Project): string {
  return JSON.stringify(canonical(p), null, 2) + "\n";
}

/**
 * Rewrite every media reference for a project saved at `newFile`, given where the files
 * actually are now (resolved against the old location). Paths become relative when possible.
 */
export function rebaseProject(p: Project, oldFile: string | null, newFile: string): Project {
  const oldDir = oldFile ? dirname(oldFile) : null;
  const newDir = dirname(newFile);
  const move = (ref: string) => storePath(newDir, resolvePath(oldDir, ref));
  return {
    ...p,
    items: p.items.map((i) => ({ ...i, src: { path: move(i.src.path) } })),
    settings: { ...p.settings, music: p.settings.music ? { path: move(p.settings.music.path) } : null },
  };
}

export function ensureExtension(path: string): string {
  return path.toLowerCase().endsWith(`.${FILE_EXTENSION}`) ? path : `${path}.${FILE_EXTENSION}`;
}

export function suggestedFileName(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").trim().slice(0, 80);
  return `${clean || "Untitled show"}.${FILE_EXTENSION}`;
}

export { basename as baseName } from "./paths";
