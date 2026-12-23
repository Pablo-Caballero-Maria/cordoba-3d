/**
 * What is solid: the ground, the buildings of the loaded tiles, the decks of the bridges and the pieces of
 * the handmade monuments. Everything is a vertical prism, which is enough to walk, drive and fly around.
 */
import { insideRing, nearestOnSegment } from "@/lib/world/geometry";
import { TERRAIN_STEP, TILE_SIZE, UNIT, tileKey } from "@/lib/world/constants";
import { CELL, CELLS } from "@/lib/world/build-tile";
import { sampleTerrain } from "@/lib/world/tile";
import type { TileView, World } from "./world";

/** The highest step someone climbs without jumping. */
export const STEP = 0.55;

/** A block of a monument: a turned box, or a column when it has a radius. */
export interface Block {
  x: number;
  z: number;
  bottom: number;
  top: number;
  radius?: number;
  halfWidth?: number;
  halfDepth?: number;
  /** Direction of its width: radians from the x axis towards z. */
  angle?: number;
}

/** A floor over the ground: a bridge, a platform, a ramp. Its height comes from its axis. */
export interface Deck {
  /** x, y, z of each point of the axis. */
  axis: number[];
  width: number;
  /** Pairs x, z of its edge, when it isn't as wide everywhere. */
  outline?: number[];
}

export interface Hit {
  x: number;
  y: number;
  z: number;
  view?: TileView;
  volume?: number;
}

interface Point {
  x: number;
  z: number;
}

const GRID = 20;
const gridKey = (x: number, z: number): number =>
  (Math.floor(x / GRID) + 2000) * 4000 + Math.floor(z / GRID) + 2000;

/** A way through a wall that the data doesn't know of: inside this turned box the buildings don't stop anyone. */
export interface Opening {
  x: number;
  z: number;
  halfWidth: number;
  halfDepth: number;
  angle: number;
  /** The height of its threshold, and where its round arch starts. */
  bottom: number;
  spring: number;
}

export class Collision {
  private readonly openings: Opening[] = [];
  private readonly blocks = new Map<number, Block[]>();
  private readonly decks = new Map<number, Deck[]>();

  constructor(private readonly world: World) {}

  addBlock(block: Block): void {
    const reach = block.radius ?? Math.hypot(block.halfWidth ?? 0, block.halfDepth ?? 0);
    spread(this.blocks, block, block.x - reach, block.z - reach, block.x + reach, block.z + reach);
  }

  /** Lets people through a wall. `reach` goes further than the wall, so that its corners don't push. */
  addOpening(opening: Opening, reach = 0.6): void {
    this.openings.push({
      ...opening,
      halfDepth: opening.halfDepth + reach,
      halfWidth: opening.halfWidth - 0.15,
    });
  }

  /** Where one can see and walk through a wall. */
  get doorways(): readonly Opening[] {
    return this.openings;
  }

  private isOpen(x: number, z: number): boolean {
    return this.openings.some((opening) => insideBlock({ ...opening, top: opening.spring }, x, z));
  }

  /** Whether there is something solid over a point. */
  covered(x: number, y: number, z: number): boolean {
    for (let up = 1; up < 26; up += 1.5) if (this.blocked(x, y + up, z)) return true;
    return false;
  }

