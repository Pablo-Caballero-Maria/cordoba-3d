/** The façades of a tile: which windows are doors and shops, and what the engine models near the player. */
import { UNIT } from "./constants";
import { NO_BAY, type Grid } from "./mesh";
import { PAINT, patchwork, readMeasures, type Item, type Measure, type Strip } from "./measures";
import { Bay, bayCount, layoutOf } from "./openings";
import { Face } from "./styles";
import type { Tile } from "./tile";
import { Path } from "./path";

/** The walls that look at a street, one after another, in units of 5 cm. */
export interface FrontArrays {
  /** x and z of both ends. */
  frontPlan: Int16Array;
  /** Bottom, top and ground. */
  frontLevel: Int16Array;
  /** Style, seed, floors, roof, bays and whether a neighbour hides its foot. */
  frontHead: Uint8Array;
  /** Owner in the tile. */
  frontOwner: Uint16Array;
  /** For the walls that have been measured, the record of their first opening (./measures.ts), how many they have and
   *  how many things hang from them; -1 for the rest. */
  frontMeasure: Int32Array;
  /** The corners of the curved walls (x and z), and where each wall's start in them: none if it is straight. */
  bendPlan: Int16Array;
  bendStart: Uint32Array;
  /** Portals: x, y, z and turn in metres and radians; and their wall, bay, number and street. */
  doorSpot: Float32Array;
  doorHead: Uint16Array;
  /** Signs: x, y, z and turn, how wide their bay is; and wall, bay, trade and text. */
  signSpot: Float32Array;
  signHead: Uint16Array;
}

/** Numbers per wall, door or sign in each array. */
export const FRONT = { level: 3, head: 6, measure: 3, doorHead: 4, signSpot: 5, signHead: 4 } as const;

interface Mark {
  index: number;
  bay: number;
  /** Metres from the start of the wall. */
  along: number;
}

/** What hangs on every wall, by the number of its first corner. */
export class Marks {
  private readonly doors = new Map<number, Mark[]>();
  private readonly shops = new Map<number, Mark[]>();

  constructor(private readonly tile: Tile) {
    const file = (into: Map<number, Mark[]>, corners: Uint32Array) =>
      corners.forEach((corner, index) => {
        const list = into.get(corner);
        if (list) list.push({ index, bay: 0, along: 0 });
        else into.set(corner, [{ index, bay: 0, along: 0 }]);
      });
    file(this.doors, tile.doorCorner);
    file(this.shops, tile.signCorner);
  }

  /**
   * The doors and signs of a wall, in the bays they fall in. Two never share one if there is room. The wall is
   * given by its first corners and how much of it comes before each: more than one if it is curved.
   */
  on(
    corners: readonly (readonly [corner: number, before: number])[],
    length: number,
    bays: number,
  ): { doors: Mark[]; shops: Mark[] } {
    const cell = length / Math.max(bays, 1);
    const taken = new Set<number>();
    const settle = (every: Map<number, Mark[]>, at: Uint16Array, fixed: boolean): Mark[] => {
      const placed: Mark[] = [];
      const marks = corners.flatMap(([corner, before]) =>
        (every.get(corner) ?? []).map(({ index }) => ({ index, along: before + at[index] * UNIT })),
      );
      for (const { index, along } of marks) {
        let bay = Math.min(Math.max(Math.floor(along / cell), 0), bays - 1);
        if (taken.has(bay)) {
          const near = along / cell - bay > 0.5 ? [bay + 1, bay - 1] : [bay - 1, bay + 1];
          const free = near.find((other) => other >= 0 && other < bays && !taken.has(other));
          if (free === undefined && !fixed && bays > 1) continue;
          bay = free ?? bay;
        }
        taken.add(bay);
        placed.push({ index, bay, along: (bay + 0.5) * cell });
      }
      return placed;
    };
    const doors = settle(this.doors, this.tile.doorAt, true);
    return { doors, shops: settle(this.shops, this.tile.signAt, false) };
  }

