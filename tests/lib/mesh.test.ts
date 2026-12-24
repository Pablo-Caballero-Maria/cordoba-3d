/** The flat pieces of the city: that each looks where it has to. */
import { describe, expect, it } from "vitest";

import { MeshBuilder } from "@/lib/world/mesh";
import { Style } from "@/lib/world/styles";

/** Twice the area of every triangle seen from above: positive if it looks up. */
function turns(facing: 1 | -1): number[] {
  const mesh = new MeshBuilder();
  mesh.flat(
    [0, 0, 100, 0, 100, 60, 0, 60],
    [0, 1, 2, 2, 3, 0],
    80,
    [Style.Industrial, 0, 1],
    [9, 9, 9, 0],
    facing,
  );
  const { position, index } = mesh.build();
  const at = (i: number): [number, number] => [position[i * 4], position[i * 4 + 2]];
  const found: number[] = [];
  for (let i = 0; i < index.length; i += 3) {
    const [[ax, az], [bx, bz], [cx, cz]] = [at(index[i]), at(index[i + 1]), at(index[i + 2])];
    found.push((bz - az) * (cx - ax) - (bx - ax) * (cz - az));
  }
  return found;
}

describe("a flat piece", () => {
  it("looks up if it is a roof", () => {
    expect(turns(1)).toEqual([6000, 6000]);
  });

  it("looks down if it is the ceiling of a porch", () => {
    expect(turns(-1)).toEqual([-6000, -6000]);
  });
});
