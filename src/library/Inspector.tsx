/** Right-hand panel: settings for the selected items, or for the whole show. */
import { useApp } from "../state/store";
import { fitModes, transitions, type FitMode, type MediaItem, type Project, type Transition, type VideoMode } from "../model/project";
import { basename } from "../model/paths";
import { chooseMusic, clearMusic, locateItem, useMedia } from "./actions";
import { absolutePath, formatDuration } from "./logic";

const FIT_LABEL: Record<FitMode, string> = { fit: "Fit", fill: "Fill", blur: "Fit, blurred background" };
const TRANSITION_LABEL: Record<Transition, string> = { crossfade: "Crossfade", slide: "Slide", zoom: "Zoom", none: "None" };

function common<T>(items: MediaItem[], get: (i: MediaItem) => T): T | undefined {
  const first = get(items[0]!);
  return items.every((i) => Object.is(get(i), first)) ? first : undefined;
}

const secs = (ms: number) => Math.round(ms / 100) / 10;

function NumberField(props: { label: string; value: number | undefined; min: number; max: number; step?: number; suffix?: string; onChange: (v: number) => void; testId?: string }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <span className="field-number">
        <input
          type="number"
          data-testid={props.testId}
          min={props.min}
          max={props.max}
          step={props.step ?? 1}
          value={props.value ?? ""}
          placeholder="Mixed"
          onChange={(e) => {
            const v = e.currentTarget.valueAsNumber;
            if (Number.isFinite(v)) props.onChange(Math.min(props.max, Math.max(props.min, v)));
          }}
        />
        {props.suffix && <em>{props.suffix}</em>}
      </span>
    </label>
  );
}

function Toggle(props: { label: string; checked: boolean | undefined; onChange: (v: boolean) => void; testId?: string }) {
  return (
    <label className="toggle">
      <input
        type="checkbox"
        data-testid={props.testId}
        checked={props.checked ?? false}
        ref={(el) => {
          if (el) el.indeterminate = props.checked === undefined;
        }}
        onChange={(e) => props.onChange(e.currentTarget.checked)}
      />
      <span>{props.label}</span>
    </label>
  );
}

