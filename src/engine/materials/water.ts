/** The Guadalquivir: greenish, with small waves that carry the reflection of the sky and of the city. */
import { MeshStandardMaterial } from "three";

import type { MirrorUniforms } from "../mirror";
import { NOISE, patchShader, type SharedUniforms } from "./shared";

export function createWaterMaterial(shared: SharedUniforms, mirror: MirrorUniforms): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ color: "#5f6f4e", roughness: 0.16, metalness: 0 });
  material.onBeforeCompile = (shader) =>
    patchShader(
      shader,
      { ...shared, ...mirror },
      {
        vertexHead: "varying vec3 vPlace;\n",
        fragmentHead: `uniform float uTime, uWind, uWet, uMirrored;\nuniform sampler2D uMirror;\nuniform mat4 uMirrorMatrix;\nvarying vec3 vPlace;\n${NOISE}
float swell(vec2 p) {
  float t = uTime;
  return noise2(p * 0.55 + vec2(t * 0.35, t * 0.18)) * 0.5 + noise2(p * 1.6 - vec2(t * 0.5, -t * 0.4)) * 0.3
    + noise2(p * 4.3 + vec2(-t * 0.8, t * 0.7)) * 0.2 * (0.6 + uWet);
}\n`,
        vertex: {
          begin_vertex: "vec3 transformed = position;\nvPlace = (modelMatrix * vec4(position, 1.0)).xyz;",
        },
        fragment: {
          map_fragment: /* glsl */ `
          float murk = fbm(vPlace.xz * 0.025);
          diffuseColor.rgb = mix(vec3(0.1, 0.12, 0.08), vec3(0.17, 0.17, 0.11), murk);`,
          normal_fragment_maps: /* glsl */ `
          vec2 ripple;
          {
            float e = 0.12;
            float h = swell(vPlace.xz);
            vec2 slope = vec2(swell(vPlace.xz + vec2(e, 0.0)) - h, swell(vPlace.xz + vec2(0.0, e)) - h) / e;
            float calm = 1.0 / (1.0 + length(vViewPosition) * 0.03);
            vec3 up = normalize(vec3(-slope.x, 1.0 / (0.07 + 0.2 * uWind) / max(calm, 0.05), -slope.y));
            normal = normalize((viewMatrix * vec4(up, 0.0)).xyz);
            ripple = up.xz;
          }`,
          // Where the mirror has the city, it takes the place of the sky. The waves stretch it towards the eye.
          lights_fragment_maps: /* glsl */ `
          #include <lights_fragment_maps>
          if (uMirrored > 0.5) {
            vec4 spot = uMirrorMatrix * vec4(vPlace, 1.0);
            vec2 at = spot.xy / spot.w + ripple * vec2(0.35, 0.5);
            float spread = 0.006 + 0.022 * uWind;
            vec3 seen = vec3(0.0);
            for (int i = 0; i < 6; i++)
              seen += texture2D(uMirror, clamp(at + vec2(0.0, (float(i) - 2.5) * 0.4 * spread), 0.001, 0.999)).rgb;
            radiance = seen / 6.0;
          }`,
        },
      },
    );
  material.customProgramCacheKey = () => "water";
  return material;
}
