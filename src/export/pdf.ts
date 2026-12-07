import { jsPDF } from "jspdf";
import { SLIDE_HEIGHT, SLIDE_WIDTH, type Deck } from "../model/schema";
import { renderSlideCanvas, type Progress } from "./render";

/** One page per slide, each a full-resolution raster of the slide (fonts and layout match exactly). */
export async function exportPdf(deck: Deck, onProgress?: Progress): Promise<Uint8Array> {
  const doc = new jsPDF({ orientation: "landscape", unit: "px", format: [SLIDE_WIDTH, SLIDE_HEIGHT], hotfixes: ["px_scaling"], compress: true });
  doc.setProperties({ title: deck.meta.title, creator: "Slidr" });
  for (let i = 0; i < deck.slides.length; i++) {
    const canvas = await renderSlideCanvas(deck, deck.slides[i]!);
    if (i > 0) doc.addPage([SLIDE_WIDTH, SLIDE_HEIGHT], "landscape");
    doc.addImage(canvas, "JPEG", 0, 0, SLIDE_WIDTH, SLIDE_HEIGHT, undefined, "FAST");
    onProgress?.(i + 1, deck.slides.length);
  }
  return new Uint8Array(doc.output("arraybuffer"));
}
