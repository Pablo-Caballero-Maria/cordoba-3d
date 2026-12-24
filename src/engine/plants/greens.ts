/** The green of every tree: that of the leaves of its species, taken towards what the aerial photo shows there. */
import { Species } from "@/lib/world/styles";

type Rgb = readonly [number, number, number];

/** The mean light that the leaves of each species return in the atlas (public/materials/foliage.webp). */
const LEAVES: Record<number, Rgb> = {
  [Species.Broadleaf]: [0.138, 0.17, 0.1],
  [Species.Orange]: [0.045, 0.07, 0.039],
  [Species.Palm]: [0.121, 0.144, 0.092],
  [Species.Cypress]: [0.043, 0.058, 0.038],
  [Species.Pine]: [0.111, 0.136, 0.089],
  [Species.HolmOak]: [0.058, 0.069, 0.047],
  [Species.Olive]: [0.165, 0.175, 0.14],
  [Species.Poplar]: [0.165, 0.2, 0.118],
};

/** Leaves shade each other: a crown seen from above is darker than its leaves. */
const SELF_SHADE = 1.7;
/** How much the photo has to say. */
const TRUST = 0.75;
/** How much blue and red a leaf has at the most and at the least for its green: the shade in the photo is bluish. */
const [BLUEST, LEAST_RED] = [0.6, 0.8];
/** The most red for the green of those that never turn: a brown one in the photo is the ground among its leaves. */
const EVERGREEN_RED = 0.92;
const TURNS: ReadonlySet<number> = new Set([Species.Broadleaf, Species.Poplar]);
/** The most a colour is multiplied by. */
export const MOST = 4;

const toLight = (value: number): number => (value / 255) ** 2.2;

/** What to multiply the leaves of a tree by, given its colour in the photo and a number from 0 to 1 of its own. */
export function greenOf(species: number, red: number, green: number, blue: number, luck: number): Rgb {
  // No two trees are the same green.
  const mood = [0.86 + luck * 0.26, 0.92 + luck * 0.14, 0.84 + luck * 0.18] as const;
  const leaves = LEAVES[species];
  if (!leaves || !(red || green || blue)) return mood;
  const [r, g, b] = [red, green, blue].map((value) => toLight(value) * SELF_SHADE);
  const most = TURNS.has(species) ? Infinity : g * EVERGREEN_RED;
  const seen = [Math.min(Math.max(r, g * LEAST_RED), most), g, Math.min(b, g * BLUEST)];
  const mix = (i: 0 | 1 | 2): number => {
    const wanted = leaves[i] * (1 - TRUST) + seen[i] * TRUST;
    return Math.min(Math.max((wanted / leaves[i]) * (0.94 + luck * 0.12), 0.3), MOST);
  };
  return [mix(0), mix(1), mix(2)];
}
