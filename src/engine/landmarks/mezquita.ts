/**
 * The Mezquita-Catedral: the hall of columns and red and white arches, which can be walked, its mihrab, the
 * doors of its façades, the battlements and the bell tower. The nineteen naves are where OpenStreetMap maps
 * them; the outer walls, the cathedral and the roofs are ordinary volumes of the world.
 */
import { BufferGeometry, Matrix4, Vector3 } from "three";

import { GOLD, IRON, Kit, LAMP, MARBLE, PALE_STONE, STONE, Stuff, type Finish } from "../kit";
import { archHole, polygon, rectangle, voussoir } from "./shapes";
import { gameY, type Site } from "./site";

/** The south-west corner and the axes of the building: u to the east, v to the north. */
const CORNER = { x: -16.1, z: -26.6 } as const;
const U = { x: 0.88, z: -0.4748 } as const;
const V = { x: -0.4748, z: -0.88 } as const;
const TURN = Math.atan2(-U.z, U.x);
/** The rows of columns that separate the naves, from west to east. */
const ROWS = [
  8.7, 14.9, 22, 28.9, 35.8, 43.6, 50.6, 57.6, 64.2, 71.3, 77.2, 83.7, 89.7, 96.1, 102.2, 108.4, 114.8, 120.6,
];
const EDGES = [1.5, ...ROWS, 127.4];
const DEEP = { from: 2.6, to: 115.7 };
const BAYS = 36;
const BAY = (DEEP.to - DEEP.from) / BAYS;
const FLOOR = gameY(104.15);
const CEILING = 9.1;

const RED: Finish = { colour: "#a4402c" };
const CREAM: Finish = { colour: "#e2cda2" };
const CEDAR: Finish = { colour: "#5b3a22" };

const at = (u: number, v: number): [x: number, z: number] => [
  CORNER.x + u * U.x + v * V.x,
  CORNER.z + u * U.z + v * V.z,
];

/** Places something built around the origin, whose x axis goes along the row of columns (v). */
function along(u: number, v: number, y: number): Matrix4 {
  const [x, z] = at(u, v);
  return new Matrix4().makeRotationY(TURN + Math.PI / 2).setPosition(x, y, z);
}

/** Places something whose x axis goes across the naves (u). */
function across(u: number, v: number, y: number): Matrix4 {
  const [x, z] = at(u, v);
  return new Matrix4().makeRotationY(TURN).setPosition(x, y, z);
}

function stripes(
  kit: Kit,
  centre: number,
  spring: number,
  inner: number,
  outer: number,
  count: number,
  depth: number,
  extra = 0,
): void {
  for (let i = 0; i < count; i++) {
    const angle = (k: number) => -extra + ((Math.PI + extra * 2) * k) / count;
    kit.add(voussoir(centre, spring, inner, outer, angle(i), angle(i + 1), depth), i % 2 ? CREAM : RED);
  }
}

/** A column with its capital, the pier over it and the two arches that take it to the next one. */
function bay(): BufferGeometry {
  const half = BAY / 2;
  const kit = new Kit()
    .cylinder(0, 0, 0, 0.27, 0.3, 0.16, MARBLE, 10)
    .cylinder(0, 0.16, 0, 0.185, 0.215, 2.45, { colour: "#a8938a", stuff: Stuff.Marble }, 10)
    .lathe(
      0,
      2.6,
      0,
      [
        [0.19, 0],
        [0.2, 0.08],
        [0.29, 0.4],
        [0.33, 0.48],
      ],
      { colour: "#cfc3ac", stuff: Stuff.Marble },
      8,
    )
    .box(0, 3.08, 0, 0.7, 0.14, 0.7, { colour: "#cfc3ac", stuff: Stuff.Marble })
    .box(0, 3.2, 0, 0.56, 2.55, 0.6, CREAM)
    .box(0, 5.75, 0, 0.8, 0.16, 0.74, CREAM);
  // Horseshoe below, round above; between both, air.
  stripes(kit, half, 3.62, half - 0.36, half + 0.02, 11, 0.44, 0.32);
  stripes(kit, half, 5.95, half - 0.34, half + 0.16, 13, 0.62);
  // The wall over the upper arch.
  const spandrel = rectangle(0, 5.9, BAY, CEILING + 0.3);
  spandrel.holes.push(archHole(half, 5.9, 5.95, half + 0.12));
  kit.extrude(spandrel, 0.6, CREAM);
  return kit.build();
}

