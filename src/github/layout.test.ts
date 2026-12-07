import { describe, expect, it } from "vitest";
import { createProject } from "../model/project";
import { itemsFromFiles } from "../library/logic";
import { buildManifest, gitBlobSha, lfsPointer, manifestPath, mergeGitattributes, parseManifest, repoLayout, sizeCheck, stalePaths } from "./layout";

const link = { owner: "me", repo: "shows", branch: "main", path: "trips/lisbon.slidr" };
const file = (path: string) => ({ path, name: path.split("/").pop()!, size: 1, modifiedMs: 0 });

function project(filePath: string, paths: string[]) {
  const p = createProject("Lisbon");
  p.items = itemsFromFiles(paths.map(file), p, filePath);
  return p;
}

describe("repo layout", () => {
  it("keeps media inside the project folder and moves others under media/", () => {
    const fp = "/Users/me/Shows/lisbon.slidr";
    const p = project(fp, ["/Users/me/Shows/photos/a.jpg", "/Users/me/Pictures/b.jpg", "/Volumes/Card/b.jpg", "/Users/me/Shows/clip.mov"]);
    p.settings.music = { path: "/Users/me/Music/song.mp3" };
    const l = repoLayout(p, fp, link);
    expect(l.files.map((f) => [f.rel, f.repoPath])).toEqual([
      ["photos/a.jpg", "trips/photos/a.jpg"],
      ["media/b.jpg", "trips/media/b.jpg"],
      ["media/b (2).jpg", "trips/media/b (2).jpg"],
      ["clip.mov", "trips/clip.mov"],
      ["media/song.mp3", "trips/media/song.mp3"],
    ]);
    expect(l.project.items.map((i) => i.src.path)).toEqual(["photos/a.jpg", "media/b.jpg", "media/b (2).jpg", "clip.mov"]);
    expect(l.project.settings.music).toEqual({ path: "media/song.mp3" });
    expect(l.project.github).toEqual(link);
    expect(p.items[1]!.src.path).toBe("../Pictures/b.jpg"); // local project untouched
  });

  it("maps the same file used twice to one repo path", () => {
    const fp = "/s/show.slidr";
    const p = project(fp, ["/s/a.jpg"]);
    p.items.push({ ...p.items[0]!, id: "dup" });
    expect(repoLayout(p, fp, { ...link, path: "show.slidr" }).files).toHaveLength(1);
  });

  it("names the manifest after the show", () => {
    expect(manifestPath("trips/lisbon.slidr")).toBe("trips/lisbon.media.json");
  });
});

describe("manifest", () => {
  it("round-trips sorted entries and finds stale files", () => {
    const oid = "a".repeat(64);
    const text = buildManifest([
      { abs: "/x/b.jpg", rel: "media/b.jpg", repoPath: "trips/media/b.jpg", kind: "image", oid, size: 5 },
      { abs: "/x/a.mov", rel: "a.mov", repoPath: "trips/a.mov", kind: "video", oid, size: 9 },
    ]);
    const m = parseManifest(text);
    expect(m.files.map((f) => f.path)).toEqual(["a.mov", "media/b.jpg"]);
    expect(stalePaths(m, "trips/lisbon.slidr", [{ abs: "", rel: "a.mov", repoPath: "trips/a.mov", kind: "video" }])).toEqual(["trips/media/b.jpg"]);
    expect(() => parseManifest('{"format":"slidr-media","version":1,"files":[{"path":"a","size":1,"sha256":"zz","kind":"image"}]}')).toThrow();
  });

  it("writes LFS pointers", () => {
    expect(lfsPointer("ab", 3)).toBe("version https://git-lfs.github.com/spec/v1\noid sha256:ab\nsize 3\n");
  });
});

describe(".gitattributes", () => {
  it("adds LFS rules once and keeps existing lines", () => {
    const fresh = mergeGitattributes(null);
    expect(fresh).toContain("*.jpg filter=lfs diff=lfs merge=lfs -text");
    expect(fresh).toContain("*.MOV filter=lfs diff=lfs merge=lfs -text");
    expect(mergeGitattributes(fresh)).toBe(fresh);
    const mixed = mergeGitattributes("*.psd binary\n*.jpg filter=lfs diff=lfs merge=lfs -text\n");
    expect(mixed.startsWith("*.psd binary\n*.jpg filter=lfs")).toBe(true);
    expect(mixed.match(/^\*\.jpg /gm)).toHaveLength(1);
  });
});

describe("size check", () => {
  const MB = 1024 * 1024;
  it("warns about large files and totals, refuses files over 2 GB", () => {
    expect(sizeCheck([{ rel: "a.jpg", size: 3 * MB }])).toEqual({ error: null, warning: null, totalBytes: 3 * MB });
    expect(sizeCheck([{ rel: "v.mov", size: 80 * MB }]).warning).toMatch(/1 large file \(v\.mov 80 MB\)/);
    expect(sizeCheck(Array.from({ length: 30 }, (_, i) => ({ rel: `${i}.jpg`, size: 8 * MB }))).warning).toMatch(/240 MB of media/);
    expect(sizeCheck([{ rel: "huge.mov", size: 3 * 1024 * MB }]).error).toMatch(/over 2 GB/);
  });
});

it("computes git blob ids", async () => {
  // `printf 'hello\n' | git hash-object --stdin`
  expect(await gitBlobSha("hello\n")).toBe("ce013625030ba8dba906f756967f9e9ca394464a");
});
