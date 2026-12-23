/**
 * The trees around the player. Each species has two shapes: a full one for those nearby and a simple one
 * for the rest, drawn with one call each, however many trees there are.
 */
import {
  BufferAttribute,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { TILE_SIZE } from "@/lib/world/constants";
import { hash } from "@/lib/world/geometry";
import { SPECIES_COUNT, Species } from "@/lib/world/styles";
import { LAMPLIGHT, NOISE, patchShader, type SharedUniforms } from "./materials/shared";
import { distanceToTile, type World } from "./world";

type Rgb = [number, number, number];

/** Paints a piece: its colour, and how much it is leaves (which move and vary) in the fourth number. */
function paint(geometry: BufferGeometry, colour: Rgb, leaves: number): BufferGeometry {
  const plain = geometry.index ? geometry.toNonIndexed() : geometry;
  plain.deleteAttribute("uv");
  const count = plain.getAttribute("position").count;
  const data = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) data.set([...colour, leaves], i * 4);
  plain.setAttribute("dye", new BufferAttribute(data, 4));
  return plain;
}

/** A ball of leaves with an uneven surface, whose normals point outwards so that light wraps around it. */
function blob(
  centre: Vector3,
  size: Vector3,
  detail: number,
  colour: Rgb,
  rough: number,
  seed: number,
): BufferGeometry {
  const ball = new IcosahedronGeometry(1, detail);
  const position = ball.getAttribute("position");
  const normal = ball.getAttribute("normal");
  const v = new Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    const bump = hash(Math.round(v.x * 50) + Math.round(v.y * 50) * 7 + Math.round(v.z * 50) * 13 + seed);
    normal.setXYZ(i, v.x, v.y * 0.8 + 0.2, v.z);
    v.multiplyScalar(1 - rough / 2 + rough * bump)
      .multiply(size)
      .add(centre);
    position.setXYZ(i, v.x, v.y, v.z);
  }
  return paint(ball, colour, 1);
}

function trunk(height: number, radius: number, colour: Rgb, sides: number): BufferGeometry {
  const geometry = new CylinderGeometry(radius * 0.7, radius, height, sides, 1, true);
  geometry.translate(0, height / 2, 0);
  return paint(geometry, colour, 0);
}

const BARK: Rgb = [0.17, 0.12, 0.08];
const PALE: Rgb = [0.34, 0.29, 0.22];

/** Every tree is 1 m tall here: the instances stretch it. */
function shapeOf(species: number, near: boolean): BufferGeometry {
  const detail = near ? 2 : 1;
  const sides = near ? 7 : 4;
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
  const parts: BufferGeometry[] = [];
  const crown = (
    list: [x: number, y: number, z: number, size: number, tall?: number][],
    colour: Rgb,
    rough = 0.34,
  ): void => {
    const kept = near
      ? list
      : list.slice(0, 1).map(([x, y, z, size, tall]) => [x, y, z, size * 1.3, tall] as (typeof list)[number]);
    kept.forEach(([x, y, z, size, tall = 1], i) =>
      parts.push(
        blob(
          v(x, y, z),
          v(size, size * tall, size),
          detail - (i > 0 && near ? 1 : 0),
          colour,
          rough,
          i * 31 + species,
        ),
      ),
    );
  };
  if (species === Species.Palm) {
    parts.push(trunk(0.86, 0.028, PALE, sides));
    const fronds = near ? 15 : 7;
    for (let i = 0; i < fronds; i++) {
      const turn = (i / fronds) * Math.PI * 2 + (i % 2) * 0.2;
      const lift = near ? 0.55 - (i % 3) * 0.42 : 0.2;
      parts.push(
        paint(frond(turn, lift, near ? 5 : 3), i % 3 === 2 ? [0.2, 0.2, 0.06] : [0.1, 0.17, 0.05], 0.8),
      );
    }
    if (near) crown([[0, 0.86, 0, 0.055]], [0.2, 0.14, 0.07]);
  } else if (species === Species.Cypress) {
    parts.push(trunk(0.12, 0.022, BARK, sides));
    const cone = new ConeGeometry(0.115, 0.95, near ? 10 : 5, near ? 6 : 1);
    cone.translate(0, 0.53, 0);
    parts.push(paint(bulge(cone), [0.035, 0.075, 0.03], 0.5));
  } else if (species === Species.Pine) {
    parts.push(trunk(0.7, 0.024, [0.24, 0.13, 0.08], sides));
    crown(
      [
        [0, 0.83, 0, 0.36, 0.4],
        [0.2, 0.76, 0.08, 0.2, 0.5],
        [-0.17, 0.77, -0.13, 0.22, 0.5],
        [0.02, 0.76, -0.24, 0.18, 0.5],
      ],
      [0.075, 0.13, 0.045],
    );
  } else if (species === Species.Poplar) {
    parts.push(trunk(0.3, 0.02, PALE, sides));
    crown(
      [
        [0, 0.58, 0, 0.15, 2.75],
        [0.04, 0.4, 0.05, 0.13, 1.6],
        [-0.05, 0.75, -0.03, 0.1, 1.9],
      ],
      [0.15, 0.22, 0.06],
      0.3,
    );
  } else if (species === Species.Orange) {
    parts.push(trunk(0.45, 0.028, BARK, sides));
    crown(
      [
        [0, 0.7, 0, 0.29, 0.98],
        [0.1, 0.64, 0.07, 0.2],
        [-0.11, 0.74, -0.05, 0.19],
      ],
      [0.045, 0.125, 0.03],
      0.2,
    );
    if (near) {
      for (let i = 0; i < 16; i++) {
        const [turn, up] = [hash(i) * 6.28, hash(i + 40) * 1.3 - 0.5];
        const flat = Math.cos(up) * 0.29;
        const fruit = new IcosahedronGeometry(0.019, 0);
        fruit.translate(Math.cos(turn) * flat, 0.7 + Math.sin(up) * 0.28, Math.sin(turn) * flat);
        parts.push(paint(fruit, [0.9, 0.3, 0.02], 0.2));
      }
    }
  } else if (species === Species.Olive) {
    parts.push(trunk(0.42, 0.055, [0.2, 0.17, 0.13], sides));
    crown(
      [
        [0, 0.68, 0, 0.36, 0.78],
        [0.22, 0.6, 0.1, 0.22],
        [-0.2, 0.62, -0.12, 0.24],
        [0.02, 0.62, -0.25, 0.2],
      ],
      [0.17, 0.2, 0.12],
      0.4,
    );
  } else if (species === Species.HolmOak) {
    parts.push(trunk(0.36, 0.04, BARK, sides));
    crown(
      [
        [0, 0.64, 0, 0.41, 0.78],
        [0.24, 0.55, 0.12, 0.25],
        [-0.24, 0.57, 0.02, 0.25],
        [0.04, 0.55, -0.27, 0.23],
      ],
      [0.06, 0.1, 0.035],
    );
  } else {
    parts.push(trunk(0.42, 0.026, BARK, sides));
    crown(
      [
        [0, 0.68, 0, 0.32, 0.96],
        [0.19, 0.58, 0.09, 0.21],
        [-0.18, 0.62, 0.11, 0.21],
        [0.02, 0.57, -0.21, 0.2],
        [0.05, 0.84, 0.04, 0.2],
      ],
      [0.1, 0.17, 0.045],
    );
  }
  return mergeGeometries(parts);
}

