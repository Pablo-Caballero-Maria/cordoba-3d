/** The player: on foot, at the wheel or flying a drone. */
import { Color, Group, Matrix4, Quaternion, Vector3, type MeshStandardMaterial, type Object3D } from "three";

import { clamp, lerp, turnTowards } from "@/lib/world/geometry";
import type { Collision } from "../collision";
import { createDrone } from "./drone";
import { blend, poseAt } from "@/lib/world/people";
import { Crowd, PLAYER, type Cast } from "./people";
import { VEHICLES, createFleet } from "./vehicles";

export type Mode = "walk" | "drive" | "fly";

export interface Wish {
  x: number;
  y: number;
  run: boolean;
  up: boolean;
  down: boolean;
}

const RADIUS = 0.32;
const HEIGHT = 1.75;
const GRAVITY = 18;

export class Player {
  /** The feet of the person, the ground under the car or the centre of the drone. */
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  heading = 0;
  mode: Mode = "walk";
  /** Metres walked, driven and flown, for the missions. */
  travelled = 0;
  readonly object: Object3D = new Group();
  /** Metres per second forwards, of the car. */
  private rolling = 0;
  private steering = 0;
  grounded = true;
  private phase = 0;
  /** 0 standing, 1 moving. */
  private stride = 0;
  private idle = 0;
  private readonly figure: Crowd;
  private readonly car: ReturnType<typeof createFleet>;
  private readonly drone = createDrone();
  private readonly tilt = new Vector3(0, 1, 0);

  constructor(
    private readonly collision: Collision,
    private readonly cast: Cast,
    paint: MeshStandardMaterial,
  ) {
    this.figure = new Crowd(cast, 1, Infinity);
    this.car = createFleet(VEHICLES[0], 1, paint);
    this.car.setColorAt(0, new Color("#c23a2c"));
    this.object.add(this.figure.group, this.car, this.drone.object);
  }

  get speed(): number {
    return this.mode === "drive" ? Math.abs(this.rolling) : Math.hypot(this.velocity.x, this.velocity.z);
  }

  /** Where the camera looks at. */
  eye(target: Vector3): Vector3 {
    const up = this.mode === "walk" ? 1.5 : this.mode === "drive" ? 1.25 : 0.15;
    return target.copy(this.position).setY(this.position.y + up);
  }

  setMode(mode: Mode): void {
    if (mode === this.mode) return;
    const from = this.mode;
    this.mode = mode;
    this.rolling = 0;
    this.velocity.set(0, 0, 0);
    if (mode === "fly") this.position.y += 14;
    else this.land(from === "fly" ? 1.2 : 0.6);
  }

  /** Puts the player somewhere, out of any wall. Without a height, on the ground. */
  teleport(x: number, z: number, y?: number, heading?: number): void {
    this.position.set(x, y ?? this.collision.terrainAt(x, z) + (this.mode === "fly" ? 22 : 0), z);
    this.velocity.set(0, 0, 0);
    this.rolling = 0;
    if (heading !== undefined) this.heading = heading;
    if (this.mode !== "fly") this.land(0.6, y);
  }

  /** Looks for the nearest free spot in circles, then stands on its floor. */
  land(clearance: number, near?: number): void {
    const radius = this.mode === "drive" ? 1.4 : RADIUS + 0.1;
    const { x, z } = this.position;
    const free = (px: number, pz: number): boolean => {
      const floor = near ?? this.collision.terrainAt(px, pz);
      const probe = { x: px, z: pz };
      return (
        !this.collision.push(probe, radius, floor, floor + HEIGHT) &&
        !this.collision.blocked(px, floor + clearance, pz)
      );
    };
    for (let ring = 0; ring < 60; ring++) {
      const spots = ring ? 6 + ring * 2 : 1;
      for (let i = 0; i < spots; i++) {
        const angle = (i / spots) * Math.PI * 2;
        const [px, pz] = [x + Math.cos(angle) * ring * 0.9, z + Math.sin(angle) * ring * 0.9];
        if (!free(px, pz)) continue;
        const top = near ?? this.collision.terrainAt(px, pz) + 0.1;
        this.position.set(px, this.collision.floorAt(px, pz, top), pz);
        return;
      }
    }
    this.position.y = this.collision.floorAt(x, z, this.position.y);
  }

