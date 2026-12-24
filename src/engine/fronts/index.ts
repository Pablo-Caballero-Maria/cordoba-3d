/**
 * What sticks out of the façades around the player: iron balconies, grilles, eaves, cornices, drainpipes,
 * awnings, flowerpots, the signs of the shops, the numbers of the portals and the names of the streets.
 * Further away the walls' shader paints what matters, with the same rules (lib/world/openings.ts).
 */
import { Color, Group, Matrix4, Quaternion, Vector3, type MeshStandardMaterial } from "three";

import { TILE_SIZE, UNIT } from "@/lib/world/constants";
import { FRONT } from "@/lib/world/fronts";
import { Extra, Hang, readItems, type Item } from "@/lib/world/measures";
import { Bay, bayKind, holeOf, layoutOf, luck, PARAPET, wallSeed, type Wall } from "@/lib/world/openings";
import { Path } from "@/lib/world/path";
import { Cover, Face, Material, Style, Trait } from "@/lib/world/styles";
import { LOOK } from "@/lib/world/tile";
import { Flock } from "../flock";
import { painted } from "../materials/paint";
import type { SharedUniforms } from "../materials/shared";
import type { Hideable } from "../occlusion";
import { distanceToTile, type TileView, type World } from "../world";
import { Boards, type Board } from "./boards";
import * as pieces from "./pieces";
import { paintNumber, paintSign, paintStreet } from "./signs";

const UP = new Vector3(0, 1, 0);
/** Metres of the squares its pieces are drawn by. */
const SIDE = 60;

/** A wall of a tile, with its own axes: along it, up and out. */
interface Front extends Wall {
  view: TileView;
  owner: number;
  /** Metres: the middle of its foot, and the direction along it. */
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  /** Height where it starts to be seen, over a neighbour. */
  low: number;
  cover: number;
  /** The line it follows if it is curved, in metres from its tile's corner. */
  path?: Path;
  /** What its photograph shows, if it has been measured. */
  measured?: { openings: Item[]; hangs: Item[] };
}

export class Fronts {
  readonly group = new Group();
  private readonly flocks: Record<keyof typeof COPIES, Flock>;
  private readonly signs: Boards;
  private readonly numbers: Boards;
  private readonly plates: Boards;
  private readonly last = new Vector3(Infinity, 0, 0);
  private stale = true;
  private readonly matrix = new Matrix4();
  private readonly spin = new Quaternion();
  private readonly spot = new Vector3();
  private readonly size = new Vector3();
  private readonly colour = new Color();

  constructor(
    private readonly world: World,
    kit: MeshStandardMaterial,
    shared: SharedUniforms,
    /** Metres around the player. */
    private readonly reach: number,
  ) {
    // The rooms below are for 85 metres.
    const room = Math.max((reach / 85) ** 2, 1);
    this.flocks = Object.fromEntries(
      Object.entries(COPIES).map(([name, [make, most, cast]]) => [
        name,
        new Flock(make(), kit, Math.ceil(most * room), { cast, side: SIDE }),
      ]),
    ) as Record<keyof typeof COPIES, Flock>;
    this.signs = new Boards({ width: 512, height: 64, cols: 2, rows: 32 }, shared, 0.8);
    this.numbers = new Boards({ width: 128, height: 96, cols: 8, rows: 10 }, shared, 0);
    this.plates = new Boards({ width: 384, height: 160, cols: 4, rows: 6 }, shared, 0);
    this.group.add(...Object.values(this.flocks).map(({ group }) => group));
    this.group.add(this.signs.flock.group, this.numbers.flock.group, this.plates.flock.group);
  }

  get hideables(): Hideable[] {
    return Object.values(this.flocks).flatMap((flock) => flock.hideables);
  }

  refresh(): void {
    this.stale = true;
  }