function hallCeiling(width: number): BufferGeometry {
  const kit = new Kit().box(BAY / 2, CEILING, 0, BAY, 0.1, width, CEDAR);
  kit.box(BAY * 0.25, CEILING - 0.16, 0, 0.2, 0.2, width, { colour: "#7a4e2b" });
  kit.box(BAY * 0.75, CEILING - 0.16, 0, 0.2, 0.2, width, { colour: "#7a4e2b" });
  return kit.build();
}

/** One of the bronze lamps that hang between the arches. */
function hangingLamp(): BufferGeometry {
  return new Kit()
    .cylinder(0, 3.4, 0, 0.012, 0.012, CEILING - 3.4, IRON, 4)
    .cylinder(0, 3.3, 0, 0.42, 0.42, 0.05, GOLD, 14)
    .cylinder(0, 3.36, 0, 0.36, 0.3, 0.12, { ...LAMP, stuff: Stuff.Candle }, 12)
    .build();
}

/** Whether there is something built (the cathedral, a chapel) in a spot of the hall. */
function isBuilt(site: Site, u: number, v: number): boolean {
  const [x, z] = at(u, v);
  return site.collision.blocked(x, FLOOR + 2.2, z);
}

export function buildHall(site: Site): void {
  const [cx, cz] = at(64.5, 59.5);
  site.collision.addBlock({
    x: cx,
    z: cz,
    bottom: FLOOR - 12,
    top: FLOOR,
    halfWidth: 63.6,
    halfDepth: 57.6,
    angle: Math.atan2(U.z, U.x),
  });
  const floor = new Kit();
  // The floor, higher than the street of the south side.
  floor.box(cx, FLOOR - 6, cz, 127, 6, 115.2, { colour: "#8f7f73", stuff: Stuff.Marble }, TURN);
  site.place(floor.build(), cx, cz, 400);

  buildEnclosure(site);

  const columns: Matrix4[] = [];
  const lamps: Matrix4[] = [];
  ROWS.forEach((u, row) => {
    for (let i = 0; i < BAYS; i++) {
      const v = DEEP.from + i * BAY;
      const free =
        !isBuilt(site, u, v + 0.05) && !isBuilt(site, u, v + BAY / 2) && !isBuilt(site, u, v + BAY - 0.05);
      if (!free) continue;
      columns.push(along(u, v, FLOOR));
      const [x, z] = at(u, v);
      site.collision.addBlock({ x, z, bottom: FLOOR, top: FLOOR + 5.7, radius: 0.27 });
      if ((i + row * 2) % 5 === 0) {
        const middle = (u + EDGES[row]) / 2;
        if (!isBuilt(site, middle, v)) lamps.push(along(middle, v, FLOOR));
      }
    }
  });
  site.repeat(bay(), columns, cx, cz, 330);
  site.repeat(hangingLamp(), lamps, cx, cz, 260);
  for (let nave = 0; nave + 1 < EDGES.length; nave++) {
    const middle = (EDGES[nave] + EDGES[nave + 1]) / 2;
    const roofs: Matrix4[] = [];
    for (let i = 0; i < BAYS; i++) {
      const v = DEEP.from + i * BAY;
      if (!isBuilt(site, middle, v + BAY / 2)) roofs.push(along(middle, v, FLOOR));
    }
    if (roofs.length) site.repeat(hallCeiling(EDGES[nave + 1] - EDGES[nave]), roofs, cx, cz, 260);
  }
  buildMihrab(site);
  buildCourtSide(site);
}

