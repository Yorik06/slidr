import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { SLIDE_HEIGHT, SLIDE_WIDTH, type SlideElement, type TextElement } from "../model/schema";
import { getTheme } from "../model/themes";
import { updateElement } from "../model/ops";
import { SlideView } from "../render/SlideView";
import { boxStyle, textCss } from "../render/ElementView";
import { selectCurrentSlide, useEditor } from "../state/store";
import { insertMediaFile, isMediaMime, pickImageFile } from "../io/images";
import { addMediaSlideshow } from "./mediaSlideshow";

type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const MIN_SIZE = 10;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type DragState =
  | { kind: "move"; startX: number; startY: number; origin: Map<string, Rect>; key: string }
  | { kind: "resize"; startX: number; startY: number; id: string; handle: Handle; origin: Rect; key: string };

export function resizeRect(o: Rect, handle: Handle, dx: number, dy: number, keepAspect: boolean): Rect {
  let { x, y, w, h } = o;
  if (handle.includes("e")) w = o.w + dx;
  if (handle.includes("s")) h = o.h + dy;
  if (handle.includes("w")) {
    w = o.w - dx;
    x = o.x + dx;
  }
  if (handle.includes("n")) {
    h = o.h - dy;
    y = o.y + dy;
  }
  if (keepAspect && handle.length === 2) {
    const ratio = o.w / o.h;
    if (w / h > ratio) h = w / ratio;
    else w = h * ratio;
    if (handle.includes("w")) x = o.x + o.w - w;
    if (handle.includes("n")) y = o.y + o.h - h;
  }
  if (w < MIN_SIZE) {
    if (handle.includes("w")) x -= MIN_SIZE - w;
    w = MIN_SIZE;
  }
  if (h < MIN_SIZE) {
    if (handle.includes("n")) y -= MIN_SIZE - h;
    h = MIN_SIZE;
  }
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

function TextEditor({ el, onDone }: { el: TextElement; onDone: (text: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const deck = useEditor((s) => s.deck);
  const theme = getTheme(deck.themeId);
  const done = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const finish = (text: string) => {
    if (done.current) return;
    done.current = true;
    onDoneRef.current(text.replace(/\n$/, ""));
  };
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    node.innerText = el.text;
    node.focus();
    const range = document.createRange();
    range.selectNodeContents(node);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    // Commit when the editor unmounts without a blur (e.g. clicking elsewhere on the canvas).
    // (StrictMode's simulated unmount keeps the node connected, so it is ignored.)
    return () => {
      if (!node.isConnected) finish(node.innerText);
    };
    // Only on mount: the element text is the starting value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const justify = { top: "flex-start", middle: "center", bottom: "flex-end" } as const;
  return (
    <div style={{ ...boxStyle(el), display: "flex", flexDirection: "column", justifyContent: justify[el.style.valign], outline: "2px solid var(--accent)" }}>
      <div
        ref={ref}
        className="text-editor"
        data-testid="text-editor"
        contentEditable="plaintext-only"
        suppressContentEditableWarning
        spellCheck
        style={{ ...textCss(el, theme), outline: "none", minHeight: "1em", cursor: "text" }}
        onBlur={(e) => finish(e.currentTarget.innerText)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") e.currentTarget.blur();
        }}
        onPointerDown={(e) => e.stopPropagation()}
      />
    </div>
  );
}

/** One file goes onto the slide; several become a slideshow. */
async function dropFiles(files: File[]) {
  try {
    if (files.length === 1) await insertMediaFile(files[0]!);
    else if (files.length > 1) {
      await addMediaSlideshow(await Promise.all(files.map(async (f) => ({ name: f.name, mime: f.type, bytes: new Uint8Array(await f.arrayBuffer()) }))));
    }
  } catch (e) {
    alert(e instanceof Error ? e.message : String(e));
  }
}

export function Canvas() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 450 });
  const deck = useEditor((s) => s.deck);
  const slide = useEditor(selectCurrentSlide);
  const selectedIds = useEditor((s) => s.selectedIds);
  const editingId = useEditor((s) => s.editingId);
  const { update, select, setEditing } = useEditor.getState();
  const drag = useRef<DragState | null>(null);
  const [dropActive, setDropActive] = useState(false);

  useLayoutEffect(() => {
    const node = wrapRef.current;
    if (!node) return;
    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return;
      setSize({ w: entry.contentRect.width, h: entry.contentRect.height });
    });
    ro.observe(node);
    return () => ro.disconnect();
  }, []);

  const pad = 32;
  const width = Math.max(200, Math.min(size.w - pad * 2, ((size.h - pad * 2) * SLIDE_WIDTH) / SLIDE_HEIGHT));
  const scale = width / SLIDE_WIDTH;

  const startMove = (e: ReactPointerEvent, el: SlideElement) => {
    if (e.button !== 0 || editingId === el.id) return;
    e.stopPropagation();
    let ids = selectedIds;
    if (e.shiftKey || e.metaKey) {
      ids = selectedIds.includes(el.id) ? selectedIds.filter((i) => i !== el.id) : [...selectedIds, el.id];
      select(ids);
      if (!ids.includes(el.id)) return;
    } else if (!selectedIds.includes(el.id)) {
      ids = [el.id];
      select(ids);
    }
    if (editingId) setEditing(null);
    const origin = new Map<string, Rect>();
    for (const e2 of slide.elements) if (ids.includes(e2.id)) origin.set(e2.id, { x: e2.x, y: e2.y, w: e2.w, h: e2.h });
    drag.current = { kind: "move", startX: e.clientX, startY: e.clientY, origin, key: `move:${Date.now()}` };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };

  const startResize = (e: ReactPointerEvent, el: SlideElement, handle: Handle) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    drag.current = { kind: "resize", startX: e.clientX, startY: e.clientY, id: el.id, handle, origin: { x: el.x, y: el.y, w: el.w, h: el.h }, key: `resize:${Date.now()}` };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.startX) / scale;
    const dy = (e.clientY - d.startY) / scale;
    if (d.kind === "move") {
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      update((draft) => {
        for (const [id, o] of d.origin) updateElement(draft, slide.id, id, { x: Math.round(o.x + dx), y: Math.round(o.y + dy) });
      }, d.key);
    } else {
      const r = resizeRect(d.origin, d.handle, dx, dy, e.shiftKey);
      update((draft) => updateElement(draft, slide.id, d.id, r), d.key);
    }
  };

  const endDrag = () => {
    drag.current = null;
  };

  const onDoubleClick = (el: SlideElement) => {
    if (el.type === "text") setEditing(el.id);
    else if (el.type === "image") pickImageFile(el.id);
  };

  const editingEl = slide.elements.find((e): e is TextElement => e.id === editingId && e.type === "text");
  const single = selectedIds.length === 1 ? slide.elements.find((e) => e.id === selectedIds[0]) : undefined;
  const handleSize = 12 / scale;

  return (
    <div
      ref={wrapRef}
      className={`canvas-wrap${dropActive ? " drop-active" : ""}`}
      onPointerDown={() => {
        select([]);
        setEditing(null);
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDropActive(true);
        }
      }}
      onDragLeave={() => setDropActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDropActive(false);
        const files = Array.from(e.dataTransfer.files).filter((f) => isMediaMime(f.type));
        void dropFiles(files);
      }}
    >
      <div className="canvas-stage" style={{ width, height: SLIDE_HEIGHT * scale }} data-testid="canvas">
        <SlideView deck={deck} slide={slide} width={width} hiddenIds={editingId ? [editingId] : undefined} placeholders className="canvas-slide" />
        <div
          className="canvas-overlay"
          style={{ width: SLIDE_WIDTH, height: SLIDE_HEIGHT, transform: `scale(${scale})` }}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          {slide.elements.map((el) => (
            <div
              key={el.id}
              className={`hit${selectedIds.includes(el.id) ? " selected" : ""}`}
              data-testid={`el-${el.type}`}
              style={{ ...boxStyle(el), borderWidth: 2 / scale }}
              onPointerDown={(e) => startMove(e, el)}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onDoubleClick(el);
              }}
            />
          ))}
          {single && !editingEl && (
            <div className="handles" style={boxStyle(single)}>
              {HANDLES.map((h) => (
                <div
                  key={h}
                  className={`handle handle-${h}`}
                  style={{ width: handleSize, height: handleSize, margin: -handleSize / 2, borderWidth: 1.5 / scale }}
                  onPointerDown={(e) => startResize(e, single, h)}
                  onPointerMove={onPointerMove}
                  onPointerUp={endDrag}
                />
              ))}
            </div>
          )}
          {editingEl && (
            <TextEditor
              key={editingEl.id}
              el={editingEl}
              onDone={(text) => {
                if (text !== editingEl.text) update((d) => updateElement<TextElement>(d, slide.id, editingEl.id, { text }));
                setEditing(null);
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
