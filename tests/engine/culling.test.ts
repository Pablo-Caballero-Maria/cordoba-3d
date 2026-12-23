/** What is left out of each picture: it must never be anything that can be seen. */
import {
  BoxGeometry,
  Color,
  Frustum,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  PerspectiveCamera,
  Vector3,
} from "three";
import { describe, expect, it } from "vitest";

import { Collision } from "@/engine/collision";
import { Flock, squaresOf } from "@/engine/flock";
import { Horizon, SPARE, type Block } from "@/engine/horizon";
import { inView } from "@/engine/plants/grass";
import { Sight } from "@/engine/sight";
import { patchGeometries, solidGeometry, type World } from "@/engine/world";
import { buildTile } from "@/lib/world/build-tile";
import { tileAt, tileKey, TILE_SIZE, UNIT } from "@/lib/world/constants";
import { PATCH, PATCHES } from "@/lib/world/patches";
import { readTile } from "../world";

const at = (x: number, z: number, size = 1): Matrix4 =>
  new Matrix4().makeScale(size, size, size).setPosition(x, 2, z);

/** From the origin towards the north. */
function eye(): PerspectiveCamera {
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 2000);
  camera.position.set(0, 1.7, 0);
  camera.lookAt(0, 1.7, -10);
  camera.updateMatrixWorld();
  return camera;
}

describe("the squares of a flock", () => {
  const spots = [at(5, 5), at(95, 5), at(7, 9, 3), at(-3, 5), at(96, 1)];
  const places = new Float32Array(spots.flatMap((matrix) => matrix.toArray()));

  it("keep together the copies that are together, in the order they came", () => {
    const { squares, order } = squaresOf(places, spots.length, 50);
    expect(squares.map(({ start, count }) => [start, count])).toEqual([
      [0, 2],
      [2, 2],
      [4, 1],
    ]);
    expect([...order]).toEqual([0, 2, 1, 4, 3]);
    expect(squares[0].scale).toBeCloseTo(3);
    expect(squares[1].low.toArray()).toEqual([95, 2, 1]);
    expect(squares[1].high.toArray()).toEqual([96, 2, 5]);
  });

  it("are only one when they have no size", () => {
    const { squares, order } = squaresOf(places, spots.length, Infinity);
    expect(squares).toHaveLength(1);
    expect([...order]).toEqual([0, 1, 2, 3, 4]);
  });

  it("are drawn by meshes that share a buffer, whose balls hold every copy", () => {
    const flock = new Flock(new BoxGeometry(1, 4, 1), new MeshBasicMaterial(), 100, { side: 50 });
    flock.start();
    for (const spot of spots) flock.add(spot, new Color(0.2, 0.4, 0.6));
    flock.finish();
    const meshes = flock.group.children as InstancedMesh[];
    expect(meshes.map(({ count }) => count)).toEqual([2, 2, 1]);
    const matrix = new Matrix4();
    const drawn = meshes.flatMap((mesh) =>
      Array.from({ length: mesh.count }, (_, i) => {
        for (let k = 0; k < 16; k++) matrix.elements[k] = mesh.instanceMatrix.getComponent(i, k);
        const corner = new Vector3(0.49, 1.99, 0.49).applyMatrix4(matrix);
        expect(mesh.boundingSphere!.containsPoint(corner)).toBe(true);
        expect(mesh.instanceColor!.getY(i)).toBeCloseTo(0.4);
        return [matrix.elements[12], matrix.elements[14]];
      }),
    );
    expect(drawn).toEqual([
      [5, 5],
      [7, 9],
      [95, 5],
      [96, 1],
      [-3, 5],
    ]);

    // With fewer copies, the meshes that are left over rest.
    flock.start();
    expect(flock.add(at(0, 0))).toBe(0);
    flock.finish();
    expect(meshes.map(({ visible }) => visible)).toEqual([true, false, false]);
    flock.dispose();
  });

  it("take no more copies than they are told", () => {
    const flock = new Flock(new BoxGeometry(), new MeshBasicMaterial(), 20);
    flock.start();
    const numbers = Array.from({ length: 22 }, (_, i) => flock.add(at(i, 0)));
    flock.finish();
    expect(numbers.slice(18)).toEqual([18, 19, -1, -1]);
    expect(flock.isFull).toBe(true);
    expect((flock.group.children[0] as InstancedMesh).count).toBe(20);
  });
});

