/** Cars, people and buses around the player. They follow the real streets; the buses, the real timetable. */
import { Color, Group, InstancedMesh, Matrix4, Quaternion, Vector3, type MeshStandardMaterial } from "three";

import { clamp, hash, lerp, turnTowards } from "@/lib/world/geometry";
import type { Network } from "@/lib/world/network";
import { Way } from "@/lib/world/styles";
import type { Bus } from "@/lib/game/transit";
import type { Collision } from "../collision";
import type { Sight } from "../sight";
import { poseAt } from "@/lib/world/people";
import { Crowd, type Cast } from "./people";
import { BUS, FAR_VEHICLE, PAINTS, VEHICLES, createFleet } from "./vehicles";

interface Walker {
  edge: number;
  forward: boolean;
  along: number;
  side: number;
  pace: number;
  phase: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  size: number;
  alive: boolean;
}

interface Driver extends Walker {
  shape: number;
  colour: string;
  speed: number;
  pitch: number;
}

/** How likely each kind of street is to have people walking along it. */
const WALKERS: Partial<Record<number, number>> = {
  [Way.Pedestrian]: 1,
  [Way.Living]: 0.7,
  [Way.Footway]: 0.45,
  [Way.Residential]: 0.4,
  [Way.Steps]: 0.4,
  [Way.Tertiary]: 0.3,
  [Way.Secondary]: 0.25,
  [Way.Primary]: 0.2,
};

/** Metres per second on each kind of street. */
const SPEEDS: Record<number, number> = {
  [Way.Motorway]: 24,
  [Way.Primary]: 13,
  [Way.Secondary]: 12,
  [Way.Tertiary]: 10,
  [Way.Residential]: 7,
  [Way.Living]: 4,
};

/** Metres of the biggest side of a person, a car and a bus. */
const [PERSON, CAR, COACH] = [1.95, 4.6, 12.2];

const UP = new Vector3(0, 1, 0);
const EAST = new Vector3(1, 0, 0);

abstract class Movers<T extends Walker> {
  protected readonly items: T[] = [];
  /** False when the player has just appeared here: then anyone can be anywhere, also in front of their eyes. */
  private settled = false;
  private readonly last = new Vector3(1e9, 0, 0);

  constructor(
    protected readonly network: Network,
    protected readonly collision: Collision,
    readonly reach: number,
    size: number,
  ) {
    for (let i = 0; i < size; i++) this.items.push(this.create(i));
  }

  protected abstract create(i: number): T;
  protected abstract weight(way: number): number;
  protected abstract settle(item: T, width: number, oneway: boolean): void;

  /** Call it at the start of every frame. */
  protected notice(focus: Vector3): void {
    this.settled = this.last.distanceTo(focus) < 40;
    this.last.copy(focus);
    if (!this.settled) for (const item of this.items) item.alive = false;
  }

  /** Puts someone on a street around the player; far from their eyes unless the player has just arrived. */
  protected spawn(item: T, focus: Vector3): void {
    const edges = this.network.around(focus.x, focus.z, this.reach);
    for (let attempt = 0; attempt < 6 && edges.length; attempt++) {
      const edge = edges[Math.floor(Math.random() * edges.length)];
      const { way, width, oneway, length } = this.network.edges[edge];
      if (Math.random() > this.weight(way) * Math.min(length / 60, 1)) continue;
      item.edge = edge;
      item.forward = oneway || Math.random() < 0.5;
      item.along = Math.random() * length;
      this.settle(item, width, oneway);
      const spot = this.network.spot(edge, item.forward, item.along, item.side);
      const gap = Math.hypot(spot.x - focus.x, spot.z - focus.z);
      if (gap > this.reach || (this.settled && gap < this.reach * 0.55)) continue;
      Object.assign(item, spot);
      item.y = this.collision.floorAt(spot.x, spot.z, this.collision.terrainAt(spot.x, spot.z) + 9);
      item.alive = true;
      return;
    }
    item.alive = false;
  }

