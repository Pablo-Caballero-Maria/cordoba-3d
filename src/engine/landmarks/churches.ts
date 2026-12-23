/**
 * The parish churches Fernando III founded after 1236, and San Pablo. Their plans come from OpenStreetMap and their
 * naves, eaves and towers from the heights of the national plan; the fronts are drawn after their photographs.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  Matrix4,
  TorusGeometry,
  Vector3,
  type Shape,
} from "three";

import { IRON, type Kit, PALE_STONE, STONE, Stuff, type Finish } from "../kit";
import { archHole, archPoints, polygon, rectangle, voussoir } from "./shapes";
import { gameY, type LandmarkRecord, type Site } from "./site";

/** Metres. `u` goes from the front to the apse, `v` to the right of who walks in, and heights from the ground. */
interface Church {
  /** The middle of the front, and where one looks when going in, in degrees (90 = east, 180 = north). */
  at: [x: number, z: number];
  yaw: number;
  nave: { from: number; to: number; long: number; eaves: number; ridge: number };
  /** Outer wall of each aisle, and the heights where its roof starts and ends. */
  aisles: [Aisle, Aisle];
  apse: { long: number; half: number; high: number };
  /** Chapels and vestries: u0, u1, v0, v1, height. */
  rooms: [number, number, number, number, number][];
  tower?: Tower;
  /** Radius of the rose window, and the height of its centre. */
  rose?: [radius: number, height: number];
  door: "gothic" | "classic" | "porch" | "plain";
  walls?: Finish;
}

interface Aisle {
  wall: number;
  high: number;
  low: number;
}

interface Tower {
  u: number;
  v: number;
  size: number;
  /** Top of the shaft and of the belfry. */
  shaft: number;
  high: number;
  kind: "square" | "turned" | "octagon";
}

const TILE: Finish = { colour: "#a8765a", stuff: Stuff.Tiles };
const DOOR: Finish = { colour: "#3c2416" };
const PANE: Finish = { colour: "#141a20", stuff: Stuff.Glass };
const RENDER: Finish = { colour: "#d9c08c" };

