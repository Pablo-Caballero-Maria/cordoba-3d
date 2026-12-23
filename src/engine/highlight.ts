/** The glow around the building the player has picked. */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
} from "three";

import { TILE_SIZE, UNIT } from "@/lib/world/constants";
import type { TileView } from "./world";

export class Highlight {
  readonly mesh = new Mesh(
    new BufferGeometry(),
    new MeshBasicMaterial({
      color: "#e8a23a",
      transparent: true,
      opacity: 0.42,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -8,
    }),
  );

  constructor() {
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  /** Lights every volume of an owner of a tile. */
  show(view: TileView, owner: number): void {
    const prints = view.data.footprints;
    const position: number[] = [];
    for (let volume = 0; volume < prints.owner.length; volume++) {
      if (prints.owner[volume] !== owner) continue;
      const [low, high] = [prints.bottom[volume], prints.top[volume] + 0.1];
      for (let ring = prints.volumeRing[volume]; ring < prints.volumeRing[volume + 1]; ring++) {
        const [first, end] = [prints.ringStart[ring], prints.ringStart[ring + 1]];
        for (let i = first; i < end; i++) {
          const j = i + 1 < end ? i + 1 : first;
          const [ax, az] = [prints.plan[i * 2] * UNIT, prints.plan[i * 2 + 1] * UNIT];
          const [bx, bz] = [prints.plan[j * 2] * UNIT, prints.plan[j * 2 + 1] * UNIT];
          position.push(ax, low, az, bx, low, bz, ax, high, az, ax, high, az, bx, low, bz, bx, high, bz);
        }
      }
    }
    this.mesh.geometry.dispose();
    this.mesh.geometry = new BufferGeometry();
    this.mesh.geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    this.mesh.position.set(view.col * TILE_SIZE, 0, view.row * TILE_SIZE);
    this.mesh.visible = position.length > 0;
  }

  hide(): void {
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
