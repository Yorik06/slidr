import { describe, expect, it } from "vitest";
import { FormatError, parseProject, rebaseProject, serializeProject, suggestedFileName } from "./format";
import { createProject, itemDurationMs, kindFromName, totalDurationMs, type MediaItem, type Project } from "./project";

function item(over: Partial<MediaItem> = {}): MediaItem {
  return {
    id: over.id ?? "i1",
    kind: "image",
    src: { path: "photos/a.jpg" },
    name: "a.jpg",
    size: 1234,
    modifiedAt: "2026-05-01T10:00:00.000Z",
    durationMs: null,
    imageDurationMs: null,
    video: { mode: "full", seconds: 10, muted: false },
    fit: null,
    caption: "",
    ...over,
  };
}

function sample(): Project {
  const p = createProject("Summer", new Date("2026-06-01T00:00:00Z"));
  p.items = [
    item(),
    item({ id: "i2", kind: "video", src: { path: "clips/b.mov" }, name: "b.mov", durationMs: 12_500, video: { mode: "first", seconds: 5, muted: true }, fit: "fill", caption: "Beach" }),
    item({ id: "i3", src: { path: "/Volumes/Card/c.heic" }, name: "c.heic", imageDurationMs: 8000 }),
  ];
  p.settings.music = { path: "music/song.m4a" };
  p.github = { owner: "me", repo: "shows", branch: "main", path: "summer/summer.slidr" };
  return p;
}

describe(".slidr project format", () => {
  it("round-trips", () => {
    const p = sample();
    expect(parseProject(serializeProject(p))).toEqual(p);
  });

  it("is deterministic", () => {
    const p = sample();
    const shuffledKeys = { ...p, settings: { ...p.settings }, items: p.items };
    expect(serializeProject(shuffledKeys)).toBe(serializeProject(p));
  });

  it("rejects old slide decks with a clear message", () => {
    expect(() => parseProject(JSON.stringify({ format: "slidr", version: 1, slides: [] }))).toThrow(/old Slidr presentation editor/);
  });

  it("rejects newer versions, broken JSON and other files", () => {
    expect(() => parseProject(JSON.stringify({ ...sample(), version: 9 }))).toThrow(/newer version/);
    expect(() => parseProject("{")).toThrow(FormatError);
    expect(() => parseProject("{}")).toThrow(/Not a Slidr file/);
  });

  it("points at the invalid field", () => {
    const raw = JSON.parse(serializeProject(sample())) as { items: Array<{ video: { mode: string } }> };
    raw.items[1]!.video.mode = "sometimes";
    expect(() => parseProject(JSON.stringify(raw))).toThrow(/items\.1\.video\.mode/);
  });

  it("rejects duplicate item ids", () => {
    const p = sample();
    p.items[1]!.id = "i1";
    expect(() => parseProject(serializeProject(p))).toThrow(/duplicate item id/);
  });

  it("parses the documented example", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const text = readFileSync(join(process.cwd(), "docs/example.slidr"), "utf8");
    expect(serializeProject(parseProject(text))).toBe(text);
  });

  it("rebases references when saved somewhere else", () => {
    const p = sample();
    const moved = rebaseProject(p, "/Users/me/Shows/summer.slidr", "/Users/me/Archive/2026/summer.slidr");
    expect(moved.items[0]!.src.path).toBe("../../Shows/photos/a.jpg");
    expect(moved.items[2]!.src.path).toBe("/Volumes/Card/c.heic");
    expect(moved.settings.music?.path).toBe("../../Shows/music/song.m4a");
  });

  it("makes absolute paths of a new show relative on first save", () => {
    const p = createProject();
    p.items = [item({ src: { path: "/Users/me/Pictures/Trip/a.jpg" } })];
    expect(rebaseProject(p, null, "/Users/me/Pictures/trip.slidr").items[0]!.src.path).toBe("Trip/a.jpg");
  });

  it("computes durations", () => {
    const p = sample();
    expect(itemDurationMs(p.items[0]!, p.settings)).toBe(5000);
    expect(itemDurationMs(p.items[1]!, p.settings)).toBe(5000);
    expect(itemDurationMs(p.items[2]!, p.settings)).toBe(8000);
    expect(totalDurationMs(p)).toBe(18_000);
    const loop = item({ kind: "video", durationMs: 3000, video: { mode: "loop", seconds: 20, muted: false } });
    expect(itemDurationMs(loop, p.settings)).toBe(20_000);
    expect(itemDurationMs(item({ kind: "video", durationMs: null }), p.settings)).toBeNull();
  });

  it("classifies files", () => {
    expect(kindFromName("IMG_1.HEIC")).toBe("image");
    expect(kindFromName("clip.MOV")).toBe("video");
    expect(kindFromName("song.mp3")).toBeNull();
    expect(suggestedFileName("Trip: Day/1")).toBe("Trip Day1.slidr");
  });
});
