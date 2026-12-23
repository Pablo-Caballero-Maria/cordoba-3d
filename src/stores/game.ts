/** The running game as the interface sees it: the engine, its status and what is open on the screen. */
import { create } from "zustand";

import type { GameData } from "@/engine/data";
import type { Game, Status } from "@/engine/game";
import type { Report } from "@/lib/game/weather";
import type { Owner } from "@/lib/world/tile";

export type Panel =
  | { kind: "map" }
  | { kind: "search" }
  | { kind: "routes" }
  | { kind: "settings" }
  | { kind: "help" }
  | { kind: "account" }
  | { kind: "place"; id: string }
  | { kind: "building"; owner: Owner; x: number; z: number }
  | { kind: "stop"; stop: number };

export type PanelKind = Panel["kind"];

/** Where the ribbon on the ground leads. */
export interface Goal {
  x: number;
  z: number;
  name: string;
  /** The place, and the route it belongs to. */
  place?: string;
  route?: string;
}

export interface Notice {
  key: number;
  title: string;
  text?: string;
  points?: number;
  tone: "plain" | "place" | "route";
}

interface GameState {
  /** Null while it loads. */
  game: Game | null;
  data: GameData | null;
  failed: string | null;
  /** The player has gone past the title screen. */
  playing: boolean;
  status: Status | null;
  street: string;
  weather: Report | null;
  hour: number | null;
  panel: Panel | null;
  goal: Goal | null;
  notices: Notice[];
  /** Everything hidden but the scene. */
  photo: boolean;
  open: (panel: Panel) => void;
  close: () => void;
  toggle: (kind: Exclude<PanelKind, "place" | "building" | "stop">) => void;
  notify: (notice: Omit<Notice, "key">) => void;
  dismiss: (key: number) => void;
}

let nextKey = 1;

export const useGame = create<GameState>()((set, get) => ({
  game: null,
  data: null,
  failed: null,
  playing: false,
  status: null,
  street: "",
  weather: null,
  hour: null,
  panel: null,
  goal: null,
  notices: [],
  photo: false,
  open: (panel) => set({ panel, photo: false }),
  close: () => {
    get().game?.clearPick();
    set({ panel: null });
  },
  toggle: (kind) => (get().panel?.kind === kind ? get().close() : get().open({ kind })),
  notify: (notice) => set({ notices: [...get().notices.slice(-3), { ...notice, key: nextKey++ }] }),
  dismiss: (key) => set({ notices: get().notices.filter((notice) => notice.key !== key) }),
}));
