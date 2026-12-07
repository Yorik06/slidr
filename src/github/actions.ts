/** GitHub sync for shows: push (project + manifest + LFS media), pull, and open from a repo. */
import { create } from "zustand";
import { confirmDialog, pickFolder } from "../io/dialogs";
import { loadFromText, saveProject } from "../io/files";
import { writeTextFile } from "../io/fs";
import { addRecentFile, getSetting, setSetting } from "../io/settings";
import { parseProject, serializeProject } from "../model/format";
import { basename, dirname } from "../model/paths";
import type { GithubLink } from "../model/project";
import { projectDir } from "../library/logic";
import { checkMissing, useMedia } from "../library/actions";
import { setStatus } from "../state/status";
import { useApp } from "../state/store";
import { gh, GhError, type LfsObject } from "./api";
import { buildManifest, lfsPointer, manifestPath, mergeGitattributes, parseManifest, repoLayout, sizeCheck, stalePaths, gitBlobSha, type Manifest } from "./layout";
import { contentHash, decidePull, decidePush, defaultCommitMessage, linkKey, type SyncBase } from "./sync";

export interface SyncProgress {
  label: string;
  fraction: number | null;
}
export const useSync = create<{ busy: SyncProgress | null }>()(() => ({ busy: null }));

function progress(label: string, fraction: number | null = null) {
  useSync.setState({ busy: { label, fraction } });
}

async function withLfsProgress<T>(label: string, run: () => Promise<T>): Promise<T> {
  const { listen } = await import("@tauri-apps/api/event");
  const off = await listen<{ phase: string; doneBytes: number; totalBytes: number }>("lfs:progress", (e) => {
    const { doneBytes, totalBytes } = e.payload;
    progress(label, totalBytes ? doneBytes / totalBytes : null);
  });
  try {
    return await run();
  } finally {
    off();
  }
}

async function getBase(link: GithubLink): Promise<SyncBase | null> {
  return (await getSetting("githubBases"))[linkKey(link)] ?? null;
}

async function setBase(link: GithubLink, base: SyncBase): Promise<void> {
  const all = await getSetting("githubBases");
  await setSetting("githubBases", { ...all, [linkKey(link)]: base });
}

async function remoteManifest(link: GithubLink): Promise<Manifest | null> {
  const f = await gh.getFile({ ...link, path: manifestPath(link.path) });
  if (!f) return null;
  try {
    return parseManifest(f.content);
  } catch {
    return null;
  }
}

/** Make sure the show is saved to disk (paths are laid out relative to it). */
async function ensureSaved(): Promise<string | null> {
  if (!(await saveProject())) return null;
  return useApp.getState().filePath;
}

/**
 * Push the show to `link`: upload new media to Git LFS, then commit the project, the media
 * manifest, LFS pointers and .gitattributes in one commit.
 */
export async function pushShow(link: GithubLink, message?: string): Promise<boolean> {
  try {
    const filePath = await ensureSaved();
    if (!filePath) return false;
    await checkMissing();
    if (useMedia.getState().missing.size) throw new Error("Some media files are missing. Relink them before pushing.");

    // Remember the link in the show itself.
    const st = useApp.getState();
    if (JSON.stringify(st.project.github) !== JSON.stringify(link)) {
      st.update((d) => {
        d.github = link;
      });
      if (!(await saveProject())) return false;
    }

    progress("Preparing…");
    const layout = repoLayout(useApp.getState().project, filePath, link);
    const text = serializeProject(layout.project);
    const hash = await contentHash(text);
    const [remote, head, oldManifest, attrs] = await Promise.all([gh.getFile(link), gh.branchHead(link), remoteManifest(link), gh.getFile({ ...link, path: ".gitattributes" })]);
    const decision = decidePush(await getBase(link), hash, remote ? { sha: remote.sha, hash: await contentHash(remote.content) } : null);

    const hashes = await withLfsProgress("Checking media…", () => gh.hashFiles(layout.files.map((f) => f.abs)));
    const files = layout.files.map((f, i) => ({ ...f, oid: hashes[i]!.oid, size: hashes[i]!.size }));
    const manifest = buildManifest(files);
    const manifestSame = oldManifest !== null && JSON.stringify(parseManifest(manifest)) === JSON.stringify(oldManifest);

    if (decision.action === "upToDate" && manifestSame) {
      await setBase(link, decision.base);
      setStatus("Already up to date on GitHub");
      return true;
    }
    if (decision.action === "conflict") {
      const ok = await confirmDialog(`"${link.path}" was changed on GitHub since you last synced. Replace it with your version?`, { okLabel: "Replace on GitHub", cancelLabel: "Cancel" });
      if (!ok) return false;
    }

    const sizes = sizeCheck(files);
    if (sizes.error) throw new Error(sizes.error);
    if (sizes.warning && !(await confirmDialog(`${sizes.warning}\n\nPush anyway?`, { title: "Large media", okLabel: "Push", cancelLabel: "Cancel" }))) return false;

    const objects: LfsObject[] = files.map((f) => ({ oid: f.oid, size: f.size, path: f.abs }));
    const uploaded = await withLfsProgress("Uploading media…", () => gh.lfsUpload(link.owner, link.repo, objects));

    progress("Committing…");
    const commitFiles: Array<{ path: string; content: string | null }> = [
      { path: link.path, content: text },
      { path: manifestPath(link.path), content: manifest },
      ...files.map((f) => ({ path: f.repoPath, content: lfsPointer(f.oid, f.size) })),
      ...stalePaths(oldManifest, link.path, files).map((p) => ({ path: p, content: null })),
    ];
    const ga = mergeGitattributes(attrs?.content ?? null);
    if (ga !== attrs?.content) commitFiles.unshift({ path: ".gitattributes", content: ga });
    // A conflict the user chose to overwrite doesn't need the head check.
    const expected = decision.action === "conflict" ? null : head;
    const res = await gh.commit(link, message?.trim() || defaultCommitMessage(layout.project.name, decision.action === "create"), commitFiles, expected);
    await setBase(link, { sha: await gitBlobSha(text), hash });
    setStatus(`Pushed to ${link.owner}/${link.repo} (${uploaded} ${uploaded === 1 ? "file" : "files"} uploaded)`);
    void res;
    return true;
  } catch (e) {
    throw friendly(e);
  } finally {
    useSync.setState({ busy: null });
  }
}

