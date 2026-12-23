/** The files of public/world: that the game can read them and that they say what it expects. */
import { existsSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { CATEGORIES } from "@/lib/game/places";
import { ROUTES } from "@/lib/game/routes";
import { busesAt } from "@/lib/game/transit";
import { buildTile, transferables } from "@/lib/world/build-tile";
import { TERRAIN_SIDE, tileAt, tileKey } from "@/lib/world/constants";
import { gunzip, load, parse } from "@/lib/world/format";
import { hash, insideRing, nearestOnSegment, smoothstep, turnTowards } from "@/lib/world/geometry";
import { sampleTerrain } from "@/lib/world/tile";
import { info, places, readNetwork, readTile, transit } from "../world";

const OLD_TOWN = tileAt(-1.8, -135.9);

describe("the places", () => {
  it("have an id of their own and a known kind", () => {
    expect(places.length).toBeGreaterThan(250);
    expect(new Set(places.map(({ id }) => id)).size).toBe(places.length);
    for (const place of places) {
      expect(CATEGORIES).toContain(place.category);
      expect(place.reach).toBeGreaterThan(20);
      expect(place.sources.length).toBeGreaterThan(0);
    }
  });

  it("include every stop of the routes", () => {
    const ids = new Set(places.map(({ id }) => id));
    const missing = ROUTES.flatMap(({ stops }) => stops.filter((stop) => !ids.has(stop)));
    expect(missing).toEqual([]);
  });

  it("only show pictures with their author and licence", () => {
    for (const { image, credit, name } of places) {
      if (!image) continue;
      expect(new URL(image).hostname, name).toMatch(/^(upload|thumb)\.wikimedia\.org$/);
      expect(credit, name).toBeTruthy();
    }
  });
});

describe("the tiles", () => {
  it("are all there", () => {
    const missing = info.tiles.filter(
      ([col, row]) => !existsSync(path.join(process.cwd(), `public/world/tiles/${tileKey(col, row)}.bin`)),
    );
    expect(missing).toEqual([]);
    expect(info.counts.buildings).toBeGreaterThan(20_000);
  });

  it("become the walls, roofs and ground of the old town", () => {
    const tile = readTile(...OLD_TOWN);
    const built = buildTile(tile);
    expect(built.heights).toHaveLength(TERRAIN_SIDE ** 2);
    expect(Math.min(...built.heights)).toBeGreaterThan(-5);
    expect(Math.max(...built.heights)).toBeLessThan(80);
    expect(built.footprints.top.length).toBe(tile.volumeTop.length);
    expect(transferables(built).every((buffer) => buffer instanceof ArrayBuffer)).toBe(true);
    expect(tile.meta.owners.some(([, , , , , name]) => /Mezquita/.test(name))).toBe(true);
    expect(tile.meta.names.join()).toMatch(/Torrijos.*|Magistral González Francés/);
  });

  it("say how high the ground is between their points", () => {
    const heights = new Float32Array(TERRAIN_SIDE ** 2).map((_, i) => i % TERRAIN_SIDE);
    expect(sampleTerrain(heights, 12.5, 100)).toBeCloseTo(2.5);
    expect(sampleTerrain(heights, -50, 0)).toBe(0);
  });
});

describe("the timetable", () => {
  it("has buses on the street in the morning and none in the small hours", () => {
    expect(busesAt(transit, "workday", 9 * 3600).length).toBeGreaterThan(20);
    expect(busesAt(transit, "workday", 4 * 3600)).toEqual([]);
  });
});

describe("the streets", () => {
  const walk = readNetwork("walk");

  it("lead from the Roman bridge to the Tendillas", () => {
    const [from, to] = [
      { x: 130, z: 120 },
      { x: 8, z: -742 },
    ];
    const way = walk.route(from, to);
    let length = 0;
    for (let i = 2; i < way.length; i += 2)
      length += Math.hypot(way[i] - way[i - 2], way[i + 1] - way[i - 1]);
    const straight = Math.hypot(from.x - to.x, from.z - to.z);
    expect(length).toBeGreaterThan(straight * 0.95);
    expect(length).toBeLessThan(straight * 1.4);
    // From where one is to where one goes, not the other way round.
    expect(Math.hypot(way[0] - from.x, way[1] - from.z)).toBeLessThan(80);
    expect(Math.hypot(way[way.length - 2] - to.x, way[way.length - 1] - to.z)).toBeLessThan(80);
  });

  it("go on from each edge to another that starts where it ends", () => {
    const [edge] = walk.around(8, -742, 60);
    const end = walk.spot(edge, true, Infinity);
    const exit = walk.next(edge, true, 0.5);
    if (!exit) throw new Error("A street that leads nowhere");
    const start = walk.spot(exit.edge, exit.forward, 0);
    expect(Math.hypot(start.x - end.x, start.z - end.z)).toBeLessThan(0.2);
  });

  it("keep to the right", () => {
    const [edge] = walk.around(8, -742, 60);
    const middle = walk.spot(edge, true, 2);
    const right = walk.spot(edge, true, 2, 1);
    // Heading h goes to (sin h, cos h); its right is (-cos h, sin h).
    expect(right.x - middle.x).toBeCloseTo(-Math.cos(middle.heading));
    expect(right.z - middle.z).toBeCloseTo(Math.sin(middle.heading));
  });
});

describe("the format", () => {
  const packed = (): ArrayBuffer => {
    const header = new TextEncoder().encode('{"arrays":{"a":["int16",0,2]},"meta":{"b":1}}   ');
    const bytes = new Uint8Array(4 + header.length + 4);
    new DataView(bytes.buffer).setUint32(0, header.length, true);
    bytes.set(header, 4);
    new DataView(bytes.buffer).setInt16(4 + header.length + 2, -7, true);
    return bytes.buffer;
  };

  it("is read as views of the same memory", () => {
    const buffer = packed();
    const { arrays, meta } = parse<{ b: number }>(buffer);
    expect(meta.b).toBe(1);
    expect([...arrays.a]).toEqual([0, -7]);
    expect(arrays.a.buffer).toBe(buffer);
  });

  it("travels compressed", async () => {
    const zipped = gzipSync(new Uint8Array(packed()));
    expect((await gunzip(new Response(zipped).body!)).byteLength).toBe(packed().byteLength);
    const real = globalThis.fetch;
    globalThis.fetch = async () => new Response(zipped);
    await expect(load("/world/x.bin")).resolves.toMatchObject({ meta: { b: 1 } });
    globalThis.fetch = async () => new Response(null, { status: 404 });
    await expect(load("/world/x.bin")).rejects.toThrow("404");
    globalThis.fetch = real;
  });
});

describe("the geometry", () => {
  it("finds the nearest point of a segment", () => {
    expect(nearestOnSegment(5, 3, 0, 0, 10, 0)).toEqual({ squared: 9, share: 0.5 });
    expect(nearestOnSegment(-4, 0, 0, 0, 10, 0)).toEqual({ squared: 16, share: 0 });
    expect(nearestOnSegment(1, 1, 0, 0, 0, 0).squared).toBe(2);
  });

  it("knows the inside of a ring from the outside", () => {
    const ring = [0, 0, 10, 0, 10, 10, 5, 4, 0, 10];
    expect(insideRing(2, 3, ring, 0, 5)).toBe(true);
    expect(insideRing(5, 8, ring, 0, 5)).toBe(false);
  });

  it("turns by the shortest way", () => {
    expect(turnTowards(0.1, Math.PI * 2 - 0.1, 0.5)).toBeCloseTo(0);
    expect(smoothstep(0, 10, 5)).toBe(0.5);
    expect(hash(3)).toBe(hash(3));
  });
});
