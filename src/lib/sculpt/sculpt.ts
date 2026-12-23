/**
 * Sculpts with code. A figure is a list of masses (limbs, muscles, cloth) that melt into each other where they
 * meet, as clay does; the skin around them is found with surface nets.
 */
export type Point3 = readonly [x: number, y: number, z: number];

/** What a sculpture is drawn with: its vertices, which way they face and the triangles between them. */
export interface Skin {
  position: Float32Array<ArrayBuffer>;
  normal: Float32Array<ArrayBuffer>;
  index: Uint32Array<ArrayBuffer>;
}

export interface Mass {
  /** Metres to its skin: negative inside. */
  distance: (x: number, y: number, z: number) => number;
  /** A ball that holds it. */
  centre: Point3;
  reach: number;
  /** How far it melts into the others. */
  melt: number;
  /** Taken away instead of added. */
  hollow?: boolean;
}

const MELT = 0.05;

/** A muscle or a bone: from one end to the other, each with its thickness. */
export function limb(a: Point3, b: Point3, ra: number, rb = ra, melt = MELT): Mass {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const square = dx * dx + dy * dy + dz * dz || 1;
  return {
    distance: (x, y, z) => {
      const [px, py, pz] = [x - a[0], y - a[1], z - a[2]];
      const t = Math.min(Math.max((px * dx + py * dy + pz * dz) / square, 0), 1);
      return Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - (ra + (rb - ra) * t);
    },
    centre: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
    reach: Math.sqrt(square) / 2 + Math.max(ra, rb),
    melt,
  };
}

/** Several limbs one after another: pairs of a joint and its thickness. */
export const chain = (joints: readonly (readonly [Point3, number])[], melt = MELT): Mass[] =>
  joints.slice(1).map(([end, thick], i) => limb(joints[i][0], end, joints[i][1], thick, melt));

export function ball(centre: Point3, radii: Point3, melt = MELT): Mass {
  const least = Math.min(...radii);
  return {
    distance: (x, y, z) => {
      const [px, py, pz] = [x - centre[0], y - centre[1], z - centre[2]];
      const near = Math.hypot(px / radii[0], py / radii[1], pz / radii[2]);
      if (near < 1e-3) return -least;
      const slope = Math.hypot(px / radii[0] ** 2, py / radii[1] ** 2, pz / radii[2] ** 2);
      return (near * (near - 1)) / slope;
    },
    centre,
    reach: Math.max(...radii),
    melt,
  };
}

/** A feather: a limb that is much wider than thick, flat towards z. */
export function feather(a: Point3, b: Point3, wide: number, thick: number, melt = 0.008): Mass {
  return {
    distance: (x, y, z) => {
      const [px, py, pz] = [x - a[0], y - a[1], z - a[2]];
      const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const t = Math.min(Math.max((px * dx + py * dy) / (dx * dx + dy * dy), 0), 1);
      const [side, through] = [Math.hypot(px - dx * t, py - dy * t), pz - dz * t];
      const at = Math.hypot(side / (wide * (1 - 0.45 * t)), through / thick);
      return at > 1 ? Math.max(side - wide, Math.abs(through) - thick, (at - 1) * thick) : (at - 1) * thick;
    },
    centre: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
    reach: Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 2 + wide,
    melt,
  };
}

/** A box with soft edges, turned around the vertical and leaning forwards. */
export function block(centre: Point3, half: Point3, turn = 0, lean = 0, melt = 0.01): Mass {
  const [ct, st, cl, sl] = [Math.cos(turn), Math.sin(turn), Math.cos(lean), Math.sin(lean)];
  const soft = Math.min(Math.min(...half) * 0.35, 0.02);
  return {
    distance: (x, y, z) => {
      const [px, py, pz] = [x - centre[0], y - centre[1], z - centre[2]];
      const [u, w] = [px * ct - pz * st, px * st + pz * ct];
      const [v, d] = [py * cl + w * sl, -py * sl + w * cl];
      const qx = Math.abs(u) - half[0] + soft;
      const qy = Math.abs(v) - half[1] + soft;
      const qz = Math.abs(d) - half[2] + soft;
      const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0));
      return outside + Math.min(Math.max(qx, qy, qz), 0) - soft;
    },
    centre,
    reach: Math.hypot(...half),
    melt,
  };
}

