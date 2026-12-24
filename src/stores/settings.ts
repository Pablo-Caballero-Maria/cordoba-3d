/** What the player has chosen, remembered in this browser. */
import { create } from "zustand";

import type { QualityLevel } from "@/engine/quality";
import type { WeatherChoice } from "@/lib/game/weather";
import { readStored, store } from "@/lib/storage";
import type { GroundMode } from "@/lib/world/paint";
import { z } from "@/lib/zod";

export const SETTINGS_KEY = "cordoba-settings";

const settingsSchema = z.object({
  quality: z.enum(["auto", "low", "medium", "high"]).catch("auto"),
  ground: z.enum(["real", "drawn"]).catch("real"),
  weather: z.enum(["real", "clear", "cloudy", "rain", "fog"]).catch("real"),
  sound: z.boolean().catch(false),
  labels: z.boolean().catch(true),
});

export interface Settings {
  quality: QualityLevel | "auto";
  ground: GroundMode;
  weather: WeatherChoice;
  sound: boolean;
  /** The names over the places. */
  labels: boolean;
}

export const DEFAULT_SETTINGS: Settings = settingsSchema.parse({});

export function readSettings(stored: string | null): Settings {
  if (!stored) return DEFAULT_SETTINGS;
  try {
    const parsed = settingsSchema.safeParse(JSON.parse(stored));
    return parsed.success ? parsed.data : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

interface SettingsState extends Settings {
  load: () => void;
  set: (change: Partial<Settings>) => void;
}

export const useSettings = create<SettingsState>()((set, get) => ({
  ...DEFAULT_SETTINGS,
  load: () => set(readSettings(readStored(SETTINGS_KEY))),
  set: (change) => {
    set(change);
    const { quality, ground, weather, sound, labels } = get();
    store(SETTINGS_KEY, JSON.stringify({ quality, ground, weather, sound, labels } satisfies Settings));
  },
}));
