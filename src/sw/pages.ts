/** What the service worker downloads when it installs, so that the game opens without a connection. */

import { WORLD_VERSION, worldFile } from "@/lib/world/address";

/** Static pages: one copy of each. */
export const OFFLINE_PAGES = ["/", "/fuentes"];

/** Shown for a page that isn't in the cache (src/app/~offline/page.tsx). */
export const OFFLINE_FALLBACK = "/~offline";

/** The small files the game can't start without; the tiles are kept as they are visited. */
export const WORLD_ESSENTIALS = [
  "world.json",
  "places.json",
  "streets.json",
  "landmarks.json",
  "bridges.json",
  "transit.json",
  "drive.bin",
  "walk.bin",
  "landscape.bin",
  "plan.webp",
  "overview.webp",
].map(worldFile);

export const PAGES_CACHE = "pages";
/** One per version of the city; the worker deletes the others. */
export const WORLD_CACHE = `world-${WORLD_VERSION}`;

/** Whether a cache holds a city that is no longer the one the game draws. */
export const isOldWorld = (name: string): boolean => /^world(-|$)/.test(name) && name !== WORLD_CACHE;