/** Cloth that hangs: rings of a height, two radii and where their centre is, with folds that deepen downwards. */
export function cloth(
  rings: readonly (readonly [y: number, rx: number, rz: number, cz?: number])[],
  folds: number,
  depth: number,
  seed = 0,
): Mass {
  const [low, high] = [rings[0][0], rings[rings.length - 1][0]];
  const wide = Math.max(...rings.flatMap(([, rx, rz, cz = 0]) => [rx, rz + Math.abs(cz)])) + depth;
  return {
    distance: (x, y, z) => {
      const at = Math.min(Math.max(y, low), high);
      let i = 1;
      while (i < rings.length - 1 && rings[i][0] < at) i++;
      const [a, b] = [rings[i - 1], rings[i]];
      const t = (at - a[0]) / (b[0] - a[0]);
      const s = t * t * (3 - 2 * t);
      const [rx, rz] = [a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s];
      const pz = z - ((a[3] ?? 0) + ((b[3] ?? 0) - (a[3] ?? 0)) * s);
      const angle = Math.atan2(pz / rz, x / rx);
      const fall = 1 - (at - low) / (high - low);
      const wave =
        Math.sin(angle * folds + seed + fall * 0.9) + 0.45 * Math.sin(angle * (folds * 2 - 3) + seed * 2.3);
      const near = Math.hypot(x / rx, pz / rz) || 1e-3;
      const side = (near - 1) * Math.min(rx, rz) - depth * (0.25 + 0.75 * fall) * wave;
      const above = Math.max(y - high, low - y);
      return above > 0 ? Math.hypot(Math.max(side, 0), above) : Math.max(side, above) * 0.75;
    },
    centre: [0, (low + high) / 2, 0],
    reach: Math.hypot((high - low) / 2, wide),
    melt: 0.04,
  };
}

export const hollow = (mass: Mass): Mass => ({ ...mass, hollow: true });

/** The same masses somewhere else, bigger and turned around the vertical. */
export function moved(masses: readonly Mass[], to: Point3, size = 1, turn = 0): Mass[] {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  return masses.map((mass) => {
    const [cx, cy, cz] = mass.centre;
    return {
      ...mass,
      distance: (x, y, z) => {
        const [px, py, pz] = [(x - to[0]) / size, (y - to[1]) / size, (z - to[2]) / size];
        return mass.distance(px * c - pz * s, py, px * s + pz * c) * size;
      },
      centre: [to[0] + (cx * c + cz * s) * size, to[1] + cy * size, to[2] + (cz * c - cx * s) * size],
      reach: mass.reach * size,
      melt: mass.melt * size,
    };
  });
}

/** Metres to the skin of the whole figure. */
export function field(masses: readonly Mass[], x: number, y: number, z: number): number {
  let near = 1e3;
  for (const mass of masses) {
    const away = mass.distance(x, y, z);
    const { melt } = mass;
    if (mass.hollow) {
      const h = Math.max(melt - Math.abs(near + away), 0) / melt;
      near = Math.max(near, -away) + (h * h * melt) / 4;
    } else {
      const h = Math.max(melt - Math.abs(near - away), 0) / melt;
      near = Math.min(near, away) - (h * h * melt) / 4;
    }
  }
  return near;
}

/** Nodes on each side of the blocks that are looked at once to know whether the skin goes through them. */
const BLOCK = 6;

