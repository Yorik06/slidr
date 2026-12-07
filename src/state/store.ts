import { create } from "zustand";
import { produce } from "immer";
import { createDeck } from "../model/factory";
import type { Deck } from "../model/schema";
import { emptyHistory, record, redo, undo, type History } from "./history";

export type AppMode = "edit" | "present" | "presenter";

export interface EditorState {
  deck: Deck;
  /** The deck as last saved/opened; dirty when `deck !== savedDeck`. */
  savedDeck: Deck;
  filePath: string | null;
  currentSlideId: string;
  selectedIds: string[];
  editingId: string | null;
  history: History<Deck>;
  mode: AppMode;
  /** Slide index to start presenting from. */
  presentStart: number;

  update: (recipe: (draft: Deck) => void, coalesceKey?: string) => void;
  /** Replace the whole deck as one undoable change (e.g. after a pull). */
  replaceDeck: (deck: Deck) => void;
  undo: () => void;
  redo: () => void;
  loadDeck: (deck: Deck, filePath: string | null) => void;
  markSaved: (filePath: string, deck?: Deck) => void;
  selectSlide: (id: string) => void;
  select: (ids: string[]) => void;
  setEditing: (id: string | null) => void;
  setMode: (mode: AppMode, startIndex?: number) => void;
}

function keepSelectionValid(deck: Deck, currentSlideId: string, selectedIds: string[]) {
  const slide = deck.slides.find((s) => s.id === currentSlideId) ?? deck.slides[0]!;
  const ids = new Set(slide.elements.map((e) => e.id));
  return { currentSlideId: slide.id, selectedIds: selectedIds.filter((i) => ids.has(i)) };
}

const initialDeck = createDeck();

export const useEditor = create<EditorState>()((set, get) => ({
  deck: initialDeck,
  savedDeck: initialDeck,
  filePath: null,
  currentSlideId: initialDeck.slides[0]!.id,
  selectedIds: [],
  editingId: null,
  history: emptyHistory<Deck>(),
  mode: "edit",
  presentStart: 0,

  update: (recipe, coalesceKey) => {
    const { deck, history } = get();
    const next = produce(deck, (d) => {
      recipe(d);
    });
    if (next === deck) return;
    const stamped = produce(next, (d) => {
      d.meta.updatedAt = new Date().toISOString();
    });
    set((s) => ({
      deck: stamped,
      history: record(history, deck, coalesceKey ?? null, Date.now()),
      ...keepSelectionValid(stamped, s.currentSlideId, s.selectedIds),
    }));
  },

  replaceDeck: (next) => {
    const { deck, history } = get();
    if (next === deck) return;
    set((s) => ({
      deck: next,
      history: record(history, deck, null, Date.now()),
      editingId: null,
      ...keepSelectionValid(next, s.currentSlideId, []),
    }));
  },

  undo: () => {
    const { deck, history } = get();
    const r = undo(history, deck);
    if (!r) return;
    set((s) => ({ deck: r.state, history: r.history, editingId: null, ...keepSelectionValid(r.state, s.currentSlideId, s.selectedIds) }));
  },

  redo: () => {
    const { deck, history } = get();
    const r = redo(history, deck);
    if (!r) return;
    set((s) => ({ deck: r.state, history: r.history, editingId: null, ...keepSelectionValid(r.state, s.currentSlideId, s.selectedIds) }));
  },

  loadDeck: (deck, filePath) =>
    set({
      deck,
      savedDeck: deck,
      filePath,
      currentSlideId: deck.slides[0]!.id,
      selectedIds: [],
      editingId: null,
      history: emptyHistory<Deck>(),
      mode: "edit",
    }),

  markSaved: (filePath, deck) => set((s) => ({ filePath, savedDeck: deck ?? s.deck })),

  selectSlide: (id) => set({ currentSlideId: id, selectedIds: [], editingId: null }),
  select: (ids) => set((s) => ({ selectedIds: ids, editingId: s.editingId && ids.includes(s.editingId) ? s.editingId : null })),
  setEditing: (id) => set({ editingId: id }),
  setMode: (mode, startIndex) => set((s) => ({ mode, presentStart: startIndex ?? s.presentStart, editingId: null })),
}));

/** Convenience selectors */
export const selectCurrentSlide = (s: EditorState) => s.deck.slides.find((sl) => sl.id === s.currentSlideId) ?? s.deck.slides[0]!;
export const selectIsDirty = (s: EditorState) => s.deck !== s.savedDeck;
