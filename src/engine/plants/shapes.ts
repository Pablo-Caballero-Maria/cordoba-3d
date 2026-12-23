/**
 * The shape of each species: a trunk with its branches and many little pictures of sprigs (public/materials/
 * foliage.webp) that fill the crown. Every tree is 1 m tall here: the instances stretch it.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  IcosahedronGeometry,
  Matrix4,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { hash } from "@/lib/world/geometry";
import { Species } from "@/lib/world/styles";

type Rgb = readonly [number, number, number];
type Spot = readonly [x: number, y: number, z: number];

/** What each corner is, in the fourth number of `dye`; the others are its colour or how lit it is. */
export const Part = { Wood: 0, Leaf: 1, Fruit: 2 } as const;

/** The pictures of the atlas: columns and rows. The cell of a species is its number. */
export const CELLS = [4, 2] as const;

interface Crown {
  at: Spot;
  size: Spot;
  /** Share of the sprigs. */
  share: number;
}

interface Plan {
  trunk: number;
  radius: number;
  bark: Rgb;
  crowns: Crown[];
  /** Side of a sprig, and how many there are up close and further away. */
  sprig: number;
  near: number;
  mid: number;
  /** 0 when the sprigs grow outwards, 1 when they all point up. */
  rise: number;
  /** How far from the middle they start: 0 fills the crown, 1 only covers it. */
  shell: number;
  branches: number;
}

const crown = (x: number, y: number, z: number, rx: number, ry: number, rz = rx, share = 1): Crown => ({
  at: [x, y, z],
  size: [rx, ry, rz],
  share,
});

const BROWN: Rgb = [0.2, 0.15, 0.11];
const GREY: Rgb = [0.3, 0.27, 0.23];

const PLANS: Partial<Record<number, Plan>> = {
  [Species.Broadleaf]: {
    trunk: 0.42, radius: 0.024, bark: [0.36, 0.33, 0.27], sprig: 0.2, near: 210, mid: 64, rise: 0.25, shell: 0.45, branches: 7,
    crowns: [crown(0, 0.68, 0, 0.27, 0.27), crown(0.16, 0.58, 0.08, 0.18, 0.17, 0.18, 0.4), crown(-0.15, 0.62, 0.1, 0.18, 0.17, 0.18, 0.4), crown(0.02, 0.57, -0.18, 0.17, 0.17, 0.17, 0.4)],
  },
  [Species.Orange]: {
    trunk: 0.44, radius: 0.026, bark: BROWN, sprig: 0.17, near: 190, mid: 56, rise: 0.2, shell: 0.5, branches: 6,
    crowns: [crown(0, 0.7, 0, 0.26, 0.24), crown(0.08, 0.63, 0.06, 0.2, 0.15, 0.2, 0.3), crown(-0.09, 0.73, -0.04, 0.18, 0.17, 0.18, 0.3)],
  },
  [Species.Pine]: {
    trunk: 0.68, radius: 0.021, bark: [0.3, 0.19, 0.13], sprig: 0.2, near: 170, mid: 52, rise: 0.75, shell: 0.25, branches: 9,
    crowns: [crown(0, 0.83, 0, 0.3, 0.1), crown(0.18, 0.77, 0.07, 0.17, 0.08, 0.17, 0.4), crown(-0.16, 0.78, -0.11, 0.18, 0.08, 0.18, 0.4), crown(0.02, 0.76, -0.21, 0.15, 0.07, 0.15, 0.35)],
  },
  [Species.HolmOak]: {
    trunk: 0.34, radius: 0.036, bark: [0.2, 0.18, 0.16], sprig: 0.21, near: 220, mid: 64, rise: 0.2, shell: 0.5, branches: 7,
    crowns: [crown(0, 0.65, 0, 0.35, 0.27), crown(0.21, 0.55, 0.1, 0.2, 0.17, 0.2, 0.35), crown(-0.21, 0.57, 0.02, 0.21, 0.17, 0.21, 0.35), crown(0.04, 0.55, -0.23, 0.2, 0.17, 0.2, 0.35)],
  },
  [Species.Olive]: {
    trunk: 0.36, radius: 0.05, bark: GREY, sprig: 0.22, near: 180, mid: 56, rise: 0.3, shell: 0.3, branches: 7,
    crowns: [crown(0, 0.69, 0, 0.3, 0.23), crown(0.19, 0.6, 0.09, 0.18, 0.16, 0.18, 0.4), crown(-0.18, 0.62, -0.1, 0.2, 0.17, 0.2, 0.4), crown(0.02, 0.62, -0.21, 0.17, 0.15, 0.17, 0.4)],
  },
  [Species.Poplar]: {
    trunk: 0.8, radius: 0.017, bark: GREY, sprig: 0.12, near: 230, mid: 70, rise: 0.6, shell: 0.4, branches: 10,
    crowns: [crown(0, 0.5, 0, 0.12, 0.3), crown(0.02, 0.74, 0.01, 0.08, 0.22, 0.08, 0.55), crown(-0.03, 0.34, 0.02, 0.1, 0.15, 0.1, 0.35)],
  },
  [Species.Cypress]: {
    trunk: 0.5, radius: 0.018, bark: BROWN, sprig: 0.13, near: 190, mid: 60, rise: 0.92, shell: 0.75, branches: 0,
    crowns: [crown(0, 0.42, 0, 0.088, 0.36), crown(0, 0.68, 0, 0.06, 0.25, 0.06, 0.5)],
  },
}; // prettier-ignore

