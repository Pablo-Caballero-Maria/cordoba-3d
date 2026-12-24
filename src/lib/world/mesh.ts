/**
 * Builds the meshes drawn with the buildings' material (src/engine/materials/facade.ts), which paints
 * windows, bricks and roof tiles from a few numbers per vertex instead of textures.
 *
 * Positions are whole units of 5 cm from the tile's corner, so a vertex takes 40 bytes.
 */
import { UNIT } from "./constants";
import type { Strip } from "./measures";
import { intoPatches } from "./patches";
import { Style } from "./styles";

export interface MeshArrays {
  /** x, y, z and a spare number. */
  position: Int16Array;
  normal: Int8Array;
  /** On walls: metres along, metres above the ground, height and length of the wall (units of 5 cm). */
  facade: Int16Array;
  /** Style, seed, floors and part (0 wall, 1 roof). */
  look: Uint8Array;
  /** Colour of the roof and its material. */
  tint: Uint8Array;
  /** On walls: what they look at, how many windows wide they are, and which of them are a door and a shop. */
  grid: Uint8Array;
  /**
   * The number of the building in its tile plus one, or 0; and of the records of the wall in ./measures.ts, those of
   * its opening (plus `OPENED`), what hangs there and its paint (plus one, or 0 if there is none).
   */
  owner: Uint16Array;
  index: Uint32Array;
  /** Where the triangles of each patch of ground are, and its box (./patches.ts). */
  spans: Uint32Array;
  boxes: Int16Array;
}

export type Look = readonly [style: number, seed: number, floors: number];
export type Tint = readonly [red: number, green: number, blue: number, cover: number];
export type Grid = readonly [face: number, bays: number, door: number, shop: number];
type Point = readonly [x: number, y: number, z: number];

const NO_TINT: Tint = [200, 195, 185, 0];
/** "None" as the door or the shop of a wall. */
export const NO_BAY = 255;
const BLIND: Grid = [2, 0, NO_BAY, NO_BAY];

/** What a vertex says of its opening: that the grid of windows decides, that there is none, or its record. */
export const GRID_DECIDES = 0;
export const NO_OPENING = 1;
export const OPENED = 2;
type Records = readonly [opening: number, hang: number, paint: number];
const NO_RECORDS: Records = [GRID_DECIDES, 0, 0];

export class MeshBuilder {
  private vertices = 0;
  private indices = 0;
  private position = new Int16Array(4096);
  private normal = new Int8Array(4096);
  private facade = new Int16Array(4096);
  private look = new Uint8Array(4096);
  private tint = new Uint8Array(4096);
  private grid = new Uint8Array(4096);
  private owners = new Uint16Array(4096);
  /** The building the next pieces belong to: its number in the tile, or -1. */
  owner = -1;
  private index = new Uint32Array(4096);

  get isEmpty(): boolean {
    return this.indices === 0;
  }

  private reserve(vertices: number, indices: number): void {
    const needed = (this.vertices + vertices) * 4;
    if (needed > this.position.length) {
      const size = Math.max(needed, this.position.length * 2);
      const grow = <T extends Int16Array | Int8Array | Uint8Array | Uint16Array>(old: T): T => {
        const bigger = new (old.constructor as new (length: number) => T)(size);
        bigger.set(old);
        return bigger;
      };
      this.position = grow(this.position);
      this.normal = grow(this.normal);
      this.facade = grow(this.facade);
      this.look = grow(this.look);
      this.tint = grow(this.tint);
      this.grid = grow(this.grid);
      this.owners = grow(this.owners);
    }
    if (this.indices + indices > this.index.length) {
      const bigger = new Uint32Array(Math.max(this.indices + indices, this.index.length * 2));
      bigger.set(this.index);
      this.index = bigger;
    }
  }

  /** Adds a vertex; everything in units of 5 cm except the normal (-1 to 1). */
  private vertex(
    point: Point,
    normal: Point,
    facade: readonly number[],
    look: Look,
    part: number,
    tint: Tint,
    grid: Grid = BLIND,
    records: Records = NO_RECORDS,
  ): void {
    const at = this.vertices * 4;
    this.position.set(point, at);
    this.normal[at] = Math.round(normal[0] * 127);
    this.normal[at + 1] = Math.round(normal[1] * 127);
    this.normal[at + 2] = Math.round(normal[2] * 127);
    for (let i = 0; i < 4; i++)
      this.facade[at + i] = Math.max(-32768, Math.min(32767, Math.round(facade[i])));
    this.look.set(look, at);
    this.look[at + 3] = part;
    this.tint.set(tint, at);
    this.grid.set(grid, at);
    this.owners[at] = this.owner + 1;
    this.owners.set(records, at + 1);
    this.vertices += 1;
  }

