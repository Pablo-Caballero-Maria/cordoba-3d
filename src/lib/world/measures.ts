/**
 * What the photographs of the cadastre say of a wall: how it is painted, where its windows and doors really are
 * and the balconies and awnings that hang from it. The pipeline (measures.py, tiles.py) leaves it in records that
 * go as they are to the graphics card, where the buildings' shader reads them.
 *
 * A wall is cut in zones so that none has more than one opening nor more than one balcony: then a vertex only has
 * to say which record has its zone's.
 */
import type { TileArrays } from "./tile";

/** Bytes of a record. A wall has three with its bands of paint, one per opening and one per thing that hangs. */
export const RECORD = 16;
export const PAINT = 3;
export const BANDS = 8;

/** What an opening has besides, in the byte of its kind (Bay, in openings.ts). */
export const Extra = { Bars: 16, Framed: 32, Leaves: 64 } as const;

export const Hang = { Iron: 1, Solid: 2, Glazed: 3, Awning: 4 } as const;

/** An opening or something that hangs: metres from the start of its wall and over its ground. */
export interface Item {
  record: number;
  left: number;
  right: number;
  low: number;
  high: number;
  /** Bay or Hang. */
  kind: number;
  /** Bits of Extra, if it is an opening. */
  extra: number;
  /** How much of an opening is shuttered, or how many metres a balcony sticks out. */
  amount: number;
  colour: readonly [red: number, green: number, blue: number];
}

export interface Measure {
  /** The record where its bands of paint start. */
  paint: number;
  /** Nothing if nobody saw enough of the wall to know. */
  openings: Item[] | null;
  hangs: Item[];
}

const KIND = 15;

export function readItem(records: Uint8Array, record: number, hangs: boolean): Item {
  const at = record * RECORD;
  const [left, low, width, height] = [0, 2, 4, 6].map(
    (i) => (records[at + i] + records[at + i + 1] * 256) / 100,
  );
  const [head, amount, red, green, blue] = records.subarray(at + 8, at + 13);
  return {
    record,
    left,
    right: left + width,
    low,
    high: low + height,
    kind: hangs ? head : head & KIND,
    extra: hangs ? 0 : head & ~KIND,
    amount: hangs ? amount / 50 : amount / 255,
    colour: [red, green, blue],
  };
}

/** The items of some consecutive records. */
export const readItems = (records: Uint8Array, first: number, count: number, hangs: boolean): Item[] =>
  Array.from({ length: count }, (_, i) => readItem(records, first + i, hangs));

/** What is known of the walls of a tile, by the number of their first corner. */
export function readMeasures(
  tile: Pick<TileArrays, "measureCorner" | "measureCount" | "measures">,
): Map<number, Measure> {
  const found = new Map<number, Measure>();
  let record = 0;
  tile.measureCorner.forEach((corner, i) => {
    const [opened, hangs] = tile.measureCount.subarray(i * 2, i * 2 + 2);
    const first = record + PAINT;
    const count = Math.max(opened - 1, 0);
    found.set(corner, {
      paint: record,
      openings: opened ? readItems(tile.measures, first, count, false) : null,
      hangs: readItems(tile.measures, first + count, hangs, true),
    });
    record = first + count + hangs;
  });
  return found;
}

/** A rectangle of a wall with at most one opening and one thing that hangs. */
export interface Zone {
  low: number;
  high: number;
  opening: Item | null;
  hang: Item | null;
}

/** A vertical strip of a wall, with its zones from the ground up. */
export interface Strip {
  from: number;
  to: number;
  zones: Zone[];
}

/** Metres around an opening where its frame, its sill or its shade can be. */
const AROUND = 0.35;

const middle = (a: number, b: number): number => (a + b) / 2;

/** The fewest vertical cuts that part every two things that are side by side. */
function cutsBetween(groups: readonly (readonly Item[])[]): number[] {
  const gaps: [number, number][] = [];
  for (const items of groups) {
    for (const a of items) {
      for (const b of items) {
        const level = Math.min(a.high, b.high) - Math.max(a.low, b.low) > -AROUND;
        if (a !== b && level && middle(a.left, a.right) < middle(b.left, b.right)) {
          gaps.push(
            a.right < b.left ? [a.right, b.left] : [middle(a.right, b.left), middle(a.right, b.left)],
          );
        }
      }
    }
  }
  gaps.sort((a, b) => a[0] - b[0]);
  const cuts: number[] = [];
  let [start, end] = [-Infinity, Infinity];
  for (const [from, to] of gaps) {
    if (from <= end) [start, end] = [Math.max(start, from), Math.min(end, to)];
    else {
      cuts.push(middle(start, end));
      [start, end] = [from, to];
    }
  }
  if (gaps.length) cuts.push(middle(start, end));
  return cuts;
}

/** The items of a strip that don't share their height with another, from the ground up. */
function stacked(items: readonly Item[], from: number, to: number): Item[] {
  const within = (item: Item): number => Math.min(item.right, to) - Math.max(item.left, from);
  const kept: Item[] = [];
  for (const item of items.filter((one) => within(one) > -AROUND).sort((a, b) => within(b) - within(a))) {
    if (kept.every((other) => other.low >= item.high || other.high <= item.low)) kept.push(item);
  }
  return kept.sort((a, b) => a.low - b.low);
}

/** Cuts a wall in strips and zones. `bottom` and `top` are its heights over the ground. */
export function patchwork(length: number, bottom: number, top: number, measure: Measure): Strip[] {
  const groups = [measure.openings ?? [], measure.hangs];
  const inside = cutsBetween(groups).filter((cut) => cut > 0.1 && cut < length - 0.1);
  const edges = [0, ...inside, length];
  return edges.slice(1).map((to, i) => {
    const from = edges[i];
    const [openings, hangs] = groups.map((items) => stacked(items, from, to));
    const between = (items: readonly Item[]): number[] =>
      items.slice(1).map((item, k) => middle(items[k].high, item.low));
    const [openingCuts, hangCuts] = [between(openings), between(hangs)];
    const levels = [...new Set([bottom, ...openingCuts, ...hangCuts, top])]
      .filter((level) => level >= bottom && level <= top)
      .sort((a, b) => a - b);
    const at = (items: readonly Item[], cuts: readonly number[], level: number): Item | null =>
      items[cuts.filter((cut) => cut < level).length] ?? null;
    return {
      from,
      to,
      zones: levels.slice(1).map((high, k) => {
        const half = middle(levels[k], high);
        return {
          low: levels[k],
          high,
          opening: at(openings, openingCuts, half),
          hang: at(hangs, hangCuts, half),
        };
      }),
    };
  });
}
