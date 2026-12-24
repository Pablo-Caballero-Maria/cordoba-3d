/**
 * Cars, vans and buses. Their bodies are skins stretched over a series of cross-sections, as in a wind tunnel
 * model, and the shader draws on them what is flat: windows, doors, lamps, grille and number plates.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  Vector2,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { clamp, lerp } from "@/lib/world/geometry";
import { LAMPLIGHT, patchShader, type SharedUniforms } from "../materials/shared";

/** What a piece is: the painted skin, tyres, rims, dark plastic and what is painted without drawings. */
const Part = { Skin: 0, Tyre: 1, Rim: 2, Dark: 3, Plain: 4 } as const;

/** Metres, and places along the car from -1 (the back) to 1 (the front). */
interface Sketch {
  length: number;
  width: number;
  height: number;
  low: number;
  /** Height of the line under the windows. */
  waist: number;
  /** Height of the front end of the bonnet and of the back one of the boot. */
  nose: number;
  boot: number;
  /** Where the windscreen starts and ends, and the same for the rear window. */
  cowl: number;
  brow: number;
  crown: number;
  tail: number;
  /** Width of the roof, compared with the body's. */
  roof: number;
  radius: number;
  axles: readonly [front: number, back: number];
}

/** How far each corner of a cross-section is from the sill (0) to the middle of the roof (1). */
const RING = [0, 0.05, 0.14, 0.26, 0.4, 0.5, 0.55, 0.62, 0.7, 0.77, 0.8, 0.84, 0.9, 1] as const;

const ease = (t: number): number => t * t * (3 - 2 * t);

/** The cross-section of a car at a place along it: half of it, from the sill to the middle of the roof. */
export function section(car: Sketch, t: number): [x: number, y: number][] {
  const { cowl, brow, crown, tail, waist } = car;
  const belt = waist + 0.03 * -t;
  const line = (a: number, b: number): number => clamp((t - a) / (b - a), 0, 1);
  const middle = (brow + crown) / 2;
  const arch = car.height - 0.035 * ((t - middle) / (brow - middle || 1)) ** 2;
  let top = arch;
  if (t > cowl) top = lerp(belt + 0.01, car.nose, ease(line(cowl, 1)) * 0.6 + line(cowl, 1) * 0.4);
  else if (t > brow) top = lerp(car.height - 0.035, belt + 0.01, line(brow, cowl));
  else if (t < tail) top = lerp(car.boot, belt + 0.01, ease(line(-1, tail)));
  else if (t < crown) top = lerp(belt + 0.01, car.height - 0.035, line(tail, crown) ** 0.9);
  // Both ends are rounded, seen from above and from the side.
  const end = clamp((Math.abs(t) - 0.9) / 0.1, 0, 1);
  const round = Math.sqrt(1 - end * end * 0.75);
  const wide = (car.width / 2) * (1 - 0.05 * t ** 4) * (0.55 + 0.45 * Math.sqrt(1 - end ** 2 * 0.62));
  const bottom = car.low + 0.1 * end;
  top = lerp(bottom + 0.42, top, round);
  const rim = Math.min(belt, top - 0.02);
  const cabin = clamp((top - belt) / (car.height - belt), 0, 1);
  const eaves = lerp(0.9, car.roof, cabin) * wide;
  const heights = [0, 0.03, 0.14, 0.4, 0.75, 0.96, 1].map((share) => lerp(bottom, rim, share));
  const widths = [0.84, 0.94, 0.975, 0.99, 1, 0.985, 0.955].map((share) => share * wide);
  const half: [number, number][] = heights.map((y, i) => [widths[i], y]);
  const shoulder = 0.955 * wide;
  for (const share of [0.28, 0.6, 0.88]) {
    // The glass bends inwards a little more near the roof.
    half.push([lerp(shoulder, eaves, share ** 1.25), lerp(rim, top - 0.045 * cabin, share)]);
  }
  for (const share of [0, 0.2, 0.5, 1]) {
    half.push([eaves * (1 - share), top - 0.045 * cabin * (1 - share) ** 2 - 0.012 * (1 - share) ** 2]);
  }
  return half;
}

