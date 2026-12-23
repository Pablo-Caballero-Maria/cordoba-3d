/** The façades of a tile: which windows are doors and shops, and what the engine models near the player. */
import { UNIT } from "./constants";
import { NO_BAY, type Grid } from "./mesh";
import { bayCount } from "./openings";
import { Face } from "./styles";
import type { Tile } from "./tile";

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
  /** Portals: x, y, z and turn in metres and radians; and their wall, bay, number and street. */
  doorSpot: Float32Array;
  doorHead: Uint16Array;
  /** Signs: x, y, z and turn, how wide their bay is; and wall, bay, trade and text. */
  signSpot: Float32Array;
  signHead: Uint16Array;
}

/** Numbers per wall, door or sign in each array. */
export const FRONT = { level: 3, head: 6, doorHead: 4, signSpot: 5, signHead: 4 } as const;

interface Mark {
  index: number;
  bay: number;
}

/** What hangs on every wall, by the number of its first corner. */
export class Marks {
  private readonly doors = new Map<number, Mark[]>();
  private readonly shops = new Map<number, Mark[]>();

  constructor(private readonly tile: Tile) {
    const file = (into: Map<number, Mark[]>, corners: Uint32Array) =>
      corners.forEach((corner, index) => {
        const list = into.get(corner);
        if (list) list.push({ index, bay: 0 });
        else into.set(corner, [{ index, bay: 0 }]);
      });
    file(this.doors, tile.doorCorner);
    file(this.shops, tile.signCorner);
  }

  /** The doors and signs of a wall, in the bays they fall in. Two never share one if there is room. */
  on(corner: number, length: number, bays: number): { doors: Mark[]; shops: Mark[] } {
    const cell = length / Math.max(bays, 1);
    const taken = new Set<number>();
    const settle = (marks: Mark[] | undefined, at: Uint16Array, fixed: boolean): Mark[] => {
      const placed: Mark[] = [];
      for (const { index } of marks ?? []) {
        const along = at[index] * UNIT;
        let bay = Math.min(Math.max(Math.floor(along / cell), 0), bays - 1);
        if (taken.has(bay)) {
          const near = along / cell - bay > 0.5 ? [bay + 1, bay - 1] : [bay - 1, bay + 1];
          const free = near.find((other) => other >= 0 && other < bays && !taken.has(other));
          if (free === undefined && !fixed && bays > 1) continue;
          bay = free ?? bay;
        }
        taken.add(bay);
        placed.push({ index, bay });
      }
      return placed;
    };
    const doors = settle(this.doors.get(corner), this.tile.doorAt, true);
    return { doors, shops: settle(this.shops.get(corner), this.tile.signAt, false) };
  }
}

/** Cuts a wall so that no piece has more than one door or more than one shop: a vertex only has room for one. */
export function pieces(
  face: number,
  bays: number,
  doors: readonly number[],
  shops: readonly number[],
): { from: number; to: number; grid: Grid }[] {
  if (!bays) return [{ from: 0, to: 1, grid: [face, 0, NO_BAY, NO_BAY] }];
  const found: { from: number; to: number; grid: Grid }[] = [];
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
  private readonly plan: number[] = [];
  private readonly level: number[] = [];
  private readonly head: number[] = [];
  private readonly owner: number[] = [];
  private readonly doorSpot: number[] = [];
  private readonly doorHead: number[] = [];
  private readonly signSpot: number[] = [];
  private readonly signHead: number[] = [];

  constructor(private readonly tile: Tile) {
    this.marks = new Marks(tile);
  }

  add(wall: FrontWall): { from: number; to: number; grid: Grid }[] {
    const [ax, az, bx, bz] = wall.ends;
    const units = Math.hypot(bx - ax, bz - az);
    const length = units * UNIT;
    const bays = bayCount(wall.look[0], length, wall.face);
    if (!bays) return pieces(wall.face, 0, [], []);
    const { doors, shops } = this.marks.on(wall.corner, length, bays);
    if (wall.face === Face.Street) {
      const [bottom, top, ground] = wall.levels;
      const index = this.owner.length;
      this.plan.push(...wall.ends);
      this.level.push(bottom, top, ground);
      this.head.push(...wall.look, wall.cover, bays, bottom > ground + 10 ? 1 : 0);
      this.owner.push(wall.owner);
      const turn = Math.atan2(-(bz - az), bx - ax);
      const spot = (bay: number) => {
        const share = (bay + 0.5) / bays;
        return [(ax + (bx - ax) * share) * UNIT, ground * UNIT, (az + (bz - az) * share) * UNIT, turn];
      };
      for (const { index: door, bay } of doors) {
        this.doorSpot.push(...spot(bay));
        this.doorHead.push(index, bay, this.tile.doorNumber[door], this.tile.doorStreet[door]);
      }
      for (const { index: sign, bay } of shops) {
        this.signSpot.push(...spot(bay), length / bays);
        this.signHead.push(index, bay, this.tile.signTrade[sign], sign);
      }
    }
    return pieces(
      wall.face,
      bays,
      doors.map(({ bay }) => bay),
      shops.map(({ bay }) => bay),
    );
  }

  build(): FrontArrays {
    return {
      frontPlan: Int16Array.from(this.plan),
      frontLevel: Int16Array.from(this.level),
      frontHead: Uint8Array.from(this.head),
      frontOwner: Uint16Array.from(this.owner),
      doorSpot: Float32Array.from(this.doorSpot),
      doorHead: Uint16Array.from(this.doorHead),
      signSpot: Float32Array.from(this.signSpot),
      signHead: Uint16Array.from(this.signHead),
    };
  }
}
