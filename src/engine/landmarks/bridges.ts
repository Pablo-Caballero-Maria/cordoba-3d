/** The bridges: the Roman one arch by arch, the modern ones over the river and the plain decks of the roads. */
import { BufferAttribute, BufferGeometry, Matrix4, ShapeUtils, Vector2 } from "three";

import { Way } from "@/lib/world/styles";
import { IRON, Kit, LAMP, MARBLE, PALE_STONE, STONE, Stuff, type Finish } from "../kit";
import { archHole, polygon } from "./shapes";
import { gameY, type BridgeRecord, type Site } from "./site";

const CONCRETE: Finish = { colour: "#b9b2a6" };
const ASPHALT: Finish = { colour: "#5d5c5b" };
const PAVING: Finish = { colour: "#b8aa93" };
const WHITE: Finish = { colour: "#ece9e2" };

interface Axis {
  /** x, y and z in the game of a point at some metres from the start. */
  at: (along: number) => [x: number, y: number, z: number];
  length: number;
  dir: [x: number, z: number];
  turn: number;
}

function straight(axis: number[]): Axis {
  const last = axis.length - 3;
  const [dx, dz] = [axis[last] - axis[0], axis[last + 1] - axis[1]];
  const length = Math.hypot(dx, dz);
  const heights = Array.from({ length: axis.length / 3 }, (_, i) => gameY(axis[i * 3 + 2]));
  return {
    length,
    dir: [dx / length, dz / length],
    // Turns the x axis of a shape to the direction of the bridge.
    turn: Math.atan2(-dz, dx),
    at(along) {
      const share = Math.min(Math.max(along / length, 0), 1);
      const spot = share * (heights.length - 1);
      const i = Math.min(Math.floor(spot), heights.length - 2);
      const y = heights[i] + (heights[i + 1] - heights[i]) * (spot - i);
      return [axis[0] + dx * share, y, axis[1] + dz * share];
    },
  };
}

/** Points x, y, z of the game from the pipeline's x, z, height. */
const deckAxis = (axis: number[]): number[] => {
  const points: number[] = [];
  for (let i = 0; i < axis.length; i += 3) points.push(axis[i], gameY(axis[i + 2]), axis[i + 1]);
  return points;
};

/** The Puente Romano: sixteen arches over the river, their cutwaters, and Saint Raphael halfway. */
export function buildRoman(site: Site, bridge: BridgeRecord): void {
  const line = straight(bridge.axis);
  const width = 9;
  const kit = new Kit();
  const count = 16;
  const [margin, bed] = [14, gameY(82)];
  const span = (line.length - margin * 2) / count;
  const top: [number, number][] = [];
  for (let i = 0; i <= 24; i++) top.push([(line.length * i) / 24, line.at((line.length * i) / 24)[1]]);
  const wall = polygon([[0, bed], [line.length, bed], ...top.reverse()]);
  const low = Math.min(...top.map(([, y]) => y));
  for (let i = 0; i < count; i++) {
    const radius = span * (0.34 + 0.035 * Math.sin(i * 2.1));
    const spring = Math.min(line.at(margin + span * (i + 0.5))[1], low + 4) - radius - 1.7;
    wall.holes.push(archHole(margin + span * (i + 0.5), bed + 0.3, spring, radius));
  }
  const [x0, , z0] = line.at(0);
  const place = new Matrix4().makeRotationY(line.turn).setPosition(x0, 0, z0);
  kit.extrude(wall, width - 0.5, STONE, place, 12);
  const side: [number, number] = [-line.dir[1], line.dir[0]];
  for (let i = 0; i <= count; i++) {
    const [x, y, z] = line.at(margin + span * i);
    // Pointed upstream, round downstream, with a little hat.
    for (const way of [-1, 1]) {
      const [px, pz] = [x + side[0] * way * (width / 2 - 0.4), z + side[1] * way * (width / 2 - 0.4)];
      const height = y - 1.9 - bed;
      kit.cylinder(px, bed, pz, span * 0.15, span * 0.17, height, STONE, way < 0 ? 4 : 12);
      kit.cylinder(px, bed + height, pz, 0.1, span * 0.16, 1.3, PALE_STONE, way < 0 ? 4 : 12);
    }
  }
  const steps = 48;
  for (let i = 0; i < steps; i++) {
    const [ax, ay, az] = line.at((line.length * i) / steps);
    const [bx, by, bz] = line.at((line.length * (i + 1)) / steps);
    for (const way of [-1, 1]) {
      const out = way * (width / 2 - 0.2);
      sloped(
        kit,
        [ax + side[0] * out, ay - 0.6, az + side[1] * out],
        [bx + side[0] * out, by - 0.6, bz + side[1] * out],
        0.42,
        1.65,
        PALE_STONE,
      );
      site.collision.addBlock({
        x: (ax + bx) / 2 + side[0] * out,
        z: (az + bz) / 2 + side[1] * out,
        bottom: ay - 3,
        top: ay + 1.1,
        halfWidth: line.length / steps / 2 + 0.1,
        halfDepth: 0.25,
        angle: Math.atan2(line.dir[1], line.dir[0]),
      });
      if (i % 2 === 0)
        kit.box(
          ax + side[0] * (out - way * 0.24),
          ay + 0.15,
          az + side[1] * (out - way * 0.24),
          0.3,
          0.2,
          0.3,
          LAMP,
          line.turn,
        );
    }
    sloped(kit, [ax, ay - 0.4, az], [bx, by - 0.4, bz], width - 0.6, 0.42, {
      colour: "#b59f7f",
      stuff: Stuff.Ashlar,
    });
  }
  site.collision.addDeck({ axis: deckAxis(bridge.axis), width: width + 1 });
  const [mx, my, mz] = line.at(line.length * 0.47);
  const [px, pz] = [mx + side[0] * (width / 2 - 0.5), mz + side[1] * (width / 2 - 0.5)];
  kit
    .box(px, my, pz, 1.4, 1.9, 1.1, PALE_STONE, line.turn)
    .box(px, my + 1.9, pz, 1.7, 0.25, 1.4, STONE, line.turn);
  const turn = Math.atan2(mx - px, mz - pz);
  site.stand("archangel", MARBLE, { x: px, y: my + 2.14, z: pz, size: 1.15, turn, reach: 900 });
  site.place(kit.build(), mx, mz, 5000);
}

