/** A view of the city as a link: /#v=x,z,height,heading,pitch,mode,hour. Whoever opens it sees the same. */

export type LinkMode = "walk" | "drive" | "fly";

export interface View {
  x: number;
  z: number;
  /** Metres over the ground. */
  up: number;
  /** Degrees. */
  yaw: number;
  pitch: number;
  mode: LinkMode;
  hour: number | null;
}

const MODES: Record<string, LinkMode> = { a: "walk", c: "drive", d: "fly" };
const LETTERS: Record<LinkMode, string> = { walk: "a", drive: "c", fly: "d" };

const short = (value: number, digits = 0): string => String(Number(value.toFixed(digits)));

export function toHash(view: View): string {
  const numbers = [short(view.x, 1), short(view.z, 1), short(view.up, 1), short(view.yaw), short(view.pitch)];
  const hour = view.hour === null ? [] : [short(view.hour, 2)];
  return `#v=${[...numbers, LETTERS[view.mode], ...hour].join(",")}`;
}

/** The view of a link, or null if it isn't one or it leads out of the map. */
export function fromHash(hash: string): View | null {
  const match = /^#v=([^&]+)$/.exec(hash);
  if (!match) return null;
  const parts = match[1].split(",");
  const [x, z, up, yaw, pitch] = parts.slice(0, 5).map(Number);
  const mode = MODES[parts[5]];
  if (!mode || ![x, z, up, yaw, pitch].every(Number.isFinite)) return null;
  if (Math.abs(x) > 15_000 || Math.abs(z) > 15_000 || up < -5 || up > 3000) return null;
  const hour = parts[6] === undefined ? null : Number(parts[6]);
  if (hour !== null && !(hour >= 0 && hour < 24)) return null;
  return { x, z, up, yaw, pitch: Math.min(Math.max(pitch, -85), 85), mode, hour };
}
