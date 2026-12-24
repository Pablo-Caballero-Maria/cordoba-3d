/**
 * The buildings' material. A wall only knows its size, how many floors and windows it has and whose it is; a
 * small picture per tile says how each building looks (colours, material, what it has), and the shader draws
 * the rest: walls from photographed materials, windows sunk in them, doors, shops and roofs of curved tiles.
 */
import {
  DataTexture,
  DoubleSide,
  MeshStandardMaterial,
  NearestFilter,
  Vector4,
  type IUniform,
  type Texture,
} from "three";

import { UNIT } from "@/lib/world/constants";
import { RECORD } from "@/lib/world/measures";
import { Cover } from "@/lib/world/styles";
import { LOOK } from "@/lib/world/tile";
import { WALLS } from "./facade-walls";
import { layer, STUFF, type LibraryUniforms } from "./library";
import { DOORS, LAMPLIGHT, NOISE, patchShader, type SharedUniforms } from "./shared";

/** Up to this many metres from the player the ironwork is modelled, not painted (engine/fronts.ts). */
export const DETAIL = 80;

const VERTEX_HEAD = /* glsl */ `
attribute vec4 facade;
attribute vec4 look;
attribute vec4 tint;
attribute vec4 grid;
attribute vec4 owner;
varying vec2 vFacade;
flat varying vec2 vSize;
flat varying vec4 vLook;
flat varying vec4 vTint;
flat varying vec4 vGrid;
flat varying vec4 vOwner;
varying vec3 vPlace;
varying vec3 vFace;
`;

const FRAGMENT_HEAD = /* glsl */ `
uniform float uNight, uWet, uTime, uDetail, uSunshine;
uniform vec3 uSunward, uSkyColour, uFocus;
uniform sampler2D uTileMap, uLooks, uMeasures;
uniform vec4 uTileBox;
varying vec2 vFacade;
flat varying vec2 vSize;
flat varying vec4 vLook;
flat varying vec4 vTint;
flat varying vec4 vGrid;
flat varying vec4 vOwner;
varying vec3 vPlace;
varying vec3 vFace;
${NOISE}
${LAMPLIGHT}
${STUFF}
uniform vec4 uDoors[${DOORS}], uDoorSizes[${DOORS}];
vec3 srgb(vec3 c) { return pow(c / 255.0, vec3(2.2)); }
${WALLS}

// Here the normal is already the world's.
Skin roof(float cover, vec3 n, vec2 dx, vec2 dy) {
  // Its own photo, or the colour the pipeline read in it. The sides of a step have no photo.
  vec2 place = (vPlace.xz - uTileBox.xy) / uTileBox.z;
  // A building on the edge of a tile goes on where its picture ends.
  float within = step(max(abs(place.x - 0.5), abs(place.y - 0.5)), 0.5);
  float seen = uTileBox.w * within * smoothstep(0.35, 0.5, n.y);
  vec3 taken = pow(vTint.rgb / 255.0, vec3(2.2)) * 1.5;
  taken = mix(taken, textureGrad(uTileMap, place, dx / uTileBox.z, dy / uTileBox.z).rgb, seen);
  Skin skin = Skin(taken, 0.95, 0.0, vec3(0.0), vec3(0.0, 0.0, 1.0));
  vec2 down = length(n.xz) > 0.02 ? normalize(n.xz) : vec2(0.0, 1.0);
  vec2 side = vec2(-down.y, down.x);
  float steep = 1.0 / max(n.y, 0.3);
  // Along the eaves and up the slope.
  vec2 p = vec2(dot(vPlace.xz, side), -dot(vPlace.xz, down) * steep);
  vec2 px = vec2(dot(dx, side), -dot(dx, down) * steep), py = vec2(dot(dy, side), -dot(dy, down) * steep);
  vec2 w = max(abs(px) + abs(py), vec2(1e-3));
  // The photo already has the stains.
  float grime = mix(fbm(vPlace.xz * 0.35), 0.5, seen * 0.7);
  if (cover == ${Cover.Tiles}.0) {
    vec3 clay = mix(srgb(vec3(178, 140, 100)), srgb(vec3(196, 126, 88)), hash2(floor(vPlace.xz * 0.04)));
    skin.colour = mix(clay, taken, mix(0.55, 0.92, seen)) * (0.84 + 0.3 * grime);
    coat(skin, ${layer("tiles")}, p, px, py, 1.0);
  } else if (cover == ${Cover.Metal}.0) {
    float near_ = 1.0 - smoothstep(0.12, 0.3, w.x);
    skin.colour = mix(taken, vec3(dot(taken, vec3(0.33))), 0.3 * (1.0 - seen)) * (0.92 + 0.06 * lines(p.x, 0.45, 0.2, w.x)) * (0.85 + 0.25 * grime);
    skin.normal = normalize(vec3(cos(p.x * 13.96) * 0.45 * near_, 0.0, 1.0));
    skin.rough = 0.55;
    skin.metal = 0.25;
  } else if (cover == ${Cover.ClayTerrace}.0) {
    skin.colour = mix(srgb(vec3(176, 98, 70)), taken, mix(0.5, 1.0, seen)) * (0.86 + 0.24 * grime);
    coat(skin, ${layer("paving")}, p * 1.6, px * 1.6, py * 1.6, 0.6);
  } else {
    skin.colour = mix(vec3(0.5, 0.47, 0.42), taken, mix(0.65, 1.0, seen)) * (0.8 + 0.34 * grime);
    coat(skin, ${layer("concrete")}, p, px, py, 0.7);
  }
  vec3 out_ = skin.normal;
  vec3 across = vec3(side.x, 0.0, side.y);
  skin.normal = normalize(across * out_.x + cross(n, across) * -out_.y + n * out_.z);
  return skin;
}
`;

