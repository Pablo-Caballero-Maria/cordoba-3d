/** The real world of public/world, read from disk. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";

import type { Place } from "@/lib/game/places";
import type { Transit } from "@/lib/game/transit";
import { parse, type Unpacked } from "@/lib/world/format";
import type { WorldInfo } from "@/lib/world/info";
import { Network } from "@/lib/world/network";
import { toTile, type Tile, type TileMeta } from "@/lib/world/tile";

const file = (name: string): Buffer => readFileSync(path.join(process.cwd(), "public", name));
export const readJson = <T>(name: string): T => JSON.parse(file(`world/${name}.json`).toString("utf8")) as T;

export function readBinary<Meta>(name: string): Unpacked<Meta> {
  const bytes = gunzipSync(file(name));
  return parse<Meta>(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer);
}

export const readTile = (col: number, row: number): Tile =>
  toTile(col, row, readBinary<TileMeta>(`world/tiles/${col}_${row}.bin`));
export const readNetwork = (name: string): Network => new Network(readBinary(`world/${name}.bin`).arrays);
export const places = readJson<Place[]>("places");
export const transit = readJson<Transit>("transit");
export const info = readJson<WorldInfo>("world");
