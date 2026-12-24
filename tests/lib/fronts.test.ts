/** Façades: where their windows, doors and signs go, and what there is on the roofs. */
import { describe, expect, it } from "vitest";

import { buildTile } from "@/lib/world/build-tile";
import { TILE_SIZE, tileAt } from "@/lib/world/constants";
import { FRONT, pieces } from "@/lib/world/fronts";
import { NO_BAY } from "@/lib/world/mesh";
import { Bay, bayCount, bayKind, holeOf, LAYOUTS, luck, wallSeed, type Wall } from "@/lib/world/openings";
import { KEEPS, Keep, ROOFTOP } from "@/lib/world/rooftops";
import { Face, Style, Trait } from "@/lib/world/styles";
import { readTile } from "../world";

const wall = (more: Partial<Wall> = {}): Wall => ({
  length: 12,
  height: 9,
  body: 9,
  floors: 3,
  style: Style.Plaster,
  seed: 1234,
  face: Face.Street,
  bays: 4,
  ...more,
});

describe("the windows", () => {
  it("fit in the wall, and party walls have none", () => {
    expect(bayCount(LAYOUTS[Style.Plaster], 12, Face.Street)).toBe(4);
    expect(bayCount(LAYOUTS[Style.Plaster], 12, Face.Blank)).toBe(0);
    expect(bayCount(LAYOUTS[Style.Plaster], 1.5, Face.Street)).toBe(0);
  });

  it("are always drawn alike, and not like those of next door", () => {
    const row = (seed: number) => Array.from({ length: 40 }, (_, col) => luck(seed, col, 1, 1));
    expect(row(7)).toEqual(row(7));
    expect(row(7)).not.toEqual(row(8));
    expect(Math.min(...row(7))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...row(7))).toBeLessThanOrEqual(1);
    const mean = row(7).reduce((a, b) => a + b) / 40;
    expect(mean).toBeGreaterThan(0.3);
    expect(mean).toBeLessThan(0.7);
    expect(wallSeed(255, 40_000, 9000)).toBeLessThan(2 ** 32);
  });

  it("give way to what the data says there is", () => {
    const kind = (level: number, door = false, shop = false, traits = 0) =>
      bayKind(wall(), traits, 0, 1, level, door, shop);
    expect(kind(0, true)).toBe(Bay.Door);
    expect(kind(0, false, true)).toBe(Bay.Shop);
    expect(kind(0)).toBe(Bay.Window);
    expect(kind(0, false, false, Trait.Shops)).toBe(Bay.Shop);
    expect(kind(1)).toBe(Bay.Window);
    expect(bayKind(wall({ height: 2 }), 0, 0, 0, 0, false, false)).toBe(Bay.None);
  });

  it("only have balconies towards the street", () => {
    const upstairs = (face: number) =>
      Array.from({ length: 30 }, (_, col) =>
        bayKind(wall({ face }), Trait.Balconies, 0, col, 1, false, false),
      );
    expect(upstairs(Face.Street)).toContain(Bay.Balcony);
    expect(upstairs(Face.Yard)).not.toContain(Bay.Balcony);
  });

  it("never touch the floor above or the next window", () => {
    for (const style of Object.values(Style))
      for (const kind of [Bay.Window, Bay.Balcony, Bay.Terrace, Bay.Door, Bay.Shop])
        for (const storey of [2.6, 3, 4.2]) {
          const [width, height, sill] = holeOf(kind, style, LAYOUTS[style], storey, 2.6);
          expect(width).toBeLessThan(2.6);
          expect(height).toBeGreaterThan(0.5);
          expect(sill + height).toBeLessThan(storey);
        }
  });
});

describe("a wall", () => {
  it("is cut where it has more than one door", () => {
    expect(pieces(0, 0, [], [])).toEqual([{ from: 0, to: 1, grid: [0, 0, NO_BAY, NO_BAY] }]);
    expect(pieces(0, 4, [1], [2])).toEqual([{ from: 0, to: 1, grid: [0, 4, 1, 2] }]);
    expect(pieces(0, 4, [0, 3], [])).toEqual([
      { from: 0, to: 0.75, grid: [0, 4, 0, NO_BAY] },
      { from: 0.75, to: 1, grid: [0, 4, 3, NO_BAY] },
    ]);
  });
});

describe("the centre", () => {
  const tile = readTile(...tileAt(8, -742));
  const built = buildTile(tile);
  const { fronts } = built;

  it("has doors with their number and the signs of its shops", () => {
    const doors = fronts.doorHead.length / FRONT.doorHead;
    const numbered = Array.from({ length: doors }, (_, i) => fronts.doorHead[i * FRONT.doorHead + 2]);
    expect(numbered.filter(Boolean).length).toBeGreaterThan(150);
    expect(fronts.signHead.length / FRONT.signHead).toBeGreaterThan(60);
    for (let i = 0; i < doors; i++) {
      const [front, bay] = fronts.doorHead.subarray(i * FRONT.doorHead);
      expect(front).toBeLessThan(fronts.frontOwner.length);
      // The walls measured in a photograph have no grid: their doors are where they were seen.
      const measured = fronts.frontMeasure[front * FRONT.measure] >= 0;
      if (measured) expect(bay).toBe(0);
      else expect(bay).toBeLessThan(fronts.frontHead[front * FRONT.head + 4]);
    }
  });

  it("has things on its roofs, inside them and at their height", () => {
    const { rooftops, footprints } = built;
    expect(rooftops.length % ROOFTOP).toBe(0);
    expect(rooftops.length / ROOFTOP).toBeGreaterThan(300);
    const kinds = new Set<number>();
    const highest = Math.max(...footprints.top) + 12;
    for (let i = 0; i < rooftops.length; i += ROOFTOP) {
      const [x, z, y, , kind] = rooftops.subarray(i, i + ROOFTOP);
      expect(x).toBeGreaterThan(-60);
      expect(x).toBeLessThan(TILE_SIZE + 60);
      expect(Math.abs(z - TILE_SIZE / 2)).toBeLessThan(TILE_SIZE / 2 + 60);
      expect(y).toBeLessThan(highest);
      kinds.add(kind);
    }
    expect(kinds.size).toBe(KEEPS);
    expect(kinds.has(Keep.Aerial)).toBe(true);
  });

  it("is always built the same", () => {
    expect(buildTile(tile).rooftops).toEqual(built.rooftops);
  });
});
