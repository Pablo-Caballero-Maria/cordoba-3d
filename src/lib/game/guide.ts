/** Following a route on the ground: how much of it is left from where the player is. */
import { nearestOnSegment } from "@/lib/world/geometry";

export interface Lead {
  /** Metres left along the path, plus what separates the player from it. */
  left: number;
  /** Metres from the player to the path. */
  away: number;
  /** Metres from the start of the path to its point nearest to the player. */
  along: number;
}

/** `path` is a list of pairs x, z. */
export function lead(path: readonly number[], x: number, z: number): Lead {
  let best = Infinity;
  let along = 0;
  let total = 0;
  for (let i = 0; i + 3 < path.length; i += 2) {
    const [ax, az, bx, bz] = [path[i], path[i + 1], path[i + 2], path[i + 3]];
    const length = Math.hypot(bx - ax, bz - az);
    const { squared, share } = nearestOnSegment(x, z, ax, az, bx, bz);
    if (squared < best) {
      best = squared;
      along = total + length * share;
    }
    total += length;
  }
  const away = Math.sqrt(best);
  return { left: total - along + away, away, along };
}
