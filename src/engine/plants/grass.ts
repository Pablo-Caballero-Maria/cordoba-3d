/**
 * The grass around the player, blade by blade. It is laid in squares as big as the terrain's, and the graphics
 * card decides on its own what grows in each point: it looks at the same pictures as the ground's material
 * (materials/ground.ts), so there is grass where the ground says so, and of the ground's colour.
 */
import {
  Box3,
  BufferAttribute,
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  type PerspectiveCamera,
} from "three";

import { TERRAIN_STEP } from "@/lib/world/constants";
import { GroundStuff } from "@/lib/world/stuff";
import type { Collision } from "../collision";
import { SUNLIT, type GroundUniforms } from "../materials/ground";
import { LAMPLIGHT, NOISE, patchShader, type SharedUniforms } from "../materials/shared";

/** Metres: where the thick grass ends, and where all of it does. */
const THICK = 16;
/** Blades per square metre, up close and further away, where each one stands for several. */
const DENSITY = { near: 260, far: 44 };

const HEAD = /* glsl */ `
attribute vec2 spot;
attribute vec4 corners;
/** Where the blade grows in its square, which way it bends and how tall it is. */
attribute vec4 blade;
uniform sampler2D uWindowMap, uWindowStuff;
uniform vec4 uWindow;
uniform vec3 uFocus;
uniform float uTime, uWind;
uniform vec2 uSpan;
varying vec3 vGrass;
varying vec3 vPlace;
${NOISE}
${SUNLIT}
`;

const BEGIN = /* glsl */ `
vec2 foot = spot + blade.xy * ${TERRAIN_STEP.toFixed(1)};
vec2 share = blade.xy;
float floor_ = mix(mix(corners.x, corners.y, share.x), mix(corners.z, corners.w, share.x), share.y);
vec2 q = (foot - uWindow.xy) / uWindow.z;
bool known = uWindow.w > 0.5 && q.x > 0.04 && q.y > 0.04 && q.x < 0.96 && q.y < 0.96;
vec3 soil = textureLod(uWindowMap, q, 1.0).rgb;
vec3 code = step(0.5, textureLod(uWindowStuff, q, 0.0).rgb);
int kind = int(code.r + 2.0 * code.g + 4.0 * code.b);
float light = dot(soil, vec3(0.3, 0.59, 0.11));
float green = smoothstep(-0.01, 0.035, soil.g - max(soil.r * 0.97, soil.b));
// Earth is brown; concrete and asphalt are grey, and nothing grows on them.
float earthy = smoothstep(0.015, 0.05, soil.r - soil.b);
float luck = hash2(foot * 7.3), patchy = noise2(foot * 0.35);
bool lawn = kind == ${GroundStuff.Grass};
// Mown on the lawns; elsewhere wild where the photo is green, and a few dry stalks where it is earth.
bool grows = known && (lawn || (kind == ${GroundStuff.Photo} && luck < mix(0.1 * earthy, 0.9, green) * (0.35 + 0.65 * patchy)));
float away = distance(foot, uFocus.xz);
float edge = smoothstep(uSpan.x - 1.5, uSpan.x, away) * (1.0 - smoothstep(uSpan.y * 0.7, uSpan.y, away));
float tall = (lawn ? 0.05 + 0.04 * patchy : 0.08 + 0.24 * patchy * patchy) * (0.55 + 0.9 * blade.w) * edge;
if (!grows) tall = 0.0;
float up = position.y;
vec2 facing = vec2(cos(blade.z), sin(blade.z));
float gust = sin(uTime * 1.7 + foot.x * 0.5 + foot.y * 0.35) + 0.6 * sin(uTime * 3.9 + foot.x * 2.1 - foot.y * 1.3);
vec2 bend = facing.yx * vec2(1.0, -1.0) * (0.25 + 0.5 * luck) + uWind * gust * vec2(0.22, 0.13);
float wide = position.x * (tall > 0.0 ? 1.0 : 0.0) * min(1.0, tall * 14.0);
vec3 transformed = vec3(foot.x, floor_ - 0.015, foot.y);
transformed.xz += facing * wide + bend * tall * up * up;
transformed.y += tall * up * (1.0 - 0.2 * up);
vPlace = transformed;
// The pictures' darkest places are shadows of what now casts its own.
vec3 live = mix(vec3(0.19, 0.16, 0.075), vec3(0.09, 0.125, 0.035), lawn ? max(green, 0.6) : green);
vec3 dye = mix(live, lawn || green > 0.5 ? sunlit(soil) : soil, smoothstep(0.01, 0.05, light) * 0.75);
vGrass = dye * mix(0.8, 1.75, up) * (0.75 + 0.5 * luck) * mix(vec3(1.0), vec3(1.18, 1.03, 0.75), step(0.8, blade.w));
`;

