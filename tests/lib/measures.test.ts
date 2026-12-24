/** Walls as their photographs show them: how they are read, cut and drawn. */
import { describe, expect, it } from "vitest";

import { UNIT } from "@/lib/world/constants";
import { FrontBuilder, FRONT, type FrontWall } from "@/lib/world/fronts";
import { Hang, PAINT, patchwork, readMeasures, RECORD, type Item, type Measure } from "@/lib/world/measures";
import { MeshBuilder, NO_OPENING, OPENED } from "@/lib/world/mesh";
import { Bay, layoutOf, LAYOUTS } from "@/lib/world/openings";
import { Face, Style } from "@/lib/world/styles";
import { LOOK, toTile } from "@/lib/world/tile";

const item = (record: number, left: number, right: number, low: number, high: number): Item => ({
  record,
  left,
  right,
  low,
  high,
  kind: Bay.Window,
  extra: 0,
  amount: 0,
  colour: [90, 80, 70],
});

const record = (left: number, low: number, width: number, height: number, kind: number): number[] => {
  const pairs = [left, low, width, height].flatMap((metres) => {
    const centimetres = Math.round(metres * 100);
    return [centimetres & 255, centimetres >> 8];
  });
  return [...pairs, kind, 0, 1, 2, 3, 4, 5, 6];
};

/** A tile with one wall of 10 metres: a door, a shop, a window over them and its balcony. */
const tile = toTile(0, 0, {
  arrays: {
    measureCorner: Uint32Array.of(7, 9),
    measureCount: Uint16Array.of(4, 1, 0, 0),
    measures: Uint8Array.from([
      ...new Array<number>(PAINT * RECORD).fill(0),
      ...record(1, 0.02, 1, 2.1, Bay.Door),
      ...record(4, 0.1, 5, 2.5, Bay.Shop),
      ...record(4.5, 3.2, 1.2, 2.2, Bay.Window),
      ...record(4.2, 3.1, 1.8, 1, Hang.Iron),
      ...new Array<number>(PAINT * RECORD).fill(0),
    ]),
    doorCorner: Uint32Array.of(7, 7),
    doorAt: Uint16Array.of(2.2 / UNIT, 9 / UNIT),
    doorNumber: Uint16Array.of(12, 14),
    doorStreet: Uint16Array.of(0, 0),
    ownerLook: new Uint8Array(LOOK),
  },
  meta: { owners: [], names: [""] },
});

const wall: FrontWall = {
  corner: 7,
  ends: [100, 100, 100 + 6 / UNIT, 100 + 8 / UNIT],
  levels: [40, 40 + 7 / UNIT, 40],
  look: [Style.Plaster, 3, 2],
  cover: 1,
  owner: 0,
  face: Face.Street,
};

describe("the measures of a wall", () => {
  it("are read by the number of its first corner", () => {
    const measures = readMeasures(tile);
    const known = measures.get(7);
    expect(known?.paint).toBe(0);
    expect(known?.openings?.map(({ kind }) => kind)).toEqual([Bay.Door, Bay.Shop, Bay.Window]);
    expect(known?.openings?.[1]).toMatchObject({ record: 4, left: 4, right: 9, low: 0.1, colour: [1, 2, 3] });
    expect(known?.hangs).toHaveLength(1);
    expect(known?.hangs[0].high).toBeCloseTo(4.1);
    // Of the other wall only its paint is known.
    expect(measures.get(9)).toEqual({ paint: 7, openings: null, hangs: [] });
  });

  it("give its windows to the walls that nobody photographed", () => {
    const looks = new Uint8Array(LOOK * 2);
    looks.set([60, 20, 24, 18, 255], LOOK + 16);
    expect(layoutOf(Style.Plaster, looks, 0)).toBe(LAYOUTS[Style.Plaster]);
    const layout = layoutOf(Style.Plaster, looks, 1);
    expect(layout.bay).toBeCloseTo(3);
    expect(layout.window[1]).toBeCloseTo(1.2);
    expect(layout.barred).toBe(1);
  });
});

