import type { Theme } from "../model/themes";
import type { ShapeElement, Slide, TextElement } from "../model/schema";

export function resolveFont(el: TextElement, theme: Theme): string {
  if (el.style.fontFamily) return el.style.fontFamily;
  return el.role === "title" ? theme.headingFont : theme.bodyFont;
}

export function resolveTextColor(el: TextElement, theme: Theme): string {
  if (el.style.color) return el.style.color;
  return el.role === "subtitle" || el.role === "caption" ? theme.mutedText : theme.text;
}

export function resolveFill(el: ShapeElement, theme: Theme): string {
  return el.fill ?? theme.accent;
}

export function resolveBackground(slide: Slide, theme: Theme): string {
  return slide.background ?? theme.background;
}
