/** Towers, triumphs, statues and temples, each built with a few pieces where the maps say they are. */
import { ExtrudeGeometry, Matrix4, Vector3, type BufferGeometry } from "three";

import { BRONZE, GOLD, IRON, Kit, LAMP, MARBLE, PALE_STONE, STONE, Stuff, type Finish } from "../kit";
import { archHole, archPoints, polygon, rectangle } from "./shapes";
import { gameY, pairs, type LandmarkRecord, type Site } from "./site";

type Point = [x: number, z: number];

/** Stands an outline up, from one height to another. */
export function prism(kit: Kit, outline: Point[], bottom: number, top: number, finish: Finish): void {
  const geometry = new ExtrudeGeometry(polygon(outline.map(([x, z]) => [x, -z] as const)), {
    depth: top - bottom,
    bevelEnabled: false,
  });
  kit.add(geometry, finish, new Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, bottom, 0));
}

/** Blocks along the edge of a tower, with gaps between them. An `open` line doesn't go back to its start. */
export function battlements(
  kit: Kit,
  outline: Point[],
  y: number,
  finish: Finish,
  every = 1.5,
  open = false,
): void {
  outline.forEach(([ax, az], i) => {
    if (open && i === outline.length - 1) return;
    const [bx, bz] = outline[(i + 1) % outline.length];
    const length = Math.hypot(bx - ax, bz - az);
    const count = Math.max(1, Math.floor(length / every));
    const turn = Math.atan2(-(bz - az), bx - ax);
    if (length < 0.6) return;
    kit.box((ax + bx) / 2, y - 0.4, (az + bz) / 2, length, 0.8, 0.45, finish, turn);
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count;
      const [x, z] = [ax + (bx - ax) * t, az + (bz - az) * t];
      kit.box(x, y + 0.4, z, Math.min(0.85, length / count - 0.3), 0.85, 0.45, finish, turn);
      kit.add(pyramid(0.6, 0.35), finish, new Matrix4().makeRotationY(turn).setPosition(x, y + 1.25, z));
    }
  });
}

export function pyramid(size: number, height: number): BufferGeometry {
  return new Kit()
    .lathe(
      0,
      0,
      0,
      [
        [size * 0.7, 0],
        [0, height],
      ],
      STONE,
      4,
    )
    .build()
    .rotateY(Math.PI / 4);
}

/** Walls of an outline as solid blocks: enough to keep the player out of a tower. */
export function wallOff(site: Site, outline: Point[], bottom: number, top: number): void {
  outline.forEach(([ax, az], i) => {
    const [bx, bz] = outline[(i + 1) % outline.length];
    const length = Math.hypot(bx - ax, bz - az);
    // Inwards from the wall, so that corners are closed.
    const [nx, nz] = [-(bz - az) / length, (bx - ax) / length];
    const inside = isInside(outline, (ax + bx) / 2 + nx * 0.3, (az + bz) / 2 + nz * 0.3) ? 1 : -1;
    site.collision.addBlock({
      x: (ax + bx) / 2 + nx * inside * 0.7,
      z: (az + bz) / 2 + nz * inside * 0.7,
      bottom,
      top,
      halfWidth: length / 2,
      halfDepth: 0.7,
      angle: Math.atan2(bz - az, bx - ax),
    });
  });
}

export function isInside(outline: Point[], x: number, z: number): boolean {
  let inside = false;
  outline.forEach(([ax, az], i) => {
    const [bx, bz] = outline[(i + 1) % outline.length];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  });
  return inside;
}

export function buildCalahorra(site: Site, spot: LandmarkRecord): void {
  const outline = pairs(spot.outline);
  const [low, top] = [gameY(spot.lowest) - 1, gameY(spot.ground) + 17.5];
  const kit = new Kit();
  prism(kit, outline, low, top, STONE);
  battlements(kit, outline, top, PALE_STONE);
  wallOff(site, outline, low, top);
  site.place(kit.build(), spot.x, spot.z, 5000);
}

