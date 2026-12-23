import { afterEach, describe, expect, it, vi } from "vitest";

import { atHour, formatHour, localHour, sunPosition } from "@/lib/game/sun";
import { busesAt, dayType, departures, distanceAt, pointAlong, type Transit } from "@/lib/game/transit";
import { describe as weatherText, fetchWeather, readReport } from "@/lib/game/weather";

const DEGREES = 180 / Math.PI;

describe("the sun over Córdoba", () => {
  it("is where the almanac says", () => {
    // Solar noon of the summer solstice: 90 − 37.88 + 23.44.
    const noon = sunPosition(new Date("2026-06-21T12:21:00Z"));
    expect(noon.altitude * DEGREES).toBeCloseTo(75.5, 0);
    expect(noon.azimuth * DEGREES).toBeCloseTo(180, -1);
    expect(sunPosition(new Date("2026-06-21T00:00:00Z")).altitude).toBeLessThan(0);
  });

  it("rises in the east and sets in the west", () => {
    expect(sunPosition(new Date("2026-03-20T07:00:00Z")).azimuth * DEGREES).toBeLessThan(120);
    expect(sunPosition(new Date("2026-03-20T17:30:00Z")).azimuth * DEGREES).toBeGreaterThan(240);
  });

  it("goes by the clock of Córdoba", () => {
    expect(localHour(new Date("2026-07-01T10:30:00Z"))).toBe(12.5);
    expect(localHour(new Date("2026-12-23T10:30:00Z"))).toBe(11.5);
    expect(localHour(atHour(new Date("2026-07-01T10:30:00Z"), 20))).toBeCloseTo(20);
    expect(formatHour(9.75)).toBe("09:45");
    expect(formatHour(24)).toBe("00:00");
  });
});

describe("the buses", () => {
  const transit: Transit = {
    lines: [{ id: "1", name: "1", title: "Centro", color: "#00f" }],
    stops: [
      ["Uno", 0, 0],
      ["Dos", 100, 0],
      ["Tres", 100, 100],
    ],
    patterns: [
      {
        line: "1",
        headsign: "Tres",
        path: [0, 0, 100, 0, 100, 100],
        stops: [0, 1, 2],
        distances: [0, 100, 200],
        offsets: [0, 60, 120],
        trips: { workday: [36_000, 86_380] },
      },
    ],
  };

  it("know what day it is in Córdoba", () => {
    expect(dayType(new Date("2026-12-25T23:30:00Z"))).toBe("saturday");
    expect(dayType(new Date("2026-12-27T12:00:00Z"))).toBe("sunday");
    expect(dayType(new Date("2026-12-23T12:00:00Z"))).toBe("workday");
  });

  it("wait at the stops and reach the next one on time", () => {
    const [pattern] = transit.patterns;
    expect(distanceAt(pattern, 5)?.along).toBe(0);
    expect(distanceAt(pattern, 60)?.along).toBe(100);
    expect(distanceAt(pattern, 121)).toBeNull();
  });

  it("are on the street only during their trips", () => {
    expect(busesAt(transit, "workday", 35_990)).toEqual([]);
    expect(busesAt(transit, "sunday", 36_010)).toEqual([]);
    const [bus] = busesAt(transit, "workday", 36_060);
    expect(bus).toMatchObject({ x: 100, headsign: "Tres" });
    // The one that left before midnight.
    expect(busesAt(transit, "workday", 60)).toHaveLength(1);
  });

  it("are announced at the stops", () => {
    expect(departures(transit, 1, "workday", 36_000 - 240)).toEqual([
      { line: transit.lines[0], headsign: "Tres", minutes: 5 },
    ]);
    expect(departures(transit, 2, "workday", 35_000)).toEqual([]);
  });

  it("follow their route", () => {
    expect(pointAlong([0, 0, 100, 0, 100, 100], 150)).toEqual({ x: 100, z: 50, heading: 0 });
    expect(pointAlong([0, 0, 100, 0], 500)).toMatchObject({ x: 100, z: 0 });
  });
});

describe("the weather", () => {
  const answer = (current: Partial<Record<string, number>>) => ({
    current: {
      temperature_2m: 21.4,
      precipitation: 0,
      weather_code: 0,
      cloud_cover: 10,
      wind_speed_10m: 8.6,
      ...current,
    },
  });
  afterEach(() => vi.unstubAllGlobals());

  it("becomes a sky", () => {
    expect(readReport(answer({}))).toEqual({
      temperature: 21,
      wind: 9,
      text: "Despejado",
      clouds: 0.1,
      rain: 0,
      fog: 0,
    });
    expect(readReport(answer({ weather_code: 63, precipitation: 4 }))).toMatchObject({
      text: "Lluvia",
      rain: 0.75,
    });
    expect(readReport(answer({ weather_code: 45 })).fog).toBeGreaterThan(0);
  });

  it("has a word for every code", () => {
    expect([2, 3, 53, 73, 81, 96, 40].map(weatherText)).toEqual([
      "Poco nuboso",
      "Nublado",
      "Llovizna",
      "Nieve",
      "Chubascos",
      "Tormenta",
      "Variable",
    ]);
  });

  it("is asked of Open-Meteo", async () => {
    const fetched = vi.fn(async () => Response.json(answer({ weather_code: 3 })));
    vi.stubGlobal("fetch", fetched);
    await expect(fetchWeather()).resolves.toMatchObject({ text: "Nublado" });
    vi.stubGlobal("fetch", async () => new Response("", { status: 500 }));
    await expect(fetchWeather()).rejects.toThrow("500");
  });
});