/** Pieces of a tree put together by hand: corners, slopes, places in the atlas and what each one is. */
class Sheaf {
  private readonly at: number[] = [];
  private readonly slope: number[] = [];
  private readonly uv: number[] = [];
  private readonly dye: number[] = [];
  private readonly index: number[] = [];

  corner(at: Vector3, slope: Vector3, u: number, v: number, dye: Rgb, part: number): number {
    this.at.push(at.x, at.y, at.z);
    this.slope.push(slope.x, slope.y, slope.z);
    this.uv.push(u, v);
    this.dye.push(...dye, part);
    return this.at.length / 3 - 1;
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.index.push(a, b, c, a, c, d);
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(Float32Array.from(this.at), 3));
    geometry.setAttribute("normal", new BufferAttribute(Float32Array.from(this.slope), 3));
    geometry.setAttribute("uv", new BufferAttribute(Float32Array.from(this.uv), 2));
    geometry.setAttribute("dye", new BufferAttribute(Float32Array.from(this.dye), 4));
    geometry.setIndex(this.index);
    return geometry;
  }
}

/** Any solid of one colour, as a piece of a tree. */
function solid(geometry: BufferGeometry, colour: Rgb, part: number): BufferGeometry {
  const count = geometry.getAttribute("position").count;
  const dye = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) dye.set([...colour, part], i * 4);
  geometry.setAttribute("dye", new BufferAttribute(dye, 4));
  if (!geometry.index) geometry.setIndex(Array.from({ length: count }, (_, i) => i));
  return geometry;
}

function limb(
  from: Vector3,
  to: Vector3,
  thick: number,
  thin: number,
  colour: Rgb,
  sides: number,
): BufferGeometry {
  const along = to.clone().sub(from);
  const geometry = new CylinderGeometry(thin, thick, along.length(), sides, 1, true);
  geometry.translate(0, along.length() / 2, 0);
  const up = along.clone().normalize();
  const side = new Vector3(up.y, -up.x, 0.001).normalize();
  geometry.applyMatrix4(new Matrix4().makeBasis(side, up, side.clone().cross(up)).setPosition(from));
  return solid(geometry, colour, Part.Wood);
}

/** Luck that is the same every time: a number per question. */
const dice = (seed: number) => {
  let turn = 0;
  return (low = 0, high = 1): number => low + hash(seed * 17.3 + ++turn * 1.618) * (high - low);
};

const cellOf = (species: number): readonly [u: number, v: number] => [
  (species % CELLS[0]) / CELLS[0],
  Math.floor(species / CELLS[0]) / CELLS[1],
];

/** A sprig: a picture that starts at `root` and grows towards `grow`, a little folded along its middle. */
function sprig(
  sheaf: Sheaf,
  root: Vector3,
  grow: Vector3,
  side: Vector3,
  size: number,
  slope: Vector3,
  light: number,
  species: number,
  folded: boolean,
): void {
  const front = side.clone().cross(grow);
  const [cu, cv] = cellOf(species);
  const flat = [grow.x * 0.3 + slope.x, grow.y * 0.3 + slope.y, grow.z * 0.3 + slope.z];
  const put = (across: number, along: number, out: number): number => {
    const at = root
      .clone()
      .addScaledVector(side, across * size)
      .addScaledVector(grow, along * size)
      .addScaledVector(front, out * size);
    const turned = new Vector3(flat[0], flat[1], flat[2]).addScaledVector(side, across * 0.5).normalize();
    // The picture has its stem at the bottom of the cell; what is inside the crown is in the shade.
    const u = cu + (0.5 + across) / CELLS[0];
    const v = cv + (1 - along) / CELLS[1];
    const lit = light * (0.78 + 0.22 * along);
    return sheaf.corner(at, turned, u, v, [lit, lit, lit], Part.Leaf);
  };
  if (!folded) {
    sheaf.quad(put(-0.5, 0, 0), put(0.5, 0, 0), put(0.5, 1, 0), put(-0.5, 1, 0));
    return;
  }
  const low = put(0, 0, 0);
  const high = put(0, 1, 0);
  sheaf.quad(put(-0.5, 0, 0.16), low, high, put(-0.5, 1, 0.1));
  sheaf.quad(low, put(0.5, 0, 0.16), put(0.5, 1, 0.1), high);
}