/** The walls that close the hall on the south, the west and the east, between the towers OSM maps. */
function buildEnclosure(site: Site): void {
  const kit = new Kit();
  const [bottom, top] = [gameY(94), gameY(114)];
  for (const [u, v, w, d] of [
    [64.5, 1.6, 129, 1.6],
    [0.8, 58.5, 1.6, 115],
    [128.1, 58.5, 1.6, 115],
  ]) {
    const [x, z] = at(u, v);
    kit.box(x, bottom, z, w, top - bottom, d, STONE, TURN);
    site.collision.addBlock({
      x,
      z,
      bottom,
      top,
      halfWidth: w / 2,
      halfDepth: d / 2,
      angle: Math.atan2(U.z, U.x),
    });
  }
  site.place(kit.build(), ...at(64, 58), 4000);
}

/** The mihrab: a horseshoe arch of golden mosaic in the wall that looks to the south. */
function buildMihrab(site: Site): void {
  const kit = new Kit();
  const [u, v] = [39.7, DEEP.from + 0.6];
  const place = across(u, v, FLOOR);
  const mosaic: Finish = { colour: "#b98a2e", stuff: Stuff.Metal };
  const panel = rectangle(-3.3, 0, 3.3, 7.6);
  panel.holes.push(archHole(0, 0, 2.6, 1.15, 0.42));
  kit.extrude(panel, 0.3, { colour: "#d8c49a", stuff: Stuff.Marble }, place);
  const ring = new Kit();
  const stones = 19;
  for (let i = 0; i < stones; i++) {
    const extra = Math.asin(0.42);
    const angle = (k: number) => -extra + ((Math.PI + extra * 2) * k) / stones;
    const tone = ["#c7962f", "#7d2f22", "#c7962f", "#2f5c50"][i % 4];
    ring.add(voussoir(0, 3.08, 1.15, 2.25, angle(i), angle(i + 1), 0.44), {
      colour: tone,
      stuff: Stuff.Metal,
    });
  }
  site.place(ring.build().applyMatrix4(place), ...at(u, v), 200);
  // The frame with its inscription and the blind arches on top.
  for (const [x, y, w, h] of [
    [0, 5.75, 5.6, 0.5],
    [-2.65, 0.6, 0.42, 5.2],
    [2.65, 0.6, 0.42, 5.2],
  ]) {
    kit.add(
      new Kit().box(x, y, 0.17, w, h, 0.12, { colour: "#24493f", stuff: Stuff.Metal }).build(),
      { colour: "#24493f", stuff: Stuff.Metal },
      place,
    );
  }
  for (let i = -3; i <= 3; i++) {
    const niche = rectangle(i * 0.82 - 0.36, 6.4, i * 0.82 + 0.36, 7.45);
    niche.holes.push(archHole(i * 0.82, 6.45, 6.95, 0.27, 0.3));
    kit.extrude(niche, 0.46, mosaic, place);
  }
  kit.add(
    new Kit().box(0, 0, -0.6, 2.4, 4.4, 0.2, IRON).build(),
    { colour: "#4a3826", stuff: Stuff.Marble },
    place,
  );
  site.place(kit.build(), ...at(u, v), 200);
}

/** The arches between the hall and the courtyard. */
function buildCourtSide(site: Site): void {
  const kit = new Kit();
  for (let nave = 0; nave + 1 < EDGES.length; nave++) {
    const width = EDGES[nave + 1] - EDGES[nave];
    const middle = (EDGES[nave] + EDGES[nave + 1]) / 2;
    const wall = rectangle(-width / 2, 0, width / 2, 10.1);
    // Most were closed with lattices; the Puerta de las Palmas and some others are open.
    const isOpen = nave % 3 !== 1;
    wall.holes.push(archHole(0, 0, 4.1, width / 2 - 0.85, 0.3));
    const place = across(middle, DEEP.to + 1, FLOOR);
    kit.extrude(wall, 0.9, STONE, place);
    if (!isOpen) {
      const lattice = new Kit();
      for (let x = -width / 2 + 1; x < width / 2 - 0.9; x += 0.35)
        lattice.box(x, 0, 0, 0.09, 5.4, 0.09, CEDAR);
      for (let y = 0.5; y < 6; y += 0.4) lattice.box(0, y, 0, width - 1.7, 0.08, 0.08, CEDAR);
      kit.add(lattice.build(), CEDAR, place);
      const [x, z] = at(middle, DEEP.to + 1);
      site.collision.addBlock({
        x,
        z,
        bottom: FLOOR - 1,
        top: FLOOR + 9,
        halfWidth: width / 2 - 0.6,
        halfDepth: 0.4,
        angle: Math.atan2(U.z, U.x),
      });
    }
  }
  for (const u of EDGES) {
    const [x, z] = at(u, DEEP.to + 1);
    site.collision.addBlock({
      x,
      z,
      bottom: FLOOR - 1,
      top: FLOOR + 9,
      halfWidth: 0.8,
      halfDepth: 0.5,
      angle: Math.atan2(U.z, U.x),
    });
  }
  site.place(kit.build(), ...at(64, DEEP.to), 1500);
}

