/**
 * PowerPoint export (editable). Supported: backgrounds, text boxes with formatting, images,
 * videos (embedded, with poster), shapes, rotation, speaker notes.
 * Not exported: slide transitions, auto-advance timing and looping (PptxGenJS has no API for them).
 */
import PptxGenJS from "pptxgenjs";
import { SLIDE_WIDTH, type Deck, type ShapeElement, type SlideElement, type TextElement } from "../model/schema";
import { getTheme, type Theme } from "../model/themes";
import { resolveBackground, resolveFill, resolveFont, resolveTextColor } from "../render/resolve";

/** Slide is 13.333 in wide (16:9 "wide" layout). */
const PX_PER_IN = SLIDE_WIDTH / 13.333;
const inch = (px: number) => px / PX_PER_IN;
/** 1920px ↔ 960pt, so 1 slide px = 0.5 pt. */
const pt = (px: number) => Math.round(px * 0.5 * 10) / 10;

/** "#AABBCC" / "#abc" → "AABBCC"; null for transparent or unparseable colors. */
export function hexColor(css: string): string | null {
  const c = css.trim().toLowerCase();
  if (c === "transparent" || c === "none") return null;
  const m6 = /^#([0-9a-f]{6})$/.exec(c);
  if (m6) return m6[1]!.toUpperCase();
  const m3 = /^#([0-9a-f]{3})$/.exec(c);
  if (m3) return m3[1]!.split("").map((ch) => ch + ch).join("").toUpperCase();
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c);
  if (rgb) return [rgb[1], rgb[2], rgb[3]].map((v) => Number(v).toString(16).padStart(2, "0")).join("").toUpperCase();
  return null;
}

/** First concrete family of a CSS font stack, as PowerPoint expects. */
export function primaryFont(stack: string): string {
  const generic: Record<string, string> = { "system-ui": "Calibri", "-apple-system": "Calibri", "sans-serif": "Arial", serif: "Times New Roman", monospace: "Courier New", "ui-monospace": "Courier New" };
  const first = stack.split(",")[0]!.trim().replace(/^["']|["']$/g, "");
  return generic[first] ?? first;
}

function box(el: SlideElement) {
  return { x: inch(el.x), y: inch(el.y), w: inch(el.w), h: inch(el.h), rotate: el.rotation || undefined };
}

function textOptions(el: TextElement, theme: Theme): PptxGenJS.TextPropsOptions {
  const st = el.style;
  return {
    ...box(el),
    fontFace: primaryFont(resolveFont(el, theme)),
    fontSize: pt(st.fontSize),
    color: hexColor(resolveTextColor(el, theme)) ?? "000000",
    bold: st.bold,
    italic: st.italic,
    underline: st.underline ? { style: "sng" } : undefined,
    align: st.align,
    valign: st.valign,
    lineSpacingMultiple: st.lineHeight,
    margin: 0,
    fit: "none",
    wrap: true,
  };
}

function shapeType(pptx: PptxGenJS, kind: ShapeElement["shape"]): PptxGenJS.ShapeType {
  switch (kind) {
    case "rect":
      return pptx.ShapeType.rect;
    case "roundRect":
      return pptx.ShapeType.roundRect;
    case "ellipse":
      return pptx.ShapeType.ellipse;
    case "triangle":
      return pptx.ShapeType.triangle;
    case "line":
    case "arrow":
      return pptx.ShapeType.line;
  }
}

export async function exportPptx(deck: Deck): Promise<Uint8Array> {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.title = deck.meta.title;
  pptx.company = "Slidr";
  const theme = getTheme(deck.themeId);
  const dataUrl = (id: string) => {
    const a = deck.assets[id];
    return a ? `${a.mime};base64,${a.data}` : null;
  };

  for (const slide of deck.slides) {
    const s = pptx.addSlide();
    s.background = { color: hexColor(resolveBackground(slide, theme)) ?? "FFFFFF" };
    if (slide.notes) s.addNotes(slide.notes);
    for (const el of slide.elements) {
      switch (el.type) {
        case "text":
          s.addText(el.text, textOptions(el, theme));
          break;
        case "image": {
          const data = dataUrl(el.assetId);
          if (!data) break;
          s.addImage({ data, ...box(el), sizing: { type: el.fit === "cover" ? "cover" : "contain", w: inch(el.w), h: inch(el.h) }, transparency: Math.round((1 - el.opacity) * 100) });
          break;
        }
        case "video": {
          const data = dataUrl(el.assetId);
          if (!data) break;
          const cover = dataUrl(el.posterAssetId) ?? undefined;
          const ext = deck.assets[el.assetId]?.mime.split("/")[1] ?? "mp4";
          s.addMedia({ type: "video", data, extn: ext === "quicktime" ? "mov" : ext, cover, ...box(el) });
          break;
        }
        case "shape": {
          const isLine = el.shape === "line" || el.shape === "arrow";
          const fill = hexColor(resolveFill(el, theme));
          const stroke = hexColor(el.stroke);
          if (isLine) {
            s.addShape(pptx.ShapeType.line, {
              x: inch(el.x),
              y: inch(el.y + el.h / 2),
              w: inch(el.w),
              h: 0,
              rotate: el.rotation || undefined,
              line: { color: stroke ?? "888888", width: pt(Math.max(el.strokeWidth, 1)), endArrowType: el.shape === "arrow" ? "triangle" : undefined },
            });
          } else {
            s.addShape(shapeType(pptx, el.shape), {
              ...box(el),
              fill: fill ? { color: fill } : { type: "none" },
              line: stroke && el.strokeWidth > 0 ? { color: stroke, width: pt(el.strokeWidth) } : { type: "none" },
              rectRadius: el.shape === "roundRect" ? 0.15 : undefined,
            });
          }
          break;
        }
      }
    }
  }
  const out = await pptx.write({ outputType: "uint8array" });
  return out as Uint8Array;
}
