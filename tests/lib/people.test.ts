/** The passers-by: their file, their skeletons and how they go from standing to walking. */
import { describe, expect, it } from "vitest";

import {
  blend,
  multiply,
  poseAt,
  readPeople,
  rotate,
  turnOf,
  undo,
  type Move,
  type People,
  type PeopleMeta,
} from "@/lib/world/people";
import { readBinary } from "../world";

const people: People = readPeople(readBinary<PeopleMeta>("people/people.bin"));
const HALF = Math.SQRT1_2;

/** Where a point of the skin ends up in a picture of a movement. */
function moved(who: number, bone: number, row: number, [x, y, z]: readonly number[]): number[] {
  const at = (row * people.width + (who * people.bones + bone) * 3) * 4;
  return [0, 4, 8].map((line) => {
    const [a, b, c, d] = people.poses.subarray(at + line, at + line + 4);
    return a * x + b * y + c * z + d;
  });
}

describe("the turns", () => {
  it("rotate, add up and can be undone", () => {
    const quarter = [0, HALF, 0, HALF] as [number, number, number, number];
    const [x, y, z] = rotate(quarter, [1, 0, 0]);
    expect([x, y, z].map((v) => Math.round(v * 1e6) / 1e6 + 0)).toEqual([0, 0, -1]);
    const none = multiply(quarter, undo(quarter));
    none.forEach((v, i) => expect(v).toBeCloseTo(i === 3 ? 1 : 0));
  });

  it("are read from any matrix, stretched or not", () => {
    const turns = [
      [0, 0, 0, 1],
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0.5, 0.5, 0.5, 0.5],
    ] as [number, number, number, number][];
    for (const turn of turns) {
      const axes = [[2, 0, 0], [0, 2, 0], [0, 0, 2]].map((axis) => rotate(turn, axis as [number, number, number])); // prettier-ignore
      const found = turnOf(axes.flatMap((axis) => [...axis, 0]));
      const alike = found.reduce((sum, v, i) => sum + v * turn[i], 0);
      expect(Math.abs(alike)).toBeCloseTo(1);
    }
  });
});

describe("the people", () => {
  it("are as many women as men, in two levels of detail", () => {
    expect(people.people).toHaveLength(16);
    expect(people.people.filter(({ sex }) => sex === "f")).toHaveLength(8);
    for (const { levels } of people.people) {
      expect(levels[0].index.length).toBeGreaterThan(levels[1].index.length * 3);
      for (const { index, place, bones } of levels) {
        expect(Math.max(...index)).toBeLessThan(place.length / 4);
        expect(Math.max(...bones)).toBeLessThan(people.bones);
      }
    }
  });

  it("stand on the ground, as tall as people are, in every movement", () => {
    people.people.forEach((person, who) => {
      const { place, bones, weights } = person.levels[1];
      for (const { start } of Object.values(person.moves)) {
        let [low, high] = [Infinity, -Infinity];
        for (let i = 0; i < place.length / 4; i += 3) {
          const spot = [0, 1, 2].map((k) => place[i * 4 + k] / 10_000);
          let y = 0;
          for (let k = 0; k < 4; k++) {
            const share = weights[i * 4 + k] / 255;
            if (share) y += moved(who, bones[i * 4 + k], start, spot)[1] * share;
          }
          low = Math.min(low, y);
          high = Math.max(high, y);
        }
        expect(high - low, person.name).toBeGreaterThan(1.45);
        expect(high - low, person.name).toBeLessThan(2.1);
        expect(Math.abs(low), person.name).toBeLessThan(0.16);
      }
    });
  });

  it("walk at the pace of a walk and run faster", () => {
    for (const { moves } of people.people) {
      expect(moves.walk.speed).toBeGreaterThan(0.8);
      expect(moves.walk.speed).toBeLessThan(2);
      expect(moves.run.speed).toBeGreaterThan(moves.walk.speed * 1.6);
    }
  });
});

describe("the movements", () => {
  const walk: Move = { start: 10, frames: 4, rate: 2, speed: 1 };

  it("begin again when they end, whatever the time", () => {
    expect(poseAt(walk, 0.25)).toEqual({ from: 10, to: 11, mix: 0.5 });
    expect(poseAt(walk, 1.75)).toEqual({ from: 13, to: 10, mix: 0.5 });
    expect(poseAt(walk, -0.25)).toEqual({ from: 13, to: 10, mix: 0.5 });
  });

  it("mix with standing still while somebody starts to walk", () => {
    const [still, moving] = [poseAt(walk, 0), poseAt(walk, 0.4)];
    expect(blend(still, moving, 0)).toBe(still);
    expect(blend(still, moving, 1)).toBe(moving);
    expect(blend(still, moving, 0.3)).toEqual({ from: 10, to: 11, mix: 0.3 });
  });
});
