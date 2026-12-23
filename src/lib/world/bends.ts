/**
 * Walls that turn a corner in a curve. The plan stores them as many short edges, too short for a window each;
 * here they are put together again, so that windows and balconies follow the curve as in one single wall.
 */
import { UNIT } from "./constants";

/** Edges longer than this are walls of their own, and turns sharper than this are corners. Metres and radians. */
const LONGEST = 3.4;
const SHARPEST = (40 * Math.PI) / 180;
const FEWEST = 3;

export interface Ring {
  /** x and z of every corner, and where the ring starts and how many it has. */
  plan: ArrayLike<number>;
  first: number;
  count: number;
  /** Per edge: how much of it a neighbour hides and what it looks at. */
  hidden: ArrayLike<number>;
  face: ArrayLike<number>;
}

/** The curved walls of a ring, each as the list of its edges in order. */
export function bendsOf({ plan, first, count, hidden, face }: Ring): number[][] {
  const across = (edge: number): [number, number] => {
    const [a, b] = [(first + edge) * 2, (first + ((edge + 1) % count)) * 2];
    return [plan[b] - plan[a], plan[b + 1] - plan[a + 1]];
  };
  const short = (edge: number): boolean => {
    const length = Math.hypot(...across(edge)) * UNIT;
    return length > 0.05 && length < LONGEST && hidden[first + edge] !== 255;
  };
  /** Whether the wall goes on from an edge to the next one. */
  const follows = (edge: number): boolean => {
    const next = (edge + 1) % count;
    if (!short(edge) || !short(next)) return false;
    if (face[first + edge] !== face[first + next]) return false;
    if (Math.abs(hidden[first + edge] - hidden[first + next]) > 2) return false;
    const [ax, az] = across(edge);
    const [bx, bz] = across(next);
    return Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)) < SHARPEST;
  };
  const linked = Array.from({ length: count }, (_, edge) => follows(edge));
  // A round tower has no beginning: any edge will do.
  const found: number[][] = [];
  const round = linked.every(Boolean);
  for (let edge = 0; edge < count; edge++) {
    const starts = linked[edge] && (round ? edge === 0 : !linked[(edge + count - 1) % count]);
    if (!starts) continue;
    const edges = [edge];
    while (linked[edges[edges.length - 1]] && edges.length < count) {
      edges.push((edges[edges.length - 1] + 1) % count);
    }
    if (edges.length >= FEWEST) found.push(edges);
  }
  return found;
}
