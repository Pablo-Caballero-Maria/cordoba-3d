/** How much the machine can take: three levels, and a guess of which one suits it. */
import type { Quality } from "./world";

/** "minimal" is never offered: it is for a computer that draws without a graphics card. */
export type QualityLevel = "minimal" | "low" | "medium" | "high";

export const QUALITIES: Record<QualityLevel, Quality> = {
  minimal: {
    near: 350,
    far: 550,
    windowPixels: 512,
    tilePixels: 384,
    shadows: 0,
    grass: 0,
    blades: 0,
    mirror: false,
    trees: 0.15,
    leaves: 0.45,
    props: 0.35,
    cars: 8,
    people: 10,
    pixelRatio: 0.4,
    materials: 0,
    shade: 0,
    detail: 0,
  },
  low: {
    near: 650,
    far: 1500,
    windowPixels: 1024,
    tilePixels: 768,
    shadows: 1024,
    grass: 0,
    blades: 0,
    mirror: false,
    trees: 0.45,
    leaves: 0.65,
    props: 1,
    cars: 30,
    people: 40,
    pixelRatio: 1,
    materials: 512,
    shade: 0,
    detail: 0,
  },
  medium: {
    near: 1300,
    far: 2600,
    windowPixels: 2048,
    tilePixels: 1536,
    shadows: 2048,
    grass: 28,
    blades: 0.5,
    mirror: false,
    trees: 0.8,
    leaves: 0.9,
    props: 1,
    cars: 70,
    people: 110,
    pixelRatio: 1.5,
    materials: 512,
    shade: 8,
    detail: 60,
  },
  high: {
    near: 2300,
    far: 5200,
    windowPixels: 3072,
    tilePixels: 3072,
    shadows: 4096,
    grass: 80,
    blades: 1,
    mirror: true,
    trees: 1,
    leaves: 3,
    props: 1,
    cars: 120,
    people: 220,
    pixelRatio: 2,
    materials: 1024,
    shade: 20,
    detail: 160,
  },
};

export function guessQuality(renderer: string, cores: number, touch: boolean): QualityLevel {
  if (/swiftshader|llvmpipe|software|basic render/i.test(renderer)) return "minimal";
  if (touch) return cores >= 8 ? "medium" : "low";
  if (/nvidia|geforce|rtx|radeon rx|apple m\d|apple gpu/i.test(renderer)) return "high";
  return cores >= 8 ? "medium" : "low";
}

const LEVELS: QualityLevel[] = ["minimal", "low", "medium", "high"];

/** The level below, for when this one was too much. */
export const lower = (level: QualityLevel): QualityLevel => LEVELS[Math.max(LEVELS.indexOf(level) - 1, 0)];