export const CHURCHES: Record<string, Church> = {
  "iglesia-san-lorenzo": {
    at: [941, -1160.02],
    yaw: 132.4,
    nave: { from: -6.5, to: 3.5, long: 33.5, eaves: 15.4, ridge: 18.6 },
    aisles: [
      { wall: -8.9, high: 14, low: 12 },
      { wall: 8.9, high: 12.6, low: 9.6 },
    ],
    apse: { long: 11.5, half: 5, high: 14.5 },
    rooms: [
      [22.7, 37.6, -17, -8.9, 8.4],
      [21.5, 33.4, 8.9, 14, 8],
      [33.5, 40.3, 4, 10.3, 7],
      [33.5, 40.4, -11.8, -4, 7],
    ],
    tower: { u: 5, v: -7.4, size: 6.4, shaft: 18.5, high: 25.5, kind: "turned" },
    rose: [3.1, 12.2],
    door: "porch",
  },
  "iglesia-santa-marina": {
    at: [420.84, -1324.44],
    yaw: 119.8,
    nave: { from: -4.8, to: 5, long: 36, eaves: 18, ridge: 21.3 },
    aisles: [
      { wall: -11.2, high: 15.2, low: 11.6 },
      { wall: 11.2, high: 15.2, low: 11.6 },
    ],
    apse: { long: 14.6, half: 4.9, high: 15.8 },
    rooms: [
      [20.8, 32.7, -18.9, -11.2, 9],
      [26.2, 32.5, 11.2, 26, 7.5],
      [40.8, 41.8, 11.2, 26, 7.5],
      [32.5, 40.8, 17.8, 26, 7.5],
      [36, 46.5, -10.1, -4, 9.5],
      [36, 46.7, 4, 10.8, 9.5],
    ],
    tower: { u: 36.6, v: 13.6, size: 8.2, shaft: 20, high: 28.5, kind: "square" },
    rose: [1.9, 13.4],
    door: "gothic",
  },
  "iglesia-san-miguel": {
    at: [8.96, -897.93],
    yaw: 102.8,
    nave: { from: -4.8, to: 4.8, long: 28.5, eaves: 14.6, ridge: 17.4 },
    aisles: [
      { wall: -11.2, high: 12.4, low: 9 },
      { wall: 11.2, high: 12.4, low: 9 },
    ],
    apse: { long: 6.6, half: 4.3, high: 13.4 },
    rooms: [
      [13.1, 21.6, 11.2, 16, 8],
      [16, 29.3, -15, -11.2, 5],
    ],
    tower: { u: 17.4, v: -11.6, size: 4.6, shaft: 14.6, high: 20.4, kind: "square" },
    rose: [2.5, 10.6],
    door: "gothic",
  },
  "iglesia-san-nicolas": {
    at: [-240.85, -741.08],
    yaw: 101.8,
    nave: { from: -1.4, to: 8.4, long: 15.5, eaves: 16.4, ridge: 19.2 },
    aisles: [
      { wall: -14.6, high: 13.2, low: 9.4 },
      { wall: 16.9, high: 14, low: 9.4 },
    ],
    apse: { long: 10.4, half: 5, high: 14 },
    rooms: [
      [10, 21.4, 16.9, 23.2, 9],
      [15.5, 24, 8, 16.9, 10],
      [15.5, 25.5, -13.2, -4.5, 9.6],
    ],
    tower: { u: 2.6, v: -12.6, size: 7, shaft: 18.6, high: 26.4, kind: "octagon" },
    door: "plain",
    walls: RENDER,
  },
  "iglesia-san-pablo": {
    at: [353.3, -829.29],
    yaw: 92.2,
    nave: { from: -5.2, to: 5.2, long: 46, eaves: 15.7, ridge: 18.6 },
    aisles: [
      { wall: -11.3, high: 14.2, low: 12.2 },
      { wall: 11.3, high: 14.2, low: 11 },
    ],
    apse: { long: 15.6, half: 4.8, high: 14.6 },
    rooms: [
      [12.1, 28.8, -32, -11.3, 13.5],
      [28.9, 44.5, -17.9, -11.3, 10],
      [46, 57.4, -10.7, -4, 11.5],
      [46, 57.5, 4, 11.3, 11.5],
    ],
    tower: { u: 48, v: 11.6, size: 4.8, shaft: 18, high: 25.5, kind: "square" },
    rose: [3.2, 13.4],
    door: "classic",
  },
  "iglesia-magdalena": {
    at: [908.63, -815.91],
    yaw: 101,
    nave: { from: -3.6, to: 4.6, long: 25, eaves: 11.6, ridge: 13.9 },
    aisles: [
      { wall: -8.3, high: 9.6, low: 6.8 },
      { wall: 8.4, high: 10.2, low: 7.4 },
    ],
    apse: { long: 9, half: 4, high: 11.6 },
    rooms: [
      [17.1, 24.5, -12.5, -8.3, 8],
      [25, 30.5, -7.8, -3.4, 7.4],
    ],
    tower: { u: 28.4, v: 7.4, size: 4.6, shaft: 13, high: 19, kind: "square" },
    rose: [1.5, 9.2],
    door: "gothic",
  },
  "iglesia-san-pedro": {
    at: [659.79, -524.68],
    yaw: 91.8,
    nave: { from: -3.4, to: 8, long: 34.5, eaves: 18, ridge: 21.4 },
    aisles: [
      { wall: -11.7, high: 13.8, low: 8.8 },
      { wall: 11.7, high: 14.6, low: 11 },
    ],
    apse: { long: 9, half: 5.6, high: 16.6 },
    rooms: [
      [20.6, 27, 11.7, 19.5, 13],
      [34.5, 50.3, 6.6, 16.8, 7.5],
      [34.5, 43.3, -10.8, -4, 8],
    ],
    tower: { u: 31.2, v: 15.4, size: 7, shaft: 18.4, high: 26, kind: "square" },
    rose: [2.3, 14],
    door: "classic",
  },
  "iglesia-santiago": {
    at: [877.72, -430.47],
    yaw: 83.6,
    nave: { from: -4.2, to: 5.6, long: 30, eaves: 16.4, ridge: 19.6 },
    aisles: [
      { wall: -15.6, high: 14, low: 8.4 },
      { wall: 15.4, high: 14, low: 8.6 },
    ],
    apse: { long: 5.6, half: 4.6, high: 15 },
    rooms: [[30, 44.4, 5, 12.1, 6]],
    tower: { u: 13, v: -12.6, size: 4.2, shaft: 11.4, high: 16.4, kind: "square" },
    rose: [2, 13],
    door: "gothic",
  },
};

/** Builds in the axes of a church: `u` inwards, `v` to the right, `y` up. */
class Mason {
  readonly kit: Kit;
  readonly turn: number;
  private readonly inwards: [number, number];