  addDeck(deck: Deck): void {
    let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < deck.axis.length; i += 3) {
      x0 = Math.min(x0, deck.axis[i]);
      x1 = Math.max(x1, deck.axis[i]);
      z0 = Math.min(z0, deck.axis[i + 2]);
      z1 = Math.max(z1, deck.axis[i + 2]);
    }
    const half = deck.width / 2 + (deck.outline ? 25 : 0);
    spread(this.decks, deck, x0 - half, z0 - half, x1 + half, z1 + half);
  }

  terrainAt(x: number, z: number): number {
    const view = this.viewAt(x, z);
    if (!view) return this.world.hillAt(x, z);
    return sampleTerrain(view.data.heights, x - view.col * TILE_SIZE, z - view.row * TILE_SIZE);
  }

  /** The level of the river at a point, or -Infinity on dry land. */
  waterAt(x: number, z: number): number {
    const view = this.viewAt(x, z);
    const levels = view?.data.waterLevels;
    if (!view || !levels) return -Infinity;
    const col = Math.floor((x - view.col * TILE_SIZE) / TERRAIN_STEP);
    const row = Math.floor((z - view.row * TILE_SIZE) / TERRAIN_STEP);
    return levels[
      Math.min(row, TILE_SIZE / TERRAIN_STEP - 1) * (TILE_SIZE / TERRAIN_STEP) +
        Math.min(col, TILE_SIZE / TERRAIN_STEP - 1)
    ];
  }

  /** The highest floor under (or just over) the feet of someone at a height. */
  floorAt(x: number, z: number, feet: number): number {
    const limit = feet + STEP;
    // People float in the river up to their chest.
    let floor = Math.max(this.terrainAt(x, z), this.waterAt(x, z) - 1.25);
    for (const deck of this.decks.get(gridKey(x, z)) ?? []) {
      const y = deckHeight(deck, x, z);
      if (y !== null && y <= limit && y > floor) floor = y;
    }
    for (const block of this.blocks.get(gridKey(x, z)) ?? []) {
      if (block.top <= limit && block.top > floor && insideBlock(block, x, z)) floor = block.top;
    }
    const view = this.viewAt(x, z);
    if (view) {
      const { top } = view.data.footprints;
      this.volumesAt(view, x, z, (volume) => {
        if (top[volume] <= limit && top[volume] > floor) floor = top[volume];
      });
    }
    return floor;
  }

  /** Moves a circle out of whatever stands between two heights. Returns whether it touched something. */
  push(point: Point, radius: number, feet: number, head: number): boolean {
    let touched = false;
    for (let round = 0; round < 3; round++) {
      let moved = false;
      for (const block of this.blocks.get(gridKey(point.x, point.z)) ?? []) {
        if (block.bottom < head && block.top > feet + STEP && pushFromBlock(block, point, radius))
          moved = true;
      }
      if (!this.isOpen(point.x, point.z) && this.pushFromBuildings(point, radius, feet, head)) moved = true;
      if (!moved) break;
      touched = true;
    }
    return touched;
  }

  /** Whether a point is inside something solid. */
  blocked(x: number, y: number, z: number): boolean {
    if (y < this.terrainAt(x, z)) return true;
    for (const block of this.blocks.get(gridKey(x, z)) ?? []) {
      if (block.bottom < y && block.top > y && insideBlock(block, x, z)) return true;
    }
    const view = this.viewAt(x, z);
    return !!view && this.volumeAt(view, x, y, z) >= 0 && !this.isOpen(x, z);
  }

  /** The first thing a ray meets. The direction must have length 1. */
  cast(
    from: { x: number; y: number; z: number },
    to: { x: number; y: number; z: number },
    reach: number,
  ): Hit | null {
    let along = 0;
    while (along < reach) {
      const x = from.x + to.x * along;
      const y = from.y + to.y * along;
      const z = from.z + to.z * along;
      const ground = this.terrainAt(x, z);
      if (y <= ground) return { x, y: ground, z };
      const view = this.viewAt(x, z);
      if (view) {
        const volume = this.volumeAt(view, x, y, z);
        if (volume >= 0) return { x, y, z, view, volume };
      }
      // Long strides high over the roofs, short ones among the buildings.
      along += Math.max(0.35, Math.min((y - ground - 60) * 0.5, 40), along * 0.0012);
    }
    return null;
  }

  private viewAt(x: number, z: number): TileView | undefined {
    return this.world.tiles.get(tileKey(Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE)));
  }

  private volumesAt(view: TileView, x: number, z: number, visit: (volume: number) => void): void {
    const prints = view.data.footprints;
    const px = x - view.col * TILE_SIZE;
    const pz = z - view.row * TILE_SIZE;
    const cell =
      Math.min(Math.floor(pz / CELL), CELLS - 1) * CELLS + Math.min(Math.floor(px / CELL), CELLS - 1);
    for (let i = prints.cellStart[cell]; i < prints.cellStart[cell + 1]; i++) {
      const volume = prints.cellVolume[i];
      if (insideVolume(view, volume, px / UNIT, pz / UNIT)) visit(volume);
    }
  }

  private volumeAt(view: TileView, x: number, y: number, z: number): number {
    const { bottom, top } = view.data.footprints;
    let found = -1;
    this.volumesAt(view, x, z, (volume) => {
      if (y > bottom[volume] && y < top[volume]) found = volume;
    });
    return found;
  }

  private pushFromBuildings(point: Point, radius: number, feet: number, head: number): boolean {
    let moved = false;
    const [col0, col1] = [
      Math.floor((point.x - radius) / TILE_SIZE),
      Math.floor((point.x + radius) / TILE_SIZE),
    ];
    const [row0, row1] = [
      Math.floor((point.z - radius) / TILE_SIZE),
      Math.floor((point.z + radius) / TILE_SIZE),
    ];
    for (let col = col0; col <= col1; col++) {
      for (let row = row0; row <= row1; row++) {
        const view = this.world.tiles.get(tileKey(col, row));
        if (view && pushFromTile(view, point, radius, feet, head)) moved = true;
      }
    }
    return moved;
  }
}