  /** The doors and signs of a wall that has been measured: each portal goes to the nearest door that was seen. */
  onMeasured(corner: number, openings: readonly Item[]): { doors: Mark[]; shops: Mark[] } {
    const ground = openings.filter(({ low }) => low < 1.2);
    const doors = ground.filter(({ kind }) => kind === Bay.Door || kind === Bay.Garage);
    const free = new Set(doors);
    const middle = ({ left, right }: Item) => (left + right) / 2;
    const nearest = (items: Iterable<Item>, along: number, reach: number): Item | undefined => {
      const found = [...items].sort((a, b) => Math.abs(middle(a) - along) - Math.abs(middle(b) - along))[0];
      return found && Math.abs(middle(found) - along) < reach ? found : undefined;
    };
    const at = (index: number, along: number): Mark => ({ index, bay: 0, along });
    return {
      doors: (this.doors.get(corner) ?? []).flatMap(({ index }) => {
        const along = this.tile.doorAt[index] * UNIT;
        // A portal without a number is only a guess of where the door may be.
        const door = nearest(free, along, this.tile.doorNumber[index] ? 7 : Infinity);
        if (door) free.delete(door);
        return door ? [at(index, middle(door))] : doors.length ? [] : [at(index, along)];
      }),
      shops: (this.shops.get(corner) ?? []).map(({ index }) => {
        const along = this.tile.signAt[index] * UNIT;
        const shop = nearest(
          ground.filter(({ kind }) => kind === Bay.Shop || kind === Bay.Garage),
          along,
          4,
        );
        return at(index, shop ? middle(shop) : along);
      }),
    };
  }
}

/** Part of a wall, in shares of its length, and what the shader has to know about it. */
export interface Piece {
  from: number;
  to: number;
  grid: Grid;
}

/** Cuts a wall so that no piece has more than one door or more than one shop: a vertex only has room for one. */
export function pieces(
  face: number,
  bays: number,
  doors: readonly number[],
  shops: readonly number[],
): Piece[] {
  if (!bays) return [{ from: 0, to: 1, grid: [face, 0, NO_BAY, NO_BAY] }];
  const found: Piece[] = [];
  let start = 0;
  let [door, shop] = [NO_BAY, NO_BAY];
  const close = (end: number) =>
    found.push({ from: start / bays, to: end / bays, grid: [face, bays, door, shop] });
  for (let bay = 0; bay < bays; bay++) {
    const [isDoor, isShop] = [doors.includes(bay), shops.includes(bay)];
    if ((isDoor && door !== NO_BAY) || (isShop && shop !== NO_BAY)) {
      close(bay);
      [start, door, shop] = [bay, NO_BAY, NO_BAY];
    }
    if (isDoor) door = bay;
    if (isShop) shop = bay;
  }
  close(bays);
  return found;
}

export interface FrontWall {
  corner: number;
  ends: readonly [ax: number, az: number, bx: number, bz: number];
  levels: readonly [bottom: number, top: number, ground: number];
  look: readonly [style: number, seed: number, floors: number];
  cover: number;
  owner: number;
  face: number;
}

/** Collects the walls that look at a street and gives each one its pieces. */
export class FrontBuilder {
  private readonly marks: Marks;
  private readonly measures: Map<number, Measure>;
  private readonly plan: number[] = [];
  private readonly level: number[] = [];
  private readonly head: number[] = [];
  private readonly owner: number[] = [];
  private readonly measure: number[] = [];
  private readonly bendPlan: number[] = [];
  private readonly bendStart: number[] = [0];
  private readonly doorSpot: number[] = [];
  private readonly doorHead: number[] = [];
  private readonly signSpot: number[] = [];
  private readonly signHead: number[] = [];

  constructor(private readonly tile: Tile) {
    this.marks = new Marks(tile);
    this.measures = readMeasures(tile);
  }

  /** The record of the bands of paint of a wall, or -1. */
  paintOf(corner: number): number {
    return this.measures.get(corner)?.paint ?? -1;
  }

  /** The strips of a straight wall that has been measured, or nothing if it hasn't. */
  addMeasured(wall: FrontWall): Strip[] | null {
    const measure = this.measures.get(wall.corner);
    if (!measure?.openings) return null;
    const [ax, az, bx, bz] = wall.ends;
    const path = new Path([
      [ax, az],
      [bx, bz],
    ]);
    const [bottom, top, ground] = wall.levels;
    if (wall.face === Face.Street) {
      const { doors, shops } = this.marks.onMeasured(wall.corner, measure.openings);
      this.register([wall], path, 0, doors, shops, measure);
    }
    return patchwork(path.length * UNIT, (bottom - ground) * UNIT, (top - ground) * UNIT, measure);
  }