  constructor(
    private readonly site: Site,
    private readonly church: Church,
    private readonly ground: number,
  ) {
    this.kit = site.kit();
    const yaw = (church.yaw * Math.PI) / 180;
    this.inwards = [Math.sin(yaw), Math.cos(yaw)];
    this.turn = yaw + Math.PI;
  }

  spot(u: number, v: number): [x: number, z: number] {
    const [fx, fz] = this.inwards;
    return [this.church.at[0] + fx * u - fz * v, this.church.at[1] + fz * u + fx * v];
  }

  /** Where a shape drawn on x-y goes: x to the right and z towards who looks at the front; `quarter` turns it. */
  place(u: number, v: number, y: number, quarter = 0): Matrix4 {
    const [x, z] = this.spot(u, v);
    return new Matrix4().makeRotationY(this.turn + quarter).setPosition(x, this.ground + y, z);
  }

  box(u: number, v: number, y: number, long: number, wide: number, high: number, finish: Finish): void {
    const [x, z] = this.spot(u, v);
    this.kit.box(x, this.ground + y, z, wide, high, long, finish, this.turn);
  }

  /** Keeps people out of a box. */
  solid(u0: number, u1: number, v0: number, v1: number, top: number): void {
    const [x, z] = this.spot((u0 + u1) / 2, (v0 + v1) / 2);
    const bottom = this.ground - 3;
    const angle = Math.atan2(this.inwards[1], this.inwards[0]);
    this.site.collision.addBlock({
      x,
      z,
      bottom,
      top: this.ground + top,
      halfWidth: (u1 - u0) / 2,
      halfDepth: (v1 - v0) / 2,
      angle,
    });
  }

  /** A slab of roof between two edges that run inwards. */
  slope(u0: number, u1: number, a: [v: number, y: number], b: [v: number, y: number]): void {
    const thick = 0.22;
    const slab = polygon([a, b, [b[0], b[1] + thick], [a[0], a[1] + thick]]);
    this.kit.extrude(slab, u1 - u0, TILE, this.place((u0 + u1) / 2, 0, 0));
  }

  /** A box with a hipped roof of tiles. */
  room([u0, u1, v0, v1, high]: readonly number[], finish: Finish): void {
    const [u, v, long, wide] = [(u0 + u1) / 2, (v0 + v1) / 2, u1 - u0, v1 - v0];
    this.box(u, v, -2, long, wide, high + 2, finish);
    this.box(u, v, high - 0.3, long + 0.3, wide + 0.3, 0.3, PALE_STONE);
    this.hip(u, v, high, long + 0.6, wide + 0.6, Math.min(long, wide) * 0.24);
    this.solid(u0, u1, v0, v1, high);
  }

  /** Four slopes that meet over the middle. */
  hip(u: number, v: number, y: number, long: number, wide: number, rise: number): void {
    const cone = new CylinderGeometry(0, Math.SQRT1_2, 1, 4, 1, true).rotateY(Math.PI / 4);
    cone.scale(wide, rise, long).translate(0, rise / 2, 0);
    // The faces of a cone are smooth; those of a roof are flat.
    const flat = cone.toNonIndexed();
    flat.computeVertexNormals();
    this.kit.add(flat, TILE, this.place(u, v, y));
  }

  /** A narrow window with an arch, on a wall that looks sideways (`side` is -1 or 1) or to the front (0). */
  lancet(u: number, v: number, y: number, wide: number, high: number, side: number): void {
    const place = this.place(u, v, y, (side * Math.PI) / 2);
    const frame = polygon([[-wide / 2 - 0.18, -0.15], [wide / 2 + 0.18, -0.15], ...pointed(wide / 2 + 0.18, high - wide / 2)]); // prettier-ignore
    frame.holes.push(hole(wide / 2, 0, high - wide / 2));
    this.kit.extrude(frame, 0.24, PALE_STONE, place);
    const pane = polygon([[-wide / 2, 0], [wide / 2, 0], ...pointed(wide / 2, high - wide / 2)]); // prettier-ignore
    this.kit.extrude(pane, 0.06, PANE, place);
  }
}

