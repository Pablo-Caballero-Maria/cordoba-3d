/** Lamps, benches, bins, traffic lights and parked cars around the player. */
import {
  Color,
  ConeGeometry,
  Group,
  Matrix4,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type MeshStandardMaterial,
} from "three";

import { TILE_SIZE } from "@/lib/world/constants";
import { hash } from "@/lib/world/geometry";
import { Prop } from "@/lib/world/styles";
import type { Transit } from "@/lib/game/transit";
import type { Collision } from "./collision";
import { FAR_VEHICLE, PAINTS, VEHICLES } from "./actors/vehicles";
import { Flock } from "./flock";
import { IRON, Kit, LAMP, MARBLE, STONE, Stuff, type Finish } from "./kit";
import type { Hideable } from "./occlusion";
import { distanceToTile, type World } from "./world";

const WOOD: Finish = { colour: "#7a5636" };
const GREY: Finish = { colour: "#8d9193", stuff: Stuff.Metal };
const WICKER: Finish = { colour: "#8c6f4e" };
const WATER: Finish = { colour: "#4f8fa3", stuff: Stuff.Glass };

/** Mostly the colour of raw cloth. */
const PARASOLS = ["#e9e2d0", "#efe9da", "#e4dbc4", "#f2eee4", "#8e2f2a", "#e9e2d0", "#2f5a45"];

/** The council's containers: packaging, paper, glass, organic and the rest. */
const BINS = ["#5f6b62", "#e0b92c", "#2f69ad", "#3f8a4a", "#8a5a34"];

function lamp(): BufferGeometry {
  return new Kit()
    .cylinder(0, 0, 0, 0.055, 0.09, 7.6, GREY, 7)
    .bar([0, 7.5, 0], [0, 7.75, 1.5], 0.04, GREY)
    .box(0, 7.68, 1.6, 0.24, 0.07, 0.62, GREY)
    .box(0, 7.65, 1.6, 0.2, 0.03, 0.52, LAMP)
    .build();
}

/** The lanterns of the old town, on an iron post. */
function lantern(): BufferGeometry {
  return new Kit()
    .lathe(
      0,
      0,
      0,
      [
        [0.16, 0],
        [0.16, 0.18],
        [0.07, 0.4],
        [0.05, 1.2],
        [0.045, 2.7],
        [0.1, 2.82],
      ],
      IRON,
      8,
    )
    .cylinder(0, 2.82, 0, 0.2, 0.12, 0.44, LAMP, 6)
    .cylinder(0, 3.26, 0, 0.04, 0.25, 0.2, IRON, 6)
    .sphere(0, 3.5, 0, 0.05, IRON, 1, 6)
    .build();
}

function bench(): BufferGeometry {
  const kit = new Kit();
  for (const x of [-0.75, 0.75])
    kit.box(x, 0, 0, 0.07, 0.42, 0.44, IRON).box(x, 0.4, -0.22, 0.06, 0.46, 0.05, IRON);
  for (const z of [-0.15, 0, 0.15]) kit.box(0, 0.42, z, 1.8, 0.045, 0.12, WOOD);
  for (const y of [0.58, 0.74]) kit.box(0, y, -0.24, 1.8, 0.11, 0.04, WOOD);
  return kit.build();
}

function signal(): BufferGeometry {
  const kit = new Kit()
    .cylinder(0, 0, 0, 0.055, 0.065, 3.1, IRON, 7)
    .box(0, 2.35, 0.13, 0.3, 0.92, 0.2, IRON);
  ["#d8261c", "#e79a1c", "#25b04c"].forEach((colour, i) =>
    kit.sphere(0, 3.1 - i * 0.29, 0.22, 0.1, { colour, stuff: i === 2 ? Stuff.Lamp : Stuff.Plain }, 1, 8),
  );
  return kit.build();
}

const body: Finish = { colour: "#ffffff" };

function bin(): BufferGeometry {
  return new Kit()
    .cylinder(0, 0.25, 0, 0.2, 0.17, 0.6, body, 10)
    .cylinder(0, 0, 0, 0.03, 0.03, 0.9, IRON, 5)
    .build();
}

function container(): BufferGeometry {
  return new Kit()
    .box(0, 0.12, 0, 1.75, 1.18, 1.1, body)
    .box(0, 1.3, 0, 1.8, 0.16, 1.16, body)
    .box(0, 1.46, -0.1, 1.3, 0.1, 0.8, { colour: "#3a3d3c" })
    .build();
}

