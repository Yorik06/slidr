/** GitHub sync operations on the open deck. Decisions come from ./sync (unit-tested). */
import { parseDeck, serializeDeck } from "../model/format";
import type { Deck, GithubLink } from "../model/schema";
import { getSetting, setSetting } from "../io/settings";
import { useEditor } from "../state/store";
import { gh, type RepoFileRef } from "./api";
import { contentHash, decidePull, decidePush, defaultCommitMessage, linkKey, type SyncBase } from "./sync";

/** Text used for comparisons: the deck without its own link, so linking alone isn't a change. */
function comparable(deck: Deck): string {
  return serializeDeck({ ...deck, github: undefined });
}

async function hashDeck(deck: Deck): Promise<string> {
  return contentHash(comparable(deck));
}

/** Hash of remote text, normalized through the parser when possible. */
async function hashRemote(text: string): Promise<string> {
  try {
    return await hashDeck(parseDeck(text));
  } catch {
    return contentHash(text);
  }
}

async function getBase(link: GithubLink): Promise<SyncBase | null> {
  return (await getSetting("githubBases"))[linkKey(link)] ?? null;
}

async function setBase(link: GithubLink, base: SyncBase | null): Promise<void> {
  const all = { ...(await getSetting("githubBases")) };
  if (base) all[linkKey(link)] = base;
  else delete all[linkKey(link)];
  await setSetting("githubBases", all);
}

function currentLink(): GithubLink {
  const link = useEditor.getState().deck.github;
  if (!link) throw new Error("This deck is not connected to a GitHub repository.");
  return link;
}

export type PushOutcome =
  | { kind: "pushed"; commitUrl: string; created: boolean }
  | { kind: "upToDate" }
  | { kind: "conflict"; remoteSha: string; remoteText: string };

export async function push(message: string): Promise<PushOutcome> {
  const link = currentLink();
  const deck = useEditor.getState().deck;
  const localHash = await hashDeck(deck);
  const base = await getBase(link);
  const remote = await gh.getFile(link);
  const remoteState = remote ? { sha: remote.sha, hash: base?.sha === remote.sha ? undefined : await hashRemote(remote.content) } : null;
  const decision = decidePush(base, localHash, remoteState);
  switch (decision.action) {
    case "upToDate":
      await setBase(link, decision.base);
      return { kind: "upToDate" };
    case "conflict":
      return { kind: "conflict", remoteSha: decision.remoteSha, remoteText: remote?.content ?? "" };
    case "create":
    case "update": {
      const sha = decision.action === "update" ? decision.sha : null;
      const msg = message.trim() || defaultCommitMessage(deck.meta.title, decision.action === "create");
      const r = await gh.putFile(link, msg, serializeDeck(deck), sha);
      await setBase(link, { sha: r.sha, hash: localHash });
      return { kind: "pushed", commitUrl: r.commit_url, created: decision.action === "create" };
    }
  }
}

/** Conflict resolution "keep mine": overwrite GitHub with the local deck. */
export async function forcePush(message: string, remoteSha: string): Promise<PushOutcome> {
  const link = currentLink();
  const deck = useEditor.getState().deck;
  const msg = message.trim() || defaultCommitMessage(deck.meta.title, false);
  const r = await gh.putFile(link, msg, serializeDeck(deck), remoteSha);
  await setBase(link, { sha: r.sha, hash: await hashDeck(deck) });
  return { kind: "pushed", commitUrl: r.commit_url, created: false };
}

export type PullOutcome =
  | { kind: "updated" }
  | { kind: "upToDate" }
  | { kind: "localAhead" }
  | { kind: "missing" }
  | { kind: "conflict"; remoteSha: string; remoteText: string };

function adopt(remoteText: string, link: GithubLink): Deck {
  const deck = parseDeck(remoteText);
  return { ...deck, github: link };
}

export async function pull(): Promise<PullOutcome> {
  const link = currentLink();
  const deck = useEditor.getState().deck;
  const localHash = await hashDeck(deck);
  const base = await getBase(link);
  const remote = await gh.getFile(link);
  const remoteState = remote ? { sha: remote.sha, hash: await hashRemote(remote.content) } : null;
  const decision = decidePull(base, localHash, remoteState);
  switch (decision.action) {
    case "missing":
      return { kind: "missing" };
    case "upToDate":
      await setBase(link, decision.base);
      return { kind: "upToDate" };
    case "localAhead":
      return { kind: "localAhead" };
    case "fastForward": {
      const next = adopt(remote!.content, link);
      useEditor.getState().replaceDeck(next);
      await setBase(link, { sha: remote!.sha, hash: await hashDeck(next) });
      return { kind: "updated" };
    }
    case "conflict":
      return { kind: "conflict", remoteSha: remote!.sha, remoteText: remote!.content };
  }
}

/** Conflict resolution "keep theirs": replace the local deck with GitHub's version (undoable). */
export async function takeRemote(remoteSha: string, remoteText: string): Promise<void> {
  const link = currentLink();
  const next = adopt(remoteText, link);
  useEditor.getState().replaceDeck(next);
  await setBase(link, { sha: remoteSha, hash: await hashDeck(next) });
}

export function linkDeck(link: GithubLink): void {
  useEditor.getState().update((d) => {
    d.github = link;
  });
}

export function unlinkDeck(): void {
  useEditor.getState().update((d) => {
    delete d.github;
  });
}

/** Open a deck straight from a repository. It opens unsaved locally and stays linked. */
export async function openFromGitHub(ref: RepoFileRef): Promise<void> {
  const remote = await gh.getFile(ref);
  if (!remote) throw new Error(`${ref.path} was not found on ${ref.branch}.`);
  const link: GithubLink = { owner: ref.owner, repo: ref.repo, branch: ref.branch, path: ref.path };
  const deck = adopt(remote.content, link);
  useEditor.getState().loadDeck(deck, null);
  await setBase(link, { sha: remote.sha, hash: await hashDeck(deck) });
}
