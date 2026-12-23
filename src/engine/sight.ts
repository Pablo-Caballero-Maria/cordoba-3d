/** What is in view right now, so that whatever moves is only drawn if it can be seen, or its shadow can. */
import { Frustum, Matrix4, Sphere, Vector3, type PerspectiveCamera } from "three";

/** Metres of the longest shadow that is followed: at dusk they would never end. */
const LONGEST = 25;
/** Metres around everything: views turn between one picture and the next. */
const SPARE = 1.5;

export class Sight {
  private readonly frustum = new Frustum();
  private readonly lens = new Matrix4();
  private readonly ball = new Sphere();
  private readonly sun = new Vector3(0, 1, 0);
  /** Whether the river shows what is out of view. */
  private mirrored = false;

  /** `sun` points at the light. */
  aim(camera: PerspectiveCamera, sun: Vector3, mirrored: boolean): void {
    camera.updateMatrixWorld();
    this.lens.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.lens, camera.coordinateSystem, camera.reversedDepth);
    this.sun.copy(sun);
    this.mirrored = mirrored;
  }

  /** Something that stands at a point; `reflects` if it is also drawn in the river. */
  sees(x: number, y: number, z: number, tall: number, reflects = false): boolean {
    if (reflects && this.mirrored) return true;
    const { sun, ball } = this;
    const flat = Math.hypot(sun.x, sun.z);
    const shadow = Math.min((tall * flat) / Math.max(sun.y, 0.01), LONGEST);
    const share = flat > 0 ? shadow / flat / 2 : 0;
    ball.center.set(x - sun.x * share, y + tall / 2, z - sun.z * share);
    ball.radius = Math.hypot(shadow / 2, tall / 2) + SPARE;
    return this.frustum.intersectsSphere(ball);
  }
}
