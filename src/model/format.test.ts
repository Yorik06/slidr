import { describe, expect, it } from "vitest";
import { produce } from "immer";
import { createDeck, createImage, createShape, createVideo } from "./factory";
import { addElement, addSlide } from "./ops";
import { FormatError, baseName, ensureExtension, parseDeck, serializeDeck, suggestedFileName } from "./format";
import { layoutIds } from "./schema";

function richDeck() {
  return produce(createDeck("Quarterly review", "ocean", new Date("2026-01-02T03:04:05Z")), (d) => {
    for (const l of layoutIds) addSlide(d, l);
    d.assets.a1 = { name: "logo.png", mime: "image/png", data: "iVBORw0KGgo=" };
    addElement(d, d.slides[0]!.id, createImage("a1", { x: 10, y: 20, w: 300, h: 200 }));
    addElement(d, d.slides[1]!.id, createShape("arrow"));
    d.slides[1]!.notes = "Speaker notes\nwith two lines";
    d.slides[2]!.transition = { type: "slide", durationMs: 650 };
    d.assets.v1 = { name: "clip.mp4", mime: "video/mp4", data: "AAAAIGZ0eXA=" };
    d.assets.p1 = { name: "clip.mp4.poster.jpg", mime: "image/jpeg", data: "/9j/4AAQ" };
    const vid = createVideo("v1", "p1", { x: 0, y: 0, w: 1920, h: 1080 });
    vid.advanceOnEnd = true;
    addElement(d, d.slides[3]!.id, vid);
    d.slides[4]!.autoAdvanceMs = 5000;
    d.loop = true;
    d.github = { owner: "me", repo: "talks", branch: "main", path: "decks/q.slidr" };
  });
}

describe(".slidr format", () => {
  it("round-trips every feature losslessly", () => {
    const deck = richDeck();
    const text = serializeDeck(deck);
    expect(parseDeck(text)).toEqual(deck);
  });

  it("serializes deterministically with sorted keys", () => {
    const deck = richDeck();
    const reordered = { ...deck, slides: deck.slides, meta: { updatedAt: deck.meta.updatedAt, title: deck.meta.title, createdAt: deck.meta.createdAt } };
    expect(serializeDeck(reordered)).toBe(serializeDeck(deck));
    const text = serializeDeck(deck);
    expect(text.indexOf('"assets"')).toBeLessThan(text.indexOf('"format"'));
    expect(text.endsWith("\n")).toBe(true);
  });

  it("rejects broken JSON", () => {
    expect(() => parseDeck("{nope")).toThrow(FormatError);
  });

  it("rejects non-Slidr JSON", () => {
    expect(() => parseDeck(JSON.stringify({ hello: 1 }))).toThrow(/Not a Slidr file/);
  });

  it("rejects files from a newer version", () => {
    const raw = JSON.parse(serializeDeck(createDeck())) as Record<string, unknown>;
    raw.version = 99;
    expect(() => parseDeck(JSON.stringify(raw))).toThrow(/newer version/);
  });

  it("reports the path of schema errors", () => {
    const raw = JSON.parse(serializeDeck(createDeck())) as { slides: Array<{ transition: { type: string } }> };
    raw.slides[0]!.transition.type = "spin";
    expect(() => parseDeck(JSON.stringify(raw))).toThrow(/slides\.0\.transition\.type/);
  });

  it("rejects an empty slide list", () => {
    const raw = JSON.parse(serializeDeck(createDeck())) as { slides: unknown[] };
    raw.slides = [];
    expect(() => parseDeck(JSON.stringify(raw))).toThrow(FormatError);
  });

  it("rejects images that reference missing assets", () => {
    const deck = produce(createDeck(), (d) => {
      addElement(d, d.slides[0]!.id, createImage("ghost", { x: 0, y: 0, w: 10, h: 10 }));
    });
    expect(() => parseDeck(serializeDeck(deck))).toThrow(/missing asset/);
  });

  it("rejects videos whose poster asset is missing", () => {
    const deck = produce(createDeck(), (d) => {
      d.assets.v = { name: "a.mp4", mime: "video/mp4", data: "AA==" };
      addElement(d, d.slides[0]!.id, createVideo("v", "nope", { x: 0, y: 0, w: 10, h: 10 }));
    });
    expect(() => parseDeck(serializeDeck(deck))).toThrow(/missing asset "nope"/);
  });

  it("rejects non-media assets", () => {
    const raw = JSON.parse(serializeDeck(createDeck())) as { assets: Record<string, unknown> };
    raw.assets.x = { name: "a.exe", mime: "application/octet-stream", data: "AA==" };
    expect(() => parseDeck(JSON.stringify(raw))).toThrow(FormatError);
  });

  it("allows empty image placeholders", () => {
    const deck = produce(createDeck(), (d) => {
      addSlide(d, "imageCaption");
    });
    expect(() => parseDeck(serializeDeck(deck))).not.toThrow();
  });

  it("strips unknown fields", () => {
    const raw = JSON.parse(serializeDeck(createDeck())) as Record<string, unknown>;
    raw.somethingElse = true;
    expect(parseDeck(JSON.stringify(raw))).not.toHaveProperty("somethingElse");
  });

  it("parses the documented example file", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const text = readFileSync(join(process.cwd(), "docs/example.slidr"), "utf8");
    const deck = parseDeck(text);
    expect(deck.slides.length).toBeGreaterThan(1);
    expect(serializeDeck(deck)).toBe(text);
  });

  it("handles file names", () => {
    expect(baseName("/a/b/talk.slidr")).toBe("talk.slidr");
    expect(baseName("C:\\x\\talk.slidr")).toBe("talk.slidr");
    expect(ensureExtension("/a/talk")).toBe("/a/talk.slidr");
    expect(ensureExtension("/a/talk.SLIDR")).toBe("/a/talk.SLIDR");
    expect(suggestedFileName('Q1: "plan"/v2')).toBe("Q1 planv2.slidr");
    expect(suggestedFileName("   ")).toBe("Untitled deck.slidr");
  });
});