function fountain(): BufferGeometry {
  const ring: [number, number][] = [
    [1.7, 0],
    [1.7, 0.55],
    [1.5, 0.55],
    [1.5, 0.12],
  ];
  return new Kit()
    .lathe(0, 0, 0, ring, STONE, 24)
    .cylinder(0, 0.1, 0, 1.52, 1.52, 0.32, WATER, 24)
    .lathe(
      0,
      0.1,
      0,
      [
        [0.3, 0],
        [0.16, 0.4],
        [0.13, 1],
        [0.6, 1.25],
        [0.62, 1.32],
        [0.1, 1.3],
        [0.08, 1.6],
        [0, 1.66],
      ],
      MARBLE,
      16,
    )
    .build();
}

function bollard(): BufferGeometry {
  return new Kit()
    .lathe(
      0,
      0,
      0,
      [
        [0.09, 0],
        [0.075, 0.7],
        [0.1, 0.74],
        [0.08, 0.84],
        [0, 0.88],
      ],
      IRON,
      8,
    )
    .build();
}

function rack(): BufferGeometry {
  const kit = new Kit();
  for (const x of [-0.8, 0, 0.8]) {
    kit.bar([x, 0, -0.35], [x, 0.8, -0.35], 0.025, GREY).bar([x, 0, 0.35], [x, 0.8, 0.35], 0.025, GREY);
    kit.bar([x, 0.8, -0.36], [x, 0.8, 0.36], 0.025, GREY);
  }
  return kit.build();
}

function tap(): BufferGeometry {
  return new Kit().box(0, 0, 0, 0.36, 0.95, 0.36, STONE).box(0, 0.7, 0.24, 0.3, 0.1, 0.26, IRON).build();
}

function stop(): BufferGeometry {
  return new Kit()
    .cylinder(0, 0, 0, 0.04, 0.04, 2.7, GREY, 6)
    .box(0, 2.1, 0.02, 0.5, 0.62, 0.05, { colour: "#1f7a4d" })
    .box(0, 2.3, 0.05, 0.38, 0.2, 0.02, { colour: "#f4f1e8" })
    .build();
}

/** A bar's table with its four chairs, as the breweries give them away. */
function table(): Kit {
  const kit = new Kit();
  kit.cylinder(0, 0, 0, 0.03, 0.03, 0.72, GREY, 6).cylinder(0, 0, 0, 0.2, 0.24, 0.03, GREY, 10);
  kit.box(0, 0.72, 0, 0.72, 0.03, 0.72, { colour: "#b9bdbe", stuff: Stuff.Metal });
  for (let side = 0; side < 4; side++) {
    const turn = (side * Math.PI) / 2 + 0.12;
    const at = (x: number, z: number): [number, number] => [
      Math.cos(turn) * x + Math.sin(turn) * z,
      -Math.sin(turn) * x + Math.cos(turn) * z,
    ];
    const [sx, sz] = at(0, 0.72);
    kit.box(sx, 0.43, sz, 0.42, 0.035, 0.42, WICKER, turn);
    const [bx, bz] = at(0, 0.93);
    kit.box(bx, 0.5, bz, 0.42, 0.36, 0.03, WICKER, turn);
    for (const [x, z, tall] of [
      [-0.19, 0.53, 0.43],
      [0.19, 0.53, 0.43],
      [-0.19, 0.93, 0.86],
      [0.19, 0.93, 0.86],
    ]) {
      const [lx, lz] = at(x, z);
      kit.cylinder(lx, 0, lz, 0.013, 0.013, tall, GREY, 5);
    }
  }
  return kit;
}

/** The same under a square parasol, whose cloth takes the colour of each one. */
function parasol(): BufferGeometry {
  const cloth = new ConeGeometry(1.75, 0.5, 4, 1, true).rotateY(Math.PI / 4);
  const under = new ConeGeometry(1.74, 0.49, 4, 1, true).rotateY(Math.PI / 4).scale(-1, 1, 1);
  const kit = table()
    .cylinder(0, 0, 0, 0.026, 0.026, 2.62, { colour: "#d8d4c8", stuff: Stuff.Metal }, 7)
    .add(cloth, body, new Matrix4().setPosition(0, 2.4, 0))
    .add(under, body, new Matrix4().setPosition(0, 2.39, 0));
  for (let side = 0; side < 4; side++) {
    const turn = (side * Math.PI) / 2;
    kit.box(Math.sin(turn) * 1.235, 2.02, Math.cos(turn) * 1.235, 2.47, 0.14, 0.012, body, turn);
  }
  return kit.build();
}

/** The shapes of the cars, and those they have from afar. */
const CARS = 100;
const FAR_CARS = 110;
/** Things are placed again when the player has walked this much. */
const STEP = 18;

export class Props {
  readonly group = new Group();
  private readonly flocks = new Map<number, { flock: Flock; reach: number }>();
  private readonly last = new Vector3(Infinity, 0, 0);
  private stale = true;
  private readonly colour = new Color();