/** Outline of a pointed arch, from its right foot to its left one. */
function pointed(half: number, spring: number, steps = 6): [number, number][] {
  const points: [number, number][] = [];
  const radius = half * 1.5;
  const reach = Math.acos((radius - half) / radius);
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * reach;
    points.push([half - radius + Math.cos(angle) * radius, spring + Math.sin(angle) * radius]);
  }
  return [
    ...points,
    ...points
      .slice(0, -1)
      .reverse()
      .map(([x, y]) => [-x, y] as [number, number]),
  ];
}

function hole(half: number, bottom: number, spring: number): Shape {
  return polygon([[-half, bottom], [half, bottom], ...pointed(half, spring)]); // prettier-ignore
}

const circle = (radius: number, y: number, x = 0, sides = 32): Shape =>
  polygon(
    Array.from({ length: sides }, (_, i) => {
      const angle = -(i / sides) * Math.PI * 2;
      return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius] as const;
    }),
  );

/** A wheel of stone: two rings joined by little columns, with a row of arches between them. */
function rose(mason: Mason, u: number, v: number, y: number, radius: number): void {
  const { kit } = mason;
  const ring = (size: number, tube: number, out: number): void => {
    kit.add(new TorusGeometry(size, tube, 6, 40), PALE_STONE, mason.place(u - out, v, y));
  };
  ring(radius * 1.12, radius * 0.1, 0.12);
  ring(radius * 0.99, radius * 0.06, 0);
  ring(radius * 0.24, radius * 0.05, 0);
  const petals = radius > 2.2 ? 16 : 12;
  for (let i = 0; i < petals; i++) {
    const angle = (i / petals) * Math.PI * 2;
    const spoke = new Matrix4().makeRotationZ(angle).setPosition(0, 0, 0);
    const place = mason.place(u, v, y).multiply(spoke);
    kit.extrude(rectangle(radius * 0.24, -radius * 0.022, radius * 0.72, radius * 0.022), 0.2, PALE_STONE, place); // prettier-ignore
    const next = angle + Math.PI / petals;
    kit.add(
      new TorusGeometry(radius * 0.7 * Math.sin(Math.PI / petals), radius * 0.03, 5, 14),
      PALE_STONE,
      mason
        .place(u, v, y)
        .multiply(
          new Matrix4().setPosition(Math.cos(next) * radius * 0.79, Math.sin(next) * radius * 0.79, 0),
        ),
    );
  }
  kit.add(
    new CylinderGeometry(radius, radius, 0.05, 32).rotateX(Math.PI / 2),
    PANE,
    mason.place(u + 0.25, v, y),
  );
}

/** Rings of stone around a door, each further in than the one before. */
function gothicDoor(mason: Mason, u: number, v: number, half: number, spring: number): void {
  const { kit } = mason;
  for (let i = 0; i < 4; i++) {
    const [inner, outer] = [half + i * 0.3, half + (i + 1) * 0.3];
    const ring = polygon([[inner, 0], [outer, 0], ...pointed(outer, spring), [-outer, 0], [-inner, 0], ...pointed(inner, spring).reverse()]); // prettier-ignore
    kit.extrude(ring, 0.4, i % 2 ? STONE : PALE_STONE, mason.place(u + 0.35 - i * 0.28, v, 0));
  }
  const leaf = polygon([[-half, 0], [half, 0], ...pointed(half, spring)]); // prettier-ignore
  kit.extrude(leaf, 0.12, DOOR, mason.place(u + 0.5, v, 0));
  // The little roof over it, on corbels.
  const top = spring + (half + 1.2) * 1.3;
  mason.box(u - 0.55, v, top, 1.1, (half + 1.6) * 2, 0.22, PALE_STONE);
  for (let i = -4; i <= 4; i++)
    mason.box(u - 0.4, v + (i / 4) * (half + 1.3), top - 0.3, 0.7, 0.22, 0.3, PALE_STONE);
}

