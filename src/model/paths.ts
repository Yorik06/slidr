/**
 * Cross-platform path helpers for media references. Works on POSIX and Windows paths
 * (drive letters, UNC) without Node, so it runs in the webview and in tests.
 */

export function toSlash(p: string): string {
  return p.replace(/\\/g, "/");
}

export function isAbsolute(p: string): boolean {
  return /^([a-zA-Z]:[\\/]|[\\/])/.test(p);
}

/** Folder containing a file path. */
export function dirname(p: string): string {
  const s = toSlash(p);
  const i = s.lastIndexOf("/");
  if (i < 0) return "";
  if (i === 0) return "/";
  if (/^[a-zA-Z]:\/?$/.test(s.slice(0, i + 1))) return s.slice(0, i + 1);
  return s.slice(0, i);
}

export function basename(p: string): string {
  return toSlash(p).split("/").pop() ?? p;
}

function root(p: string): string {
  const s = toSlash(p);
  const drive = /^([a-zA-Z]:)\//.exec(s);
  if (drive) return drive[1]!.toUpperCase();
  if (s.startsWith("//")) return "//" + s.slice(2).split("/").slice(0, 2).join("/");
  return "/";
}

function segments(p: string): string[] {
  const s = toSlash(p);
  const r = root(p);
  const rest = r === "/" ? s.slice(1) : r.startsWith("//") ? s.slice(r.length) : s.slice(3);
  const out: string[] = [];
  for (const seg of rest.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") out.pop();
    else out.push(seg);
  }
  return out;
}

/** Windows paths compare case-insensitively. */
function sameSeg(a: string, b: string, win: boolean): boolean {
  return win ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/**
 * Path of `target` relative to `fromDir` with `/` separators, or null when they share no folder
 * (another drive or volume), in which case the absolute path must be stored.
 */
export function relativePath(fromDir: string, target: string): string | null {
  if (root(fromDir) !== root(target)) return null;
  const win = /^[a-zA-Z]:/.test(root(target)) || root(target).startsWith("//");
  const a = segments(fromDir);
  const b = segments(target);
  let i = 0;
  while (i < a.length && i < b.length && sameSeg(a[i]!, b[i]!, win)) i++;
  // Nothing in common below the root (e.g. /Volumes/Card vs /Users/me): absolute is clearer and
  // survives moving the project.
  if (i === 0 && a.length > 0) return null;
  const up = a.slice(i).map(() => "..");
  return [...up, ...b.slice(i)].join("/") || ".";
}

/** Resolve a stored reference against the project folder. Uses the OS separator of `baseDir`. */
export function resolvePath(baseDir: string | null, ref: string): string {
  if (isAbsolute(ref) || !baseDir) return ref;
  const win = /^[a-zA-Z]:/.test(baseDir) || baseDir.startsWith("\\\\");
  const r = root(baseDir);
  const segs = segments(baseDir);
  for (const seg of toSlash(ref).split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") segs.pop();
    else segs.push(seg);
  }
  const joined = (r === "/" ? "/" : r.startsWith("//") ? r + "/" : r + "/") + segs.join("/");
  return win ? joined.replace(/\//g, "\\") : joined;
}

/** Store a path for a project in `projectDir` (relative when possible). */
export function storePath(projectDir: string | null, absolute: string): string {
  if (!projectDir) return absolute;
  const rel = relativePath(projectDir, absolute);
  return rel ?? absolute;
}
