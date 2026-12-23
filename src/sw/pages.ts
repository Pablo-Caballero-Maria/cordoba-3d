/** What the service worker downloads when it installs, so that the game opens without a connection. */

/** Static pages: one copy of each. */
export const OFFLINE_PAGES = ["/", "/fuentes"];

/** Shown for a page that isn't in the cache (src/app/~offline/page.tsx). */
export const OFFLINE_FALLBACK = "/~offline";

/** The small files the game can't start without; the tiles are kept as they are visited. */
export const WORLD_ESSENTIALS = [
  "/world/world.json",
  "/world/places.json",
  "/world/streets.json",
  "/world/landmarks.json",
  "/world/bridges.json",
  "/world/transit.json",
  "/world/drive.bin",
  "/world/walk.bin",
  "/world/landscape.bin",
  "/world/plan.webp",
  "/world/overview.webp",
];

export const PAGES_CACHE = "pages";
export const WORLD_CACHE = "world";
