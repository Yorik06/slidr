/**
 * Fullscreen slideshow player. Three layers at most: the item leaving (during a transition),
 * the current item, and the next item, mounted early so it is decoded before it is needed.
 * Layers are keyed by their slot in the play sequence, so a preloaded item is never remounted.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { itemDurationMs, type Project } from "../model/project";
import { absolutePath, formatDuration } from "../library/logic";
import { mediaUrl } from "../library/media";
import { peekNext, slotKey, startSequence, stepBack, stepForward, type Sequence } from "./sequence";
import { Slot } from "./Slot";

export interface PlayerProps {
  project: Project;
  filePath: string | null;
  start: number;
  /** Item ids whose files are missing (skipped). */
  missing: ReadonlySet<string>;
  onExit: () => void;
}

const HOLD_MS = 250;
const CONTROLS_MS = 2500;
const TICK_MS = 50;

interface Leaving {
  key: string;
  index: number;
}

export function Player({ project, filePath, start, missing, onExit }: PlayerProps) {
  const { items, settings } = project;
  const playable = useMemo(() => items.map((_, i) => i).filter((i) => !missing.has(items[i]!.id)), [items, missing]);
  const [seq, setSeq] = useState<Sequence>(() => startSequence(playable, settings.shuffle, (Date.now() & 0xffffffff) >>> 0, start));
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  const [controls, setControls] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [audible, setAudible] = useState(false);
  const elapsedRef = useRef(0);
  const running = !paused && !held;

  const index = seq.order[seq.pos];
  const item = index === undefined ? undefined : items[index];
  const next = peekNext(seq, playable, settings.shuffle, settings.loop);
  const transitionMs = settings.transition === "none" ? 0 : settings.transitionMs;
  const url = useCallback((i: number) => mediaUrl(absolutePath(items[i]!.src, filePath)), [items, filePath]);

  // Empty show (or everything missing): nothing to play.
  useEffect(() => {
    if (!playable.length) onExit();
  }, [playable.length, onExit]);

  const seqRef = useRef(seq);
  seqRef.current = seq;
  const exitRef = useRef(onExit);
  exitRef.current = onExit;
  const go = useCallback(
    (dir: 1 | -1) => {
      const s = seqRef.current;
      const n = dir === 1 ? stepForward(s, playable, settings.shuffle, settings.loop) : stepBack(s);
      if (!n) {
        exitRef.current(); // end of a non-looping show
        return;
      }
      if (n === s) return;
      seqRef.current = n;
      elapsedRef.current = 0;
      setLeaving(transitionMs > 0 ? { key: slotKey(s), index: s.order[s.pos]! } : null);
      setDirection(dir);
      setElapsed(0);
      setSeq(n);
    },
    [playable, settings.shuffle, settings.loop, transitionMs],
  );

  // Drop the outgoing layer once the transition is over.
  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(() => setLeaving(null), transitionMs + 50);
    return () => window.clearTimeout(t);
  }, [leaving, transitionMs]);

  // Display clock: images (and timed videos) advance when their time is up.
  const limit = item ? itemDurationMs(item, settings) : null;
  const timed = item && (item.kind === "image" || item.video.mode !== "full");
  useEffect(() => {
    if (!running || !item) return;
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      elapsedRef.current += now - last;
      last = now;
      setElapsed(elapsedRef.current);
      if (timed && limit !== null && elapsedRef.current >= limit) go(1);
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [running, item, timed, limit, go]);

  // Controls auto-hide; the cursor hides with them.
  const hideTimer = useRef<number | undefined>(undefined);
  const poke = useCallback(() => {
    setControls(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setControls(false), CONTROLS_MS);
  }, []);
  useEffect(() => {
    poke();
    return () => window.clearTimeout(hideTimer.current);
  }, [poke]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === " " || e.key === "k") {
        e.preventDefault();
        setPaused((p) => !p);
        poke();
      } else if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "PageDown") {
        e.preventDefault();
        go(1);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp" || e.key === "PageUp") {
        e.preventDefault();
        go(-1);
      } else if (e.key === "Escape") {
        e.preventDefault();
        onExit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, onExit, poke]);

  // Hold anywhere to pause; let go to resume.
  const holdTimer = useRef<number | undefined>(undefined);
  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest(".player-controls")) return;
    holdTimer.current = window.setTimeout(() => setHeld(true), HOLD_MS);
  };
  const onPointerUp = () => {
    window.clearTimeout(holdTimer.current);
    setHeld(false);
  };

  // Background music, ducked while a video with sound plays.
  const musicRef = useRef<HTMLAudioElement>(null);
  const musicUrl = settings.music ? mediaUrl(absolutePath(settings.music, filePath)) : null;
  useEffect(() => {
    const a = musicRef.current;
    if (!a) return;
    a.volume = settings.musicVolume * (audible ? 0.25 : 1);
    if (running) void a.play().catch(() => undefined);
    else a.pause();
  }, [running, audible, settings.musicVolume, musicUrl]);

  if (!item || index === undefined) return <div className="player" />;

  const fitOf = (i: number) => items[i]!.fit ?? settings.fit;
  const captionOf = (i: number) => (settings.showCaptions && items[i]!.caption.trim() ? items[i]!.caption : null);
  const slotProps = (i: number) => ({
    item: items[i]!,
    url: url(i),
    fit: fitOf(i),
    kenBurns: settings.kenBurns,
    durationMs: (itemDurationMs(items[i]!, settings) ?? 10_000) + transitionMs,
    caption: captionOf(i),
    transition: settings.transition,
    direction,
  });
  const progress = limit ? Math.min(1, elapsed / limit) : null;

  return (
    <div
      className={`player${controls ? "" : " idle"}`}
      data-testid="player"
      data-paused={!running}
      onPointerMove={poke}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerUp}
      style={{ ["--t" as string]: `${transitionMs}ms` }}
    >
      {leaving && <Slot key={leaving.key} {...slotProps(leaving.index)} role="leaving" running={running} />}
      <Slot
        key={slotKey(seq)}
        {...slotProps(index)}
        role="current"
        running={running}
        onVideoEnded={() => go(1)}
        onVideoError={() => go(1)}
        onAudible={setAudible}
      />
      {next && next.key !== slotKey(seq) && next.key !== leaving?.key && <Slot key={next.key} {...slotProps(next.index)} role="next" running={false} />}

      {musicUrl && <audio ref={musicRef} src={musicUrl} loop preload="auto" />}

      {!running && <div className="pause-badge">{held ? "Paused — release to continue" : "Paused"}</div>}

      <div className="player-controls" onPointerMove={(e) => e.stopPropagation()} onMouseEnter={() => window.clearTimeout(hideTimer.current)} onMouseLeave={poke}>
        <button type="button" aria-label="Previous" onClick={() => go(-1)} disabled={seq.pos === 0}>
          ⏮
        </button>
        <button type="button" aria-label={running ? "Pause" : "Play"} onClick={() => setPaused((p) => !p)} data-testid="toggle-pause">
          {running ? "⏸" : "▶"}
        </button>
        <button type="button" aria-label="Next" onClick={() => go(1)}>
          ⏭
        </button>
        <span className="player-pos" data-testid="player-pos">
          {seq.pos + 1} / {seq.order.length}
          {settings.shuffle ? " · shuffle" : ""}
        </span>
        <span className="player-name">{item.name}</span>
        <span className="player-progress" aria-hidden>
          <span style={{ width: progress === null ? "0%" : `${progress * 100}%` }} />
        </span>
        <span className="player-time">{limit ? `${formatDuration(elapsed)} / ${formatDuration(limit)}` : formatDuration(elapsed)}</span>
        <button type="button" aria-label="Exit slideshow" onClick={onExit} data-testid="exit-player">
          ✕
        </button>
      </div>
    </div>
  );
}