describe("the patches of a tile", () => {
  const solid = buildTile(readTile(...tileAt(-1.8, -135.9))).solid!;

  it("have all its triangles, each in its box", () => {
    const { spans, boxes, index, position } = solid;
    expect(spans.length / PATCH.span).toBe(PATCHES ** 2);
    let next = 0;
    for (let i = 0; i < spans.length / PATCH.span; i++) {
      const [start, count] = spans.subarray(i * PATCH.span);
      expect(start).toBe(next);
      next += count;
      const box = boxes.subarray(i * PATCH.box, (i + 1) * PATCH.box);
      let outside = 0;
      for (let k = start; k < start + count; k++)
        for (let axis = 0; axis < 3; axis++) {
          const value = position[index[k] * 4 + axis];
          if (value < box[axis] || value > box[axis + 3]) outside += 1;
        }
      expect(outside).toBe(0);
    }
    expect(next).toBe(index.length);
  });

  it("are much smaller than the tile and share its buffers", () => {
    const whole = solidGeometry(solid);
    const patches = patchGeometries(whole, solid);
    expect(whole.boundingSphere!.radius * UNIT).toBeGreaterThan(TILE_SIZE / 2);
    for (const patch of patches) {
      expect(patch.boundingSphere!.radius).toBeLessThan(whole.boundingSphere!.radius * 0.6);
      expect(patch.getAttribute("position")).toBe(whole.getAttribute("position"));
      expect(patch.index).toBe(whole.index);
    }
  });

  it("have walls and roofs that are seen from where they look", () => {
    const { index, position, normal } = solid;
    let wrong = 0;
    const corner = (i: number): Vector3 => new Vector3().fromArray(position, index[i] * 4);
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [corner(i), corner(i + 1), corner(i + 2)];
      const facing = b.sub(a).cross(c.sub(a));
      if (facing.dot(new Vector3().fromArray(normal, index[i] * 4)) < 0) wrong += 1;
    }
    expect(wrong).toBe(0);
  });
});

describe("the grass", () => {
  it("is only what the camera has in front", () => {
    const camera = eye();
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    const squares = [[0, -20], [0, 20], [-5, -5], [200, -20], [10, -30]]; // prettier-ignore
    const all = new Float32Array(squares.flatMap(([x, z]) => [x, z, 0, 0.1, 0.2, 0]));
    const into = new Float32Array(all.length);
    const seen = inView(all, squares.length, frustum, into);
    expect(Array.from({ length: seen }, (_, i) => [into[i * 6], into[i * 6 + 1]])).toEqual([
      [0, -20],
      [-5, -5],
      [10, -30],
    ]);
  });
});

describe("what moves", () => {
  const sight = new Sight();

  it("is drawn if it is in view", () => {
    sight.aim(eye(), new Vector3(0, 1, 0), false);
    expect(sight.sees(0, 0, -20, 1.9)).toBe(true);
    expect(sight.sees(0, 0, 20, 1.9)).toBe(false);
    expect(sight.sees(80, 0, -20, 1.9)).toBe(false);
  });

  it("is drawn if its shadow is, though it is behind", () => {
    sight.aim(eye(), new Vector3(0, 1, 6).normalize(), false);
    expect(sight.sees(0, 0, 8, 1.9)).toBe(true);
    expect(sight.sees(0, 0, 40, 1.9)).toBe(false);
  });

  it("is always drawn if the river can show it", () => {
    sight.aim(eye(), new Vector3(0, 1, 0), true);
    expect(sight.sees(0, 0, 20, 4.5, true)).toBe(true);
    expect(sight.sees(0, 0, 20, 4.5)).toBe(false);
  });
});

