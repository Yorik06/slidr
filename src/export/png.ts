import type { Deck } from "../model/schema";
import { canvasToBytes, renderSlideCanvas, type Progress } from "./render";

export function pngFileName(base: string, index: number, total: number): string {
  const width = Math.max(2, String(total).length);
  return `${base}-${String(index + 1).padStart(width, "0")}.png`;
}

/** PNG per slide at 1920×1080. */
export async function exportPngs(deck: Deck, base: string, onProgress?: Progress): Promise<Array<{ name: string; bytes: Uint8Array }>> {
  const out: Array<{ name: string; bytes: Uint8Array }> = [];
  for (let i = 0; i < deck.slides.length; i++) {
    const canvas = await renderSlideCanvas(deck, deck.slides[i]!);
    out.push({ name: pngFileName(base, i, deck.slides.length), bytes: await canvasToBytes(canvas, "image/png") });
    onProgress?.(i + 1, deck.slides.length);
  }
  return out;
}
