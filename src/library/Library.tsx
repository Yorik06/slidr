/** The library: a reorderable thumbnail grid of the show's photos and videos. */
import { useEffect, useMemo, useState } from "react";
import { DndContext, DragOverlay, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { isMac, isTauri } from "../platform";
import { runCommand } from "../commands";
import { openProjectAt } from "../io/files";
import { totalDurationMs, type MediaItem } from "../model/project";
import { useStatus } from "../state/status";
import { useApp } from "../state/store";
import { addFolderDialog, addMediaDialog, addPaths, addWebFiles, relinkMissing, removeSelected, sortBy, useMedia } from "./actions";
import { Inspector } from "./Inspector";
import { absolutePath, clickSelect, formatDuration, moveItems } from "./logic";
import { mediaUrl } from "./media";
import { Thumb } from "./Thumb";
import { chooseDisplay, listDisplays, play, stopRemote, useHost, type Display } from "../player/host";
import { getSetting } from "../io/settings";
import { useExport } from "../export/run";
import { useGitHubDialog } from "../github/GitHubDialog";

function isTyping(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");
}

/** Files dragged in from Finder/Explorer: Tauri gives paths; the browser gives File objects. */
function useFileDrop(): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (isTauri) {
      let off: (() => void) | undefined;
      let dead = false;
      void import("@tauri-apps/api/webview").then(({ getCurrentWebview }) =>
        getCurrentWebview()
          .onDragDropEvent((e) => {
            if (useApp.getState().mode !== "library") return;
            const p = e.payload;
            if (p.type === "enter" || p.type === "over") setOver(true);
            else if (p.type === "leave") setOver(false);
            else if (p.type === "drop") {
              setOver(false);
              const show = p.paths.find((x) => x.toLowerCase().endsWith(".slidr"));
              if (show) void openProjectAt(show);
              else void addPaths(p.paths);
            }
          })
          .then((f) => (dead ? f() : (off = f))),
      );
      return () => {
        dead = true;
        off?.();
      };
    }
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setOver(true);
    };
    const onLeave = (e: DragEvent) => {
      if (e.relatedTarget === null) setOver(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setOver(false);
      addWebFiles(Array.from(e.dataTransfer?.files ?? []));
    };
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, []);
  return over;
}