  /** Moves someone along; when the street ends, they take another. */
  protected advance(item: T, distance: number, dt: number): void {
    item.along += distance;
    const { length } = this.network.edges[item.edge];
    if (item.along >= length) {
      const exit = this.network.next(item.edge, item.forward, Math.random());
      if (!exit) {
        item.alive = false;
        return;
      }
      item.along = Math.min(item.along - length, 2);
      item.edge = exit.edge;
      item.forward = exit.forward;
      const { width, oneway } = this.network.edges[exit.edge];
      this.settle(item, width, oneway);
    }
    const spot = this.network.spot(item.edge, item.forward, item.along, item.side);
    // They cut the corners instead of turning on the spot.
    const grip = 1 - Math.exp(-dt * 5);
    item.x = lerp(item.x, spot.x, grip);
    item.z = lerp(item.z, spot.z, grip);
    item.heading = turnTowards(item.heading, spot.heading, 1 - Math.exp(-dt * 5));
  }
}

export class Traffic extends Movers<Driver> {
  readonly group = new Group();
  private readonly fleets: InstancedMesh[];
  private readonly matrix = new Matrix4();
  private readonly turn = new Quaternion();
  private readonly tilt = new Quaternion();
  private readonly one = new Vector3(1, 1, 1);
  private readonly spot = new Vector3();

  constructor(
    network: Network,
    collision: Collision,
    paint: MeshStandardMaterial,
    size: number,
    private readonly sight: Sight,
  ) {
    super(network, collision, 420, size);
    // The three shapes from near, and then the same three from afar.
    this.fleets = [false, true].flatMap((far) =>
      [0, 1, 2].map((shape) => createFleet(VEHICLES[shape], size, paint, far)),
    );
    this.group.add(...this.fleets);
  }

  protected create(i: number): Driver {
    const luck = hash(i * 7.7);
    return {
      edge: 0, forward: true, along: 0, side: 0, pace: 0.8 + hash(i) * 0.4, phase: 0, x: 0, y: 0, z: 0, heading: 0,
      size: 1, alive: false, shape: luck < 0.6 ? 0 : luck < 0.88 ? 1 : 2, speed: 5, pitch: 0,
      colour: PAINTS[Math.floor(hash(i * 3.1) * PAINTS.length)],
    }; // prettier-ignore
  }

  protected weight(way: number): number {
    return way === Way.Primary || way === Way.Motorway
      ? 1
      : way === Way.Secondary
        ? 0.9
        : way === Way.Tertiary
          ? 0.6
          : way === Way.Residential
            ? 0.22
            : 0.03;
  }

  protected settle(driver: Driver, width: number, oneway: boolean): void {
    const lanes = Math.max(1, Math.floor(width / 3.1));
    if (oneway)
      driver.side = lanes > 1 ? (Math.floor(Math.random() * lanes) + 0.5) * (width / lanes) - width / 2 : 0;
    else driver.side = Math.max(width / 4, Math.min(1.4, width / 2 - 1));
  }

  update(focus: Vector3, dt: number, share: number): void {
    this.notice(focus);
    const counts = this.fleets.map(() => 0);
    const active = Math.round(this.items.length * share);
    this.items.forEach((driver, i) => {
      if (i >= active) return;
      if (!driver.alive || Math.hypot(driver.x - focus.x, driver.z - focus.z) > this.reach * 1.15) {
        this.spawn(driver, focus);
        if (!driver.alive) return;
      }
      const limit = (SPEEDS[this.network.edges[driver.edge].way] ?? 6) * driver.pace;
      const free = this.room(driver, i, active, focus);
      const goal = clamp((free - 6.5) * 0.9, 0, limit);
      driver.speed =
        goal < driver.speed ? Math.max(goal, driver.speed - 9 * dt) : Math.min(goal, driver.speed + 2.6 * dt);
      this.advance(driver, driver.speed * dt, dt);
      const [sin, cos] = [Math.sin(driver.heading), Math.cos(driver.heading)];
      const front = this.collision.floorAt(driver.x + sin * 1.3, driver.z + cos * 1.3, driver.y + 0.6);
      const back = this.collision.floorAt(driver.x - sin * 1.3, driver.z - cos * 1.3, driver.y + 0.6);
      driver.y = lerp(driver.y, (front + back) / 2, 1 - Math.exp(-dt * 12));
      driver.pitch = lerp(driver.pitch, clamp((back - front) / 2.6, -0.4, 0.4), 1 - Math.exp(-dt * 8));
      if (!this.sight.sees(driver.x, driver.y, driver.z, CAR, true)) return;
      this.turn.setFromAxisAngle(UP, driver.heading).multiply(this.tilt.setFromAxisAngle(EAST, driver.pitch));
      this.matrix.compose(this.spot.set(driver.x, driver.y, driver.z), this.turn, this.one);
      const far = this.spot.distanceToSquared(focus) > FAR_VEHICLE ** 2;
      const shape = driver.shape + (far ? 3 : 0);
      this.fleets[shape].setMatrixAt(counts[shape], this.matrix);
      this.fleets[shape].setColorAt(counts[shape], PAINT.set(driver.colour));
      counts[shape] += 1;
    });
    this.fleets.forEach((fleet, shape) => {
      fleet.count = counts[shape];
      fleet.visible = fleet.count > 0;
      fleet.instanceMatrix.needsUpdate = true;
      if (fleet.instanceColor) fleet.instanceColor.needsUpdate = true;
    });
  }

