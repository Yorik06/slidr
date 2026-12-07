/**
 * Snapshot-based undo history. Decks are immutable (immer), so storing references is cheap.
 * Consecutive changes with the same coalesce key inside COALESCE_MS merge into one undo step
 * (e.g. a drag or typing in a field).
 */
export const HISTORY_LIMIT = 200;
export const COALESCE_MS = 800;

export interface History<T> {
  past: T[];
  future: T[];
  lastKey: string | null;
  lastAt: number;
}

export function emptyHistory<T>(): History<T> {
  return { past: [], future: [], lastKey: null, lastAt: 0 };
}

/** Record that `previous` is being replaced by a new state. */
export function record<T>(h: History<T>, previous: T, key: string | null, now: number): History<T> {
  const coalesce = key !== null && key === h.lastKey && now - h.lastAt < COALESCE_MS;
  if (coalesce) return { ...h, future: [], lastAt: now };
  const past = [...h.past, previous];
  if (past.length > HISTORY_LIMIT) past.splice(0, past.length - HISTORY_LIMIT);
  return { past, future: [], lastKey: key, lastAt: now };
}

export function undo<T>(h: History<T>, current: T): { history: History<T>; state: T } | null {
  const prev = h.past[h.past.length - 1];
  if (prev === undefined) return null;
  return {
    history: { past: h.past.slice(0, -1), future: [current, ...h.future], lastKey: null, lastAt: 0 },
    state: prev,
  };
}

export function redo<T>(h: History<T>, current: T): { history: History<T>; state: T } | null {
  const next = h.future[0];
  if (next === undefined) return null;
  return {
    history: { past: [...h.past, current], future: h.future.slice(1), lastKey: null, lastAt: 0 },
    state: next,
  };
}
