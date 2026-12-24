/**
 * Where the windows, balconies and doors of a wall go. The buildings' shader draws them from the same rules
 * (it takes these very tables and `luck` is written twice, here and in GLSL), so that what is modelled near
 * the player fits what is only painted further away.
 */
import { UNIT } from "./constants";
import { Face, Style, Trait } from "./styles";
import { LOOK } from "./tile";

/** Width, height and sill of an opening, in metres. */
export type Hole = readonly [width: number, height: number, sill: number];

export interface Layout {
  /** The usual distance between windows. */
  bay: number;
  window: Hole;
  /** The glass door of a balcony. */
  balcony: Hole;
  /** How deep in the wall the panes are. */
  depth: number;
  /** Share of the windows upstairs with bars, if somebody has measured it. */
  barred?: number;
}

const COMMON: Layout = { bay: 3.2, window: [1.2, 1.35, 0.95], balcony: [1.2, 2.15, 0.1], depth: 0.16 };

/** By style, in the order of its numbers. */
export const LAYOUTS: readonly Layout[] = Array.from({ length: 13 }, (_, style): Layout => {
  switch (style) {
    case Style.Whitewashed:
      return { bay: 3, window: [1, 1.45, 0.95], balcony: [1.1, 2.15, 0.12], depth: 0.24 };
    case Style.Stone:
      return { bay: 6, window: [1.1, 2.4, 1.6], balcony: [1.1, 2.4, 1.6], depth: 0.4 };
    case Style.Plaster:
      return { bay: 2.7, window: [1.1, 1.75, 0.75], balcony: [1.15, 2.4, 0.1], depth: 0.26 };
    case Style.Brick:
      return { bay: 3.3, window: [1.5, 1.3, 0.95], balcony: [1.7, 2.1, 0.08], depth: 0.13 };
    case Style.Modern:
      return { bay: 3.4, window: [1.8, 1.35, 0.95], balcony: [1.9, 2.15, 0.08], depth: 0.14 };
    case Style.Industrial:
      return { bay: 5.5, window: [4.6, 0.95, 3], balcony: [4.6, 0.95, 3], depth: 0.08 };
    case Style.Villa:
      return { bay: 3.6, window: [1.45, 1.25, 1], balcony: [1.6, 2.1, 0.1], depth: 0.16 };
    case Style.Arcaded:
      return { bay: 4, window: [1.15, 2.1, 0.12], balcony: [1.15, 2.1, 0.12], depth: 0.25 };
    default:
      return COMMON;
  }
});

/** Where the measures of its usual window start in the look of a building, in units of 5 cm. */
export const LAYOUT = 16;

/** The windows of a building: those somebody measured in a photograph or, if nobody did, the usual of its style. */
export function layoutOf(style: number, looks: Uint8Array, owner: number): Layout {
  const usual = LAYOUTS[style];
  const at = owner * LOOK + LAYOUT;
  if (!looks[at]) return usual;
  const [bay, width, height, sill] = Array.from(looks.subarray(at, at + 4), (v) => v * UNIT);
  const balcony: Hole = [width, Math.max(height, 2.1), 0.1];
  return { ...usual, bay, window: [width, height, sill], balcony, barred: looks[at + 4] / 255 };
}

/** What there is in a bay. */
export const Bay = {
  None: 0,
  Window: 1,
  Balcony: 2,
  Terrace: 3,
  Door: 4,
  Shop: 5,
  /** Only in the walls that have been measured. */
  Garage: 6,
} as const;

/** Height of the parapet that hides a flat roof, inside the height of the wall. */
export const PARAPET = 0.95;

/** How many windows fit in a wall. */
export function bayCount({ bay }: Layout, length: number, face: number): number {
  if (face === Face.Blank || length < 1.9) return 0;
  return Math.max(Math.min(Math.floor((length - 0.3) / bay), 250), 1);
}

export interface Wall {
  /** Metres. */
  length: number;
  height: number;
  /** What is left of the height without the parapet. */
  body: number;
  floors: number;
  style: number;
  /** Tells walls apart: `wallSeed`. */
  seed: number;
  face: number;
  bays: number;
}

/** The seed of a wall: its volume's, its owner's and its length in units. */
export const wallSeed = (seed: number, owner: number, units: number): number =>
  (seed + owner * 256 + units * 7919) >>> 0;

/** A number from 0 to 1 that is always the same for a window of a wall. */
export function luck(seed: number, col: number, level: number, turn: number): number {
  let h =
    (Math.imul(seed, 374761393) +
      Math.imul(col, 668265263) +
      Math.imul(level, 2246822519) +
      Math.imul(turn, 3266489917)) >>>
    0;
  h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return (h & 0xffff) / 65535;
}

/** What opens in a bay of a floor. `door` and `shop` are what the data puts in that bay of the ground floor. */
export function bayKind(
  wall: Wall,
  traits: number,
  terraces: number,
  col: number,
  level: number,
  door: boolean,
  shop: boolean,
): number {
  if (!wall.bays || wall.height < 2.4) return Bay.None;
  if (level === 0) {
    if (door) return Bay.Door;
    if (shop) return Bay.Shop;
    const shops = wall.face === Face.Street && (traits & Trait.Shops) !== 0 && wall.length > 3.5;
    return shops ? Bay.Shop : Bay.Window;
  }
  if (wall.face !== Face.Street && wall.style !== Style.Brick && wall.style !== Style.Modern)
    return Bay.Window;
  if (terraces > 0 && wall.length > 5 && (col + (wall.seed % terraces)) % terraces === 0) return Bay.Terrace;
  if (wall.face !== Face.Street) return Bay.Window;
  if (wall.style === Style.Arcaded) return Bay.Balcony;
  return (traits & Trait.Balconies) !== 0 && luck(wall.seed, col, level, 1) < 0.72 ? Bay.Balcony : Bay.Window;
}

/** The opening of a bay: how it is centred doesn't change, only its size. `storey` is the height of a floor. */
export function holeOf(kind: number, style: number, layout: Layout, storey: number, cell: number): Hole {
  const { window, balcony } = layout;
  const roof = storey - 0.3;
  const wide = cell - 0.4;
  if (kind === Bay.Terrace) return [cell - 0.36, storey - 0.42, 0.1];
  if (kind === Bay.Shop) return [cell - 0.5, Math.min(storey - 0.85, 2.75), 0.06];
  if (kind === Bay.Door) {
    const tall = Math.min(storey - 0.45, 2.65);
    return [Math.min(style === Style.Brick || style === Style.Modern ? 2 : 1.5, wide), tall, 0.02];
  }
  const [width, height, sill] = kind === Bay.Balcony ? balcony : window;
  const low = Math.min(sill, Math.max(storey - height - 0.35, 0.1));
  return [Math.min(width, wide), Math.min(height, roof - low), low];
}

export const units = (metres: number): number => Math.round(metres / UNIT);