  constructor(
    private readonly world: World,
    private readonly collision: Collision,
    kit: MeshStandardMaterial,
    paint: MeshStandardMaterial,
    /** Bus stops are not in the tiles: they come with the timetable. */
    private readonly stops: Transit["stops"],
    /** Share of the usual distances at which things are seen. */
    share: number,
  ) {
    const add = (kind: number, shape: BufferGeometry, size: number, reach: number, material = kit): void => {
      const flock = new Flock(shape, material, size, { side: Math.max(reach / 3, 50) });
      this.group.add(flock.group);
      this.flocks.set(kind, { flock, reach: reach * share });
    };
    add(Prop.Lamp, lamp(), 1400, 420);
    add(Prop.Lantern, lantern(), 1200, 300);
    add(Prop.Bench, bench(), 500, 170);
    add(Prop.Signal, signal(), 200, 220);
    add(Prop.Bin, bin(), 500, 150);
    add(Prop.Container, container(), 300, 260);
    add(Prop.BusStop, stop(), 120, 260);
    add(Prop.Fountain, fountain(), 60, 400);
    add(Prop.Bollard, bollard(), 900, 110);
    add(Prop.BikeRack, rack(), 100, 150);
    add(Prop.DrinkingWater, tap(), 60, 170);
    add(Prop.Table, table().build(), 500, 140);
    add(Prop.Parasol, parasol(), 400, 260);
    for (let shape = 0; shape < 3; shape++) {
      add(CARS + shape, VEHICLES[shape].geometry, 240, 480, paint);
      add(FAR_CARS + shape, VEHICLES[shape].far, 1500, 480, paint);
    }
  }

  get hideables(): Hideable[] {
    return [...this.flocks.values()].flatMap(({ flock }) => flock.hideables);
  }

  refresh(): void {
    this.stale = true;
  }

  update(focus: Vector3): void {
    if (!this.stale && this.last.distanceToSquared(focus) < STEP ** 2) return;
    this.stale = false;
    this.last.copy(focus);
    for (const { flock } of this.flocks.values()) flock.start();
    for (const view of this.world.tiles.values()) {
      if (distanceToTile(focus, view.col, view.row) > 480) continue;
      const { spots, kinds } = view.data.props;
      const [ox, oz] = [view.col * TILE_SIZE, view.row * TILE_SIZE];
      for (let i = 0; i < kinds.length / 3; i++) {
        const kind = kinds[i * 3];
        if (kind === Prop.Crossing) continue;
        const variant = kinds[i * 3 + 2];
        // Mostly small cars, some tall ones and a few vans.
        const luck = hash(variant * 3.7 + i);
        const [x, z] = [spots[i * 4] + ox, spots[i * 4 + 2] + oz];
        const far = Math.hypot(x - focus.x, z - focus.z, focus.y - spots[i * 4 + 1]) > FAR_VEHICLE + STEP;
        const body = (far ? FAR_CARS : CARS) + (luck < 0.58 ? 0 : luck < 0.9 ? 1 : 2);
        this.put(kind === Prop.Car ? body : kind, x, spots[i * 4 + 1], z, spots[i * 4 + 3], focus, variant);
      }
    }
    for (const [, x, z] of this.stops) {
      if (Math.hypot(x - focus.x, z - focus.z) < 260)
        this.put(Prop.BusStop, x, this.collision.terrainAt(x, z), z, 0, focus, 0);
    }
    for (const { flock } of this.flocks.values()) flock.finish();
  }

  private put(
    kind: number,
    x: number,
    y: number,
    z: number,
    angle: number,
    focus: Vector3,
    variant: number,
  ): void {
    const pool = this.flocks.get(kind);
    if (!pool || Math.hypot(x - focus.x, z - focus.z) > pool.reach) return;
    MATRIX.compose(SPOT.set(x, y, z), TURN.setFromAxisAngle(UP, angle), ONE);
    if (kind >= CARS) this.colour.set(PAINTS[Math.floor(hash(variant * 1.9 + 5) * PAINTS.length)]);
    else if (kind === Prop.Container || kind === Prop.Bin) this.colour.set(BINS[variant] ?? BINS[0]);
    else if (kind === Prop.Parasol) this.colour.set(PARASOLS[variant % PARASOLS.length]);
    else this.colour.set("#ffffff");
    pool.flock.add(MATRIX, this.colour);
  }

  dispose(): void {
    for (const { flock } of this.flocks.values()) flock.dispose();
  }
}

const MATRIX = new Matrix4();
const SPOT = new Vector3();
const TURN = new Quaternion();
const UP = new Vector3(0, 1, 0);
const ONE = new Vector3(1, 1, 1);
