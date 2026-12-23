/**
 * The ground's material. Its colour comes from three pictures, from coarse to fine: the photo of the whole
 * city, the picture of the tile and the sharp one that follows the player. Around the player, one more says
 * what it is made of (lib/world/stuff.ts), and the photographed materials give it grain and relief.
 */
import { MeshStandardMaterial, Vector3, Vector4, type IUniform, type Texture } from "three";

import type { TilePicture } from "./facade";
import { layer, STUFF, type LibraryUniforms } from "./library";
import { LAMPLIGHT, NOISE, patchShader, type SharedUniforms } from "./shared";

export interface GroundUniforms extends Record<string, IUniform> {
  uOverview: IUniform<Texture | null>;
  /** x, z, width and depth of the overview. */
  uCity: IUniform<Vector4>;
  /** The photo of the hills around Medina Azahara, which the overview doesn't reach: x, z, side and whether it is there. */
  uAround: IUniform<Texture | null>;
  uAroundBox: IUniform<Vector4>;
  uWindowMap: IUniform<Texture | null>;
  uWindowStuff: IUniform<Texture | null>;
  /** x, z and side of the sharp picture, and whether there is one. */
  uWindow: IUniform<Vector4>;
}

export const createGroundUniforms = (city: Vector4): GroundUniforms => ({
  uOverview: { value: null },
  uCity: { value: city },
  uAround: { value: null },
  uAroundBox: { value: new Vector4(0, 0, 1, 0) },
  uWindowMap: { value: null },
  uWindowStuff: { value: null },
  uWindow: { value: new Vector4(0, 0, 1, 0) },
});

/** Grass that the photo caught under a tree is bluish: this is how it looks in the sun, and as bright. */
export const SUNLIT = /* glsl */ `
vec3 sunlit(vec3 grass) {
  vec3 warm = vec3(max(grass.r, grass.g * 0.78), grass.g, min(grass.b, grass.g * 0.42));
  return warm * (dot(grass, vec3(0.3, 0.59, 0.11)) + 0.012) / dot(warm, vec3(0.3, 0.59, 0.11));
}
`;

const FRAGMENT_HEAD = /* glsl */ `
uniform sampler2D uOverview, uAround, uTileMap, uWindowMap, uWindowStuff;
uniform vec4 uCity, uAroundBox, uTileBox, uWindow;
uniform float uWet, uPhoto, uNight, uTime;
varying vec3 vPlace;
${NOISE}
${LAMPLIGHT}
${STUFF}
${SUNLIT}
const int GROUNDS[8] = int[](${["earth", "asphalt", "slabs", "setts", "grass", "pebbles", "gravel", "paving"]
  .map((name) => layer(name as Parameters<typeof layer>[0]))
  .join(", ")});
`;

const COLOUR = /* glsl */ `
  vec2 spot = vPlace.xz;
  vec2 far_ = (spot - uCity.xy) / uCity.zw;
  bool inCity = far_.x > 0.0 && far_.y > 0.0 && far_.x < 1.0 && far_.y < 1.0;
  vec3 ground = vec3(0.36, 0.33, 0.22);
  if (inCity) ground = texture2D(uOverview, far_).rgb;
  else if (uAroundBox.w > 0.5) ground = texture2D(uAround, (spot - uAroundBox.xy) / uAroundBox.z).rgb;
  vec3 near_ = texture2D(uTileMap, (spot - uTileBox.xy) / uTileBox.z).rgb;
  ground = mix(ground, near_, uTileBox.w);
  vec2 q = (spot - uWindow.xy) / uWindow.z;
  vec2 rim = smoothstep(vec2(0.0), vec2(0.06), q) * smoothstep(vec2(1.0), vec2(0.94), q);
  vec3 sharp = texture2D(uWindowMap, clamp(q, 0.0, 1.0)).rgb;
  ground = mix(ground, sharp, rim.x * rim.y * uWindow.w);
  // In the drawn city the shadows of the photo are out of place: they become earth or grass.
  if (uPhoto < 0.5) {
    float light = dot(ground, vec3(0.3, 0.59, 0.11));
    vec3 earth = mix(vec3(0.23, 0.2, 0.13), vec3(0.15, 0.19, 0.075), smoothstep(-0.012, 0.012, ground.g - ground.r));
    ground = mix(earth * (0.72 + light * 3.0), ground, smoothstep(0.004, 0.03, light));
  }
  // The substance: grain that only shows up close, and relief.
  float pixel = max(length(dFdx(spot)), length(dFdy(spot)));
  float close = 1.0 - smoothstep(0.04, 0.35, pixel);
  float plants = smoothstep(0.0, 0.05, ground.g - max(ground.r * 0.97, ground.b));
  vec2 tilt = vec2(0.0);
  float gritty = 0.97;
  #ifdef RICH
  vec3 code = texture2D(uWindowStuff, clamp(q, 0.0, 1.0)).rgb * step(0.02, min(rim.x, rim.y)) * uWindow.w;
  int kind = int(step(0.5, code.r) + 2.0 * step(0.5, code.g) + 4.0 * step(0.5, code.b));
  if (uPhoto < 0.5) ground = mix(ground, sunlit(ground), kind == 4 ? 1.0 : kind == 0 ? plants : 0.0);
  if (kind == 0 && plants > 0.5) kind = 4;
  if (pixel < 0.6 && uPhoto < 0.5) {
    // Every few metres the material is taken from another place, or its repetition shows on wide ground.
    vec2 shift = kind == 0 || kind == 1 || kind == 4 || kind == 6 ? vec2(noise2(spot * 0.07), noise2(spot * 0.07 + 31.0)) * 9.0 : vec2(0.0);
    vec2 dx = dFdx(spot), dy = dFdy(spot);
    Stuff grain = stuff(GROUNDS[kind], spot + shift, dx, dy);
    float share = 1.0 - smoothstep(0.25, 0.6, pixel);
    ground *= mix(vec3(1.0), grain.gain, share);
    tilt = grain.tilt * share * (kind == 4 ? 1.2 : 0.9);
    gritty = mix(0.97, grain.rough, share);
  }
  // Fountains and pools: the only thing this blue. Clear water with small ripples.
  float water = smoothstep(0.05, 0.13, ground.b - ground.r) * uWindow.w * step(uPhoto, 0.5);
  if (water > 0.0) {
    vec2 wave = spot * 2.3 + uTime * vec2(0.35, 0.22);
    vec2 ripple = vec2(noise2(wave) - noise2(wave + vec2(0.35, 0.0)), noise2(wave) - noise2(wave + vec2(0.0, 0.35)));
    tilt = mix(tilt, ripple * 0.35, water);
    gritty = mix(gritty, 0.06, water);
    ground = mix(ground, mix(sharp, vec3(0.05, 0.16, 0.17), 0.45), water);
  }
  #else
  float grain = noise2(spot * 9.0) * 0.6 + noise2(spot * 31.0) * 0.4;
  ground *= 1.0 + (grain - 0.5) * close * mix(0.16, 0.55, plants);
  #endif
  ground *= 0.9 + 0.2 * noise2(spot * 0.21) * (0.6 + 0.4 * noise2(spot * 1.3));
  float puddle = uWet * smoothstep(0.52, 0.72, fbm(spot * 0.32)) * (1.0 - plants);
  diffuseColor.rgb = ground * (1.0 - 0.3 * uWet);
`;

