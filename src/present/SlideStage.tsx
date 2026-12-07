import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { SLIDE_HEIGHT, SLIDE_WIDTH, type Deck, type VideoElement } from "../model/schema";
import { SlideView } from "../render/SlideView";

interface Layer {
  key: number;
  index: number;
  cls: string;
}

/** Full-bleed, letterboxed slide with fade/slide transitions between indices. */
export function SlideStage({
  deck,
  index,
  black = false,
  onClick,
  playing = true,
  onMediaEnded,
}: {
  deck: Deck;
  index: number;
  black?: boolean;
  onClick?: () => void;
  /** Play videos on the visible slide. */
  playing?: boolean;
  onMediaEnded?: (el: VideoElement) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const seq = useRef(0);
  const prev = useRef(index);
  const [layers, setLayers] = useState<Layer[]>([{ key: 0, index, cls: "" }]);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const ro = new ResizeObserver(([e]) => e && setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(node);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const from = prev.current;
    prev.current = index;
    if (from === index) {
      setLayers((ls) => (ls.length === 1 && ls[0]!.index === index ? ls : [{ key: ++seq.current, index, cls: "" }]));
      return;
    }
    const slide = deck.slides[index];
    const t = slide?.transition ?? { type: "none", durationMs: 0 };
    if (t.type === "none" || t.durationMs === 0) {
      setLayers([{ key: ++seq.current, index, cls: "" }]);
      return;
    }
    const dir = index > from ? "fwd" : "back";
    setLayers([
      { key: ++seq.current, index: from, cls: `t-${t.type}-out-${dir}` },
      { key: ++seq.current, index, cls: `t-${t.type}-in-${dir}` },
    ]);
    // Keep the incoming layer's key so its video keeps playing instead of remounting.
    const timer = window.setTimeout(() => setLayers((ls) => ls.slice(-1).map((l) => ({ ...l, cls: "" }))), t.durationMs + 30);
    return () => window.clearTimeout(timer);
    // deck changes alone must not restart transitions
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  const width = Math.min(size.w, (size.h * SLIDE_WIDTH) / SLIDE_HEIGHT);
  const dur = deck.slides[index]?.transition.durationMs ?? 0;

  return (
    <div ref={ref} className="stage" onClick={onClick} data-testid="stage">
      {width > 0 &&
        layers.map((l) => {
          const slide = deck.slides[l.index];
          if (!slide) return null;
          return (
            <div key={l.key} className={`stage-layer ${l.cls}`} style={{ "--dur": `${dur}ms` } as CSSProperties}>
              <SlideView
                deck={deck}
                slide={slide}
                width={width}
                playing={playing && l.index === index && !l.cls.includes("-out-")}
                onMediaEnded={onMediaEnded}
              />
            </div>
          );
        })}
      {black && <div className="stage-black" />}
    </div>
  );
}
