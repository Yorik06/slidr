/**
 * Git sync decisions for a deck linked to a file in a GitHub repo.
 *
 * Each linked deck remembers its *base*: the remote blob sha and content hash at the last
 * successful pull or push. Comparing base, local content and the current remote tells us whether
 * a push/pull is a fast-forward or a real conflict (both sides changed).
 */

export interface SyncBase {
  /** Remote blob sha at the last sync. */
  sha: string;
  /** Hash of the deck text at the last sync. */
  hash: string;
}

export interface RemoteState {
  sha: string;
  /** Hash of the remote content (only needed when the sha moved). */
  hash?: string;
}

export type PushDecision =
  /** Nothing to do: local equals what's on GitHub. */
  | { action: "upToDate"; base: SyncBase }
  /** File doesn't exist on GitHub yet (or was deleted): create it. */
  | { action: "create" }
  /** Remote unchanged since base: update it with `sha`. */
  | { action: "update"; sha: string }
  /** Remote changed since base (or we have no base): user must choose. */
  | { action: "conflict"; remoteSha: string };

export type PullDecision =
  | { action: "missing" }
  | { action: "upToDate"; base: SyncBase }
  /** Local unchanged since base: take the remote version. */
  | { action: "fastForward" }
  /** Remote unchanged since base; only local edits exist. Nothing to pull. */
  | { action: "localAhead" }
  | { action: "conflict" };

export function decidePush(base: SyncBase | null, localHash: string, remote: RemoteState | null): PushDecision {
  if (!remote) return { action: "create" };
  if (remote.hash !== undefined && remote.hash === localHash) return { action: "upToDate", base: { sha: remote.sha, hash: localHash } };
  if (base && remote.sha === base.sha) {
    return localHash === base.hash ? { action: "upToDate", base } : { action: "update", sha: remote.sha };
  }
  return { action: "conflict", remoteSha: remote.sha };
}

export function decidePull(base: SyncBase | null, localHash: string, remote: (RemoteState & { hash: string }) | null): PullDecision {
  if (!remote) return { action: "missing" };
  if (remote.hash === localHash) return { action: "upToDate", base: { sha: remote.sha, hash: localHash } };
  if (base && remote.sha === base.sha) return localHash === base.hash ? { action: "upToDate", base } : { action: "localAhead" };
  if (base && localHash === base.hash) return { action: "fastForward" };
  return { action: "conflict" };
}

export function linkKey(l: { owner: string; repo: string; branch: string; path: string }): string {
  return `${l.owner}/${l.repo}@${l.branch}:${l.path}`;
}

/** SHA-256 hex of a string. */
export async function contentHash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Default commit message. */
export function defaultCommitMessage(title: string, isNew: boolean): string {
  return isNew ? `Add slideshow "${title}"` : `Update slideshow "${title}"`;
}

/** Normalize a user-entered repo path: no leading slash, `.slidr` extension. */
export function normalizeRepoPath(p: string): string {
  let s = p.trim().replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/{2,}/g, "/");
  if (!s) s = "show.slidr";
  if (!s.toLowerCase().endsWith(".slidr")) s += ".slidr";
  return s;
}
