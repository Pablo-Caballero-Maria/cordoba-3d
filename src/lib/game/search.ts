/** Finds places and streets by name, without minding accents, capitals or the order of the words. */
import type { Place } from "./places";

export type Street = [name: string, x: number, z: number];

export type Found =
  | { kind: "place"; key: string; name: string; x: number; z: number; place: Place }
  | { kind: "street"; key: string; name: string; x: number; z: number };

export const normalise = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, " ")
    .trim();

/** Lower is better; Infinity if some word is missing. */
function score(name: string, words: string[]): number {
  let total = name.length / 200;
  for (const word of words) {
    const at = name.indexOf(word);
    if (at < 0) return Infinity;
    total += at === 0 ? 0 : name[at - 1] === " " ? 1 : 3;
  }
  return total;
}

export function search(
  query: string,
  places: readonly Place[],
  streets: readonly Street[],
  limit = 30,
): Found[] {
  const words = normalise(query).split(" ").filter(Boolean);
  if (!words.length) return [];
  const found: { item: Found; score: number }[] = [];
  for (const place of places) {
    const points = score(normalise(`${place.name} ${place.address ?? ""}`), words);
    if (points < Infinity) {
      const { name, x, z } = place;
      found.push({ item: { kind: "place", key: place.id, name, x, z, place }, score: points - 0.5 });
    }
  }
  streets.forEach(([name, x, z], index) => {
    const points = score(normalise(name), words);
    if (points < Infinity)
      found.push({ item: { kind: "street", key: `s${index}`, name, x, z }, score: points });
  });
  return found
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map(({ item }) => item);
}
