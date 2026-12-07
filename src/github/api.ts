/** Typed wrappers for the GitHub commands in src-tauri/src/github.rs. The token never reaches JS. */
import { invoke } from "@tauri-apps/api/core";

export type GhErrorKind = "auth" | "conflict" | "not_found" | "network" | "other";

export class GhError extends Error {
  constructor(
    public kind: GhErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "GhError";
  }
}

function isGhErrorPayload(e: unknown): e is { kind: GhErrorKind; message: string } {
  return typeof e === "object" && e !== null && "kind" in e && "message" in e;
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    if (isGhErrorPayload(e)) throw new GhError(e.kind, e.message);
    throw new GhError("other", String(e));
  }
}

export interface DeviceCode {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}

export type PollResult =
  | { status: "pending" }
  | { status: "slow_down"; interval: number }
  | { status: "success"; login: string }
  | { status: "denied" }
  | { status: "expired" }
  | { status: "error"; message: string };

export interface GhUser {
  login: string;
  name: string | null;
  avatar_url: string | null;
}

export interface GhRepo {
  owner: string;
  name: string;
  full_name: string;
  default_branch: string;
  private: boolean;
}

export interface RemoteFile {
  sha: string;
  content: string;
}

export interface PutResult {
  sha: string;
  commit_sha: string;
  commit_url: string;
}

export interface RepoFileRef {
  owner: string;
  repo: string;
  branch: string;
  path: string;
}

export interface FileHash {
  path: string;
  oid: string;
  size: number;
}

export interface LfsObject {
  oid: string;
  size: number;
  path: string;
}

export const gh = {
  builtinClientId: () => call<string | null>("gh_builtin_client_id"),
  deviceStart: (clientId: string) => call<DeviceCode>("gh_device_start", { clientId }),
  devicePoll: (clientId: string, deviceCode: string) => call<PollResult>("gh_device_poll", { clientId, deviceCode }),
  status: () => call<GhUser | null>("gh_status"),
  logout: () => call<void>("gh_logout"),
  listRepos: () => call<GhRepo[]>("gh_list_repos"),
  findDecks: (owner: string, repo: string, branch: string) => call<string[]>("gh_find_decks", { owner, repo, branch }),
  getFile: (f: RepoFileRef) => call<RemoteFile | null>("gh_get_file", { ...f }),
  putFile: (f: RepoFileRef, message: string, content: string, sha: string | null) =>
    call<PutResult>("gh_put_file", { ...f, message, content, sha }),
  commit: (r: { owner: string; repo: string; branch: string }, message: string, files: Array<{ path: string; content: string | null }>, expectedHead: string | null) =>
    call<{ commit_sha: string; commit_url: string }>("gh_commit", { ...r, message, files, expectedHead }),
  branchHead: (r: { owner: string; repo: string; branch: string }) => call<string | null>("gh_branch_head", { ...r }),
  hashFiles: (paths: string[]) => call<FileHash[]>("lfs_hash_files", { paths }),
  lfsUpload: (owner: string, repo: string, objects: LfsObject[]) => call<number>("lfs_upload", { owner, repo, objects }),
  lfsDownload: (owner: string, repo: string, objects: LfsObject[]) => call<number>("lfs_download", { owner, repo, objects }),
};
