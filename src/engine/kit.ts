/**
 * Pieces to build street furniture and monuments with code: every shape carries its colour and what it is
 * made of, so that a whole monument is a single mesh with a single material.
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  LatheGeometry,
  Matrix4,
  MeshStandardMaterial,
  SphereGeometry,
  Vector2,
  type Shape,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { layer, STUFF, type LibraryUniforms } from "./materials/library";
import { LAMPLIGHT, NOISE, patchShader, type SharedUniforms } from "./materials/shared";

export const Stuff = {
  /** Paint, plaster, plastic. */
  Plain: 0,
  Ashlar: 1,
  Brick: 2,
  Metal: 3,
  /** Shines at night. */
  Lamp: 4,
  Glass: 5,
  Marble: 6,
  Leaves: 7,
  Tiles: 8,
  /** Shines day and night, inside the buildings. */
  Candle: 9,
} as const;

export interface Finish {
  colour: string;
  stuff?: number;
}

export const STONE: Finish = { colour: "#c6b18f", stuff: Stuff.Ashlar };
export const PALE_STONE: Finish = { colour: "#d8c9ac", stuff: Stuff.Ashlar };
export const MARBLE: Finish = { colour: "#d9d2c6", stuff: Stuff.Marble };
export const IRON: Finish = { colour: "#26282a", stuff: Stuff.Metal };
export const BRONZE: Finish = { colour: "#3f4a3c", stuff: Stuff.Metal };
export const GOLD: Finish = { colour: "#c9983a", stuff: Stuff.Metal };
export const LAMP: Finish = { colour: "#ffd9a0", stuff: Stuff.Lamp };

const colour = new Color();

export class Kit {
  private readonly parts: BufferGeometry[] = [];

  /** Any geometry, moved into place. */
  add(geometry: BufferGeometry, finish: Finish, matrix?: Matrix4): this {
    const plain = geometry.index ? geometry.toNonIndexed() : geometry;
    if (plain !== geometry) geometry.dispose();
    if (matrix) plain.applyMatrix4(matrix);
    for (const name of Object.keys(plain.attributes)) {
      if (name !== "position" && name !== "normal") plain.deleteAttribute(name);
    }
    const count = plain.getAttribute("position").count;
    const paint = new Float32Array(count * 4);
    colour.set(finish.colour);
    for (let i = 0; i < count; i++)
      paint.set([colour.r, colour.g, colour.b, finish.stuff ?? Stuff.Plain], i * 4);
    plain.setAttribute("paint", new BufferAttribute(paint, 4));
    this.parts.push(plain);
    return this;
  }

  /** A box standing on `y`, turned by `turn` around the vertical. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, finish: Finish, turn = 0): this {
    const matrix = new Matrix4().makeRotationY(turn).setPosition(x, y + h / 2, z);
    return this.add(new BoxGeometry(w, h, d), finish, matrix);
  }

  cylinder(
    x: number,
    y: number,
    z: number,
    top: number,
    bottom: number,
    h: number,
    finish: Finish,
    sides = 12,
  ): this {
    return this.add(
      new CylinderGeometry(top, bottom, h, sides),
      finish,
      new Matrix4().setPosition(x, y + h / 2, z),
    );
  }

  sphere(x: number, y: number, z: number, radius: number, finish: Finish, stretch = 1, detail = 10): this {
    const ball = new SphereGeometry(radius, detail, Math.ceil(detail * 0.7));
    return this.add(ball.scale(1, stretch, 1), finish, new Matrix4().setPosition(x, y, z));
  }

  /** A turned piece: pairs of radius and height from bottom to top. */
  lathe(
    x: number,
    y: number,
    z: number,
    profile: [radius: number, height: number][],
    finish: Finish,
    sides = 16,
  ): this {
    const points = profile.map(([radius, height]) => new Vector2(radius, height));
    return this.add(new LatheGeometry(points, sides), finish, new Matrix4().setPosition(x, y, z));
  }