function spread<T>(map: Map<number, T[]>, item: T, x0: number, z0: number, x1: number, z1: number): void {
  // One more square on each side, so that looking at the square of a point is enough.
  for (let x = Math.floor(x0 / GRID) - 1; x <= Math.floor(x1 / GRID) + 1; x++) {
    for (let z = Math.floor(z0 / GRID) - 1; z <= Math.floor(z1 / GRID) + 1; z++) {
      const key = (x + 2000) * 4000 + z + 2000;
      const list = map.get(key);
      if (list) list.push(item);
      else map.set(key, [item]);
    }
  }
}

/** The height of a deck at a point, or null outside it. */
export function deckHeight(deck: Deck, x: number, z: number): number | null {
  const { axis, outline } = deck;
  if (outline && !insideRing(x, z, outline, 0, outline.length / 2)) return null;
  let best = outline ? Infinity : (deck.width / 2) ** 2;
  let height: number | null = null;
  for (let i = 0; i + 5 < axis.length; i += 3) {
    const { squared, share } = nearestOnSegment(x, z, axis[i], axis[i + 2], axis[i + 3], axis[i + 5]);
    if (squared <= best) {
      best = squared;
      height = axis[i + 1] + (axis[i + 4] - axis[i + 1]) * share;
    }
  }
  return height;
}

/** A point in the axes of a box. */
function intoBlock(block: Block, x: number, z: number): [u: number, v: number] {
  const [cos, sin] = [Math.cos(block.angle ?? 0), Math.sin(block.angle ?? 0)];
  const [dx, dz] = [x - block.x, z - block.z];
  return [dx * cos + dz * sin, -dx * sin + dz * cos];
}

function insideBlock(block: Block, x: number, z: number): boolean {
  if (block.radius !== undefined) return Math.hypot(x - block.x, z - block.z) < block.radius;
  const [u, v] = intoBlock(block, x, z);
  return Math.abs(u) < (block.halfWidth ?? 0) && Math.abs(v) < (block.halfDepth ?? 0);
}

