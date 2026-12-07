import { describe, expect, it } from "vitest";
import { contentHash, decidePull, decidePush, linkKey, normalizeRepoPath } from "./sync";

const base = { sha: "s1", hash: "h1" };

describe("push decisions", () => {
  it("creates missing files", () => {
    expect(decidePush(null, "h1", null)).toEqual({ action: "create" });
    expect(decidePush(base, "h2", null)).toEqual({ action: "create" });
  });
  it("updates when only local changed", () => {
    expect(decidePush(base, "h2", { sha: "s1" })).toEqual({ action: "update", sha: "s1" });
  });
  it("is a no-op when nothing changed", () => {
    expect(decidePush(base, "h1", { sha: "s1" })).toEqual({ action: "upToDate", base });
  });
  it("conflicts when the remote moved", () => {
    expect(decidePush(base, "h2", { sha: "s2", hash: "h3" })).toEqual({ action: "conflict", remoteSha: "s2" });
    expect(decidePush(base, "h1", { sha: "s2", hash: "h3" })).toEqual({ action: "conflict", remoteSha: "s2" });
  });
  it("conflicts when linking to an existing different file without history", () => {
    expect(decidePush(null, "h1", { sha: "s9", hash: "h9" })).toEqual({ action: "conflict", remoteSha: "s9" });
  });
  it("treats identical content as in sync even if shas differ", () => {
    expect(decidePush(base, "h7", { sha: "s7", hash: "h7" })).toEqual({ action: "upToDate", base: { sha: "s7", hash: "h7" } });
  });
});

describe("pull decisions", () => {
  it("reports missing remote files", () => {
    expect(decidePull(base, "h1", null)).toEqual({ action: "missing" });
  });
  it("fast-forwards when only the remote changed", () => {
    expect(decidePull(base, "h1", { sha: "s2", hash: "h2" })).toEqual({ action: "fastForward" });
  });
  it("keeps local edits when the remote did not change", () => {
    expect(decidePull(base, "h5", { sha: "s1", hash: "h1" })).toEqual({ action: "localAhead" });
  });
  it("conflicts when both changed", () => {
    expect(decidePull(base, "h5", { sha: "s2", hash: "h2" })).toEqual({ action: "conflict" });
    expect(decidePull(null, "h5", { sha: "s2", hash: "h2" })).toEqual({ action: "conflict" });
  });
  it("is up to date when contents match", () => {
    expect(decidePull(null, "h2", { sha: "s2", hash: "h2" })).toEqual({ action: "upToDate", base: { sha: "s2", hash: "h2" } });
  });
});

describe("helpers", () => {
  it("hashes content deterministically", async () => {
    expect(await contentHash("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("normalizes repo paths", () => {
    expect(normalizeRepoPath("/decks//talk")).toBe("decks/talk.slidr");
    expect(normalizeRepoPath("a\\b.SLIDR")).toBe("a/b.SLIDR");
    expect(normalizeRepoPath("  ")).toBe("deck.slidr");
  });
  it("builds stable link keys", () => {
    expect(linkKey({ owner: "o", repo: "r", branch: "main", path: "d.slidr" })).toBe("o/r@main:d.slidr");
  });
});