/** The aerial picture a tile's roofs and ground show, and the rectangle it covers. */
export interface TilePicture {
  uTileMap: IUniform<Texture | null>;
  uTileBox: IUniform<Vector4>;
}

const ROW = 64;

/** Bytes for the shader, as a picture with 64 records of some bytes in each row. */
function recordsTexture(records: Uint8Array, size: number): DataTexture {
  const rows = Math.max(Math.ceil(records.length / size / ROW), 1);
  const data = new Uint8Array(rows * ROW * size);
  data.set(records);
  const texture = new DataTexture(data, (ROW * size) / 4, rows);
  texture.minFilter = texture.magFilter = NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

/** How every building of a tile looks. */
export const looksTexture = (looks: Uint8Array): DataTexture => recordsTexture(looks, LOOK);
/** What the photographs show of the walls of a tile. */
export const measuresTexture = (measures: Uint8Array): DataTexture => recordsTexture(measures, RECORD);

export interface FacadeOptions {
  library: LibraryUniforms;
  /** Photographed materials and holes with depth. */
  rich: boolean;
  /** Up to where the ironwork is modelled. */
  detail: number;
  picture?: TilePicture;
  looks?: Texture;
  measures?: Texture;
}

export function createFacadeMaterial(shared: SharedUniforms, options: FacadeOptions): MeshStandardMaterial {
  // Every wall and roof looks outwards, so its back is never drawn; only its shadow needs both sides.
  const material = new MeshStandardMaterial({ shadowSide: DoubleSide, roughness: 1, metalness: 0 });
  if (options.rich) material.defines = { ...material.defines, RICH: "" };
  const own = {
    ...(options.picture ?? { uTileMap: { value: null }, uTileBox: { value: new Vector4(0, 0, 1, 0) } }),
    uLooks: { value: options.looks ?? null },
    uMeasures: { value: options.measures ?? null },
    uDetail: { value: options.detail },
  };
  material.onBeforeCompile = (shader) =>
    patchShader(
      shader,
      { ...shared, ...options.library, ...own },
      {
        vertexHead: VERTEX_HEAD,
        fragmentHead: FRAGMENT_HEAD,
        vertex: {
          begin_vertex: /* glsl */ `
          vec3 transformed = position;
          vFacade = facade.xy * ${UNIT.toFixed(3)};
          vSize = facade.zw * ${UNIT.toFixed(3)};
          vLook = look;
          vTint = tint;
          vGrid = grid;
          vOwner = owner;
          vFace = normalize(mat3(modelMatrix) * normal);
          vPlace = (modelMatrix * vec4(position, 1.0)).xyz;`,
        },
        fragment: {
          map_fragment: /* glsl */ `
          for (int i = 0; i < ${DOORS}; i++) {
            vec2 off = vPlace.xz - uDoors[i].xy;
            vec2 turned = abs(vec2(dot(off, uDoors[i].zw), dot(off, vec2(-uDoors[i].w, uDoors[i].z))));
            vec4 size = uDoorSizes[i];
            float arch = size.w + sqrt(max(size.x * size.x - turned.x * turned.x, 0.0));
            if (turned.x < size.x && turned.y < size.y && vPlace.y > size.z - 2.0 && vPlace.y < arch) discard;
          }
          vec3 outward = normalize(vFace);
          Skin skin;
          if (vLook.w > 0.5) {
            skin = roof(vTint.w, outward, dFdx(vPlace.xz), dFdy(vPlace.xz));
          } else {
            vec3 along = vec3(outward.z, 0.0, -outward.x);
            vec3 eye = vPlace - cameraPosition;
            float away = length(eye);
            eye /= away;
            vec3 up = cross(outward, along);
            skin = wall(vFacade, dFdx(vFacade), dFdy(vFacade), vec3(dot(eye, along), dot(eye, up), dot(eye, outward)),
              vec3(dot(uSunward, along), dot(uSunward, up), dot(uSunward, outward)), distance(vPlace, uFocus));
            skin.normal = normalize(along * skin.normal.x + up * skin.normal.y + outward * skin.normal.z);
          }
          diffuseColor.rgb = skin.colour;`,
          normal_fragment_maps: "normal = normalize((viewMatrix * vec4(skin.normal, 0.0)).xyz);",
          roughnessmap_fragment: /* glsl */ `
          float roughnessFactor = mix(skin.rough, skin.rough * 0.55, uWet);`,
          metalnessmap_fragment: /* glsl */ `
          float metalnessFactor = skin.metal;`,
          emissivemap_fragment: /* glsl */ `
          totalEmissiveRadiance += skin.glow + skin.colour * lampLight(vPlace, vLook.w > 0.5 ? 14.0 : vFacade.y, uNight) * 1.5;`,
        },
      },
    );
  material.customProgramCacheKey = () => "facade";
  return material;
}
