import { describe, expect, it } from "vitest";
import { createProject, type MediaItem } from "../model/project";
import { absolutePath, clickSelect, formatDuration, itemsFromFiles, matchRelinks, moveItems, sortItems, type ScannedFile } from "./logic";

const file = (path: string, size = 10, modifiedMs = 1_700_000_000_000): ScannedFile => ({ path, name: path.split("/").pop()!, size, modifiedMs });

function items(names: string[]): MediaItem[] {
  return itemsFromFiles(
    names.map((n, i) => file(`/m/${n}`, 10, 1_700_000_000_000 + (names.length - i) * 1000)),
    createProject(),
    null,
  );
}

describe("import", () => {
  it("creates image and video items, skipping other files and duplicates", () => {
    const p = createProject();
    const got = itemsFromFiles([file("/m/a.jpg"), file("/m/b.MOV"), file("/m/readme.txt"), file("/m/song.mp3"), file("/m/a.jpg")], p, null);
    expect(got.map((i) => [i.name, i.kind])).toEqual([
      ["a.jpg", "image"],
      ["b.MOV", "video"],
    ]);
    p.items = got;
    expect(itemsFromFiles([file("/m/a.jpg"), file("/m/c.png")], p, null).map((i) => i.name)).toEqual(["c.png"]);
  });

  it("stores paths relative to a saved project", () => {
    const [it0] = itemsFromFiles([file("/Users/me/Pictures/trip/a.jpg")], createProject(), "/Users/me/Pictures/trip.slidr");
    expect(it0!.src.path).toBe("trip/a.jpg");
    expect(absolutePath(it0!.src, "/Users/me/Pictures/trip.slidr")).toBe("/Users/me/Pictures/trip/a.jpg");
  });
});

describe("sort", () => {
  it("sorts names naturally and stably", () => {
    expect(sortItems(items(["img10.jpg", "img2.jpg", "Img1.jpg"]), "name").map((i) => i.name)).toEqual(["Img1.jpg", "img2.jpg", "img10.jpg"]);
    expect(sortItems(items(["a.jpg", "b.jpg"]), "name", true).map((i) => i.name)).toEqual(["b.jpg", "a.jpg"]);
  });

  it("sorts by modification date", () => {
    // items() gives earlier names later dates.
    expect(sortItems(items(["a.jpg", "b.jpg", "c.jpg"]), "date").map((i) => i.name)).toEqual(["c.jpg", "b.jpg", "a.jpg"]);
  });
});

describe("moveItems", () => {
  const list = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
  const ids = (l: { id: string }[]) => l.map((i) => i.id).join("");

  it("moves one item down and up", () => {
    expect(ids(moveItems(list, ["b"], "d"))).toBe("acdbe");
    expect(ids(moveItems(list, ["d"], "a"))).toBe("dabce");
  });

  it("moves a non-contiguous selection as a block", () => {
    expect(ids(moveItems(list, ["a", "c"], "e"))).toBe("bdeac");
    expect(ids(moveItems(list, ["e", "b"], "a"))).toBe("beacd");
  });

  it("is a no-op when dropped on itself", () => {
    expect(ids(moveItems(list, ["c"], "c"))).toBe("abcde");
    expect(ids(moveItems(list, ["b", "c"], "c"))).toBe("abcde");
  });
});

describe("clickSelect", () => {
  const order = ["a", "b", "c", "d"];
  it("handles plain, toggle and range clicks", () => {
    expect(clickSelect(order, ["a"], "a", "c", "plain")).toEqual({ selected: ["c"], anchor: "c" });
    expect(clickSelect(order, ["a"], "a", "c", "toggle").selected).toEqual(["a", "c"]);
    expect(clickSelect(order, ["a", "c"], "c", "a", "toggle").selected).toEqual(["c"]);
    expect(clickSelect(order, ["b"], "b", "d", "range")).toEqual({ selected: ["b", "c", "d"], anchor: "b" });
    expect(clickSelect(order, ["c"], "c", "a", "range").selected).toEqual(["a", "b", "c"]);
  });
});

describe("matchRelinks", () => {
  it("prefers name and size, then a unique name, using each file once", () => {
    const missing = [
      { id: "1", name: "beach.jpg", size: 500 },
      { id: "2", name: "Beach.JPG", size: 900 },
      { id: "3", name: "clip.mov", size: 7 },
      { id: "4", name: "dup.png", size: 1 },
      { id: "5", name: "gone.png", size: 1 },
    ];
    const cands = [
      file("/new/a/beach.jpg", 900),
      file("/new/b/beach.jpg", 500),
      file("/new/clip.mov", 8),
      file("/new/x/dup.png", 2),
      file("/new/y/dup.png", 3),
    ];
    const m = matchRelinks(missing, cands);
    expect(m.get("1")?.path).toBe("/new/b/beach.jpg");
    expect(m.get("2")?.path).toBe("/new/a/beach.jpg");
    expect(m.get("3")?.path).toBe("/new/clip.mov"); // unique name, size differs
    expect(m.has("4")).toBe(false); // ambiguous
    expect(m.has("5")).toBe(false);
  });
});

it("formats durations", () => {
  expect(formatDuration(4_400)).toBe("0:04");
  expect(formatDuration(75_000)).toBe("1:15");
  expect(formatDuration(3_726_000)).toBe("1:02:06");
});