/** The Torre de la Malmuerta: an octagon joined by an arch to the wall it guarded. */
export function buildMalmuerta(site: Site, spot: LandmarkRecord): void {
  const y = gameY(spot.ground);
  const kit = new Kit();
  // The octagon is the thick end of the outline; the rest is the arch.
  const points = pairs(spot.outline);
  const [cx, cz] = [spot.x - 4.9, spot.z - 5.4];
  const tower: Point[] = Array.from({ length: 8 }, (_, i) => {
    const angle = (i / 8) * Math.PI * 2 + 0.24;
    return [cx + Math.cos(angle) * 7.4, cz + Math.sin(angle) * 7.4];
  });
  prism(kit, tower, y - 2, y + 20.5, STONE);
  battlements(kit, tower, y + 20.5, PALE_STONE);
  wallOff(site, tower, y - 2, y + 20.5);
  const far = points.reduce((best, p) =>
    Math.hypot(p[0] - cx, p[1] - cz) > Math.hypot(best[0] - cx, best[1] - cz) ? p : best,
  );
  const [dx, dz] = [far[0] - cx, far[1] - cz];
  const length = Math.hypot(dx, dz);
  const wall = rectangle(0, -2, length - 5, 11);
  wall.holes.push(archHole((length - 5) * 0.42, -2, 3.6, 2.4));
  const start: Point = [cx + (dx / length) * 6, cz + (dz / length) * 6];
  kit.extrude(
    wall,
    3.6,
    STONE,
    new Matrix4().makeRotationY(Math.atan2(-dz, dx)).setPosition(start[0], y, start[1]),
  );
  site.place(kit.build(), spot.x, spot.z, 5000);
}

/** The Puerta del Puente: a triumphal arch with pairs of Doric columns on both faces. */
export function buildPuertaPuente(site: Site, spot: LandmarkRecord): void {
  const y = gameY(spot.ground);
  const turn = -spot.angle;
  const kit = new Kit();
  const wide = 16.6;
  const front = rectangle(-wide / 2, 0, wide / 2, 9.6);
  front.holes.push(rectangle(-2.4, 0.02, 2.4, 6.6));
  const matrix = new Matrix4().makeRotationY(turn).setPosition(spot.x, y, spot.z);
  kit.extrude(front, 4.6, PALE_STONE, matrix);
  const spotAt = (x: number, z: number) => new Vector3(x, 0, z).applyMatrix4(matrix);
  for (const face of [-1, 1]) {
    for (const x of [-6.9, -3.7, 3.7, 6.9]) {
      const p = spotAt(x, face * 2.75);
      kit.box(p.x, y, p.z, 1.5, 1.7, 1.5, STONE, turn);
      kit.lathe(
        p.x,
        y + 1.7,
        p.z,
        [
          [0.62, 0],
          [0.55, 0.3],
          [0.54, 2.5],
          [0.44, 5.4],
          [0.58, 5.7],
          [0.6, 5.9],
        ],
        PALE_STONE,
        14,
      );
    }
    const band = spotAt(0, face * 2.5);
    kit.box(band.x, y + 7.6, band.z, wide + 0.8, 1.3, 1.6, PALE_STONE, turn);
    kit.box(band.x, y + 8.9, band.z, wide + 1.5, 0.45, 2.2, STONE, turn);
    // The curved pediment over the middle.
    const pediment = polygon([[-3.6, 0], ...archPoints(0, -1.6, 4, -0).filter(([, py]) => py > 0), [3.6, 0]]);
    kit.extrude(
      pediment,
      1.4,
      PALE_STONE,
      new Matrix4().makeRotationY(turn).setPosition(band.x, y + 9.35, band.z),
    );
    kit.box(spotAt(0, face * 2.4).x, y + 6.7, spotAt(0, face * 2.4).z, 4, 0.8, 0.5, MARBLE, turn);
  }
  kit.box(spot.x, y + 9.6, spot.z, wide * 0.94, 1.5, 3.4, STONE, turn);
  site.place(kit.build(), spot.x, spot.z, 3000);
  const angle = spot.angle;
  for (const x of [-5.35, 5.35]) {
    const p = spotAt(x, 0);
    site.collision.addBlock({
      x: p.x,
      z: p.z,
      bottom: y - 1,
      top: y + 11,
      halfWidth: 2.95,
      halfDepth: 3.3,
      angle,
    });
  }
}

