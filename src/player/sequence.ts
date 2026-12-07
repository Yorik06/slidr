/**
 * Play order. Pure and deterministic (seeded) so it can be tested and so the player window and
 * main window agree on what plays next.
 */

/** Small fast PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(xs: number[], rand: () => number): number[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/**
 * One pass over the playable item indices. Without shuffle it starts at `start` and wraps
 * around; with shuffle `start` plays first and the rest are shuffled. `avoidFirst` keeps a
 * reshuffled pass from repeating the item that just played.
 */
export function passOrder(playable: readonly number[], shuffle: boolean, seed: number, start: number | null, avoidFirst: number | null = null): number[] {
  if (!playable.length) return [];
  const startAt = start !== null && playable.includes(start) ? start : null;
  if (!shuffle) {
    const i = startAt === null ? 0 : playable.indexOf(startAt);
    return [...playable.slice(i), ...playable.slice(0, i)];
  }
  const rand = rng(seed);
  if (startAt !== null) return [startAt, ...shuffled(playable.filter((x) => x !== startAt), rand)];
  const out = shuffled(playable as number[], rand);
  if (avoidFirst !== null && out.length > 1 && out[0] === avoidFirst) [out[0], out[1]] = [out[1]!, out[0]!];
  return out;
}

export interface Sequence {
  order: number[];
  pos: number;
  /** Increments every time the order wraps around (loop) — part of each slot's identity. */
  pass: number;
  seed: number;
}

export function startSequence(playable: readonly number[], shuffle: boolean, seed: number, start: number | null): Sequence {
  return { order: passOrder(playable, shuffle, seed, start), pos: 0, pass: 0, seed };
}

/** The sequence after moving forward one item, or null at the end when not looping. */
export function stepForward(seq: Sequence, playable: readonly number[], shuffle: boolean, loop: boolean): Sequence | null {
  if (seq.pos + 1 < seq.order.length) return { ...seq, pos: seq.pos + 1 };
  if (!loop || !playable.length) return null;
  const seed = (seq.seed * 1664525 + 1013904223) >>> 0;
  const last = seq.order[seq.pos] ?? null;
  // A non-shuffled loop restarts from the first item, not from where playback began.
  return { order: passOrder(playable, shuffle, seed, shuffle ? null : playable[0]!, last), pos: 0, pass: seq.pass + 1, seed };
}

export function stepBack(seq: Sequence): Sequence {
  return seq.pos > 0 ? { ...seq, pos: seq.pos - 1 } : seq;
}

/** What plays after the current item (for preloading), without committing to it. */
export function peekNext(seq: Sequence, playable: readonly number[], shuffle: boolean, loop: boolean): { index: number; key: string } | null {
  const next = stepForward(seq, playable, shuffle, loop);
  return next ? { index: next.order[next.pos]!, key: slotKey(next) } : null;
}

export function slotKey(seq: Sequence): string {
  return `${seq.pass}:${seq.pos}`;
}
