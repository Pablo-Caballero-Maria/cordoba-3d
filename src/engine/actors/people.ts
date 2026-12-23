/**
 * People: sixteen avatars that walk, run, wait and talk. Every step of their bones is already worked out in a
 * texture (lib/world/people.ts), so a crowd only has to say which picture of which movement each one is in.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DataArrayTexture,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  FloatType,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  MeshDepthMaterial,
  MeshStandardMaterial,
  NearestFilter,
  RGBADepthPacking,
  RGBAFormat,
  SRGBColorSpace,
  Vector3,
  type IUniform,
  type Texture,
  type WebGLProgramParametersWithUniforms,
} from "three";

import type { People, Person, PersonMesh, Pose } from "@/lib/world/people";
import { LAMPLIGHT, patchShader, type SharedUniforms } from "../materials/shared";

const HEAD = /* glsl */ `
attribute vec4 bones, weights, pose;
uniform highp sampler2D uPoses;
uniform int uBones;
varying vec3 vWho;
varying vec3 vPlace;
mat4 boneAt(float bone, float picture) {
  ivec2 at = ivec2((int(pose.w) * uBones + int(bone)) * 3, int(picture));
  return transpose(mat4(texelFetch(uPoses, at, 0), texelFetch(uPoses, at + ivec2(1, 0), 0), texelFetch(uPoses, at + ivec2(2, 0), 0), vec4(0.0, 0.0, 0.0, 1.0)));
}
mat4 limb(float bone) { return boneAt(bone, pose.x) * (1.0 - pose.z) + boneAt(bone, pose.y) * pose.z; }
mat4 body() {
  mat4 turn = limb(bones.x) * weights.x;
  if (weights.y > 0.0) turn += limb(bones.y) * weights.y;
  if (weights.z > 0.0) turn += limb(bones.z) * weights.z;
  if (weights.w > 0.0) turn += limb(bones.w) * weights.w;
  return turn;
}
`;
const MOVE = /* glsl */ `
vec3 transformed = (turn * vec4(position * 3.2767, 1.0)).xyz;
vWho = vec3(uv, pose.w);
vPlace = (instanceMatrix * vec4(transformed, 1.0)).xyz;`;

/** Which avatar the player is. */
export const PLAYER = "male-6";

export class Cast {
  /** Empty until they have been downloaded. */
  people: Person[] = [];
  readonly meshes: BufferGeometry[][] = [];
  readonly material: MeshStandardMaterial;
  readonly depth: MeshDepthMaterial;
  private readonly poses: IUniform<Texture | null> = { value: null };
  private readonly looks: IUniform<Texture | null> = { value: null };
  private readonly bones = { value: 22 };

  constructor(shared: SharedUniforms) {
    this.material = new MeshStandardMaterial({ roughness: 0.82, side: DoubleSide });
    const uniforms = { ...shared, uPoses: this.poses, uBones: this.bones, uLooksOf: this.looks };
    this.material.onBeforeCompile = (shader) =>
      patchShader(shader, uniforms, {
        vertexHead: HEAD,
        fragmentHead: `uniform float uNight;\nuniform sampler2DArray uLooksOf;\nvarying vec3 vWho, vPlace;\n${LAMPLIGHT}`,
        vertex: {
          beginnormal_vertex: "mat4 turn = body();\nvec3 objectNormal = mat3(turn) * normal;",
          begin_vertex: MOVE,
        },
        fragment: {
          map_fragment: /* glsl */ `
            vec4 look = texture(uLooksOf, vWho);
            if (look.a < 0.45) discard;
            diffuseColor.rgb = look.rgb;`,
          emissivemap_fragment: "totalEmissiveRadiance += diffuseColor.rgb * lampLight(vPlace, 1.0, uNight);",
        },
      });
    this.material.customProgramCacheKey = () => "people";
    this.depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
    this.depth.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) =>
      patchShader(shader, uniforms, {
        vertexHead: HEAD,
        vertex: { begin_vertex: `mat4 turn = body();\n${MOVE}` },
      });
    this.depth.customProgramCacheKey = () => "people";
  }

  /** `width` of each one's picture: twice its height. */
  async load(
    reader: {
      people(): Promise<People>;
      pixels(urls: string[], width: number, height: number): Promise<Uint8Array<ArrayBuffer>>;
    },
    width: number,
    anisotropy: number,
  ): Promise<void> {
    const cast = await reader.people();
    const pixels = await reader.pixels(
      cast.people.map(({ name }) => `/people/${name}.webp`),
      width,
      width / 2,
    );
    const looks = new DataArrayTexture(pixels, width, width / 2, cast.people.length);
    looks.colorSpace = SRGBColorSpace;
    looks.minFilter = LinearMipmapLinearFilter;
    looks.magFilter = LinearFilter;
    looks.generateMipmaps = true;
    looks.anisotropy = anisotropy;
    looks.needsUpdate = true;
    this.looks.value = looks;
    const poses = new DataTexture(cast.poses, cast.width, cast.height, RGBAFormat, FloatType);
    poses.minFilter = poses.magFilter = NearestFilter;
    poses.needsUpdate = true;
    this.poses.value = poses;
    this.bones.value = cast.bones;
    this.meshes.push(...cast.people.map(({ levels }) => levels.map(geometryOf)));
    this.people = cast.people;
  }

  dispose(): void {
    this.poses.value?.dispose();
    this.looks.value?.dispose();
    this.material.dispose();
    this.depth.dispose();
    for (const mesh of this.meshes.flat()) mesh.dispose();
  }
}

