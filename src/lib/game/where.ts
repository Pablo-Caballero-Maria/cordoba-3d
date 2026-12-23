/** What the place where the player is gets called. */
import { nearestOnSegment } from "@/lib/world/geometry";
import { distanceTo, type Place } from "./places";

interface Bridge {
  name: string;
  width: number;
  /** x, z and height of each point. */
  axis: number[];
}

/** The bridge under someone's feet, or else the street, or else the place they are in. */
export function whereName(
  street: string,
  at: { x: number; z: number },
  bridges: readonly Bridge[],
  places: readonly Pick<Place, "name" | "x" | "z" | "reach">[],
): string {
  for (const { name, width, axis } of bridges) {
    if (!name) continue;
    for (let i = 0; i + 5 < axis.length; i += 3) {
      const { squared } = nearestOnSegment(at.x, at.z, axis[i], axis[i + 1], axis[i + 3], axis[i + 4]);
      if (squared < (width / 2) ** 2) return name;
    }
  }
  if (street) return street;
  // The one they are deepest inside of: in the Mezquita, not the house across the street.
  const depth = (place: (typeof places)[number]) => place.reach - distanceTo(place, at);
  const deepest = places.reduce<(typeof places)[number] | null>(
    (best, place) => (depth(place) > (best ? depth(best) : 0) ? place : best),
    null,
  );
  return deepest?.name ?? "";
}