/** A blind door of the street façades: horseshoe arch of red and white stones inside a frame. */
function facadeDoor(): BufferGeometry {
  const kit = new Kit();
  const wall = rectangle(-3.1, 0, 3.1, 7.4);
  wall.holes.push(archHole(0, 0, 3.1, 1.25, 0.35));
  kit.extrude(wall, 0.24, PALE_STONE);
  const frame = rectangle(-2.7, 2.6, 2.7, 6.2);
  frame.holes.push(archHole(0, 2.6, 3.1, 2.2, 0.35));
  kit.extrude(frame, 0.32, RED);
  const extra = Math.asin(0.35);
  for (let i = 0; i < 15; i++) {
    const angle = (k: number) => -extra + ((Math.PI + extra * 2) * k) / 15;
    kit.add(voussoir(0, 3.54, 1.25, 2.2, angle(i), angle(i + 1), 0.36), i % 2 ? CREAM : RED);
  }
  kit.box(0, 0, -0.08, 2.4, 3.6, 0.12, { colour: "#4a3a2a", stuff: Stuff.Metal });
  for (let i = -3; i <= 3; i++) {
    const niche = rectangle(i * 0.8 - 0.36, 6.3, i * 0.8 + 0.36, 7.25);
    niche.holes.push(archHole(i * 0.8, 6.35, 6.8, 0.25, 0.3));
    kit.extrude(niche, 0.34, CREAM);
  }
  return kit.build();
}

/** The ways into the courtyard: the Puerta del Perdón, by the tower, and the Puerta de los Deanes, to the west. */
export function buildGates(site: Site): void {
  const gates = [
    { u: 50.6, v: 177.05, turn: 0, radius: 1.9, spring: 4.1, thick: 0.95 },
    { u: 2.25, v: 153.3, turn: Math.PI / 2, radius: 1.5, spring: 3.1, thick: 0.75 },
  ];
  for (const { u, v, turn, radius, spring, thick } of gates) {
    const [x, z] = at(u, v);
    const y = site.collision.terrainAt(x, z);
    const angle = -(TURN + turn);
    site.open({ x, z, angle, halfWidth: radius, halfDepth: thick, bottom: y, spring: y + spring });
    const [wide, high] = [radius + 1.5, spring + radius + 1.3];
    const wall = rectangle(-wide, -0.5, wide, high);
    wall.holes.push(archHole(0, -0.5, spring, radius));
    const place = new Matrix4().makeRotationY(TURN + turn).setPosition(x, y, z);
    const kit = new Kit().extrude(wall, thick * 2 + 0.3, PALE_STONE, place);
    const stones = new Kit();
    for (let i = 0; i < 17; i++) {
      const angle = (k: number) => (Math.PI * k) / 17;
      stones.add(
        voussoir(0, spring, radius, radius + 0.75, angle(i), angle(i + 1), thick * 2 + 0.44),
        i % 2 ? CREAM : RED,
      );
    }
    for (const side of [-1, 1]) {
      stones.box(side * (wide - 0.15), 0, 0, 0.3, high, thick * 2 + 0.44, STONE);
      // The open leaves, covered in bronze.
      stones.box(side * (radius - 0.06), 0, thick + radius * 0.5, 0.1, spring, radius * 0.95, {
        colour: "#6b5430",
        stuff: Stuff.Metal,
      });
    }
    stones.box(0, high - 0.15, 0, wide * 2 + 0.3, 0.35, thick * 2 + 0.6, STONE);
    site.place(kit.build(), x, z, 700);
    site.place(stones.build().applyMatrix4(place), x, z, 700);
  }
}

