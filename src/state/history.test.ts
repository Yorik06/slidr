import { describe, expect, it } from "vitest";
import { COALESCE_MS, HISTORY_LIMIT, emptyHistory, record, redo, undo } from "./history";

describe("undo history", () => {
  it("undoes and redoes", () => {
    let h = emptyHistory<number>();
    h = record(h, 0, null, 0);
    h = record(h, 1, null, 10);
    const u = undo(h, 2)!;
    expect(u.state).toBe(1);
    const u2 = undo(u.history, u.state)!;
    expect(u2.state).toBe(0);
    expect(undo(u2.history, u2.state)).toBeNull();
    const r = redo(u2.history, u2.state)!;
    expect(r.state).toBe(1);
  });

  it("coalesces rapid changes with the same key", () => {
    let h = emptyHistory<number>();
    h = record(h, 0, "drag", 0);
    h = record(h, 1, "drag", 100);
    h = record(h, 2, "drag", 200);
    expect(h.past).toEqual([0]);
    h = record(h, 3, "drag", 200 + COALESCE_MS + 1);
    expect(h.past).toEqual([0, 3]);
  });

  it("clears redo on new change and caps size", () => {
    let h = emptyHistory<number>();
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) h = record(h, i, null, i);
    expect(h.past).toHaveLength(HISTORY_LIMIT);
    const u = undo(h, 999)!;
    expect(u.history.future).toHaveLength(1);
    expect(record(u.history, 5, null, 0).future).toHaveLength(0);
  });
});
