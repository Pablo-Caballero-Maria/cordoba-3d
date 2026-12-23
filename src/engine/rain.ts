/** Rain around the camera: a box of drops that moves with it. */
import { BufferAttribute, BufferGeometry, LineSegments, ShaderMaterial, type Camera } from "three";

import { hash } from "@/lib/world/geometry";

const DROPS = 5000;
const BOX = 36;

export class Rain {
  readonly mesh: LineSegments<BufferGeometry, ShaderMaterial>;

  constructor() {
    const place = new Float32Array(DROPS * 6);
    const end = new Float32Array(DROPS * 2);
    for (let i = 0; i < DROPS; i++) {
      const spot = [hash(i), hash(i + 0.31), hash(i + 0.67)];
      place.set([...spot, ...spot], i * 6);
      end.set([0, 1], i * 2);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(place, 3));
    geometry.setAttribute("end", new BufferAttribute(end, 1));
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uAmount: { value: 0 }, uWind: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute float end;
        uniform float uTime, uWind;
        varying float vEnd;
        void main() {
          vec3 fall = vec3(uWind * 5.0, -17.0, uWind * 2.0);
          vec3 drop = position * ${BOX.toFixed(1)} + fall * uTime * (0.85 + 0.3 * position.x);
          vec3 low = cameraPosition - ${(BOX / 2).toFixed(1)};
          vec3 place = low + mod(drop - low, ${BOX.toFixed(1)});
          vEnd = end;
          gl_Position = projectionMatrix * viewMatrix * vec4(place - fall * 0.032 * end, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying float vEnd;
        uniform float uAmount;
        void main() {
          gl_FragColor = vec4(0.86, 0.9, 0.96, 0.6 * (1.0 - vEnd * 0.8) * min(uAmount * 2.0, 1.0));
        }`,
    });
    this.mesh = new LineSegments(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 6;
  }

  /** `sheltered` when there is a roof over the camera. */
  update(time: number, amount: number, wind: number, sheltered: boolean, camera: Camera): void {
    this.mesh.visible = amount > 0.01 && !sheltered && camera.position.y < 700;
    const { uniforms } = this.mesh.material;
    uniforms.uTime.value = time;
    uniforms.uAmount.value = amount;
    uniforms.uWind.value = wind;
    this.mesh.geometry.setDrawRange(0, Math.round(DROPS * Math.min(0.25 + amount, 1)) * 2);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
