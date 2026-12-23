/**
 * What the buildings around the camera hide. In every direction, how steeply one must look up to see over them:
 * whatever is further away and doesn't rise above that line can't be seen, so it isn't drawn.
 *
 * It is always on the safe side: it holds for any place within `SPARE` metres of where it was worked out.
 */
import { WALL } from "@/lib/world/walls";

/** The space that something takes up: whatever is under its top. */
export interface Block {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  top: number;
}

/** Directions around the camera: each is less than two pixels wide. */
const TURNS = 4096;
/** Metres up to which walls count, in steps: a wall only hides what is beyond its step. */
const RINGS = [45, 100, 200] as const;
/** Metres the camera can move before the horizon has to be worked out again. */
export const SPARE = 0.3;
/** Nothing is hidden in this direction. */
const OPEN = -Infinity;

const COS = Float32Array.from({ length: TURNS }, (_, i) => Math.cos(((i + 0.5) / TURNS) * 2 * Math.PI));
const SIN = Float32Array.from({ length: TURNS }, (_, i) => Math.sin(((i + 0.5) / TURNS) * 2 * Math.PI));
/** A direction as a number of turns, not yet within 0 and TURNS. */
const turnOf = (x: number, z: number): number => (Math.atan2(z, x) / (2 * Math.PI)) * TURNS;
/** There are as many as a power of two, so this also works with the numbers under 0. */
const wrap = (turn: number): number => turn & (TURNS - 1);

export class Horizon {
  /** Metres from which walls don't count. */
  static readonly reach = RINGS[RINGS.length - 1];
  /** For each ring and direction, the slope that is closed and how far the wall that closes it is. */
  private readonly slopes = RINGS.map(() => new Float32Array(TURNS));
  private readonly gaps = RINGS.map(() => new Float32Array(TURNS));
  private readonly safe = RINGS.map(() => new Float32Array(TURNS));
  private x = 0;
  private y = 0;
  private z = 0;

  start(x: number, y: number, z: number): void {
    Object.assign(this, { x, y, z });
    for (const ring of this.slopes) ring.fill(OPEN);
  }

  /** The walls of a tile (lib/world/walls.ts), whose corner is at a point. */
  add(walls: Float32Array, ox: number, oz: number): void {
    const { x, y, z, slopes, gaps } = this;
    const furthest = Horizon.reach;
    for (let i = 0; i < walls.length; i += WALL) {
      const high = walls[i + 4] - y - SPARE;
      if (high <= 0) continue;
      const ax = walls[i] + ox - x;
      const az = walls[i + 1] + oz - z;
      const bx = walls[i + 2] + ox - x;
      const bz = walls[i + 3] + oz - z;
      const [dx, dz] = [bx - ax, bz - az];
      // Seen from behind, another wall of the same building is nearer.
      const facing = ax * dz - az * dx;
      if (facing <= 0) continue;
      const length = Math.hypot(dx, dz);
      const away = facing / length;
      if (away > furthest || length < 0.05) continue;
      if (Math.min(ax * ax + az * az, bx * bx + bz * bz) > (furthest + length) ** 2) continue;
      // From the outside, directions grow from the first end to the second.
      const from = turnOf(ax, az);
      let to = turnOf(bx, bz);
      if (to < from) to += TURNS;
      const [nx, nz] = [dz / length / away, -dx / length / away];
      for (let turn = Math.ceil(from - 0.5); turn + 0.5 < to; turn++) {
        const at = wrap(turn);
        // One divided by the distance to the wall in this direction.
        const near = nx * COS[at] + nz * SIN[at];
        const ring = near * RINGS[0] >= 1 ? 0 : near * RINGS[1] >= 1 ? 1 : near * RINGS[2] >= 1 ? 2 : -1;
        if (ring < 0 || high * near <= slopes[ring][at]) continue;
        slopes[ring][at] = high * near;
        gaps[ring][at] = 1 / near;
      }
    }
  }

  /** Something can be seen through this part of a wall. */
  open(x: number, z: number, radius: number): void {
    const [dx, dz] = [x - this.x, z - this.z];
    const away = Math.hypot(dx, dz);
    if (away > Horizon.reach + radius) return;
    const half = away > radius ? (Math.asin(radius / away) / (2 * Math.PI)) * TURNS : TURNS / 2;
    const middle = turnOf(dx, dz);
    for (let turn = Math.floor(middle - half); turn <= middle + half; turn++)
      for (const ring of this.slopes) ring[wrap(turn)] = OPEN;
  }

  /** After the walls: leaves room for the camera to move. */
  finish(): void {
    const { slopes, gaps, safe } = this;
    // What is hidden by the nearest walls is hidden by all of them.
    for (let ring = 1; ring < RINGS.length; ring++)
      for (let at = 0; at < TURNS; at++) {
        if (slopes[ring - 1][at] < slopes[ring][at]) continue;
        slopes[ring][at] = slopes[ring - 1][at];
        gaps[ring][at] = gaps[ring - 1][at];
      }
    slopes.forEach((slope, ring) => {
      this.sort(slope);
      for (let at = 0; at < TURNS; at++) {
        if (slope[at] === OPEN) {
          safe[ring][at] = OPEN;
          continue;
        }
        const gap = gaps[ring][at];
        // The end of a wall seems to move the more the nearer it is.
        const reach = gap > SPARE ? Math.ceil((Math.asin(SPARE / gap) / (2 * Math.PI)) * TURNS) : TURNS / 4;
        safe[ring][at] = this.lowest(at - reach, reach * 2 + 1) * (gap / (gap + SPARE));
      }
    });
  }

  /** The lowest of 1, 2, 4, 8… directions in a row, from each of them on. */
  private readonly rows = Array.from({ length: Math.log2(TURNS) + 1 }, () => new Float32Array(TURNS));

  private sort(slope: Float32Array): void {
    const { rows } = this;
    rows[0].set(slope);
    for (let row = 1; row < rows.length; row++) {
      const [half, [last, next]] = [2 ** (row - 1), [rows[row - 1], rows[row]]];
      for (let at = 0; at < TURNS; at++) next[at] = Math.min(last[at], last[wrap(at + half)]);
    }
  }

  /** The lowest slope of `count` directions in a row. */
  private lowest(from: number, count: number): number {
    const row = Math.min(31 - Math.clz32(count), this.rows.length - 1);
    const lows = this.rows[row];
    return Math.min(lows[wrap(from)], lows[wrap(from + count - 2 ** row)]);
  }

  /** Whether nothing of a block can be seen. */
  hides({ x0, z0, x1, z1, top }: Block): boolean {
    const { x, y, z } = this;
    const away = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)) - SPARE;
    const ring = RINGS.findLastIndex((reach) => reach <= away);
    if (ring < 0) return false;
    const slope = Math.max(top - y + SPARE, 0) / away;
    const middle = turnOf((x0 + x1) / 2 - x, (z0 + z1) / 2 - z);
    let [low, high] = [0, 0];
    for (const cx of [x0, x1])
      for (const cz of [z0, z1]) {
        let off = turnOf(cx - x, cz - z) - middle;
        if (off > TURNS / 2) off -= TURNS;
        if (off < -TURNS / 2) off += TURNS;
        low = Math.min(low, off);
        high = Math.max(high, off);
      }
    const spare = (SPARE / away / (2 * Math.PI)) * TURNS + 1;
    const closed = this.safe[ring];
    for (let turn = Math.floor(middle + low - spare); turn <= middle + high + spare; turn++)
      if (closed[wrap(turn)] < slope) return false;
    return true;
  }
}
