/** What every material of the world shares: the time, the lights of the night, the wind and some GLSL. */
import {
  Color,
  Vector3,
  Vector4,
  type IUniform,
  type Texture,
  type WebGLProgramParametersWithUniforms,
} from "three";

export interface SharedUniforms extends Record<string, IUniform> {
  uTime: IUniform<number>;
  /** 0 by day, 1 when the lights of the city are on. */
  uNight: IUniform<number>;
  /** 0 dry, 1 pouring. */
  uWet: IUniform<number>;
  uWind: IUniform<number>;
  /** Where the camera's target is, for what changes near it. */
  uFocus: IUniform<Vector3>;
  /** 1 when roofs and ground show the aerial photo. */
  uPhoto: IUniform<number>;
  uSkyColour: IUniform<Color>;
  /** How lit every street of the city is at night, and the rectangle of that picture: x, z, width, depth. */
  uLights: IUniform<Texture | null>;
  uLightsBox: IUniform<Vector4>;
  /** Towards what lights the city, the sun or the moon, and how strong it is (0 to 1). */
  uSunward: IUniform<Vector3>;
  uSunshine: IUniform<number>;
  /** Doorways cut in the walls of the buildings: x, z and cosine and sine of their turn. */
  uDoors: IUniform<Vector4[]>;
  /** Half their width, half their depth, the height of their threshold and where their arch starts. */
  uDoorSizes: IUniform<Vector4[]>;
}

/** How many doorways fit in the shader. */
export const DOORS = 4;

export const createShared = (): SharedUniforms => ({
  uTime: { value: 0 },
  uNight: { value: 0 },
  uWet: { value: 0 },
  uWind: { value: 0.35 },
  uFocus: { value: new Vector3() },
  uPhoto: { value: 0 },
  uSkyColour: { value: new Color("#9cc4ea") },
  uLights: { value: null },
  uLightsBox: { value: new Vector4(0, 0, 1, 1) },
  uSunward: { value: new Vector3(0.4, 0.8, 0.3) },
  uSunshine: { value: 1 },
  uDoors: { value: Array.from({ length: DOORS }, () => new Vector4(1e6, 1e6, 1, 0)) },
  uDoorSizes: { value: Array.from({ length: DOORS }, () => new Vector4()) },
});

export const NOISE = /* glsl */ `
float hash1(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
float hash2(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  return noise2(p) * 0.55 + noise2(p * 2.13 + 17.0) * 0.28 + noise2(p * 4.31 + 41.0) * 0.17;
}
`;

/** The orange light of the street lamps at a point some metres above the ground. */
export const LAMPLIGHT = /* glsl */ `
uniform sampler2D uLights;
uniform vec4 uLightsBox;
vec3 lampLight(vec3 place, float above, float night) {
  if (night < 0.01) return vec3(0.0);
  float lit = texture2D(uLights, (place.xz - uLightsBox.xy) / uLightsBox.zw).r;
  return vec3(1.0, 0.64, 0.32) * lit * night * exp(-max(above, 0.0) / 7.5);
}
`;

/** Sets the uniforms of a material and replaces some of the pieces (#include <…>) of its shader. */
export function patchShader(
  shader: WebGLProgramParametersWithUniforms,
  uniforms: Record<string, IUniform>,
  parts: {
    vertexHead?: string;
    fragmentHead?: string;
    vertex?: Record<string, string>;
    fragment?: Record<string, string>;
  },
): void {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = (parts.vertexHead ?? "") + shader.vertexShader;
  shader.fragmentShader = (parts.fragmentHead ?? "") + shader.fragmentShader;
  for (const [chunk, code] of Object.entries(parts.vertex ?? {})) {
    shader.vertexShader = shader.vertexShader.replace(`#include <${chunk}>`, code);
  }
  for (const [chunk, code] of Object.entries(parts.fragment ?? {})) {
    shader.fragmentShader = shader.fragmentShader.replace(`#include <${chunk}>`, code);
  }
}