  /** A shape drawn on the x-y plane, as thick as `depth` and centred on it, then placed by `matrix`. */
  extrude(shape: Shape, depth: number, finish: Finish, matrix?: Matrix4, curves = 10): this {
    const geometry = new ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: curves });
    return this.add(geometry.translate(0, 0, -depth / 2), finish, matrix);
  }

  /** A thin bar between two points. */
  bar(
    a: [number, number, number],
    b: [number, number, number],
    radius: number,
    finish: Finish,
    sides = 5,
  ): this {
    const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const length = Math.hypot(dx, dy, dz);
    const bar = new CylinderGeometry(radius, radius, length, sides, 1);
    bar.translate(0, length / 2, 0).rotateX(Math.PI / 2);
    const turn = Math.atan2(dx, dz);
    const lift = Math.asin(dy / length);
    bar.rotateX(-lift).rotateY(turn);
    return this.add(bar, finish, new Matrix4().setPosition(...a));
  }

  get isEmpty(): boolean {
    return this.parts.length === 0;
  }

  build(): BufferGeometry {
    const merged = mergeGeometries(this.parts);
    for (const part of this.parts) part.dispose();
    this.parts.length = 0;
    return merged;
  }
}

/** With `library`, stone, brick, tiles and plaster have the grain and relief of the photographed ones. */
export function createKitMaterial(shared: SharedUniforms, library?: LibraryUniforms): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ side: DoubleSide });
  if (library) material.defines = { ...material.defines, RICH: "" };
  material.onBeforeCompile = (shader) =>
    patchShader(
      shader,
      { ...shared, ...library },
      {
        vertexHead:
          "attribute vec4 paint;\nvarying vec4 vPaint;\nvarying vec3 vPlace;\nvarying vec3 vFacing;\n",
        fragmentHead: `uniform float uNight, uWet;\nvarying vec4 vPaint;\nvarying vec3 vPlace;\nvarying vec3 vFacing;\n${NOISE}\n${LAMPLIGHT}
#ifdef RICH
${STUFF}
#endif
float joints(vec2 p, vec2 size, float thick, float w) {
  float row = floor(p.y / size.y);
  vec2 q = vec2(p.x + mod(row, 2.0) * size.x * 0.5, p.y);
  vec2 d = abs(fract(q / size + 0.5) - 0.5) * size;
  float line = min(d.x, d.y) - thick * 0.5;
  return (1.0 - smoothstep(0.0, max(w, 0.004), line)) * (1.0 - smoothstep(size.y * 0.25, size.y, w));
}\n`,
        vertex: {
          begin_vertex: /* glsl */ `
          vec3 transformed = position;
          vPaint = paint;
          vec4 spot = vec4(position, 1.0);
          vec3 facing = normal;
          #ifdef USE_INSTANCING
            spot = instanceMatrix * spot;
            facing = mat3(instanceMatrix) * facing;
          #endif
          vPlace = (modelMatrix * spot).xyz;
          vFacing = mat3(modelMatrix) * facing;`,
        },
        fragment: {
          color_fragment: /* glsl */ `
          vec3 tone = vPaint.rgb;
          float rough = 0.85, metal = 0.0;
          vec3 glow = vec3(0.0);
          float sort = floor(vPaint.a + 0.5);
          vec3 n = normalize(vFacing);
          // Tiles go down their roof, however flat it is.
          bool roof = sort == 8.0 && length(n.xz) > 0.05;
          vec2 along = roof || length(n.xz) > 0.3 ? normalize(vec2(-n.z, n.x)) : vec2(1.0, 0.0);
          vec2 face = abs(n.y) > 0.75 && !roof ? vPlace.xz : vec2(dot(vPlace.xz, along), vPlace.y);
          if (roof) face.y /= max(length(n.xz), 0.05);
          vec2 step_ = fwidth(face);
          float w = max(step_.x, step_.y);
          float dirt = fbm(face * 0.55 + n.xz * 3.0);
          vec2 tilt = vec2(0.0);
          #ifdef RICH
          // At a distance of centuries a stone is not like the next one: the picture is read at two sizes.
          int from = sort == 1.0 ? ${layer("ashlar")} : sort == 2.0 ? ${layer("brick")} : sort == 8.0 ? ${layer("tiles")} : sort == 0.0 ? ${layer("render")} : -1;
          if (from >= 0) {
            float share = 1.0 - smoothstep(0.12, 0.5, w);
            Stuff grain = stuff(from, face, dFdx(face), dFdy(face));
            tone *= mix(vec3(1.0), grain.gain, share) * (0.8 + 0.34 * dirt);
            tilt = grain.tilt * share * (from == ${layer("ashlar")} ? 1.0 : 0.8);
            rough = mix(0.9, grain.rough, share);
          } else
          #endif
          if (sort == 1.0) {
            float each = hash2(floor(vec2(face.x + mod(floor(face.y / 0.45), 2.0) * 0.5, face.y / 0.45)));
            tone *= (0.72 + 0.44 * dirt) * (0.92 + 0.16 * each * (1.0 - smoothstep(0.1, 0.5, w)));
            tone *= 1.0 - 0.36 * joints(face, vec2(1.0, 0.45), 0.02, w);
            rough = 0.93;
          } else if (sort == 2.0) {
            tone *= 0.82 + 0.3 * dirt;
            tone = mix(tone, tone * 1.3, joints(face, vec2(0.27, 0.08), 0.014, w));
          } else if (sort == 3.0) { rough = 0.42; metal = 0.75; tone *= 0.85 + 0.3 * dirt; }
          else if (sort == 4.0) { rough = 0.3; glow = tone * uNight * 3.4; }
          else if (sort == 5.0) { rough = 0.08; metal = 0.4; }
          else if (sort == 6.0) { rough = 0.36; tone *= 0.8 + 0.34 * fbm(vPlace.xy * 2.3 + vPlace.z * 3.1); }
          else if (sort == 7.0) tone *= 0.5 + noise2(vPlace.xz * 7.0 + vPlace.y * 5.0);
          else if (sort == 8.0) {
            float slope = max(n.y, 0.3);
            tone *= (0.8 + 0.26 * sin(face.x * 26.0) * (1.0 - smoothstep(0.05, 0.2, w))) * (0.8 + 0.35 * dirt) * (0.9 + 0.1 * slope);
          } else if (sort == 9.0) glow = tone * 2.2;
          else tone *= 0.93 + 0.12 * dirt;
          diffuseColor.rgb = tone;
          #if defined(USE_COLOR) || defined(USE_INSTANCING_COLOR) || defined(USE_COLOR_ALPHA)
            // The pieces painted white take the colour of their instance.
            if (vPaint.r > 0.98 && vPaint.g > 0.98 && vPaint.b > 0.98) diffuseColor.rgb = vColor.rgb * (0.9 + 0.15 * dirt);
          #endif`,
          roughnessmap_fragment: "float roughnessFactor = mix(rough, rough * 0.6, uWet);",
          metalnessmap_fragment: "float metalnessFactor = metal;",
          normal_fragment_maps: /* glsl */ `
          vec3 side_ = abs(n.y) > 0.75 ? vec3(1.0, 0.0, 0.0) : vec3(along.x, 0.0, along.y);
          vec3 rise = abs(n.y) > 0.75 ? vec3(0.0, 0.0, -1.0) : vec3(0.0, 1.0, 0.0);
          normal = normalize(normal + (viewMatrix * vec4(side_ * tilt.x + rise * tilt.y, 0.0)).xyz);`,
          emissivemap_fragment:
            "totalEmissiveRadiance += glow + diffuseColor.rgb * lampLight(vPlace, 3.0, uNight) * 1.5;",
        },
      },
    );
  material.customProgramCacheKey = () => `kit ${Boolean(library)}`;
  return material;
}