/** Doric columns on pedestals, an entablature and a niche between scrolls. */
function classicDoor(mason: Mason, u: number, v: number, half: number, spring: number): void {
  const { kit } = mason;
  const wall = rectangle(-half - 2.6, 0, half + 2.6, spring + half + 1.1);
  wall.holes.push(archHole(0, 0, spring, half));
  kit.extrude(wall, 0.6, PALE_STONE, mason.place(u - 0.2, v, 0));
  for (let i = 0; i < 13; i++) {
    const [from, to] = [(i / 13) * Math.PI, ((i + 1) / 13) * Math.PI];
    kit.add(voussoir(0, spring, half, half + 0.45, from, to, 0.8), i % 2 ? STONE : PALE_STONE, mason.place(u - 0.2, v, 0)); // prettier-ignore
  }
  const leaf = polygon([[-half, 0], [half, 0], ...archPoints(0, spring, half).reverse()]); // prettier-ignore
  kit.extrude(leaf, 0.12, DOOR, mason.place(u + 0.05, v, 0));
  const top = spring + half + 1.1;
  for (const side of [-1, 1])
    for (const x of [half + 0.8, half + 2]) {
      const [cx, cz] = mason.spot(u - 0.85, v + side * x);
      const base = mason.place(0, 0, 0).elements[13];
      kit.box(cx, base, cz, 0.72, 1.2, 0.72, PALE_STONE, mason.turn);
      kit.cylinder(cx, base + 1.2, cz, 0.24, 0.29, top - 1.5, PALE_STONE, 14);
      kit.box(cx, base + top - 0.3, cz, 0.7, 0.3, 0.7, PALE_STONE, mason.turn);
    }
  mason.box(u - 0.6, v, top, 1.3, (half + 2.8) * 2, 0.75, PALE_STONE);
  mason.box(u - 0.7, v, top + 0.75, 1.6, (half + 3.1) * 2, 0.22, PALE_STONE);
  // The second body, with its saint.
  mason.box(u - 0.2, v, top + 0.97, 0.7, 3, 2.7, PALE_STONE);
  kit.extrude(polygon([[-0.55, 0.3], [0.55, 0.3], ...archPoints(0, 1.8, 0.55, 0, 10).reverse()]), 0.06, DOOR, mason.place(u - 0.56, v, top + 0.97)); // prettier-ignore
  const [sx, sz] = mason.spot(u - 0.66, v);
  const base = mason.place(0, 0, top + 1.27).elements[13];
  kit.lathe(sx, base, sz, [[0.3, 0], [0.24, 0.5], [0.26, 1.1], [0.1, 1.3], [0.14, 1.5], [0, 1.68]], PALE_STONE, 10); // prettier-ignore
  kit.extrude(polygon([[-1.9, 0], [1.9, 0], [0, 0.9]]), 0.9, PALE_STONE, mason.place(u - 0.25, v, top + 3.67)); // prettier-ignore
  for (const side of [-1, 1]) {
    const scroll = polygon([[side * 1.5, 0], [side * 3, 0], [side * 2.7, 0.7], [side * 1.9, 1], [side * 1.5, 2.2]]); // prettier-ignore
    kit.extrude(scroll, 0.5, PALE_STONE, mason.place(u - 0.2, v, top + 0.97));
  }
}

/** Three pointed arches before the front, as in San Lorenzo. */
function porch(mason: Mason, wide: [number, number], long: number, high: number): void {
  const [v0, v1] = wide;
  const [middle, bay] = [(v0 + v1) / 2, (v1 - v0) / 3];
  const wall = rectangle(v0 - middle, -2, v1 - middle, high);
  for (const i of [-1, 0, 1]) {
    const opening = hole(bay * 0.36, 0, high * 0.42);
    const moved = opening.getPoints().map((p) => [p.x + i * bay, p.y] as const);
    wall.holes.push(polygon(moved));
  }
  mason.kit.extrude(wall, 0.9, STONE, mason.place(0.45, middle, 0));
  for (const i of [-1.5, -0.5, 0.5, 1.5]) {
    const v = middle + i * bay * 0.97;
    mason.box(-0.45, v, -2, 1, 1, high * 0.8 + 2, STONE);
    mason.box(-0.35, v, high * 0.8, 0.7, 0.7, 0.8, PALE_STONE);
  }
  mason.box(0.4, middle, high, 1.4, v1 - v0 + 0.4, 0.3, PALE_STONE);
  const roof = new Matrix4();
  const slab = polygon([[0, 0.3], [long, 1.2], [long, 1.45], [0, 0.55]]); // prettier-ignore
  mason.kit.extrude(
    slab,
    v1 - v0,
    TILE,
    mason.place(0, middle, high, -Math.PI / 2).multiply(roof.makeScale(-1, 1, 1)),
  );
}

