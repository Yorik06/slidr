import { memo, type CSSProperties } from "react";
import { SLIDE_HEIGHT, SLIDE_WIDTH, type Deck, type Slide, type VideoElement } from "../model/schema";
import { getTheme } from "../model/themes";
import { ElementView } from "./ElementView";
import { resolveBackground } from "./resolve";

export interface SlideViewProps {
  deck: Deck;
  slide: Slide;
  /** Rendered width in CSS px; height follows the 16:9 ratio. */
  width: number;
  /** Hide these element ids (e.g. the element being edited). */
  hiddenIds?: readonly string[];
  /** Show empty image placeholders (editor only). */
  placeholders?: boolean;
  className?: string;
  style?: CSSProperties;
  /** Play videos (presentation only). Otherwise videos show their still frame. */
  playing?: boolean;
  onMediaEnded?: (el: VideoElement) => void;
}

/** Renders a slide at its logical 1920×1080 size, scaled to `width`. Used by editor, thumbnails, presenter and export. */
export const SlideView = memo(function SlideView({ deck, slide, width, hiddenIds, placeholders = false, className, style, playing = false, onMediaEnded }: SlideViewProps) {
  const theme = getTheme(deck.themeId);
  const scale = width / SLIDE_WIDTH;
  return (
    <div
      className={className}
      style={{ width, height: SLIDE_HEIGHT * scale, overflow: "hidden", position: "relative", ...style }}
    >
      <div
        className="slide-surface"
        style={{
          width: SLIDE_WIDTH,
          height: SLIDE_HEIGHT,
          transform: `scale(${scale})`,
          transformOrigin: "0 0",
          position: "absolute",
          left: 0,
          top: 0,
          background: resolveBackground(slide, theme),
          overflow: "hidden",
        }}
      >
        {slide.elements.map((el) =>
          hiddenIds?.includes(el.id) ? null : <ElementView key={el.id} el={el} deck={deck} theme={theme} placeholders={placeholders} playing={playing} onMediaEnded={onMediaEnded} />,
        )}
      </div>
    </div>
  );
});