/** The stepped battlements over the outer walls. */
function merlon(): BufferGeometry {
  const steps: [number, number][] = [];
  for (let i = 0; i < 4; i++) steps.push([-0.56 + i * 0.16, i * 0.27], [-0.56 + i * 0.16, (i + 1) * 0.27]);
  const mirrored = steps.map(([x, y]) => [-x, y] as [number, number]).reverse();
  return new Kit().extrude(polygon([...steps, ...mirrored]), 0.42, STONE).build();
}

export function buildWalls(site: Site, outline: [x: number, z: number][]): void {
  const merlons: Matrix4[] = [];
  const [cx, cz] = at(64, 90);
  outline.forEach(([ax, az], i) => {
    const [bx, bz] = outline[(i + 1) % outline.length];
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 1.6) return;
    const count = Math.floor(length / 1.35);
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count;
      const [x, z] = [ax + (bx - ax) * t, az + (bz - az) * t];
      merlons.push(
        new Matrix4().makeRotationY(Math.atan2(-(bz - az), bx - ax)).setPosition(x, gameY(114), z),
      );
    }
  });
  site.repeat(merlon(), merlons, cx, cz, 900);

  const doors: Matrix4[] = [];
  const spots: [u: number, v: number, turn: number][] = [];
  for (const v of [14, 30, 46, 62, 78, 94]) spots.push([-0.15, v, -Math.PI / 2], [128.9, v + 3, Math.PI / 2]);
  for (const [u, v, turn] of spots) {
    const [x, z] = at(u, v);
    // Out of the façade until the street, wherever the wall ends.
    const out = { x: U.x * Math.sign(u - 60), z: U.z * Math.sign(u - 60) };
    let reach = -3;
    while (reach < 5 && site.collision.blocked(x + out.x * reach, gameY(107), z + out.z * reach))
      reach += 0.05;
    const [px, pz] = [x + out.x * (reach + 0.05), z + out.z * (reach + 0.05)];
    const ground = site.collision.terrainAt(px + out.x, pz + out.z);
    if (reach >= 5) continue;
    doors.push(new Matrix4().makeRotationY(TURN + turn).setPosition(px, ground, pz));
  }
  site.repeat(facadeDoor(), doors, cx, cz, 700);
}

/** The bell tower that wraps the old minaret, 54 m tall, with Saint Raphael on top. */
export function buildTower(site: Site, x: number, z: number, ground: number): void {
  const kit = new Kit();
  const y = gameY(ground) - 1;
  const stage = (from: number, to: number, side: number, finish = PALE_STONE) =>
    kit.box(x, y + from, z, side, to - from, side, finish, TURN);
  const cornice = (height: number, side: number) => {
    kit.box(x, y + height, z, side + 0.7, 0.4, side + 0.7, STONE, TURN);
    kit.box(x, y + height + 0.4, z, side + 1.3, 0.35, side + 1.3, PALE_STONE, TURN);
  };
  stage(0, 23, 11.4, STONE);
  cornice(22.6, 11.4);
  openings(kit, x, z, y, [23.4, 32], 10, 2);
  cornice(32, 10);
  openings(kit, x, z, y, [32.8, 39.5], 8.2, 1);
  cornice(39.5, 8.2);
  stage(40.2, 43.5, 5.6);
  openings(kit, x, z, y, [40.2, 44.5], 5.6, 1);
  cornice(44.5, 5.6);
  kit.lathe(
    x,
    y + 45.2,
    z,
    [
      [2.5, 0],
      [2.5, 1.6],
      [2.8, 1.7],
      [2.5, 1.9],
      [2.2, 3],
      [1.4, 4.1],
      [0.5, 4.7],
      [0.5, 5.3],
      [0, 5.4],
    ],
    PALE_STONE,
    8,
  );
  for (const [du, dv] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ]) {
    const corner = (side: number): [number, number] => [
      x + (U.x * du + V.x * dv) * side,
      z + (U.z * du + V.z * dv) * side,
    ];
    for (const [side, height] of [
      [5.2, 23.3],
      [4.3, 32.7],
    ]) {
      const [px, pz] = corner(side);
      kit.lathe(
        px,
        y + height,
        pz,
        [
          [0.4, 0],
          [0.4, 0.8],
          [0.2, 1],
          [0.32, 1.5],
          [0.05, 2.4],
          [0, 2.7],
        ],
        PALE_STONE,
        8,
      );
    }
  }
  angel(kit, x, y + 50.4, z, 1.25);
  kit.box(x, y + 30.4, z, 0.1, 0.1, 6, IRON, TURN);
  site.place(kit.build(), x, z, 6000);
  site.collision.addBlock({
    x,
    z,
    bottom: y - 3,
    top: y + 40,
    halfWidth: 5.7,
    halfDepth: 5.7,
    angle: Math.atan2(U.z, U.x),
  });
}

