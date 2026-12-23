/**
 * The passers-by's file (public/people/people.bin, made by scripts/people.mjs) and their skeletons: it works out
 * once where every bone of every person is in every picture of their movements, for the graphics card to read.
 */

import type { Unpacked } from "./format";

export interface PeopleMeta {
  /** From the axes of the avatars to the game's. */
  toGame: number[];
  /** The bone each one hangs from, or -1. */
  parents: number[];
  levels: number;
  people: { name: string; sex: Sex }[];
  moves: Record<Sex, { name: MoveName; rate: number; frames: number; speed: number }[]>;
}

type Sex = "m" | "f";
export type MoveName = "walk" | "run" | "idle" | "talk";

export interface PersonMesh {
  /** Tenths of millimetre, with a fourth number that is not used. */
  place: Int16Array<ArrayBuffer>;
  normal: Int8Array<ArrayBuffer>;
  uv: Uint16Array<ArrayBuffer>;
  bones: Uint8Array<ArrayBuffer>;
  weights: Uint8Array<ArrayBuffer>;
  index: Uint16Array<ArrayBuffer>;
}

const PARTS = ["place", "normal", "uv", "bones", "weights", "index"] as const;

export interface Move {
  /** Its first picture in the person's column, and how many there are. */
  start: number;
  frames: number;
  /** Pictures per second, and metres per second at that pace. */
  rate: number;
  speed: number;
}

export interface Person {
  name: string;
  sex: Sex;
  levels: PersonMesh[];
  moves: Record<MoveName, Move>;
}

export interface People {
  people: Person[];
  /** Three points per bone (the rows of its matrix), a column of them per person and a row per picture. */
  poses: Float32Array<ArrayBuffer>;
  width: number;
  height: number;
  bones: number;
}

type Turn = [x: number, y: number, z: number, w: number];
type Spot = [x: number, y: number, z: number];

export const multiply = ([ax, ay, az, aw]: Turn, [bx, by, bz, bw]: Turn): Turn => [
  aw * bx + ax * bw + ay * bz - az * by,
  aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw,
  aw * bw - ax * bx - ay * by - az * bz,
];

export const undo = ([x, y, z, w]: Turn): Turn => [-x, -y, -z, w];

export function rotate([x, y, z, w]: Turn, [vx, vy, vz]: Spot): Spot {
  const [tx, ty, tz] = [2 * (y * vz - z * vy), 2 * (z * vx - x * vz), 2 * (x * vy - y * vx)];
  return [vx + w * tx + y * tz - z * ty, vy + w * ty + z * tx - x * tz, vz + w * tz + x * ty - y * tx];
}

/** The turn of a matrix by columns whose axes may be stretched. */
export function turnOf(m: ArrayLike<number>): Turn {
  const axes = [0, 4, 8].map((c) => {
    const size = Math.hypot(m[c], m[c + 1], m[c + 2]) || 1;
    return [m[c] / size, m[c + 1] / size, m[c + 2] / size];
  });
  const [[a, b, c], [d, e, f], [g, h, i]] = axes;
  const trace = a + e + i;
  if (trace > 0) {
    const s = 2 * Math.sqrt(trace + 1);
    return [(f - h) / s, (g - c) / s, (b - d) / s, s / 4];
  }
  if (a > e && a > i) {
    const s = 2 * Math.sqrt(1 + a - e - i);
    return [s / 4, (d + b) / s, (g + c) / s, (f - h) / s];
  }
  if (e > i) {
    const s = 2 * Math.sqrt(1 + e - a - i);
    return [(d + b) / s, s / 4, (h + f) / s, (g - c) / s];
  }
  const s = 2 * Math.sqrt(1 + i - a - e);
  return [(g + c) / s, (h + f) / s, s / 4, (b - d) / s];
}

/** `a · b`, for matrices by columns. */
function product(a: ArrayLike<number>, b: ArrayLike<number>): number[] {
  return Array.from({ length: 16 }, (_, i) => {
    const [row, col] = [i % 4, i >> 2];
    return [0, 1, 2, 3].reduce((sum, k) => sum + a[k * 4 + row] * b[col * 4 + k], 0);
  });
}

interface Rest {
  turn: Turn;
  at: Spot;
  /** From its parent, seen from it. */
  offset: Spot;
}

const minus = (a: Spot, b: Spot): Spot => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

