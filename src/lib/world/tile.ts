/** A tile of the city as the pipeline stores it: typed names for the arrays of its file. */
import type { Unpacked } from "./format";
import { TERRAIN_SIDE, TERRAIN_STEP, TILE_SIZE, toY } from "./constants";

/** What a click on a building tells: cadastral reference, use, year, homes, floors and name. */
export type Owner = [ref: string, use: string, year: number, homes: number, floors: number, name: string];

export interface TileMeta {
  owners: Owner[];
  names: string[];
  signs?: string[];
}

/**
 * Bytes per building in `ownerLook`: wall, material, trim, plinth, door, terraces, metal, traits and, if someone has
 * measured it, its usual window (`layoutOf` in openings.ts).
 */
export const LOOK = 24;

/** Bytes per volume in `volumeHead`: floors, style, cover, seed, rings and whether it floats. */
export const HEAD = 6;

export interface TileArrays {
  terrain: Uint16Array;
  volumeOwner: Uint16Array;
  volumeBase: Uint16Array;
  volumeTop: Uint16Array;
  volumeGround: Uint16Array;
  volumeHead: Uint8Array;
  volumeTint: Uint8Array;
  ringLength: Uint16Array;
  ringPlan: Int16Array;
  wallHidden: Uint8Array;
  /** What each wall looks at (Face). */
  wallFace: Uint8Array;
  ownerLook: Uint8Array;
  /** Portals: the first corner of their wall in `ringPlan`, units along it, number and street. */
  doorCorner: Uint32Array;
  doorAt: Uint16Array;
  doorNumber: Uint16Array;
  doorStreet: Uint16Array;
  signCorner: Uint32Array;
  signAt: Uint16Array;
  signTrade: Uint8Array;
  /** What the photographs show of some walls (./measures.ts): the first corner of each one, how many openings (plus
   *  one, or 0 if nobody knows) and things that hang from it, and the records with all of them. */
  measureCorner: Uint32Array;
  measureCount: Uint16Array;
  measures: Uint8Array;
  roofCount: Uint16Array;
  roofPlan: Int16Array;
  roofHeight: Uint16Array;
  roofFace: Uint16Array;
  areaHead: Uint8Array;
  areaRing: Uint16Array;
  areaPlan: Int16Array;
  /** Per street: way, width in fifths of a metre, lanes and flags (1 one way, 2 cobbled, 4 bridge, and
   *  from the fourth bit on, the paving). */
  streetHead: Uint8Array;
  streetName: Uint16Array;
  streetLength: Uint16Array;
  streetPlan: Int16Array;
  fenceHead: Uint8Array;
  fenceLength: Uint16Array;
  fencePlan: Int16Array;
  waterRing: Uint16Array;
  waterPlan: Int16Array;
  waterLevel: Uint16Array;
  treePlan: Int16Array;
  treeHeight: Uint8Array;
  treeSpecies: Uint8Array;
  /** Width of the crown in fifths of a metre; 0 if nobody has measured it. */
  treeWidth: Uint8Array;
  /** Red, green and blue of its crown in the aerial photo; black if it does not show it. */
  treeColour: Uint8Array;
  propPlan: Int16Array;
  /** Per prop: kind, angle in 256ths of a turn and variant. */
  propHead: Uint8Array;
}

const EMPTY: TileArrays = {
  terrain: new Uint16Array(0),
  volumeOwner: new Uint16Array(0),
  volumeBase: new Uint16Array(0),
  volumeTop: new Uint16Array(0),
  volumeGround: new Uint16Array(0),
  volumeHead: new Uint8Array(0),
  volumeTint: new Uint8Array(0),
  ringLength: new Uint16Array(0),
  ringPlan: new Int16Array(0),
  wallHidden: new Uint8Array(0),
  wallFace: new Uint8Array(0),
  ownerLook: new Uint8Array(0),
  doorCorner: new Uint32Array(0),
  doorAt: new Uint16Array(0),
  doorNumber: new Uint16Array(0),
  doorStreet: new Uint16Array(0),
  signCorner: new Uint32Array(0),
  signAt: new Uint16Array(0),
  signTrade: new Uint8Array(0),
  measureCorner: new Uint32Array(0),
  measureCount: new Uint16Array(0),
  measures: new Uint8Array(0),
  roofCount: new Uint16Array(0),
  roofPlan: new Int16Array(0),
  roofHeight: new Uint16Array(0),
  roofFace: new Uint16Array(0),
  areaHead: new Uint8Array(0),
  areaRing: new Uint16Array(0),
  areaPlan: new Int16Array(0),
  streetHead: new Uint8Array(0),
  streetName: new Uint16Array(0),
  streetLength: new Uint16Array(0),
  streetPlan: new Int16Array(0),
  fenceHead: new Uint8Array(0),
  fenceLength: new Uint16Array(0),
  fencePlan: new Int16Array(0),
  waterRing: new Uint16Array(0),
  waterPlan: new Int16Array(0),
  waterLevel: new Uint16Array(0),
  treePlan: new Int16Array(0),
  treeHeight: new Uint8Array(0),
  treeSpecies: new Uint8Array(0),
  treeWidth: new Uint8Array(0),
  treeColour: new Uint8Array(0),
  propPlan: new Int16Array(0),
  propHead: new Uint8Array(0),
};

export interface Tile extends TileArrays {
  col: number;
  row: number;
  meta: TileMeta;
}

export function toTile(col: number, row: number, file: Unpacked<TileMeta>): Tile {
  // The pipeline leaves out the arrays of what a tile doesn't have (no buildings in the hills).
  const arrays = { ...EMPTY, ...(file.arrays as unknown as Partial<TileArrays>) };
  return { ...arrays, col, row, meta: file.meta };
}

/** The game's height of every point of a tile's terrain. */
export function terrainHeights(stored: Uint16Array): Float32Array {
  return Float32Array.from(stored, toY);
}

/** The ground at a point of a tile (metres from its corner), on the same triangles that are drawn. */
export function sampleTerrain(heights: Float32Array, x: number, z: number): number {
  const last = TERRAIN_SIDE - 2;
  const gx = Math.min(Math.max(x / TERRAIN_STEP, 0), TILE_SIZE / TERRAIN_STEP);
  const gz = Math.min(Math.max(z / TERRAIN_STEP, 0), TILE_SIZE / TERRAIN_STEP);
  const col = Math.min(Math.floor(gx), last);
  const row = Math.min(Math.floor(gz), last);
  const fx = gx - col;
  const fz = gz - row;
  const at = row * TERRAIN_SIDE + col;
  const nw = heights[at];
  const ne = heights[at + 1];
  const sw = heights[at + TERRAIN_SIDE];
  const se = heights[at + TERRAIN_SIDE + 1];
  // Each square is cut from its north-east corner to its south-west one.
  return fx + fz <= 1
    ? nw + (ne - nw) * fx + (sw - nw) * fz
    : se + (sw - se) * (1 - fx) + (ne - se) * (1 - fz);
}