function bulge(cone: ConeGeometry): BufferGeometry {
  const position = cone.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const wide = 1 + 0.5 * Math.sin(Math.min(Math.max(y, 0), 1) * Math.PI) - (y < 0.1 ? 0.35 : 0);
    position.setXYZ(i, x * wide, y, z * wide);
  }
  return cone;
}

/** A palm leaf: a strip that rises and falls, with its sides folded down. */
function frond(turn: number, lift: number, steps: number): BufferGeometry {
  const points: number[] = [];
  const spine = (t: number): [number, number] => [
    t * 0.3 * Math.cos(lift * 0.6),
    0.86 + Math.sin(lift) * t * 0.2 - t * t * 0.2,
  ];
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const put = (t: number, side: number) => {
    const [out, up] = spine(t);
    const wide = 0.05 * Math.sin(Math.min(t * 1.15 + 0.1, 1) * Math.PI) * side;
    points.push(out * cos - wide * sin, up - Math.abs(side) * 0.022, out * sin + wide * cos);
  };
  for (let i = 0; i < steps; i++) {
    const [a, b] = [i / steps, (i + 1) / steps];
    for (const side of [-1, 1]) {
      put(a, 0);
      put(b, 0);
      put(b, side);
      put(a, 0);
      put(b, side);
      put(a, side);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(Float32Array.from(points), 3));
  const up = new Float32Array(points.length);
  for (let i = 0; i < up.length; i += 3) up.set([cos * 0.3, 0.95, sin * 0.3], i);
  geometry.setAttribute("normal", new BufferAttribute(up, 3));
  return geometry;
}

const NEAR = 130;
const CAPACITY = { near: 1600, far: 14_000 };

interface Pool {
  mesh: InstancedMesh<BufferGeometry, MeshStandardMaterial>;
  count: number;
}

export class Vegetation {
  readonly group = new Group();
  private readonly near: Pool[] = [];
  private readonly far: Pool[] = [];
  private readonly material: MeshStandardMaterial;
  private readonly last = new Vector3(Infinity, 0, 0);
  private stale = true;

  constructor(
    private readonly world: World,
    shared: SharedUniforms,
    private share: number,
  ) {
    this.material = createLeafMaterial(shared);
    for (let species = 0; species < SPECIES_COUNT; species++) {
      this.near.push(this.pool(shapeOf(species, true), CAPACITY.near, true));
      this.far.push(this.pool(shapeOf(species, false), CAPACITY.far, false));
    }
  }

  private pool(geometry: BufferGeometry, size: number, shadows: boolean): Pool {
    const mesh = new InstancedMesh(geometry, this.material, size);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = shadows;
    mesh.count = 0;
    this.group.add(mesh);
    return { mesh, count: 0 };
  }

  setShare(share: number): void {
    this.share = share;
    this.refresh();
  }

  /** The tiles have changed: place every tree again. */
  refresh(): void {
    this.stale = true;
  }

  update(focus: Vector3, reach: number): void {
    if (!this.stale && this.last.distanceToSquared(focus) < 28 ** 2) return;
    this.stale = false;
    this.last.copy(focus);
    for (const pool of [...this.near, ...this.far]) pool.count = 0;
    const matrix = new Matrix4();
    const turn = new Quaternion();
    const up = new Vector3(0, 1, 0);
    const spot = new Vector3();
    const size = new Vector3();
    const views = [...this.world.tiles.values()]
      .map((view) => ({ view, distance: distanceToTile(focus, view.col, view.row) }))
      .filter(({ distance }) => distance < reach)
      .sort((a, b) => a.distance - b.distance);
    for (const { view } of views) {
      const { spots, kinds } = view.data.trees;
      const [ox, oz] = [view.col * TILE_SIZE, view.row * TILE_SIZE];
      for (let i = 0; i < kinds.length; i++) {
        const [x, y, z, tall] = [
          spots[i * 4] + ox,
          spots[i * 4 + 1],
          spots[i * 4 + 2] + oz,
          spots[i * 4 + 3],
        ];
        const away = Math.hypot(x - focus.x, z - focus.z);
        const chance = hash(i * 1.37 + view.col * 7 + view.row * 13);
        if (away > 350 && chance > this.share) continue;
        const pools = away < NEAR ? this.near : this.far;
        const pool = pools[kinds[i]] ?? pools[0];
        if (pool.count >= pool.mesh.instanceMatrix.count) continue;
        const wide = tall * (0.85 + chance * 0.3);
        turn.setFromAxisAngle(up, chance * 40);
        matrix.compose(spot.set(x, y - 0.05, z), turn, size.set(wide, tall, wide));
        pool.mesh.setMatrixAt(pool.count++, matrix);
      }
    }
    for (const { mesh, count } of [...this.near, ...this.far]) {
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, count * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const { mesh } of [...this.near, ...this.far]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.material.dispose();
  }
}

function createLeafMaterial(shared: SharedUniforms): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 0.9, side: 2 });
  material.onBeforeCompile = (shader) =>
    patchShader(shader, shared, {
      vertexHead:
        "attribute vec4 dye;\nvarying vec4 vDye;\nvarying vec3 vPlace;\nuniform float uTime, uWind;\n",
      fragmentHead: `uniform float uNight;\nvarying vec4 vDye;\nvarying vec3 vPlace;\n${NOISE}\n${LAMPLIGHT}`,
      vertex: {
        begin_vertex: /* glsl */ `
          vec3 transformed = position;
          vec4 root = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float luck = fract(sin(dot(root.xz, vec2(12.9898, 78.233))) * 43758.5453);
          vec3 spot = (instanceMatrix * vec4(position, 1.0)).xyz;
          float gust = sin(uTime * 1.3 + spot.x * 0.4 + spot.z * 0.3) + 0.5 * sin(uTime * 3.1 + spot.x * 1.7 + spot.y);
          transformed.xz += gust * uWind * 0.02 * dye.a * position.y;
          vDye = vec4(dye.rgb * mix(vec3(0.75, 0.8, 0.7), vec3(1.3, 1.2, 1.2), luck), dye.a);
          vPlace = spot;`,
      },
      fragment: {
        color_fragment: /* glsl */ `
          float leaf = noise2(vPlace.xz * 3.1 + vPlace.y * 2.3) * 0.6 + noise2(vPlace.xy * 9.0 + vPlace.z * 7.0) * 0.4;
          // Ragged edges, as leaves have: holes where the surface turns away from the eye.
          float facing = abs(dot(normalize(vNormal), normalize(vViewPosition)));
          float distance_ = length(vViewPosition);
          if (vDye.a > 0.9 && distance_ < 160.0) {
            float ragged = noise2(vPlace.xy * 8.0 + vPlace.z * 5.0) * 0.5 + noise2(vPlace.zy * 17.0 + vPlace.x * 11.0) * 0.5;
            if (ragged > 0.42 + facing * 0.75) discard;
          }
          diffuseColor.rgb = vDye.rgb * mix(1.0, 0.45 + 1.15 * leaf, step(0.4, vDye.a));`,
        emissivemap_fragment:
          "totalEmissiveRadiance += diffuseColor.rgb * lampLight(vPlace, 5.0, uNight) * 1.3;",
        // Leaves let some light through: both sides are lit alike.
        normal_fragment_begin: /* glsl */ `
          vec3 normal = normalize(vNormal);
          vec3 nonPerturbedNormal = normal;`,
      },
    });
  material.customProgramCacheKey = () => "leaves";
  return material;
}