function friendly(e: unknown): Error {
  if (e instanceof GhError && e.kind === "conflict") return new Error("GitHub changed while pushing. Pull first, or try again.");
  if (e instanceof GhError && e.kind === "auth") return new Error("GitHub sign-in expired or lacks access to this repository. Sign in again.");
  return e instanceof Error ? e : new Error(String(e));
}

/** Download a show's media (per its manifest) into `folder`, next to the show file. */
async function downloadMedia(link: GithubLink, folder: string): Promise<void> {
  const m = await remoteManifest(link);
  if (!m || !m.files.length) return;
  const sep = folder.includes("\\") && !folder.includes("/") ? "\\" : "/";
  const objects: LfsObject[] = m.files.map((f) => ({ oid: f.sha256, size: f.size, path: `${folder}${sep}${f.path.split("/").join(sep)}` }));
  await withLfsProgress("Downloading media…", () => gh.lfsDownload(link.owner, link.repo, objects));
}

/** Pull the linked show from GitHub. */
export async function pullShow(link: GithubLink): Promise<void> {
  try {
    const filePath = await ensureSaved();
    if (!filePath) return;
    progress("Checking GitHub…");
    const remote = await gh.getFile(link);
    const local = repoLayout(useApp.getState().project, filePath, link);
    const localHash = await contentHash(serializeProject(local.project));
    const d = decidePull(await getBase(link), localHash, remote ? { sha: remote.sha, hash: await contentHash(remote.content) } : null);
    if (d.action === "missing") throw new Error(`${link.path} isn't on ${link.owner}/${link.repo}@${link.branch}.`);
    if (d.action === "upToDate") {
      await setBase(link, d.base);
      setStatus("Already up to date");
      return;
    }
    if (d.action === "localAhead") {
      setStatus("GitHub has nothing new. Push to upload your changes.");
      return;
    }
    if (d.action === "conflict" && !(await confirmDialog("Both your copy and GitHub's changed. Replace your copy with GitHub's version?", { okLabel: "Use GitHub's", cancelLabel: "Keep mine" }))) return;
    const text = remote!.content;
    parseProject(text); // validate before touching anything
    await downloadMedia(link, dirname(filePath));
    await writeTextFile(filePath, text);
    loadFromText(text, filePath);
    await setBase(link, { sha: remote!.sha, hash: await contentHash(text) });
    setStatus("Pulled from GitHub");
  } catch (e) {
    throw friendly(e);
  } finally {
    useSync.setState({ busy: null });
  }
}

/** Open a show from GitHub: pick a local folder, download it and its media there, open it. */
export async function openFromGitHub(link: GithubLink): Promise<void> {
  try {
    const folder = await pickFolder();
    if (!folder) return;
    progress("Downloading show…");
    const remote = await gh.getFile(link);
    if (!remote) throw new Error(`${link.path} wasn't found.`);
    parseProject(remote.content);
    const sep = folder.includes("\\") && !folder.includes("/") ? "\\" : "/";
    const path = `${folder.replace(/[\\/]+$/, "")}${sep}${basename(link.path)}`;
    await downloadMedia(link, projectDir(path) ?? folder);
    await writeTextFile(path, remote.content);
    loadFromText(remote.content, path);
    await addRecentFile(path);
    await setBase(link, { sha: remote.sha, hash: await contentHash(remote.content) });
    setStatus(`Opened ${link.path} from ${link.owner}/${link.repo}`);
  } catch (e) {
    throw friendly(e);
  } finally {
    useSync.setState({ busy: null });
  }
}