function leafy(species: number, plan: Plan, near: boolean): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const luck = dice(species + 3);
  const sides = near ? 8 : 4;
  const foot = new Vector3(0, -0.02, 0);
  const waist = new Vector3(luck(-0.02, 0.02), plan.trunk * 0.55, luck(-0.02, 0.02));
  const top = new Vector3(waist.x * 1.6, plan.trunk, waist.z * 1.6);
  parts.push(
    limb(foot, waist, plan.radius * 1.25, plan.radius * 0.9, plan.bark, sides),
    limb(waist, top, plan.radius * 0.9, plan.radius * 0.55, plan.bark, sides),
  );
  const total = plan.crowns.reduce((sum, { share }) => sum + share, 0);
  const many = near ? plan.near : plan.mid;
  const size = plan.sprig * (near ? 1 : 1.65);
  const middle = new Vector3(0, plan.crowns[0].at[1], 0);
  const lowest = Math.min(...plan.crowns.map(({ at, size: [, ry] }) => at[1] - ry));
  const highest = Math.max(...plan.crowns.map(({ at, size: [, ry] }) => at[1] + ry));
  const sheaf = new Sheaf();
  for (const { at, size: span, share } of plan.crowns) {
    const count = Math.round((many * share) / total);
    for (let i = 0; i < count; i++) {
      // Spread evenly over a ball, as the seeds of a sunflower.
      const up = 1 - (2 * (i + 0.5)) / count;
      const turn = i * 2.39996 + luck(0, 0.6);
      const flat = Math.sqrt(1 - up * up);
      const out = new Vector3(Math.cos(turn) * flat, up, Math.sin(turn) * flat);
      const deep = plan.shell + (1 - plan.shell) * Math.sqrt(luck());
      const reach = deep - (size / Math.max(...span)) * 0.45;
      const root = new Vector3(
        at[0] + out.x * span[0] * reach,
        at[1] + out.y * span[1] * reach,
        at[2] + out.z * span[2] * reach,
      );
      const grow = out
        .clone()
        .lerp(new Vector3(0, 1, 0), plan.rise)
        .add(new Vector3(luck(-0.35, 0.35), luck(-0.3, 0.3), luck(-0.35, 0.35)))
        .normalize();
      const side = new Vector3(luck(-1, 1), luck(-0.6, 0.6), luck(-1, 1)).cross(grow).normalize();
      const slope = root
        .clone()
        .sub(middle)
        .divide(new Vector3(...span))
        .normalize();
      slope.y = slope.y * 0.8 + 0.25;
      const high = (root.y - lowest) / (highest - lowest);
      const light = (0.5 + 0.5 * deep) * (0.72 + 0.34 * high);
      sprig(sheaf, root, grow, side, size * luck(0.8, 1.2), slope, light, species, near);
    }
  }
  parts.push(sheaf.build());
  for (let i = 0; near && i < plan.branches; i++) {
    const { at, size: span } = plan.crowns[i % plan.crowns.length];
    const turn = i * 2.39996;
    const from = waist.clone().lerp(top, 0.35 + 0.65 * luck());
    const to = new Vector3(
      at[0] + Math.cos(turn) * span[0] * 0.6,
      at[1] + luck(-0.2, 0.5) * span[1],
      at[2] + Math.sin(turn) * span[2] * 0.6,
    );
    parts.push(limb(from, to, plan.radius * 0.42, plan.radius * 0.12, plan.bark, 5));
  }
  if (species === Species.Orange) {
    for (let i = 0; i < (near ? 26 : 9); i++) {
      const { at, size: span } = plan.crowns[i % plan.crowns.length];
      const up = luck(-0.8, 0.5);
      const flat = Math.sqrt(1 - up * up);
      const turn = luck(0, 6.28);
      const fruit = new IcosahedronGeometry(near ? 0.0125 : 0.02, near ? 1 : 0);
      fruit.translate(
        at[0] + Math.cos(turn) * flat * span[0],
        at[1] + up * span[1],
        at[2] + Math.sin(turn) * flat * span[2],
      );
      parts.push(solid(fruit, [0.85, 0.3, 0.02], Part.Fruit));
    }
  }
  return mergeGeometries(parts);
}

