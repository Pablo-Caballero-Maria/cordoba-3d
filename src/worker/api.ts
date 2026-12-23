/** What the world's workers do. The page calls it through comlink (client.ts). */
import { transfer } from "comlink";

import { buildTile, transferables, type BuiltTile } from "@/lib/world/build-tile";
import { ORIGIN, TILE_SIZE, UNIT, tileKey } from "@/lib/world/constants";
import { load } from "@/lib/world/format";
import type { Box } from "@/lib/world/info";
import { nearestOnSegment } from "@/lib/world/geometry";
import { paintGround, paintLights, type GroundMode, type Patch } from "@/lib/world/paint";
import { Way } from "@/lib/world/styles";
import { sampleTerrain, toTile, type Owner, type Tile, type TileMeta } from "@/lib/world/tile";

/** Trees and props of a tile, ready to be placed: x, y, z and height or angle; and what they are. */
export interface Placed {
  spots: Float32Array;
  kinds: Uint8Array;
}

export interface LoadedTile extends BuiltTile {
  trees: Placed;
  props: Placed;
  owners: Owner[];
}

/** Keeps the last things used. */
class Recent<T> {
  private readonly items = new Map<string, Promise<T>>();
  constructor(
    private readonly limit: number,
    private readonly drop?: (item: T) => void,
  ) {}

  get(key: string, make: () => Promise<T>): Promise<T> {
    const known = this.items.get(key);
    if (known) {
      this.items.delete(key);
      this.items.set(key, known);
      return known;
    }
    const made = make();
    this.items.set(key, made);
    made.catch(() => this.items.delete(key));
    if (this.items.size > this.limit) {
      const [oldest, item] = this.items.entries().next().value as [string, Promise<T>];
      this.items.delete(oldest);
      if (this.drop) void item.then(this.drop, () => undefined);
    }
    return made;
  }
}

const tiles = new Recent<Tile>(24);
const photos = new Recent<ImageBitmap | null>(12, (photo) => photo?.close());
const known = new Set<string>();

const readTile = (col: number, row: number): Promise<Tile> =>
  tiles.get(tileKey(col, row), async () =>
    toTile(col, row, await load<TileMeta>(`/world/tiles/${tileKey(col, row)}.bin`)),
  );

async function fetchImage(url: string): Promise<ImageBitmap | null> {
  const response = await fetch(url);
  return response.ok ? createImageBitmap(await response.blob()) : null;
}

const readPhoto = (col: number, row: number): Promise<ImageBitmap | null> =>
  photos.get(tileKey(col, row), () => fetchImage(`/world/photo/${tileKey(col, row)}.webp`));

/** The tiles a patch touches, among those that exist. */
function touched(patch: Patch): [number, number][] {
  const found: [number, number][] = [];
  const last = (v: number) => Math.ceil(v / TILE_SIZE) - 1;
  for (let row = Math.floor(patch.z / TILE_SIZE); row <= last(patch.z + patch.size); row++) {
    for (let col = Math.floor(patch.x / TILE_SIZE); col <= last(patch.x + patch.size); col++) {
      if (known.has(tileKey(col, row))) found.push([col, row]);
    }
  }
  return found;
}

/** The IGN's orthophoto of a patch at its full detail (25 cm), straight from its public service. */
function finePhotoUrl(patch: Patch, pixels: number): string {
  const x0 = ORIGIN.x + patch.x;
  const y1 = ORIGIN.y - patch.z;
  const query = new URLSearchParams({
    service: "WMS",
    version: "1.3.0",
    request: "GetMap",
    layers: "OI.OrthoimageCoverage",
    styles: "",
    crs: "EPSG:25830",
    bbox: [x0, y1 - patch.size, x0 + patch.size, y1].join(","),
    width: String(pixels),
    height: String(pixels),
    format: "image/jpeg",
  });
  return `https://www.ign.es/wms-inspire/pnoa-ma?${query}`;
}

