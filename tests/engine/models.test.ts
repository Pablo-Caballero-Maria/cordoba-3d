/** The shapes made with code: cars, trees, churches and the reach of the shadows. */
import { Box3, Vector3, type BufferGeometry } from "three";
import { describe, expect, it } from "vitest";

import { PAINTS, VEHICLES } from "@/engine/actors/vehicles";
import { Collision } from "@/engine/collision";
import { Kit } from "@/engine/kit";
import { buildAlcazar, buildAlmodovar } from "@/engine/landmarks/fortress";
import { CHURCHES, buildChurch } from "@/engine/landmarks/churches";
import type { LandmarkRecord, Site } from "@/engine/landmarks/site";
import { cutout, shapeOf } from "@/engine/plants/shapes";
import { ballAround } from "@/engine/sun";
import type { World } from "@/engine/world";
import { SPECIES_COUNT } from "@/lib/world/styles";
import { readJson } from "../world";

const records = readJson<LandmarkRecord[]>("landmarks");
const triangles = (shape: BufferGeometry): number =>
  (shape.index?.count ?? shape.getAttribute("position").count) / 3;
const box = (shape: BufferGeometry): Box3 => new Box3().setFromBufferAttribute(shape.getAttribute("position") as never); // prettier-ignore
const isFinite_ = (shape: BufferGeometry): boolean =>
  ["position", "normal"].every((name) => shape.getAttribute(name).array.every((v) => Number.isFinite(v)));

/** A place to build on without a scene. */
function yard(): { site: Site; shapes: BufferGeometry[]; solid: Collision } {
  const shapes: BufferGeometry[] = [];
  const solid = new Collision({ tiles: new Map(), hillAt: () => 0 } as unknown as World);
  const site = {
    collision: solid,
    kit: () => new Kit(),
    place: (shape: BufferGeometry) => void shapes.push(shape),
    stand: () => undefined,
  } as unknown as Site;
  return { site, shapes, solid };
}

describe("the cars", () => {
  it.each(VEHICLES.map((shape, i) => [i, shape] as const))("number %i is as big as it says", (_, shape) => {
    for (const body of [shape.geometry, shape.far]) {
      const size = box(body).getSize(new Vector3());
      expect(size.z).toBeCloseTo(shape.length, 1);
      expect(size.x).toBeGreaterThan(shape.width * 0.95);
      expect(size.x).toBeLessThan(shape.width + 0.4);
      expect(Math.abs(box(body).min.y)).toBeLessThan(0.02);
      expect(isFinite_(body)).toBe(true);
    }
    expect(triangles(shape.far) * 5).toBeLessThan(triangles(shape.geometry));
  });

  it("are painted in colours that exist", () => {
    for (const paint of PAINTS) expect(paint).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("the trees", () => {
  it.each(Array.from({ length: SPECIES_COUNT }, (_, i) => i))(
    "species %i loses detail with distance",
    (i) => {
      const [near, middle, far] = [shapeOf(i, true), shapeOf(i, false), cutout(i, SPECIES_COUNT)];
      expect(triangles(near)).toBeGreaterThan(triangles(middle));
      expect(triangles(middle)).toBeGreaterThan(triangles(far));
      expect(triangles(far)).toBe(6);
      for (const shape of [near, middle, far]) expect(isFinite_(shape)).toBe(true);
      // They are a metre tall, to be stretched to their height.
      expect(box(near).max.y).toBeGreaterThan(0.8);
      expect(box(near).max.y).toBeLessThan(1.25);
    },
  );
});

describe("the churches", () => {
  it.each(Object.keys(CHURCHES))("%s stands where the map says", (id) => {
    const spot = records.find((record) => record.id === id);
    if (!spot) throw new Error(`${id} is not in landmarks.json`);
    const { site, shapes, solid } = yard();
    buildChurch(site, spot);
    expect(shapes).toHaveLength(1);
    expect(isFinite_(shapes[0])).toBe(true);
    const space = box(shapes[0]);
    const middle = space.getCenter(new Vector3());
    expect(Math.hypot(middle.x - spot.x, middle.z - spot.z)).toBeLessThan(6);
    const floor = spot.ground - 80;
    expect(space.max.y - floor).toBeGreaterThan(15);
    expect(space.max.y - floor).toBeLessThan(32);
    // Nobody walks through its walls.
    const { at, yaw, nave } = CHURCHES[id];
    const inside = [Math.sin((yaw * Math.PI) / 180) * 12, Math.cos((yaw * Math.PI) / 180) * 12];
    expect(nave.long).toBeGreaterThan(12);
    expect(solid.blocked(at[0] + inside[0], floor + 1, at[1] + inside[1])).toBe(true);
    expect(solid.blocked(at[0] - inside[0], floor + 1, at[1] - inside[1])).toBe(false);
  });
});

describe("the walls of the city", () => {
  const find = (id: string) => records.find((record) => record.id === id)!;

  it("let people through the Puerta de Almodóvar, between its towers", () => {
    const spot = find("puerta-almodovar");
    const { site, shapes, solid } = yard();
    buildAlmodovar(site, spot);
    const y = spot.ground - 80 + 1;
    // Out of the city, metre by metre.
    for (let out = -6; out < 4; out++)
      expect(solid.blocked(spot.x - 0.904 * out, y, spot.z + 0.427 * out)).toBe(false);
    expect(solid.blocked(spot.x + 0.427 * 4, y, spot.z + 0.904 * 4)).toBe(true);
    expect(isFinite_(shapes[0])).toBe(true);
  });

  it("have the towers of the Alcázar", () => {
    const { site, shapes, solid } = yard();
    buildAlcazar(site, find("alcazar"));
    expect(solid.blocked(-153.6 + 5, 25, 85.2)).toBe(true);
    expect(box(shapes[0]).max.y).toBeGreaterThan(38);
  });
});

describe("the sharp shadows", () => {
  it("cover everything the camera sees between two distances", () => {
    for (const [near, far, spread] of [
      [0.1, 38, 0.9],
      [30, 420, 1.2],
      [1, 50, 0.3],
    ]) {
      const { ahead, radius } = ballAround(near, far, spread);
      for (const away of [near, far])
        expect(Math.hypot(away - ahead, away * spread)).toBeLessThanOrEqual(radius + 1e-6);
    }
  });
});