describe("a measured wall", () => {
  const covered = (measure: Measure, length: number, bottom: number, top: number) => {
    const strips = patchwork(length, bottom, top, measure);
    expect(strips[0].from).toBe(0);
    expect(strips[strips.length - 1].to).toBe(length);
    let area = 0;
    for (const { from, to, zones } of strips) {
      expect(zones[0].low).toBe(bottom);
      expect(zones[zones.length - 1].high).toBe(top);
      for (const { low, high } of zones) area += (to - from) * (high - low);
    }
    expect(area).toBeCloseTo(length * (top - bottom));
    return strips;
  };

  /** Which opening the zone that has a point says that it has. */
  const zoneAt = (strips: ReturnType<typeof patchwork>, x: number, y: number) =>
    strips.find(({ from, to }) => x >= from && x <= to)?.zones.find(({ low, high }) => y >= low && y <= high);

  it("is cut so that every zone has one opening at most, the one that is there", () => {
    const openings = [
      item(3, 0.5, 1.5, 0, 2.2),
      item(4, 2, 7, 0.1, 2.6),
      ...[0, 1, 2, 3].map((i) => item(5 + i, 0.6 + i * 1.8, 1.8 + i * 1.8, 3.4, 5)),
      ...[0, 1].map((i) => item(9 + i, 1 + i * 3.5, 2.5 + i * 3.5, 6.5, 8)),
    ];
    const hangs = [item(11, 0.4, 5.6, 3.2, 4.2)];
    const strips = covered({ paint: 0, openings, hangs }, 8, 0, 9);
    for (const one of openings) {
      for (const x of [one.left + 0.01, (one.left + one.right) / 2, one.right - 0.01])
        for (const y of [one.low + 0.01, one.high - 0.01])
          expect(zoneAt(strips, x, y)?.opening?.record).toBe(one.record);
    }
    for (const x of [0.41, 3, 5.59]) expect(zoneAt(strips, x, 3.5)?.hang?.record).toBe(11);
    expect(strips.length).toBeLessThan(9);
  });

  it("without anything in it stays in one piece", () => {
    expect(covered({ paint: 0, openings: [], hangs: [] }, 5, 1, 4)).toHaveLength(1);
  });

  it("has no gaps between its triangles", () => {
    const mesh = new MeshBuilder();
    const strips = new FrontBuilder(tile).addMeasured(wall);
    if (!strips) throw new Error("It should be measured");
    mesh.measuredWall(wall.ends, wall.levels, wall.look, [0, 0, 0, 0], wall.face, strips, 0);
    const { position, index, owner, facade } = mesh.build();
    const point = (i: number) => Array.from(position.subarray(i * 4, i * 4 + 3)).join();
    const edges = new Map<string, number>();
    let area = 0;
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = index.subarray(i, i + 3);
      for (const [p, q] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        const [from, to] = [point(p), point(q)];
        // Every edge is walked once each way, except those around the wall.
        edges.set(`${from} ${to}`, (edges.get(`${from} ${to}`) ?? 0) + 1);
      }
      const at = (k: number) => [facade[k * 4], facade[k * 4 + 1]];
      const [[ax, ay], [bx, by], [cx, cy]] = [at(a), at(b), at(c)];
      const twice = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      expect(twice).toBeGreaterThan(0);
      area += twice / 2;
    }
    expect(area).toBeCloseTo((10 / UNIT) * (7 / UNIT));
    let outline = 0;
    for (const [edge, times] of edges) {
      expect(times).toBe(1);
      const [from, to] = edge.split(" ");
      if (edges.has(`${to} ${from}`)) continue;
      const [[ax, ay, az], [bx, by, bz]] = [from, to].map((text) => text.split(",").map(Number));
      outline += Math.hypot(bx - ax, by - ay, bz - az);
    }
    expect(outline).toBeCloseTo(2 * (10 / UNIT + 7 / UNIT));
    const records = new Set(Array.from({ length: owner.length / 4 }, (_, i) => owner[i * 4 + 1]));
    expect([...records].sort()).toEqual([3, 4, 5].map((first) => first + OPENED));
    expect(records.has(NO_OPENING)).toBe(false);
  });

  it("has the number of its portal beside the door that was seen", () => {
    const builder = new FrontBuilder(tile);
    builder.addMeasured(wall);
    const { doorSpot, doorHead, frontMeasure } = builder.build();
    expect([...frontMeasure]).toEqual([PAINT, 3, 1]);
    // There is only one door for two numbers.
    expect(doorHead).toHaveLength(FRONT.doorHead);
    expect(doorHead[2]).toBe(12);
    expect(doorSpot[0]).toBeCloseTo(100 * UNIT + 1.5 * 0.6);
    expect(doorSpot[2]).toBeCloseTo(100 * UNIT + 1.5 * 0.8);
  });
});
