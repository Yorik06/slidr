import { useEffect } from "react";
import { Editor } from "./editor/Editor";
import { installShortcutListener, registerCommand } from "./commands";
import { useEditor } from "./state/store";
import { addSlideAfterCurrent } from "./editor/SlideList";
import "./styles/app.css";

function useCoreCommands() {
  useEffect(() => {
    const offs = [
      registerCommand("undo", () => useEditor.getState().undo()),
      registerCommand("redo", () => useEditor.getState().redo()),
      registerCommand("newSlide", () => addSlideAfterCurrent("titleContent")),
      installShortcutListener(),
    ];
    return () => offs.forEach((off) => off());
  }, []);
}

export function App() {
  useCoreCommands();
  return <Editor />;
}
