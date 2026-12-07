import { describe, expect, it } from "vitest";
import { createSlide, createVideo } from "../model/factory";
import { applyNav } from "./channel";
import { autoAdvanceDelay, waitsForVideo } from "./autoAdvance";

describe("auto-advance", () => {
  it("uses the slide timer", () => {
    const s = createSlide("blank");
    expect(autoAdvanceDelay(s)).toBeNull();
    s.autoAdvanceMs = 4000;
    expect(autoAdvanceDelay(s)).toBe(4000);
  });

  it("waits for a video marked advance-on-end instead of the timer", () => {
    const s = createSlide("blank");
    s.autoAdvanceMs = 4000;
    const v = createVideo("v", "", { x: 0, y: 0, w: 10, h: 10 });
    s.elements.push(v);
    expect(waitsForVideo(s)).toBe(false);
    v.advanceOnEnd = true;
    expect(waitsForVideo(s)).toBe(true);
    expect(autoAdvanceDelay(s)).toBeNull();
  });

  it("loops back to the first slide only when looping", () => {
    expect(applyNav(2, 3, "next", true)).toBe(0);
    expect(applyNav(2, 3, "next", false)).toBe(2);
    expect(applyNav(1, 3, "next", true)).toBe(2);
  });
});