  /** Metres until whatever is in front: another car or the player. */
  private room(driver: Driver, index: number, active: number, focus: Vector3): number {
    const [sin, cos] = [Math.sin(driver.heading), Math.cos(driver.heading)];
    let free = 60;
    const check = (x: number, z: number, wide: number): void => {
      const [dx, dz] = [x - driver.x, z - driver.z];
      const ahead = dx * sin + dz * cos;
      if (ahead > 0.5 && ahead < free && Math.abs(dx * cos - dz * sin) < wide) free = ahead;
    };
    for (let k = 0; k < active; k++) {
      const other = this.items[k];
      if (k !== index && other.alive && Math.cos(other.heading - driver.heading) > -0.3)
        check(other.x, other.z, 1.5);
    }
    if (Math.abs(focus.y - driver.y) < 3) check(focus.x, focus.z, 1.7);
    return free;
  }

  dispose(): void {
    for (const fleet of this.fleets) fleet.dispose();
  }
}

const PAINT = new Color();

interface Passer extends Walker {
  who: number;
  /** Who stops to talk has someone in front. */
  talking: boolean;
}

/** One out of every so many is stopped, talking to the next one. */
const TALKERS = 9;

export class Passers extends Movers<Passer> {
  readonly crowd: Crowd;

  constructor(
    network: Network,
    collision: Collision,
    private readonly cast: Cast,
    size: number,
    near: number,
    private readonly sight: Sight,
  ) {
    super(network, collision, 130, size);
    this.crowd = new Crowd(cast, Math.ceil(size / 16) + 8, near);
  }

  protected create(i: number): Passer {
    return {
      edge: 0, forward: true, along: 0, side: 0, pace: 0.95 + hash(i) * 0.6, phase: hash(i * 5) * 9, x: 0, y: 0, z: 0,
      heading: 0, size: 0.95 + hash(i * 2.3) * 0.09, alive: false, who: Math.floor(hash(i * 9.1 + 3) * 16),
      talking: i % TALKERS < 2,
    }; // prettier-ignore
  }

  protected weight(way: number): number {
    return WALKERS[way] ?? 0.05;
  }

  protected settle(walker: Passer, width: number): void {
    // On a street with cars, along the walls; on a pedestrian one, anywhere.
    const way = this.network.edges[walker.edge].way;
    const edge = Math.max(width / 2 - 0.45, 0.2);
    const luck = Math.random() * 2 - 1;
    if (way >= Way.Primary && way <= Way.Residential) walker.side = Math.sign(luck) * (width / 2 + 0.7);
    // Who stops does it out of the way.
    else walker.side = walker.talking ? Math.sign(luck) * edge * 0.8 : luck * edge;
  }

