import { useEffect, type ReactNode } from "react";
import { useEditor } from "../state/store";
import { Canvas } from "./Canvas";
import { Inspector } from "./Inspector";
import { NotesPanel } from "./NotesPanel";
import { SlideList } from "./SlideList";
import { Toolbar } from "./Toolbar";
import { deleteSelection, duplicateSelection, nudgeSelection } from "./actions";

function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT";
}

/** Editor keyboard shortcuts that are not owned by the native menu. */
function useEditorKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const st = useEditor.getState();
      if (st.mode !== "edit") return;
      const mod = e.metaKey || e.ctrlKey;
      const step = e.shiftKey ? 10 : 1;
      switch (e.key) {
        case "Delete":
        case "Backspace":
          if (st.selectedIds.length) {
            e.preventDefault();
            deleteSelection();
          }
          break;
        case "ArrowLeft":
          if (st.selectedIds.length) (e.preventDefault(), nudgeSelection(-step, 0));
          break;
        case "ArrowRight":
          if (st.selectedIds.length) (e.preventDefault(), nudgeSelection(step, 0));
          break;
        case "ArrowUp":
          if (st.selectedIds.length) (e.preventDefault(), nudgeSelection(0, -step));
          break;
        case "ArrowDown":
          if (st.selectedIds.length) (e.preventDefault(), nudgeSelection(0, step));
          break;
        case "Escape":
          st.select([]);
          break;
        case "Enter":
          if (st.selectedIds.length === 1) {
            const slide = st.deck.slides.find((s) => s.id === st.currentSlideId);
            const el = slide?.elements.find((x) => x.id === st.selectedIds[0]);
            if (el?.type === "text") (e.preventDefault(), st.setEditing(el.id));
          }
          break;
        case "d":
          if (mod) (e.preventDefault(), duplicateSelection());
          break;
        case "a":
          if (mod) {
            e.preventDefault();
            const slide = st.deck.slides.find((s) => s.id === st.currentSlideId);
            st.select(slide?.elements.map((x) => x.id) ?? []);
          }
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

export function Editor({ toolbarLeft, toolbarRight, statusBar }: { toolbarLeft?: ReactNode; toolbarRight?: ReactNode; statusBar?: ReactNode }) {
  useEditorKeys();
  return (
    <div className="editor">
      <Toolbar left={toolbarLeft} right={toolbarRight} />
      <div className="editor-body">
        <SlideList />
        <main className="editor-main">
          <Canvas />
          <NotesPanel />
        </main>
        <Inspector />
      </div>
      {statusBar}
    </div>
  );
}
