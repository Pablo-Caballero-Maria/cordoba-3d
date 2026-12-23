import { describe, expect, it } from "vitest";

import { bendsOf } from "@/lib/world/bends";
import { Path } from "@/lib/world/path";

/** A plan in units of 5 cm from corners in metres. */
const ring = (corners: [number, number][]) => ({
  plan: corners.flat().map((metres) => Math.round(metres * 20)),
  first: 0,
  count: corners.length,
  hidden: corners.map(() => 0),
  face: corners.map(() => 2),
});

const round = (sides: number, radius: number): [number, number][] =>
  Array.from({ length: sides }, (_, i) => {
    const angle = (i / sides) * 2 * Math.PI;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  });

describe("bendsOf", () => {
  it("leaves the four walls of a house alone", () => {
    expect(bendsOf(ring([[0, 0], [10, 0], [10, 8], [0, 8]]))).toEqual([]); // prettier-ignore
  });

  it("joins the short edges of a rounded corner", () => {
    const corner = round(16, 4)
      .slice(0, 5)
      .map(([x, z]): [number, number] => [x + 10, z + 10]);
    // From (14, 10) to (10, 14) in four stretches; the other two walls are long.
    expect(bendsOf(ring([...corner, [0, 14], [0, 0], [14, 0]]))).toEqual([[0, 1, 2, 3]]);
  });

  it("takes a round tower as one wall that goes all the way round", () => {
    expect(bendsOf(ring(round(14, 3)))).toEqual([Array.from({ length: 14 }, (_, i) => i)]);
  });

  it("stops where a neighbour hides the wall or it looks at something else", () => {
    const tower = ring(round(14, 3));
    tower.hidden[5] = 255;
    tower.face[10] = 1;
    expect(bendsOf(tower)).toEqual([
      [6, 7, 8, 9],
      [11, 12, 13, 0, 1, 2, 3, 4],
    ]);
  });

  it("starts where the wall does, even if that is the end of the ring", () => {
    const tower = ring(round(14, 3));
    tower.hidden[2] = 255;
    expect(bendsOf(tower)[0][0]).toBe(3);
    expect(bendsOf(tower)[0]).toHaveLength(13);
  });
});

describe("Path", () => {
  const path = new Path([[0, 0], [3, 0], [3, 4]]); // prettier-ignore

  it("knows how long it is and where each stretch starts", () => {
    expect(path.before).toEqual([0, 3, 7]);
    expect(path.length).toBe(7);
  });

  it("gives the point and the direction at any distance", () => {
    expect(path.at(1)).toEqual({ x: 1, z: 0, dx: 1, dz: 0 });
    expect(path.at(5)).toEqual({ x: 3, z: 2, dx: 0, dz: 1 });
  });
});