  /** Call a few times per second. High above the streets nothing of this can be seen. */
  update(focus: Vector3, height: number): void {
    const visible = this.reach > 0 && height < this.reach;
    this.group.visible = visible;
    if (!visible || (!this.stale && this.last.distanceToSquared(focus) < 9 ** 2)) return;
    this.stale = false;
    this.last.copy(focus);
    for (const flock of Object.values(this.flocks)) flock.start();
    const boards: { signs: Near[]; numbers: Near[]; plates: Near[] } = { signs: [], numbers: [], plates: [] };
    for (const view of this.world.tiles.values()) {
      if (distanceToTile(focus, view.col, view.row) > this.reach) continue;
      this.dress(view, focus);
      this.label(view, focus, boards);
    }
    for (const flock of Object.values(this.flocks)) flock.finish();
    for (const name of ["signs", "numbers", "plates"] as const) {
      this[name].show(boards[name].sort((a, b) => a.away - b.away));
    }
  }

  /** Places a copy on a wall: metres along it from its middle, up from its foot and out of it. */
  private hang(
    name: keyof typeof COPIES,
    front: Front,
    along: number,
    up: number,
    scale: readonly [number, number, number],
    colour?: Color,
    out = 0,
  ): void {
    const { path } = front;
    const foot = path?.at(along + front.length / 2);
    const [dx, dz] = foot ? [foot.dx, foot.dz] : [front.dx, front.dz];
    const x = foot ? foot.x + front.view.col * TILE_SIZE : front.x + dx * along;
    const z = foot ? foot.z + front.view.row * TILE_SIZE : front.z + dz * along;
    this.matrix.compose(
      this.spot.set(x - dz * out, front.y + up, z + dx * out),
      this.spin.setFromAxisAngle(UP, Math.atan2(-dz, dx)),
      this.size.set(...scale),
    );
    this.flocks[name].add(this.matrix, colour);
  }

  /** A moulding along the whole wall, in as many stretches as it has. */
  private run(name: keyof typeof COPIES, front: Front, up: number, extra: number, colour: Color): void {
    const marks = front.path?.before ?? [0, front.length];
    for (let i = 1; i < marks.length; i++) {
      const span = marks[i] - marks[i - 1];
      const middle = (marks[i] + marks[i - 1]) / 2 - front.length / 2;
      this.hang(name, front, middle, up, [span + extra, 1, 1], colour);
    }
  }

  private dress(view: TileView, focus: Vector3): void {
    const { frontPlan, frontLevel, frontHead, frontOwner, frontMeasure } = view.data.fronts;
    const { doorHead, signHead, bendPlan, bendStart } = view.data.fronts;
    const [ox, oz] = [view.col * TILE_SIZE, view.row * TILE_SIZE];
    const doors = new Map<number, Set<number>>();
    const shops = new Map<number, Set<number>>();
    const file = (into: Map<number, Set<number>>, wall: number, bay: number) =>
      into.set(wall, (into.get(wall) ?? new Set()).add(bay));
    for (let i = 0; i < doorHead.length; i += FRONT.doorHead) file(doors, doorHead[i], doorHead[i + 1]);
    for (let i = 0; i < signHead.length; i += FRONT.signHead) file(shops, signHead[i], signHead[i + 1]);
    for (let i = 0; i < frontOwner.length; i++) {
      const [ax, az, bx, bz] = [0, 1, 2, 3].map((k) => frontPlan[i * 4 + k] * UNIT);
      const [x, z] = [(ax + bx) / 2 + ox, (az + bz) / 2 + oz];
      const corners: [number, number][] = [];
      for (let at = bendStart[i]; at < bendStart[i + 1]; at++)
        corners.push([bendPlan[at * 2] * UNIT, bendPlan[at * 2 + 1] * UNIT]);
      const path = corners.length ? new Path(corners) : undefined;
      const length = path?.length ?? Math.hypot(bx - ax, bz - az);
      if (Math.hypot(x - focus.x, z - focus.z) - length / 2 > this.reach) continue;
      const [bottom, top, ground] = [0, 1, 2].map((k) => frontLevel[i * FRONT.level + k] * UNIT);
      const [style, seed, floors, cover, bays] = frontHead.subarray(
        i * FRONT.head,
        i * FRONT.head + FRONT.head,
      );
      const height = top - ground;
      const flat = cover === Cover.Terrace || cover === Cover.ClayTerrace;
      const owner = frontOwner[i];
      const [first, openings, hangs] = frontMeasure.subarray(i * FRONT.measure, (i + 1) * FRONT.measure);
      this.dressWall(
        {
          view,
          owner,
          x,
          y: ground,
          z,
          dx: (bx - ax) / length,
          dz: (bz - az) / length,
          low: bottom - ground,
          cover,
          length,
          height,
          body: flat && height > 4.1 ? height - PARAPET : height,
          floors: Math.max(floors, 1),
          style,
          seed: wallSeed(seed, owner, Math.round(length / UNIT)),
          face: Face.Street,
          bays,
          path,
          measured:
            first < 0
              ? undefined
              : {
                  openings: readItems(view.data.measures, first, openings, false),
                  hangs: readItems(view.data.measures, first + openings, hangs, true),
                },
        },
        doors.get(i),
        shops.get(i),
      );
    }
  }

