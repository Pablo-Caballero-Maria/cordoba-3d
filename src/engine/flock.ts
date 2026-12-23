/** Many copies of a piece drawn at once: they are placed again from scratch every time the player moves on. */
import {
  DynamicDrawUsage,
  InstancedMesh,
  type BufferGeometry,
  type Color,
  type Material,
  type Matrix4,
} from "three";

export class Flock {
  readonly mesh: InstancedMesh;
  private count = 0;

  constructor(
    geometry: BufferGeometry,
    material: Material | Material[],
    private readonly most: number,
    { cast = true, receive = true } = {},
  ) {
    this.mesh = new InstancedMesh(geometry, material, most);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = cast;
    this.mesh.receiveShadow = receive;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  start(): void {
    this.count = 0;
  }

  /** Returns the number of the copy, or -1 when there is no room for more. */
  add(matrix: Matrix4, colour?: Color): number {
    if (this.count >= this.most) return -1;
    this.mesh.setMatrixAt(this.count, matrix);
    if (colour) this.mesh.setColorAt(this.count, colour);
    return this.count++;
  }

  finish(): void {
    const { mesh, count } = this;
    mesh.count = count;
    mesh.visible = count > 0;
    if (!count) return;
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, count * 16);
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.clearUpdateRanges();
      mesh.instanceColor.addUpdateRange(0, count * 3);
      mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}
