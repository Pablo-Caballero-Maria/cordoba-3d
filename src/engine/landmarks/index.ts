/** The monuments made by hand, each built the first time the player comes near. */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  type MeshStandardMaterial,
  type Object3D,
  type Vector3,
} from "three";

import type { Figure } from "@/lib/sculpt/figures";
import type { WorldClient } from "@/worker/client";
import type { Collision } from "../collision";
import { Flock } from "../flock";
import { Kit, Stuff, type Finish } from "../kit";
import type { World } from "../world";
import { buildDecks, buildRoman, buildSlab } from "./bridges";
import { CHURCHES, buildChurch } from "./churches";
import { buildAlcazar, buildAlmodovar } from "./fortress";
import { DOORS, type SharedUniforms } from "../materials/shared";
import { buildGates, buildHall, buildTower, buildWalls } from "./mezquita";
import {
  buildAlbolafia,
  buildCalahorra,
  buildCorredera,
  buildGranCapitan,
  buildLanterns,
  buildMalmuerta,
  buildMinaret,
  buildPuertaPuente,
  buildStatue,
  buildTemple,
  buildTriumph,
  crownTower,
} from "./monuments";
import { pairs, type BridgeRecord, type LandmarkRecord, type Site } from "./site";

interface Job {
  x: number;
  z: number;
  /** It asks where the walls are: its tiles must have loaded. */
  needsWorld: boolean;
  build: () => void;
}

interface Piece {
  object: Object3D;
  x: number;
  z: number;
  reach: number;
}

export class Landmarks {
  readonly group = new Group();
  private readonly jobs: Job[] = [];
  private readonly pieces: Piece[] = [];
  private readonly geometries: BufferGeometry[] = [];
  private readonly flocks: Flock[] = [];
  private readonly animations: ((time: number) => void)[] = [];
  private readonly site: Site;
  private readonly casts = new Map<string, Promise<BufferGeometry>>();
  private doors = 0;
  private gone = false;

  constructor(
    private readonly world: World,
    collision: Collision,
    material: MeshStandardMaterial,
    shared: SharedUniforms,
    records: readonly LandmarkRecord[],
    bridges: readonly BridgeRecord[],
    private readonly client: WorldClient,
  ) {
    const show = (object: Object3D, x: number, z: number, reach: number): void => {
      this.pieces.push({ object, x, z, reach });
      this.group.add(object);
    };
    const place = (geometry: BufferGeometry, x: number, z: number, reach = 2000): Mesh => {
      const mesh = new Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      this.geometries.push(geometry);
      show(mesh, x, z, reach);
      return mesh;
    };
    this.site = {
      collision,
      kit: () => new Kit(),
      place,
      repeat: (geometry, matrices, x, z, reach = 600) => {
        const flock = new Flock(geometry, material, matrices.length, { side: 32 });
        for (const matrix of matrices) flock.add(matrix);
        flock.finish();
        this.flocks.push(flock);
        show(flock.group, x, z, reach);
      },
      stand: (name, finish, { x, y, z, size, turn, reach = 400 }) => {
        this.cast(name, finish)
          .then((geometry) => {
            if (this.gone) return;
            const mesh = place(geometry, x, z, reach);
            mesh.position.set(x, y, z);
            mesh.rotation.y = turn;
            mesh.scale.setScalar(size);
          })
          .catch((error: unknown) => console.warn("No statue", error));
      },
      open: (opening) => {
        const { x, z, angle, halfWidth, halfDepth, bottom, spring } = opening;
        if (this.doors >= DOORS)
          throw new Error("There is no room for more doors: see DOORS in materials/shared.ts");
        shared.uDoors.value[this.doors].set(x, z, Math.cos(angle), Math.sin(angle));
        shared.uDoorSizes.value[this.doors].set(halfWidth, halfDepth, bottom, spring);
        this.doors += 1;
        collision.addOpening(opening);
      },
      animate: (update) => this.animations.push(update),
    };
    this.plan(records, bridges);
  }