/** The four sides of a belfry with arched openings and its bells. */
function openings(
  kit: Kit,
  x: number,
  z: number,
  y: number,
  [from, to]: [number, number],
  side: number,
  count: number,
): void {
  const wide = side / count;
  const radius = Math.min(wide * 0.24, 1.15);
  for (let face = 0; face < 4; face++) {
    const wall = rectangle(-side / 2, 0, side / 2, to - from);
    for (let i = 0; i < count; i++) {
      wall.holes.push(archHole(-side / 2 + wide * (i + 0.5), 0.9, (to - from) * 0.62, radius));
    }
    const turn = TURN + (face * Math.PI) / 2;
    const out = side / 2 - 0.4;
    const matrix = new Matrix4()
      .makeRotationY(turn)
      .setPosition(x + Math.sin(turn) * out, y + from, z + Math.cos(turn) * out);
    kit.extrude(wall, 0.8, PALE_STONE, matrix);
    for (let i = 0; i < count; i++) {
      const spot = new Vector3(-side / 2 + wide * (i + 0.5), (to - from) * 0.36, -0.9).applyMatrix4(matrix);
      kit.lathe(
        spot.x,
        spot.y,
        spot.z,
        [
          [0.62, 0],
          [0.5, 0.25],
          [0.36, 0.8],
          [0.2, 1.05],
          [0, 1.1],
        ],
        { colour: "#5d5136", stuff: Stuff.Metal },
        10,
      );
    }
  }
}

/** Saint Raphael, the city's keeper, who also crowns the triumphs: robe, wings and staff. */
export function angel(kit: Kit, x: number, y: number, z: number, size: number, finish = GOLD): void {
  const s = size;
  kit
    .lathe(
      x,
      y,
      z,
      [
        [0.42 * s, 0],
        [0.36 * s, 0.5 * s],
        [0.24 * s, 1.15 * s],
        [0.27 * s, 1.5 * s],
        [0.1 * s, 1.72 * s],
      ],
      finish,
      10,
    )
    .sphere(x, y + 1.86 * s, z, 0.15 * s, finish, 1.15, 8)
    .bar([x + 0.42 * s, y + 0.1 * s, z], [x + 0.42 * s, y + 2.2 * s, z], 0.03 * s, finish)
    .bar([x + 0.2 * s, y + 1.45 * s, z], [x + 0.42 * s, y + 1.2 * s, z], 0.06 * s, finish);
  for (const side of [-1, 1]) {
    const wing = polygon([
      [0, 1.5 * s],
      [side * 0.5 * s, 2 * s],
      [side * 0.72 * s, 1.5 * s],
      [side * 0.55 * s, 0.6 * s],
      [side * 0.12 * s, 1.05 * s],
    ]);
    kit.extrude(wing, 0.06 * s, finish, new Matrix4().setPosition(x, y, z - 0.2 * s));
  }
}
