import { selectCurrentSlide, useEditor } from "../state/store";

export function NotesPanel() {
  const slide = useEditor(selectCurrentSlide);
  const update = useEditor.getState().update;
  return (
    <div className="notes-panel">
      <textarea
        aria-label="Speaker notes"
        placeholder="Speaker notes…"
        value={slide.notes}
        onKeyDown={(e) => e.stopPropagation()}
        onChange={(e) => {
          const v = e.target.value;
          update((d) => {
            const s = d.slides.find((x) => x.id === slide.id);
            if (s) s.notes = v;
          }, `notes:${slide.id}`);
        }}
      />
    </div>
  );
}
