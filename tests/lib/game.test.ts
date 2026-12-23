import { describe, expect, it } from "vitest";

import { lead } from "@/lib/game/guide";
import { fromHash, toHash, type View } from "@/lib/game/link";
import { nearestTo, toScreen, toWorld, zoomAt } from "@/lib/game/map-view";
import { around, formatDistance, seenFrom, type Place } from "@/lib/game/places";
import {
  RANKS,
  emptyProgress,
  experience,
  levelOf,
  mergeProgress,
  newlyFinished,
  reviveProgress,
} from "@/lib/game/progress";
import { PATIO_GOAL, ROUTES, routeProgress } from "@/lib/game/routes";
import { normalise, search } from "@/lib/game/search";
import { whereName } from "@/lib/game/where";

const place = (id: string, more: Partial<Place> = {}): Place => ({
  id,
  name: id,
  category: "monument",
  x: 0,
  z: 0,
  reach: 30,
  sources: ["test"],
  ...more,
});

describe("places", () => {
  it("says distances as people do", () => {
    expect(formatDistance(7.4)).toBe("7 m");
    expect(formatDistance(384)).toBe("380 m");
    expect(formatDistance(1240)).toBe("1,2 km");
  });

  it("sorts what is around by distance", () => {
    const found = around(
      [place("far", { x: 90 }), place("near", { x: 5 }), place("out", { x: 500 })],
      { x: 0, z: 0 },
      100,
    );
    expect(found.map(({ place: { id } }) => id)).toEqual(["near", "far"]);
  });

  it("only counts as seen what is within reach and near the ground", () => {
    const places = [place("here", { x: 20 }), place("there", { x: 40 })];
    expect(seenFrom(places, { x: 0, z: 0, up: 0 }).map(({ id }) => id)).toEqual(["here"]);
    expect(seenFrom(places, { x: 0, z: 0, up: 200 })).toEqual([]);
  });
});

describe("whereName", () => {
  const bridges = [{ name: "Puente Romano", width: 9, axis: [0, 0, 95, 100, 0, 95] }];
  const places = [place("patio", { name: "Patio de los Naranjos", z: 300, reach: 50 })];

  it("prefers the bridge under one's feet, then the street, then the place", () => {
    expect(whereName("Ronda de Isasa", { x: 50, z: 3 }, bridges, places)).toBe("Puente Romano");
    expect(whereName("Ronda de Isasa", { x: 50, z: 30 }, bridges, places)).toBe("Ronda de Isasa");
    expect(whereName("", { x: 0, z: 280 }, bridges, places)).toBe("Patio de los Naranjos");
    const big = [...places, place("mosque", { name: "Mezquita", z: 200, reach: 130 })];
    expect(whereName("", { x: 0, z: 280 }, bridges, big)).toBe("Mezquita");
    expect(whereName("", { x: 0, z: 900 }, bridges, places)).toBe("");
  });
});

describe("links", () => {
  const view: View = { x: 126.4, z: -118.6, up: 0, yaw: 214, pitch: -4, mode: "walk", hour: 19.5 };

  it("go and come back the same", () => {
    expect(toHash(view)).toBe("#v=126.4,-118.6,0,214,-4,a,19.5");
    expect(fromHash(toHash(view))).toEqual(view);
    expect(fromHash(toHash({ ...view, mode: "fly", hour: null }))).toMatchObject({ mode: "fly", hour: null });
  });

  it.each([
    "",
    "#other",
    "#v=1,2,3",
    "#v=a,b,c,d,e,a",
    "#v=99999,0,0,0,0,a",
    "#v=0,0,0,0,0,z",
    "#v=0,0,0,0,0,a,25",
  ])("%s is not one", (hash) => expect(fromHash(hash)).toBeNull());
});

