import { PerspectiveCamera, Vector3, Vector4, type InstancedBufferGeometry, type Mesh } from "three";
import { describe, expect, it, vi } from "vitest";

import type { Collision } from "@/engine/collision";
import { createGroundUniforms } from "@/engine/materials/ground";
import { createShared } from "@/engine/materials/shared";
import { Grass, turf } from "@/engine/plants/grass";
import { TERRAIN_STEP } from "@/lib/world/constants";

const lawn = (reach: number) => {
  const terrainAt = vi.fn((x: number, z: number) => x / 10 + z / 100);
  const ground = createGroundUniforms(new Vector4(0, 0, 1, 1));
  const grass = new Grass({ terrainAt } as unknown as Collision, createShared(), ground, reach, 0.1);
  const rings = grass.group.children as Mesh<InstancedBufferGeometry>[];
  return { grass, rings, terrainAt };
};

describe("a square of turf", () => {
  it("has every blade inside it, whole and pointed", () => {
    const geometry = turf(50, 0.01, 2);
    const [position, blade] = [geometry.getAttribute("position"), geometry.getAttribute("blade")];
    expect(position.count).toBe(50 * 5);
    for (let i = 0; i < blade.count; i++) {
      expect(blade.getX(i)).toBeGreaterThanOrEqual(0);
      expect(blade.getX(i)).toBeLessThan(1);
      expect(blade.getY(i)).toBeLessThan(1);
    }
    // The last corner of each blade is its point.
    expect([position.getX(4), position.getY(4)]).toEqual([0, 1]);
    expect(geometry.index?.count).toBe(50 * 3 * 3);
  });
});

describe("the grass", () => {
  it("lies on the terrain, all around the player and within reach", () => {
    const { grass, rings } = lawn(40);
    grass.update(new Vector3(203, 0, -52), 1.7);
    // From so high that all of it is in view.
    const above = new PerspectiveCamera(60, 1, 0.1, 1000);
    above.position.set(203, 200, -52);
    above.lookAt(203, 0, -52.01);
    grass.cull(above);
    expect(rings).toHaveLength(2);
    for (const { geometry } of rings) {
      const [spot, corners] = [geometry.getAttribute("spot"), geometry.getAttribute("corners")];
      expect(geometry.instanceCount).toBeGreaterThan(20);
      for (let i = 0; i < geometry.instanceCount; i++) {
        const [x, z] = [spot.getX(i), spot.getY(i)];
        expect(Math.hypot(x - 203, z + 52)).toBeLessThan(40 + TERRAIN_STEP * 3);
        expect(corners.getX(i)).toBeCloseTo(x / 10 + z / 100, 4);
        expect(corners.getW(i)).toBeCloseTo((x + TERRAIN_STEP) / 10 + (z + TERRAIN_STEP) / 100, 4);
      }
    }
  });

  it("is only laid again when the player reaches another square or the terrain changes", () => {
    const { grass, terrainAt } = lawn(20);
    grass.update(new Vector3(1, 0, 1), 1.7);
    const calls = terrainAt.mock.calls.length;
    grass.update(new Vector3(2, 0, 2), 1.7);
    expect(terrainAt).toHaveBeenCalledTimes(calls);
    grass.refresh();
    grass.update(new Vector3(2, 0, 2), 1.7);
    expect(terrainAt).toHaveBeenCalledTimes(calls * 2);
  });

  it("is not drawn from the air, nor on a modest machine", () => {
    const { grass } = lawn(20);
    grass.update(new Vector3(), 80);
    expect(grass.group.visible).toBe(false);
    expect(lawn(0).rings).toHaveLength(0);
  });
});
