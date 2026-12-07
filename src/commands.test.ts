import { describe, expect, it } from "vitest";
import { matchShortcut } from "./commands";

const ev = (key: string, o: { meta?: boolean; shift?: boolean } = {}) => ({ key, metaKey: !!o.meta, ctrlKey: false, shiftKey: !!o.shift });

describe("shortcuts", () => {
  it("maps standard shortcuts", () => {
    expect(matchShortcut(ev("s", { meta: true }), false)).toBe("save");
    expect(matchShortcut(ev("S", { meta: true, shift: true }), false)).toBe("saveAs");
    expect(matchShortcut(ev("z", { meta: true }), false)).toBe("undo");
    expect(matchShortcut(ev("z", { meta: true, shift: true }), false)).toBe("redo");
  });
  it("leaves text undo to text fields", () => {
    expect(matchShortcut(ev("z", { meta: true }), true)).toBeNull();
    expect(matchShortcut(ev("s", { meta: true }), true)).toBe("save");
  });
});
