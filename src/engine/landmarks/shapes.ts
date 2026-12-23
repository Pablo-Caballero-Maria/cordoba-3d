/** Arches and other shapes the monuments share. */
import { Path, Shape, type BufferGeometry, BufferAttribute, BufferGeometry as Geometry } from "three";

/** Points of an arch from its left foot to its right one. `horseshoe` closes it below its centre, as in al-Andalus. */
export function archPoints(
  centre: number,
  spring: number,
  radius: number,
  horseshoe = 0,
  steps = 14,
): [x: number, y: number][] {
  const extra = Math.asin(Math.min(horseshoe, 0.6));
  const points: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const angle = Math.PI + extra - (i / steps) * (Math.PI + extra * 2);
    points.push([centre + Math.cos(angle) * radius, spring + Math.sin(angle) * radius]);
  }
  return points;
}

/** An opening with an arch on top, as a hole for a wall drawn on the x-y plane. */
export function archHole(
  centre: number,
  bottom: number,
  spring: number,
  radius: number,
  horseshoe = 0,
): Path {
  const arc = archPoints(centre, spring + horseshoe * radius, radius, horseshoe);
  const foot = radius * Math.cos(Math.asin(Math.min(horseshoe, 0.6)));
  const path = new Path().moveTo(centre - foot, bottom);
  for (const [x, y] of arc) path.lineTo(x, y);
  path.lineTo(centre + foot, bottom);
  path.closePath();
  return path as Path;
}

export function rectangle(x0: number, y0: number, x1: number, y1: number): Shape {
  return polygon([
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ]);
}

export function polygon(points: readonly (readonly [number, number])[]): Shape {
  const shape = new Shape();
  points.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  shape.closePath();
  return shape;
}

/** One stone of an arch, between two angles and two radii, centred on z = 0. */
export function voussoir(
  centre: number,
  spring: number,
  inner: number,
  outer: number,
  from: number,
  to: number,
  depth: number,
): BufferGeometry {
  const at = (radius: number, angle: number, z: number): [number, number, number] => [
    centre + Math.cos(angle) * radius,
    spring + Math.sin(angle) * radius,
    z,
  ];
  const [a, b, c, d] = [
    [inner, from],
    [inner, to],
    [outer, to],
    [outer, from],
  ] as [number, number][];
  const half = depth / 2;
  const front = [a, b, c, d].map(([radius, angle]) => at(radius, angle, half));
  const back = [a, b, c, d].map(([radius, angle]) => at(radius, angle, -half));
  const faces: [number, number, number][][] = [
    [front[0], front[3], front[2], front[1]],
    [back[0], back[1], back[2], back[3]],
    [front[0], front[1], back[1], back[0]],
    [front[2], front[3], back[3], back[2]],
  ];
  const position = faces.flatMap(([p, q, r, s]) => [p, q, r, p, r, s].flat());
  const geometry = new Geometry();
  geometry.setAttribute("position", new BufferAttribute(Float32Array.from(position), 3));
  geometry.computeVertexNormals();
  return geometry;
}
