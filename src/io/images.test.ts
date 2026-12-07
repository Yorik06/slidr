import { describe, expect, it } from "vitest";
import { base64ToBytes, bytesToBase64, isMediaMime, mimeFromName } from "./images";
import { sortMedia } from "../editor/mediaSlideshow";

describe("media helpers", () => {
  it("detects media types from file names", () => {
    expect(mimeFromName("a.JPG")).toBe("image/jpeg");
    expect(mimeFromName("clip.mov")).toBe("video/quicktime");
    expect(mimeFromName("clip.webm")).toBe("video/webm");
    expect(mimeFromName("notes.txt")).toBeNull();
    expect(isMediaMime("video/mp4")).toBe(true);
    expect(isMediaMime("application/pdf")).toBe(false);
  });

  it("round-trips base64", () => {
    const bytes = new Uint8Array(70_000).map((_, i) => i % 256);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });

  it("sorts slideshow files naturally", () => {
    const names = sortMedia([{ name: "IMG_10.jpg" }, { name: "img_2.jpg" }, { name: "IMG_1.mov" }]).map((f) => f.name);
    expect(names).toEqual(["IMG_1.mov", "img_2.jpg", "IMG_10.jpg"]);
  });
});
