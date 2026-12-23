/** The player's achievements as shared state. They live in this browser and, with an account, in the cloud too. */
import { create } from "zustand";

import type { Mode } from "@/engine/actors/player";
import type { Place } from "@/lib/game/places";
import {
  emptyProgress,
  mergeProgress,
  newlyFinished,
  reviveProgress,
  type Progress,
} from "@/lib/game/progress";
import { readStored, store } from "@/lib/storage";

export const PROGRESS_KEY = "cordoba-progress";

interface ProgressState {
  progress: Progress;
  load: () => void;
  /** Notes a place. Returns the routes it has just finished, or null if it was already known. */
  discover: (place: Place, places: readonly Place[]) => string[] | null;
  addDistance: (mode: Mode, metres: number) => void;
  addPhoto: () => void;
  /** Joins what the cloud has with what is here. */
  join: (other: Progress) => void;
  clear: () => void;
}

function parse(stored: string | null): Progress {
  try {
    return reviveProgress(JSON.parse(stored ?? "null"));
  } catch {
    return emptyProgress();
  }
}

export const useProgress = create<ProgressState>()((set, get) => {
  const keep = (progress: Progress): void => {
    set({ progress });
    store(PROGRESS_KEY, JSON.stringify(progress));
  };
  return {
    progress: emptyProgress(),
    load: () => set({ progress: parse(readStored(PROGRESS_KEY)) }),
    discover: (place, places) => {
      const { progress } = get();
      if (progress.places[place.id]) return null;
      const now = new Date().toISOString();
      const next = { ...progress, places: { ...progress.places, [place.id]: now } };
      const finished = newlyFinished(next, places);
      if (finished.length)
        next.routes = { ...next.routes, ...Object.fromEntries(finished.map((id) => [id, now])) };
      keep(next);
      return finished;
    },
    addDistance: (mode, metres) => {
      const { progress } = get();
      keep({ ...progress, distance: { ...progress.distance, [mode]: progress.distance[mode] + metres } });
    },
    addPhoto: () => keep({ ...get().progress, photos: get().progress.photos + 1 }),
    join: (other) => keep(mergeProgress(get().progress, other)),
    clear: () => keep(emptyProgress()),
  };
});