  /** The pieces of a straight wall. */
  add(wall: FrontWall): Piece[] {
    return this.addBend([wall])[0].pieces;
  }

  /** The pieces of each edge of a curved wall, and how much of the wall comes before it, in units. */
  addBend(edges: readonly FrontWall[]): { before: number; whole: number; pieces: Piece[] }[] {
    const [wall] = edges;
    const path = new Path([
      ...edges.map(({ ends }) => [ends[0], ends[1]] as const),
      [edges[edges.length - 1].ends[2], edges[edges.length - 1].ends[3]] as const,
    ]);
    const length = path.length * UNIT;
    const bays = bayCount(layoutOf(wall.look[0], this.tile.ownerLook, wall.owner), length, wall.face);
    const corners = edges.map(({ corner }, i) => [corner, path.before[i] * UNIT] as const);
    const { doors, shops } = bays ? this.marks.on(corners, length, bays) : { doors: [], shops: [] };
    const all = pieces(
      wall.face,
      bays,
      doors.map(({ bay }) => bay),
      shops.map(({ bay }) => bay),
    );
    if (bays && wall.face === Face.Street) this.register(edges, path, bays, doors, shops);
    return edges.map((_, i) => {
      const [start, end] = [path.before[i], path.before[i + 1]];
      const own = all
        .map(({ from, to, grid }) => ({
          from: Math.max((from * path.length - start) / (end - start), 0),
          to: Math.min((to * path.length - start) / (end - start), 1),
          grid,
        }))
        .filter(({ from, to }) => to - from > 1e-6);
      return { before: start, whole: path.length, pieces: own };
    });
  }

  /** Takes note of a wall that looks at a street, for what the engine hangs on it. */
  private register(
    edges: readonly FrontWall[],
    path: Path,
    bays: number,
    doors: readonly Mark[],
    shops: readonly Mark[],
    measure?: Measure,
  ): void {
    const [wall] = edges;
    const length = path.length * UNIT;
    const [bottom, top, ground] = wall.levels;
    const index = this.owner.length;
    const last = edges[edges.length - 1].ends;
    this.plan.push(wall.ends[0], wall.ends[1], last[2], last[3]);
    this.level.push(bottom, top, ground);
    this.head.push(...wall.look, wall.cover, bays, bottom > ground + 10 ? 1 : 0);
    this.owner.push(wall.owner);
    const count = measure?.openings?.length ?? 0;
    this.measure.push(measure ? measure.paint + PAINT : -1, count, measure?.hangs.length ?? 0);
    if (edges.length > 1)
      this.bendPlan.push(...edges.flatMap(({ ends }) => ends.slice(0, 2)), last[2], last[3]);
    this.bendStart.push(this.bendPlan.length / 2);
    const spot = (along: number) => {
      const { x, z, dx, dz } = path.at(along / UNIT);
      return [x * UNIT, ground * UNIT, z * UNIT, Math.atan2(-dz, dx)];
    };
    for (const { index: door, bay, along } of doors) {
      this.doorSpot.push(...spot(along));
      this.doorHead.push(index, bay, this.tile.doorNumber[door], this.tile.doorStreet[door]);
    }
    for (const { index: sign, bay, along } of shops) {
      this.signSpot.push(...spot(along), bays ? length / bays : 4);
      this.signHead.push(index, bay, this.tile.signTrade[sign], sign);
    }
  }

  build(): FrontArrays {
    return {
      frontPlan: Int16Array.from(this.plan),
      frontLevel: Int16Array.from(this.level),
      frontHead: Uint8Array.from(this.head),
      frontOwner: Uint16Array.from(this.owner),
      frontMeasure: Int32Array.from(this.measure),
      bendPlan: Int16Array.from(this.bendPlan),
      bendStart: Uint32Array.from(this.bendStart),
      doorSpot: Float32Array.from(this.doorSpot),
      doorHead: Uint16Array.from(this.doorHead),
      signSpot: Float32Array.from(this.signSpot),
      signHead: Uint16Array.from(this.signHead),
    };
  }
}
