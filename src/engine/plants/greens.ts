/** The green of every tree: that of the leaves of its species, taken towards what the aerial photo shows there. */
import { Species } from "@/lib/world/styles";

type Rgb = readonly [number, number, number];

/** The mean light that the leaves of each species return in the atlas (public/materials/foliage.webp). */
const LEAVES: Record<number, Rgb> = {
  [Species.Broadleaf]: [0.113, 0.183, 0.029],
  [Species.Orange]: [0.023, 0.079, 0.01],
  [Species.Palm]: [0.1, 0.15, 0.037],
  [Species.Cypress]: [0.03, 0.062, 0.019],
  [Species.Pine]: [0.084, 0.139, 0.036],
  [Species.HolmOak]: [0.048, 0.073, 0.023],
  [Species.Olive]: [0.153, 0.175, 0.098],
  [Species.Poplar]: [0.138, 0.215, 0.033],
};

/** Leaves shade each other: a crown seen from above is darker than its leaves. */
const SELF_SHADE = 1.7;
/** How much the photo has to say. */
const TRUST = 0.75;
/** The most a colour is multiplied by. */
export const MOST = 3;

const toLight = (value: number): number => (value / 255) ** 2.2;

/** What to multiply the leaves of a tree by, given its colour in the photo and a number from 0 to 1 of its own. */
export function greenOf(species: number, red: number, green: number, blue: number, luck: number): Rgb {
  // No two trees are the same green.
  const mood = [0.86 + luck * 0.26, 0.92 + luck * 0.14, 0.84 + luck * 0.18] as const;
  const leaves = LEAVES[species];
  if (!leaves || !(red || green || blue)) return mood;
  const seen = [red, green, blue].map((value) => toLight(value) * SELF_SHADE);
  const mix = (i: 0 | 1 | 2): number => {
    const wanted = leaves[i] * (1 - TRUST) + seen[i] * TRUST;
    return Math.min(Math.max((wanted / leaves[i]) * (0.94 + luck * 0.12), 0.3), MOST);
  };
  return [mix(0), mix(1), mix(2)];
}
