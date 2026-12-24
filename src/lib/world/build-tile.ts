/** Turns a stored tile into what the engine draws and collides with. Runs in a worker. */
import earcut from "earcut";

import { TERRAIN_SIDE, TERRAIN_STEP, UNIT, toY } from "./constants";
import { bendsOf } from "./bends";
import { FrontBuilder, type FrontArrays, type FrontWall } from "./fronts";
import { insideRing } from "./geometry";
import { MeshBuilder, hasParapet, metres, type Look, type MeshArrays, type Tint } from "./mesh";
import { PARAPET } from "./openings";
import { rooftops } from "./rooftops";
import { Barrier, Style } from "./styles";
import { HEAD, sampleTerrain, terrainHeights, type Tile } from "./tile";
import { wallsOf } from "./walls";

/** The footprints of a tile with an index of 10 m squares, to know what is at a point. */
export interface Footprints {
  /** Where each volume's rings start in `ring`, and one more. */
  volumeRing: Uint32Array;
  ringStart: Uint32Array;
  plan: Int16Array;
  bottom: Float32Array;
  top: Float32Array;
  owner: Uint16Array;
  cellStart: Uint32Array;
  cellVolume: Uint32Array;
}

export interface WaterArrays {
  position: Float32Array;
  index: Uint32Array;
}

export interface BuiltTile {
  heights: Float32Array;
  /** Level of the river in each 5 m square, or -Infinity on dry land; null in a tile without water. */
  waterLevels: Float32Array | null;
  normals: Int8Array;
  solid: MeshArrays | null;
  water: WaterArrays | null;
  footprints: Footprints;
  /** What can hide something behind it (WALL numbers each). */
  walls: Float32Array;
  fronts: FrontArrays;
  /** How every building looks (LOOK bytes each). */
  looks: Uint8Array;
  /** What the photographs show of the walls, for the shader (./measures.ts). */
  measures: Uint8Array;
  /** What is on the roofs (ROOFTOP numbers each). */
  rooftops: Float32Array;
}

export const CELL = 10;
export const CELLS = 50;

/** Vertices of a roof or a wall in the mesh's units. */
const unitsY = (y: number): number => Math.round(metres(y));