/** The great water wheel in front of the Alcázar. */
export function buildAlbolafia(site: Site, spot: LandmarkRecord): void {
  const outline = pairs(spot.outline);
  const y = gameY(spot.lowest);
  const kit = new Kit();
  // The mill, without the round end where the wheel turns.
  const mill = outline.slice(0, 9);
  prism(kit, mill, y - 4, y + 7.5, STONE);
  battlements(kit, mill, y + 7.5, PALE_STONE, 2);
  wallOff(site, mill, y - 4, y + 7.5);
  const wheelAt: Point = [spot.x - 1.5, spot.z + 9.5];
  const turn = 0.52;
  const wall = rectangle(-6, -4, 6, 8.2);
  wall.holes.push(archHole(0, -4, 3, 3.6));
  const behind = new Matrix4().makeRotationY(turn);
  behind.setPosition(wheelAt[0] - Math.sin(turn) * 2.3, y, wheelAt[1] - Math.cos(turn) * 2.3);
  kit.extrude(wall, 0.9, STONE, behind);
  site.place(kit.build(), spot.x, spot.z, 3000);

  const wood: Finish = { colour: "#6a4a30" };
  const wheel = new Kit();
  const radius = 6.6;
  for (const z of [-0.85, 0.85]) {
    for (let i = 0; i < 32; i++) {
      const angle = (k: number) => (k / 32) * Math.PI * 2;
      const at = (k: number, r: number): [number, number, number] => [
        Math.cos(angle(k)) * r,
        Math.sin(angle(k)) * r,
        z,
      ];
      wheel
        .bar(at(i, radius), at(i + 1, radius), 0.13, wood, 4)
        .bar(at(i, radius * 0.72), at(i + 1, radius * 0.72), 0.09, wood, 4);
      if (i % 2 === 0) wheel.bar([0, 0, z], at(i, radius), 0.08, wood, 4);
    }
  }
  for (let i = 0; i < 32; i++) {
    const angle = (i / 32) * Math.PI * 2;
    const paddle = new Matrix4()
      .makeRotationZ(angle)
      .setPosition(Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
    wheel.add(new Kit().box(0, -0.5, 0, 0.08, 1, 1.9, wood).build(), wood, paddle);
  }
  wheel.bar([0, 0, -2.4], [0, 0, 1.6], 0.3, wood, 8);
  const turning = site.place(wheel.build(), wheelAt[0], wheelAt[1], 1500);
  turning.position.set(wheelAt[0], y + 3.4, wheelAt[1]);
  turning.rotation.order = "YXZ";
  site.animate((time) => turning.rotation.set(0, turn, time * 0.12));
}

/** A triumph of Saint Raphael: a base, a column and the archangel in gold. */
export function buildTriumph(site: Site, spot: LandmarkRecord, height: number, rocky: boolean): void {
  const y = gameY(spot.ground);
  const [x, z] = [spot.x, spot.z];
  const kit = new Kit();
  const scale = height / 27;
  if (rocky) {
    const outline = pairs(spot.outline);
    prism(kit, outline, y - 0.5, y + 0.55, PALE_STONE);
    kit.lathe(
      x,
      y + 0.5,
      z,
      [
        [3.3, 0],
        [2.9, 1.2],
        [3, 1.8],
        [2.1, 3.4],
        [2.3, 4.2],
        [1.7, 5.6],
        [1.9, 6.4],
        [1.6, 7],
      ],
      MARBLE,
      7,
    );
    kit.box(x, y + 7.3, z, 3.4, 4.4, 3.4, PALE_STONE, 0.4).box(x, y + 11.6, z, 4, 0.5, 4, STONE, 0.4);
    kit.lathe(
      x,
      y + 12,
      z,
      [
        [1.3, 0],
        [1.05, 0.4],
        [0.86, 0.8],
        [0.72, 8.4],
        [1, 8.9],
        [1.15, 9.6],
      ],
      MARBLE,
      14,
    );
    kit.box(x, y + 21.6, z, 2.2, 0.5, 2.2, STONE, 0.4);
    site.stand("archangel", GOLD, { x, y: y + 22.1, z, size: 2.2, turn: 0, reach: 2000 });
    site.collision.addBlock({ x, z, bottom: y - 1, top: y + 8, radius: 3.4 });
  } else {
    kit.cylinder(x, y, z, 2.2 * scale + 0.5, 2.3 * scale + 0.6, 0.5, PALE_STONE, 8);
    kit.box(x, y + 0.5, z, 2.3 * scale + 0.4, 5 * scale, 2.3 * scale + 0.4, PALE_STONE);
    kit.box(x, y + 0.5 + 5 * scale, z, 2.7 * scale + 0.4, 0.35, 2.7 * scale + 0.4, STONE);
    const from = y + 0.85 + 5 * scale;
    kit.lathe(
      x,
      from,
      z,
      [
        [0.9 * scale, 0],
        [0.7 * scale, 0.5],
        [0.55 * scale, 12 * scale],
        [0.85 * scale, 12.8 * scale],
        [0.9 * scale, 13.2 * scale],
      ],
      MARBLE,
      14,
    );
    const top = from + 13.2 * scale;
    const finish = spot.finish === "stone" ? MARBLE : GOLD;
    site.stand("archangel", finish, { x, y: top, z, size: 0.8 + scale, turn: spot.angle, reach: 1200 });
    site.collision.addBlock({ x, z, bottom: y - 1, top: y + 6, radius: 2.3 * scale + 0.5 });
  }
  site.place(kit.build(), x, z, 3000);
}

/** The Gran Capitán on his horse, in bronze with a head of white marble, in the middle of Las Tendillas. */
export function buildGranCapitan(site: Site, spot: LandmarkRecord): void {
  const y = gameY(spot.ground);
  const { x, z } = spot;
  const kit = new Kit();
  kit.box(x, y - 0.3, z, 7.4, 0.7, 5.4, { colour: "#8f8880", stuff: Stuff.Marble });
  kit
    .box(x, y + 0.4, z, 5, 0.5, 3.2, PALE_STONE)
    .box(x, y + 0.9, z, 4.2, 4, 2.4, { colour: "#9c8c7c", stuff: Stuff.Marble });
  kit.box(x, y + 4.9, z, 4.7, 0.35, 2.8, PALE_STONE);
  const top = y + 5.25;
  // The horse walks to the south.
  const at = { x, y: top, z, size: 1.75, turn: 0, reach: 1500 };
  site.stand("horse", BRONZE, at);
  site.stand("captain", BRONZE, at);
  site.stand("captain-head", MARBLE, at);
  site.place(kit.build(), x, z, 2000);
  site.collision.addBlock({ x, z, bottom: y - 1, top: y + 5, halfWidth: 3.7, halfDepth: 2.7 });
}

/** A statue on its pedestal, a bust on its pillar or a small triumph, where the open maps have one. */
export function buildStatue(site: Site, spot: LandmarkRecord): void {
  const { x, z, angle: turn, figures = [] } = spot;
  if (figures[0] === "triumph") return buildTriumph(site, spot, 11, false);
  const y = gameY(spot.ground);
  const finish = spot.finish === "stone" ? MARBLE : BRONZE;
  const names = figures.filter((name) => name !== "triumph");
  const kit = new Kit();
  const isBust = names[0] === "bust";
  const isSeated = names.includes("seated");
  const wide = isBust ? 0.52 : 1.15 * names.length + (isSeated ? 0.35 : 0);
  const deep = isBust ? 0.46 : isSeated ? 1.9 : 1.15;
  const high = isBust ? 1.35 : isSeated ? 0.9 : 1.7;
  kit
    .box(x, y - 0.4, z, wide + 0.45, 0.62, deep + 0.45, STONE, turn)
    .box(x, y + 0.2, z, wide, high - 0.2, deep, PALE_STONE, turn)
    .box(x, y + high, z, wide + 0.14, 0.12, deep + 0.14, STONE, turn);
  site.place(kit.build(), x, z, 500);
  const [size, foot] = isBust ? [1.45, 0.61] : [1.25, 0];
  names.forEach((name, i) => {
    const side = (i - (names.length - 1) / 2) * 1.15;
    const at = {
      x: x + Math.cos(turn) * side,
      y: y + high + 0.12 + foot * size,
      z: z - Math.sin(turn) * side,
    };
    site.stand(name, finish, { ...at, size, turn });
  });
  site.collision.addBlock({ x, z, bottom: y - 1, top: y + high, halfWidth: wide / 2, halfDepth: deep / 2, angle: -turn }); // prettier-ignore
}

/** The Cristo de los Faroles: a stone cross among eight iron lanterns. */
export function buildLanterns(site: Site, spot: LandmarkRecord): void {
  const y = gameY(spot.ground);
  const { x, z } = spot;
  const cross: Finish = { colour: "#a39c90", stuff: Stuff.Marble };
  const kit = new Kit().box(x, y, z, 3, 0.3, 3, STONE).box(x, y + 0.3, z, 1.5, 1.1, 1.5, STONE);
  kit.box(x, y + 1.4, z, 0.32, 4.2, 0.26, cross).box(x, y + 4, z, 2.1, 0.3, 0.26, cross);
  site.stand("crucified", MARBLE, { x, y: y + 2.75, z: z + 0.24, size: 0.95, turn: 0 });
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const [px, pz] = [x + Math.cos(angle) * 2.5, z + Math.sin(angle) * 2.5];
    kit.cylinder(px, y, pz, 0.04, 0.07, 3, IRON, 6).cylinder(px, y + 3, pz, 0.24, 0.15, 0.55, LAMP, 6);
    kit.cylinder(px, y + 3.55, pz, 0.03, 0.28, 0.25, IRON, 6);
    const next = angle + Math.PI / 4;
    kit.bar([px, y + 0.8, pz], [x + Math.cos(next) * 2.5, y + 0.8, z + Math.sin(next) * 2.5], 0.03, IRON, 4);
  }
  site.collision.addBlock({ x, z, bottom: y - 1, top: y + 4, radius: 2.6 });
  site.place(kit.build(), x, z, 700);
}

