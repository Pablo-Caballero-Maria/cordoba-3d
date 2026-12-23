/**
 * What sticks out of the façades around the player: iron balconies, grilles, eaves, cornices, drainpipes,
 * awnings, flowerpots, the signs of the shops, the numbers of the portals and the names of the streets.
 * Further away the walls' shader paints what matters, with the same rules (lib/world/openings.ts).
 */
import { Color, Group, Matrix4, Quaternion, Vector3, type MeshStandardMaterial } from "three";

import { TILE_SIZE, UNIT } from "@/lib/world/constants";
import { FRONT } from "@/lib/world/fronts";
import { Bay, bayKind, holeOf, luck, PARAPET, wallSeed, type Wall } from "@/lib/world/openings";
import { Cover, Face, Material, Style, Trait } from "@/lib/world/styles";
import { LOOK } from "@/lib/world/tile";
import { Flock } from "../flock";
import type { SharedUniforms } from "../materials/shared";
import { distanceToTile, type TileView, type World } from "../world";
import { Boards, type Board } from "./boards";
import * as pieces from "./pieces";
import { paintNumber, paintSign, paintStreet } from "./signs";

const UP = new Vector3(0, 1, 0);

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
  turn: number;
  /** Height where it starts to be seen, over a neighbour. */
  low: number;
  cover: number;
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
    this.flocks = Object.fromEntries(
      Object.entries(COPIES).map(([name, [make, most, cast]]) => [
        name,
        new Flock(make(), kit, most, { cast }),
      ]),
    ) as Record<keyof typeof COPIES, Flock>;
    this.signs = new Boards({ width: 512, height: 64, cols: 2, rows: 32 }, shared, 0.8);
    this.numbers = new Boards({ width: 128, height: 96, cols: 8, rows: 10 }, shared, 0);
    this.plates = new Boards({ width: 384, height: 160, cols: 4, rows: 6 }, shared, 0);
    this.group.add(...Object.values(this.flocks).map(({ mesh }) => mesh));
    this.group.add(this.signs.flock.mesh, this.numbers.flock.mesh, this.plates.flock.mesh);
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
    this.matrix.compose(
      this.spot.set(
        front.x + front.dx * along - front.dz * out,
        front.y + up,
        front.z + front.dz * along + front.dx * out,
      ),
      this.spin.setFromAxisAngle(UP, front.turn),
      this.size.set(...scale),
    );
    this.flocks[name].add(this.matrix, colour);
  }

  private dress(view: TileView, focus: Vector3): void {
    const { frontPlan, frontLevel, frontHead, frontOwner, doorHead, signHead } = view.data.fronts;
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
      const length = Math.hypot(bx - ax, bz - az);
      if (Math.hypot(x - focus.x, z - focus.z) - length / 2 > this.reach) continue;
      const [bottom, top, ground] = [0, 1, 2].map((k) => frontLevel[i * FRONT.level + k] * UNIT);
      const [style, seed, floors, cover, bays] = frontHead.subarray(
        i * FRONT.head,
        i * FRONT.head + FRONT.head,
      );
      const height = top - ground;
      const flat = cover === Cover.Terrace || cover === Cover.ClayTerrace;
      const owner = frontOwner[i];
      this.dressWall(
        {
          view,
          owner,
          x,
          y: ground,
          z,
          dx: (bx - ax) / length,
          dz: (bz - az) / length,
          turn: Math.atan2(-(bz - az), bx - ax),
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
      this.colour.setRGB(look[at] / 255, look[at + 1] / 255, look[at + 2] / 255, "srgb").multiplyScalar(gain);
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
      this.hang("coping", front, 0, height, [length + 0.1, 1, 1], tone(4));
      if (front.style === Style.Plaster || (old && chance(20) < 0.5))
        this.hang("cornice", front, 0, body, [length + 0.12, 1, 1], tone(4));
    }
    if (length > 5 && chance(21) < 0.6)
      this.hang("pipe", front, length / 2 - 0.12, low, [1, height - low - 0.15, 1], tone(0, 0.8));
    if (old && length > 6 && chance(22) < 0.4 && low < 1)
      this.hang("lantern", front, (chance(23) - 0.5) * (length - 2), Math.min(3.6, height - 0.7), [1, 1, 1]);

    const storey = body / floors;
    const cell = length / Math.max(bays, 1);
    for (let level = 0; level < floors; level++) {
      if (level * storey + 0.4 < low) continue;
      for (let col = 0; col < bays; col++) {
        const kind = bayKind(front, traits, terraces, col, level, !!doors?.has(col), !!shops?.has(col));
        const [width, tall, sill] = holeOf(kind, front.style, storey, cell);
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
        } else if (level === 0 && traits & Trait.Grilles) {
          this.hang("grille", front, along, foot - 0.06, [width + 0.12, tall + 0.12, 1]);
          if (old && luckOf(5) < 0.12) this.flowers(front, along, foot, width, luckOf, 0.16);
        }
        const cools = kind === Bay.Window || kind === Bay.Balcony;
        if (level > 0 && cools && luckOf(8) < (old ? 0.05 : 0.16) && material !== Material.Ashlar)
          this.hang("conditioner", front, along + width / 2 + 0.55, foot + 0.1, [1, 1, 1]);
      }
    }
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
  grille: [pieces.grille, 2200, true],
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
