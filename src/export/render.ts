/** Render slides off-screen at full 1920×1080 and rasterize them for export. */
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { toCanvas } from "html-to-image";
import { SLIDE_HEIGHT, SLIDE_WIDTH, type Deck, type Slide } from "../model/schema";
import { SlideView } from "../render/SlideView";

async function waitForImages(root: HTMLElement): Promise<void> {
  const imgs = Array.from(root.querySelectorAll("img"));
  await Promise.all(imgs.map((img) => (img.complete ? Promise.resolve() : img.decode().catch(() => undefined))));
}

/** Render one slide to a canvas at `scale` × 1920×1080. Videos appear as their poster frame. */
export async function renderSlideCanvas(deck: Deck, slide: Slide, scale = 1): Promise<HTMLCanvasElement> {
  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-${SLIDE_WIDTH * 2}px;top:0;width:${SLIDE_WIDTH}px;height:${SLIDE_HEIGHT}px;pointer-events:none;`;
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    flushSync(() => root.render(createElement(SlideView, { deck, slide, width: SLIDE_WIDTH })));
    const surface = host.querySelector<HTMLElement>(".slide-surface");
    if (!surface) throw new Error("Slide failed to render");
    await waitForImages(host);
    await document.fonts.ready;
    return await toCanvas(surface, {
      width: SLIDE_WIDTH,
      height: SLIDE_HEIGHT,
      canvasWidth: SLIDE_WIDTH * scale,
      canvasHeight: SLIDE_HEIGHT * scale,
      pixelRatio: 1,
      cacheBust: false,
      skipFonts: true,
    });
  } finally {
    root.unmount();
    host.remove();
  }
}

export function canvasToBytes(canvas: HTMLCanvasElement, type: "image/png" | "image/jpeg", quality?: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) return reject(new Error("Could not encode image"));
        void blob.arrayBuffer().then((b) => resolve(new Uint8Array(b)), reject);
      },
      type,
      quality,
    );
  });
}

export type Progress = (done: number, total: number) => void;