  jump(): void {
    if (this.mode !== "walk" || !this.grounded) return;
    this.velocity.y = 6.2;
    this.grounded = false;
  }

  /** `yaw` is where the camera looks. */
  update(wish: Wish, yaw: number, dt: number): void {
    const [x, z] = [this.position.x, this.position.z];
    if (this.mode === "walk") this.walk(wish, yaw, dt);
    else if (this.mode === "drive") this.drive(wish, dt);
    else this.fly(wish, yaw, dt);
    this.travelled += Math.hypot(this.position.x - x, this.position.z - z);
    this.show(dt);
  }

  private walk(wish: Wish, yaw: number, dt: number): void {
    const { position, velocity } = this;
    const pace = wish.run ? 8.5 : 3.6;
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    // The camera looks towards (sin, cos): its right is (-cos, sin).
    const goalX = (sin * wish.y - cos * wish.x) * pace;
    const goalZ = (cos * wish.y + sin * wish.x) * pace;
    const grip = 1 - Math.exp(-dt * (this.grounded ? 12 : 3));
    velocity.x = lerp(velocity.x, goalX, grip);
    velocity.z = lerp(velocity.z, goalZ, grip);
    if (Math.hypot(goalX, goalZ) > 0.2) {
      this.heading = turnTowards(this.heading, Math.atan2(goalX, goalZ), 1 - Math.exp(-dt * 12));
    }
    const distance = Math.hypot(velocity.x, velocity.z) * dt;
    const steps = Math.max(1, Math.ceil(distance / 0.2));
    for (let i = 0; i < steps; i++) {
      position.x += (velocity.x * dt) / steps;
      position.z += (velocity.z * dt) / steps;
      this.collision.push(position, RADIUS, position.y, position.y + HEIGHT);
      if (this.grounded) this.follow();
    }
    if (!this.grounded) {
      velocity.y -= GRAVITY * dt;
      position.y += velocity.y * dt;
      const floor = this.collision.floorAt(position.x, position.z, position.y);
      if (position.y <= floor && velocity.y <= 0) {
        position.y = floor;
        velocity.y = 0;
        this.grounded = true;
      }
    }
  }

  /** Keeps the feet on the floor, or starts to fall when there is none. */
  private follow(): void {
    const floor = this.collision.floorAt(this.position.x, this.position.z, this.position.y);
    if (floor < this.position.y - 0.9) {
      this.grounded = false;
      this.velocity.y = 0;
    } else this.position.y = floor;
  }

  private drive(wish: Wish, dt: number): void {
    const { position } = this;
    const top = wish.run ? 38 : 24;
    const engine = wish.y > 0 ? 7.5 * (1 - Math.max(this.rolling, 0) / top) : 0;
    const brake = wish.y < 0 ? (this.rolling > 0.5 ? -15 : this.rolling > -8 ? -5 : 0) : 0;
    this.rolling += (engine + brake) * dt;
    this.rolling *= Math.exp(-dt * (wish.y === 0 ? 0.55 : 0.05) - (wish.up ? dt * 3.5 : 0));
    if (Math.abs(this.rolling) < 0.05 && wish.y === 0) this.rolling = 0;
    // The faster it goes, the less it turns.
    const lock = 0.62 / (1 + Math.abs(this.rolling) * 0.085);
    this.steering = lerp(this.steering, -wish.x * lock, 1 - Math.exp(-dt * 7));
    this.heading += (Math.tan(this.steering) * this.rolling * dt) / 2.6;
    const [sin, cos] = [Math.sin(this.heading), Math.cos(this.heading)];
    const steps = Math.max(1, Math.ceil(Math.abs(this.rolling * dt) / 0.35));
    for (let i = 0; i < steps; i++) {
      position.x += (sin * this.rolling * dt) / steps;
      position.z += (cos * this.rolling * dt) / steps;
      // Two circles, at the front and at the back.
      for (const end of [1.15, -1.15]) {
        const point = { x: position.x + sin * end, z: position.z + cos * end };
        const [bx, bz] = [point.x, point.z];
        if (!this.collision.push(point, 0.92, position.y, position.y + 1.4)) continue;
        const [dx, dz] = [point.x - bx, point.z - bz];
        position.x += dx;
        position.z += dz;
        // A blow straight ahead stops it; along a wall it only scrapes.
        const against = Math.abs(dx * sin + dz * cos) / Math.max(Math.hypot(dx, dz), 1e-4);
        this.rolling *= 1 - 0.75 * against;
        this.heading += (dx * cos - dz * sin) * Math.sign(end) * 0.35;
      }
    }
    const height = (along: number, across: number) =>
      this.collision.floorAt(
        position.x + sin * along + cos * across,
        position.z + cos * along - sin * across,
        position.y + 0.2,
      );
    const [front, back, left, right] = [height(1.3, 0), height(-1.3, 0), height(0, 0.8), height(0, -0.8)];
    const floor = (front + back) / 2;
    if (position.y > floor + 0.4) {
      this.velocity.y -= GRAVITY * dt;
      position.y = Math.max(position.y + this.velocity.y * dt, floor);
    } else {
      this.velocity.y = 0;
      position.y = lerp(position.y, floor, 1 - Math.exp(-dt * 18));
    }
    const pitch = clamp((front - back) / 2.6, -0.5, 0.5);
    const roll = clamp((left - right) / 1.6, -0.4, 0.4);
    const up = new Vector3(-pitch * sin - roll * cos, 1, -pitch * cos + roll * sin).normalize();
    this.tilt.lerp(up, 1 - Math.exp(-dt * 10)).normalize();
    this.velocity.x = sin * this.rolling;
    this.velocity.z = cos * this.rolling;
  }

