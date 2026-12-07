import { describe, expect, it } from "vitest";
import { basename, dirname, isAbsolute, relativePath, resolvePath, storePath } from "./paths";

describe("paths", () => {
  it("detects absolute paths", () => {
    expect(isAbsolute("/Users/me/a.jpg")).toBe(true);
    expect(isAbsolute("C:\\pics\\a.jpg")).toBe(true);
    expect(isAbsolute("photos/a.jpg")).toBe(false);
  });

  it("splits names", () => {
    expect(dirname("/a/b/show.slidr")).toBe("/a/b");
    expect(dirname("C:\\a\\show.slidr")).toBe("C:/a");
    expect(basename("C:\\a\\x.jpg")).toBe("x.jpg");
  });

  it("makes POSIX paths relative", () => {
    expect(relativePath("/Users/me/Shows", "/Users/me/Shows/photos/a.jpg")).toBe("photos/a.jpg");
    expect(relativePath("/Users/me/Shows", "/Users/me/Pictures/b.png")).toBe("../Pictures/b.png");
  });

  it("makes Windows paths relative, case-insensitively, and refuses across drives", () => {
    expect(relativePath("C:\\Shows", "c:\\shows\\Trip\\a.jpg")).toBe("Trip/a.jpg");
    expect(relativePath("C:\\Shows", "D:\\Pics\\a.jpg")).toBeNull();
  });

  it("resolves stored references", () => {
    expect(resolvePath("/Users/me/Shows", "photos/a.jpg")).toBe("/Users/me/Shows/photos/a.jpg");
    expect(resolvePath("/Users/me/Shows", "../Pictures/b.png")).toBe("/Users/me/Pictures/b.png");
    expect(resolvePath("C:\\Shows", "Trip/a.jpg")).toBe("C:\\Shows\\Trip\\a.jpg");
    expect(resolvePath("/x", "/abs/a.jpg")).toBe("/abs/a.jpg");
    expect(resolvePath(null, "/abs/a.jpg")).toBe("/abs/a.jpg");
  });

  it("round-trips store and resolve", () => {
    for (const [dir, file] of [
      ["/Users/me/Shows", "/Users/me/Movies/clip.mov"],
      ["C:\\Users\\me\\Shows", "C:\\Users\\me\\Videos\\clip.mp4"],
      ["C:\\Shows", "E:\\Camera\\img.heic"],
    ] as const) {
      const stored = storePath(dir, file);
      expect(resolvePath(dir, stored).toLowerCase()).toBe(file.toLowerCase());
    }
  });
});
