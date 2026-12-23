/** The monuments made by hand, each built the first time the player comes near. */
import {
  Group,
  InstancedMesh,
  Mesh,
  Vector3,
  type BufferGeometry,
  type Matrix4,
  type MeshStandardMaterial,
} from "three";

import type { Collision } from "../collision";
import { Kit } from "../kit";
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
  mesh: Mesh;
  x: number;
  z: number;
  reach: number;
}

export class Landmarks {
  readonly group = new Group();
  private readonly jobs: Job[] = [];
  private readonly pieces: Piece[] = [];
  private readonly animations: ((time: number) => void)[] = [];
  private readonly site: Site;
  private doors = 0;

  constructor(
    private readonly world: World,
    collision: Collision,
    material: MeshStandardMaterial,
    shared: SharedUniforms,
    records: readonly LandmarkRecord[],
    bridges: readonly BridgeRecord[],
  ) {
    const show = (mesh: Mesh, x: number, z: number, reach: number): void => {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.pieces.push({ mesh, x, z, reach });
      this.group.add(mesh);
    };
    this.site = {
      collision,
      kit: () => new Kit(),
      place: (geometry: BufferGeometry, x, z, reach = 2000) =>
        show(new Mesh(geometry, material), x, z, reach),
      repeat: (geometry: BufferGeometry, matrices: Matrix4[], x, z, reach = 600) => {
        const mesh = new InstancedMesh(geometry, material, Math.max(matrices.length, 1));
        matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
        mesh.count = matrices.length;
        mesh.frustumCulled = false;
        show(mesh, x, z, reach);
        return mesh;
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
    for (const { mesh, x, z, reach } of this.pieces)
      mesh.visible = Math.hypot(x - focus.x, z - focus.z) < reach + height * 2;
  }

  /** Whether the four tiles around a monument have loaded. */
  private around({ x, z }: Job): boolean {
    return [-110, 110].every((dx) => [-110, 110].every((dz) => this.world.has(x + dx, z + dz)));
  }

  animate(time: number): void {
    for (const update of this.animations) update(time);
  }

  dispose(): void {
    for (const { mesh } of this.pieces) {
      (mesh.geometry as BufferGeometry).dispose();
      if (mesh instanceof InstancedMesh) mesh.dispose();
    }
  }
}
