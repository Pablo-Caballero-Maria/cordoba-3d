/** The aerials, tanks and machines on the roofs around the player (lib/world/rooftops.ts says where). */
import {
  Group,
  Matrix4,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
  type MeshStandardMaterial,
} from "three";

import { TILE_SIZE } from "@/lib/world/constants";
import { KEEPS, Keep, ROOFTOP } from "@/lib/world/rooftops";
import { Flock } from "./flock";
import { antenna } from "./fronts/pieces";
import { Kit, Stuff, type Finish } from "./kit";
import type { Hideable } from "./occlusion";
import { distanceToTile, type World } from "./world";

const GREY: Finish = { colour: "#8d8f8e", stuff: Stuff.Metal };
const WHITE: Finish = { colour: "#d6d4cc" };
const DARK: Finish = { colour: "#2c2e30" };

/** An air conditioner on its feet. */
function cooler(): BufferGeometry {
  const kit = new Kit().box(0, 0.16, 0, 0.92, 0.72, 0.36, WHITE);
  for (const x of [-0.38, 0.38]) kit.box(x, 0, 0, 0.08, 0.16, 0.5, GREY);
  const fan = new SphereGeometry(0.27, 14, 6).scale(1, 1, 0.1);
  return kit.add(fan, DARK, new Matrix4().setPosition(-0.12, 0.52, 0.18)).build();
}

function tank(): BufferGeometry {
  return new Kit()
    .cylinder(0, 0.25, 0, 0.55, 0.5, 1.15, WHITE, 14)
    .cylinder(0, 1.4, 0, 0.2, 0.56, 0.12, WHITE, 14)
    .box(0, 0, 0, 1.1, 0.25, 1.1, { colour: "#b3aa9b" })
    .build();
}

/** A solar water heater, or a photovoltaic panel: glass that leans on a frame. */
function panel(): BufferGeometry {
  const lean = new Matrix4().makeRotationX(0.62).setPosition(0, 0.62, 0);
  const sheet = new Kit().box(0, 0, 0, 1.9, 0.05, 1.2, { colour: "#101b33", stuff: Stuff.Glass }).build();
  const frame = new Kit().box(0, -0.03, 0, 1.96, 0.06, 1.26, GREY).build();
  const kit = new Kit().add(frame, GREY, lean).add(sheet, { colour: "#101b33", stuff: Stuff.Glass }, lean);
  for (const x of [-0.85, 0.85]) {
    kit.bar([x, 0, 0.45], [x, 0.3, 0.45], 0.02, GREY, 4);
    kit.bar([x, 0, -0.45], [x, 0.94, -0.45], 0.02, GREY, 4);
  }
  return kit.build();
}

function chimney(): BufferGeometry {
  const kit = new Kit().box(0, 0, 0, 0.55, 1.35, 0.55, WHITE).box(0, 1.35, 0, 0.68, 0.08, 0.68, WHITE);
  for (const x of [-0.22, 0.22]) for (const z of [-0.22, 0.22]) kit.box(x, 1.43, z, 0.08, 0.22, 0.08, WHITE);
  return kit.box(0, 1.65, 0, 0.72, 0.07, 0.72, { colour: "#a4583a" }).build();
}

function dish(): BufferGeometry {
  const bowl = new SphereGeometry(0.45, 14, 5, 0, Math.PI * 2, 0, 0.9).scale(1, 0.55, 1).rotateX(-2.1);
  return new Kit()
    .cylinder(0, 0, 0, 0.025, 0.03, 0.75, GREY, 6)
    .add(bowl, WHITE, new Matrix4().setPosition(0, 0.62, -0.16))
    .bar([0, 0.72, 0.1], [0, 0.98, 0.42], 0.012, GREY, 4)
    .build();
}

export class Rooftops {
  readonly group = new Group();
  private readonly flocks: Flock[];
  private readonly last = new Vector3(Infinity, 0, 0);
  private stale = true;
  private readonly matrix = new Matrix4();

  constructor(
    private readonly world: World,
    kit: MeshStandardMaterial,
    /** Metres around the player. */
    private readonly reach: number,
  ) {
    const make: Record<number, [make: () => BufferGeometry, most: number]> = {
      [Keep.Aerial]: [antenna, 900],
      [Keep.Cooler]: [cooler, 1800],
      [Keep.Tank]: [tank, 400],
      [Keep.Panel]: [panel, 700],
      [Keep.Chimney]: [chimney, 900],
      [Keep.Dish]: [dish, 500],
    };
    // The rooms above are for 340 metres.
    const room = Math.max((reach / 340) ** 2, 1);
    this.flocks = Array.from({ length: reach > 0 ? KEEPS : 0 }, (_, kind) => {
      const [piece, most] = make[kind];
      return new Flock(piece(), kit, Math.ceil(most * room), { cast: kind !== Keep.Aerial, side: 120 });
    });
    for (const { group } of this.flocks) this.group.add(group);
  }

  get hideables(): Hideable[] {
    return this.flocks.flatMap((flock) => flock.hideables);
  }

  refresh(): void {
    this.stale = true;
  }

  /** Call a few times per second. */
  update(focus: Vector3): void {
    if (!this.flocks.length || (!this.stale && this.last.distanceToSquared(focus) < 24 ** 2)) return;
    this.stale = false;
    this.last.copy(focus);
    for (const flock of this.flocks) flock.start();
    for (const { col, row, data } of this.world.tiles.values()) {
      if (distanceToTile(focus, col, row) > this.reach) continue;
      const things = data.rooftops;
      for (let i = 0; i < things.length; i += ROOFTOP) {
        const [x, z] = [things[i] + col * TILE_SIZE, things[i + 1] + row * TILE_SIZE];
        if ((x - focus.x) ** 2 + (z - focus.z) ** 2 > this.reach ** 2) continue;
        this.matrix.makeRotationY(things[i + 3]).setPosition(x, things[i + 2], z);
        this.flocks[things[i + 4]].add(this.matrix);
      }
    }
    for (const flock of this.flocks) flock.finish();
  }

  dispose(): void {
    for (const flock of this.flocks) flock.dispose();
  }
}
