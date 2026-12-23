/** The Alcázar of the Christian Monarchs with its four towers, and the Puerta de Almodóvar in the city's walls. */
import { Matrix4 } from "three";

import { IRON, PALE_STONE, STONE } from "../kit";
import { battlements, isInside, prism, wallOff } from "./monuments";
import { archPoints, polygon, rectangle, voussoir } from "./shapes";
import { gameY, pairs, type LandmarkRecord, type Site } from "./site";

type Point = [x: number, z: number];

/** A regular outline around a point. */
const ring = (x: number, z: number, radius: number, sides: number, turn = 0): Point[] =>
  Array.from({ length: sides }, (_, i) => {
    const angle = turn + (i / sides) * Math.PI * 2;
    return [x + Math.cos(angle) * radius, z + Math.sin(angle) * radius];
  });

/** The towers of the Alcázar: middle, radius, sides, height and how much their outline is turned. */
const TOWERS = [
  // Homenaje, an octagon; Inquisición, round and the last one; Paloma, rebuilt.
  { x: -153.6, z: 85.2, radius: 5.9, sides: 8, high: 17.6, turn: 0.13 },
  { x: -177.1, z: 175, radius: 4.1, sides: 20, high: 15.4, turn: 0 },
  { x: -122.1, z: 141.4, radius: 4.5, sides: 4, high: 11.6, turn: 0.24 },
] as const;

export function buildAlcazar(site: Site, spot: LandmarkRecord): void {
  const ground = gameY(spot.ground);
  const kit = site.kit();
  for (const { x, z, radius, sides, high, turn } of TOWERS) {
    const outline = ring(x, z, radius, sides, turn);
    const top = ground + high;
    prism(kit, outline, ground - 4, top, STONE);
    // Two ledges, and the crown of battlements.
    for (const share of [0.42, 0.78])
      prism(kit, ring(x, z, radius + 0.14, sides, turn), ground + high * share, ground + high * share + 0.3, PALE_STONE); // prettier-ignore
    prism(kit, ring(x, z, radius + 0.25, sides, turn), top - 1.1, top - 0.75, PALE_STONE);
    battlements(kit, outline, top, STONE, 1.45);
    wallOff(site, outline, ground - 4, top);
    // Loopholes.
    for (let i = 0; i < sides; i += Math.max(1, Math.round(sides / 4))) {
      const angle = turn + ((i + 0.5) / sides) * Math.PI * 2;
      const out = radius * Math.cos(Math.PI / sides) + 0.02;
      kit.box(x + Math.cos(angle) * out, ground + high * 0.55, z + Math.sin(angle) * out, 0.08, 1.4, 0.24, IRON, -angle); // prettier-ignore
    }
  }
  // The walls between them end in battlements too, as high as the maps say each stretch is.
  const outline = pairs(spot.outline);
  const near = ([x, z]: Point): boolean =>
    TOWERS.some((tower) => Math.hypot(x - tower.x, z - tower.z) < tower.radius + 1.6);
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 3 || near(a) || near(b)) return;
    const [nx, nz] = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
    const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const side = isInside(outline, middle[0] + nx * 0.5, middle[1] + nz * 0.5) ? 1 : -1;
    const steps = Math.max(1, Math.round(length / 9));
    for (let k = 0; k < steps; k++) {
      const at = (t: number): Point => [
        a[0] + (b[0] - a[0]) * t + nx * side * 0.24,
        a[1] + (b[1] - a[1]) * t + nz * side * 0.24,
      ];
      const [from, to, half] = [at(k / steps), at((k + 1) / steps), at((k + 0.5) / steps)];
      const top = site.collision.floorAt(half[0] + nx * side * 0.9, half[1] + nz * side * 0.9, 500);
      if (top > ground + 5 && top < ground + 15) battlements(kit, [from, to], top, STONE, 1.5, true);
    }
  });
  site.place(kit.build(), spot.x, spot.z, 4000);
}

/** The gate the street to the Judería goes through: two towers and, between them, a high arch before a lower door. */
export function buildAlmodovar(site: Site, spot: LandmarkRecord): void {
  const kit = site.kit();
  const y = gameY(spot.ground);
  // The front, from north to south, and the way out of the city.
  const [ex, ez] = [0.427, 0.904];
  const [nx, nz] = [-0.904, 0.427];
  const at = (along: number, out: number): Point => [
    spot.x + ex * along + nx * out,
    spot.z + ez * along + nz * out,
  ];
  const block = (a0: number, a1: number, o0: number, o1: number): Point[] => [
    at(a0, o0),
    at(a1, o0),
    at(a1, o1),
    at(a0, o1),
  ];
  for (const [a0, a1] of [
    [-6.4, -2],
    [2, 7],
  ] as const) {
    const outline = block(a0, a1, -5.4, 1);
    prism(kit, outline, y - 2, y + 9.4, STONE);
    prism(kit, block(a0 - 0.12, a1 + 0.12, -5.5, 1.12), y + 6.9, y + 7.15, PALE_STONE);
    battlements(kit, outline, y + 9.4, STONE, 1.45);
    wallOff(site, outline, y - 2, y + 9.4);
  }
  // x runs along the front when it is seen from outside.
  const face = (out: number): Matrix4 => {
    const [x, z] = at(0, out);
    return new Matrix4().makeRotationY(Math.atan2(nx, nz)).setPosition(x, y, z);
  };
  const wall = (half: number, spring: number, top: number, out: number, deep: number): void => {
    const shape = rectangle(-2.2, -1.5, 2.2, top);
    const arc = archPoints(0, spring, half);
    shape.holes.push(polygon([[-half, -1], ...arc, [half, -1]]));
    kit.extrude(shape, deep, STONE, face(out));
    for (let i = 0; i < 11; i++) {
      const stone = voussoir(0, spring, half, half + 0.55, (i / 11) * Math.PI, ((i + 1) / 11) * Math.PI, deep + 0.12); // prettier-ignore
      kit.add(stone, i % 2 ? STONE : PALE_STONE, face(out));
    }
  };
  wall(1.75, 4.9, 8.6, 0, 0.9);
  wall(1.45, 3, 8.6, -4.6, 1.1);
  prism(kit, block(-2, 2, -5.1, 0.4), y + 7.4, y + 7.9, STONE);
  battlements(kit, [at(-2, 0.3), at(2, 0.3)], y + 8.6, STONE, 1.3, true);
  site.place(kit.build(), spot.x, spot.z, 2500);
}
