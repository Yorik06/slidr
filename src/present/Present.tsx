import { useEffect, useState } from "react";
import { useEditor } from "../state/store";
import { applyNav, keyToNav } from "./channel";
import { SlideStage } from "./SlideStage";
import { shouldAdvanceOnVideoEnd, useAutoAdvance } from "./autoAdvance";
import { setFullscreen } from "./windows";

/** Single-screen fullscreen presentation in the main window. */
export function Present() {
  const deck = useEditor((s) => s.deck);
  const start = useEditor((s) => s.presentStart);
  const [index, setIndex] = useState(() => Math.min(start, deck.slides.length - 1));
  const [black, setBlack] = useState(false);
  const exit = () => {
    void setFullscreen(false);
    const st = useEditor.getState();
    const slide = st.deck.slides[index];
    if (slide) st.selectSlide(slide.id);
    st.setMode("edit");
  };

  useEffect(() => {
    void setFullscreen(true);
  }, []);

  const count = deck.slides.length;
  const advance = () => setIndex((i) => applyNav(i, count, "next", deck.loop));
  useAutoAdvance(deck.slides[index], index, black, advance);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const nav = keyToNav(e.key);
      if (!nav) return;
      e.preventDefault();
      if (nav === "end") return exit();
      if (nav === "black") return setBlack((b) => !b);
      setBlack(false);
      setIndex((i) => applyNav(i, deck.slides.length, nav, deck.loop));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="present-root" data-testid="present" onContextMenu={(e) => (e.preventDefault(), setIndex((i) => applyNav(i, deck.slides.length, "prev")))}>
      <SlideStage
        deck={deck}
        index={index}
        black={black}
        onClick={advance}
        onMediaEnded={(el) => shouldAdvanceOnVideoEnd(el) && advance()}
      />
      <div className="present-hud">
        <span>
          {index + 1} / {deck.slides.length}
        </span>
        <button onClick={exit}>Exit (Esc)</button>
      </div>
    </div>
  );
}
