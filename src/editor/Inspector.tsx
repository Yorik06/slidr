import type { ReactNode } from "react";
import { FONT_CHOICES, getTheme } from "../model/themes";
import { updateElement } from "../model/ops";
import { transitionTypes, type VideoElement, type ImageElement, type ShapeElement, type Slide, type SlideElement, type TextElement, type TextStyle } from "../model/schema";
import { resolveBackground, resolveFill, resolveTextColor } from "../render/resolve";
import { selectCurrentSlide, useEditor } from "../state/store";
import { deleteSelection, layerSelection } from "./actions";
import { pickImageFile } from "../io/images";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

function NumberInput({ value, onChange, min, max, step = 1, testId }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; testId?: string }) {
  return (
    <input
      type="number"
      data-testid={testId}
      value={Math.round(value * 100) / 100}
      min={min}
      max={max}
      step={step}
      onChange={(e) => {
        const v = Number(e.target.value);
        if (Number.isFinite(v)) onChange(v);
      }}
    />
  );
}

function patchEl<T extends SlideElement>(slideId: string, id: string, patch: Partial<T>, key: string) {
  useEditor.getState().update((d) => updateElement<T>(d, slideId, id, patch), `${key}:${id}`);
}

function TextInspector({ el, slideId }: { el: TextElement; slideId: string }) {
  const theme = getTheme(useEditor((s) => s.deck.themeId));
  const style = (p: Partial<TextStyle>, key: string) => patchEl<TextElement>(slideId, el.id, { style: { ...el.style, ...p } }, key);
  const st = el.style;
  return (
    <section>
      <h3>Text</h3>
      <Field label="Font">
        <select value={st.fontFamily ?? ""} onChange={(e) => style({ fontFamily: e.target.value || null }, "font")} data-testid="font-family">
          <option value="">Theme font</option>
          {FONT_CHOICES.map((f) => (
            <option key={f.label} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
      </Field>
      <div className="row">
        <Field label="Size">
          <NumberInput value={st.fontSize} min={6} max={400} onChange={(v) => style({ fontSize: v }, "size")} testId="font-size" />
        </Field>
        <Field label="Color">
          <input type="color" value={resolveTextColor(el, theme)} onChange={(e) => style({ color: e.target.value }, "color")} />
        </Field>
        {st.color && (
          <button className="link" onClick={() => style({ color: null }, "color-reset")} title="Use theme color">
            Theme
          </button>
        )}
      </div>
      <div className="seg" role="group" aria-label="Font style">
        <button aria-pressed={st.bold} onClick={() => style({ bold: !st.bold }, "b")} title="Bold">
          <b>B</b>
        </button>
        <button aria-pressed={st.italic} onClick={() => style({ italic: !st.italic }, "i")} title="Italic">
          <i>I</i>
        </button>
        <button aria-pressed={st.underline} onClick={() => style({ underline: !st.underline }, "u")} title="Underline">
          <u>U</u>
        </button>
      </div>
      <div className="seg" role="group" aria-label="Horizontal alignment">
        {(["left", "center", "right"] as const).map((a) => (
          <button key={a} aria-pressed={st.align === a} onClick={() => style({ align: a }, "align")} title={`Align ${a}`}>
            {a === "left" ? "⟸" : a === "center" ? "≡" : "⟹"}
          </button>
        ))}
      </div>
      <div className="seg" role="group" aria-label="Vertical alignment">
        {(["top", "middle", "bottom"] as const).map((a) => (
          <button key={a} aria-pressed={st.valign === a} onClick={() => style({ valign: a }, "valign")} title={`Align ${a}`}>
            {a === "top" ? "⤒" : a === "middle" ? "↕" : "⤓"}
          </button>
        ))}
      </div>
      <Field label="Line height">
        <NumberInput value={st.lineHeight} min={0.8} max={3} step={0.05} onChange={(v) => style({ lineHeight: v }, "lh")} />
      </Field>
    </section>
  );
}

function ShapeInspector({ el, slideId }: { el: ShapeElement; slideId: string }) {
  const theme = getTheme(useEditor((s) => s.deck.themeId));
  const isLine = el.shape === "line" || el.shape === "arrow";
  const fill = resolveFill(el, theme);
  return (
    <section>
      <h3>Shape</h3>
      {!isLine && (
        <div className="row">
          <Field label="Fill">
            <input type="color" value={fill === "transparent" ? "#ffffff" : fill} onChange={(e) => patchEl<ShapeElement>(slideId, el.id, { fill: e.target.value }, "fill")} />
          </Field>
          <button className="link" onClick={() => patchEl<ShapeElement>(slideId, el.id, { fill: "transparent" }, "fill-none")}>
            None
          </button>
          <button className="link" onClick={() => patchEl<ShapeElement>(slideId, el.id, { fill: null }, "fill-theme")}>
            Theme
          </button>
        </div>
      )}
      <div className="row">
        <Field label={isLine ? "Color" : "Border"}>
          <input type="color" value={el.stroke === "transparent" ? "#000000" : el.stroke} onChange={(e) => patchEl<ShapeElement>(slideId, el.id, { stroke: e.target.value, strokeWidth: el.strokeWidth || 4 }, "stroke")} />
        </Field>
        <Field label="Width">
          <NumberInput value={el.strokeWidth} min={0} max={100} onChange={(v) => patchEl<ShapeElement>(slideId, el.id, { strokeWidth: v }, "sw")} />
        </Field>
      </div>
    </section>
  );
}

function ImageInspector({ el, slideId }: { el: ImageElement; slideId: string }) {
  return (
    <section>
      <h3>Image</h3>
      <div className="seg" role="group" aria-label="Image fit">
        {(["contain", "cover"] as const).map((f) => (
          <button key={f} aria-pressed={el.fit === f} onClick={() => patchEl<ImageElement>(slideId, el.id, { fit: f }, "fit")}>
            {f === "contain" ? "Fit" : "Fill"}
          </button>
        ))}
      </div>
      <Field label="Opacity">
        <input type="range" min={0} max={1} step={0.05} value={el.opacity} onChange={(e) => patchEl<ImageElement>(slideId, el.id, { opacity: Number(e.target.value) }, "op")} />
      </Field>
      <button onClick={() => pickImageFile(el.id)}>Replace image…</button>
    </section>
  );
}

function Check({ label, checked, onChange, testId }: { label: string; checked: boolean; onChange: (v: boolean) => void; testId?: string }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} data-testid={testId} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function VideoInspector({ el, slideId }: { el: VideoElement; slideId: string }) {
  const set = (p: Partial<VideoElement>, k: string) => patchEl<VideoElement>(slideId, el.id, p, k);
  return (
    <section>
      <h3>Video</h3>
      <div className="seg" role="group" aria-label="Video fit">
        {(["contain", "cover"] as const).map((f) => (
          <button key={f} aria-pressed={el.fit === f} onClick={() => set({ fit: f }, "fit")}>
            {f === "contain" ? "Fit" : "Fill"}
          </button>
        ))}
      </div>
      <Check label="Muted" checked={el.muted} onChange={(v) => set({ muted: v }, "muted")} />
      <Check label="Loop" checked={el.loop} onChange={(v) => set({ loop: v }, "loop")} />
      <Check label="Next slide when the video ends" checked={el.advanceOnEnd} onChange={(v) => set({ advanceOnEnd: v }, "aoe")} />
      <p className="muted small">Plays automatically when the slide is shown.</p>
    </section>
  );
}

function ArrangeInspector({ el, slideId }: { el: SlideElement; slideId: string }) {
  const set = (p: Partial<SlideElement>, k: string) => patchEl(slideId, el.id, p, k);
  return (
    <section>
      <h3>Arrange</h3>
      <div className="grid2">
        <Field label="X">
          <NumberInput value={el.x} onChange={(v) => set({ x: v }, "x")} />
        </Field>
        <Field label="Y">
          <NumberInput value={el.y} onChange={(v) => set({ y: v }, "y")} />
        </Field>
        <Field label="W">
          <NumberInput value={el.w} min={1} onChange={(v) => set({ w: Math.max(1, v) }, "w")} />
        </Field>
        <Field label="H">
          <NumberInput value={el.h} min={1} onChange={(v) => set({ h: Math.max(1, v) }, "h")} />
        </Field>
        <Field label="Rotate°">
          <NumberInput value={el.rotation} min={-360} max={360} onChange={(v) => set({ rotation: v }, "rot")} />
        </Field>
      </div>
      <div className="seg" role="group" aria-label="Layer order">
        <button onClick={() => layerSelection("back")} title="Send to back">⇊</button>
        <button onClick={() => layerSelection("backward")} title="Send backward">↓</button>
        <button onClick={() => layerSelection("forward")} title="Bring forward">↑</button>
        <button onClick={() => layerSelection("front")} title="Bring to front">⇈</button>
      </div>
      <button className="danger" onClick={deleteSelection}>
        Delete
      </button>
    </section>
  );
}

function SlideInspector({ slide }: { slide: Slide }) {
  const deck = useEditor((s) => s.deck);
  const update = useEditor.getState().update;
  const theme = getTheme(deck.themeId);
  return (
    <>
    <section>
      <h3>Slide</h3>
      <div className="row">
        <Field label="Background">
          <input
            type="color"
            value={resolveBackground(slide, theme)}
            onChange={(e) => {
              const v = e.target.value;
              update((d) => {
                const s = d.slides.find((x) => x.id === slide.id);
                if (s) s.background = v;
              }, `bg:${slide.id}`);
            }}
          />
        </Field>
        {slide.background && (
          <button
            className="link"
            onClick={() =>
              update((d) => {
                const s = d.slides.find((x) => x.id === slide.id);
                if (s) s.background = null;
              })
            }
          >
            Theme
          </button>
        )}
      </div>
      <Field label="Transition">
        <select
          data-testid="transition"
          value={slide.transition.type}
          onChange={(e) => {
            const v = e.target.value as Slide["transition"]["type"];
            update((d) => {
              const s = d.slides.find((x) => x.id === slide.id);
              if (s) s.transition.type = v;
            });
          }}
        >
          {transitionTypes.map((t) => (
            <option key={t} value={t}>
              {t === "none" ? "None" : t === "fade" ? "Fade" : "Slide"}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Duration (ms)">
        <NumberInput
          value={slide.transition.durationMs}
          min={0}
          max={5000}
          step={50}
          onChange={(v) =>
            update((d) => {
              const s = d.slides.find((x) => x.id === slide.id);
              if (s) s.transition.durationMs = Math.round(Math.min(5000, Math.max(0, v)));
            }, `dur:${slide.id}`)
          }
        />
      </Field>
      <button
        onClick={() =>
          update((d) => {
            for (const s of d.slides) s.transition = { ...slide.transition };
          })
        }
      >
        Apply transition to all slides
      </button>
    </section>
    <section>
      <h3>Playback</h3>
      <Check
        label="Advance automatically"
        testId="auto-advance"
        checked={slide.autoAdvanceMs !== null}
        onChange={(on) =>
          update((d) => {
            const s = d.slides.find((x) => x.id === slide.id);
            if (s) s.autoAdvanceMs = on ? 5000 : null;
          })
        }
      />
      {slide.autoAdvanceMs !== null && (
        <Field label="After (seconds)">
          <NumberInput
            value={slide.autoAdvanceMs / 1000}
            min={0.5}
            max={3600}
            step={0.5}
            onChange={(v) =>
              update((d) => {
                const s = d.slides.find((x) => x.id === slide.id);
                if (s) s.autoAdvanceMs = Math.round(Math.min(3600, Math.max(0.5, v)) * 1000);
              }, `auto:${slide.id}`)
            }
          />
        </Field>
      )}
      <button
        onClick={() =>
          update((d) => {
            for (const s of d.slides) s.autoAdvanceMs = slide.autoAdvanceMs;
          })
        }
      >
        Apply timing to all slides
      </button>
      <Check
        label="Loop the show"
        testId="loop"
        checked={deck.loop}
        onChange={(v) =>
          update((d) => {
            d.loop = v;
          })
        }
      />
    </section>
    </>
  );
}

export function Inspector() {
  const slide = useEditor(selectCurrentSlide);
  const selectedIds = useEditor((s) => s.selectedIds);
  const selected = slide.elements.filter((e) => selectedIds.includes(e.id));
  const el = selected.length === 1 ? selected[0] : undefined;
  return (
    <aside className="inspector" aria-label="Inspector">
      {el ? (
        <>
          {el.type === "text" && <TextInspector el={el} slideId={slide.id} />}
          {el.type === "shape" && <ShapeInspector el={el} slideId={slide.id} />}
          {el.type === "image" && <ImageInspector el={el} slideId={slide.id} />}
          {el.type === "video" && <VideoInspector el={el} slideId={slide.id} />}
          <ArrangeInspector el={el} slideId={slide.id} />
        </>
      ) : selected.length > 1 ? (
        <section>
          <h3>{selected.length} elements</h3>
          <div className="seg" role="group" aria-label="Layer order">
            <button onClick={() => layerSelection("back")}>To back</button>
            <button onClick={() => layerSelection("front")}>To front</button>
          </div>
          <button className="danger" onClick={deleteSelection}>
            Delete
          </button>
        </section>
      ) : (
        <SlideInspector slide={slide} />
      )}
    </aside>
  );
}
