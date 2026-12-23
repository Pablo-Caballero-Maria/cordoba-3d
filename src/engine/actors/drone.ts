/** The drone the player flies: a small quadcopter that leans to where it goes. */
import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  type Vector3,
} from "three";

import { clamp, lerp } from "@/lib/world/geometry";

export interface Drone {
  object: Group;
  update: (position: Vector3, heading: number, velocity: Vector3, dt: number) => void;
  dispose: () => void;
}

export function createDrone(): Drone {
  const object = new Group();
  const shell = new MeshStandardMaterial({ color: "#f4efe4", roughness: 0.45 });
  const dark = new MeshStandardMaterial({ color: "#26221e", roughness: 0.6 });
  const blur = new MeshStandardMaterial({
    color: "#d9d4c8",
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const light = new MeshStandardMaterial({ color: "#a8322a", emissive: "#ff3a22", emissiveIntensity: 2 });
  const add = (
    geometry: BoxGeometry | CylinderGeometry | SphereGeometry,
    material: MeshStandardMaterial,
  ): Mesh => {
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = material !== blur;
    object.add(mesh);
    return mesh;
  };
  add(new BoxGeometry(0.34, 0.13, 0.52), shell);
  add(new SphereGeometry(0.075, 12, 9), dark).position.set(0, -0.08, 0.27);
  for (const turn of [Math.PI / 4, -Math.PI / 4])
    add(new BoxGeometry(1.1, 0.045, 0.06), dark).rotation.y = turn;
  const rotors: Mesh[] = [];
  for (const [x, z] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ]) {
    add(new CylinderGeometry(0.045, 0.045, 0.12, 8), dark).position.set(x * 0.39, 0.04, z * 0.39);
    const rotor = add(new CylinderGeometry(0.27, 0.27, 0.006, 20), blur);
    rotor.position.set(x * 0.39, 0.11, z * 0.39);
    rotors.push(rotor);
  }
  add(new SphereGeometry(0.028, 8, 6), light).position.set(0, 0.03, -0.27);
  let [pitch, roll] = [0, 0];
  return {
    object,
    update(position, heading, velocity, dt) {
      const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
      const grip = 1 - Math.exp(-dt * 5);
      pitch = lerp(pitch, clamp((velocity.x * sin + velocity.z * cos) * 0.018, -0.45, 0.45), grip);
      roll = lerp(roll, clamp((velocity.x * cos - velocity.z * sin) * -0.018, -0.45, 0.45), grip);
      object.position.copy(position);
      object.rotation.set(pitch, heading, roll, "YXZ");
      for (const rotor of rotors) rotor.rotation.y += dt * 40;
    },
    dispose() {
      object.traverse((child) => child instanceof Mesh && (child.geometry as BoxGeometry).dispose());
      for (const material of [shell, dark, blur, light]) material.dispose();
    },
  };
}
