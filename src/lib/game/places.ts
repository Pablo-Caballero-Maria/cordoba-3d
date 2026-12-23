/** The places to discover (public/world/places.json): what they are and how far they are. */

export const CATEGORIES = [
  "monument",
  "church",
  "palace",
  "museum",
  "gate",
  "sculpture",
  "garden",
  "patio",
  "tavern",
  "bridge",
  "mill",
  "theatre",
  "square",
] as const;

export type Category = (typeof CATEGORIES)[number];

export interface Place {
  id: string;
  name: string;
  category: Category;
  x: number;
  z: number;
  /** Metres from which it counts as seen. */
  reach: number;
  text?: string;
  address?: string;
  year?: string;
  article?: string;
  image?: string;
  credit?: string;
  sources: string[];
}

interface CategoryInfo {
  one: string;
  many: string;
  /** Experience for discovering one. */
  points: number;
  colour: string;
}

export const CATEGORY_INFO: Record<Category, CategoryInfo> = {
  monument: { one: "Monumento", many: "Monumentos", points: 50, colour: "#a8322a" },
  church: { one: "Iglesia o convento", many: "Iglesias y conventos", points: 30, colour: "#8a5a2b" },
  palace: { one: "Casa o palacio", many: "Casas y palacios", points: 25, colour: "#7a4b86" },
  museum: { one: "Museo", many: "Museos", points: 35, colour: "#2f7190" },
  gate: { one: "Puerta o muralla", many: "Puertas y murallas", points: 35, colour: "#6d5c4d" },
  sculpture: { one: "Escultura", many: "Esculturas", points: 20, colour: "#4f6272" },
  garden: { one: "Jardín o fuente", many: "Jardines y fuentes", points: 20, colour: "#3f7145" },
  patio: { one: "Patio", many: "Patios", points: 25, colour: "#c2487a" },
  tavern: { one: "Taberna", many: "Tabernas", points: 20, colour: "#b06a12" },
  bridge: { one: "Puente", many: "Puentes", points: 40, colour: "#36648b" },
  mill: { one: "Molino", many: "Molinos", points: 40, colour: "#59724a" },
  theatre: { one: "Teatro", many: "Teatros", points: 25, colour: "#9b3d4f" },
  square: { one: "Plaza o calle", many: "Plazas y calles", points: 20, colour: "#a0782c" },
};

export function distanceTo(place: { x: number; z: number }, from: { x: number; z: number }): number {
  return Math.hypot(place.x - from.x, place.z - from.z);
}

/** The places around a point, nearest first. */
export function around<T extends { x: number; z: number }>(
  places: readonly T[],
  from: { x: number; z: number },
  reach: number,
): { place: T; distance: number }[] {
  return places
    .map((place) => ({ place, distance: distanceTo(place, from) }))
    .filter(({ distance }) => distance <= reach)
    .sort((a, b) => a.distance - b.distance);
}

/** A distance as people say it: "80 m", "1,2 km". */
export function formatDistance(metres: number): string {
  if (metres < 1000) return `${Math.round(metres / (metres < 100 ? 1 : 10)) * (metres < 100 ? 1 : 10)} m`;
  return `${(metres / 1000).toLocaleString("es-ES", { maximumFractionDigits: 1 })} km`;
}

/** Over this height a drone sees roofs, not places. */
const SEEING_HEIGHT = 60;

/** The places whose surroundings someone is in. */
export function seenFrom(places: readonly Place[], at: { x: number; z: number; up: number }): Place[] {
  if (at.up > SEEING_HEIGHT) return [];
  return places.filter((place) => distanceTo(place, at) < place.reach);
}
