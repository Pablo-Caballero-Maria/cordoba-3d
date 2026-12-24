import { describe, expect, it } from "vitest";

import { greenOf, MOST } from "@/engine/plants/greens";
import { lower } from "@/engine/quality";
import { blocksOf, pixelsFor } from "@/engine/world";
import { TILE_SIZE } from "@/lib/world/constants";
import { Species } from "@/lib/world/styles";
import { info } from "../world";

describe("pixelsFor", () => {
  it("gives fewer pixels to the tiles that are further away", () => {
    expect([0, 700, 2000, 9000].map((metres) => pixelsFor(metres, 2048))).toEqual([2048, 1024, 512, 0]);
  });

  it("does not repaint a tile that is only a little too far for what it has", () => {
    expect(pixelsFor(600, 2048, 2048)).toBe(2048);
    expect(pixelsFor(700, 2048, 2048)).toBe(1024);
    // But it does as soon as it deserves more.
    expect(pixelsFor(540, 2048, 1024)).toBe(2048);
  });
});

describe("lower", () => {
  it("goes down one level, and stays in the last one", () => {
    expect(lower("high")).toBe("medium");
    expect(lower("low")).toBe("minimal");
    expect(lower("minimal")).toBe("minimal");
  });
});

describe("greenOf", () => {
  it("leaves a tree that the photo does not show as its species is", () => {
    for (const share of greenOf(Species.Olive, 0, 0, 0, 0.5)) expect(share).toBeCloseTo(1, 0);
  });

  it("follows the photo: dry crowns are browner and lush ones greener", () => {
    const dry = greenOf(Species.Broadleaf, 120, 100, 60, 0.5);
    const lush = greenOf(Species.Broadleaf, 60, 100, 40, 0.5);
    expect(dry[0] / dry[1]).toBeGreaterThan(lush[0] / lush[1]);
  });

  it("never goes over what its attribute can carry", () => {
    for (const share of greenOf(Species.Orange, 255, 255, 255, 1)) expect(share).toBeLessThanOrEqual(MOST);
  });

  it("turns a plane tree brown, but never an orange tree", () => {
    const redness = (species: number) => {
      const [red, green] = greenOf(species, 110, 80, 50, 0.5);
      return red / green;
    };
    expect(redness(Species.Broadleaf)).toBeGreaterThan(1.8);
    // Its leaves are greener than red to begin with: this much still leaves them green.
    expect(redness(Species.Orange)).toBeLessThan(1.5);
  });
});

describe("blocksOf", () => {
  it("covers every tile and nothing else, so that no gap is left before the hills", () => {
    const blocks = blocksOf(info.tiles, [info.city, info.medinaAzahara]);
    const area = blocks.reduce((sum, { z: width, w: depth }) => sum + (width * depth) / TILE_SIZE ** 2, 0);
    expect(area).toBe(info.tiles.length);
    for (const [col, row] of info.tiles) {
      const [x, z] = [(col + 0.5) * TILE_SIZE, (row + 0.5) * TILE_SIZE];
      const inside = blocks.filter((b) => x > b.x && x < b.x + b.z && z > b.y && z < b.y + b.w);
      expect(inside).toHaveLength(1);
    }
  });
});
