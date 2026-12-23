import { beforeAll, describe, expect, it } from "vitest";

import { Collision, deckHeight } from "@/engine/collision";
import type { World } from "@/engine/world";
import { buildTile } from "@/lib/world/build-tile";
import { tileAt, tileKey } from "@/lib/world/constants";
import { readTile } from "../world";

/** Flat ground at height 0 without buildings. */
const plain = { tiles: new Map(), hillAt: () => 0 } as unknown as World;

describe("the monuments", () => {
  it("push people out of their walls", () => {
    const solid = new Collision(plain);
    solid.addBlock({ x: 0, z: 0, bottom: 0, top: 3, halfWidth: 2, halfDepth: 1 });
    const point = { x: 0.2, z: 0.9 };
    expect(solid.push(point, 0.3, 0, 1.8)).toBe(true);
    expect(point.z).toBeCloseTo(1.3);
    expect(solid.push({ x: 5, z: 5 }, 0.3, 0, 1.8)).toBe(false);
    expect(solid.blocked(0, 1, 0)).toBe(true);
    expect(solid.blocked(0, 3.5, 0)).toBe(false);
    expect(solid.covered(0, -0.5, 0)).toBe(true);
  });

  it("let people climb a step but not a wall", () => {
    const solid = new Collision(plain);
    solid.addBlock({ x: 0, z: 0, bottom: 0, top: 0.4, halfWidth: 2, halfDepth: 2 });
    solid.addBlock({ x: 0, z: 0, bottom: 0, top: 1.4, halfWidth: 1, halfDepth: 1, angle: Math.PI / 4 });
    expect(solid.floorAt(1.9, 0, 0)).toBe(0.4);
    expect(solid.floorAt(0, 0, 0.4)).toBe(0.4);
    expect(solid.floorAt(0, 0, 1)).toBe(1.4);
  });

  it("have round columns", () => {
    const solid = new Collision(plain);
    solid.addBlock({ x: 10, z: 10, bottom: 0, top: 4, radius: 0.5 });
    const point = { x: 10.5, z: 10 };
    expect(solid.push(point, 0.3, 0, 1.8)).toBe(true);
    expect(point.x).toBeCloseTo(10.8);
  });
});

describe("the bridges", () => {
  const deck = { axis: [0, 10, 0, 100, 14, 0], width: 8 };

  it("carry people over what is below", () => {
    expect(deckHeight(deck, 50, 3)).toBeCloseTo(12);
    expect(deckHeight(deck, 50, 5)).toBeNull();
    const solid = new Collision(plain);
    solid.addDeck(deck);
    expect(solid.floorAt(50, 0, 12)).toBeCloseTo(12);
    // Under the bridge, the bridge isn't a floor.
    expect(solid.floorAt(50, 0, 2)).toBe(0);
  });
});

describe("the buildings of the old town", () => {
  const [col, row] = tileAt(-1.8, -135.9);
  let solid: Collision;
  // The middle of the wall between the patio and Calle Torrijos (mezquita.ts, the gate of the Deanes).
  const gate = { x: -16.1 + 2.25 * 0.88 - 153.3 * 0.4748, z: -26.6 - 2.25 * 0.4748 - 153.3 * 0.88 };
  const angle = Math.atan2(-0.4748, 0.88) + Math.PI / 2;

  beforeAll(() => {
    const tile = readTile(col, row);
    const view = { col, row, data: buildTile(tile) };
    solid = new Collision({
      tiles: new Map([[tileKey(col, row), view]]),
      hillAt: () => 0,
    } as unknown as World);
  });

  it("stop whoever walks into them", () => {
    const point = { ...gate };
    const y = solid.terrainAt(gate.x, gate.z);
    expect(solid.push(point, 0.35, y, y + 1.8)).toBe(true);
    expect(Math.hypot(point.x - gate.x, point.z - gate.z)).toBeGreaterThan(0.3);
  });

  it("are seen by a ray from the sky", () => {
    const hit = solid.cast({ x: gate.x, y: 120, z: gate.z }, { x: 0, y: -1, z: 0 }, 200);
    expect(hit?.view).toBeDefined();
    expect(hit!.y).toBeGreaterThan(solid.terrainAt(gate.x, gate.z) + 3);
  });

  it("open where there is a gate", () => {
    const y = solid.terrainAt(gate.x, gate.z);
    solid.addOpening({ ...gate, angle, halfWidth: 1.5, halfDepth: 0.75, bottom: y, spring: y + 3 });
    expect(solid.push({ ...gate }, 0.35, y, y + 1.8)).toBe(false);
    expect(solid.blocked(gate.x, y + 1, gate.z)).toBe(false);
  });
});