function belfry(mason: Mason, tower: Tower, from: number, to: number, size: number, turned: number): void {
  const { kit } = mason;
  const high = to - from;
  for (let face = 0; face < 4; face++) {
    const quarter = turned + (face * Math.PI) / 2;
    const wall = rectangle(-size / 2, 0, size / 2, high);
    const twin = size > 5;
    for (const x of twin ? [-size * 0.2, size * 0.2] : [0])
      wall.holes.push(archHole(x, high * 0.14, high * 0.58, twin ? size * 0.13 : size * 0.19));
    const out = new Matrix4().makeTranslation(0, 0, size / 2 - 0.3);
    kit.extrude(wall, 0.6, STONE, mason.place(tower.u, tower.v, from, quarter).multiply(out));
    // A bell under each arch.
    for (const x of twin ? [-size * 0.2, size * 0.2] : [0]) {
      const spot = mason
        .place(tower.u, tower.v, from, quarter)
        .multiply(new Matrix4().makeTranslation(x, 0, size / 2 - 0.7));
      const at = new Vector3().setFromMatrixPosition(spot);
      kit.lathe(at.x, at.y + high * 0.34, at.z, [[0.42, 0], [0.34, 0.16], [0.24, 0.5], [0.16, 0.72], [0, 0.78]], { colour: "#6a5a34", stuff: Stuff.Metal }, 12); // prettier-ignore
    }
  }
  const slab = (y: number, wide: number, thick: number): void => {
    const [x, z] = mason.spot(tower.u, tower.v);
    const base = mason.place(0, 0, y).elements[13];
    kit.box(x, base, z, wide, thick, wide, PALE_STONE, mason.turn + turned);
  };
  slab(from - 0.3, size + 0.7, 0.35);
  slab(from + high * 0.1, size - 0.6, 0.1);
  slab(to, size + 0.8, 0.4);
}

function raiseTower(mason: Mason, tower: Tower): void {
  const { kit } = mason;
  const { u, v, size, shaft, high, kind } = tower;
  const [x, z] = mason.spot(u, v);
  const at = (y: number): number => mason.place(0, 0, y).elements[13];
  mason.solid(u - size / 2, u + size / 2, v - size / 2, v + size / 2, high);
  const finial = (y: number): void => {
    kit.bar([x, at(y), z], [x, at(y) + 1.5, z], 0.05, IRON);
    kit.box(x, at(y) + 1, z, 0.6, 0.07, 0.07, IRON, mason.turn);
  };
  if (kind === "octagon") {
    // The tower of San Nicolás: a crown of corbels, battlements and a smaller body for the bells.
    const eight = (radius: number, from: number, to: number, finish: Finish, top = radius): void => {
      const body = new CylinderGeometry(top, radius, to - from, 8, 1).rotateY(Math.PI / 8).toNonIndexed();
      body.computeVertexNormals();
      kit.add(body, finish, new Matrix4().makeRotationY(mason.turn).setPosition(x, at((from + to) / 2), z));
    };
    const radius = size / 2 / Math.cos(Math.PI / 8);
    mason.box(u, v, -2, size, size, 9, STONE);
    eight(radius, 6.8, shaft - 1.4, STONE);
    eight(radius, shaft - 1.4, shaft, PALE_STONE, radius + 0.55);
    eight(radius + 0.6, shaft, shaft + 1, STONE);
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2 + mason.turn;
      const [px, pz] = [x + Math.cos(angle) * (radius + 0.25), z + Math.sin(angle) * (radius + 0.25)];
      kit.box(px, at(shaft + 1), pz, 0.4, 0.8, 0.75, STONE, -angle);
    }
    eight(radius * 0.62, shaft, high - 1.6, STONE);
    for (let i = 0; i < 4; i++) {
      const arch = polygon([[-0.5, 0], [0.5, 0], ...archPoints(0, 1.7, 0.5, 0, 10).reverse()]); // prettier-ignore
      const out = new Matrix4().makeTranslation(0, 0, radius * 0.62 * Math.cos(Math.PI / 8));
      kit.extrude(arch, 0.12, PANE, mason.place(u, v, shaft + 1.8, (i * Math.PI) / 2).multiply(out));
    }
    eight(radius * 0.72, high - 1.6, high - 1.3, PALE_STONE);
    eight(radius * 0.72, high - 1.3, high, TILE, 0.05);
    finial(high);
    return;
  }
  mason.box(u, v, -2, size, size, shaft + 2, STONE);
  for (const y of [shaft * 0.45, shaft * 0.75])
    mason.box(u, v, y, size + 0.25, size + 0.25, 0.25, PALE_STONE);
  if (kind === "turned") {
    // In San Lorenzo Hernán Ruiz stood a second square on the first, turned an eighth.
    const middle = shaft + (high - shaft) * 0.5;
    belfry(mason, tower, shaft, middle, size * 0.78, Math.PI / 4);
    belfry(mason, tower, middle, high - 1.4, size * 0.56, 0);
    mason.hip(u, v, high - 1.1, size * 0.6, size * 0.6, 1.3);
    finial(high);
    return;
  }
  const top = high - size * 0.28;
  belfry(mason, tower, shaft, top, size * 0.94, 0);
  for (const su of [-1, 1])
    for (const sv of [-1, 1]) {
      const [px, pz] = mason.spot(u + su * size * 0.42, v + sv * size * 0.42);
      kit.lathe(px, at(top + 0.4), pz, [[0.3, 0], [0.3, 0.5], [0.16, 0.6], [0.24, 0.9], [0, 1.4]], PALE_STONE, 8); // prettier-ignore
    }
  kit.cylinder(x, at(top + 0.4), z, size * 0.2, size * 0.2, size * 0.2, STONE, 8);
  kit.lathe(x, at(top + 0.4 + size * 0.2), z, [[size * 0.24, 0], [size * 0.17, size * 0.1], [0, size * 0.16]], PALE_STONE, 8); // prettier-ignore
  finial(top + 0.4 + size * 0.34);
}

