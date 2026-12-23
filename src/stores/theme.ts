/** The colour theme as shared state: what is shown and the actions that change it (src/lib/theme.ts). */
import { create } from "zustand";

import { store } from "@/lib/storage";
import {
  DEFAULT_THEME,
  THEME_STORAGE_KEY,
  applyTheme,
  oppositeTheme,
  resolveTheme,
  type Theme,
} from "@/lib/theme";

interface ThemeState {
  theme: Theme;
  /** Takes the theme the page is showing (set by the <head> script) and applies it fully. */
  sync: () => void;
  setTheme: (theme: Theme) => void;
  toggle: () => void;
}

export const useThemeStore = create<ThemeState>()((set, get) => ({
  theme: DEFAULT_THEME,
  sync: () => {
    const theme = resolveTheme(document.documentElement.dataset.theme);
    applyTheme(theme);
    set({ theme });
  },
  setTheme: (theme) => {
    applyTheme(theme);
    store(THEME_STORAGE_KEY, theme);
    set({ theme });
  },
  toggle: () => get().setTheme(oppositeTheme(get().theme)),
}));
