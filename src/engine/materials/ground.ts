/**
 * The ground's material. It mixes three pictures, from coarse to fine: the photo of the whole city, the
 * picture of the tile and the sharp one that follows the player.
 */
import { MeshStandardMaterial, Vector3, Vector4, type IUniform, type Texture } from "three";

import type { TilePicture } from "./facade";
import { LAMPLIGHT, NOISE, patchShader, type SharedUniforms } from "./shared";

export interface GroundUniforms extends Record<string, IUniform> {
  uOverview: IUniform<Texture | null>;
  /** x, z, width and depth of the overview. */
  uCity: IUniform<Vector4>;
  uWindowMap: IUniform<Texture | null>;
  /** x, z and side of the sharp picture, and whether there is one. */
  uWindow: IUniform<Vector4>;
}

export const createGroundUniforms = (city: Vector4): GroundUniforms => ({
  uOverview: { value: null },
  uCity: { value: city },
  uWindowMap: { value: null },
  uWindow: { value: new Vector4(0, 0, 1, 0) },
});

const FRAGMENT_HEAD = /* glsl */ `
uniform sampler2D uOverview, uTileMap, uWindowMap;
uniform vec4 uCity, uTileBox, uWindow;
uniform float uWet, uPhoto, uNight;
varying vec3 vPlace;
${NOISE}
${LAMPLIGHT}
`;

const COLOUR = /* glsl */ `
  vec2 spot = vPlace.xz;
  vec2 far_ = (spot - uCity.xy) / uCity.zw;
  bool inCity = far_.x > 0.0 && far_.y > 0.0 && far_.x < 1.0 && far_.y < 1.0;
  vec3 ground = inCity ? texture2D(uOverview, far_).rgb : vec3(0.36, 0.33, 0.22);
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
    ground = mix(earth * (0.72 + light * 3.0), ground, smoothstep(0.035, 0.12, light));
  }
  // Grain that only shows up close, stronger on plants than on paving.
  float pixel = max(length(dFdx(spot)), length(dFdy(spot)));
  float close = 1.0 - smoothstep(0.04, 0.35, pixel);
  float plants = smoothstep(0.0, 0.05, ground.g - max(ground.r * 0.97, ground.b));
  float grain = noise2(spot * 9.0) * 0.6 + noise2(spot * 31.0) * 0.4;
  ground *= 1.0 + (grain - 0.5) * close * mix(0.16, 0.55, plants);
  ground *= 0.95 + 0.1 * noise2(spot * 0.21);
  float puddle = uWet * smoothstep(0.52, 0.72, fbm(spot * 0.32)) * (1.0 - plants);
  diffuseColor.rgb = ground * (1.0 - 0.3 * uWet);
`;

export function createGroundMaterial(
  shared: SharedUniforms,
  uniforms: GroundUniforms,
  picture: TilePicture,
): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 0.97, metalness: 0 });
  material.onBeforeCompile = (shader) =>
    patchShader(
      shader,
      { ...shared, ...uniforms, ...picture },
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
          roughnessmap_fragment: "float roughnessFactor = mix(roughness, 0.55, uWet) * (1.0 - 0.9 * puddle);",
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
