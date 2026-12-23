/** The line of arrows on the ground that leads to where the player wants to go. */
import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial, type Vector3 } from "three";

import { lead, type Lead } from "@/lib/game/guide";
import type { Collision } from "./collision";

const STEP = 2.5;
const MOST = 200;
const HALF = 0.55;

export class Ribbon {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private path: number[] = [];
  private readonly position = new Float32Array(MOST * 6);
  private readonly along = new Float32Array(MOST * 4);

  constructor(private readonly collision: Collision) {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(this.position, 3));
    geometry.setAttribute("along", new BufferAttribute(this.along, 2));
    const index: number[] = [];
    for (let i = 0; i < MOST - 1; i++) {
      const a = i * 2;
      index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    geometry.setIndex(index);
    this.mesh = new Mesh(geometry, arrowMaterial());
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
  }

  /** Pairs x, z; empty to stop guiding. */
  set(path: number[]): void {
    this.path = path;
    this.mesh.visible = false;
  }

  /** Lays the next stretch from where the player is. Returns what is left, or null without a route. */
  update(focus: Vector3, time: number): Lead | null {
    this.mesh.material.uniforms.uTime.value = time;
    if (this.path.length < 4) return null;
    const progress = lead(this.path, focus.x, focus.z);
    let count = 0;
    let travelled = 0;
    let next = progress.along + 1;
    let y = focus.y;
    for (let i = 0; i + 3 < this.path.length && count < MOST; i += 2) {
      const [ax, az, bx, bz] = [this.path[i], this.path[i + 1], this.path[i + 2], this.path[i + 3]];
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 0.01) continue;
      const [dx, dz] = [(bx - ax) / length, (bz - az) / length];
      while (next <= travelled + length && count < MOST) {
        const [x, z] = [ax + dx * (next - travelled), az + dz * (next - travelled)];
        // From the last floor on: over a bridge it stays on the bridge.
        y = this.collision.floorAt(x, z, count ? y + 0.8 : focus.y + 1);
        this.position.set(
          [x - dz * HALF, y + 0.14, z + dx * HALF, x + dz * HALF, y + 0.14, z - dx * HALF],
          count * 6,
        );
        this.along.set([next, -1, next, 1], count * 4);
        count += 1;
        next += STEP;
      }
      travelled += length;
    }
    const { geometry } = this.mesh;
    geometry.setDrawRange(0, Math.max(count - 1, 0) * 6);
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.along.needsUpdate = true;
    this.mesh.visible = count > 1;
    this.mesh.material.uniforms.uEnd.value = progress.along + count * STEP;
    return progress;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

function arrowMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: 2,
    uniforms: { uTime: { value: 0 }, uEnd: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec2 along;
      varying vec2 vAlong;
      void main() {
        vAlong = along;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAlong;
      uniform float uTime, uEnd;
      void main() {
        float wave = fract((vAlong.x + abs(vAlong.y) * 0.9) / 2.2 - uTime * 0.9);
        float arrow = smoothstep(0.0, 0.08, wave) * (1.0 - smoothstep(0.42, 0.5, wave));
        float edge = 1.0 - smoothstep(0.82, 1.0, abs(vAlong.y));
        float far = 1.0 - smoothstep(uEnd - 60.0, uEnd, vAlong.x);
        gl_FragColor = vec4(mix(vec3(0.95, 0.72, 0.2), vec3(1.0, 0.95, 0.8), arrow), (0.25 + 0.65 * arrow) * edge * far);
      }`,
  });
}
