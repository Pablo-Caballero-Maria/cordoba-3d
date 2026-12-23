/**
 * The city upside down in the river: the scene drawn once more, smaller, from under the water. The water's
 * material (materials/water.ts) ripples it. It is only worth its time when there is a river to look at.
 */
import {
  DepthTexture,
  FloatType,
  HalfFloatType,
  Matrix4,
  Plane,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type IUniform,
  type Object3D,
  type PerspectiveCamera,
  type Scene,
  type Texture,
  type WebGLRenderer,
} from "three";

import { LAYERS } from "./sun";

export interface MirrorUniforms extends Record<string, IUniform> {
  uMirror: IUniform<Texture | null>;
  /** From a place in the world to its spot in the mirror. */
  uMirrorMatrix: IUniform<Matrix4>;
  /** 0 when there is nothing in the mirror. */
  uMirrored: IUniform<number>;
}

export const createMirrorUniforms = (): MirrorUniforms => ({
  uMirror: { value: null },
  uMirrorMatrix: { value: new Matrix4() },
  uMirrored: { value: 0 },
});

/** From -1…1 to 0…1, which is how textures are measured. */
const TO_TEXTURE = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

/** Puts a camera where another one would be seen in a mirror that lies at a height. */
export function reflect(from: PerspectiveCamera, level: number, into: PerspectiveCamera): void {
  into.position.setFromMatrixPosition(from.matrixWorld);
  const ahead = from.getWorldDirection(new Vector3());
  into.up.set(0, 1, 0).transformDirection(from.matrixWorld);
  into.position.y = 2 * level - into.position.y;
  ahead.y = -ahead.y;
  into.up.y = -into.up.y;
  // A camera can turn but not be turned inside out: in its image left and right change places.
  into.lookAt(ahead.add(into.position));
  into.updateMatrixWorld();
  into.projectionMatrix.copy(from.projectionMatrix);
  into.projectionMatrixInverse.copy(from.projectionMatrixInverse);
}

/**
 * Moves the near plane of a camera to the surface of the water, so that nothing under it hides the city.
 * For a depth that goes from 1 (near) to 0 (far): Lengyel's oblique frustum, in that measure.
 */
export function cutAt(level: number, camera: PerspectiveCamera): void {
  const plane = new Plane(new Vector3(0, 1, 0), -level).applyMatrix4(camera.matrixWorldInverse);
  const { x, y, z } = plane.normal;
  const lens = camera.projectionMatrix.elements;
  // The corner of the view that is furthest from the plane must still fit in the depth.
  const furthest = Math.abs(x) / lens[0] + Math.abs(y) / lens[5] - z;
  const share = 1 / Math.max(furthest, 1e-3);
  lens[2] = -x * share;
  lens[6] = -y * share;
  lens[10] = -1 - z * share;
  lens[14] = -plane.constant * share;
}

export class Mirror {
  private readonly shot: WebGLRenderTarget;
  private eye: PerspectiveCamera | null = null;
  /** The height of the water that is seen, or null if there is none near. */
  level: number | null = null;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly uniforms: MirrorUniforms,
    /** What is not worth drawing twice. */
    private readonly without: readonly Object3D[],
  ) {
    this.shot = new WebGLRenderTarget(1, 1, { type: HalfFloatType, generateMipmaps: false });
    this.shot.texture.name = "mirror";
    this.shot.depthTexture = new DepthTexture(1, 1, FloatType);
    uniforms.uMirror.value = this.shot.texture;
  }

  resize(): void {
    const { x, y } = this.renderer.getDrawingBufferSize(new Vector2());
    this.shot.setSize(Math.max(x >> 1, 1), Math.max(y >> 1, 1));
  }

  /** Draws what the water reflects. The water itself must be hidden by whoever calls. */
  render(scene: Scene, camera: PerspectiveCamera): void {
    const { renderer, uniforms, level } = this;
    const height = level === null ? 0 : camera.position.y - level;
    uniforms.uMirrored.value = 0;
    // Until its first frame a camera doesn't measure the depth backwards.
    if (level === null || height < 0.05 || !camera.reversedDepth) return;
    if (!this.eye) {
      this.eye = camera.clone();
      // From under the water other things are seen.
      this.eye.layers.enable(LAYERS.hidden);
    }
    const { eye } = this;
    camera.updateMatrixWorld();
    reflect(camera, level, eye);
    uniforms.uMirrorMatrix.value
      .copy(TO_TEXTURE)
      .multiply(eye.projectionMatrix)
      .multiply(eye.matrixWorldInverse);
    cutAt(level, eye);

    const hidden = this.without.filter(({ visible }) => visible);
    for (const one of hidden) one.visible = false;
    const { autoUpdate } = renderer.shadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.shot);
    // The first time, the renderer sets the camera up and what comes out is of no use.
    uniforms.uMirrored.value = eye.reversedDepth ? 1 : 0;
    renderer.render(scene, eye);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = autoUpdate;
    for (const one of hidden) one.visible = true;
  }

  dispose(): void {
    this.shot.depthTexture?.dispose();
    this.shot.dispose();
  }
}

const RINGS = [12, 40, 90, 170, 300, 480, 720];

/** The level of the river nearest to a place, in front of it if possible; null if there is none. */
export function waterNear(
  waterAt: (x: number, z: number) => number,
  { x, z }: { x: number; z: number },
  { x: ax, z: az }: { x: number; z: number },
  reach: number,
): number | null {
  const under = waterAt(x, z);
  if (Number.isFinite(under)) return under;
  const facing = Math.atan2(az, ax);
  for (const ring of RINGS) {
    if (ring > reach) break;
    for (const turn of [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1]) {
      const level = waterAt(x + Math.cos(facing + turn) * ring, z + Math.sin(facing + turn) * ring);
      if (Number.isFinite(level)) return level;
    }
  }
  return null;
}
