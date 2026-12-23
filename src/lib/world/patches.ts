/**
 * The triangles of a tile sorted by the patch of ground they stand on. A tile is too big to be left out as a whole:
 * from a street, most of the one the player is in is out of sight.
 */
import { TILE_SIZE, UNIT } from "./constants";

/** Patches on each side of a tile. */
export const PATCHES = 4;
/** Numbers of each patch: its first index, how many it has, and its box (two corners). */
export const PATCH = { span: 2, box: 6 } as const;

export interface Patches {
  index: Uint32Array;
  spans: Uint32Array;
  boxes: Int16Array;
}

/** `position` has four numbers per vertex, in units from the corner of the tile. Empty patches are left out. */
export function intoPatches(position: Int16Array, index: Uint32Array): Patches {
  const across = TILE_SIZE / UNIT / PATCHES;
  const side = (middle: number): number => Math.min(Math.max(Math.floor(middle / across), 0), PATCHES - 1);
  const count = index.length / 3;
  const patchOf = new Uint8Array(count);
  const sizes = new Uint32Array(PATCHES ** 2);
  for (let i = 0; i < count; i++) {
    const [a, b, c] = [index[i * 3] * 4, index[i * 3 + 1] * 4, index[i * 3 + 2] * 4];
    const col = side((position[a] + position[b] + position[c]) / 3);
    const row = side((position[a + 2] + position[b + 2] + position[c + 2]) / 3);
    patchOf[i] = row * PATCHES + col;
    sizes[patchOf[i]] += 1;
  }
  const starts = new Uint32Array(sizes.length);
  for (let i = 1; i < sizes.length; i++) starts[i] = starts[i - 1] + sizes[i - 1];
  const next = starts.slice();
  const sorted = new Uint32Array(index.length);
  for (let i = 0; i < count; i++) sorted.set(index.subarray(i * 3, i * 3 + 3), next[patchOf[i]]++ * 3);

  const full = [...sizes.keys()].filter((patch) => sizes[patch] > 0);
  const spans = Uint32Array.from(full.flatMap((patch) => [starts[patch] * 3, sizes[patch] * 3]));
  const boxes = new Int16Array(full.length * PATCH.box);
  full.forEach((patch, i) => {
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let at = starts[patch] * 3; at < (starts[patch] + sizes[patch]) * 3; at++) {
      for (let axis = 0; axis < 3; axis++) {
        const value = position[sorted[at] * 4 + axis];
        if (value < box[axis]) box[axis] = value;
        if (value > box[axis + 3]) box[axis + 3] = value;
      }
    }
    boxes.set(box, i * PATCH.box);
  });
  return { index: sorted, spans, boxes };
}
