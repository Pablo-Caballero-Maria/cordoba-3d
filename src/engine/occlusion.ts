/** Leaves out of the picture what the buildings hide (horizon.ts). Hidden things still cast their shadows. */
import type { Object3D, Vector3 } from "three";

import { TILE_SIZE } from "@/lib/world/constants";
import type { Collision } from "./collision";
import { Horizon, SPARE, type Block } from "./horizon";
import { LAYERS } from "./sun";
import { distanceToTile, type World } from "./world";

/** Something that is seen or not as a whole, and the space it takes up. */
export interface Hideable extends Block {
  object: Object3D;
}

/** Metres over the ground from which no building hides much. */
const HIGHEST = 45;

export class Occlusion {
  private readonly horizon = new Horizon();
  private readonly last = { x: Infinity, y: 0, z: 0 };

  constructor(
    private readonly world: World,
    private readonly collision: Collision,
    /** Whoever has things that can be hidden, besides the tiles. */
    private readonly others: readonly { readonly hideables: Iterable<Hideable> }[],
  ) {}

  /** There are new things on the scene. */
  refresh(): void {
    this.last.x = Infinity;
  }

  /** Call before every picture. */
  update(eye: Vector3): void {
    const { last, horizon } = this;
    if (Math.hypot(eye.x - last.x, eye.y - last.y, eye.z - last.z) < SPARE) return;
    Object.assign(last, { x: eye.x, y: eye.y, z: eye.z });
    horizon.start(eye.x, eye.y, eye.z);
    if (eye.y - this.collision.terrainAt(eye.x, eye.z) < HIGHEST) {
      for (const { col, row, data } of this.world.tiles.values())
        if (distanceToTile(eye, col, row) < Horizon.reach)
          horizon.add(data.walls, col * TILE_SIZE, row * TILE_SIZE);
      for (const { x, z, halfWidth, halfDepth } of this.collision.doorways)
        horizon.open(x, z, Math.hypot(halfWidth, halfDepth) + SPARE);
    }
    horizon.finish();
    for (const view of this.world.tiles.values()) this.hide(view.hideables);
    for (const { hideables } of this.others) this.hide(hideables);
  }

  private hide(things: Iterable<Hideable>): void {
    for (const thing of things) thing.object.layers.set(this.horizon.hides(thing) ? LAYERS.hidden : 0);
  }
}