export function createGroundMaterial(
  shared: SharedUniforms,
  uniforms: GroundUniforms,
  picture: TilePicture,
  library: LibraryUniforms,
  rich: boolean,
): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 0.97, metalness: 0 });
  if (rich) material.defines = { ...material.defines, RICH: "" };
  material.onBeforeCompile = (shader) =>
    patchShader(
      shader,
      { ...shared, ...uniforms, ...picture, ...library },
      {
        vertexHead: "attribute float height;\nvarying vec3 vPlace;\n",
        fragmentHead: FRAGMENT_HEAD,
        vertex: {
          begin_vertex: /* glsl */ `
          vec3 transformed = vec3(position.x, height + position.y, position.z);
          vPlace = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        },
        fragment: {
          map_fragment: COLOUR,
          roughnessmap_fragment: "float roughnessFactor = mix(gritty, 0.5, uWet) * (1.0 - 0.9 * puddle);",
          normal_fragment_maps:
            "normal = normalize(normal + (viewMatrix * vec4(tilt.x, 0.0, -tilt.y, 0.0)).xyz * (1.0 - puddle));",
          emissivemap_fragment:
            "totalEmissiveRadiance += diffuseColor.rgb * lampLight(vPlace, 0.0, uNight) * 1.7;",
        },
      },
    );
  material.customProgramCacheKey = () => "ground";
  return material;
}

/** The hills and fields around the city, with their own photo and a hole where the detailed world is. */
export function createLandscapeMaterial(
  shared: SharedUniforms,
  photo: IUniform<Texture | null>,
  box: Vector4,
  holes: readonly Vector4[],
): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 1, metalness: 0 });
  const uniforms = {
    uPicture: photo,
    uBox: { value: box },
    uHoles: { value: [...holes] },
    uReady: { value: new Vector3() },
  };
  material.onBeforeCompile = (shader) =>
    patchShader(
      shader,
      { ...shared, ...uniforms },
      {
        vertexHead: "varying vec3 vPlace;\n",
        fragmentHead: `uniform sampler2D uPicture;\nuniform vec4 uBox;\nuniform vec4 uHoles[${holes.length}];\nvarying vec3 vPlace;\n${NOISE}`,
        vertex: {
          begin_vertex: "vec3 transformed = position;\nvPlace = (modelMatrix * vec4(position, 1.0)).xyz;",
        },
        fragment: {
          map_fragment: /* glsl */ `
          for (int i = 0; i < ${holes.length}; i++) {
            vec2 d = vPlace.xz - uHoles[i].xy;
            if (d.x > 4.0 && d.y > 4.0 && d.x < uHoles[i].z - 4.0 && d.y < uHoles[i].w - 4.0) discard;
          }
          vec3 field = texture2D(uPicture, (vPlace.xz - uBox.xy) / uBox.zw).rgb;
          field *= 0.88 + 0.24 * fbm(vPlace.xz * 0.05);
          diffuseColor.rgb = field;`,
        },
      },
    );
  material.customProgramCacheKey = () => `landscape${holes.length}`;
  return material;
}