/** The skin of a figure, with a vertex every `cell` metres or so. */
export function sculpt(masses: readonly Mass[], cell: number): Skin {
  const solid = masses.filter((mass) => !mass.hollow);
  const from = [0, 1, 2].map((k) => Math.min(...solid.map((m) => m.centre[k] - m.reach)) - cell * 2);
  const to = [0, 1, 2].map((k) => Math.max(...solid.map((m) => m.centre[k] + m.reach)) + cell * 2);
  const [nx, ny, nz] = from.map((low, k) => Math.ceil((to[k] - low) / cell) + 1);
  const node = (i: number, j: number, k: number): number => i + nx * (j + ny * k);
  const place = (i: number, j: number, k: number): [number, number, number] => [
    from[0] + i * cell,
    from[1] + j * cell,
    from[2] + k * cell,
  ];

  // First, how far the skin is from every node of the blocks it goes through.
  const values = new Float32Array(nx * ny * nz).fill(1);
  const half = (BLOCK / 2 + 1) * cell * Math.sqrt(3);
  const blocks: { corner: Point3; close: Mass[] }[] = [];
  for (let bk = 0; bk < nz; bk += BLOCK)
    for (let bj = 0; bj < ny; bj += BLOCK)
      for (let bi = 0; bi < nx; bi += BLOCK) {
        const middle = place(bi + BLOCK / 2, bj + BLOCK / 2, bk + BLOCK / 2);
        // Only the masses that may touch the block, which are few.
        const close = masses.filter((mass) => mass.distance(...middle) < mass.melt + half * 1.5);
        if (!close.some((mass) => !mass.hollow)) continue;
        const inside = field(close, ...middle) < -half * 1.5;
        if (!inside) blocks.push({ corner: [bi, bj, bk], close });
        for (let k = bk; k < Math.min(bk + BLOCK, nz); k++)
          for (let j = bj; j < Math.min(bj + BLOCK, ny); j++)
            for (let i = bi; i < Math.min(bi + BLOCK, nx); i++)
              values[node(i, j, k)] = inside ? -1 : field(close, ...place(i, j, k));
      }

  // Then a vertex in every cell the skin crosses, in the middle of where it crosses its edges.
  const points: number[] = [];
  const normals: number[] = [];
  const vertex = new Int32Array(nx * ny * nz).fill(-1);
  const corners = CUBE.map(([i, j, k]) => node(i, j, k));
  const step = cell * 0.5;
  for (const { corner, close } of blocks) {
    const [bi, bj, bk] = corner;
    for (let k = bk; k < Math.min(bk + BLOCK, nz - 1); k++)
      for (let j = bj; j < Math.min(bj + BLOCK, ny - 1); j++)
        for (let i = bi; i < Math.min(bi + BLOCK, nx - 1); i++) {
          const at = node(i, j, k);
          let signs = 0;
          for (const offset of corners) if (values[at + offset] < 0) signs++;
          if (signs === 0 || signs === 8) continue;
          let [x, y, z, crossings] = [0, 0, 0, 0];
          for (const [a, b] of EDGES) {
            const [va, vb] = [values[at + corners[a]], values[at + corners[b]]];
            if (va < 0 === vb < 0) continue;
            const t = va / (va - vb);
            x += CUBE[a][0] + (CUBE[b][0] - CUBE[a][0]) * t;
            y += CUBE[a][1] + (CUBE[b][1] - CUBE[a][1]) * t;
            z += CUBE[a][2] + (CUBE[b][2] - CUBE[a][2]) * t;
            crossings += 1;
          }
          vertex[at] = points.length / 3;
          const [px, py, pz] = place(i + x / crossings, j + y / crossings, k + z / crossings);
          points.push(px, py, pz);
          let [u, v, w] = [0, 0, 0];
          for (const [a, b, c] of TETRAHEDRON) {
            const away = field(close, px + a * step, py + b * step, pz + c * step);
            u += a * away;
            v += b * away;
            w += c * away;
          }
          const long = Math.hypot(u, v, w) || 1;
          normals.push(u / long, v / long, w / long);
        }
  }

  // And a face across every edge of the grid that goes from inside to outside.
  const index: number[] = [];
  const steps = [1, nx, nx * ny];
  for (const { corner } of blocks) {
    const [bi, bj, bk] = corner;
    for (let k = Math.max(bk, 1); k < Math.min(bk + BLOCK, nz - 1); k++)
      for (let j = Math.max(bj, 1); j < Math.min(bj + BLOCK, ny - 1); j++)
        for (let i = Math.max(bi, 1); i < Math.min(bi + BLOCK, nx - 1); i++) {
          const at = node(i, j, k);
          const inside = values[at] < 0;
          for (let axis = 0; axis < 3; axis++) {
            if (inside === values[at + steps[axis]] < 0) continue;
            const [u, v] = [steps[(axis + 1) % 3], steps[(axis + 2) % 3]];
            const [a, b, c, d] = [vertex[at - u - v], vertex[at - v], vertex[at], vertex[at - u]];
            index.push(...(inside ? [a, b, c, a, c, d] : [a, c, b, a, d, c]));
          }
        }
  }

  return {
    position: Float32Array.from(points),
    normal: Float32Array.from(normals),
    index: Uint32Array.from(index),
  };
}

/** Four corners of a cube, enough to tell which way a field grows. */
const TETRAHEDRON = [
  [1, -1, -1],
  [-1, -1, 1],
  [-1, 1, -1],
  [1, 1, 1],
] as const;

const CUBE = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [n & 1, (n >> 1) & 1, n >> 2]);
/** The twelve edges of a cube, as pairs of its corners. */
const EDGES = CUBE.flatMap((a, i) =>
  CUBE.flatMap((b, j) =>
    j > i && a.filter((v, axis) => v !== b[axis]).length === 1 ? [[i, j] as const] : [],
  ),
);