function place(tile: Tile, heights: Float32Array): { trees: Placed; props: Placed } {
  const spots = (plan: Int16Array, last: (i: number) => number): Float32Array => {
    const placed = new Float32Array((plan.length / 2) * 4);
    for (let i = 0; i < plan.length / 2; i++) {
      const x = plan[i * 2] * UNIT;
      const z = plan[i * 2 + 1] * UNIT;
      placed.set([x, sampleTerrain(heights, x, z), z, last(i)], i * 4);
    }
    return placed;
  };
  return {
    trees: { spots: spots(tile.treePlan, (i) => tile.treeHeight[i] / 5), kinds: tile.treeSpecies.slice() },
    props: {
      spots: spots(tile.propPlan, (i) => (tile.propHead[i * 3 + 1] / 256) * Math.PI * 2),
      kinds: tile.propHead.slice(),
    },
  };
}

export const worldWorker = {
  /** Tells the worker which tiles exist. */
  setTiles(list: readonly (readonly [number, number])[]): void {
    for (const [col, row] of list) known.add(tileKey(col, row));
  },

  async build(col: number, row: number): Promise<LoadedTile> {
    const tile = await readTile(col, row);
    const built = buildTile(tile);
    const { trees, props } = place(tile, built.heights);
    const loaded: LoadedTile = { ...built, trees, props, owners: tile.meta.owners };
    const placed = [trees.spots, trees.kinds, props.spots, props.kinds].map(
      (view) => view.buffer as ArrayBuffer,
    );
    return transfer(loaded, [...transferables(built), ...placed]);
  },

  /** The ground of a patch, as a picture ready to be a texture. */
  async paint(patch: Patch, pixels: number, mode: GroundMode, fine: boolean): Promise<ImageBitmap> {
    const canvas = new OffscreenCanvas(pixels, pixels);
    const pen = canvas.getContext("2d", { alpha: false });
    if (!pen) throw new Error("No canvas in this worker");
    const spots = touched(patch);
    const [found, pictures] = await Promise.all([
      Promise.all(spots.map(([col, row]) => readTile(col, row))),
      Promise.all(spots.map(([col, row]) => readPhoto(col, row).catch(() => null))),
    ]);
    paintGround(pen, patch, pixels, found, pictures, mode);
    if (mode === "photo" && fine) {
      const detail = await fetchImage(
        finePhotoUrl(patch, Math.min(pixels, Math.round(patch.size * 4))),
      ).catch(() => null);
      if (detail) {
        // The same light the pipeline gives to the stored pictures.
        pen.filter = "brightness(1.22) saturate(1.12)";
        pen.drawImage(detail, 0, 0, pixels, pixels);
        pen.filter = "none";
        detail.close();
      }
    }
    const picture = canvas.transferToImageBitmap();
    return transfer(picture, [picture]);
  },

  /** How lit every street of the city is at night, seen from above. */
  async lights(city: Box, width: number): Promise<ImageBitmap> {
    const files = await Promise.all(["drive", "walk"].map((name) => load(`/world/${name}.bin`)));
    const height = Math.round((width * city.depth) / city.width);
    const canvas = new OffscreenCanvas(width, height);
    const pen = canvas.getContext("2d", { alpha: false });
    if (!pen) throw new Error("No canvas in this worker");
    paintLights(
      pen,
      city,
      width,
      files.map((file) => file.arrays),
    );
    const picture = canvas.transferToImageBitmap();
    return transfer(picture, [picture]);
  },

  /** The name of the street at a point, or the nearest one within 30 m. */
  async streetAt(x: number, z: number): Promise<string> {
    const col = Math.floor(x / TILE_SIZE);
    const row = Math.floor(z / TILE_SIZE);
    if (!known.has(tileKey(col, row))) return "";
    const tile = await readTile(col, row);
    const px = (x - col * TILE_SIZE) / UNIT;
    const pz = (z - row * TILE_SIZE) / UNIT;
    let best = (30 / UNIT) ** 2;
    let name = 0;
    let first = 0;
    tile.streetLength.forEach((count, i) => {
      if (tile.streetName[i] && tile.streetHead[i * 4] !== Way.Rail) {
        for (let k = first; k + 1 < first + count; k++) {
          const [ax, az, bx, bz] = tile.streetPlan.subarray(k * 2, k * 2 + 4);
          const { squared } = nearestOnSegment(px, pz, ax, az, bx, bz);
          if (squared < best) {
            best = squared;
            name = tile.streetName[i];
          }
        }
      }
      first += count;
    });
    return tile.meta.names[name] ?? "";
  },
};

export type WorldWorker = typeof worldWorker;