  private plan(records: readonly LandmarkRecord[], bridges: readonly BridgeRecord[]): void {
    const { site, jobs } = this;
    const add = (id: string, build: (spot: LandmarkRecord) => void, needsWorld = false): void => {
      const spot = records.find((record) => record.id === id);
      if (spot) jobs.push({ x: spot.x, z: spot.z, needsWorld, build: () => build(spot) });
    };
    add("mezquita", (spot) => buildWalls(site, pairs(spot.outline)), true);
    add("mezquita", () => buildHall(site), true);
    add("mezquita", () => buildGates(site), true);
    add("campanario", (spot) => buildTower(site, spot.x, spot.z, spot.ground));
    add("calahorra", (spot) => buildCalahorra(site, spot));
    add("malmuerta", (spot) => buildMalmuerta(site, spot));
    add("puerta-puente", (spot) => buildPuertaPuente(site, spot));
    add("albolafia", (spot) => buildAlbolafia(site, spot));
    add("triunfo-puente", (spot) => buildTriumph(site, spot, 27, true));
    add("triunfo-compania", (spot) => buildTriumph(site, spot, 13, false));
    add("gran-capitan", (spot) => buildGranCapitan(site, spot));
    for (const spot of records.filter((record) => record.id === "statue"))
      jobs.push({ x: spot.x, z: spot.z, needsWorld: false, build: () => buildStatue(site, spot) });
    add("cristo-faroles", (spot) => buildLanterns(site, spot));
    add("templo-romano", (spot) => buildTemple(site, spot));
    add("corredera", (spot) => buildCorredera(site, spot));
    add("alminar-san-juan", (spot) => buildMinaret(site, spot));
    add("torre-leones", (spot) => crownTower(site, spot), true);
    add("torre-belen", (spot) => crownTower(site, spot), true);
    add("alcazar", (spot) => buildAlcazar(site, spot), true);
    add("puerta-almodovar", (spot) => buildAlmodovar(site, spot));
    for (const id of Object.keys(CHURCHES)) add(id, (spot) => buildChurch(site, spot));
    for (const bridge of bridges) {
      if (!bridge.outline) continue;
      const [x, z] = [bridge.axis[0], bridge.axis[1]];
      jobs.push({
        x,
        z,
        needsWorld: false,
        build: () => (bridge.kind === "roman" ? buildRoman : buildSlab)(site, bridge),
      });
    }
    const roman = bridges.find((bridge) => bridge.kind === "roman");
    const strips = bridges.filter(
      (bridge) => !bridge.outline && !(bridge.kind === "lane" && bridge.name === roman?.name),
    );
    jobs.push({ x: 0, z: 0, needsWorld: false, build: () => buildDecks(site, strips) });
  }

  /** A figure in a material: all the statues that share both share the shape. */
  private cast(name: Figure, finish: Finish): Promise<BufferGeometry> {
    const key = `${name} ${finish.colour}`;
    let made = this.casts.get(key);
    if (!made) {
      made = this.client.sculpt(name).then(({ position, normal, index }) => {
        const { r, g, b } = new Color(finish.colour);
        const paint = new Float32Array((position.length / 3) * 4);
        for (let i = 0; i < paint.length; i += 4) paint.set([r, g, b, finish.stuff ?? Stuff.Plain], i);
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new BufferAttribute(position, 3));
        geometry.setAttribute("normal", new BufferAttribute(normal, 3));
        geometry.setAttribute("paint", new BufferAttribute(paint, 4));
        return geometry.setIndex(new BufferAttribute(index, 1));
      });
      this.casts.set(key, made);
    }
    return made;
  }

  /** Builds one pending monument at most, the nearest, and hides what is out of sight. */
  update(focus: Vector3, height: number): void {
    const ready = this.jobs
      .filter(
        (job) => !job.needsWorld || (Math.hypot(job.x - focus.x, job.z - focus.z) < 900 && this.around(job)),
      )
      .sort((a, b) => Math.hypot(a.x - focus.x, a.z - focus.z) - Math.hypot(b.x - focus.x, b.z - focus.z));
    const next = ready[0];
    if (next) {
      this.jobs.splice(this.jobs.indexOf(next), 1);
      next.build();
    }
    for (const { object, x, z, reach } of this.pieces)
      object.visible = Math.hypot(x - focus.x, z - focus.z) < reach + height * 2;
  }

  /** Whether the four tiles around a monument have loaded. */
  private around({ x, z }: Job): boolean {
    return [-110, 110].every((dx) => [-110, 110].every((dz) => this.world.has(x + dx, z + dz)));
  }

  animate(time: number): void {
    for (const update of this.animations) update(time);
  }

  dispose(): void {
    this.gone = true;
    for (const geometry of this.geometries) geometry.dispose();
    for (const flock of this.flocks) flock.dispose();
  }
}
