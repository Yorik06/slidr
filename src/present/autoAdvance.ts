import { useEffect, useRef } from "react";
import type { Slide, VideoElement } from "../model/schema";

/** A slide waits for its video when it has one marked "advance when it ends". */
export function waitsForVideo(slide: Slide | undefined): boolean {
  return !!slide?.elements.some((e) => e.type === "video" && e.advanceOnEnd);
}

/** Delay before auto-advancing, or null when the slide advances manually / on video end. */
export function autoAdvanceDelay(slide: Slide | undefined): number | null {
  if (!slide || waitsForVideo(slide)) return null;
  return slide.autoAdvanceMs;
}

/** True when an ended video should move the show on. */
export function shouldAdvanceOnVideoEnd(el: VideoElement): boolean {
  return el.advanceOnEnd;
}

/** Run `advance` after the current slide's auto-advance delay (paused while `paused`). */
export function useAutoAdvance(slide: Slide | undefined, index: number, paused: boolean, advance: () => void): void {
  const cb = useRef(advance);
  cb.current = advance;
  const delay = autoAdvanceDelay(slide);
  useEffect(() => {
    if (paused || delay === null) return;
    const t = window.setTimeout(() => cb.current(), delay);
    return () => window.clearTimeout(t);
  }, [index, delay, paused]);
}
