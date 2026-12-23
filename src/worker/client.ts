/** The page's side of the workers: one paints the ground and answers questions, the others build tiles. */
import { wrap, type Remote } from "comlink";

import type { Figure } from "@/lib/sculpt/figures";
import type { Skin } from "@/lib/sculpt/sculpt";
import type { Box } from "@/lib/world/info";
import type { GroundMode, Patch } from "@/lib/world/paint";
import type { People } from "@/lib/world/people";
import type { LoadedTile, WorldWorker } from "./api";

interface Hand {
  worker: Worker;
  api: Remote<WorldWorker>;
  busy: number;
}

function hire(): Hand {
  const worker = new Worker(new URL("./world.worker.ts", import.meta.url), { type: "module", name: "world" });
  return { worker, api: wrap<WorldWorker>(worker), busy: 0 };
}

export class WorldClient {
  private readonly painter = hire();
  private readonly builders: Hand[];

  constructor(list: readonly (readonly [number, number])[], cores = navigator.hardwareConcurrency || 4) {
    this.builders = Array.from({ length: Math.min(Math.max(Math.floor(cores / 3), 1), 3) }, hire);
    for (const hand of [this.painter, ...this.builders]) void hand.api.setTiles(list);
  }

  /** How many tiles can be built at the same time without queueing. */
  get capacity(): number {
    return this.builders.length * 2;
  }

  async build(col: number, row: number): Promise<LoadedTile> {
    const hand = this.builders.reduce((a, b) => (b.busy < a.busy ? b : a));
    hand.busy += 1;
    try {
      return await hand.api.build(col, row);
    } finally {
      hand.busy -= 1;
    }
  }

  paint(patch: Patch, pixels: number, mode: GroundMode, roofs = false): Promise<ImageBitmap> {
    return this.painter.api.paint(patch, pixels, mode, roofs);
  }

  paintStuff(patch: Patch, pixels: number): Promise<ImageBitmap> {
    return this.painter.api.paintStuff(patch, pixels);
  }

  pixels(urls: string[], width: number, height = width): Promise<Uint8Array<ArrayBuffer>> {
    return this.builders[this.builders.length - 1].api.pixels(urls, width, height);
  }

  people(): Promise<People> {
    return this.builders[0].api.people();
  }

  sculpt(name: Figure): Promise<Skin> {
    return this.builders[this.builders.length - 1].api.sculpt(name);
  }

  lights(city: Box, width: number): Promise<ImageBitmap> {
    return this.builders[0].api.lights(city, width);
  }

  streetAt(x: number, z: number): Promise<string> {
    return this.painter.api.streetAt(x, z);
  }

  dispose(): void {
    for (const hand of [this.painter, ...this.builders]) hand.worker.terminate();
  }
}