export function readPeople({ arrays, meta }: Unpacked<PeopleMeta>): People {
  const { parents } = meta;
  const rests = arrays.rests as Float32Array;
  const height = Math.max(
    ...Object.values(meta.moves).map((all) => all.reduce((sum, { frames }) => sum + frames, 0)),
  );
  const width = meta.people.length * parents.length * 3;
  const poses = new Float32Array(width * height * 4);

  const people = meta.people.map(({ name, sex }, who): Person => {
    const rest: Rest[] = [];
    parents.forEach((parent, bone) => {
      const matrix = product(meta.toGame, rests.subarray((who * parents.length + bone) * 16));
      const at: Spot = [matrix[12], matrix[13], matrix[14]];
      const turn = turnOf(matrix);
      const above = rest[parent];
      rest.push({ turn, at, offset: above ? rotate(undo(above.turn), minus(at, above.at)) : [0, 0, 0] });
    });
    const sole = Math.min(...rest.map(({ at }) => at[1]));
    const moves = {} as Record<MoveName, Move>;
    let first = 0;
    for (const { name: move, rate, frames, speed } of meta.moves[sex]) {
      const turning = arrays[`${sex}.${move}.turns`];
      const hip = arrays[`${sex}.${move}.hips`];
      const pictures = Array.from({ length: frames }, (_, frame) => {
        const now: { turn: Turn; at: Spot }[] = [];
        parents.forEach((parent, bone) => {
          const i = (frame * parents.length + bone) * 4;
          const own: Turn = [turning[i], turning[i + 1], turning[i + 2], turning[i + 3]];
          const long = Math.hypot(...own) || 1;
          const turn = own.map((v) => v / long) as Turn;
          const above = now[parent];
          if (!above) {
            const [x, y, z] = hip.subarray(frame * 3, frame * 3 + 3);
            now.push({ turn, at: [x / 100, y / 100, z / 100] });
            return;
          }
          const [x, y, z] = rotate(above.turn, rest[bone].offset);
          now.push({
            turn: multiply(above.turn, turn),
            at: [above.at[0] + x, above.at[1] + y, above.at[2] + z],
          });
        });
        return now;
      });
      // Legs have different lengths: the lowest foot must touch the ground, which when running is only for an instant.
      const lows = pictures.map((bones) => Math.min(...bones.map(({ at }) => at[1])));
      const low = move === "run" ? Math.min(...lows) : lows.reduce((a, b) => a + b, 0) / frames;
      pictures.forEach((bones, frame) =>
        bones.forEach(({ turn, at }, bone) => {
          const spin = multiply(turn, undo(rest[bone].turn));
          const [px, py, pz] = rotate(spin, rest[bone].at);
          const base = ((first + frame) * width + (who * parents.length + bone) * 3) * 4;
          const axes = [rotate(spin, [1, 0, 0]), rotate(spin, [0, 1, 0]), rotate(spin, [0, 0, 1])];
          const move_ = [at[0] - px, at[1] - py + sole - low, at[2] - pz];
          for (let row = 0; row < 3; row++)
            poses.set([axes[0][row], axes[1][row], axes[2][row], move_[row]], base + row * 4);
        }),
      );
      moves[move] = { start: first, frames, rate, speed };
      first += frames;
    }
    const levels = Array.from({ length: meta.levels }, (_, level) => {
      const part = (which: string) => arrays[`${name}.${level}.${which}`].slice();
      return Object.fromEntries(PARTS.map((which) => [which, part(which)])) as unknown as PersonMesh;
    });
    return { name, sex, moves, levels };
  });
  return { people, poses, width, height, bones: parents.length };
}

export interface Pose {
  /** Two pictures of the movements and how much of the second there is. */
  from: number;
  to: number;
  mix: number;
}

/** The pictures of a movement that repeats itself, `time` seconds after it started. */
export function poseAt({ start, frames, rate }: Move, time: number): Pose {
  const at = (((time * rate) % frames) + frames) % frames;
  const from = Math.floor(at);
  return { from: start + from, to: start + ((from + 1) % frames), mix: at - from };
}

/** Standing still at 0 and moving at 1: in between, a mixture of both. */
export function blend(still: Pose, moving: Pose, share: number): Pose {
  if (share <= 0.02) return still;
  if (share >= 0.98) return moving;
  const nearest = ({ from, to, mix }: Pose): number => (mix < 0.5 ? from : to);
  return { from: nearest(still), to: nearest(moving), mix: share };
}