describe("search", () => {
  const places = [
    place("la-mezquita-catedral", { name: "La Mezquita-Catedral" }),
    place("fuente", { name: "Fuente", address: "Plaza del Potro" }),
  ];
  const streets: [string, number, number][] = [
    ["Calle Torrijos", 1, 2],
    ["Plaza del Potro", 3, 4],
    ["Calle Mezquita Aljama", 5, 6],
  ];

  it("doesn't mind accents, capitals or the order", () => {
    expect(normalise("  Ángel-María ")).toBe("angel maria");
    expect(search("catedral MEZQUITA", places, streets)[0].name).toBe("La Mezquita-Catedral");
    expect(search("plaza potro", places, streets).map(({ name }) => name)).toEqual([
      "Plaza del Potro",
      "Fuente",
    ]);
  });

  it("finds nothing without words or with one that isn't there", () => {
    expect(search("  ", places, streets)).toEqual([]);
    expect(search("mezquita sevilla", places, streets)).toEqual([]);
  });
});

describe("progress", () => {
  const save = (places: Record<string, string>, walk = 0) => ({
    ...emptyProgress(),
    places,
    distance: { walk, drive: 0, fly: 0 },
  });

  it("joins two devices without losing anything", () => {
    const joined = mergeProgress(
      save({ a: "2026-05-02", b: "2026-05-02" }, 100),
      save({ a: "2026-05-01", c: "2026-05-03" }, 40),
    );
    expect(joined.places).toEqual({ a: "2026-05-01", b: "2026-05-02", c: "2026-05-03" });
    expect(joined.distance.walk).toBe(100);
  });

  it("starts again when what was saved is broken", () => {
    expect(reviveProgress({ places: "x" })).toEqual(emptyProgress());
    expect(reviveProgress(null)).toEqual(emptyProgress());
  });

  it("gives levels that take longer and longer", () => {
    expect(levelOf(0)).toMatchObject({ level: 1, rank: RANKS[0], into: 0, size: 120 });
    expect(levelOf(120)).toMatchObject({ level: 2, into: 0, size: 240 });
    expect(levelOf(1e6).rank).toBe(RANKS.at(-1));
  });

  it("rewards a route once, when its last stop is found", () => {
    const [route] = ROUTES;
    const stops = route.stops.map((id) => place(id));
    const found = Object.fromEntries(route.stops.map((id) => [id, "2026-05-01"]));
    const all = save(found);
    const { [route.stops[0]]: _first, ...rest } = found;
    expect(newlyFinished(save(rest), stops)).toEqual([]);
    expect(newlyFinished(all, stops)).toEqual([route.id]);
    expect(newlyFinished({ ...all, routes: { [route.id]: "2026-05-01" } }, stops)).toEqual([]);
    expect(experience({ ...all, routes: { [route.id]: "2026-05-01" } }, stops)).toBe(
      stops.length * 50 + route.points,
    );
    expect(routeProgress(route, new Set(Object.keys(rest)))).toEqual({
      done: route.stops.length - 1,
      total: route.stops.length,
      next: route.stops[0],
    });
  });

  it("counts any patio for the festival", () => {
    const patios = Array.from({ length: PATIO_GOAL.target }, (_, i) => place(`p${i}`, { category: "patio" }));
    const found = Object.fromEntries(patios.map(({ id }) => [id, "2026-05-01"]));
    expect(newlyFinished(save(found), patios)).toEqual([PATIO_GOAL.id]);
  });
});

describe("the big map", () => {
  const view = { x: 100, z: 50, zoom: 2 };
  const size = { width: 800, height: 600 };

  it("keeps the point under the finger still when zooming", () => {
    const before = toWorld(view, size, 200, 100);
    const closer = zoomAt(view, size, 200, 100, 1.3);
    expect(closer.zoom).toBeCloseTo(2.6);
    expect(toScreen(closer, size, ...before)).toEqual([expect.closeTo(200), expect.closeTo(100)]);
  });

  it("finds what is under the finger", () => {
    const items = [
      { x: 100, z: 50 },
      { x: 110, z: 50 },
    ];
    expect(nearestTo(items, view, size, 418, 300, 12)).toBe(items[1]);
    expect(nearestTo(items, view, size, 500, 300, 12)).toBeNull();
  });
});

describe("the ribbon", () => {
  it("knows how much is left", () => {
    const path = [0, 0, 100, 0, 100, 50];
    expect(lead(path, 40, 3)).toEqual({ left: 113, away: 3, along: 40 });
    expect(lead(path, 100, 50).left).toBe(0);
  });
});