/** The Roman temple of the calle Claudio Marcelo: a podium and its Corinthian columns, standing again. */
export function buildTemple(site: Site, spot: LandmarkRecord): void {
  const y = gameY(spot.ground);
  const turn = -spot.angle;
  const matrix = new Matrix4().makeRotationY(turn).setPosition(spot.x + 4, y, spot.z - 1);
  const kit = new Kit();
  const at = (u: number, v: number) => new Vector3(u, 0, v).applyMatrix4(matrix);
  const base = at(0, 0);
  kit.box(base.x, y - 0.6, base.z, 32, 3.4, 16, { colour: "#b39c79", stuff: Stuff.Ashlar }, turn);
  site.collision.addBlock({
    x: base.x,
    z: base.z,
    bottom: y - 2,
    top: y + 2.8,
    halfWidth: 16,
    halfDepth: 8,
    angle: spot.angle,
  });
  const columns: Point[] = [];
  for (let i = 0; i < 6; i++) columns.push([-15, -7 + i * 2.8]);
  for (const v of [-7, 7]) for (let i = 1; i < 4; i++) columns.push([-15 + i * 3, v]);
  for (const [u, v] of columns) {
    const p = at(u, v);
    kit.lathe(
      p.x,
      y + 2.8,
      p.z,
      [
        [0.75, 0],
        [0.72, 0.25],
        [0.56, 0.5],
        [0.54, 3],
        [0.46, 7.6],
        [0.56, 7.8],
        [0.5, 8],
        [0.85, 9.1],
        [0.9, 9.25],
      ],
      { colour: "#d8cbb2", stuff: Stuff.Marble },
      14,
    );
  }
  const lintel = at(-15, 0);
  kit.box(lintel.x, y + 12.05, lintel.z, 1.3, 1.5, 15.6, PALE_STONE, turn);
  for (const v of [-7, 7]) {
    const p = at(-10.5, v);
    kit.box(p.x, y + 12.05, p.z, 9.6, 1.5, 1.3, PALE_STONE, turn);
  }
  for (let i = 0; i < 9; i++) {
    const p = at(-5 + ((i * 7.3) % 19), -9 + ((i * 5.1) % 18));
    kit.cylinder(p.x, y + 2.8, p.z, 0.5, 0.55, 0.6 + (i % 3) * 0.6, MARBLE, 12);
  }
  site.place(kit.build(), spot.x, spot.z, 1500);
}

