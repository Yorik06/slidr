import { create } from "zustand";
import { produce } from "immer";
import { createProject, type Project } from "../model/project";
import { emptyHistory, record, redo, undo, type History } from "./history";

export type AppMode = "library" | "play";

export interface AppState {
  project: Project;
  /** The project as last saved/opened; dirty when `project !== savedProject`. */
  savedProject: Project;
  filePath: string | null;
  selectedIds: string[];
  /** Anchor for shift-click range selection. */
  anchorId: string | null;
  history: History<Project>;
  mode: AppMode;
  /** Item index to start playing from. */
  playStart: number;

  update: (recipe: (draft: Project) => void, coalesceKey?: string) => void;
  /** Apply a change that is not an edit (e.g. measured video lengths): no undo step. */
  patch: (recipe: (draft: Project) => void) => void;
  replaceProject: (p: Project) => void;
  undo: () => void;
  redo: () => void;
  loadProject: (p: Project, filePath: string | null) => void;
  markSaved: (filePath: string, p?: Project) => void;
  select: (ids: string[], anchorId?: string | null) => void;
  setMode: (mode: AppMode, start?: number) => void;
}

function validSelection(p: Project, ids: string[]): string[] {
  const all = new Set(p.items.map((i) => i.id));
  return ids.filter((i) => all.has(i));
}

const initial = createProject();

export const useApp = create<AppState>()((set, get) => ({
  project: initial,
  savedProject: initial,
  filePath: null,
  selectedIds: [],
  anchorId: null,
  history: emptyHistory<Project>(),
  mode: "library",
  playStart: 0,

  update: (recipe, key) => {
    const { project, history } = get();
    const next = produce(project, (d) => {
      recipe(d);
    });
    if (next === project) return;
    const stamped = produce(next, (d) => {
      d.updatedAt = new Date().toISOString();
    });
    set((s) => ({ project: stamped, history: record(history, project, key ?? null, Date.now()), selectedIds: validSelection(stamped, s.selectedIds) }));
  },

  patch: (recipe) => {
    const { project } = get();
    const next = produce(project, (d) => {
      recipe(d);
    });
    if (next !== project) set({ project: next });
  },

  replaceProject: (p) => {
    const { project, history } = get();
    if (p === project) return;
    set((s) => ({ project: p, history: record(history, project, null, Date.now()), selectedIds: validSelection(p, s.selectedIds) }));
  },

  undo: () => {
    const { project, history } = get();
    const r = undo(history, project);
    if (r) set((s) => ({ project: r.state, history: r.history, selectedIds: validSelection(r.state, s.selectedIds) }));
  },

  redo: () => {
    const { project, history } = get();
    const r = redo(history, project);
    if (r) set((s) => ({ project: r.state, history: r.history, selectedIds: validSelection(r.state, s.selectedIds) }));
  },

  loadProject: (p, filePath) =>
    set({ project: p, savedProject: p, filePath, selectedIds: [], anchorId: null, history: emptyHistory<Project>(), mode: "library" }),

  markSaved: (filePath, p) => set((s) => ({ filePath, savedProject: p ?? s.project })),
  select: (ids, anchorId) => set((s) => ({ selectedIds: ids, anchorId: anchorId === undefined ? s.anchorId : anchorId })),
  setMode: (mode, start) => set((s) => ({ mode, playStart: start ?? s.playStart })),
}));

export const selectIsDirty = (s: AppState) => s.project !== s.savedProject;