  /** Nobody walks through the `eye` of the camera. */
  update(focus: Vector3, dt: number, share: number, eye: Vector3): void {
    if (!this.cast.people.length) return;
    this.notice(focus);
    const active = Math.round(this.items.length * share);
    this.items.forEach((walker, i) => {
      if (i >= active) return;
      const { moves } = this.cast.people[walker.who];
      const second = walker.talking && i % TALKERS === 1;
      if (!walker.alive || Math.hypot(walker.x - focus.x, walker.z - focus.z) > this.reach * 1.15) {
        const first = this.items[i - 1];
        if (!second) this.spawn(walker, focus);
        else if (first.alive) {
          walker.alive = true;
          walker.x = first.x + Math.sin(first.heading) * 0.95;
          walker.z = first.z + Math.cos(first.heading) * 0.95;
          walker.y = first.y;
        }
        if (!walker.alive) return;
      }
      if (!walker.talking) this.advance(walker, walker.pace * dt, dt);
      else if (second) {
        const first = this.items[i - 1];
        walker.alive = first.alive && Math.hypot(first.x - walker.x, first.z - walker.z) < 3;
        walker.heading = Math.atan2(first.x - walker.x, first.z - walker.z);
        first.heading = walker.heading + Math.PI;
      }
      // They step aside when the player comes too close.
      const [dx, dz] = [walker.x - focus.x, walker.z - focus.z];
      const gap = Math.hypot(dx, dz);
      if (gap < 0.7 && gap > 0.01 && Math.abs(walker.y - focus.y) < 2) {
        walker.x += (dx / gap) * (0.7 - gap);
        walker.z += (dz / gap) * (0.7 - gap);
      }
      this.collision.push(walker, 0.25, walker.y, walker.y + 1.7);
      walker.y = lerp(
        walker.y,
        this.collision.floorAt(walker.x, walker.z, walker.y + 0.3),
        1 - Math.exp(-dt * 14),
      );
      // The feet go as fast as the street under them.
      walker.phase += walker.talking ? dt : (dt * walker.pace) / (moves.walk.speed * walker.size);
      const move = !walker.talking ? moves.walk : Math.floor(walker.phase / 9) % 2 ? moves.idle : moves.talk;
      const seen = Math.hypot(walker.x - eye.x, walker.y + 1 - eye.y, walker.z - eye.z);
      if (seen > 1.3 && this.sight.sees(walker.x, walker.y, walker.z, PERSON))
        this.crowd.add(walker.who, walker, poseAt(move, walker.phase), seen);
    });
    this.crowd.finish();
  }

  dispose(): void {
    this.crowd.dispose();
  }
}

/** The city's buses, where the timetable says they are right now. */
export class Buses {
  readonly mesh: InstancedMesh;
  /** The ones on the street, for the map. */
  list: Bus[] = [];
  private readonly heights = new Map<string, { x: number; y: number; z: number; heading: number }>();

  constructor(
    private readonly collision: Collision,
    paint: MeshStandardMaterial,
    private readonly sight: Sight,
  ) {
    this.mesh = createFleet(VEHICLES[BUS], 60, paint);
  }

  update(buses: Bus[], focus: Vector3, dt: number): void {
    this.list = buses;
    const matrix = new Matrix4();
    let shown = 0;
    const seen = new Set<string>();
    for (const bus of buses) {
      if (shown >= 60 || Math.hypot(bus.x - focus.x, bus.z - focus.z) > 1100) continue;
      seen.add(bus.id);
      // On the right of the axis of the street.
      const goal = { x: bus.x - Math.cos(bus.heading) * 1.7, z: bus.z + Math.sin(bus.heading) * 1.7 };
      let at = this.heights.get(bus.id);
      if (!at)
        this.heights.set(
          bus.id,
          (at = {
            ...goal,
            y: this.collision.floorAt(goal.x, goal.z, this.collision.terrainAt(goal.x, goal.z) + 9),
            heading: bus.heading,
          }),
        );
      const grip = 1 - Math.exp(-dt * 4);
      at.x = lerp(at.x, goal.x, grip);
      at.z = lerp(at.z, goal.z, grip);
      at.heading = turnTowards(at.heading, bus.heading, 1 - Math.exp(-dt * 2.4));
      at.y = lerp(at.y, this.collision.floorAt(at.x, at.z, at.y + 0.8), 1 - Math.exp(-dt * 6));
      if (!this.sight.sees(at.x, at.y, at.z, COACH, true)) continue;
      this.mesh.setMatrixAt(shown, matrix.makeRotationY(at.heading).setPosition(at.x, at.y, at.z));
      this.mesh.setColorAt(shown, PAINT.set("#3f9b57"));
      shown += 1;
    }
    for (const id of this.heights.keys()) if (!seen.has(id)) this.heights.delete(id);
    this.mesh.count = shown;
    this.mesh.visible = shown > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.dispose();
  }
}
