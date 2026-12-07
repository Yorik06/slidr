import { create } from "zustand";

interface StatusState {
  message: string;
  kind: "info" | "error";
  set: (message: string, kind?: "info" | "error") => void;
}

export const useStatus = create<StatusState>()((set) => ({
  message: "",
  kind: "info",
  set: (message, kind = "info") => set({ message, kind }),
}));

export function setStatus(message: string, kind: "info" | "error" = "info"): void {
  useStatus.getState().set(message, kind);
}

export function timeNow(): string {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
