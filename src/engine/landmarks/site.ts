/** What the builders of monuments work with. */
import type { BufferGeometry, Mesh, Matrix4 } from "three";

import { BASE_HEIGHT } from "@/lib/world/constants";
import type { Figure } from "@/lib/sculpt/figures";
import type { Collision, Opening } from "../collision";
import type { Finish, Kit } from "../kit";

/** public/world/landmarks.json: where a monument is. Heights are metres above the sea. */
export interface LandmarkRecord {
  id: string;
  x: number;
  z: number;
  length: number;
  width: number;
  angle: number;
  ground: number;
  lowest: number;
  outline: number[];
  porticoes?: number[][];
  /** Of the statues: who they are of, side by side, and what they are made of. */
  figures?: (Figure | "triumph")[];
  finish?: "bronze" | "stone";
}

/** Where a figure stands, how many times bigger than a person it is and where it looks: 0 is the south. */
export interface Stand {
  x: number;
  y: number;
  z: number;
  size: number;
  turn: number;
  reach?: number;
}

/** public/world/bridges.json. */
export interface BridgeRecord {
  kind: "roman" | "slab" | "cable" | "arch" | "beam" | "lane";
  name: string;
  way: number;
  width: number;
  /** x, z and height above the sea of each point of the axis. */
  axis: number[];
  outline?: number[];
}

export interface Site {
  collision: Collision;
  /** Pieces that share one mesh per monument. */
  kit: () => Kit;
  /** Adds a finished mesh; `reach` is how far it is seen from. */
  place: (geometry: BufferGeometry, x: number, z: number, reach?: number) => Mesh;
  /** The same, many times. */
  repeat: (geometry: BufferGeometry, matrices: Matrix4[], x: number, z: number, reach?: number) => void;
  /** Puts a sculpted figure, as soon as a worker has made it. */
  stand: (name: Figure, finish: Finish, at: Stand) => void;
  /** Cuts a doorway in the buildings: it is seen and it can be crossed. */
  open: (opening: Opening) => void;
  /** Something that turns or flickers. */
  animate: (update: (time: number) => void) => void;
}

export const gameY = (height: number): number => height - BASE_HEIGHT;

export function pairs(outline: number[]): [x: number, z: number][] {
  return Array.from({ length: outline.length / 2 }, (_, i) => [outline[i * 2], outline[i * 2 + 1]]);
}