/** A bar with a square section between two points at different heights; its top stays level across. */
export function sloped(
  kit: Kit,
  a: number[],
  b: number[],
  width: number,
  height: number,
  finish: Finish,
): void {
  const [dx, dz] = [b[0] - a[0], b[2] - a[2]];
  const length = Math.hypot(dx, dz) || 1;
  const [sx, sz] = [(-dz / length) * (width / 2), (dx / length) * (width / 2)];
  const corner = (p: number[], side: number, up: number): [number, number, number] => [
    p[0] + sx * side,
    p[1] + up,
    p[2] + sz * side,
  ];
  const quads = [
    [corner(a, -1, height), corner(a, 1, height), corner(b, 1, height), corner(b, -1, height)],
    [corner(a, 1, 0), corner(b, 1, 0), corner(b, 1, height), corner(a, 1, height)],
    [corner(b, -1, 0), corner(a, -1, 0), corner(a, -1, height), corner(b, -1, height)],
    [corner(a, -1, 0), corner(b, -1, 0), corner(b, 1, 0), corner(a, 1, 0)],
    [corner(a, -1, 0), corner(a, 1, 0), corner(a, 1, height), corner(a, -1, height)],
    [corner(b, 1, 0), corner(b, -1, 0), corner(b, -1, height), corner(b, 1, height)],
  ];
  kit.add(fromQuads(quads), finish);
}