function pushFromBlock(block: Block, point: Point, radius: number): boolean {
  if (block.radius !== undefined) {
    const [dx, dz] = [point.x - block.x, point.z - block.z];
    const distance = Math.hypot(dx, dz);
    const needed = block.radius + radius;
    if (distance >= needed) return false;
    const scale = distance > 1e-4 ? needed / distance : 0;
    point.x = block.x + (scale ? dx * scale : needed);
    point.z = block.z + dz * scale;
    return true;
  }
  const [u, v] = intoBlock(block, point.x, point.z);
  const [halfU, halfV] = [(block.halfWidth ?? 0) + radius, (block.halfDepth ?? 0) + radius];
  if (Math.abs(u) >= halfU || Math.abs(v) >= halfV) return false;
  let [nu, nv] = [u, v];
  if (halfU - Math.abs(u) < halfV - Math.abs(v)) nu = Math.sign(u || 1) * halfU;
  else nv = Math.sign(v || 1) * halfV;
  const [cos, sin] = [Math.cos(block.angle ?? 0), Math.sin(block.angle ?? 0)];
  point.x = block.x + nu * cos - nv * sin;
  point.z = block.z + nu * sin + nv * cos;
  return true;
}

/** Whether a point (in the tile's units) is inside a volume: in its outer ring and not in a patio. */
function insideVolume(view: TileView, volume: number, px: number, pz: number): boolean {
  const { volumeRing, ringStart, plan } = view.data.footprints;
  const outer = volumeRing[volume];
  if (!insideRing(px, pz, plan, ringStart[outer], ringStart[outer + 1])) return false;
  for (let ring = outer + 1; ring < volumeRing[volume + 1]; ring++) {
    if (insideRing(px, pz, plan, ringStart[ring], ringStart[ring + 1])) return false;
  }
  return true;
}

function pushFromTile(view: TileView, point: Point, radius: number, feet: number, head: number): boolean {
  const prints = view.data.footprints;
  const [ox, oz] = [view.col * TILE_SIZE, view.row * TILE_SIZE];
  const cell = (v: number) => Math.min(Math.max(Math.floor(v / CELL), 0), CELLS - 1);
  const [col0, col1] = [cell(point.x - ox - radius), cell(point.x - ox + radius)];
  const [row0, row1] = [cell(point.z - oz - radius), cell(point.z - oz + radius)];
  const seen = new Set<number>();
  let moved = false;
  for (let row = row0; row <= row1; row++) {
    for (let col = col0; col <= col1; col++) {
      const at = row * CELLS + col;
      for (let i = prints.cellStart[at]; i < prints.cellStart[at + 1]; i++) {
        const volume = prints.cellVolume[i];
        if (seen.has(volume) || prints.bottom[volume] >= head || prints.top[volume] <= feet + STEP) continue;
        seen.add(volume);
        if (pushFromVolume(view, volume, point, radius, ox, oz)) moved = true;
      }
    }
  }
  return moved;
}

function pushFromVolume(
  view: TileView,
  volume: number,
  point: Point,
  radius: number,
  ox: number,
  oz: number,
): boolean {
  const { volumeRing, ringStart, plan } = view.data.footprints;
  const [px, pz] = [(point.x - ox) / UNIT, (point.z - oz) / UNIT];
  let best = Infinity;
  let [nx, nz] = [0, 0];
  for (let ring = volumeRing[volume]; ring < volumeRing[volume + 1]; ring++) {
    const [first, end] = [ringStart[ring], ringStart[ring + 1]];
    for (let i = first; i < end; i++) {
      const j = i + 1 < end ? i + 1 : first;
      const [ax, az, bx, bz] = [plan[i * 2], plan[i * 2 + 1], plan[j * 2], plan[j * 2 + 1]];
      const { squared, share } = nearestOnSegment(px, pz, ax, az, bx, bz);
      if (squared < best) {
        best = squared;
        nx = ax + (bx - ax) * share;
        nz = az + (bz - az) * share;
      }
    }
  }
  const distance = Math.sqrt(best) * UNIT;
  const inside = insideVolume(view, volume, px, pz);
  if (!inside && distance >= radius) return false;
  // Out through the nearest wall.
  const length = Math.max(Math.hypot(px - nx, pz - nz), 1e-3);
  const sign = inside ? -1 : 1;
  const reach = (radius + 0.005) / UNIT;
  point.x = ox + (nx + ((px - nx) / length) * sign * reach) * UNIT;
  point.z = oz + (nz + ((pz - nz) / length) * sign * reach) * UNIT;
  return true;
}
