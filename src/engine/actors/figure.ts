/**
 * People: one low-poly figure for the player and the passers-by. Its limbs swing in the shader, from the
 * phase of the walk each instance carries, so hundreds of people cost a single draw.
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  SphereGeometry,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { LAMPLIGHT, patchShader, type SharedUniforms } from "../materials/shared";

/** Which colour of the person a piece takes. */
const Cloth = { Skin: 0, Top: 1, Bottom: 2, Hair: 3, Shoes: 4 } as const;

function piece(
  geometry: BufferGeometry,
  place: [x: number, y: number, z: number],
  cloth: number,
  /** 0 body, 1 and 2 legs, 3 and 4 arms; and the height of its joint. */
  limb = 0,
  joint = 0,
): BufferGeometry {
  geometry.applyMatrix4(new Matrix4().makeTranslation(...place));
  const count = geometry.getAttribute("position").count;
  const data = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) data.set([cloth, limb, joint], i * 3);
  geometry.setAttribute("part", new BufferAttribute(data, 3));
  geometry.deleteAttribute("uv");
  return geometry;
}

/** A person 1.72 m tall who looks towards +z. */
export function createFigure(): BufferGeometry {
  const limb = (top: number, bottom: number, length: number) =>
    new CylinderGeometry(top, bottom, length, 7, 1);
  const pieces = [
    piece(new SphereGeometry(0.115, 12, 9).scale(0.88, 1.12, 0.98), [0, 1.57, 0.01], Cloth.Skin),
    piece(
      new SphereGeometry(0.128, 12, 7, 0, Math.PI * 2, 0, 1.75).scale(0.9, 1.06, 1.02),
      [0, 1.59, -0.018],
      Cloth.Hair,
    ),
    piece(limb(0.05, 0.06, 0.1), [0, 1.43, 0], Cloth.Skin),
    piece(limb(0.2, 0.155, 0.52).scale(1, 1, 0.62), [0, 1.16, 0], Cloth.Top),
    piece(
      new SphereGeometry(0.2, 10, 6, 0, Math.PI * 2, 0, 1.5).scale(1, 0.32, 0.62),
      [0, 1.41, 0],
      Cloth.Top,
    ),
    piece(limb(0.16, 0.17, 0.16).scale(1, 1, 0.68), [0, 0.87, 0], Cloth.Bottom),
  ];
  for (const side of [-1, 1]) {
    const leg = side < 0 ? 1 : 2;
    const arm = side < 0 ? 4 : 3;
    pieces.push(
      piece(limb(0.085, 0.052, 0.8), [side * 0.085, 0.46, 0], Cloth.Bottom, leg, 0.86),
      piece(new BoxGeometry(0.09, 0.075, 0.25), [side * 0.085, 0.04, 0.05], Cloth.Shoes, leg, 0.86),
      piece(limb(0.052, 0.04, 0.3), [side * 0.235, 1.24, 0], Cloth.Top, arm, 1.38),
      piece(limb(0.036, 0.028, 0.28), [side * 0.235, 0.96, 0], Cloth.Skin, arm, 1.38),
      piece(new SphereGeometry(0.042, 7, 5), [side * 0.235, 0.8, 0], Cloth.Skin, arm, 1.38),
    );
  }
  return mergeGeometries(pieces.map((part) => (part.index ? part.toNonIndexed() : part)));
}

const SKINS = ["#e8b894", "#d9a27a", "#c68c62", "#8d5a3b", "#f0c8a8"];
const TOPS = [
  "#c8443a",
  "#f1ece0",
  "#33527a",
  "#d9a441",
  "#52784d",
  "#22252b",
  "#a9bfd0",
  "#8a4f6d",
  "#e07a5f",
];
const BOTTOMS = ["#2f3b52", "#3a3a3c", "#b59b74", "#59664e", "#6d5a4b", "#e0d6c4"];
const HAIRS = ["#1d1512", "#3a2418", "#6b4526", "#b98d4d", "#8d8a86", "#191919"];

