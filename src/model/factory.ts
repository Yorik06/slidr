import { newId } from "./ids";
import {
  CURRENT_VERSION,
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
  type Deck,
  type ImageElement,
  type VideoElement,
  type LayoutId,
  type ShapeElement,
  type ShapeKind,
  type Slide,
  type TextElement,
  type TextStyle,
  type ThemeId,
} from "./schema";

type Role = TextElement["role"];

const ROLE_DEFAULTS: Record<Role, Pick<TextStyle, "fontSize" | "bold" | "lineHeight">> = {
  title: { fontSize: 96, bold: true, lineHeight: 1.1 },
  subtitle: { fontSize: 48, bold: false, lineHeight: 1.25 },
  body: { fontSize: 44, bold: false, lineHeight: 1.4 },
  caption: { fontSize: 32, bold: false, lineHeight: 1.3 },
};

export function textStyle(role: Role, overrides: Partial<TextStyle> = {}): TextStyle {
  return {
    fontFamily: null,
    color: null,
    italic: false,
    underline: false,
    align: "left",
    valign: "top",
    ...ROLE_DEFAULTS[role],
    ...overrides,
  };
}

export function createText(
  role: Role,
  text: string,
  rect: { x: number; y: number; w: number; h: number },
  style: Partial<TextStyle> = {},
): TextElement {
  return { id: newId("t"), type: "text", role, text, rotation: 0, ...rect, style: textStyle(role, style) };
}

export function createShape(shape: ShapeKind, rect?: { x: number; y: number; w: number; h: number }): ShapeElement {
  const isLine = shape === "line" || shape === "arrow";
  const r = rect ?? { x: 760, y: isLine ? 530 : 340, w: 400, h: isLine ? 20 : 400 };
  return {
    id: newId("s"),
    type: "shape",
    shape,
    rotation: 0,
    ...r,
    fill: isLine ? "transparent" : null,
    stroke: isLine ? "#888888" : "transparent",
    strokeWidth: isLine ? 8 : 0,
  };
}

export function createImage(assetId: string, rect: { x: number; y: number; w: number; h: number }): ImageElement {
  return { id: newId("i"), type: "image", assetId, rotation: 0, ...rect, fit: "contain", opacity: 1 };
}

export function createVideo(assetId: string, posterAssetId: string, rect: { x: number; y: number; w: number; h: number }): VideoElement {
  return { id: newId("v"), type: "video", assetId, posterAssetId, rotation: 0, ...rect, fit: "contain", muted: false, loop: false, advanceOnEnd: false };
}

/** Fit media of the given pixel size inside the slide, centered, at most `max` of the slide. */
export function fitImageRect(width: number, height: number, max = 0.7): { x: number; y: number; w: number; h: number } {
  const maxW = SLIDE_WIDTH * max;
  const maxH = SLIDE_HEIGHT * max;
  const scale = Math.min(maxW / Math.max(width, 1), maxH / Math.max(height, 1), max >= 1 ? Infinity : 1);
  const w = Math.max(40, Math.round(width * scale));
  const h = Math.max(40, Math.round(height * scale));
  return { x: Math.round((SLIDE_WIDTH - w) / 2), y: Math.round((SLIDE_HEIGHT - h) / 2), w, h };
}

export const LAYOUTS: ReadonlyArray<{ id: LayoutId; name: string }> = [
  { id: "title", name: "Title" },
  { id: "titleContent", name: "Title + Content" },
  { id: "twoColumn", name: "Two Columns" },
  { id: "imageCaption", name: "Image + Caption" },
  { id: "blank", name: "Blank" },
];

const M = 120; // slide margin

export function layoutElements(layout: LayoutId): Slide["elements"] {
  switch (layout) {
    case "title":
      return [
        createText("title", "Presentation title", { x: M, y: 340, w: SLIDE_WIDTH - 2 * M, h: 220 }, { align: "center", valign: "bottom", fontSize: 120 }),
        createText("subtitle", "Subtitle", { x: M, y: 600, w: SLIDE_WIDTH - 2 * M, h: 120 }, { align: "center" }),
      ];
    case "titleContent":
      return [
        createText("title", "Slide title", { x: M, y: 80, w: SLIDE_WIDTH - 2 * M, h: 160 }, { valign: "bottom" }),
        createText("body", "• First point\n• Second point\n• Third point", { x: M, y: 290, w: SLIDE_WIDTH - 2 * M, h: 700 }),
      ];
    case "twoColumn": {
      const colW = (SLIDE_WIDTH - 2 * M - 80) / 2;
      return [
        createText("title", "Comparison", { x: M, y: 80, w: SLIDE_WIDTH - 2 * M, h: 160 }, { valign: "bottom" }),
        createText("body", "• Left column", { x: M, y: 290, w: colW, h: 700 }),
        createText("body", "• Right column", { x: M + colW + 80, y: 290, w: colW, h: 700 }),
      ];
    }
    case "imageCaption":
      return [
        createImage("", { x: 360, y: 90, w: 1200, h: 720 }),
        createText("caption", "Caption", { x: M, y: 850, w: SLIDE_WIDTH - 2 * M, h: 140 }, { align: "center", valign: "middle" }),
      ];
    case "blank":
      return [];
  }
}

export function createSlide(layout: LayoutId): Slide {
  return {
    id: newId("sl"),
    layout,
    background: null,
    elements: layoutElements(layout),
    notes: "",
    transition: { type: "fade", durationMs: 400 },
    autoAdvanceMs: null,
  };
}

export function createDeck(title = "Untitled deck", themeId: ThemeId = "paper", now: Date = new Date()): Deck {
  const iso = now.toISOString();
  return {
    format: "slidr",
    version: CURRENT_VERSION,
    meta: { title, createdAt: iso, updatedAt: iso },
    themeId,
    size: { width: SLIDE_WIDTH, height: SLIDE_HEIGHT },
    slides: [createSlide("title")],
    assets: {},
    loop: false,
  };
}
