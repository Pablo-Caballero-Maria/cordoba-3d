/** What plants are made of: bark, leaves that let some light through and move with the wind, and fruit. */
import {
  MeshDepthMaterial,
  MeshStandardMaterial,
  RGBADepthPacking,
  type IUniform,
  type Texture,
} from "three";

import { layer, STUFF, type LibraryUniforms } from "../materials/library";
import { LAMPLIGHT, NOISE, patchShader, type SharedUniforms } from "../materials/shared";

export type Sheet = IUniform<Texture | null>;

const HEAD = /* glsl */ `
attribute vec4 dye;
varying vec4 vDye;
varying vec3 vPlace;
varying vec2 vLeaf;
varying float vLuck;
uniform float uTime, uWind;
`;

const BEGIN = /* glsl */ `
vec3 transformed = position;
vec4 root = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
vLuck = fract(sin(dot(root.xz, vec2(12.9898, 78.233))) * 43758.5453);
vPlace = (instanceMatrix * vec4(position, 1.0)).xyz;
// The whole tree sways a little and each sprig trembles on its own.
float gust = sin(uTime * 1.1 + root.x * 0.13 + root.z * 0.09) + 0.5 * sin(uTime * 2.3 + root.x);
float shiver = sin(uTime * 4.7 + vPlace.x * 2.1 + vPlace.z * 1.7 + vPlace.y * 1.3);
float loose = dye.a > 0.5 ? 1.0 : 0.0;
transformed.xz += uWind * (gust * 0.012 * position.y * position.y + shiver * 0.0045 * loose);
transformed.y += uWind * shiver * 0.003 * loose;
vDye = dye;
vLeaf = uv;`;

/** The further away, the more each picture blurs: without this the crowns would thin out. */
const CUT = /* glsl */ `
vec4 sprig = vec4(1.0);
if (vDye.a > 0.5 && vDye.a < 1.5) {
  sprig = texture2D(uSheet, vLeaf);
  vec2 texels = vLeaf * vec2(textureSize(uSheet, 0));
  float blur = max(0.0, 0.5 * log2(max(dot(dFdx(texels), dFdx(texels)), dot(dFdy(texels), dFdy(texels)))));
  sprig.a = clamp(sprig.a * (1.0 + blur * 0.3), 0.0, 1.0);
}
`;

export function createPlantMaterials(
  shared: SharedUniforms,
  sheet: Sheet,
  library?: LibraryUniforms,
): { surface: MeshStandardMaterial; shadow: MeshDepthMaterial } {
  const uniforms = { ...shared, ...library, uSheet: sheet };
  const surface = new MeshStandardMaterial({
    roughness: 0.78,
    side: 2,
    alphaTest: 0.45,
    alphaToCoverage: true,
  });
  if (library) surface.defines = { ...surface.defines, RICH: "" };
  surface.onBeforeCompile = (shader) =>
    patchShader(shader, uniforms, {
      vertexHead: HEAD,
      fragmentHead: `uniform float uNight, uSunshine;\nuniform vec3 uSunward;\nuniform sampler2D uSheet;\nvarying vec4 vDye;\nvarying vec3 vPlace;\nvarying vec2 vLeaf;\nvarying float vLuck;\n${NOISE}\n${LAMPLIGHT}\n#ifdef RICH\n${STUFF}\n#endif\n`,
      vertex: { begin_vertex: BEGIN },
      fragment: {
        map_fragment: /* glsl */ `
          ${CUT}
          bool leafy = vDye.a > 0.5 && vDye.a < 1.5;
          // No two trees are the same green.
          vec3 mood = mix(vec3(0.82, 0.9, 0.78), vec3(1.2, 1.1, 1.0), vLuck);
          diffuseColor = leafy ? vec4(sprig.rgb * vDye.rgb * mood, sprig.a) : vec4(vDye.rgb, 1.0);
          #ifdef RICH
          if (vDye.a < 0.5) {
            vec2 bark = vec2(abs(vNormal.x) > 0.6 ? vPlace.z : vPlace.x, vPlace.y);
            diffuseColor.rgb *= stuff(${layer("bark")}, bark, dFdx(bark), dFdy(bark)).gain;
          }
          #endif`,
        roughnessmap_fragment: "float roughnessFactor = leafy ? 0.62 : vDye.a > 1.5 ? 0.5 : 0.95;",
        // Leaves are lit alike on both sides.
        normal_fragment_begin: "vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;",
        // Their edges would shine like glass.
        aomap_fragment:
          "reflectedLight.indirectSpecular *= leafy ? 0.12 : 0.5;\nreflectedLight.directSpecular *= leafy ? 0.3 : 0.6;",
        emissivemap_fragment: /* glsl */ `
          totalEmissiveRadiance += diffuseColor.rgb * lampLight(vPlace, 5.0, uNight) * 1.3;
          if (leafy) {
            // Against the sun they glow.
            vec3 sun = (viewMatrix * vec4(uSunward, 0.0)).xyz;
            float through = pow(max(dot(-normalize(vViewPosition), sun), 0.0), 3.0) * uSunshine;
            totalEmissiveRadiance += diffuseColor.rgb * vec3(1.15, 1.2, 0.5) * through * 0.55 * vDye.r;
          }`,
      },
    });
  surface.customProgramCacheKey = () => `plants ${Boolean(library)}`;

  const shadow = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, alphaTest: 0.45, side: 2 });
  shadow.onBeforeCompile = (shader) =>
    patchShader(shader, uniforms, {
      vertexHead: HEAD,
      fragmentHead: "uniform sampler2D uSheet;\nvarying vec4 vDye;\nvarying vec2 vLeaf;\n",
      vertex: { begin_vertex: BEGIN },
      fragment: { map_fragment: `${CUT}\ndiffuseColor.a = sprig.a;` },
    });
  shadow.customProgramCacheKey = () => "plants";
  return { surface, shadow };
}