function ItemSettings({ items }: { items: MediaItem[] }) {
  const update = useApp((s) => s.update);
  const settings = useApp((s) => s.project.settings);
  const filePath = useApp((s) => s.filePath);
  const missing = useMedia((s) => s.missing);
  const ids = new Set(items.map((i) => i.id));
  const edit = (key: string, f: (i: MediaItem) => void) =>
    update((d) => {
      for (const i of d.items) if (ids.has(i.id)) f(i);
    }, `${key}:${[...ids].join(",")}`);

  const images = items.filter((i) => i.kind === "image");
  const videos = items.filter((i) => i.kind === "video");
  const one = items.length === 1 ? items[0]! : null;
  const fit = common(items, (i) => i.fit);

  return (
    <>
      <header className="panel-head">
        <h2>{one ? one.name : `${items.length} items`}</h2>
        {one && <p className="muted small" title={absolutePath(one.src, filePath)}>{one.kind === "video" && one.durationMs !== null ? `Video · ${formatDuration(one.durationMs)}` : one.kind === "video" ? "Video" : "Photo"}</p>}
      </header>

      {items.some((i) => missing.has(i.id)) && (
        <section className="panel-section warn">
          <p>{one ? "This file can’t be found." : "Some of these files can’t be found."}</p>
          {one && (
            <button type="button" onClick={() => void locateItem(one.id)}>
              Locate…
            </button>
          )}
        </section>
      )}

      {images.length > 0 && (
        <section className="panel-section">
          <h3>{videos.length ? "Photos" : "Display time"}</h3>
          <Toggle
            label={`Use show default (${secs(settings.imageDurationMs)} s)`}
            checked={common(images, (i) => i.imageDurationMs === null)}
            onChange={(v) => edit("imgdef", (i) => (i.imageDurationMs = i.kind === "image" ? (v ? null : settings.imageDurationMs) : i.imageDurationMs))}
          />
          {common(images, (i) => i.imageDurationMs === null) === false && (
            <NumberField
              label="Show for"
              suffix="s"
              min={0.5}
              max={3600}
              step={0.5}
              testId="item-duration"
              value={(() => {
                const c = common(images, (i) => i.imageDurationMs);
                return c == null ? undefined : secs(c);
              })()}
              onChange={(v) => edit("imgdur", (i) => i.kind === "image" && (i.imageDurationMs = Math.round(v * 1000)))}
            />
          )}
        </section>
      )}

      {videos.length > 0 && (
        <section className="panel-section">
          <h3>{images.length ? "Videos" : "Playback"}</h3>
          <label className="field">
            <span>Play</span>
            <select
              data-testid="video-mode"
              value={common(videos, (i) => i.video.mode) ?? ""}
              onChange={(e) => edit("vmode", (i) => i.kind === "video" && (i.video.mode = e.currentTarget.value as VideoMode))}
            >
              {common(videos, (i) => i.video.mode) === undefined && <option value="">Mixed</option>}
              <option value="full">Whole video</option>
              <option value="first">First part</option>
              <option value="loop">Loop for a set time</option>
            </select>
          </label>
          {common(videos, (i) => i.video.mode) !== "full" && (
            <NumberField
              label={common(videos, (i) => i.video.mode) === "loop" ? "Loop for" : "Play first"}
              suffix="s"
              min={1}
              max={3600}
              value={common(videos, (i) => i.video.seconds)}
              onChange={(v) => edit("vsec", (i) => i.kind === "video" && (i.video.seconds = v))}
            />
          )}
          <Toggle label="Mute" checked={common(videos, (i) => i.video.muted)} onChange={(v) => edit("vmute", (i) => i.kind === "video" && (i.video.muted = v))} />
        </section>
      )}

      <section className="panel-section">
        <h3>Framing</h3>
        <label className="field">
          <span>Fit</span>
          <select value={fit === undefined ? "mixed" : (fit ?? "default")} onChange={(e) => edit("fit", (i) => (i.fit = e.currentTarget.value === "default" ? null : (e.currentTarget.value as FitMode)))}>
            {fit === undefined && <option value="mixed">Mixed</option>}
            <option value="default">Show default ({FIT_LABEL[settings.fit]})</option>
            {fitModes.map((f) => (
              <option key={f} value={f}>
                {FIT_LABEL[f]}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section className="panel-section">
        <h3>Caption</h3>
        <textarea
          rows={3}
          data-testid="caption"
          placeholder={common(items, (i) => i.caption) === undefined ? "Mixed" : "Add a caption"}
          value={common(items, (i) => i.caption) ?? ""}
          onChange={(e) => {
            const v = e.currentTarget.value;
            edit("caption", (i) => (i.caption = v));
          }}
        />
      </section>
    </>
  );
}

function ShowSettingsPanel({ project }: { project: Project }) {
  const update = useApp((s) => s.update);
  const filePath = useApp((s) => s.filePath);
  const musicMissing = useMedia((s) => s.musicMissing);
  const s = project.settings;
  const set = <K extends keyof typeof s>(key: K, value: (typeof s)[K]) =>
    update((d) => {
      d.settings[key] = value;
    }, `settings.${key}`);

  return (
    <>
      <header className="panel-head">
        <h2>Show settings</h2>
        <p className="muted small">Apply to every item unless it has its own setting.</p>
      </header>
      <section className="panel-section">
        <h3>Timing</h3>
        <NumberField label="Photo time" suffix="s" min={0.5} max={3600} step={0.5} value={secs(s.imageDurationMs)} onChange={(v) => set("imageDurationMs", Math.round(v * 1000))} testId="default-duration" />
        <label className="field">
          <span>Transition</span>
          <select data-testid="transition" value={s.transition} onChange={(e) => set("transition", e.currentTarget.value as Transition)}>
            {transitions.map((t) => (
              <option key={t} value={t}>
                {TRANSITION_LABEL[t]}
              </option>
            ))}
          </select>
        </label>
        {s.transition !== "none" && <NumberField label="Transition time" suffix="s" min={0.1} max={5} step={0.1} value={secs(s.transitionMs)} onChange={(v) => set("transitionMs", Math.round(v * 1000))} />}
        <Toggle label="Slow pan and zoom on photos (Ken Burns)" checked={s.kenBurns} onChange={(v) => set("kenBurns", v)} />
      </section>
      <section className="panel-section">
        <h3>Playback</h3>
        <Toggle label="Shuffle" checked={s.shuffle} onChange={(v) => set("shuffle", v)} testId="shuffle" />
        <Toggle label="Loop" checked={s.loop} onChange={(v) => set("loop", v)} />
        <Toggle label="Show captions" checked={s.showCaptions} onChange={(v) => set("showCaptions", v)} />
        <label className="field">
          <span>Fit</span>
          <select value={s.fit} onChange={(e) => set("fit", e.currentTarget.value as FitMode)}>
            {fitModes.map((f) => (
              <option key={f} value={f}>
                {FIT_LABEL[f]}
              </option>
            ))}
          </select>
        </label>
      </section>
      <section className="panel-section">
        <h3>Music</h3>
        {s.music ? (
          <>
            <p className={`small ${musicMissing ? "error" : ""}`} title={absolutePath(s.music, filePath)}>
              ♪ {basename(s.music.path)}
              {musicMissing && " (missing)"}
            </p>
            <label className="field">
              <span>Volume</span>
              <input type="range" min={0} max={1} step={0.05} value={s.musicVolume} onChange={(e) => set("musicVolume", e.currentTarget.valueAsNumber)} />
            </label>
            <div className="row">
              <button type="button" onClick={() => void chooseMusic()}>
                Change…
              </button>
              <button type="button" onClick={clearMusic}>
                Remove
              </button>
            </div>
          </>
        ) : (
          <button type="button" onClick={() => void chooseMusic()}>
            Choose music…
          </button>
        )}
      </section>
    </>
  );
}

export function Inspector() {
  const project = useApp((s) => s.project);
  const selectedIds = useApp((s) => s.selectedIds);
  const sel = new Set(selectedIds);
  const items = project.items.filter((i) => sel.has(i.id));
  return <aside className="inspector">{items.length ? <ItemSettings items={items} /> : <ShowSettingsPanel project={project} />}</aside>;
}
