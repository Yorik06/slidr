import { describe, expect, it } from "vitest";
import { passOrder, peekNext, slotKey, startSequence, stepBack, stepForward } from "./sequence";

const all = [0, 1, 2, 3, 4];

describe("play order", () => {
  it("plays in order from the chosen item and wraps around", () => {
    expect(passOrder(all, false, 1, 2)).toEqual([2, 3, 4, 0, 1]);
    expect(passOrder(all, false, 1, null)).toEqual(all);
  });

  it("skips unplayable (missing) items", () => {
    expect(passOrder([0, 2, 4], false, 1, 1)).toEqual([0, 2, 4]);
    expect(passOrder([0, 2, 4], false, 1, 2)).toEqual([2, 4, 0]);
  });

  it("shuffles deterministically, starting with the chosen item", () => {
    const a = passOrder(all, true, 42, 3);
    expect(a[0]).toBe(3);
    expect([...a].sort()).toEqual(all);
    expect(passOrder(all, true, 42, 3)).toEqual(a);
    expect(passOrder(all, true, 43, null)).not.toEqual(passOrder(all, true, 44, null));
  });
});

describe("sequence", () => {
  it("stops at the end without loop", () => {
    let s = startSequence(all, false, 1, 3);
    s = stepForward(s, all, false, false)!;
    expect(s.order[s.pos]).toBe(4);
    s = stepForward(s, all, false, false)!;
    expect(s.order[s.pos]).toBe(0);
    s = stepForward(stepForward(s, all, false, false)!, all, false, false)!;
    expect(s.order[s.pos]).toBe(2);
    expect(stepForward(s, all, false, false)).toBeNull();
  });

  it("loops from the first item and gives each pass new slot keys", () => {
    let s = startSequence(all, false, 1, 3);
    for (let i = 0; i < 4; i++) s = stepForward(s, all, false, true)!;
    expect(s.order[s.pos]).toBe(2);
    const k = slotKey(s);
    s = stepForward(s, all, false, true)!;
    expect(s.pass).toBe(1);
    expect(s.order).toEqual(all);
    expect(slotKey(s)).not.toBe(k);
  });

  it("reshuffles each pass without repeating the last item", () => {
    for (let seed = 0; seed < 50; seed++) {
      let s = startSequence(all, true, seed, null);
      for (let i = 0; i < 4; i++) s = stepForward(s, all, true, true)!;
      const last = s.order[s.pos];
      s = stepForward(s, all, true, true)!;
      expect(s.order[0]).not.toBe(last);
      expect([...s.order].sort()).toEqual(all);
    }
  });

  it("peeks the next item without moving and steps back", () => {
    const s = startSequence(all, false, 1, 0);
    expect(peekNext(s, all, false, true)).toEqual({ index: 1, key: "0:1" });
    const n = stepForward(s, all, false, true)!;
    expect(stepBack(n).pos).toBe(0);
    expect(stepBack(s)).toBe(s);
    expect(peekNext(startSequence([7], false, 1, 7), [7], false, false)).toBeNull();
  });
});
