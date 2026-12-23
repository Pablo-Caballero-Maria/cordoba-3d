/** Where the buses are, from AUCORSA's timetable (public/world/transit.json). */
import { CORDOBA } from "./sun";

export type DayType = "workday" | "saturday" | "sunday";

export interface BusLine {
  id: string;
  name: string;
  title: string;
  color: string;
}

export interface Pattern {
  line: string;
  headsign: string;
  /** Pairs x, z of the way it follows. */
  path: number[];
  stops: number[];
  /** Metres from the start and seconds from the departure of each stop. */
  distances: number[];
  offsets: number[];
  /** Departures, in seconds from midnight. */
  trips: Partial<Record<DayType, number[]>>;
}

export interface Transit {
  lines: BusLine[];
  stops: [name: string, x: number, z: number][];
  patterns: Pattern[];
}

export interface Bus {
  /** The same for a trip during the whole of it. */
  id: string;
  line: BusLine;
  headsign: string;
  x: number;
  z: number;
  heading: number;
  nextStop: string;
}

const DAY = 86_400;
/** Seconds a bus waits at each stop. */
const PAUSE = 14;

const weekday = new Intl.DateTimeFormat("en-US", { timeZone: CORDOBA.timeZone, weekday: "short" });

export function dayType(date: Date): DayType {
  const day = weekday.format(date);
  return day === "Sun" ? "sunday" : day === "Sat" ? "saturday" : "workday";
}

/** Metres travelled some seconds after the departure, or null if the trip has ended. */
export function distanceAt(pattern: Pattern, seconds: number): { along: number; stop: number } | null {
  const { offsets, distances } = pattern;
  const last = offsets.length - 1;
  if (seconds < 0 || seconds > offsets[last]) return null;
  let stop = 1;
  while (stop < last && offsets[stop] < seconds) stop++;
  const [from, to] = [offsets[stop - 1], offsets[stop]];
  const pause = Math.min(PAUSE, (to - from) / 3);
  const share = Math.min(Math.max((seconds - from - pause) / Math.max(to - from - pause, 1), 0), 1);
  // It speeds up when it leaves a stop and brakes before the next one.
  const eased = share * share * (3 - 2 * share) * 0.6 + share * 0.4;
  return { along: distances[stop - 1] + (distances[stop] - distances[stop - 1]) * eased, stop };
}

/** The point of a line of pairs x, z at some metres from its start. */
export function pointAlong(path: number[], along: number): { x: number; z: number; heading: number } {
  let left = Math.max(along, 0);
  for (let i = 0; i + 3 < path.length; i += 2) {
    const [dx, dz] = [path[i + 2] - path[i], path[i + 3] - path[i + 1]];
    const step = Math.hypot(dx, dz);
    if (left > step && i + 5 < path.length) {
      left -= step;
      continue;
    }
    const share = step > 0 ? Math.min(left / step, 1) : 0;
    return { x: path[i] + dx * share, z: path[i + 1] + dz * share, heading: Math.atan2(dx, dz) };
  }
  return { x: path[0] ?? 0, z: path[1] ?? 0, heading: 0 };
}

/** Every bus on the street at an hour of a kind of day. */
export function busesAt(transit: Transit, day: DayType, seconds: number): Bus[] {
  const lines = new Map(transit.lines.map((line) => [line.id, line]));
  const buses: Bus[] = [];
  transit.patterns.forEach((pattern, index) => {
    const line = lines.get(pattern.line);
    if (!line) return;
    for (const start of pattern.trips[day] ?? []) {
      // The night buses of the day before run after midnight.
      for (const now of [seconds, seconds + DAY]) {
        const where = distanceAt(pattern, now - start);
        if (!where) continue;
        const nextStop = transit.stops[pattern.stops[where.stop]]?.[0] ?? "";
        buses.push({
          id: `${index}-${start}`,
          line,
          headsign: pattern.headsign,
          ...pointAlong(pattern.path, where.along),
          nextStop,
        });
      }
    }
  });
  return buses;
}

/** The next departures of a stop: line, where it goes and minutes left. */
export function departures(
  transit: Transit,
  stop: number,
  day: DayType,
  seconds: number,
  limit = 6,
): { line: BusLine; headsign: string; minutes: number }[] {
  const lines = new Map(transit.lines.map((line) => [line.id, line]));
  const found: { line: BusLine; headsign: string; minutes: number }[] = [];
  for (const pattern of transit.patterns) {
    const line = lines.get(pattern.line);
    const position = pattern.stops.indexOf(stop);
    // Nobody gets on at the last stop.
    if (!line || position < 0 || position === pattern.stops.length - 1) continue;
    for (const start of pattern.trips[day] ?? []) {
      const wait = start + pattern.offsets[position] - seconds;
      if (wait >= 0 && wait < 2 * 3600)
        found.push({ line, headsign: pattern.headsign, minutes: Math.floor(wait / 60) });
    }
  }
  return found.sort((a, b) => a.minutes - b.minutes).slice(0, limit);
}
