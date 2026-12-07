import { useCallback, useEffect, useRef, useState } from "react";
import { useEditor } from "../state/store";
import { SlideView } from "../render/SlideView";
import { applyNav, keyToNav, openChannel, type Channel, type NavAction } from "./channel";
import { SlideStage } from "./SlideStage";
import { useAutoAdvance } from "./autoAdvance";
import { closeAudienceWindow, openAudienceWindow, type MonitorInfo } from "./windows";

export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function useTimer() {
  const [running, setRunning] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const base = useRef({ startedAt: Date.now(), acc: 0 });
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setElapsed(base.current.acc + Date.now() - base.current.startedAt), 250);
    return () => window.clearInterval(id);
  }, [running]);
  const toggle = () => {
    if (running) base.current.acc += Date.now() - base.current.startedAt;
    else base.current.startedAt = Date.now();
    setRunning(!running);
  };
  const reset = () => {
    base.current = { startedAt: Date.now(), acc: 0 };
    setElapsed(0);
  };
  return { elapsed, running, toggle, reset };
}

/** Presenter console in the main window; the audience sees the slides in a second window. */
export function PresenterView() {
  const deck = useEditor((s) => s.deck);
  const start = useEditor((s) => s.presentStart);
  const [index, setIndex] = useState(() => Math.min(start, deck.slides.length - 1));
  const [black, setBlack] = useState(false);
  const [monitors, setMonitors] = useState<MonitorInfo | null>(null);
  const [swap, setSwap] = useState(0);
  const [clock, setClock] = useState(() => new Date());
  const timer = useTimer();
  const channel = useRef<Channel | null>(null);
  const state = useRef({ index, black, count: deck.slides.length, loop: deck.loop });
  state.current = { index, black, count: deck.slides.length, loop: deck.loop };

  const end = useCallback(() => {
    void closeAudienceWindow();
    const st = useEditor.getState();
    const slide = st.deck.slides[state.current.index];
    if (slide) st.selectSlide(slide.id);
    st.setMode("edit");
  }, []);

  const nav = useCallback(
    (action: NavAction) => {
      if (action === "end") return end();
      if (action === "black") return setBlack((b) => !b);
      setBlack(false);
      setIndex((i) => applyNav(i, state.current.count, action, state.current.loop));
    },
    [end],
  );

  // Channel to the audience window.
  useEffect(() => {
    const ch = openChannel((msg) => {
      if (msg.type === "ready") {
        ch.send({ type: "deck", deck: useEditor.getState().deck });
        ch.send({ type: "goto", index: state.current.index, black: state.current.black });
      } else if (msg.type === "nav") nav(msg.action);
      else if (msg.type === "end") end();
    });
    channel.current = ch;
    return () => {
      ch.send({ type: "end" });
      ch.close();
    };
  }, [nav, end]);

  useEffect(() => {
    let cancelled = false;
    openAudienceWindow(swap)
      .then((m) => !cancelled && setMonitors(m))
      .catch((e: unknown) => console.error("Could not open audience window", e));
    return () => {
      cancelled = true;
    };
  }, [swap]);

  useEffect(() => () => void closeAudienceWindow(), []);

  useEffect(() => {
    channel.current?.send({ type: "deck", deck });
  }, [deck]);

  useEffect(() => {
    channel.current?.send({ type: "goto", index, black });
  }, [index, black]);

  useEffect(() => {
    const id = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement) return;
      const a = keyToNav(e.key);
      if (!a) return;
      e.preventDefault();
      nav(a);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nav]);

  useAutoAdvance(deck.slides[index], index, black, () => nav("next"));

  const slide = deck.slides[index]!;
  const next = deck.slides[index + 1] ?? (deck.loop ? deck.slides[0] : undefined);

  return (
    <div className="presenter" data-testid="presenter">
      <div className="presenter-top">
        <div className="presenter-time">
          <span className="big" data-testid="timer">
            {formatElapsed(timer.elapsed)}
          </span>
          <button onClick={timer.toggle}>{timer.running ? "Pause" : "Resume"}</button>
          <button onClick={timer.reset}>Reset</button>
        </div>
        <div className="presenter-clock">{clock.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div>
        <div className="presenter-actions">
          <span className="muted">
            {monitors ? (monitors.count > 1 ? `Audience on display ${monitors.audienceMonitor + 1} of ${monitors.count}` : "One display: drag the audience window to the projector") : "Opening audience window…"}
          </span>
          {monitors && monitors.count > 1 && <button onClick={() => setSwap((s) => s + 1)}>Swap displays</button>}
          <button onClick={() => nav("black")} aria-pressed={black}>
            Black (B)
          </button>
          <button className="primary" onClick={end}>
            End show (Esc)
          </button>
        </div>
      </div>
      <div className="presenter-main">
        <div className="presenter-current">
          <div className="label">
            Current — {index + 1} / {deck.slides.length}
          </div>
          {/* Videos play (with sound) in the audience window only; this preview shows their still frame. */}
          <SlideStage deck={deck} index={index} black={black} playing={false} onClick={() => nav("next")} />
        </div>
        <div className="presenter-side">
          <div className="label">Next</div>
          {next ? <SlideView deck={deck} slide={next} width={360} className="presenter-next" /> : <div className="presenter-end">End of presentation</div>}
          <div className="label">Notes</div>
          <div className="presenter-notes" data-testid="presenter-notes">
            {slide.notes || <span className="muted">No notes for this slide.</span>}
          </div>
          <div className="presenter-nav">
            <button onClick={() => nav("prev")} disabled={index === 0}>
              ◀ Prev
            </button>
            <button onClick={() => nav("next")} disabled={index === deck.slides.length - 1}>
              Next ▶
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