/** A palm: its leaves come out of the top, rise and fall under their weight; the oldest hang dry. */
function palm(near: boolean): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const luck = dice(31);
  const top = new Vector3(0.012, 0.8, 0.01);
  const half = new Vector3(-0.012, 0.42, 0.006);
  const bark: Rgb = [0.3, 0.24, 0.18];
  const sides = near ? 9 : 5;
  parts.push(
    limb(new Vector3(0, -0.02, 0), half, 0.03, 0.022, bark, sides),
    limb(half, top, 0.022, 0.026, bark, sides),
  );
  const sheaf = new Sheaf();
  const [cu, cv] = cellOf(Species.Palm);
  const fronds = near ? 34 : 18;
  const steps = near ? 6 : 3;
  for (let i = 0; i < fronds; i++) {
    const age = i / fronds;
    const turn = i * 2.39996;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const lift = 1.25 - age * 1.75 + luck(-0.08, 0.08);
    const long = 0.3 * luck(0.88, 1.1) * (1 - 0.25 * Math.max(age - 0.75, 0) * 4);
    const wide = 0.085 * (near ? 1 : 1.3);
    const dry = age > 0.86;
    let [out, up, slant] = [0, 0, lift];
    let before: number[] = [];
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const centre = new Vector3(top.x + cos * out, top.y + 0.012 + up, top.z + sin * out);
      const across = new Vector3(-sin, 0, cos);
      const over = new Vector3(-cos * Math.sin(slant), Math.cos(slant), -sin * Math.sin(slant));
      const light = dry ? 0.7 : 0.75 + 0.3 * t;
      const tone: Rgb = dry ? [light * 1.5, light * 0.95, light * 0.8] : [light, light, light];
      const row = [-1, 0, 1].map((edge) =>
        sheaf.corner(
          centre
            .clone()
            .addScaledVector(across, edge * wide)
            .addScaledVector(over, -Math.abs(edge) * wide * 0.45),
          over
            .clone()
            .addScaledVector(across, edge * 0.5)
            .add(new Vector3(0, 0.3, 0))
            .normalize(),
          cu + (0.5 + edge * 0.37) / CELLS[0],
          cv + (1 - t * 0.99) / CELLS[1],
          tone,
          Part.Leaf,
        ),
      );
      if (before.length) {
        sheaf.quad(before[0], before[1], row[1], row[0]);
        sheaf.quad(before[1], before[2], row[2], row[1]);
      }
      before = row;
      out += (Math.cos(slant) * long) / steps;
      up += (Math.sin(slant) * long) / steps;
      slant -= (1.15 - 0.35 * age) / steps + 0.9 * t * (1 / steps);
    }
  }
  parts.push(sheaf.build());
  if (near) {
    const heart = new IcosahedronGeometry(0.036, 1);
    heart.scale(1, 1.5, 1).translate(top.x, top.y - 0.012, top.z);
    parts.push(solid(heart, [0.28, 0.2, 0.12], Part.Wood));
  }
  return mergeGeometries(parts);
}

export function shapeOf(species: number, near: boolean): BufferGeometry {
  if (species === Species.Palm) return palm(near);
  return leafy(species, PLANS[species] ?? (PLANS[Species.Broadleaf] as Plan), near);
}

/** How much of the picture of a whole tree is around it: from -SPAN/2 to SPAN/2 and from the ground up. */
export const SPAN = 1.12;

/**
 * A tree seen from far away: its own picture on two planes that cross and, for whoever flies, another one
 * from above. `row` 0 of the pictures is the tree from the side and 1, from the top.
 */
export function cutout(species: number, species_: number): BufferGeometry {
  const sheaf = new Sheaf();
  const [u0, u1] = [species / species_, (species + 1) / species_];
  const plan = PLANS[species];
  const heart = plan ? plan.crowns[0].at[1] : 0.84;
  const slope = (x: number, y: number, z: number) => new Vector3(x, (y - heart) * 0.7 + 0.35, z).normalize();
  for (const turn of [0.3, 0.3 + Math.PI / 2]) {
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const put = (across: number, high: number): number => {
      const [x, y, z] = [across * SPAN * cos, high * SPAN - 0.02, across * SPAN * sin];
      return sheaf.corner(
        new Vector3(x, y, z), slope(x, y, z), across < 0 ? u0 : u1, high * 0.5 + 0.5, [1, 1, 1], Part.Leaf,
      ); // prettier-ignore
    };
    sheaf.quad(put(-0.5, 0), put(0.5, 0), put(0.5, 1), put(-0.5, 1));
  }
  const lid = (x: number, z: number): number =>
    sheaf.corner(
      new Vector3(x * SPAN, heart + 0.04, z * SPAN), slope(x * 0.5, 1, z * 0.5), x < 0 ? u0 : u1, z < 0 ? 0.5 : 0, [1, 1, 1], Part.Leaf,
    ); // prettier-ignore
  sheaf.quad(lid(-0.5, -0.5), lid(0.5, -0.5), lid(0.5, 0.5), lid(-0.5, 0.5));
  return sheaf.build();
}