/** The arches the upper floors of the Corredera stand on. */
export function buildCorredera(site: Site, spot: LandmarkRecord): void {
  const kit = new Kit();
  const brick: Finish = { colour: "#c07a55", stuff: Stuff.Brick };
  const cream: Finish = { colour: "#e6cfa6" };
  const seen = new Set<string>();
  for (const [ax, az, bx, bz, low, high] of spot.porticoes ?? []) {
    const key = `${Math.round(ax + bx)},${Math.round(az + bz)}`;
    if (high - low > 9 || seen.has(key)) continue;
    seen.add(key);
    const [dx, dz] = [bx - ax, bz - az];
    const length = Math.hypot(dx, dz);
    const height = high - low;
    const count = Math.max(1, Math.round(length / 3.9));
    const cell = length / count;
    const wall = rectangle(0, 0, length, height);
    const radius = Math.min(cell / 2 - 0.42, height - 3);
    const matrix = new Matrix4().makeRotationY(Math.atan2(-dz, dx)).setPosition(ax, gameY(low), az);
    for (let i = 0; i < count; i++) {
      const centre = (i + 0.5) * cell;
      const spring = Math.min(height - radius - 0.7, 3.4);
      wall.holes.push(archHole(centre, 0.01, spring, radius));
      const rim = polygon([
        ...archPoints(centre, spring, radius + 0.24),
        ...archPoints(centre, spring, radius).reverse(),
      ]);
      kit.extrude(rim, 0.86, cream, matrix);
      const pillar = new Vector3(i * cell, 0, 0).applyMatrix4(matrix);
      site.collision.addBlock({
        x: pillar.x,
        z: pillar.z,
        bottom: gameY(low) - 1,
        top: gameY(high),
        halfWidth: 0.42,
        halfDepth: 0.4,
        angle: Math.atan2(dz, dx),
      });
    }
    kit.extrude(wall, 0.76, brick, matrix);
  }
  if (!kit.isEmpty) site.place(kit.build(), spot.x, spot.z, 1500);
}

