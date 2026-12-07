import { useCallback, useEffect, useState } from "react";
import { Editor } from "./editor/Editor";
import { installShortcutListener, registerCommand } from "./commands";
import { selectIsDirty, useEditor } from "./state/store";
import { useStatus } from "./state/status";
import { addSlideAfterCurrent } from "./editor/SlideList";
import { Present } from "./present/Present";
import { PresenterView } from "./present/PresenterView";
import { checkRecovery, displayName, installCloseGuard, newDeck, openDeck, saveDeck, saveDeckAs, startAutosave, startTitleSync } from "./io/files";
import { installNativeDragDrop, installOpenFileHandler } from "./io/dragdrop";
import { installAppMenu } from "./menu/appMenu";
import { deleteSlide, duplicateSlide } from "./model/ops";
import { runExport, type ExportKind } from "./export/exportActions";
import { GitHubPanel } from "./github/GitHubPanel";

function currentIndex(): number {
  const s = useEditor.getState();
  return Math.max(0, s.deck.slides.findIndex((x) => x.id === s.currentSlideId));
}

function isTextField(el: Element | null): boolean {
  return el instanceof HTMLElement && (el.isContentEditable || el.tagName === "INPUT" || el.tagName === "TEXTAREA");
}

function undoOrTextUndo(kind: "undo" | "redo") {
  // The native menu owns ⌘Z, so text fields get their own undo through execCommand.
  if (isTextField(document.activeElement)) {
    document.execCommand(kind);
    return;
  }
  const st = useEditor.getState();
  if (kind === "undo") st.undo();
  else st.redo();
}

/** Run an async installer once and clean it up on unmount. */
function useInstall(install: () => Promise<() => void> | (() => void)) {
  useEffect(() => {
    let off: (() => void) | undefined;
    let dead = false;
    void Promise.resolve(install()).then((f) => {
      if (dead) f();
      else off = f;
    });
    return () => {
      dead = true;
      off?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

function useCoreCommands(openGitHub: () => void) {
  useEffect(() => {
    const offs = [
      registerCommand("undo", () => undoOrTextUndo("undo")),
      registerCommand("redo", () => undoOrTextUndo("redo")),
      registerCommand("new", newDeck),
      registerCommand("open", openDeck),
      registerCommand("save", async () => void (await saveDeck())),
      registerCommand("saveAs", async () => void (await saveDeckAs())),
      registerCommand("newSlide", () => addSlideAfterCurrent("titleContent")),
      registerCommand("duplicateSlide", () => {
        const st = useEditor.getState();
        let id: string | undefined;
        st.update((d) => {
          id = duplicateSlide(d, st.currentSlideId);
        });
        if (id) st.selectSlide(id);
      }),
      registerCommand("deleteSlide", () => {
        const st = useEditor.getState();
        let next = "";
        st.update((d) => {
          next = deleteSlide(d, st.currentSlideId);
        });
        st.selectSlide(next);
      }),
      registerCommand("present", () => useEditor.getState().setMode("present", currentIndex())),
      registerCommand("presenter", () => useEditor.getState().setMode("presenter", currentIndex())),
      registerCommand("github", openGitHub),
      registerCommand("exportPdf", () => runExport("pdf")),
      registerCommand("exportPng", () => runExport("png")),
      registerCommand("exportPptx", () => runExport("pptx")),
      installShortcutListener(),
    ];
    return () => offs.forEach((off) => off());
  }, [openGitHub]);
}

function PresentButtons({ onGitHub }: { onGitHub: () => void }) {
  const setMode = useEditor((s) => s.setMode);
  return (
    <>
      <GitHubButton onClick={onGitHub} />
      <select
        aria-label="Export"
        data-testid="export"
        value=""
        onChange={(e) => {
          if (e.target.value) void runExport(e.target.value as ExportKind);
        }}
      >
        <option value="">⇪ Export…</option>
        <option value="pdf">PDF</option>
        <option value="png">PNG images (one per slide)</option>
        <option value="pptx">PowerPoint (.pptx)</option>
      </select>
      <button className="primary" data-testid="present" onClick={() => setMode("present", currentIndex())} title="Present from current slide (⌘↩)">
        ▶ Present
      </button>
      <button onClick={() => setMode("presenter", currentIndex())} title="Presenter view with notes and timer (⇧⌘↩)">
        Presenter view
      </button>
    </>
  );
}

function GitHubButton({ onClick }: { onClick: () => void }) {
  const link = useEditor((s) => s.deck.github);
  return (
    <button onClick={onClick} title={link ? `Synced with ${link.owner}/${link.repo}` : "GitHub sign-in and sync"} data-testid="github">
      {link ? `⎇ ${link.repo}` : "⎇ GitHub"}
    </button>
  );
}

function FileButtons() {
  const dirty = useEditor(selectIsDirty);
  const title = useEditor((s) => s.deck.meta.title);
  const update = useEditor((s) => s.update);
  return (
    <>
      <button onClick={() => void newDeck()} title="New deck (⌘N)" aria-label="New deck">
        ＋
      </button>
      <button onClick={() => void openDeck()} title="Open (⌘O)" aria-label="Open">
        📂
      </button>
      <button onClick={() => void saveDeck()} title="Save (⌘S)" aria-label="Save" data-testid="save">
        💾
      </button>
      <input
        className="doc-title-input"
        aria-label="Deck title"
        value={title}
        onKeyDown={(e) => e.stopPropagation()}
        onChange={(e) => {
          const v = e.target.value;
          update((d) => {
            d.meta.title = v;
          }, "title");
        }}
      />
      {dirty && (
        <span className="dirty-dot" title="Unsaved changes">
          ●
        </span>
      )}
    </>
  );
}

function StatusBar() {
  const status = useStatus();
  const count = useEditor((s) => s.deck.slides.length);
  const index = useEditor((s) => s.deck.slides.findIndex((x) => x.id === s.currentSlideId));
  const filePath = useEditor((s) => s.filePath);
  return (
    <footer className="status-bar">
      <span>
        Slide {index + 1} of {count}
      </span>
      <span title={filePath ?? undefined}>{filePath ?? `${displayName()} (not saved)`}</span>
      <span className={status.kind === "error" ? "error" : undefined} data-testid="status">
        {status.message}
      </span>
    </footer>
  );
}

export function App() {
  const [githubOpen, setGithubOpen] = useState(false);
  const openGitHub = useCallback(() => setGithubOpen(true), []);
  useCoreCommands(openGitHub);
  const mode = useEditor((s) => s.mode);
  const [dropHover, setDropHover] = useState(false);
  useInstall(startAutosave);
  useInstall(startTitleSync);
  useInstall(installCloseGuard);
  useInstall(installAppMenu);
  useInstall(() => installNativeDragDrop(setDropHover));
  useInstall(async () => {
    await checkRecovery();
    return installOpenFileHandler();
  });

  if (mode === "present") return <Present />;
  if (mode === "presenter") return <PresenterView />;
  return (
    <div className={dropHover ? "app drop-hover" : "app"}>
      <Editor toolbarLeft={<FileButtons />} toolbarRight={<PresentButtons onGitHub={openGitHub} />} statusBar={<StatusBar />} />
      {githubOpen && <GitHubPanel onClose={() => setGithubOpen(false)} />}
    </div>
  );
}
