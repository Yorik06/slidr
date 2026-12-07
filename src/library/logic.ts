/** Pure library operations: import, sort, reorder, selection and relink matching. */
import { newId } from "../model/ids";
import { dirname, resolvePath, storePath } from "../model/paths";
import { kindFromName, type MediaItem, type MediaRef, type Project } from "../model/project";

/** A file found by a folder scan, drop or file picker. */
export interface ScannedFile {
  path: string;
  name: string;
  size: number;
  /** ms since the Unix epoch, 0 if unknown. */
  modifiedMs: number;
}

/** Media paths in the browser build are blob registrations, not files on disk. */
export const WEB_PREFIX = "web:";

export function projectDir(filePath: string | null): string | null {
  return filePath && !filePath.startsWith(WEB_PREFIX) && /[\\/]/.test(filePath) ? dirname(filePath) : null;
}

/** Absolute path (or web: key) of a stored media reference. */
export function absolutePath(ref: MediaRef, filePath: string | null): string {
  if (ref.path.startsWith(WEB_PREFIX)) return ref.path;
  return resolvePath(projectDir(filePath), ref.path);
}

export function refFor(abs: string, filePath: string | null): MediaRef {
  if (abs.startsWith(WEB_PREFIX)) return { path: abs };
  return { path: storePath(projectDir(filePath), abs) };
}

export function newItem(file: ScannedFile, filePath: string | null): MediaItem | null {
  const kind = kindFromName(file.name);
  if (!kind) return null;
  return {
    id: newId("m"),
    kind,
    src: refFor(file.path, filePath),
    name: file.name,
    size: file.size,
    modifiedAt: new Date(file.modifiedMs || 0).toISOString(),
    durationMs: null,
    imageDurationMs: null,
    video: { mode: "full", seconds: 10, muted: false },
    fit: null,
    caption: "",
  };
}

/** Items for newly added files, skipping non-media and files already in the show. */
export function itemsFromFiles(files: readonly ScannedFile[], project: Project, filePath: string | null): MediaItem[] {
  const have = new Set(project.items.map((i) => absolutePath(i.src, filePath)));
  const out: MediaItem[] = [];
  for (const f of files) {
    if (have.has(f.path)) continue;
    const item = newItem(f, filePath);
    if (!item) continue;
    have.add(f.path);
    out.push(item);
  }
  return out;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export type SortKey = "name" | "date";

/** Stable sort by file name (natural: "img2" < "img10") or modification date. */
export function sortItems(items: readonly MediaItem[], key: SortKey, descending = false): MediaItem[] {
  const sign = descending ? -1 : 1;
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => {
      const c =
        key === "name" ? collator.compare(a.item.name, b.item.name) : Date.parse(a.item.modifiedAt) - Date.parse(b.item.modifiedAt);
      return c !== 0 ? c * sign : a.i - b.i;
    })
    .map((x) => x.item);
}

/**
 * Move the items with `ids` (kept in their current relative order) so the block lands where
 * `overId` is. Moving down places the block after `overId`, moving up places it before.
 */
export function moveItems<T extends { id: string }>(items: readonly T[], ids: readonly string[], overId: string): T[] {
  const moving = new Set(ids);
  if (moving.has(overId) && ids.length === 1) return items.slice();
  const from = items.findIndex((i) => moving.has(i.id));
  const to = items.findIndex((i) => i.id === overId);
  if (from < 0 || to < 0) return items.slice();
  const block = items.filter((i) => moving.has(i.id));
  const rest = items.filter((i) => !moving.has(i.id));
  const overInRest = rest.findIndex((i) => i.id === overId);
  let at: number;
  if (overInRest < 0) at = from; // dropped on a member of the block
  else at = to > from ? overInRest + 1 : overInRest;
  return [...rest.slice(0, at), ...block, ...rest.slice(at)];
}

/** Selection after a click: plain, toggle (⌘/Ctrl) or range (Shift) from the anchor. */
export function clickSelect(
  order: readonly string[],
  selected: readonly string[],
  anchor: string | null,
  id: string,
  mode: "plain" | "toggle" | "range",
): { selected: string[]; anchor: string } {
  if (mode === "toggle") {
    const has = selected.includes(id);
    return { selected: has ? selected.filter((s) => s !== id) : [...selected, id], anchor: id };
  }
  if (mode === "range" && anchor && order.includes(anchor)) {
    const a = order.indexOf(anchor);
    const b = order.indexOf(id);
    const [lo, hi] = a < b ? [a, b] : [b, a];
    return { selected: order.slice(lo, hi + 1), anchor };
  }
  return { selected: [id], anchor: id };
}

export interface MissingItem {
  id: string;
  name: string;
  size: number;
}

/**
 * Match missing items to candidate files. A candidate with the same name and size wins; otherwise
 * a name match is used when exactly one candidate has that name. Each candidate is used once.
 */
export function matchRelinks(missing: readonly MissingItem[], candidates: readonly ScannedFile[]): Map<string, ScannedFile> {
  const byName = new Map<string, ScannedFile[]>();
  for (const c of candidates) {
    const k = c.name.toLowerCase();
    byName.set(k, [...(byName.get(k) ?? []), c]);
  }
  const used = new Set<string>();
  const out = new Map<string, ScannedFile>();
  // Exact (name + size) matches first so they are not taken by a looser match.
  for (const m of missing) {
    const exact = (byName.get(m.name.toLowerCase()) ?? []).find((c) => m.size > 0 && c.size === m.size && !used.has(c.path));
    if (exact) {
      out.set(m.id, exact);
      used.add(exact.path);
    }
  }
  for (const m of missing) {
    if (out.has(m.id)) continue;
    const named = (byName.get(m.name.toLowerCase()) ?? []).filter((c) => !used.has(c.path));
    if (named.length === 1) {
      out.set(m.id, named[0]!);
      used.add(named[0]!.path);
    }
  }
  return out;
}

export function formatDuration(ms: number): string {
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
