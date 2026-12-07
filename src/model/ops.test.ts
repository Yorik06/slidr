import { describe, expect, it } from "vitest";
import { produce } from "immer";
import { createDeck, createImage, createShape } from "./factory";
import { addElement, addSlide, deleteElements, deleteSlide, duplicateSlide, moveLayer, moveSlide } from "./ops";
import { deckSchema, layoutIds } from "./schema";

describe("deck operations", () => {
  it("creates every layout as a valid deck", () => {
    for (const layout of layoutIds) {
      const deck = produce(createDeck(), (d) => {
        addSlide(d, layout);
      });
      expect(deckSchema.safeParse(deck).success).toBe(true);
    }
  });

  it("adds, duplicates, reorders and deletes slides", () => {
    let deck = createDeck();
    const first = deck.slides[0]!.id;
    let added = "";
    deck = produce(deck, (d) => {
      added = addSlide(d, "titleContent", first);
    });
    expect(deck.slides.map((s) => s.id)).toEqual([first, added]);

    let dup = "";
    deck = produce(deck, (d) => {
      dup = duplicateSlide(d, first)!;
    });
    expect(deck.slides).toHaveLength(3);
    expect(deck.slides[1]!.id).toBe(dup);
    expect(deck.slides[1]!.elements[0]!.id).not.toBe(deck.slides[0]!.elements[0]!.id);

    deck = produce(deck, (d) => moveSlide(d, 0, 2));
    expect(deck.slides[2]!.id).toBe(first);

    deck = produce(deck, (d) => {
      deleteSlide(d, first);
    });
    expect(deck.slides).toHaveLength(2);
  });

  it("never leaves a deck without slides", () => {
    const deck = produce(createDeck(), (d) => {
      deleteSlide(d, d.slides[0]!.id);
    });
    expect(deck.slides).toHaveLength(1);
  });

  it("reorders layers", () => {
    const a = createShape("rect");
    const b = createShape("ellipse");
    let deck = produce(createDeck(), (d) => {
      d.slides[0]!.elements = [];
      addElement(d, d.slides[0]!.id, a);
      addElement(d, d.slides[0]!.id, b);
    });
    const sid = deck.slides[0]!.id;
    deck = produce(deck, (d) => moveLayer(d, sid, a.id, "front"));
    expect(deck.slides[0]!.elements.map((e) => e.id)).toEqual([b.id, a.id]);
    deck = produce(deck, (d) => moveLayer(d, sid, a.id, "backward"));
    expect(deck.slides[0]!.elements.map((e) => e.id)).toEqual([a.id, b.id]);
  });

  it("drops unused image assets when elements are deleted", () => {
    const img = createImage("a1", { x: 0, y: 0, w: 10, h: 10 });
    let deck = produce(createDeck(), (d) => {
      d.assets.a1 = { name: "x.png", mime: "image/png", data: "AA==" };
      addElement(d, d.slides[0]!.id, img);
    });
    deck = produce(deck, (d) => deleteElements(d, d.slides[0]!.id, [img.id]));
    expect(deck.assets).toEqual({});
  });
});