function tag(geometry: BufferGeometry, part: number, car: Sketch, matrix?: Matrix4): BufferGeometry {
  const plain = geometry.index ? geometry.toNonIndexed() : geometry;
  if (matrix) plain.applyMatrix4(matrix);
  const count = plain.getAttribute("position").count;
  const kind = new Float32Array(count * 4);
  const frame = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    kind.set([part, car.cowl, car.brow, car.crown], i * 4);
    frame.set([car.length / 2, car.waist, car.tail, car.radius], i * 4);
  }
  plain.setAttribute("kind", new BufferAttribute(kind, 4));
  plain.setAttribute("frame", new BufferAttribute(frame, 4));
  return plain;
}

/** Where the sections go: more of them where the shape changes faster. */
const PLACES = (car: Sketch): number[] => [
  -1, -0.985, -0.96, -0.92, -0.86, -0.78, car.tail, lerp(car.tail, car.crown, 0.5), car.crown, car.crown + 0.06,
  lerp(car.crown, car.brow, 0.33), lerp(car.crown, car.brow, 0.66), car.brow - 0.06, car.brow, lerp(car.brow, car.cowl, 0.33),
  lerp(car.brow, car.cowl, 0.66), car.cowl, Math.min(car.cowl + 0.04, 1), lerp(car.cowl, 1, 0.4), 0.8, 0.88, 0.93, 0.965, 0.985, 1,
]; // prettier-ignore
const FAR_PLACES = (car: Sketch): number[] => [
  -1,
  -0.95,
  car.tail,
  car.crown,
  car.brow,
  car.cowl,
  0.85,
  0.96,
  1,
];
/** The corners of the section that are left from afar. */
const FAR_CORNERS = [0, 2, 4, 6, 9, 11, 13];

function skin(car: Sketch, far: boolean): BufferGeometry {
  const half = car.length / 2;
  const places = [...new Set((far ? FAR_PLACES : PLACES)(car))].sort((a, b) => a - b);
  const corners = far ? FAR_CORNERS : RING.map((_, i) => i);
  const last = corners.length - 1;
  const across = corners.length * 2 - 1;
  const at: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  places.forEach((t, row) => {
    const side = section(car, t);
    const ring = Array.from({ length: across }, (_, i) => {
      const corner = corners[i <= last ? i : last * 2 - i];
      const [x, y] = side[corner];
      return [i <= last ? x : -x, y, RING[corner]] as const;
    });
    ring.forEach(([x, y, v], i) => {
      at.push(x, y, t * half);
      uv.push(t, v);
      if (!row || !i) return;
      const here = row * across + i;
      index.push(here - across - 1, here - across, here - 1, here - across, here, here - 1);
    });
  });
  // Both ends are closed with a fan.
  for (const [row, front] of [[0, false], [places.length - 1, true]] as const) {
    const [t, first] = [places[row], row * across];
    const middle = at.length / 3;
    at.push(0, section(car, t)[4][1], t * half * 1.004);
    uv.push(t, 0.4);
    for (let i = 1; i <= across; i++) {
      const [a, b] = [first + i - 1, first + (i % across)];
      index.push(...(front ? [middle, a, b] : [middle, b, a]));
    }
  } // prettier-ignore
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(Float32Array.from(at), 3));
  geometry.setAttribute("uv", new BufferAttribute(Float32Array.from(uv), 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return tag(geometry, Part.Skin, car);
}

function wheels(car: Sketch, far: boolean): BufferGeometry[] {
  const { radius } = car;
  const sides = far ? 9 : 20;
  const tyre = far
    ? ([[1, -0.1], [1, 0.1], [0.66, 0.1]] as const)
    : ([[0.66, -0.1], [0.93, -0.11], [1, -0.075], [1, 0.075], [0.93, 0.11], [0.66, 0.1]] as const); // prettier-ignore
  return car.axles.flatMap((axle) =>
    [-1, 1].flatMap((side) => {
      const place = new Matrix4()
        .makeRotationZ((-side * Math.PI) / 2)
        .setPosition(side * (car.width / 2 - 0.13), radius, axle * (car.length / 2));
      const face = new Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, 0.082, 0);
      const wheel = [
        tag(new LatheGeometry(tyre.map(([r, y]) => new Vector2(r * radius, y)), sides), Part.Tyre, car, place),
        tag(new CircleGeometry(radius * 0.68, sides).applyMatrix4(face), Part.Rim, car, place),
      ];
      if (far) return wheel;
      // What is behind the wheel, inside the arch.
      const behind = place.clone().setPosition(side * (car.width / 2 - 0.3), radius * 1.21, axle * (car.length / 2));
      return [...wheel, tag(new CylinderGeometry(radius * 1.2, radius * 1.2, 0.02, 14), Part.Dark, car, behind)];
    }),
  ); // prettier-ignore
}

