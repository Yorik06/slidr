/**
 * Pure deck mutations. Each takes a draft (immer) or plain deck and mutates it in place.
 * Keeping them pure and DOM-free makes them unit-testable.
 */
import { current, isDraft, type Draft } from "immer";
import { newId } from "./ids";
import { createSlide } from "./factory";
import type { Deck, LayoutId, Slide, SlideElement } from "./schema";

export function findSlide(deck: Deck, slideId: string): Slide | undefined {
  return deck.slides.find((s) => s.id === slideId);
}

export function slideIndex(deck: Deck, slideId: string): number {
  return deck.slides.findIndex((s) => s.id === slideId);
}

/** Insert a new slide after `afterId` (or at the end). Returns the new slide id. */
export function addSlide(deck: Deck, layout: LayoutId, afterId?: string): string {
  const slide = createSlide(layout);
  const idx = afterId ? slideIndex(deck, afterId) : -1;
  deck.slides.splice(idx >= 0 ? idx + 1 : deck.slides.length, 0, slide);
  return slide.id;
}

/** Deep clone that also works on immer drafts. */
function clone<T>(value: T): T {
  return structuredClone(isDraft(value) ? (current(value as Draft<T>) as T) : value);
}

function cloneWithNewIds(slide: Slide): Slide {
  const copy = clone(slide);
  copy.id = newId("sl");
  for (const el of copy.elements) el.id = newId(el.id.charAt(0));
  return copy;
}

export function duplicateSlide(deck: Deck, slideId: string): string | undefined {
  const idx = slideIndex(deck, slideId);
  const src = deck.slides[idx];
  if (!src) return undefined;
  const copy = cloneWithNewIds(src);
  deck.slides.splice(idx + 1, 0, copy);
  return copy.id;
}

/** Delete a slide. A deck always keeps at least one slide. Returns the id to select next. */
export function deleteSlide(deck: Deck, slideId: string): string {
  const idx = slideIndex(deck, slideId);
  if (idx < 0) return deck.slides[0]!.id;
  if (deck.slides.length === 1) {
    const fresh = createSlide("blank");
    deck.slides.splice(0, 1, fresh);
    return fresh.id;
  }
  deck.slides.splice(idx, 1);
  pruneAssets(deck);
  return deck.slides[Math.min(idx, deck.slides.length - 1)]!.id;
}

export function moveSlide(deck: Deck, from: number, to: number): void {
  if (from === to || from < 0 || to < 0 || from >= deck.slides.length || to >= deck.slides.length) return;
  const [s] = deck.slides.splice(from, 1);
  if (s) deck.slides.splice(to, 0, s);
}

export function addElement(deck: Deck, slideId: string, el: SlideElement): void {
  findSlide(deck, slideId)?.elements.push(el);
}

export function updateElement<T extends SlideElement>(deck: Deck, slideId: string, elId: string, patch: Partial<T>): void {
  const slide = findSlide(deck, slideId);
  const el = slide?.elements.find((e) => e.id === elId);
  if (el) Object.assign(el, patch);
}

export function deleteElements(deck: Deck, slideId: string, ids: readonly string[]): void {
  const slide = findSlide(deck, slideId);
  if (!slide) return;
  slide.elements = slide.elements.filter((e) => !ids.includes(e.id));
  pruneAssets(deck);
}

export function duplicateElements(deck: Deck, slideId: string, ids: readonly string[]): string[] {
  const slide = findSlide(deck, slideId);
  if (!slide) return [];
  const out: string[] = [];
  for (const id of ids) {
    const el = slide.elements.find((e) => e.id === id);
    if (!el) continue;
    const copy = clone(el);
    copy.id = newId(el.id.charAt(0));
    copy.x += 40;
    copy.y += 40;
    slide.elements.push(copy);
    out.push(copy.id);
  }
  return out;
}

export type LayerMove = "front" | "forward" | "backward" | "back";

/** Elements are drawn in array order: index 0 is the back-most layer. */
export function moveLayer(deck: Deck, slideId: string, elId: string, move: LayerMove): void {
  const slide = findSlide(deck, slideId);
  if (!slide) return;
  const els = slide.elements;
  const i = els.findIndex((e) => e.id === elId);
  if (i < 0) return;
  const [el] = els.splice(i, 1);
  if (!el) return;
  const target = move === "front" ? els.length : move === "back" ? 0 : move === "forward" ? Math.min(i + 1, els.length) : Math.max(i - 1, 0);
  els.splice(target, 0, el);
}

/** Remove assets no element references any more. */
export function pruneAssets(deck: Deck): void {
  const used = new Set<string>();
  for (const s of deck.slides)
    for (const e of s.elements) {
      if (e.type === "image" && e.assetId) used.add(e.assetId);
      if (e.type === "video") {
        used.add(e.assetId);
        if (e.posterAssetId) used.add(e.posterAssetId);
      }
    }
  for (const key of Object.keys(deck.assets)) if (!used.has(key)) delete deck.assets[key];
}
