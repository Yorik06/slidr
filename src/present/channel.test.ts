import { describe, expect, it } from "vitest";
import { applyNav, keyToNav } from "./channel";
import { formatElapsed } from "./PresenterView";

describe("presentation navigation", () => {
  it("maps keys", () => {
    expect(keyToNav("ArrowRight")).toBe("next");
    expect(keyToNav(" ")).toBe("next");
    expect(keyToNav("PageUp")).toBe("prev");
    expect(keyToNav("Escape")).toBe("end");
    expect(keyToNav("x")).toBeNull();
  });
  it("clamps navigation", () => {
    expect(applyNav(0, 3, "prev")).toBe(0);
    expect(applyNav(2, 3, "next")).toBe(2);
    expect(applyNav(1, 3, "last")).toBe(2);
    expect(applyNav(2, 3, "first")).toBe(0);
  });
  it("formats the timer", () => {
    expect(formatElapsed(0)).toBe("00:00");
    expect(formatElapsed(65_000)).toBe("01:05");
    expect(formatElapsed(3_725_000)).toBe("1:02:05");
  });
});