/** The blades of a square: `steps` stretches and a point each. */
export function turf(count: number, width: number, steps: number): InstancedBufferGeometry {
  const corners = steps * 2 + 1;
  const position = new Float32Array(count * corners * 3);
  const blade = new Float32Array(count * corners * 4);
  const index: number[] = [];
  // Halton's sequence spreads the blades evenly without rows.
  const halton = (i: number, base: number): number => {
    let [share, value] = [1, 0];
    for (let n = i; n > 0; n = Math.floor(n / base)) {
      share /= base;
      value += share * (n % base);
    }
    return value;
  };
  for (let i = 0; i < count; i++) {
    const own = [halton(i + 1, 2), halton(i + 1, 3), halton(i + 1, 5) * Math.PI * 2, halton(i + 1, 7)];
    const first = i * corners;
    for (let corner = 0; corner < corners; corner++) {
      const up = Math.floor(corner / 2) / steps;
      const side = corner === corners - 1 ? 0 : corner % 2 ? 1 : -1;
      position.set([side * (width / 2) * (1 - up * up * 0.6), up, 0], (first + corner) * 3);
      blade.set(own, (first + corner) * 4);
    }
    for (let corner = 0; corner < corners - 2; corner++)
      index.push(first + corner, first + corner + 1, first + corner + 2);
  }
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("blade", new BufferAttribute(blade, 4));
  geometry.setIndex(index);
  return geometry;
}

/** Where a square of grass is, and the heights of its corners: x, z and four of them. */
const SQUARE = 6;
/** The tallest blade, and how far the wind bends it. */
const TALL = 0.6;

/** Copies the squares that are in view, and returns how many they are. */
export function inView(all: Float32Array, count: number, frustum: Frustum, into: Float32Array): number {
  const box = new Box3();
  let seen = 0;
  for (let i = 0; i < count; i++) {
    const [x, z, a, b, c, d] = all.subarray(i * SQUARE, (i + 1) * SQUARE);
    box.min.set(x - TALL, Math.min(a, b, c, d) - TALL, z - TALL);
    box.max.set(x + TERRAIN_STEP + TALL, Math.max(a, b, c, d) + TALL, z + TERRAIN_STEP + TALL);
    if (frustum.intersectsBox(box)) into.set(all.subarray(i * SQUARE, (i + 1) * SQUARE), seen++ * SQUARE);
  }
  return seen;
}

interface Ring {
  mesh: Mesh<InstancedBufferGeometry, MeshStandardMaterial>;
  /** Every square around the player, how many there are, and those that are drawn. */
  all: Float32Array;
  count: number;
  shown: InstancedInterleavedBuffer;
  from: number;
  to: number;
}

export class Grass {
  readonly group = new Group();
  private readonly rings: Ring[] = [];
  private cell = { x: Infinity, z: Infinity };
  private readonly lens = new Matrix4();
  private readonly frustum = new Frustum();

  constructor(
    private readonly collision: Collision,
    shared: SharedUniforms,
    ground: GroundUniforms,
    /** Metres around the player, and how thick compared with the best quality. */
    private readonly reach: number,
    thickness: number,
  ) {
    if (reach <= 0) return;
    const area = TERRAIN_STEP ** 2;
    const lay = (from: number, to: number, density: number, width: number, steps: number): void => {
      const geometry = turf(Math.round(density * thickness * area), width, steps);
      const most = Math.ceil((2 * to) / TERRAIN_STEP + 2) ** 2;
      const shown = new InstancedInterleavedBuffer(new Float32Array(most * SQUARE), SQUARE);
      shown.setUsage(DynamicDrawUsage);
      geometry.setAttribute("spot", new InterleavedBufferAttribute(shown, 2, 0));
      geometry.setAttribute("corners", new InterleavedBufferAttribute(shown, 4, 2));
      geometry.instanceCount = 0;
      const mesh = new Mesh(geometry, createGrassMaterial(shared, ground, from, to));
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      this.rings.push({ mesh, all: new Float32Array(most * SQUARE), count: 0, shown, from, to });
      this.group.add(mesh);
    };
    const thick = Math.min(THICK, reach);
    lay(0, thick, DENSITY.near, 0.013, 2);
    if (reach > thick) lay(thick, reach, DENSITY.far, 0.036, 1);
  }

