import type { ThemeId } from "./schema";

export interface Theme {
  id: ThemeId;
  name: string;
  background: string;
  text: string;
  mutedText: string;
  accent: string;
  headingFont: string;
  bodyFont: string;
}

export const FONT_CHOICES: ReadonlyArray<{ label: string; value: string }> = [
  { label: "System Sans", value: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' },
  { label: "Helvetica", value: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
  { label: "Georgia", value: 'Georgia, "Times New Roman", serif' },
  { label: "Palatino", value: '"Palatino Linotype", Palatino, "Book Antiqua", serif' },
  { label: "Trebuchet", value: '"Trebuchet MS", "Lucida Grande", sans-serif' },
  { label: "Verdana", value: "Verdana, Geneva, sans-serif" },
  { label: "Courier", value: '"Courier New", Courier, monospace' },
  { label: "Monospace", value: 'ui-monospace, Menlo, Consolas, "DejaVu Sans Mono", monospace' },
];

const sans = FONT_CHOICES[0]!.value;
const helvetica = FONT_CHOICES[1]!.value;
const georgia = FONT_CHOICES[2]!.value;
const palatino = FONT_CHOICES[3]!.value;
const trebuchet = FONT_CHOICES[4]!.value;

export const THEMES: Readonly<Record<ThemeId, Theme>> = {
  paper: { id: "paper", name: "Paper", background: "#ffffff", text: "#1d1d1f", mutedText: "#6e6e73", accent: "#4f46e5", headingFont: helvetica, bodyFont: sans },
  midnight: { id: "midnight", name: "Midnight", background: "#0f172a", text: "#f1f5f9", mutedText: "#94a3b8", accent: "#38bdf8", headingFont: sans, bodyFont: sans },
  ocean: { id: "ocean", name: "Ocean", background: "#e6f2f8", text: "#0b3954", mutedText: "#4a7a96", accent: "#087e8b", headingFont: trebuchet, bodyFont: trebuchet },
  sunset: { id: "sunset", name: "Sunset", background: "#fff4ec", text: "#3d1f2b", mutedText: "#8c5d6b", accent: "#e4572e", headingFont: georgia, bodyFont: georgia },
  forest: { id: "forest", name: "Forest", background: "#1f2d24", text: "#eef3ea", mutedText: "#a9bfa8", accent: "#9bc53d", headingFont: palatino, bodyFont: palatino },
};

export const THEME_LIST: readonly Theme[] = Object.values(THEMES);

export function getTheme(id: ThemeId): Theme {
  return THEMES[id];
}