export interface VehicleShape {
  geometry: BufferGeometry;
  /** The same, with a tenth of the triangles. */
  far: BufferGeometry;
  length: number;
  width: number;
}

/** Metres from which nobody can tell the light version. */
export const FAR_VEHICLE = 55;

function assemble(car: Sketch, far: boolean): BufferGeometry {
  const { length, width } = car;
  const floor = new Matrix4().makeRotationX(Math.PI / 2).setPosition(0, car.low + 0.04, 0);
  const parts = [
    skin(car, far),
    ...wheels(car, far),
    tag(new PlaneGeometry(width * 0.86, length * 0.95), Part.Dark, car, floor),
  ];
  for (const side of far ? [] : [-1, 1]) {
    // The mirrors, at the foot of the windscreen.
    const place = new Matrix4().setPosition(
      side * (width / 2 + 0.015),
      car.waist + 0.09,
      (car.cowl - 0.12) * (length / 2),
    );
    parts.push(tag(new SphereGeometry(0.085, 8, 6).scale(1, 0.72, 0.6), Part.Plain, car, place));
  }
  return mergeGeometries(parts);
}

const vehicle = (car: Sketch): VehicleShape => ({
  geometry: assemble(car, false),
  far: assemble(car, true),
  length: car.length,
  width: car.width,
});

const HATCH: Sketch = {
  length: 4.1, width: 1.76, height: 1.46, low: 0.2, waist: 0.92, nose: 0.72, boot: 0.9, cowl: 0.44, brow: 0.08,
  crown: -0.6, tail: -0.9, roof: 0.7, radius: 0.315, axles: [0.62, -0.62],
}; // prettier-ignore

export const VEHICLES: readonly VehicleShape[] = [
  vehicle(HATCH),
  vehicle({
    ...HATCH, length: 4.45, width: 1.84, height: 1.65, low: 0.26, waist: 1.04, nose: 0.86, boot: 1.02, cowl: 0.42,
    brow: 0.1, crown: -0.66, tail: -0.92, roof: 0.74, radius: 0.35,
  }),
  vehicle({
    ...HATCH, length: 4.5, width: 1.84, height: 1.88, low: 0.22, waist: 1.05, nose: 0.86, boot: 1.04, cowl: 0.6, brow: 0.3,
    crown: -0.93, tail: -0.97, roof: 0.84, radius: 0.32,
  }),
  vehicle({
    length: 12, width: 2.55, height: 3.1, low: 0.3, waist: 1.15, nose: 1.1, boot: 1.12, cowl: 0.985, brow: 0.95, crown: -0.97,
    tail: -0.99, roof: 0.95, radius: 0.48, axles: [0.55, -0.45],
  }),
]; // prettier-ignore
export const BUS = 3;

/** The parked cars take theirs by its place here: pipeline/src/cordoba_pipeline/props.py has the same list. */
export const PAINTS = [
  "#f2f1ed",
  "#f2f1ed",
  "#c9ccce",
  "#8b9095",
  "#3c4046",
  "#17191c",
  "#a3271f",
  "#24406e",
  "#5b6b52",
  "#c7b48c",
];

const DRAWING = /* glsl */ `
float near_(float a, float b, float half_, float soft) { return 1.0 - smoothstep(half_ - soft, half_ + soft, abs(a - b)); }
`;

