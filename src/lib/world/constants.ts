/** The game's space: metres from the Patio de los Naranjos; x to the east, z to the south, y up. */

/** Metres above the sea of y = 0. */
export const BASE_HEIGHT = 80;
/** Metres above the sea of a stored height of 0 (heights are stored in centimetres). */
export const LOW_HEIGHT = 60;
export const TILE_SIZE = 500;
/** Distance between the heights of a tile's terrain, and how many there are on a side. */
export const TERRAIN_STEP = 5;
export const TERRAIN_SIDE = TILE_SIZE / TERRAIN_STEP + 1;
/** Metres per unit of the coordinates stored in a tile, and of the meshes made from them. */
export const UNIT = 0.05;

/** The game's y of a stored height. */
export const toY = (stored: number): number => stored / 100 + LOW_HEIGHT - BASE_HEIGHT;

export const tileKey = (col: number, row: number): string => `${col}_${row}`;
export const tileAt = (x: number, z: number): [col: number, row: number] => [
  Math.floor(x / TILE_SIZE),
  Math.floor(z / TILE_SIZE),
];

/** UTM coordinates (EPSG:25830) of the game's origin. */
export const ORIGIN = { x: 343_500, y: 4_193_750 } as const;