  /**
   * A vertical wall from a to b (seen from outside, a is on the left), in units. A long wall may come in
   * pieces: `from` and `to` are the shares of it that this one covers. If it is part of a curved wall, `before`
   * is how much of that wall comes before it and `whole` how long all of it is. `paint` is the record of its bands of
   * colour, or -1.
   */
  wall(
    [ax, az, bx, bz]: readonly [ax: number, az: number, bx: number, bz: number],
    [bottom, top, ground]: readonly [bottom: number, top: number, ground: number],
    look: Look,
    tint: Tint = NO_TINT,
    grid: Grid = BLIND,
    from = 0,
    to = 1,
    before = 0,
    whole = 0,
    paint = -1,
  ): void {
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 0.5 || top <= bottom) return;
    this.reserve(4, 6);
    const normal: Point = [-(bz - az) / length, 0, (bx - ax) / length];
    const first = this.vertices;
    const height = top - ground;
    for (const [share, y] of [
      [from, bottom],
      [to, bottom],
      [to, top],
      [from, top],
    ]) {
      const point: Point = [Math.round(ax + (bx - ax) * share), y, Math.round(az + (bz - az) * share)];
      const along = before + length * share;
      const facade = [along, y - ground, height, whole || length];
      this.vertex(point, normal, facade, look, 0, tint, grid, [GRID_DECIDES, 0, paint + 1]);
    }
    this.index.set([first, first + 1, first + 2, first, first + 2, first + 3], this.indices);
    this.indices += 6;
  }

  /**
   * A wall that has been measured, in zones with an opening each at most. Its strips are in metres. Where two strips
   * meet they have the same vertices, or the gaps between their triangles would let the sky through.
   */
  measuredWall(
    [ax, az, bx, bz]: readonly [ax: number, az: number, bx: number, bz: number],
    [bottom, top, ground]: readonly [bottom: number, top: number, ground: number],
    look: Look,
    tint: Tint,
    face: number,
    strips: readonly Strip[],
    paint: number,
  ): void {
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 0.5 || top <= bottom) return;
    const normal: Point = [-(bz - az) / length, 0, (bx - ax) / length];
    const level = (metres_: number): number =>
      Math.min(Math.max(ground + Math.round(metres_ / UNIT), bottom), top);
    const cuts = strips.map(({ zones }) => zones.flatMap(({ low, high }) => [level(low), level(high)]));
    const side = (i: number): number[] =>
      [...new Set([...(cuts[i - 1] ?? []), ...(cuts[i] ?? [])])].sort((a, b) => a - b);
    strips.forEach(({ from, to, zones }, i) => {
      const sides = [side(i), side(i + 1)];
      const shares = [(from * (1 / UNIT)) / length, (to * (1 / UNIT)) / length];
      for (const { low, high, opening, hang } of zones) {
        const [floor, roof] = [level(low), level(high)];
        if (floor === roof) continue;
        const records: Records = [
          opening ? opening.record + OPENED : NO_OPENING,
          hang ? hang.record + 1 : 0,
          paint + 1,
        ];
        const edges = sides.map((levels) => levels.filter((y) => y >= floor && y <= roof));
        const count = edges[0].length + edges[1].length;
        this.reserve(count, (count - 2) * 3);
        const first = this.vertices;
        edges.forEach((levels, k) => {
          const share = Math.min(shares[k], 1);
          const [x, z] = [Math.round(ax + (bx - ax) * share), Math.round(az + (bz - az) * share)];
          for (const y of levels) {
            const facade = [length * share, y - ground, top - ground, length];
            this.vertex([x, y, z], normal, facade, look, 0, tint, [face, 0, NO_BAY, NO_BAY], records);
          }
        });
        // Up both sides at once, always from the lower one.
        const [left, right] = edges;
        for (let a = 0, b = 0; a + 1 < left.length || b + 1 < right.length;) {
          const rises = b + 1 >= right.length || (a + 1 < left.length && left[a + 1] < right[b + 1]);
          const [here, there] = [first + a, first + left.length + b];
          this.index.set([here, there, rises ? here + 1 : there + 1], this.indices);
          this.indices += 3;
          if (rises) a += 1;
          else b += 1;
        }
      }
    });
  }

  /** A flat polygon looking up: its corners (x, z pairs in units) and the triangles between them. */
  flat(
    plan: ArrayLike<number>,
    faces: ArrayLike<number>,
    y: number,
    look: Look,
    tint: Tint,
    facing: 1 | -1 = 1,
  ): void {
    const count = plan.length / 2;
    this.reserve(count, faces.length);
    const first = this.vertices;
    for (let i = 0; i < count; i++) {
      this.vertex([plan[i * 2], y, plan[i * 2 + 1]], [0, facing, 0], [0, 0, 0, 0], look, 1, tint);
    }
    for (let i = 0; i < faces.length; i += 3) {
      const [a, b, c] = [faces[i], faces[i + 1], faces[i + 2]];
      const up = facesUp(
        plan[a * 2],
        plan[a * 2 + 1],
        plan[b * 2],
        plan[b * 2 + 1],
        plan[c * 2],
        plan[c * 2 + 1],
      );
      const kept = up === facing > 0;
      this.index[this.indices++] = first + a;
      this.index[this.indices++] = first + (kept ? b : c);
      this.index[this.indices++] = first + (kept ? c : b);
    }
  }

  /** A sloping (or vertical) triangle with its own normal, in units. */
  triangle(a: Point, b: Point, c: Point, look: Look, tint: Tint, part = 1): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz);
    if (length < 1e-6) return;
    const flip = ny < 0 ? -1 : 1;
    nx *= flip / length;
    ny *= flip / length;
    nz *= flip / length;
    const vertical = ny < 0.05;
    this.reserve(3, 3);
    const first = this.vertices;
    for (const point of flip < 0 ? [a, c, b] : [a, b, c]) {
      this.vertex(point, [nx, ny, nz], [0, 40, 0, 0], look, vertical ? 0 : part, tint);
    }
    this.index.set([first, first + 1, first + 2], this.indices);
    this.indices += 3;
  }

  /** A box along a line from a to b, for walls and hedges: two sides, two ends and the top, in units. */
  slab(
    a: Point,
    b: Point,
    thickness: number,
    topA: number,
    topB: number,
    look: Look,
    tint: Tint = NO_TINT,
  ): void {
    const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
    if (length < 0.5) return;
    const sx = (-(b[2] - a[2]) / length) * (thickness / 2);
    const sz = ((b[0] - a[0]) / length) * (thickness / 2);
    const corners = [
      [a[0] + sx, a[2] + sz],
      [b[0] + sx, b[2] + sz],
      [b[0] - sx, b[2] - sz],
      [a[0] - sx, a[2] - sz],
    ];
    const bottoms = [a[1], b[1], b[1], a[1]];
    const tops = [topA, topB, topB, topA];
    this.reserve(20, 30);
    for (let side = 0; side < 4; side++) {
      const next = (side + 1) % 4;
      const [px, pz] = corners[side];
      const [qx, qz] = corners[next];
      const width = Math.hypot(qx - px, qz - pz) || 1;
      const normal: Point = [-(qz - pz) / width, 0, (qx - px) / width];
      const first = this.vertices;
      const height = tops[side] - bottoms[side];
      this.vertex([px, bottoms[side], pz], normal, [0, 0, height, width], look, 0, tint);
      this.vertex([qx, bottoms[next], qz], normal, [width, 0, height, width], look, 0, tint);
      this.vertex([qx, tops[next], qz], normal, [width, height, height, width], look, 0, tint);
      this.vertex([px, tops[side], pz], normal, [0, height, height, width], look, 0, tint);
      this.index.set([first, first + 1, first + 2, first, first + 2, first + 3], this.indices);
      this.indices += 6;
    }
    const first = this.vertices;
    for (let i = 0; i < 4; i++) {
      this.vertex([corners[i][0], tops[i], corners[i][1]], [0, 1, 0], [0, 60, 60, 0], look, 0, tint);
    }
    this.index.set([first, first + 1, first + 2, first, first + 2, first + 3], this.indices);
    this.indices += 6;
  }

  /** The arrays at their final size. */
  build(): MeshArrays {
    const size = this.vertices * 4;
    const position = this.position.slice(0, size);
    return {
      position,
      normal: this.normal.slice(0, size),
      facade: this.facade.slice(0, size),
      look: this.look.slice(0, size),
      tint: this.tint.slice(0, size),
      grid: this.grid.slice(0, size),
      owner: this.owners.slice(0, size),
      ...intoPatches(position, this.index.subarray(0, this.indices)),
    };
  }
}

/** Whether a triangle of the plan (x east, z south) looks up when its corners are taken in order. */
export function facesUp(ax: number, az: number, bx: number, bz: number, cx: number, cz: number): boolean {
  return (bz - az) * (cx - ax) - (bx - ax) * (cz - az) > 0;
}

export const metres = (value: number): number => value / UNIT;

/** Styles whose flat roofs have a parapet around them. */
export const hasParapet = (style: number): boolean => style !== Style.Industrial && style !== Style.Hedge;
