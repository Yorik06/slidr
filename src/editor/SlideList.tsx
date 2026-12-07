import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { addSlide, deleteSlide, duplicateSlide, moveSlide } from "../model/ops";
import { LAYOUTS } from "../model/factory";
import type { Deck, LayoutId, Slide } from "../model/schema";
import { SlideView } from "../render/SlideView";
import { useEditor } from "../state/store";

const THUMB_W = 176;

function SlideThumb({ deck, slide, index, active }: { deck: Deck; slide: Slide; index: number; active: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: slide.id });
  const { selectSlide, update } = useEditor.getState();
  return (
    <li
      ref={setNodeRef}
      className={`thumb${active ? " active" : ""}${isDragging ? " dragging" : ""}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      data-testid="slide-thumb"
      onClick={() => selectSlide(slide.id)}
      {...attributes}
      {...listeners}
    >
      <span className="thumb-index">{index + 1}</span>
      <SlideView deck={deck} slide={slide} width={THUMB_W} className="thumb-slide" />
      <div className="thumb-actions" onPointerDown={(e) => e.stopPropagation()}>
        <button
          title="Duplicate slide"
          aria-label="Duplicate slide"
          onClick={(e) => {
            e.stopPropagation();
            let id: string | undefined;
            update((d) => {
              id = duplicateSlide(d, slide.id);
            });
            if (id) selectSlide(id);
          }}
        >
          ⧉
        </button>
        <button
          title="Delete slide"
          aria-label="Delete slide"
          onClick={(e) => {
            e.stopPropagation();
            let next = "";
            update((d) => {
              next = deleteSlide(d, slide.id);
            });
            if (next) selectSlide(next);
          }}
        >
          ✕
        </button>
      </div>
    </li>
  );
}

export function addSlideAfterCurrent(layout: LayoutId): void {
  const { update, currentSlideId, selectSlide } = useEditor.getState();
  let id = "";
  update((d) => {
    id = addSlide(d, layout, currentSlideId);
  });
  if (id) selectSlide(id);
}

export function SlideList() {
  const deck = useEditor((s) => s.deck);
  const currentSlideId = useEditor((s) => s.currentSlideId);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const from = deck.slides.findIndex((s) => s.id === active.id);
    const to = deck.slides.findIndex((s) => s.id === over.id);
    useEditor.getState().update((d) => moveSlide(d, from, to));
  };

  return (
    <aside className="slide-list" aria-label="Slides">
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={deck.slides.map((s) => s.id)} strategy={verticalListSortingStrategy}>
          <ol>
            {deck.slides.map((s, i) => (
              <SlideThumb key={s.id} deck={deck} slide={s} index={i} active={s.id === currentSlideId} />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      <div className="add-slide">
        <select
          aria-label="Add slide with layout"
          data-testid="add-slide"
          value=""
          onChange={(e) => {
            if (e.target.value) addSlideAfterCurrent(e.target.value as LayoutId);
          }}
        >
          <option value="">＋ New slide…</option>
          {LAYOUTS.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </div>
    </aside>
  );
}
