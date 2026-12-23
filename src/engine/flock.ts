/**
 * Many copies of a piece. They are placed again from scratch every time the player moves on, and sorted by the
 * square of ground they stand on: each square is drawn on its own, so whoever looks (the player, the sun when it
 * casts shadows, the mirror of the river) leaves out the squares it doesn't see. All of them share one buffer.
 */
import {
  DynamicDrawUsage,
  Group,
  InstancedInterleavedBuffer,
  InstancedMesh,
  InterleavedBufferAttribute,
  Sphere,
  Vector3,
  type BufferGeometry,
  type Color,
  type InstancedBufferAttribute,
  type Material,
  type Matrix4,
} from "three";

import type { Hideable } from "./occlusion";

/** The copies of a square: which ones come in a row in `order`, and the box that holds where they stand. */
export interface Square {
  start: number;
  count: number;
  low: Vector3;
  high: Vector3;
  /** How many times bigger than the piece its biggest copy is. */
  scale: number;
}

/** Sorts copies by squares of `side` metres; `places` has their matrices one after another. */
export function squaresOf(
  places: Float32Array,
  count: number,
  side: number,
): { squares: Square[]; order: Uint32Array } {
  const known = new Map<number, number>();
  const mine = new Uint32Array(count);
  const boxes: { count: number; low: Vector3; high: Vector3; scale: number }[] = [];
  const spot = new Vector3();
  for (let i = 0; i < count; i++) {
    const at = i * 16;
    spot.fromArray(places, at + 12);
    const key = Math.floor(spot.x / side) * 65_536 + Math.floor(spot.z / side);
    let square = known.get(key);
    if (square === undefined) {
      square = boxes.push({ count: 0, low: spot.clone(), high: spot.clone(), scale: 0 }) - 1;
      known.set(key, square);
    }
    mine[i] = square;
    const box = boxes[square];
    box.count += 1;
    box.low.min(spot);
    box.high.max(spot);
    for (const axis of [0, 4, 8])
      box.scale = Math.max(
        box.scale,
        Math.hypot(places[at + axis], places[at + axis + 1], places[at + axis + 2]),
      );
  }
  let start = 0;
  const squares = boxes.map((box) => {
    const square = { start, ...box };
    start += box.count;
    return square;
  });
  const next = squares.map((square) => square.start);
  const order = new Uint32Array(count);
  for (let i = 0; i < count; i++) order[next[mine[i]]++] = i;
  return { squares, order };
}

/** Part of a buffer shared by several meshes, from one of its items on. */
class Part extends InterleavedBufferAttribute {
  constructor(whole: InstancedInterleavedBuffer, start: number) {
    super(whole, whole.stride, start * whole.stride);
  }

  /** A mesh tells its buffers that it goes. The renderer has already freed them by then. */
  dispose(): void {
    // Nothing else is kept here.
  }
}

/** The types ask for a buffer of its own, but a mesh is drawn just as well from a part of another. */
const part = (whole: InstancedInterleavedBuffer, start: number): InstancedBufferAttribute =>
  new Part(whole, start) as unknown as InstancedBufferAttribute;

function buffer(room: number, size: number): InstancedInterleavedBuffer {
  const made = new InstancedInterleavedBuffer(new Float32Array(room * size), size);
  made.setUsage(DynamicDrawUsage);
  return made;
}

export interface FlockOptions {
  cast?: boolean;
  receive?: boolean;
  /** What it is made of when its shadow is drawn, if it isn't a plain solid. */
  shadow?: Material;
  /** Metres of the squares it is divided into. Without it, all the copies go together and in order. */
  side?: number;
  /** Which layer it is in, if not in everyone's (LAYERS in sun.ts). */
  layer?: number;
}

export class Flock {
  readonly group = new Group();
  private count = 0;
  private coloured = false;
  /** As they are added. */
  private places = new Float32Array(16 * 16);
  private colours = new Float32Array(16 * 3);
  /** Sorted, and in the graphics card. */
  private matrices = buffer(0, 16);
  private tints = buffer(0, 3);
  private readonly meshes: InstancedMesh[] = [];
  private readonly ball: Sphere;
  private readonly tall: number;
  /** Its squares, for whoever knows what can be seen. */
  readonly hideables: Hideable[] = [];