function addBuildings(tile: Tile, mesh: MeshBuilder, fronts: FrontBuilder): void {
  let ring = 0;
  let corner = 0;
  let roofPoint = 0;
  let roofFace = 0;
  const count = tile.volumeOwner.length;
  for (let volume = 0; volume < count; volume++) {
    const [floors, style, cover, seed, rings, floating] = tile.volumeHead.subarray(
      volume * HEAD,
      volume * HEAD + HEAD,
    );
    const base = toY(tile.volumeBase[volume]);
    const top = toY(tile.volumeTop[volume]);
    const ground = unitsY(toY(tile.volumeGround[volume]));
    const extraPoints = tile.roofCount[volume * 2];
    const faces = tile.roofCount[volume * 2 + 1];
    const look: Look = [style, seed, floors];
    const tint: Tint = [
      tile.volumeTint[volume * 3],
      tile.volumeTint[volume * 3 + 1],
      tile.volumeTint[volume * 3 + 2],
      cover,
    ];
    const owner = tile.volumeOwner[volume];
    mesh.owner = owner;
    const firstCorner = corner;
    const holes: number[] = [];
    for (let r = 0; r < rings; r++) {
      const length = tile.ringLength[ring++];
      if (r > 0) holes.push(corner - firstCorner);
      const wallAt = (i: number): FrontWall => {
        const covered = tile.wallHidden[corner + i];
        const a = (corner + i) * 2;
        const b = (corner + ((i + 1) % length)) * 2;
        const parapet = faces === 0 && !floating && hasParapet(style) && top - base > 3.2 ? PARAPET : 0;
        const ends = [
          tile.ringPlan[a],
          tile.ringPlan[a + 1],
          tile.ringPlan[b],
          tile.ringPlan[b + 1],
        ] as const;
        const levels = [unitsY(base + covered * 0.25), unitsY(top + parapet), ground] as const;
        const face = tile.wallFace[corner + i] ?? 0;
        return { corner: corner + i, ends, levels, look, cover, owner, face };
      };
      const draw = (edges: readonly number[]): void => {
        const walls = edges.map(wallAt);
        const [{ corner: first, ends: along, levels: heights, face }] = walls;
        const paint = fronts.paintOf(first);
        const strips = walls.length === 1 ? fronts.addMeasured(walls[0]) : null;
        if (strips) {
          mesh.measuredWall(along, heights, look, tint, face, strips, paint);
          return;
        }
        fronts.addBend(walls).forEach(({ before, whole, pieces }, k) => {
          const { ends, levels } = walls[k];
          for (const { grid, from, to } of pieces)
            mesh.wall(ends, levels, look, tint, grid, from, to, before, whole, paint);
        });
      };
      const bends = bendsOf({
        plan: tile.ringPlan,
        first: corner,
        count: length,
        hidden: tile.wallHidden,
        face: tile.wallFace,
      });
      const curved = new Set(bends.flat());
      for (const bend of bends) draw(bend);
      for (let i = 0; i < length; i++) {
        if (tile.wallHidden[corner + i] !== 255 && !curved.has(i)) draw([i]);
      }
      corner += length;
    }
    const plan = tile.ringPlan.subarray(firstCorner * 2, corner * 2);
    if (faces === 0) {
      const triangles = earcut(plan, holes);
      mesh.flat(plan, triangles, unitsY(top), look, tint);
      // Whoever walks under it sees its other side.
      if (floating) mesh.flat(plan, triangles, unitsY(base), look, tint, -1);
      continue;
    }
    const kept = corner - firstCorner;
    const point = (i: number): [number, number, number] =>
      i < kept
        ? [plan[i * 2], unitsY(top), plan[i * 2 + 1]]
        : [
            tile.roofPlan[(roofPoint + i - kept) * 2],
            unitsY(top + tile.roofHeight[roofPoint + i - kept] / 100),
            tile.roofPlan[(roofPoint + i - kept) * 2 + 1],
          ];
    for (let f = 0; f < faces; f++) {
      const at = (roofFace + f) * 3;
      mesh.triangle(
        point(tile.roofFace[at]),
        point(tile.roofFace[at + 1]),
        point(tile.roofFace[at + 2]),
        look,
        tint,
      );
    }
    roofPoint += extraPoints;
    roofFace += faces;
  }
}

const THICKNESS: Record<number, number> = {
  [Barrier.Wall]: 0.3,
  [Barrier.CityWall]: 1.8,
  [Barrier.Hedge]: 0.8,
  [Barrier.Fence]: 0.06,
  [Barrier.Retaining]: 0.4,
};
const FENCE_STYLE: Record<number, number> = {
  [Barrier.Wall]: Style.Plain,
  [Barrier.CityWall]: Style.Ashlar,
  [Barrier.Hedge]: Style.Hedge,
  [Barrier.Fence]: Style.Fence,
  [Barrier.Retaining]: Style.Ashlar,
};

/** The pointed blocks on top of a city wall, every 1.5 m on both edges. */
function addMerlons(
  mesh: MeshBuilder,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  topA: number,
  topB: number,
): void {
  const length = Math.hypot(bx - ax, bz - az);
  const count = Math.floor(length / 1.5);
  const dx = (bx - ax) / length;
  const dz = (bz - az) / length;
  const look: Look = [Style.Ashlar, 7, 1];
  for (let i = 0; i < count; i++) {
    const along = ((i + 0.5) / count) * length;
    const y = topA + ((topB - topA) * along) / length;
    for (const side of [-0.7, 0.7]) {
      const x = ax + dx * along - dz * side;
      const z = az + dz * along + dx * side;
      mesh.slab(
        [metres(x - dx * 0.38), unitsY(y - 0.1), metres(z - dz * 0.38)],
        [metres(x + dx * 0.38), unitsY(y - 0.1), metres(z + dz * 0.38)],
        metres(0.36),
        unitsY(y + 0.95),
        unitsY(y + 0.95),
        look,
      );
    }
  }
}