  private dressWall(front: Front, doors?: Set<number>, shops?: Set<number>): void {
    if (front.style === Style.Glass || front.style === Style.Industrial || front.style === Style.Stone)
      return;
    const look = front.view.data.looks.subarray(front.owner * LOOK, (front.owner + 1) * LOOK);
    const tone = (at: number, gain = 1) =>
      painted(
        this.colour.setRGB(look[at] / 255, look[at + 1] / 255, look[at + 2] / 255, "srgb"),
      ).multiplyScalar(gain);
    const [traits, terraces, material] = [look[15], look[11], look[3]];
    const { length, bays, floors, body, height, low } = front;
    const old =
      front.style === Style.Whitewashed || front.style === Style.Plaster || front.style === Style.Arcaded;
    const chance = (turn: number) => luck(front.seed, 0, 0, turn);

    if (front.cover === Cover.Tiles) {
      const metres = Math.max(Math.round(length), 1);
      for (let m = 0; m < metres; m++)
        this.hang(
          "eave",
          front,
          ((m + 0.5) / metres - 0.5) * length,
          height,
          [length / metres, 1, 1],
          this.colour.setRGB(0.5, 0.27, 0.15).multiplyScalar(0.8 + 0.4 * luck(front.seed, m, 0, 9)),
        );
    } else if (height > 4.1) {
      this.run("coping", front, height, 0.1, tone(4));
      if (front.style === Style.Plaster || (old && chance(20) < 0.5))
        this.run("cornice", front, body, 0.12, tone(4));
    }
    if (length > 5 && chance(21) < 0.6)
      this.hang("pipe", front, length / 2 - 0.12, low, [1, height - low - 0.15, 1], tone(0, 0.8));
    if (old && length > 6 && chance(22) < 0.4 && low < 1)
      this.hang("lantern", front, (chance(23) - 0.5) * (length - 2), Math.min(3.6, height - 0.7), [1, 1, 1]);

    if (front.measured) {
      this.dressMeasured(front, front.measured, tone, old);
      return;
    }
    const storey = body / floors;
    const cell = length / Math.max(bays, 1);
    const layout = layoutOf(front.style, front.view.data.looks, front.owner);
    for (let level = 0; level < floors; level++) {
      if (level * storey + 0.4 < low) continue;
      for (let col = 0; col < bays; col++) {
        const kind = bayKind(front, traits, terraces, col, level, !!doors?.has(col), !!shops?.has(col));
        const [width, tall, sill] = holeOf(kind, front.style, layout, storey, cell);
        if (kind === Bay.None || width < 0.35 || tall < 0.4) continue;
        const [along, foot] = [(col + 0.5 - bays / 2) * cell, level * storey + sill];
        const luckOf = (turn: number) => luck(front.seed, col, level, turn);
        if (kind === Bay.Balcony) {
          this.hang("balcony", front, along, foot, [width + 0.6, 1, 1], tone(0, 0.9));
          if (old && luckOf(5) < 0.3) this.flowers(front, along, foot, width, luckOf, 0.5);
        } else if (kind === Bay.Door) {
          this.hang("doorstep", front, along, 0.03, [width + 0.4, 1, 1]);
        } else if (kind === Bay.Terrace) {
          if (traits & Trait.Awnings && luckOf(2) < 0.32)
            this.hang("awning", front, along, foot + tall, [width, 1, 1], this.cloth(luckOf(3)));
        } else if (kind === Bay.Shop) {
          if (luckOf(6) < 0.3)
            this.hang("awning", front, along, foot + tall + 0.1, [width, 1, 1.3], this.cloth(luckOf(7)));
        } else if (level === 0 ? traits & Trait.Grilles : luckOf(4) < (layout.barred ?? 0)) {
          this.hang("grille", front, along, foot - 0.06, [width + 0.12, tall + 0.12, 1]);
          if (old && luckOf(5) < 0.12) this.flowers(front, along, foot, width, luckOf, 0.16);
        }
        const cools = kind === Bay.Window || kind === Bay.Balcony;
        if (level > 0 && cools && luckOf(8) < (old ? 0.05 : 0.16) && material !== Material.Ashlar)
          this.hang("conditioner", front, along + width / 2 + 0.55, foot + 0.1, [1, 1, 1]);
      }
    }
  }

