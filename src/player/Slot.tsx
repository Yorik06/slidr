/** One media layer in the player: a photo or video with its fit mode, Ken Burns and caption. */
import { useEffect, useRef } from "react";
import type { FitMode, MediaItem } from "../model/project";

export type SlotRole = "current" | "leaving" | "next";

interface Props {
  item: MediaItem;
  url: string | null;
  role: SlotRole;
  /** Playing (not paused/held) and current. */
  running: boolean;
  fit: FitMode;
  kenBurns: boolean;
  /** Display time of this slot (ms), for the Ken Burns animation. */
  durationMs: number;
  caption: string | null;
  transition: string;
  direction: 1 | -1;
  onVideoEnded?: () => void;
  onVideoError?: () => void;
  /** True while this video is audible (for ducking the music). */
  onAudible?: (audible: boolean) => void;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A gentle, item-specific pan and zoom (same every time the item plays). */
function kenBurnsVars(id: string): React.CSSProperties {
  const h = hash(id);
  const pick = (shift: number, span: number) => (((h >>> shift) & 0xff) / 255 - 0.5) * span;
  const zoomIn = (h & 1) === 0;
  return {
    ["--kb-from-scale" as string]: zoomIn ? "1" : "1.14",
    ["--kb-to-scale" as string]: zoomIn ? "1.14" : "1",
    ["--kb-from-x" as string]: `${pick(1, 5)}%`,
    ["--kb-from-y" as string]: `${pick(9, 5)}%`,
    ["--kb-to-x" as string]: `${pick(17, 5)}%`,
    ["--kb-to-y" as string]: `${pick(25, 5)}%`,
  };
}

/** Low-rate, tiny copy of a video's frames for the blurred background (a second decoder would be wasteful). */
function useBlurMirror(video: React.RefObject<HTMLVideoElement | null>, canvas: React.RefObject<HTMLCanvasElement | null>, on: boolean) {
  useEffect(() => {
    if (!on) return;
    const id = window.setInterval(() => {
      const v = video.current;
      const c = canvas.current;
      if (!v || !c || v.readyState < 2) return;
      c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
    }, 120);
    return () => window.clearInterval(id);
  }, [on, video, canvas]);
}

export function Slot(props: Props) {
  const { item, url, role, running, fit } = props;
  const videoRef = useRef<HTMLVideoElement>(null);
  const mirrorRef = useRef<HTMLCanvasElement>(null);
  const isVideo = item.kind === "video";
  const active = role === "current";

  useBlurMirror(videoRef, mirrorRef, isVideo && fit === "blur" && role !== "next");

  // Drive video playback from the slot's role and the player's pause state.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (role === "next") {
      v.pause();
      return;
    }
    if (role === "leaving") {
      v.muted = true;
      return;
    }
    v.muted = item.video.muted;
    if (running) void v.play().catch(() => props.onVideoError?.());
    else v.pause();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, running, item.video.muted]);

  useEffect(() => {
    if (!isVideo || !props.onAudible) return;
    props.onAudible(active && running && !item.video.muted);
    return () => props.onAudible?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, running, item.video.muted, isVideo]);

  const objectFit = fit === "fill" ? "cover" : "contain";
  const kb = !isVideo && props.kenBurns;
  const style: React.CSSProperties = {
    ...(kb ? kenBurnsVars(item.id) : {}),
    ["--kb-ms" as string]: `${props.durationMs}ms`,
    ["--dir" as string]: String(props.direction),
  };
  const cls = ["slot", `slot-${role}`, role === "current" ? `enter-${props.transition}` : role === "leaving" ? `leave-${props.transition}` : "", running ? "" : "paused"].join(" ");

  return (
    <div className={cls} style={style} data-testid={`slot-${role}`} data-name={item.name}>
      {fit === "blur" && url && (
        <div className="slot-backdrop" aria-hidden>
          {isVideo ? <canvas ref={mirrorRef} width={64} height={36} /> : <img src={url} alt="" draggable={false} />}
        </div>
      )}
      <div className={`slot-frame${kb ? " kenburns" : ""}`}>
        {url && !isVideo && <img src={url} alt="" draggable={false} style={{ objectFit }} decoding="async" />}
        {url && isVideo && (
          <video
            ref={videoRef}
            src={url}
            style={{ objectFit }}
            preload="auto"
            playsInline
            muted={role !== "current" || item.video.muted}
            loop={item.video.mode === "loop"}
            onEnded={() => active && props.onVideoEnded?.()}
            onError={() => active && props.onVideoError?.()}
          />
        )}
      </div>
      {props.caption && role !== "next" && <div className="caption">{props.caption}</div>}
    </div>
  );
}