  /** The terrain has changed. */
  refresh(): void {
    this.cell.x = Infinity;
  }

  /** Call a few times per second. From the air no blade can be told from the next. */
  update(focus: Vector3, up: number): void {
    this.group.visible = this.reach > 0 && up < 25;
    if (!this.group.visible) return;
    const [x, z] = [Math.floor(focus.x / TERRAIN_STEP), Math.floor(focus.z / TERRAIN_STEP)];
    if (x === this.cell.x && z === this.cell.z) return;
    this.cell = { x, z };
    for (const ring of this.rings) this.lay(ring, x, z);
  }

  /** Leaves out the squares that are out of view. Call before every picture. */
  cull(camera: PerspectiveCamera): void {
    if (!this.group.visible) return;
    camera.updateMatrixWorld();
    this.lens.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.lens, camera.coordinateSystem, camera.reversedDepth);
    for (const { mesh, all, count, shown } of this.rings) {
      const seen = inView(all, count, this.frustum, shown.array as Float32Array);
      mesh.geometry.instanceCount = seen;
      mesh.visible = seen > 0;
      shown.clearUpdateRanges();
      shown.addUpdateRange(0, seen * SQUARE);
      shown.needsUpdate = true;
    }
  }

  private lay(ring: Ring, x: number, z: number): void {
    const { all, from, to } = ring;
    const side = Math.ceil(to / TERRAIN_STEP) + 1;
    /** How far a square can be from the player's without any of it being within a distance of them. */
    const slack = Math.SQRT2 * TERRAIN_STEP;
    const height = (col: number, row: number) =>
      this.collision.terrainAt(col * TERRAIN_STEP, row * TERRAIN_STEP);
    let count = 0;
    for (let row = z - side; row <= z + side; row++) {
      for (let col = x - side; col <= x + side; col++) {
        const away = Math.hypot(col - x, row - z) * TERRAIN_STEP;
        if (away > to + slack || away + slack < from - 2 || (count + 1) * SQUARE > all.length) continue;
        const corners = [
          height(col, row),
          height(col + 1, row),
          height(col, row + 1),
          height(col + 1, row + 1),
        ];
        all.set([col * TERRAIN_STEP, row * TERRAIN_STEP, ...corners], count++ * SQUARE);
      }
    }
    ring.count = count;
  }

  dispose(): void {
    for (const { mesh } of this.rings) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}

function createGrassMaterial(
  shared: SharedUniforms,
  ground: GroundUniforms,
  from: number,
  to: number,
): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 0.8, side: 2 });
  // The first ring has no inner edge.
  const uSpan = { value: [from || -10, to] };
  material.onBeforeCompile = (shader) =>
    patchShader(
      shader,
      { ...shared, ...ground, uSpan },
      {
        vertexHead: HEAD,
        fragmentHead: `uniform float uNight;\nvarying vec3 vGrass;\nvarying vec3 vPlace;\n${LAMPLIGHT}`,
        // Lit like the ground it grows from: with its own sides, a lawn would be a mess of glints.
        vertex: { beginnormal_vertex: "vec3 objectNormal = vec3(0.0, 1.0, 0.0);", begin_vertex: BEGIN },
        fragment: {
          map_fragment: "diffuseColor.rgb = vGrass;",
          normal_fragment_begin:
            "vec3 normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);\nvec3 nonPerturbedNormal = normal;",
          emissivemap_fragment:
            "totalEmissiveRadiance += diffuseColor.rgb * lampLight(vPlace, 0.0, uNight) * 1.7;",
        },
      },
    );
  material.customProgramCacheKey = () => "grass";
  return material;
}