  /** Hangs from a wall what its photograph shows, where it shows it. */
  private dressMeasured(
    front: Front,
    { openings, hangs }: { openings: Item[]; hangs: Item[] },
    tone: (at: number, gain?: number) => Color,
    old: boolean,
  ): void {
    const middle = ({ left, right }: Item) => (left + right) / 2 - front.length / 2;
    const paint = ({ colour: [red, green, blue] }: Item) =>
      painted(this.colour.setRGB(red / 255, green / 255, blue / 255, "srgb"));
    openings.forEach((item, i) => {
      const [along, width, tall] = [middle(item), item.right - item.left, item.high - item.low];
      const luckOf = (turn: number) => luck(front.seed, i, 0, turn);
      if (item.kind === Bay.Door) this.hang("doorstep", front, along, 0.03, [width + 0.3, 1, 1]);
      if (!(item.extra & Extra.Bars)) return;
      this.hang("grille", front, along, item.low - 0.06, [width + 0.12, tall + 0.12, 1]);
      if (old && item.low > 2.4 && luckOf(5) < 0.14)
        this.flowers(front, along, item.low, width, luckOf, 0.16);
    });
    hangs.forEach((item, i) => {
      const [along, width, tall] = [middle(item), item.right - item.left, item.high - item.low];
      const luckOf = (turn: number) => luck(front.seed, i, 1, turn);
      if (item.kind === Hang.Awning) {
        this.hang("awning", front, along, item.high, [width, tall / 0.84, item.amount / 0.8], paint(item));
        return;
      }
      const depth = item.amount / 0.58;
      if (item.kind === Hang.Iron) {
        this.hang("balcony", front, along, item.low + 0.12, [width, 1, depth], tone(0, 0.9));
        if (old && luckOf(5) < 0.3)
          this.flowers(front, along, item.low + 0.12, width - 0.5, luckOf, item.amount - 0.1);
      } else if (item.kind === Hang.Solid)
        this.hang("parapet", front, along, item.low + 0.12, [width, tall, depth], paint(item));
      else this.hang("bay", front, along, item.low, [width, tall, depth], tone(0, 0.95));
    });
  }

  /** A row of geraniums. */
  private flowers(
    front: Front,
    along: number,
    up: number,
    width: number,
    luckOf: (turn: number) => number,
    out: number,
  ): void {
    const count = 2 + Math.floor(luckOf(10) * 3);
    for (let i = 0; i < count; i++) {
      const size = 0.9 + luckOf(11 + i) * 0.5;
      this.colour.set(BLOOMS[Math.floor(luckOf(15 + i) * BLOOMS.length)]);
      const x = along + ((i + 0.5) / count - 0.5) * width;
      this.hang("pot", front, x, up, [size, size, size], this.colour, out);
    }
  }

  private cloth(share: number): Color {
    return this.colour.set(CLOTHS[Math.floor(share * CLOTHS.length) % CLOTHS.length]);
  }