/** Battlements over a tower that is already one of the world's volumes. */
export function crownTower(site: Site, spot: LandmarkRecord, half = 0): void {
  const outline: Point[] = spot.outline.length
    ? pairs(spot.outline)
    : [
        [spot.x - half, spot.z - half],
        [spot.x + half, spot.z - half],
        [spot.x + half, spot.z + half],
        [spot.x - half, spot.z + half],
      ];
  const top = site.collision.floorAt(spot.x, spot.z, 500);
  if (top < gameY(spot.ground) + 5) return;
  const kit = new Kit();
  battlements(kit, outline, top, PALE_STONE);
  site.place(kit.build(), spot.x, spot.z, 2500);
}

/** The minaret of San Juan: its twin windows of horseshoe arches. */
export function buildMinaret(site: Site, spot: LandmarkRecord): void {
  const y = gameY(spot.ground);
  const kit = new Kit();
  kit.box(spot.x, y - 1, spot.z, 4.1, 11, 4.1, STONE, -spot.angle);
  for (let face = 0; face < 4; face++) {
    const turn = -spot.angle + (face * Math.PI) / 2;
    const panel = rectangle(-1.4, 0, 1.4, 2.6);
    for (const x of [-0.55, 0.55]) panel.holes.push(archHole(x, 0.2, 1.3, 0.4, 0.4));
    kit.extrude(
      panel,
      0.2,
      PALE_STONE,
      new Matrix4()
        .makeRotationY(turn)
        .setPosition(spot.x + Math.sin(turn) * 2.12, y + 6.2, spot.z + Math.cos(turn) * 2.12),
    );
  }
  kit.box(spot.x, y + 10, spot.z, 4.5, 0.4, 4.5, PALE_STONE, -spot.angle);
  site.place(kit.build(), spot.x, spot.z, 1200);
}
