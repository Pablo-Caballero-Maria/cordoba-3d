/** The sculptor and the figures of the statues. */
import { describe, expect, it } from "vitest";

import { FIGURE_NAMES, figure } from "@/lib/sculpt/figures";
import { ball, field, hollow, limb, moved, sculpt, type Skin } from "@/lib/sculpt/sculpt";

const bounds = ({ position }: Skin, axis: number): [low: number, high: number] => {
  const along = position.filter((_, i) => i % 3 === axis);
  return [
    along.reduce((a, b) => Math.min(a, b), Infinity),
    along.reduce((a, b) => Math.max(a, b), -Infinity),
  ];
};
const size = (skin: Skin, axis: number): number => {
  const [low, high] = bounds(skin, axis);
  return high - low;
};

/** What a closed skin holds: positive if its faces look outwards. */
function volume({ position, index }: Skin): number {
  let sum = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => position.subarray(index[i + k] * 3, index[i + k] * 3 + 3));
    sum += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]); // prettier-ignore
  }
  return sum / 6;
}

/** How many edges don't join exactly two faces that go round them in opposite ways. */
function openEdges({ index }: Skin): number {
  const seen = new Map<string, number>();
  for (let i = 0; i < index.length; i += 3) {
    const face = [index[i], index[i + 1], index[i + 2]];
    face.forEach((from, k) => {
      const to = face[(k + 1) % 3];
      const key = from < to ? `${from} ${to}` : `${to} ${from}`;
      seen.set(key, (seen.get(key) ?? 0) + (from < to ? 1 : -1));
    });
  }
  return [...seen.values()].filter(Boolean).length;
}

describe("sculpt", () => {
  it("puts a skin around a ball", () => {
    const shape = sculpt([ball([0, 1, 0], [0.5, 0.5, 0.5])], 0.04);
    for (const axis of [0, 1, 2]) expect(size(shape, axis)).toBeCloseTo(1, 1);
    expect(volume(shape)).toBeCloseTo((4 / 3) * Math.PI * 0.125, 1);
    expect(openEdges(shape)).toBe(0);
  });

  it("melts what touches and digs what is hollow", () => {
    const [a, b] = [ball([-0.2, 0, 0], [0.2, 0.2, 0.2], 0.1), ball([0.2, 0, 0], [0.2, 0.2, 0.2], 0.1)];
    expect(field([a, b], 0, 0.02, 0)).toBeLessThan(0);
    expect(field([a], -0.2, 0, 0)).toBeLessThan(0);
    expect(field([a, hollow(ball([-0.2, 0, 0], [0.1, 0.1, 0.1], 0.01))], -0.2, 0, 0)).toBeGreaterThan(0);
  });

  it("moves, turns and scales", () => {
    const [there] = moved([limb([0, 0, 0], [0, 0, 1], 0.1)], [5, 0, 0], 2, Math.PI / 2);
    expect(there.distance(7, 0, 0)).toBeCloseTo(-0.2, 5);
    expect(there.distance(5, 0, 2)).toBeGreaterThan(1);
  });
});

describe("the figures", () => {
  it.each(FIGURE_NAMES)("%s is whole and has the size of a person or a horse", (name) => {
    const shape = figure(name);
    expect(size(shape, 1)).toBeGreaterThan(0.3);
    expect(bounds(shape, 1)[1]).toBeLessThan(2.4);
    expect(Math.max(size(shape, 0), size(shape, 2))).toBeLessThan(2.9);
    expect(volume(shape)).toBeGreaterThan(0);
    expect(openEdges(shape)).toBe(0);
    expect(shape.normal.every(Number.isFinite)).toBe(true);
    expect(shape.index.length / 3).toBeLessThan(50_000);
  });
});
