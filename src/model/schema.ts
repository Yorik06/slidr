import { z } from "zod";

/** Logical slide size. All element coordinates use this space. */
export const SLIDE_WIDTH = 1920;
export const SLIDE_HEIGHT = 1080;

export const CURRENT_VERSION = 1 as const;

const box = {
  id: z.string().min(1),
  x: z.number(),
  y: z.number(),
  w: z.number().positive(),
  h: z.number().positive(),
  rotation: z.number(),
};

export const textStyleSchema = z.object({
  /** null = use the theme font for the element's role. */
  fontFamily: z.string().nullable(),
  fontSize: z.number().positive(),
  /** null = use the theme text color. */
  color: z.string().nullable(),
  bold: z.boolean(),
  italic: z.boolean(),
  underline: z.boolean(),
  align: z.enum(["left", "center", "right"]),
  valign: z.enum(["top", "middle", "bottom"]),
  lineHeight: z.number().positive(),
});

export const textElementSchema = z.object({
  ...box,
  type: z.literal("text"),
  role: z.enum(["title", "subtitle", "body", "caption"]),
  text: z.string(),
  style: textStyleSchema,
});

export const imageElementSchema = z.object({
  ...box,
  type: z.literal("image"),
  /** Key into deck.assets, or "" for an empty image placeholder. */
  assetId: z.string(),
  fit: z.enum(["contain", "cover"]),
  opacity: z.number().min(0).max(1),
});

export const shapeKinds = ["rect", "roundRect", "ellipse", "triangle", "line", "arrow"] as const;

export const shapeElementSchema = z.object({
  ...box,
  type: z.literal("shape"),
  shape: z.enum(shapeKinds),
  /** null = theme accent color. "transparent" for no fill. */
  fill: z.string().nullable(),
  stroke: z.string(),
  strokeWidth: z.number().min(0),
});

export const elementSchema = z.discriminatedUnion("type", [textElementSchema, imageElementSchema, shapeElementSchema]);

export const layoutIds = ["title", "titleContent", "twoColumn", "imageCaption", "blank"] as const;
export const themeIds = ["paper", "midnight", "ocean", "sunset", "forest"] as const;
export const transitionTypes = ["none", "fade", "slide"] as const;

export const slideSchema = z.object({
  id: z.string().min(1),
  layout: z.enum(layoutIds),
  /** null = theme background. */
  background: z.string().nullable(),
  elements: z.array(elementSchema),
  notes: z.string(),
  transition: z.object({
    type: z.enum(transitionTypes),
    durationMs: z.number().int().min(0).max(5000),
  }),
});

export const assetSchema = z.object({
  name: z.string(),
  mime: z.string().regex(/^image\//),
  /** Base64 encoded bytes (no data: prefix). */
  data: z.string(),
});

export const githubLinkSchema = z.object({
  owner: z.string().min(1),
  repo: z.string().min(1),
  branch: z.string().min(1),
  path: z.string().min(1),
});

export const deckSchema = z.object({
  format: z.literal("slidr"),
  version: z.literal(CURRENT_VERSION),
  meta: z.object({
    title: z.string(),
    createdAt: z.string(),
    updatedAt: z.string(),
  }),
  themeId: z.enum(themeIds),
  size: z.object({ width: z.literal(SLIDE_WIDTH), height: z.literal(SLIDE_HEIGHT) }),
  slides: z.array(slideSchema).min(1),
  assets: z.record(z.string(), assetSchema),
  github: githubLinkSchema.optional(),
});

export type TextStyle = z.infer<typeof textStyleSchema>;
export type TextElement = z.infer<typeof textElementSchema>;
export type ImageElement = z.infer<typeof imageElementSchema>;
export type ShapeElement = z.infer<typeof shapeElementSchema>;
export type ShapeKind = ShapeElement["shape"];
export type SlideElement = z.infer<typeof elementSchema>;
export type LayoutId = (typeof layoutIds)[number];
export type ThemeId = (typeof themeIds)[number];
export type TransitionType = (typeof transitionTypes)[number];
export type Slide = z.infer<typeof slideSchema>;
export type Asset = z.infer<typeof assetSchema>;
export type GithubLink = z.infer<typeof githubLinkSchema>;
export type Deck = z.infer<typeof deckSchema>;
