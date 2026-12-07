import { createShape, createText } from "../model/factory";
import { addElement, deleteElements, duplicateElements, moveLayer, updateElement, type LayerMove } from "../model/ops";
import { SLIDE_HEIGHT, SLIDE_WIDTH, type ShapeKind } from "../model/schema";
import { useEditor } from "../state/store";

export function addTextBox(): void {
  const { update, currentSlideId, select, setEditing } = useEditor.getState();
  const el = createText("body", "Text", { x: SLIDE_WIDTH / 2 - 400, y: SLIDE_HEIGHT / 2 - 60, w: 800, h: 120 }, { align: "center", valign: "middle" });
  update((d) => addElement(d, currentSlideId, el));
  select([el.id]);
  setEditing(el.id);
}

export function addShape(kind: ShapeKind): void {
  const { update, currentSlideId, select } = useEditor.getState();
  const el = createShape(kind);
  update((d) => addElement(d, currentSlideId, el));
  select([el.id]);
}

export function deleteSelection(): void {
  const { update, currentSlideId, selectedIds, select } = useEditor.getState();
  if (!selectedIds.length) return;
  update((d) => deleteElements(d, currentSlideId, selectedIds));
  select([]);
}

export function duplicateSelection(): void {
  const { update, currentSlideId, selectedIds, select } = useEditor.getState();
  if (!selectedIds.length) return;
  let ids: string[] = [];
  update((d) => {
    ids = duplicateElements(d, currentSlideId, selectedIds);
  });
  select(ids);
}

export function nudgeSelection(dx: number, dy: number): void {
  const { update, currentSlideId, selectedIds, deck } = useEditor.getState();
  const slide = deck.slides.find((s) => s.id === currentSlideId);
  if (!slide || !selectedIds.length) return;
  update((d) => {
    for (const el of slide.elements) if (selectedIds.includes(el.id)) updateElement(d, currentSlideId, el.id, { x: el.x + dx, y: el.y + dy });
  }, "nudge");
}

export function layerSelection(move: LayerMove): void {
  const { update, currentSlideId, selectedIds } = useEditor.getState();
  const ordered = move === "front" || move === "forward" ? selectedIds : [...selectedIds].reverse();
  update((d) => {
    for (const id of ordered) moveLayer(d, currentSlideId, id, move);
  });
}
