/** What people keep on their roofs: aerials, air conditioning, water tanks, solar panels and chimneys. */
import { UNIT, toY } from "./constants";
import { hash, insideRing } from "./geometry";
import { Style } from "./styles";
import { HEAD, type Tile } from "./tile";

export const Keep = { Aerial: 0, Cooler: 1, Tank: 2, Panel: 3, Chimney: 4, Dish: 5 } as const;
export const KEEPS = 6;

/** Numbers of each thing: x and z in the tile, height, turn and kind. */
export const ROOFTOP = 5;

/** What a building has, from the likeliest to the oddest: kind, chance and how many may come together. */
const FLAT: readonly (readonly [kind: number, chance: number, most: number])[] = [
  [Keep.Aerial, 0.75, 1],
  [Keep.Cooler, 0.7, 5],
  [Keep.Chimney, 0.5, 2],
  [Keep.Dish, 0.3, 2],
  [Keep.Tank, 0.22, 2],
  [Keep.Panel, 0.2, 4],
];
const BARE = new Set<number>([Style.Stone, Style.Plain, Style.Arcaded, Style.Industrial]);
/** Metres to the parapet. */
const CLEAR = 1.1;

/** Whether a square around a point fits inside a ring. */
function fits(x: number, z: number, ring: ArrayLike<number>, start: number, end: number): boolean {
  const reach = CLEAR / UNIT;
  return [-reach, reach].every((dx) =>
    [-reach, reach].every((dz) => insideRing(x + dx, z + dz, ring, start, end)),
  );
}

export function rooftops(tile: Tile): Float32Array {
  const found: number[] = [];
  let [ring, corner, roofPoint] = [0, 0, 0];
  for (let volume = 0; volume < tile.volumeOwner.length; volume++) {
    const [floors, style, , seed, rings, floating] = tile.volumeHead.subarray(
      volume * HEAD,
      (volume + 1) * HEAD,
    );
    const extra = tile.roofCount[volume * 2];
    const [start, end] = [corner, corner + tile.ringLength[ring]];
    for (let r = 0; r < rings; r++) corner += tile.ringLength[ring++];
    const point = roofPoint;
    roofPoint += extra;
    if (floating || BARE.has(style) || floors < 1) continue;
    const top = toY(tile.volumeTop[volume]);
    const chance = (turn: number): number => hash(seed * 7.3 + volume * 1.61 + turn * 3.7);
    if (tile.roofCount[volume * 2 + 1]) {
      // The aerial of a tiled roof stands on its ridge.
      if (extra && chance(1) < 0.4) {
        const high = tile.roofHeight[point] / 100;
        const [x, z] = [tile.roofPlan[point * 2] * UNIT, tile.roofPlan[point * 2 + 1] * UNIT];
        found.push(x, z, top + high - 0.1, chance(2) * Math.PI * 2, Keep.Aerial);
      }
      continue;
    }
    let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = start; i < end; i++) {
      x0 = Math.min(x0, tile.ringPlan[i * 2]);
      x1 = Math.max(x1, tile.ringPlan[i * 2]);
      z0 = Math.min(z0, tile.ringPlan[i * 2 + 1]);
      z1 = Math.max(z1, tile.ringPlan[i * 2 + 1]);
    }
    if ((x1 - x0) * (z1 - z0) * UNIT * UNIT < 36) continue;
    // Things follow the longest wall of the house.
    let [turn, longest] = [0, 0];
    for (let i = start; i < end; i++) {
      const next = i + 1 < end ? i + 1 : start;
      const [dx, dz] = [0, 1].map((k) => tile.ringPlan[next * 2 + k] - tile.ringPlan[i * 2 + k]);
      const length = Math.hypot(dx, dz);
      if (length > longest) [turn, longest] = [Math.atan2(-dz, dx), length];
    }
    FLAT.forEach(([kind, share, most], sort) => {
      if (chance(sort + 10) > share) return;
      const several = 1 + Math.floor(chance(sort + 20) * Math.min(most, 1 + floors));
      for (let attempt = 0; attempt < 5; attempt++) {
        const x = x0 + chance(sort * 9 + attempt + 30) * (x1 - x0);
        const z = z0 + chance(sort * 9 + attempt + 90) * (z1 - z0);
        const step = (kind === Keep.Panel ? 2.2 : 1.3) / UNIT;
        let placed = 0;
        for (let i = 0; i < several; i++) {
          const [px, pz] = [x + Math.cos(turn) * step * i, z - Math.sin(turn) * step * i];
          if (!fits(px, pz, tile.ringPlan, start, end)) break;
          found.push(px * UNIT, pz * UNIT, top, kind === Keep.Aerial ? chance(3) * 6.28 : turn, kind);
          placed += 1;
        }
        if (placed) return;
      }
    });
  }
  return Float32Array.from(found);
}