  private fly(wish: Wish, yaw: number, dt: number): void {
    const { position, velocity } = this;
    const above = position.y - this.collision.terrainAt(position.x, position.z);
    // Higher means faster, or the city would never end.
    const pace = (wish.run ? 3 : 1) * clamp(11 + above * 0.32, 11, 120);
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const grip = 1 - Math.exp(-dt * 2.6);
    velocity.x = lerp(velocity.x, (sin * wish.y - cos * wish.x) * pace, grip);
    velocity.z = lerp(velocity.z, (cos * wish.y + sin * wish.x) * pace, grip);
    velocity.y = lerp(velocity.y, ((wish.up ? 1 : 0) - (wish.down ? 1 : 0)) * pace * 0.6, grip);
    this.heading = turnTowards(this.heading, yaw, 1 - Math.exp(-dt * 4));
    const steps = Math.max(1, Math.ceil((velocity.length() * dt) / 0.5));
    for (let i = 0; i < steps; i++) {
      position.x += (velocity.x * dt) / steps;
      position.y += (velocity.y * dt) / steps;
      position.z += (velocity.z * dt) / steps;
      if (this.collision.push(position, 0.6, position.y - 0.9, position.y + 0.3))
        velocity.multiplyScalar(0.8);
    }
    const floor = this.collision.floorAt(position.x, position.z, position.y) + 0.8;
    position.y = clamp(position.y, floor, 2600);
  }

  private show(dt: number): void {
    const { position, mode } = this;
    this.figure.group.visible = mode === "walk";
    this.car.visible = mode === "drive";
    this.drone.object.visible = mode === "fly";
    if (mode === "walk") {
      const who = this.cast.people.findIndex(({ name }) => name === PLAYER);
      if (who < 0) return;
      const { moves } = this.cast.people[who];
      const pace = Math.hypot(this.velocity.x, this.velocity.z);
      this.stride = lerp(this.stride, pace > 0.15 || !this.grounded ? 1 : 0, 1 - Math.exp(-dt * 10));
      const move = pace > 2.1 || !this.grounded ? moves.run : moves.walk;
      // In the air the legs almost stop.
      this.phase += this.grounded ? (dt * pace) / (move.speed * (pace > 6 ? 1.5 : 1)) : dt * 0.15;
      this.idle += dt;
      const pose = blend(poseAt(moves.idle, this.idle), poseAt(move, this.phase), this.stride);
      const { x, y, z } = position;
      this.figure.add(who, { x, y, z, heading: this.heading, size: 1 }, pose, 0);
      this.figure.finish();
    } else if (mode === "drive") {
      const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), this.tilt);
      turn.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), this.heading));
      this.car.setMatrixAt(0, new Matrix4().compose(position, turn, new Vector3(1, 1, 1)));
      this.car.instanceMatrix.needsUpdate = true;
      this.car.count = 1;
    } else {
      this.drone.update(position, this.heading, this.velocity, dt);
    }
  }

  dispose(): void {
    this.figure.dispose();
    this.car.dispose();
    this.drone.dispose();
  }
}
