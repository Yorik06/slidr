import { memo, useEffect, useRef, useState } from "react";
import { itemDurationMs, type MediaItem, type ShowSettings } from "../model/project";
import { formatDuration } from "./logic";

interface Props {
  item: MediaItem;
  url: string | null;
  settings: ShowSettings;
  selected: boolean;
  missing: boolean;
  index: number;
}

/** One tile in the library grid. Videos show a frame from about 10% in. */
export const Thumb = memo(function Thumb({ item, url, settings, selected, missing, index }: Props) {
  const [failed, setFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => setFailed(false), [url]);

  const showMedia = url && !missing && !failed;
  const custom = item.kind === "image" ? item.imageDurationMs !== null : item.video.mode !== "full";
  const dur = itemDurationMs(item, settings);

  return (
    <div className={`thumb${selected ? " selected" : ""}${missing ? " missing" : ""}`} data-testid="thumb" data-name={item.name} aria-selected={selected}>
      <div className="thumb-media">
        {showMedia && item.kind === "image" && <img src={url} alt="" draggable={false} loading="lazy" decoding="async" onError={() => setFailed(true)} />}
        {showMedia && item.kind === "video" && (
          <video
            ref={videoRef}
            src={url}
            preload="metadata"
            muted
            playsInline
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (Number.isFinite(v.duration)) v.currentTime = Math.min(1, v.duration / 10);
            }}
            onError={() => setFailed(true)}
          />
        )}
        {!showMedia && (
          <div className="thumb-placeholder">
            {missing ? "Missing" : failed ? `Can’t preview ${item.name.split(".").pop()?.toUpperCase() ?? ""}` : ""}
          </div>
        )}
      </div>
      <span className="thumb-index">{index + 1}</span>
      {item.kind === "video" && (
        <span className="badge badge-video" title={item.video.muted ? "Video (muted)" : "Video"}>
          {item.video.muted ? "🔇 " : "▶ "}
          {item.durationMs !== null ? formatDuration(item.durationMs) : "–:––"}
        </span>
      )}
      {custom && dur !== null && (
        <span className="badge badge-time" title="Custom display time">
          {item.kind === "video" && item.video.mode === "loop" ? "↻ " : ""}
          {formatDuration(dur)}
        </span>
      )}
      {item.caption && <span className="badge badge-caption" title={item.caption}>Aa</span>}
      <div className="thumb-name" title={item.name}>
        {item.name}
      </div>
    </div>
  );
});
