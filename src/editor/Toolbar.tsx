import type { ReactNode } from "react";
import { THEME_LIST } from "../model/themes";
import type { ShapeKind, ThemeId } from "../model/schema";
import { useEditor } from "../state/store";
import { addShape, addTextBox } from "./actions";
import { pickImageFile, pickVideoFile } from "../io/images";
import { pickMediaSlideshow } from "./mediaSlideshow";

const SHAPES: ReadonlyArray<{ kind: ShapeKind; label: string }> = [
  { kind: "rect", label: "Rectangle" },
  { kind: "roundRect", label: "Rounded rectangle" },
  { kind: "ellipse", label: "Ellipse" },
  { kind: "triangle", label: "Triangle" },
  { kind: "line", label: "Line" },
  { kind: "arrow", label: "Arrow" },
];

export function Toolbar({ left, right }: { left?: ReactNode; right?: ReactNode }) {
  const canUndo = useEditor((s) => s.history.past.length > 0);
  const canRedo = useEditor((s) => s.history.future.length > 0);
  const themeId = useEditor((s) => s.deck.themeId);
  const { undo, redo, update } = useEditor.getState();
  return (
    <header className="toolbar" data-tauri-drag-region>
      <div className="tb-group">{left}</div>
      <div className="tb-group">
        <button onClick={undo} disabled={!canUndo} title="Undo (⌘Z)" aria-label="Undo">
          ↶
        </button>
        <button onClick={redo} disabled={!canRedo} title="Redo (⇧⌘Z)" aria-label="Redo">
          ↷
        </button>
      </div>
      <div className="tb-group">
        <button onClick={addTextBox} data-testid="add-text" title="Add text box">
          T Text
        </button>
        <select
          aria-label="Add shape"
          value=""
          onChange={(e) => {
            if (e.target.value) addShape(e.target.value as ShapeKind);
          }}
        >
          <option value="">◼ Shape…</option>
          {SHAPES.map((s) => (
            <option key={s.kind} value={s.kind}>
              {s.label}
            </option>
          ))}
        </select>
        <button onClick={() => pickImageFile()} title="Insert image">
          🖼 Image
        </button>
        <button onClick={pickVideoFile} title="Insert video">
          🎬 Video
        </button>
        <button onClick={() => void pickMediaSlideshow()} title="Make full-screen, auto-advancing slides from photos and videos" data-testid="media-slideshow">
          🎞 Slideshow…
        </button>
      </div>
      <div className="tb-group">
        <select
          aria-label="Theme"
          data-testid="theme"
          value={themeId}
          onChange={(e) => {
            const id = e.target.value as ThemeId;
            update((d) => {
              d.themeId = id;
            });
          }}
        >
          {THEME_LIST.map((t) => (
            <option key={t.id} value={t.id}>
              Theme: {t.name}
            </option>
          ))}
        </select>
      </div>
      <div className="tb-spacer" />
      <div className="tb-group">{right}</div>
    </header>
  );
}
