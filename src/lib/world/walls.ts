/** The walls that can hide what is behind them (src/engine/horizon.ts). */
import { UNIT, toY } from "./constants";
import { HEAD, type Tile } from "./tile";

/** Numbers of each wall: its two ends, in metres from the corner of the tile, and the height of its top. */
export const WALL = 5;
/** Metres from which a wall can hide anything. */
const LOWEST = 2.6;

/** Seen from outside, the first end of each wall is on the left. Walls that no one sees are left out. */
export function wallsOf(tile: Tile): Float32Array {
  const walls: number[] = [];
  let ring = 0;
  let corner = 0;
  for (let volume = 0; volume < tile.volumeOwner.length; volume++) {
    const [rings, floating] = tile.volumeHead.subarray(volume * HEAD + 4, volume * HEAD + 6);
    const top = toY(tile.volumeTop[volume]);
    // Below a bridge between two houses there is a street.
    const stands = !floating && top - toY(tile.volumeGround[volume]) > LOWEST;
    for (let r = 0; r < rings; r++) {
      const length = tile.ringLength[ring++];
      for (let i = 0; i < length && stands; i++) {
        if (tile.wallHidden[corner + i] === 255) continue;
        const [a, b] = [(corner + i) * 2, (corner + ((i + 1) % length)) * 2];
        const { ringPlan: plan } = tile;
        walls.push(plan[a] * UNIT, plan[a + 1] * UNIT, plan[b] * UNIT, plan[b + 1] * UNIT, top);
      }
      corner += length;
    }
  }
  return Float32Array.from(walls);
}
