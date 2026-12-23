/** The camera that follows the player: turns with the mouse, keeps out of the walls and lags a little. */
import { PerspectiveCamera, Vector3 } from "three";

import { clamp, lerp, turnTowards } from "@/lib/world/geometry";
import type { Mode, Player } from "./actors/player";
import type { Collision } from "./collision";
import { LAYERS } from "./sun";

const REACH: Record<Mode, [low: number, normal: number, high: number]> = {
  walk: [1.6, 4.6, 14],
  drive: [4, 7.5, 22],
  fly: [2.2, 5, 40],
};

export class CameraRig {
  readonly camera: PerspectiveCamera;
  yaw = Math.PI;
  /** Over the horizon it looks up. */
  pitch = -0.12;
  private zoom: Record<Mode, number> = { walk: REACH.walk[1], drive: REACH.drive[1], fly: REACH.fly[1] };
  /** Metres to the player. */
  distance = 4.6;
  private idle = 0;
  private readonly target = new Vector3();
  private readonly smooth = new Vector3();
  private readonly direction = new Vector3();
  private fresh = true;

  constructor(
    private readonly collision: Collision,
    aspect: number,
  ) {
    this.camera = new PerspectiveCamera(62, aspect, 0.12, 60_000);
    this.camera.layers.enable(LAYERS.sharp);
  }

  /** The next frame starts where the player is, without travelling there. */
  cut(): void {
    this.fresh = true;
  }

  /** Where the camera looks, as a unit vector. */
  look(target: Vector3): Vector3 {
    const flat = Math.cos(this.pitch);
    return target.set(Math.sin(this.yaw) * flat, Math.sin(this.pitch), Math.cos(this.yaw) * flat);
  }

  update(player: Player, look: { x: number; y: number; zoom: number }, dragging: boolean, dt: number): void {
    const [low, , high] = REACH[player.mode];
    this.yaw -= look.x;
    this.pitch = clamp(this.pitch - look.y, -1.45, player.mode === "fly" ? 0.9 : 1.15);
    if (look.zoom) this.zoom[player.mode] = clamp(this.zoom[player.mode] * Math.exp(look.zoom), low, high);
    this.idle = look.x || look.y || dragging ? 0 : this.idle + dt;
    // Behind the car, and gently behind the walker, unless the player is looking around.
    if (player.mode === "drive" && this.idle > 0.9 && player.speed > 1.5) {
      this.yaw = turnTowards(this.yaw, player.heading, 1 - Math.exp(-dt * 2.6));
      this.pitch = lerp(this.pitch, -0.16, 1 - Math.exp(-dt * 1.2));
    }

    player.eye(this.target);
    if (this.fresh) this.smooth.copy(this.target);
    // Steps and kerbs are smoothed; the rest is followed closely.
    this.smooth.x = lerp(this.smooth.x, this.target.x, 1 - Math.exp(-dt * 22));
    this.smooth.z = lerp(this.smooth.z, this.target.z, 1 - Math.exp(-dt * 22));
    this.smooth.y = lerp(this.smooth.y, this.target.y, 1 - Math.exp(-dt * 11));
    this.look(this.direction);

    const wanted = this.zoom[player.mode];
    const free = this.clear(this.smooth, wanted);
    this.distance =
      this.fresh || free < this.distance ? free : lerp(this.distance, free, 1 - Math.exp(-dt * 4));
    this.fresh = false;

    this.camera.position.copy(this.smooth).addScaledVector(this.direction, -this.distance);
    const floor = this.collision.terrainAt(this.camera.position.x, this.camera.position.z) + 0.25;
    if (this.camera.position.y < floor) this.camera.position.y = floor;
    this.camera.lookAt(
      this.smooth.x + this.direction.x * 6,
      this.smooth.y + this.direction.y * 6,
      this.smooth.z + this.direction.z * 6,
    );
    const fov = player.mode === "drive" ? 62 + Math.min(player.speed, 40) * 0.35 : 62;
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov = lerp(this.camera.fov, fov, 1 - Math.exp(-dt * 3));
      this.camera.updateProjectionMatrix();
    }
  }

  /** How far back the camera can go before it meets a wall. */
  private clear(from: Vector3, wanted: number): number {
    const step = 0.2;
    for (let along = 0.4; along < wanted + 0.3; along += step) {
      const x = from.x - this.direction.x * along;
      const y = from.y - this.direction.y * along;
      const z = from.z - this.direction.z * along;
      if (this.collision.blocked(x, y, z)) return Math.max(along - step - 0.25, 0.35);
    }
    return wanted;
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