export function createVehicleMaterial(shared: SharedUniforms): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 0.35, metalness: 0.15 });
  material.onBeforeCompile = (shader) =>
    patchShader(shader, shared, {
      vertexHead:
        "attribute vec4 kind, frame;\nflat varying vec4 vKind, vFrame;\nvarying vec3 vPlace, vBody, vShape;\nvarying vec2 vSkin;\n",
      fragmentHead: `uniform float uNight;\nflat varying vec4 vKind, vFrame;\nvarying vec3 vPlace, vBody, vShape;\nvarying vec2 vSkin;\n${LAMPLIGHT}\n${DRAWING}`,
      vertex: {
        begin_vertex: /* glsl */ `
          vec3 transformed = position;
          vKind = kind;
          vFrame = frame;
          vSkin = uv;
          vBody = position;
          vShape = normal;
          vPlace = (instanceMatrix * vec4(position, 1.0)).xyz;`,
      },
      fragment: {
        color_fragment: /* glsl */ `
          vec3 paint = vec3(1.0);
          #if defined(USE_COLOR) || defined(USE_INSTANCING_COLOR) || defined(USE_COLOR_ALPHA)
            paint = vColor.rgb;
          #endif
          float rough = 0.28, metal = 0.1;
          vec3 glow = vec3(0.0);
          int part = int(vKind.x + 0.5);
          float t = vSkin.x, v = vSkin.y;
          float cowl = vKind.y, brow = vKind.z, crown = vKind.w, halfLong = vFrame.x, waist = vFrame.y, tail = vFrame.z, radius = vFrame.w;
          bool big = halfLong > 5.0;
          if (part == 0) {
            // The arches of the wheels are holes.
            vec2 front = vec2(vBody.z - (big ? 0.55 : 0.62) * halfLong, vBody.y - radius);
            vec2 back = vec2(vBody.z + (big ? 0.45 : 0.62) * halfLong, vBody.y - radius);
            float arch = min(length(front), length(back));
            if (abs(vShape.x) > 0.35 && arch < radius * 1.17) discard;
            diffuseColor.rgb = paint;
            float px = max(fwidth(vBody.z), fwidth(vBody.y));
            float line_ = 0.004 + px;
            // Black plastic under the doors and around the arches.
            if (v < 0.075 || arch < radius * 1.24) { diffuseColor.rgb = vec3(0.025); rough = 0.75; }
            bool sides = v > 0.592 && v < 0.772 && t > tail + 0.05 && t < cowl - 0.05;
            float posts = big
              ? step(0.94, fract((t + 1.0) * 4.0))
              : max(max(near_(t, mix(cowl, crown, 0.47), 0.016, 0.003), near_(t, mix(cowl, crown, 0.93), 0.02, 0.003)), 0.0);
            bool screen = v > 0.822 && t > brow + 0.02 && t < cowl - 0.015;
            bool rear = v > 0.83 && t < crown - 0.03 && t > tail + 0.02;
            bool glass = (sides && posts < 0.5) || screen || rear;
            if (sides && posts >= 0.5) { diffuseColor.rgb = vec3(0.02); rough = 0.4; }
            if (glass) { diffuseColor.rgb = vec3(0.018, 0.022, 0.025); rough = 0.04; metal = 0.0; }
            else if (!big && abs(vShape.x) > 0.5 && v < 0.56) {
              // The joints of the doors and their handles.
              float a = cowl - 0.02, b = mix(cowl, crown, 0.47), c = mix(cowl, crown, 0.95);
              float seam = max(max(near_(t, a, line_ / halfLong, 0.001), near_(t, b, line_ / halfLong, 0.001)), near_(t, c, line_ / halfLong, 0.001) * step(0.3, v)) * step(0.09, v);
              diffuseColor.rgb *= 1.0 - 0.75 * seam * (1.0 - smoothstep(0.01, 0.05, px));
              float handle = max(near_(t, b + 0.055, 0.04, 0.004), near_(t, c + 0.055, 0.04, 0.004)) * near_(vBody.y, waist - 0.1, 0.014, 0.003);
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.45 + 0.05, handle);
            }
            float ahead = vBody.z / halfLong, x = abs(vBody.x), y = vBody.y;
            if (ahead > 0.93 && !glass) {
              float eyes = smoothstep(0.52, 0.55, x * (big ? 0.62 : 1.0)) * near_(y, (big ? 0.72 : waist * 0.72) + (x - 0.5) * 0.12, big ? 0.13 : 0.075, 0.006);
              if (eyes > 0.5) { diffuseColor.rgb = vec3(0.75, 0.78, 0.8); rough = 0.08; metal = 0.5; glow = vec3(1.0, 0.93, 0.78) * uNight * 6.0; }
              else if (!big && x < 0.52 && abs(y - waist * 0.7) < 0.05) { diffuseColor.rgb = vec3(0.03) + 0.1 * step(0.5, fract(y * 45.0)); rough = 0.4; }
              else if (y < vFrame.y * 0.46 && y > 0.24 && x < 0.62) { diffuseColor.rgb = vec3(0.02); rough = 0.8; }
              if (big && y > 2.62 && y < 2.95 && x < 0.95) { diffuseColor.rgb = vec3(0.01); glow = vec3(1.0, 0.55, 0.12) * step(0.35, fract(vBody.x * 7.0)) * step(0.3, fract(y * 9.0)) * 1.4; }
            } else if (ahead < -0.93 && !glass) {
              float lamps = smoothstep(0.5, 0.53, x * (big ? 0.6 : 1.0)) * near_(y, waist * 0.84, big ? 0.16 : 0.1, 0.006);
              if (lamps > 0.5) { diffuseColor.rgb = vec3(0.32, 0.008, 0.008); rough = 0.12; glow = vec3(1.0, 0.04, 0.02) * (0.05 + uNight * 1.7); }
              else if (y < 0.4) { diffuseColor.rgb = vec3(0.025); rough = 0.8; }
            }
            // Number plates: white, with the blue band of the Union and dark marks.
            float py = ahead > 0.0 ? waist * 0.47 : waist * 0.62;
            if (abs(ahead) > 0.95 && x < 0.26 && abs(y - py) < 0.056) {
              float sx = ahead > 0.0 ? vBody.x : -vBody.x;
              diffuseColor.rgb = sx > 0.215 ? vec3(0.02, 0.08, 0.45) : vec3(0.82);
              float marks = step(0.35, fract((sx + 0.26) * 17.0)) * step(abs(y - py), 0.034) * step(sx, 0.2) * step(0.02, abs(sx + 0.03));
              diffuseColor.rgb *= 1.0 - 0.9 * marks * (1.0 - smoothstep(0.008, 0.02, px));
              rough = 0.5;
              glow = vec3(0.0);
            }
          } else if (part == 1) { diffuseColor.rgb = vec3(0.014); rough = 0.92; metal = 0.0; }
          else if (part == 2) {
            // Five spokes.
            vec2 p = vSkin - 0.5;
            float r = length(p) * 2.0, a = atan(p.y, p.x);
            float spoke = smoothstep(0.1, 0.35, abs(cos(a * 2.5)) - 0.25 - 0.3 * r);
            float solid = max(max(step(0.86, r), 1.0 - smoothstep(0.24, 0.3, r)), spoke);
            diffuseColor.rgb = mix(vec3(0.012), vec3(0.52, 0.53, 0.55), solid);
            rough = 0.3; metal = 0.75 * solid;
          } else if (part == 3) { diffuseColor.rgb = vec3(0.008); rough = 1.0; metal = 0.0; }
          else diffuseColor.rgb = paint;`,
        roughnessmap_fragment: "float roughnessFactor = rough;",
        metalnessmap_fragment: "float metalnessFactor = metal;",
        emissivemap_fragment:
          "totalEmissiveRadiance += glow + diffuseColor.rgb * lampLight(vPlace, 1.0, uNight);",
      },
    });
  material.customProgramCacheKey = () => "vehicle";
  return material;
}

export function createFleet(
  shape: VehicleShape,
  size: number,
  material: MeshStandardMaterial,
  far = false,
): InstancedMesh {
  const fleet = new InstancedMesh(far ? shape.far : shape.geometry, material, size);
  fleet.castShadow = true;
  fleet.receiveShadow = true;
  fleet.frustumCulled = false;
  fleet.count = 0;
  const white = new Color("#ffffff");
  for (let i = 0; i < size; i++) fleet.setColorAt(i, white);
  return fleet;
}
