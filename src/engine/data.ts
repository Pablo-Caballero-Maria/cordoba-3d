/** The small files the game needs from the start (public/world). */
import { worldFile } from "@/lib/world/address";
import type { Place } from "@/lib/game/places";
import type { Transit } from "@/lib/game/transit";
import { load } from "@/lib/world/format";
import { Network } from "@/lib/world/network";
import type { WorldInfo } from "@/lib/world/info";
import type { BridgeRecord, LandmarkRecord } from "./landmarks/site";

export interface GameData {
  info: WorldInfo;
  landmarks: LandmarkRecord[];
  bridges: BridgeRecord[];
  transit: Transit;
  places: Place[];
  drive: Network;
  walk: Network;
}

async function json<T>(name: string): Promise<T> {
  const response = await fetch(worldFile(`${name}.json`));
  if (!response.ok) throw new Error(`${name}.json: ${response.status}`);
  return (await response.json()) as T;
}

const network = async (name: string): Promise<Network> =>
  new Network((await load(worldFile(`${name}.bin`))).arrays);

export async function loadGameData(): Promise<GameData> {
  const [info, landmarks, bridges, transit, places, drive, walk] = await Promise.all([
    json<WorldInfo>("world"),
    json<LandmarkRecord[]>("landmarks"),
    json<BridgeRecord[]>("bridges"),
    json<Transit>("transit"),
    json<Place[]>("places"),
    network("drive"),
    network("walk"),
  ]);
  return { info, landmarks, bridges, transit, places, drive, walk };
}