/** Half the width of the door, the height where its arch starts, and whether it is pointed. */
function doorway({ door, rose, nave }: Church): [half: number, spring: number, pointed: boolean] | null {
  const low = rose ? rose[1] - rose[0] * 1.2 : nave.eaves;
  if (door === "gothic") return [1.35, Math.min(3.2, low * 0.42), true];
  if (door === "porch") return [1.3, 3, true];
  return door === "classic" ? [1.6, 3.6, false] : null;
}

function body(mason: Mason, church: Church): void {
  const { kit } = mason;
  const { nave, aisles, apse, door } = church;
  const stone = church.walls ?? STONE;
  const [left, right] = aisles;
  const start = door === "porch" ? 4 : 0;
  const centre = (nave.from + nave.to) / 2;
  // The section of the three naves, as long as the church.
  const cut = (up: number): [number, number][] => [
    [left.wall, -2],
    [right.wall, -2],
    [right.wall, right.low + up],
    [nave.to, right.high + up],
    [nave.to, nave.eaves + up],
    [centre, nave.ridge + up],
    [nave.from, nave.eaves + up],
    [nave.from, left.high + up],
    [left.wall, left.low + up],
  ];
  const long = nave.long - start - 1.2;
  kit.extrude(polygon(cut(0)), long, stone, mason.place(start + 1.2 + long / 2, 0, 0));
  // The front stands over the roofs, and is where the rose window opens.
  const front = polygon(cut(0.9));
  if (church.rose) front.holes.push(circle(church.rose[0], church.rose[1], centre));
  const arch = doorway(church);
  if (arch) {
    const [half, spring, pointy] = arch;
    const outline = pointy ? hole(half + 1.18, 0, spring) : archHole(0, 0, spring, half);
    front.holes.push(polygon(outline.getPoints().map((p) => [p.x + centre, p.y] as const)));
  }
  kit.extrude(front, 1.2, stone, mason.place(start + 0.6, 0, 0));
  if (church.rose) rose(mason, start + 0.1, centre, church.rose[1], church.rose[0]);

  const [u0, u1] = [start + 1.2, nave.long];
  mason.slope(u0, u1, [nave.from - 0.5, nave.eaves - 0.15], [centre, nave.ridge]);
  mason.slope(u0, u1, [centre, nave.ridge], [nave.to + 0.5, nave.eaves - 0.15]);
  mason.slope(u0, u1, [left.wall - 0.45, left.low - 0.15], [nave.from, left.high]);
  mason.slope(u0, u1, [nave.to, right.high], [right.wall + 0.45, right.low - 0.15]);

  // Corbels under the eaves, and a window for each bay.
  const bays = Math.max(3, Math.round(nave.long / 6.4));
  for (const [side, wall, low] of [
    [-1, left.wall, left.low],
    [1, right.wall, right.low],
  ] as const) {
    const edge = side < 0 ? nave.from : nave.to;
    const high = side < 0 ? left.high : right.high;
    for (let u = u0 + 0.6; u < u1; u += 1.1) {
      mason.box(u, edge + side * 0.16, nave.eaves - 0.62, 0.24, 0.34, 0.34, PALE_STONE);
      mason.box(u, wall + side * 0.14, low - 0.6, 0.24, 0.3, 0.32, PALE_STONE);
    }
    for (let i = 0; i < bays; i++) {
      const u = u0 + ((i + 0.5) / bays) * (u1 - u0);
      if (nave.eaves - high > 1.6)
        mason.lancet(u, edge, high + 0.45, 0.7, Math.min(nave.eaves - high - 0.9, 2.4), side);
      mason.lancet(u, wall, low * 0.42, 0.75, Math.min(low * 0.36, 3.4), side);
    }
  }

  // Buttresses hold the front where the naves meet.
  if (door !== "plain") {
    const deep = door === "gothic" ? 1.7 : 0.7;
    for (const [v, high] of [
      [nave.from, nave.eaves - 0.6],
      [nave.to, nave.eaves - 0.6],
      [left.wall + 0.6, left.low - 0.5],
      [right.wall - 0.6, right.low - 0.5],
    ] as const) {
      mason.box(start - deep / 2, v, -2, deep, 1.35, high * 0.62 + 2, stone);
      mason.box(start - deep / 3, v, high * 0.62, deep * 0.66, 1.25, high * 0.38, stone);
      mason.hip(start - deep / 3, v, high, deep * 0.66, 1.25, 1);
    }
  }

  // Half an octagon closes the head of the nave.
  const { half } = apse;
  const plan = ([[0, -half], [apse.long * 0.55, -half], [apse.long, -half * 0.42], [apse.long, half * 0.42], [apse.long * 0.55, half], [0, half]] as const).map(([u, v]) => [v + centre, u] as const); // prettier-ignore
  const flat = new Matrix4().makeRotationX(-Math.PI / 2);
  const stand = (y: number, thick: number, grow: number, finish: Finish): void => {
    const shape = polygon(plan.map(([v, u]) => [centre + (v - centre) * grow, u * grow] as const));
    kit.extrude(shape, thick, finish, mason.place(nave.long, 0, y + thick / 2).multiply(flat));
  };
  stand(-2, apse.high + 2, 1, stone);
  stand(apse.high, 0.3, 1.04, PALE_STONE);
  const rise = Math.min(2.2, nave.ridge - apse.high - 0.4);
  const peak = new Vector3(centre, apse.high + rise, 0);
  const roof: number[] = [];
  plan.forEach(([v, u], i) => {
    if (i === plan.length - 1) return;
    const [w, t] = plan[i + 1];
    const grow = (p: number): number => centre + (p - centre) * 1.05;
    roof.push(grow(w), apse.high + 0.3, -t * 1.04, grow(v), apse.high + 0.3, -u * 1.04, peak.x, peak.y, -0.5);
  });
  kit.add(triangles(roof), TILE, mason.place(nave.long, 0, 0));
  for (const [v, u] of plan.slice(1, 5)) {
    mason.box(nave.long + u, v, -2, 0.9, 0.9, apse.high * 0.86 + 2, stone);
    mason.hip(nave.long + u, v, apse.high * 0.86, 0.9, 0.9, 0.8);
  }
  mason.lancet(nave.long + apse.long + 0.02, centre, apse.high * 0.36, 0.7, apse.high * 0.4, 2);

  mason.solid(start, nave.long, left.wall, right.wall, Math.min(left.high, right.high));
  mason.solid(start, nave.long, nave.from, nave.to, nave.eaves);
  mason.solid(nave.long, nave.long + apse.long, centre - half, centre + half, apse.high);
}

function triangles(points: number[]): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(Float32Array.from(points), 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function buildChurch(site: Site, spot: LandmarkRecord): void {
  const church = CHURCHES[spot.id];
  const mason = new Mason(site, church, gameY(spot.ground));
  const centre = (church.nave.from + church.nave.to) / 2;
  body(mason, church);
  for (const room of church.rooms) mason.room(room, church.walls ?? STONE);
  if (church.tower) raiseTower(mason, church.tower);
  const arch = doorway(church);
  if (arch) {
    const [half, spring, pointy] = arch;
    if (pointy) gothicDoor(mason, church.door === "porch" ? 4 : 0, centre, half, spring);
    else classicDoor(mason, 0, centre, half, spring);
  }
  if (church.door === "porch") porch(mason, [church.aisles[0].wall + 5, church.aisles[1].wall], 4.6, 6.4);
  site.place(mason.kit.build(), spot.x, spot.z, 4000);
}