export interface Clothes {
  skin: string;
  top: string;
  bottom: string;
  hair: string;
}

export function randomClothes(random: () => number = Math.random): Clothes {
  const pick = (list: string[]) => list[Math.floor(random() * list.length)];
  return { skin: pick(SKINS), top: pick(TOPS), bottom: pick(BOTTOMS), hair: pick(HAIRS) };
}

export class Crowd {
  readonly mesh: InstancedMesh<BufferGeometry, MeshStandardMaterial>;
  private readonly gait: InstancedBufferAttribute;
  private readonly colours: InstancedBufferAttribute[];
  private readonly matrix = new Matrix4();
  private readonly colour = new Color();
  private readonly scale = new Vector3();

  constructor(
    readonly size: number,
    shared: SharedUniforms,
  ) {
    const geometry = createFigure();
    this.gait = new InstancedBufferAttribute(new Float32Array(size * 2), 2).setUsage(
      DynamicDrawUsage,
    ) as InstancedBufferAttribute;
    geometry.setAttribute("gait", this.gait);
    this.colours = ["skinTone", "topTone", "bottomTone", "hairTone"].map((name) => {
      const attribute = new InstancedBufferAttribute(new Float32Array(size * 3), 3);
      geometry.setAttribute(name, attribute);
      return attribute;
    });
    const material = new MeshStandardMaterial({ roughness: 0.85 });
    material.onBeforeCompile = (shader) =>
      patchShader(shader, shared, {
        vertexHead: /* glsl */ `
          attribute vec3 part;
          attribute vec2 gait;
          attribute vec3 skinTone, topTone, bottomTone, hairTone;
          varying vec3 vTone;
          varying vec3 vPlace;
          mat3 swing(float limb) {
            float side = (limb == 1.0 || limb == 4.0) ? 1.0 : -1.0;
            float reach = limb < 0.5 ? 0.0 : limb < 2.5 ? 0.62 : 0.5;
            float a = sin(gait.x) * side * reach * gait.y;
            float c = cos(a), s = sin(a);
            return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c);
          }\n`,
        fragmentHead: `uniform float uNight;\nvarying vec3 vTone;\nvarying vec3 vPlace;\n${LAMPLIGHT}`,
        vertex: {
          beginnormal_vertex: "mat3 turn = swing(part.y);\nvec3 objectNormal = turn * normal;",
          begin_vertex: /* glsl */ `
            vec3 joint = vec3(0.0, part.z, 0.0);
            vec3 transformed = turn * (position - joint) + joint;
            transformed.y += abs(cos(gait.x)) * 0.045 * gait.y;
            vTone = part.x < 0.5 ? skinTone : part.x < 1.5 ? topTone : part.x < 2.5 ? bottomTone : part.x < 3.5 ? hairTone : vec3(0.03);
            vPlace = (instanceMatrix * vec4(transformed, 1.0)).xyz;`,
        },
        fragment: {
          color_fragment: "diffuseColor.rgb = vTone;",
          emissivemap_fragment: "totalEmissiveRadiance += diffuseColor.rgb * lampLight(vPlace, 1.0, uNight);",
        },
      });
    material.customProgramCacheKey = () => "figure";
    this.mesh = new InstancedMesh(geometry, material, size);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  dress(i: number, clothes: Clothes): void {
    [clothes.skin, clothes.top, clothes.bottom, clothes.hair].forEach((hex, k) => {
      this.colour.set(hex).toArray(this.colours[k].array as Float32Array, i * 3);
      this.colours[k].needsUpdate = true;
    });
  }

  /** `stride` is 0 standing still and 1 at a normal pace. */
  place(
    i: number,
    x: number,
    y: number,
    z: number,
    heading: number,
    phase: number,
    stride: number,
    height = 1,
  ): void {
    this.matrix.makeRotationY(heading).scale(this.scale.setScalar(height)).setPosition(x, y, z);
    this.mesh.setMatrixAt(i, this.matrix);
    this.gait.setXY(i, phase, stride);
  }

  show(count: number): void {
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.gait.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
