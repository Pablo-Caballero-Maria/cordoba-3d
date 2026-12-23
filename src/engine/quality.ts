/** How much the machine can take: three levels, and a guess of which one suits it. */
import type { Quality } from "./world";

/** "minimal" is never offered: it is for a computer that draws without a graphics card. */
export type QualityLevel = "minimal" | "low" | "medium" | "high";

export const QUALITIES: Record<QualityLevel, Quality> = {
  minimal: {
    near: 430,
    far: 700,
    windowPixels: 512,
    tilePixels: 384,
    shadows: 512,
    trees: 0.15,
    cars: 8,
    people: 10,
    pixelRatio: 0.6,
  },
  low: {
    near: 650,
    far: 1500,
    windowPixels: 1024,
    tilePixels: 768,
    shadows: 1024,
    trees: 0.45,
    cars: 30,
    people: 40,
    pixelRatio: 1,
  },
  medium: {
    near: 1300,
    far: 2600,
    windowPixels: 2048,
    tilePixels: 1024,
    shadows: 2048,
    trees: 0.8,
    cars: 70,
    people: 110,
    pixelRatio: 1.5,
  },
  high: {
    near: 2300,
    far: 5200,
    windowPixels: 3072,
    tilePixels: 1536,
    shadows: 4096,
    trees: 1,
    cars: 120,
    people: 220,
    pixelRatio: 2,
  },
};

export function guessQuality(renderer: string, cores: number, touch: boolean): QualityLevel {
  if (/swiftshader|llvmpipe|software|basic render/i.test(renderer)) return "minimal";
  if (touch) return cores >= 8 ? "medium" : "low";
  if (/nvidia|geforce|rtx|radeon rx|apple m\d|apple gpu/i.test(renderer)) return "high";
  return cores >= 8 ? "medium" : "low";
}
