import { useEffect } from "react";
import { Editor } from "./editor/Editor";
import { installShortcutListener, registerCommand } from "./commands";
import { useEditor } from "./state/store";
import { addSlideAfterCurrent } from "./editor/SlideList";
import { Present } from "./present/Present";
import { PresenterView } from "./present/PresenterView";

function currentIndex(): number {
  const s = useEditor.getState();
  return Math.max(0, s.deck.slides.findIndex((x) => x.id === s.currentSlideId));
}

function useCoreCommands() {
  useEffect(() => {
    const offs = [
      registerCommand("undo", () => useEditor.getState().undo()),
      registerCommand("redo", () => useEditor.getState().redo()),
      registerCommand("newSlide", () => addSlideAfterCurrent("titleContent")),
      registerCommand("present", () => useEditor.getState().setMode("present", currentIndex())),
      registerCommand("presenter", () => useEditor.getState().setMode("presenter", currentIndex())),
      installShortcutListener(),
    ];
    return () => offs.forEach((off) => off());
  }, []);
}

function PresentButtons() {
  const setMode = useEditor((s) => s.setMode);
  return (
    <>
      <button className="primary" data-testid="present" onClick={() => setMode("present", currentIndex())} title="Present from current slide (⌘↩)">
        ▶ Present
      </button>
      <button onClick={() => setMode("presenter", currentIndex())} title="Presenter view with notes and timer (⇧⌘↩)">
        Presenter view
      </button>
    </>
  );
}

export function App() {
  useCoreCommands();
  const mode = useEditor((s) => s.mode);
  if (mode === "present") return <Present />;
  if (mode === "presenter") return <PresenterView />;
  return <Editor toolbarRight={<PresentButtons />} />;
}