function addFences(tile: Tile, heights: Float32Array, mesh: MeshBuilder): void {
  let point = 0;
  for (let fence = 0; fence < tile.fenceLength.length; fence++) {
    const kind = tile.fenceHead[fence * 2];
    const height = tile.fenceHead[fence * 2 + 1] / 10;
    const length = tile.fenceLength[fence];
    const look: Look = [FENCE_STYLE[kind] ?? Style.Plain, (fence * 37) & 255, 1];
    for (let i = 0; i + 1 < length; i++) {
      const at = (point + i) * 2;
      const [ax, az, bx, bz] = Array.from(tile.fencePlan.subarray(at, at + 4), (v) => v * UNIT);
      const span = Math.hypot(bx - ax, bz - az);
      // Short steps, so that it follows the ground.
      const steps = Math.max(1, Math.ceil(span / 8));
      for (let s = 0; s < steps; s++) {
        const [px, pz] = [ax + ((bx - ax) * s) / steps, az + ((bz - az) * s) / steps];
        const [qx, qz] = [ax + ((bx - ax) * (s + 1)) / steps, az + ((bz - az) * (s + 1)) / steps];
        const yp = sampleTerrain(heights, px, pz);
        const yq = sampleTerrain(heights, qx, qz);
        mesh.slab(
          [metres(px), unitsY(yp - 0.3), metres(pz)],
          [metres(qx), unitsY(yq - 0.3), metres(qz)],
          metres(THICKNESS[kind] ?? 0.3),
          unitsY(yp + height),
          unitsY(yq + height),
          look,
        );
        if (kind === Barrier.CityWall && span > 3) addMerlons(mesh, px, pz, qx, qz, yp + height, yq + height);
      }
    }
    point += length;
  }
}

function buildWater(tile: Tile): WaterArrays | null {
  if (!tile.waterRing.length) return null;
  const count = tile.waterLevel.length;
  const position = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    position[i * 3] = tile.waterPlan[i * 2] * UNIT;
    position[i * 3 + 1] = toY(tile.waterLevel[i]);
    position[i * 3 + 2] = tile.waterPlan[i * 2 + 1] * UNIT;
  }
  const index: number[] = [];
  let first = 0;
  for (const length of tile.waterRing) {
    for (const i of earcut(tile.waterPlan.subarray(first * 2, (first + length) * 2))) index.push(first + i);
    first += length;
  }
  return { position, index: Uint32Array.from(index) };
}

const SQUARES = TERRAIN_SIDE - 1;

function waterLevels(water: WaterArrays | null): Float32Array | null {
  if (!water) return null;
  const levels = new Float32Array(SQUARES * SQUARES).fill(-Infinity);
  const { position, index } = water;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
    const ring = [a, b, c].flatMap((at) => [position[at], position[at + 2]]);
    const xs = [ring[0], ring[2], ring[4]];
    const zs = [ring[1], ring[3], ring[5]];
    const square = (v: number) => Math.min(Math.max(Math.floor(v / TERRAIN_STEP), 0), SQUARES - 1);
    for (let row = square(Math.min(...zs)); row <= square(Math.max(...zs)); row++) {
      for (let col = square(Math.min(...xs)); col <= square(Math.max(...xs)); col++) {
        const [x, z] = [(col + 0.5) * TERRAIN_STEP, (row + 0.5) * TERRAIN_STEP];
        if (insideRing(x, z, ring, 0, 3))
          levels[row * SQUARES + col] = (position[a + 1] + position[b + 1] + position[c + 1]) / 3;
      }
    }
  }
  return levels;
}

