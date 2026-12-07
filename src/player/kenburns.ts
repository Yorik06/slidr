/** Ken Burns parameters for a photo: deterministic per item, shared by the player and export. */
export interface KenBurns {
  fromScale: number;
  toScale: number;
  /** Translation in percent of the frame. */
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function kenBurns(id: string): KenBurns {
  const h = hash(id);
  const pick = (shift: number) => Math.round((((h >>> shift) & 0xff) / 255 - 0.5) * 5 * 100) / 100;
  const zoomIn = (h & 1) === 0;
  return { fromScale: zoomIn ? 1 : 1.14, toScale: zoomIn ? 1.14 : 1, fromX: pick(1), fromY: pick(9), toX: pick(17), toY: pick(25) };
}