  constructor(
    private readonly geometry: BufferGeometry,
    private readonly material: Material | Material[],
    private readonly most: number,
    private readonly options: FlockOptions = {},
  ) {
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    this.ball = geometry.boundingSphere!;
    this.tall = geometry.boundingBox!.max.y;
  }

  start(): void {
    this.count = 0;
  }

  get isFull(): boolean {
    return this.count >= this.most;
  }

  /** Returns the number of the copy, or -1 when there is no room for more. */
  add(matrix: Matrix4, colour?: Color): number {
    if (this.isFull) return -1;
    if (this.count * 16 >= this.places.length) {
      const [places, colours] = [this.places, this.colours];
      this.places = new Float32Array(places.length * 2);
      this.places.set(places);
      this.colours = new Float32Array(colours.length * 2);
      this.colours.set(colours);
    }
    matrix.toArray(this.places, this.count * 16);
    if (colour) this.coloured = true;
    const at = this.count * 3;
    this.colours[at] = colour?.r ?? 1;
    this.colours[at + 1] = colour?.g ?? 1;
    this.colours[at + 2] = colour?.b ?? 1;
    return this.count++;
  }

  finish(): void {
    const { count, places, colours, meshes, ball } = this;
    this.makeRoom();
    const { squares, order } = squaresOf(places, count, this.options.side ?? Infinity);
    const [matrices, tints] = [this.matrices.array, this.tints.array];
    order.forEach((from, to) => {
      for (let k = 0; k < 16; k++) matrices[to * 16 + k] = places[from * 16 + k];
      if (this.coloured) for (let k = 0; k < 3; k++) tints[to * 3 + k] = colours[from * 3 + k];
    });
    for (const shared of this.coloured ? [this.matrices, this.tints] : [this.matrices]) {
      shared.clearUpdateRanges();
      shared.addUpdateRange(0, count * shared.stride);
      shared.needsUpdate = true;
    }
    this.hideables.length = 0;
    squares.forEach(({ start, count, low, high, scale }, i) => {
      const mesh = (meshes[i] ??= this.mesh());
      mesh.count = count;
      mesh.instanceMatrix = part(this.matrices, start);
      if (this.coloured) mesh.instanceColor = part(this.tints, start);
      mesh.boundingSphere ??= new Sphere();
      mesh.boundingSphere.center.copy(low).add(high).divideScalar(2);
      const wide = (ball.center.length() + ball.radius) * scale;
      mesh.boundingSphere.radius = low.distanceTo(high) / 2 + wide;
      if (this.options.layer) return;
      // Until someone looks from where the camera is, everything is seen.
      mesh.layers.set(0);
      this.hideables.push({
        object: mesh,
        x0: low.x - wide,
        z0: low.z - wide,
        x1: high.x + wide,
        z1: high.z + wide,
        top: high.y + this.tall * scale,
      });
    });
    meshes.forEach((mesh, i) => (mesh.visible = i < squares.length));
  }

  /** The buffers grow with what they have had to hold. */
  private makeRoom(): void {
    const { count, most } = this;
    if (count <= this.matrices.count) return;
    this.release();
    const room = Math.min(Math.max(count, this.matrices.count * 2, 16), most);
    this.matrices = buffer(room, 16);
    this.tints = buffer(room, 3);
  }

  private mesh(): InstancedMesh {
    const { cast = true, receive = true, shadow, layer = 0 } = this.options;
    const mesh = new InstancedMesh(this.geometry, this.material, 0);
    mesh.layers.set(layer);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    if (shadow) mesh.customDepthMaterial = shadow;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    return mesh;
  }

  /** Takes the buffers out of the graphics card. */
  private release(): void {
    for (const mesh of this.meshes) mesh.dispose();
  }

  dispose(): void {
    this.geometry.dispose();
    this.release();
  }
}
