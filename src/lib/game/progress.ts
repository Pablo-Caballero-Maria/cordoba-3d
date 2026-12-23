/** What the player has achieved: what is saved, how two saves are joined and what level it gives. */
import { z } from "@/lib/zod";
import { CATEGORY_INFO, type Place } from "./places";
import { PATIO_GOAL, ROUTES } from "./routes";

const id = z.string().min(1).max(80);
const metres = z.number().min(0).max(1e9);

export const progressSchema = z.object({
  /** Id of each place discovered → when (ISO date). */
  places: z.record(id, z.string().max(30)).refine((places) => Object.keys(places).length <= 2000),
  /** Id of each route completed → when. */
  routes: z.record(id, z.string().max(30)).refine((routes) => Object.keys(routes).length <= 200),
  distance: z.object({ walk: metres, drive: metres, fly: metres }),
  photos: z.number().int().min(0).max(1e6),
});

export type Progress = z.infer<typeof progressSchema>;

export const emptyProgress = (): Progress => ({
  places: {},
  routes: {},
  distance: { walk: 0, drive: 0, fly: 0 },
  photos: 0,
});

/** A saved game read from outside, or an empty one if it isn't valid. */
export function reviveProgress(raw: unknown): Progress {
  const parsed = progressSchema.safeParse(raw);
  return parsed.success ? parsed.data : emptyProgress();
}

function earliest(a: Record<string, string>, b: Record<string, string>): Record<string, string> {
  const joined = { ...a };
  for (const [key, when] of Object.entries(b)) if (!joined[key] || when < joined[key]) joined[key] = when;
  return joined;
}

/** Joins two saves so that nothing done on either device is lost. */
export function mergeProgress(a: Progress, b: Progress): Progress {
  return {
    places: earliest(a.places, b.places),
    routes: earliest(a.routes, b.routes),
    distance: {
      walk: Math.max(a.distance.walk, b.distance.walk),
      drive: Math.max(a.distance.drive, b.distance.drive),
      fly: Math.max(a.distance.fly, b.distance.fly),
    },
    photos: Math.max(a.photos, b.photos),
  };
}

export function isEmpty(progress: Progress): boolean {
  return !Object.keys(progress.places).length && !Object.keys(progress.routes).length;
}

/** The experience of a save: always worked out from what was done, never stored. */
export function experience(progress: Progress, places: readonly Pick<Place, "id" | "category">[]): number {
  const found = places.filter((place) => progress.places[place.id]);
  const routes = [...ROUTES, PATIO_GOAL].filter((route) => progress.routes[route.id]);
  return (
    found.reduce((sum, place) => sum + CATEGORY_INFO[place.category].points, 0) +
    routes.reduce((sum, route) => sum + route.points, 0)
  );
}

export const RANKS = [
  "Recién llegado",
  "Turista",
  "Paseante",
  "Vecino",
  "Cicerone",
  "Cronista",
  "Omeya",
  "Emir de la Axerquía",
  "Califa de Córdoba",
] as const;

const STEP = 120;

export interface Level {
  level: number;
  rank: string;
  /** Experience inside the level and what it takes to finish it. */
  into: number;
  size: number;
}

/** Each level takes STEP points more than the one before. */
export function levelOf(points: number): Level {
  let level = 1;
  let left = points;
  while (left >= STEP * level) {
    left -= STEP * level;
    level += 1;
  }
  return { level, rank: RANKS[Math.min(level, RANKS.length) - 1], into: left, size: STEP * level };
}

/** The routes and collections finished with what has been discovered but not yet rewarded. */
export function newlyFinished(
  progress: Progress,
  places: readonly Pick<Place, "id" | "category">[],
): string[] {
  const finished = ROUTES.filter((route) => route.stops.every((stop) => progress.places[stop])).map(
    (r) => r.id,
  );
  if (patiosFound(progress, places) >= PATIO_GOAL.target) finished.push(PATIO_GOAL.id);
  return finished.filter((route) => !progress.routes[route]);
}

export function patiosFound(progress: Progress, places: readonly Pick<Place, "id" | "category">[]): number {
  return places.filter((place) => place.category === "patio" && progress.places[place.id]).length;
}