describe("the horizon", () => {
  /** A house of 20 by 10 metres and 8 high, 10 metres to the north. */
  const house = Float32Array.from([
    [-10, -20, -10, -10], [-10, -10, 10, -10], [10, -10, 10, -20], [10, -20, -10, -20],
  ].flatMap((ends) => [...ends, 8])); // prettier-ignore
  const block = (x: number, z: number, top: number, side = 4): Block => ({
    x0: x - side / 2, z0: z - side / 2, x1: x + side / 2, z1: z + side / 2, top,
  }); // prettier-ignore
  const seen = (walls: Float32Array, what: Block, door?: [number, number]): boolean => {
    const horizon = new Horizon();
    horizon.start(0, 1.7, 0);
    horizon.add(walls, 0, 0);
    if (door) horizon.open(...door, 1);
    horizon.finish();
    return !horizon.hides(what);
  };

  it("hides what is behind a house, unless it is higher or sticks out", () => {
    expect(seen(house, block(0, -100, 20))).toBe(false);
    expect(seen(house, block(0, -100, 75))).toBe(true);
    expect(seen(house, block(100, -100, 20))).toBe(true);
    expect(seen(house, block(98, -100, 20, 30))).toBe(true);
    expect(seen(house, block(0, 100, 20))).toBe(true);
  });

  it("hides nothing that is nearer than the walls, nor through a door", () => {
    expect(seen(house, block(0, -8, 1))).toBe(true);
    expect(seen(house, block(0, -100, 20), [0, -10])).toBe(true);
  });

  it("never hides in the old town what a ray can reach", () => {
    const views = [-2, -1, 0, 1].flatMap((col) =>
      [-2, -1, 0, 1].map((row) => ({ col, row, data: buildTile(readTile(col, row)) })),
    );
    const world = {
      tiles: new Map(views.map((view) => [tileKey(view.col, view.row), view])),
      hillAt: () => 0,
    };
    const collision = new Collision(world as unknown as World);
    const blocks = views.flatMap(({ col, row, data }) => {
      const { boxes } = data.solid!;
      return Array.from({ length: boxes.length / PATCH.box }, (_, i): Block => {
        const [x0, , z0, x1, top, z1] = Array.from(boxes.subarray(i * PATCH.box), (v) => v * UNIT);
        const [ox, oz] = [col * TILE_SIZE, row * TILE_SIZE];
        return { x0: x0 + ox, z0: z0 + oz, x1: x1 + ox, z1: z1 + oz, top };
      });
    });
    const RAYS = 16;
    let [hidden, reached] = [0, 0];
    const streets = [[-100, -258], [113, 330], [-250, 40], [180, -380], [420, 150], [-560, -160]]; // prettier-ignore
    for (const [x, z] of streets) {
      const y = collision.terrainAt(x, z) + 2.6;
      const horizon = new Horizon();
      horizon.start(x, y, z);
      for (const { col, row, data } of views) horizon.add(data.walls, col * TILE_SIZE, row * TILE_SIZE);
      horizon.finish();
      // From somewhere else, as far as the horizon allows.
      const from = new Vector3(x + SPARE * 0.7, y, z - SPARE * 0.7);
      for (const what of blocks.filter((one) => horizon.hides(one))) {
        hidden += 1;
        for (let k = 0; k < RAYS; k++) {
          const share = [((k * 7) % RAYS) / (RAYS - 1), ((k * 5) % RAYS) / (RAYS - 1)];
          const to = new Vector3(
            what.x0 + (what.x1 - what.x0) * share[0], what.top, what.z0 + (what.z1 - what.z0) * share[1],
          ).sub(from); // prettier-ignore
          const away = to.length();
          if (!collision.cast(from, to.divideScalar(away), away - 1)) reached += 1;
        }
      }
    }
    expect(hidden).toBeGreaterThan(400);
    expect(reached / hidden / RAYS).toBeLessThan(0.001);
    // It builds sixteen real tiles and throws thousands of rays: the CI needs its time.
  }, 60_000);
});