function geometryOf(mesh: PersonMesh): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(mesh.place, 4, true));
  geometry.setAttribute("normal", new BufferAttribute(mesh.normal, 4, true));
  geometry.setAttribute("uv", new BufferAttribute(mesh.uv, 2, true));
  geometry.setAttribute("bones", new BufferAttribute(mesh.bones, 4));
  geometry.setAttribute("weights", new BufferAttribute(mesh.weights, 4, true));
  geometry.setIndex(new BufferAttribute(mesh.index, 1));
  return geometry;
}

class Troupe {
  readonly mesh: InstancedMesh;
  private readonly poses: InstancedBufferAttribute;
  private count = 0;

  constructor(
    cast: Cast,
    geometry: BufferGeometry,
    private readonly most: number,
  ) {
    const own = new BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes)) own.setAttribute(name, attribute);
    own.setIndex(geometry.index);
    this.poses = new InstancedBufferAttribute(new Float32Array(most * 4), 4);
    this.poses.setUsage(DynamicDrawUsage);
    own.setAttribute("pose", this.poses);
    this.mesh = new InstancedMesh(own, cast.material, most);
    this.mesh.customDepthMaterial = cast.depth;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
  }

  add(matrix: Matrix4, pose: Pose, who: number): boolean {
    if (this.count >= this.most) return false;
    this.mesh.setMatrixAt(this.count, matrix);
    this.poses.setXYZW(this.count++, pose.from, pose.to, pose.mix, who);
    return true;
  }

  finish(): void {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.poses.needsUpdate = true;
    this.count = 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

/** Where someone is and what they are doing. */
export interface Standing {
  x: number;
  y: number;
  z: number;
  heading: number;
  size: number;
}

/** Some people drawn together. Every frame they are all placed again: `add` each one and `finish`. */
export class Crowd {
  readonly group = new Group();
  private troupes: Troupe[][] = [];
  private readonly matrix = new Matrix4();
  private readonly scale = new Vector3();

  constructor(
    readonly cast: Cast,
    /** How many can be the same person at the same time. */
    private readonly most: number,
    /** Metres from which the light meshes are enough. */
    private readonly near: number,
  ) {}

  private prepare(): boolean {
    if (this.troupes.length) return true;
    if (!this.cast.people.length) return false;
    this.troupes = this.cast.meshes.map((levels) =>
      levels.map((geometry) => new Troupe(this.cast, geometry, this.most)),
    );
    this.group.add(...this.troupes.flat().map(({ mesh }) => mesh));
    return true;
  }

  add(who: number, { x, y, z, heading, size }: Standing, pose: Pose, distance: number): void {
    if (!this.prepare()) return;
    this.matrix.makeRotationY(heading).scale(this.scale.setScalar(size)).setPosition(x, y, z);
    this.troupes[who][distance < this.near ? 0 : 1].add(this.matrix, pose, who);
  }

  finish(): void {
    for (const troupe of this.troupes.flat()) troupe.finish();
  }

  dispose(): void {
    for (const troupe of this.troupes.flat()) troupe.dispose();
  }
}
