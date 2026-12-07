import { useEffect, useRef, useState } from "react";
import type { Deck } from "../model/schema";
import { keyToNav, openChannel, type Channel } from "./channel";
import { SlideStage } from "./SlideStage";

/** Root of the audience window (`?view=audience`). It mirrors the presenter's state. */
export function Audience() {
  const [deck, setDeck] = useState<Deck | null>(null);
  const [pos, setPos] = useState({ index: 0, black: false });
  const ch = useRef<Channel | null>(null);

  useEffect(() => {
    const channel = openChannel((msg) => {
      if (msg.type === "deck") setDeck(msg.deck);
      else if (msg.type === "goto") setPos({ index: msg.index, black: msg.black });
      else if (msg.type === "end") window.close();
    });
    ch.current = channel;
    // Give the listener a moment to register before asking for the deck.
    const t = window.setTimeout(() => channel.send({ type: "ready" }), 150);
    const onKey = (e: KeyboardEvent) => {
      const a = keyToNav(e.key);
      if (!a) return;
      e.preventDefault();
      channel.send({ type: "nav", action: a });
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("keydown", onKey);
      channel.close();
    };
  }, []);

  return (
    <div className="present-root" data-testid="audience">
      {deck ? (
        <SlideStage deck={deck} index={Math.min(pos.index, deck.slides.length - 1)} black={pos.black} onClick={() => ch.current?.send({ type: "nav", action: "next" })}
          onMediaEnded={(el) => el.advanceOnEnd && ch.current?.send({ type: "nav", action: "next" })}
        />
      ) : (
        <div className="stage-waiting">Waiting for presenter…</div>
      )}
    </div>
  );
}