function SortableThumb(props: { generation: number; item: MediaItem; index: number; selected: boolean; missing: boolean; dimmed: boolean; url: string | null; onPick: (id: string, e: React.MouseEvent) => void; onOpen: (index: number) => void }) {
  const settings = useApp((s) => s.project.settings);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: props.item.id });
  return (
    <div
      ref={setNodeRef}
      className={`grid-cell${isDragging || props.dimmed ? " dragging" : ""}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      onClick={(e) => props.onPick(props.item.id, e)}
      onDoubleClick={() => props.onOpen(props.index)}
      {...attributes}
      {...listeners}
      tabIndex={-1}
    >
      <Thumb key={props.generation} item={props.item} index={props.index} url={props.url} settings={settings} selected={props.selected} missing={props.missing} />
    </div>
  );
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

const THUMB_KEY = "slidr.thumbSize";

export function Library() {
  const project = useApp((s) => s.project);
  const filePath = useApp((s) => s.filePath);
  const selectedIds = useApp((s) => s.selectedIds);
  const anchorId = useApp((s) => s.anchorId);
  const select = useApp((s) => s.select);
  const update = useApp((s) => s.update);
  const missing = useMedia((s) => s.missing);
  const generation = useMedia((s) => s.generation);
  const status = useStatus();
  const dropping = useFileDrop();
  const [dragId, setDragId] = useState<string | null>(null);
  const remote = useHost((s) => s.remote);
  const [displays, setDisplays] = useState<Display[]>([]);
  const [playOn, setPlayOn] = useState<string | null>(null);
  useEffect(() => {
    const refresh = () => {
      void listDisplays().then(setDisplays);
      void getSetting("playDisplay").then(setPlayOn);
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);
  const [thumb, setThumb] = useState(() => Number(localStorage.getItem(THUMB_KEY)) || 220);
  useEffect(() => localStorage.setItem(THUMB_KEY, String(thumb)), [thumb]);

  const items = project.items;
  const order = useMemo(() => items.map((i) => i.id), [items]);
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  const urls = useMemo(() => {
    const m = new Map<string, string | null>();
    for (const i of items) m.set(i.id, mediaUrl(absolutePath(i.src, filePath)));
    return m;
    // generation: reload after relinking
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, filePath, generation]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const onPick = (id: string, e: React.MouseEvent) => {
    const mode = e.shiftKey ? "range" : (isMac ? e.metaKey : e.ctrlKey) ? "toggle" : "plain";
    const r = clickSelect(order, selectedIds, anchorId, id, mode);
    select(r.selected, r.anchor);
  };
  const onOpen = (index: number) => {
    void play(index);
  };

  const onDragStart = (e: DragStartEvent) => {
    const id = String(e.active.id);
    if (!selected.has(id)) select([id], id);
    setDragId(id);
  };
  const onDragEnd = (e: DragEndEvent) => {
    setDragId(null);
    const over = e.over ? String(e.over.id) : null;
    const active = String(e.active.id);
    if (!over || over === active) return;
    const st = useApp.getState();
    const moving = st.selectedIds.includes(active) ? order.filter((id) => st.selectedIds.includes(id)) : [active];
    update((d) => {
      d.items = moveItems(d.items, moving, over);
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (useApp.getState().mode !== "library" || useExport.getState().open || useGitHubDialog.getState().open || isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const st = useApp.getState();
      if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault();
        removeSelected();
      } else if (e.key === "Escape") {
        st.select([], null);
      } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        const ids = st.project.items.map((i) => i.id);
        if (!ids.length) return;
        e.preventDefault();
        const cur = st.anchorId ? ids.indexOf(st.anchorId) : -1;
        const next = ids[Math.max(0, Math.min(ids.length - 1, cur + (e.key === "ArrowRight" ? 1 : -1)))]!;
        if (e.shiftKey && st.anchorId) st.select(clickSelect(ids, st.selectedIds, st.anchorId, next, "range").selected, st.anchorId);
        else st.select([next], next);
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const ids = st.project.items.map((i) => i.id);
        const start = st.selectedIds.length ? ids.indexOf(st.selectedIds[0]!) : 0;
        if (ids.length) void play(Math.max(0, start));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const total = totalDurationMs(project);
  const videos = items.filter((i) => i.kind === "video").length;

  return (
    <div className="library">
      <header className="toolbar">
        <input
          className="show-name"
          aria-label="Show name"
          value={project.name}
          spellCheck={false}
          onChange={(e) => {
            const v = e.currentTarget.value;
            update((d) => {
              d.name = v;
            }, "name");
          }}
        />
        <span className="muted small" data-testid="summary">
          {plural(items.length - videos, "photo")} · {plural(videos, "video")} · {formatDuration(total)}
        </span>
        <div className="spacer" />
        <button type="button" onClick={() => void addMediaDialog()} title="Add photos and videos (⇧⌘I)">
          Add…
        </button>
        {isTauri && (
          <button type="button" onClick={() => void addFolderDialog()}>
            Add folder…
          </button>
        )}
        <select
          aria-label="Sort"
          value=""
          onChange={(e) => {
            const [key, dir] = e.currentTarget.value.split(":") as ["name" | "date", "asc" | "desc"];
            if (key) sortBy(key, dir === "desc");
          }}
        >
          <option value="" disabled>
            Sort…
          </option>
          <option value="name:asc">Name A–Z</option>
          <option value="name:desc">Name Z–A</option>
          <option value="date:asc">Date, oldest first</option>
          <option value="date:desc">Date, newest first</option>
        </select>
        <input type="range" aria-label="Thumbnail size" min={140} max={360} value={thumb} onChange={(e) => setThumb(e.currentTarget.valueAsNumber)} />
        {displays.length > 1 && (
          <select
            aria-label="Play on display"
            value={playOn ?? ""}
            onChange={(e) => {
              const v = e.currentTarget.value || null;
              setPlayOn(v);
              void chooseDisplay(v);
            }}
          >
            <option value="">Play on this display</option>
            {displays.map((d) => (
              <option key={d.label} value={d.name}>
                {d.label}
                {d.current ? " — this display" : ""}
              </option>
            ))}
          </select>
        )}
        <button type="button" disabled={!items.length} onClick={() => runCommand("exportVideo")} title="Export video (⇧⌘E)">
          Export…
        </button>
        <button type="button" className="primary" disabled={!items.length} onClick={() => runCommand("play")} data-testid="play" title="Play (⌘↩)">
          ▶ Play
        </button>
      </header>

      {remote && (
        <div className="banner banner-info" role="status">
          <span>Playing on {remote}</span>
          <button type="button" onClick={() => void stopRemote()}>
            Stop
          </button>
        </div>
      )}

      {missing.size > 0 && (
        <div className="banner" role="alert">
          <span>
            {missing.size} {missing.size === 1 ? "file is" : "files are"} missing — moved, renamed, or on a disconnected drive.
          </span>
          <button type="button" onClick={() => void relinkMissing()}>
            Find in folder…
          </button>
        </div>
      )}

      <div className="library-body">
        <main
          className="grid-scroll"
          onClick={(e) => {
            if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains("grid")) select([], null);
          }}
        >
          {items.length === 0 ? (
            <div className="empty">
              <div className="empty-art">▢ ▶</div>
              <h2>Drop photos, videos or folders here</h2>
              <p className="muted">JPEG, PNG, HEIC, WebP, GIF · MP4, MOV, WebM · drop an audio file to add music</p>
              <div className="row">
                <button type="button" className="primary" onClick={() => void addMediaDialog()}>
                  Add photos and videos…
                </button>
                {isTauri && (
                  <button type="button" onClick={() => void addFolderDialog()}>
                    Add a folder…
                  </button>
                )}
              </div>
            </div>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragId(null)}>
              <SortableContext items={order} strategy={rectSortingStrategy}>
                <div className="grid" style={{ ["--thumb" as string]: `${thumb}px` }} data-testid="grid">
                  {items.map((item, index) => (
                    <SortableThumb
                      key={item.id}
                      generation={generation}
                      item={item}
                      index={index}
                      url={urls.get(item.id) ?? null}
                      selected={selected.has(item.id)}
                      missing={missing.has(item.id)}
                      dimmed={dragId !== null && dragId !== item.id && selected.has(item.id)}
                      onPick={onPick}
                      onOpen={onOpen}
                    />
                  ))}
                </div>
              </SortableContext>
              <DragOverlay>
                {dragId && selectedIds.length > 1 ? <div className="drag-count">{selectedIds.length} items</div> : null}
              </DragOverlay>
            </DndContext>
          )}
        </main>
        <Inspector />
      </div>

      <footer className="statusbar">
        <span className={status.kind === "error" ? "error" : ""} data-testid="status">
          {status.message}
        </span>
        <span className="muted">{selectedIds.length > 0 ? `${selectedIds.length} selected` : ""}</span>
      </footer>

      {dropping && (
        <div className="drop-overlay">
          <div>Drop to add to “{project.name}”</div>
        </div>
      )}
    </div>
  );
}
