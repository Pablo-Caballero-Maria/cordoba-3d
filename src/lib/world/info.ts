/** public/world/world.json: what the pipeline built, from which sources. */

export interface Box {
  x: number;
  z: number;
  width: number;
  depth: number;
}

export interface Source {
  name: string;
  what: string;
  url: string;
  licence: string;
}

export interface WorldInfo {
  built: string;
  baseHeight: number;
  lowHeight: number;
  city: Box;
  medinaAzahara: Box;
  landscape: { x: number; z: number; size: number; step: number; photos: number };
  tiles: [col: number, row: number][];
  counts: Record<"buildings" | "volumes" | "photographed" | "portals" | "signs" | "trees" | "places", number>;
  sources: Source[];
}
