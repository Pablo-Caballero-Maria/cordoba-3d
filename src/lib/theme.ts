/**
 * Colour theme of the interface: light unless the player picked dark, which is remembered in localStorage
 * and applied as <html data-theme="…">. The colours of both are in src/app/globals.css.
 */

export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "cordoba-theme";
export const DEFAULT_THEME: Theme = "light";
/** The background of each theme (--color-bg), for the browser's own colour. */
export const THEME_COLORS: Record<Theme, string> = { light: "#f6f1e6", dark: "#16110d" };

export const isTheme = (value: unknown): value is Theme => value === "light" || value === "dark";
export const resolveTheme = (explicit: string | null | undefined): Theme =>
  isTheme(explicit) ? explicit : DEFAULT_THEME;
export const oppositeTheme = (theme: Theme): Theme => (theme === "dark" ? "light" : "dark");

/** Applies a theme to the page: <html data-theme> and the browser's theme colour. */
export function applyTheme(theme: Theme, doc: Document = document): void {
  doc.documentElement.dataset.theme = theme;
  doc.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLORS[theme]);
}

/** Runs in <head> before the first paint, so a stored choice never flashes the other theme. */
export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}})();`;