/** Smooth normals of the terrain, from the slope between the neighbours of each point. */
export function terrainNormals(heights: Float32Array): Int8Array {
  const normals = new Int8Array(heights.length * 4);
  const last = TERRAIN_SIDE - 1;
  for (let row = 0; row <= last; row++) {
    for (let col = 0; col <= last; col++) {
      const at = row * TERRAIN_SIDE + col;
      const [west, east] = [Math.max(col - 1, 0), Math.min(col + 1, last)];
      const [north, south] = [Math.max(row - 1, 0), Math.min(row + 1, last)];
      const slopeX = (heights[at - col + east] - heights[at - col + west]) / ((east - west) * TERRAIN_STEP);
      const slopeZ =
        (heights[south * TERRAIN_SIDE + col] - heights[north * TERRAIN_SIDE + col]) /
        ((south - north) * TERRAIN_STEP);
      const scale = 127 / Math.hypot(slopeX, 1, slopeZ);
      normals[at * 4] = Math.round(-slopeX * scale);
      normals[at * 4 + 1] = Math.round(scale);
      normals[at * 4 + 2] = Math.round(-slopeZ * scale);
    }
  }
  return normals;
}

/** The highest point of a pitched roof is not a wall: half of its rise is a fair top to stand on. */
export function buildFootprints(tile: Tile): Footprints {
  const volumes = tile.volumeOwner.length;
  const volumeRing = new Uint32Array(volumes + 1);
  const ringStart = new Uint32Array(tile.ringLength.length + 1);
  tile.ringLength.forEach((length, i) => (ringStart[i + 1] = ringStart[i] + length));
  const bottom = new Float32Array(volumes);
  const top = new Float32Array(volumes);
  const cells: number[][] = Array.from({ length: CELLS * CELLS }, () => []);
  for (let volume = 0; volume < volumes; volume++) {
    const rings = tile.volumeHead[volume * HEAD + 4];
    volumeRing[volume + 1] = volumeRing[volume] + rings;
    bottom[volume] = toY(tile.volumeBase[volume]);
    top[volume] = toY(tile.volumeTop[volume]);
    let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
    const outer = volumeRing[volume];
    for (let i = ringStart[outer]; i < ringStart[outer + 1]; i++) {
      x0 = Math.min(x0, tile.ringPlan[i * 2]);
      x1 = Math.max(x1, tile.ringPlan[i * 2]);
      z0 = Math.min(z0, tile.ringPlan[i * 2 + 1]);
      z1 = Math.max(z1, tile.ringPlan[i * 2 + 1]);
    }
    const cell = (v: number) => Math.min(Math.max(Math.floor((v * UNIT) / CELL), 0), CELLS - 1);
    for (let row = cell(z0); row <= cell(z1); row++) {
      for (let col = cell(x0); col <= cell(x1); col++) cells[row * CELLS + col].push(volume);
    }
  }
  const cellStart = new Uint32Array(cells.length + 1);
  cells.forEach((list, i) => (cellStart[i + 1] = cellStart[i] + list.length));
  return {
    volumeRing,
    ringStart,
    plan: tile.ringPlan.slice(),
    bottom,
    top,
    owner: tile.volumeOwner.slice(),
    cellStart,
    cellVolume: Uint32Array.from(cells.flat()),
  };
}

export function buildTile(tile: Tile): BuiltTile {
  const heights = terrainHeights(tile.terrain);
  const mesh = new MeshBuilder();
  const fronts = new FrontBuilder(tile);
  addBuildings(tile, mesh, fronts);
  mesh.owner = -1;
  addFences(tile, heights, mesh);
  const water = buildWater(tile);
  return {
    heights,
    waterLevels: waterLevels(water),
    normals: terrainNormals(heights),
    solid: mesh.isEmpty ? null : mesh.build(),
    water,
    footprints: buildFootprints(tile),
    walls: wallsOf(tile),
    fronts: fronts.build(),
    looks: tile.ownerLook.slice(),
    measures: tile.measures.slice(),
    rooftops: rooftops(tile),
  };
}

/** The buffers that can move to the page instead of being copied. */
export function transferables(built: BuiltTile): ArrayBuffer[] {
  const views: ArrayBufferView[] = [built.heights, built.normals, ...Object.values(built.footprints)];
  views.push(built.looks, built.measures, built.rooftops, built.walls, ...Object.values(built.fronts));
  if (built.solid) views.push(...Object.values(built.solid));
  if (built.water) views.push(...Object.values(built.water));
  if (built.waterLevels) views.push(built.waterLevels);
  return [...new Set(views.map((view) => view.buffer as ArrayBuffer))];
}