  /** What there is to read in a tile. */
  private label(
    view: TileView,
    focus: Vector3,
    boards: Record<"signs" | "numbers" | "plates", Near[]>,
  ): void {
    const { doorSpot, doorHead, signSpot, signHead, frontHead, frontLevel } = view.data.fronts;
    const [ox, oz] = [view.col * TILE_SIZE, view.row * TILE_SIZE];
    const place = (at: readonly number[], along: number, up: number, size: [number, number, number]) => {
      const [x, y, z, turn] = at;
      const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
      const matrix = new Matrix4().compose(
        new Vector3(x + ox + cos * along, y + up, z + oz - sin * along),
        new Quaternion().setFromAxisAngle(UP, turn),
        new Vector3(...size),
      );
      return { matrix, away: Math.hypot(x + ox - focus.x, z + oz - focus.z) };
    };
    const seen = new Set<string>();
    for (let i = 0; i < doorHead.length / FRONT.doorHead; i++) {
      const at = Array.from(doorSpot.subarray(i * 4, i * 4 + 4));
      if (Math.hypot(at[0] + ox - focus.x, at[2] + oz - focus.z) > this.reach) continue;
      const [wall, , number, street] = doorHead.subarray(i * FRONT.doorHead, (i + 1) * FRONT.doorHead);
      if (number) {
        const board = place(at, 1.12, 1.95, [0.2, 0.15, 0.02]);
        boards.numbers.push({ key: String(number), paint: paintNumber(number), ...board });
      }
      // One plate per street and wall: that is where people look for it.
      const name = view.data.names[street];
      const once = `${wall}:${street}`;
      const tall = (frontLevel[wall * FRONT.level + 1] - frontLevel[wall * FRONT.level + 2]) * UNIT;
      if (name && !seen.has(once) && tall > 3.4 && frontHead[wall * FRONT.head] !== Style.Industrial) {
        seen.add(once);
        boards.plates.push({
          key: name,
          paint: paintStreet(name),
          ...place(at, -1.35, 2.95, [0.78, 0.33, 0.03]),
        });
      }
    }
    for (let i = 0; i < signHead.length / FRONT.signHead; i++) {
      const at = Array.from(signSpot.subarray(i * FRONT.signSpot, (i + 1) * FRONT.signSpot));
      if (Math.hypot(at[0] + ox - focus.x, at[2] + oz - focus.z) > this.reach) continue;
      const [wall, , trade, text] = signHead.subarray(i * FRONT.signHead, (i + 1) * FRONT.signHead);
      const [, , floors, cover] = frontHead.subarray(wall * FRONT.head);
      const height = (frontLevel[wall * FRONT.level + 1] - frontLevel[wall * FRONT.level + 2]) * UNIT;
      const flat = cover === Cover.Terrace || cover === Cover.ClayTerrace;
      const storey = (flat && height > 4.1 ? height - PARAPET : height) / Math.max(floors, 1);
      const words = view.data.signs[text];
      if (!words) continue;
      const wide = Math.min(Math.max(at[4] - 0.4, 1.4), 4.4);
      const up = Math.min(storey - 0.42, 3.15);
      const board = place(at, 0, up, [wide, wide / 8, 0.07]);
      boards.signs.push({ key: `${trade}:${words}`, paint: paintSign(words, trade), ...board });
    }
  }

  dispose(): void {
    for (const flock of Object.values(this.flocks)) flock.dispose();
    for (const boards of [this.signs, this.numbers, this.plates]) boards.dispose();
  }
}

interface Near extends Board {
  away: number;
}

const BLOOMS = ["#c8202f", "#d8456a", "#e26a86", "#f1e9ea", "#b01e4a"];
const CLOTHS = ["#3f6b4d", "#c89a5c", "#9c4336", "#d9cfb8", "#35506e", "#e8dfc9"];

/** Every piece: its shape, how many copies fit and whether it casts a shadow. */
const COPIES = {
  balcony: [pieces.balcony, 2600, true],
  parapet: [pieces.parapet, 900, true],
  bay: [pieces.bay, 300, true],
  grille: [pieces.grille, 3400, true],
  awning: [pieces.awning, 700, true],
  conditioner: [pieces.conditioner, 500, true],
  pot: [pieces.pot, 1500, true],
  coping: [pieces.coping, 1600, true],
  cornice: [pieces.cornice, 900, true],
  eave: [pieces.eave, 7000, true],
  pipe: [pieces.pipe, 900, false],
  lantern: [pieces.wallLantern, 400, true],
  doorstep: [pieces.doorstep, 900, false],
} as const;