function fromQuads(quads: [number, number, number][][]): BufferGeometry {
  const position = quads.flatMap(([p, q, r, s]) => [p, q, r, p, r, s].flat());
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(Float32Array.from(position), 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** A great modern bridge from the outline of its deck. */
export function buildSlab(site: Site, bridge: BridgeRecord): void {
  const outline = bridge.outline ?? [];
  const points = Array.from({ length: outline.length / 3 }, (_, i) => [
    outline[i * 3],
    outline[i * 3 + 1],
    gameY(outline[i * 3 + 2]),
  ]);
  const faces = ShapeUtils.triangulateShape(
    points.map(([x, z]) => new Vector2(x, z)),
    [],
  );
  const kit = new Kit();
  const line = straight(bridge.axis);
  const triangles: number[] = [];
  for (const face of faces) {
    for (const i of face) triangles.push(points[i][0], points[i][2], points[i][1]);
  }
  const deck = new BufferGeometry();
  deck.setAttribute("position", new BufferAttribute(Float32Array.from(triangles), 3));
  deck.setAttribute(
    "normal",
    new BufferAttribute(
      Float32Array.from(triangles, (_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  kit.add(deck.clone(), PAVING);
  kit.add(deck, CONCRETE, new Matrix4().makeTranslation(0, -1.3, 0));
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length];
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const length = Math.hypot(dx, dz);
    if (length < 0.05) return;
    kit.add(
      fromQuads([
        [
          [a[0], a[2] - 1.3, a[1]],
          [b[0], b[2] - 1.3, b[1]],
          [b[0], b[2] + 0.12, b[1]],
          [a[0], a[2] + 0.12, a[1]],
        ],
      ]),
      CONCRETE,
    );
    // Railings only along the sides, not across the road.
    if (Math.abs(dx * line.dir[0] + dz * line.dir[1]) / length < 0.75) return;
    railing(kit, [a[0], a[2], a[1]], [b[0], b[2], b[1]]);
    site.collision.addBlock({
      x: (a[0] + b[0]) / 2,
      z: (a[1] + b[1]) / 2,
      bottom: a[2] - 1.5,
      top: a[2] + 1.1,
      halfWidth: length / 2 + 0.1,
      halfDepth: 0.15,
      angle: Math.atan2(dz, dx),
    });
  });
  site.collision.addDeck({
    axis: deckAxis(bridge.axis),
    width: bridge.width + 4,
    outline: points.flatMap(([x, z]) => [x, z]),
  });
  const piers = Math.max(2, Math.round(line.length / 32));
  if (bridge.kind === "slab") {
    for (let i = 1; i < piers; i++) {
      const [x, y, z] = line.at((line.length * i) / piers);
      kit.box(x, gameY(82), z, 1.8, y - gameY(82) - 1.2, bridge.width * 0.8, CONCRETE, line.turn);
    }
  } else if (bridge.kind === "cable") cables(kit, line, bridge.width);
  else arches(kit, line, bridge.width);
  site.place(kit.build(), ...middle(line), 9000);
}

const middle = (line: Axis): [number, number] => {
  const [x, , z] = line.at(line.length / 2);
  return [x, z];
};

function railing(kit: Kit, a: number[], b: number[]): void {
  const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const lift = (p: number[], y: number): [number, number, number] => [p[0], p[1] + y, p[2]];
  for (const y of [0.35, 0.7, 1.05]) kit.bar(lift(a, y), lift(b, y), y > 1 ? 0.045 : 0.025, IRON, 4);
  const posts = Math.max(1, Math.round(length / 2.5));
  for (let i = 0; i < posts; i++) {
    const p = a.map((v, k) => v + ((b[k] - v) * i) / posts);
    kit.bar(lift(p, 0), lift(p, 1.05), 0.03, IRON, 4);
  }
}

/** The Puente de Andalucía: a mast in the middle of the road and a fan of cables. */
function cables(kit: Kit, line: Axis, width: number): void {
  const side: [number, number] = [-line.dir[1], line.dir[0]];
  for (const share of [0.36, 0.66]) {
    const [x, y, z] = line.at(line.length * share);
    const top = 46;
    kit.box(x, gameY(80), z, 5, y - gameY(80) - 1, width * 0.5, CONCRETE, line.turn);
    kit.add(taper(3.2, 1.6, top + 1), WHITE, new Matrix4().makeRotationY(line.turn).setPosition(x, y - 1, z));
    for (const way of [-1, 1]) {
      for (let i = 1; i <= 9; i++) {
        const along = line.length * share + way * (8 + i * 6.2);
        if (along < 2 || along > line.length - 2) continue;
        const [px, py, pz] = line.at(along);
        const height = y + top - 3 - (9 - i) * 2.6;
        for (const out of [-0.5, 0.5]) {
          kit.bar(
            [px + side[0] * out, py, pz + side[1] * out],
            [x + side[0] * out * 0.4, height, z + side[1] * out * 0.4],
            0.07,
            WHITE,
            4,
          );
        }
      }
    }
  }
}

function taper(bottom: number, top: number, height: number): BufferGeometry {
  const ring = (size: number, y: number): [number, number, number][] => [
    [-size / 2, y, -size / 3],
    [size / 2, y, -size / 3],
    [size / 2, y, size / 3],
    [-size / 2, y, size / 3],
  ];
  const [low, high] = [ring(bottom, 0), ring(top, height)];
  return fromQuads([
    ...[0, 1, 2, 3].map((i) => [low[i], high[i], high[(i + 1) % 4], low[(i + 1) % 4]]),
    [high[0], high[3], high[2], high[1]],
  ]);
}

/** The Puente de Abbas Ibn Firnás: two pairs of arches that lean out like wings. */
function arches(kit: Kit, line: Axis, width: number): void {
  const side: [number, number] = [-line.dir[1], line.dir[0]];
  const wings = 2;
  const span = (line.length * 0.8) / wings;
  for (let wing = 0; wing < wings; wing++) {
    const start = line.length * 0.1 + wing * span;
    kit.box(...pier(line, start), 3, 14, width * 0.8, CONCRETE, line.turn);
    for (const way of [-1, 1]) {
      const spot = (t: number): [number, number, number] => {
        const [x, y, z] = line.at(start + span * t);
        const rise = Math.sin(Math.PI * t) * 24;
        const out = way * (width / 2 - 1 + rise * 0.28);
        return [x + side[0] * out, y + rise, z + side[1] * out];
      };
      const steps = 26;
      for (let i = 0; i < steps; i++) kit.bar(spot(i / steps), spot((i + 1) / steps), 0.62, WHITE, 8);
      for (let i = 2; i < steps - 1; i++) {
        const [x, y, z] = line.at(start + (span * i) / steps);
        const out = way * (width / 2 - 1);
        kit.bar([x + side[0] * out, y, z + side[1] * out], spot(i / steps), 0.05, WHITE, 4);
      }
    }
  }
  kit.box(...pier(line, line.length * 0.9), 3, 14, width * 0.8, CONCRETE, line.turn);
}

const pier = (line: Axis, along: number): [number, number, number] => {
  const [x, y, z] = line.at(along);
  return [x, y - 15.2, z];
};

const PAINTED = new Set<number>([
  Way.Motorway,
  Way.Primary,
  Way.Secondary,
  Way.Tertiary,
  Way.Residential,
  Way.Living,
  Way.Service,
]);

/** The roads and paths on the bridges: a strip on a great bridge, or a small bridge of their own. */
export function buildDecks(site: Site, bridges: readonly BridgeRecord[]): void {
  // Grouped by zones, so that what is far away isn't drawn.
  const zones = new Map<string, { kit: Kit; x: number; z: number }>();
  for (const bridge of bridges) {
    const axis = deckAxis(bridge.axis);
    const [x, z] = [axis[0], axis[2]];
    const key = `${Math.floor(x / 800)},${Math.floor(z / 800)}`;
    let zone = zones.get(key);
    if (!zone)
      zones.set(
        key,
        (zone = {
          kit: new Kit(),
          x: (Math.floor(x / 800) + 0.5) * 800,
          z: (Math.floor(z / 800) + 0.5) * 800,
        }),
      );
    const { kit } = zone;
    const own = bridge.kind === "beam";
    const surface = PAINTED.has(bridge.way) ? ASPHALT : bridge.way === Way.Rail ? CONCRETE : PAVING;
    for (let i = 0; i + 5 < axis.length; i += 3) {
      const a = [axis[i], axis[i + 1], axis[i + 2]];
      const b = [axis[i + 3], axis[i + 4], axis[i + 5]];
      const lift = (p: number[], y: number) => [p[0], p[1] + y, p[2]];
      if (own) {
        sloped(kit, lift(a, -0.9), lift(b, -0.9), bridge.width + 1.4, 0.88, CONCRETE);
        const length = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
        const [sx, sz] = [-(b[2] - a[2]) / length, (b[0] - a[0]) / length];
        for (const way of [-1, 1]) {
          const out = way * (bridge.width / 2 + 0.6);
          const shift = (p: number[]) => [p[0] + sx * out, p[1], p[2] + sz * out];
          railing(kit, shift(a), shift(b));
          site.collision.addBlock({
            x: (a[0] + b[0]) / 2 + sx * out,
            z: (a[2] + b[2]) / 2 + sz * out,
            bottom: a[1] - 0.5,
            top: a[1] + 1,
            halfWidth: length / 2,
            halfDepth: 0.12,
            angle: Math.atan2(b[2] - a[2], b[0] - a[0]),
          });
        }
      }
      sloped(kit, lift(a, own ? -0.04 : 0), lift(b, own ? -0.04 : 0), bridge.width, 0.07, surface);
    }
    if (own) site.collision.addDeck({ axis, width: bridge.width + 1.4 });
  }
  for (const { kit, x, z } of zones.values()) site.place(kit.build(), x, z, 2600);
}
