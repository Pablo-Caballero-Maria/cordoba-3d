import { PerspectiveCamera, Vector3, Vector4 } from "three";
import { describe, expect, it } from "vitest";

import { cutAt, reflect, waterNear } from "@/engine/mirror";

/** A camera whose depth goes from 1 to 0, as the renderer leaves it. */
function camera(): PerspectiveCamera {
  const eye = new PerspectiveCamera(60, 1.6, 0.1, 5000);
  eye.position.set(3, 12, 8);
  eye.lookAt(20, 6, -60);
  eye.updateMatrixWorld();
  eye.projectionMatrix.makePerspective(-0.1, 0.1, 0.06, -0.06, 0.1, 5000, eye.coordinateSystem, true);
  eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
  return eye;
}

const seenBy = (eye: PerspectiveCamera, x: number, y: number, z: number): Vector4 =>
  new Vector4(x, y, z, 1).applyMatrix4(eye.matrixWorldInverse).applyMatrix4(eye.projectionMatrix);

const LEVEL = 2;

describe("the river's mirror", () => {
  it("shows a point where the reflected one would be, with left and right changed", () => {
    const [eye, mirrored] = [camera(), new PerspectiveCamera()];
    reflect(eye, LEVEL, mirrored);
    const above = seenBy(mirrored, 15, LEVEL + 9, -40);
    const below = seenBy(eye, 15, LEVEL - 9, -40);
    expect(above.w).toBeCloseTo(below.w, 4);
    expect(above.y / above.w).toBeCloseTo(below.y / below.w, 4);
    expect(above.x / above.w).toBeCloseTo(-below.x / below.w, 4);
  });

  it("cuts what is under the water and keeps the rest, near and far", () => {
    const mirrored = new PerspectiveCamera();
    reflect(camera(), LEVEL, mirrored);
    cutAt(LEVEL, mirrored);
    const depth = (x: number, y: number, z: number) => {
      const at = seenBy(mirrored, x, y, z);
      return at.z / at.w;
    };
    expect(depth(15, LEVEL - 0.5, -40)).toBeGreaterThan(1);
    expect(depth(15, LEVEL, -40)).toBeCloseTo(1, 5);
    const [near, far] = [depth(15, LEVEL + 5, -40), depth(300, LEVEL + 200, -1500)];
    expect(near).toBeLessThan(1);
    expect(far).toBeLessThan(near);
    expect(far).toBeGreaterThan(0);
  });
});

describe("waterNear", () => {
  const river = (x: number) => (x > 60 && x < 120 ? -4 : -Infinity);
  const east = new Vector3(1, 0, 0);

  it("finds the river ahead, within reach", () => {
    expect(waterNear(river, { x: 0, z: 0 }, east, 200)).toBe(-4);
    expect(waterNear(river, { x: 0, z: 0 }, east, 50)).toBeNull();
  });

  it("does not look behind", () => {
    expect(waterNear(river, { x: 0, z: 0 }, new Vector3(-1, 0, 0), 200)).toBeNull();
  });

  it("knows when it is over the water", () => {
    expect(waterNear(river, { x: 80, z: 0 }, new Vector3(-1, 0, 0), 0)).toBe(-4);
  });
});
