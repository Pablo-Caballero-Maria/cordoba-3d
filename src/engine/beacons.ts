/** The marks over the places nobody has discovered yet: a turning tile and a beam seen over the roofs. */
import {
  AdditiveBlending,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  OctahedronGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from "three";

import { CATEGORY_INFO, type Place } from "@/lib/game/places";
import type { Collision } from "./collision";

const REACH = 480;
const MOST = 90;
const BEAM = 46;
/** From here on only the tile is drawn: a horizon full of beams doesn't look like a city. */
const BEAM_REACH = 200;
const UP = new Vector3(0, 1, 0);

const TINT = new Color();
const WHITE = new Color("#ffffff");
const SPOT = new Vector3();
const SIZE = new Vector3();

export class Beacons {
  readonly group = new Group();
  private readonly tiles: InstancedMesh;
  private readonly beams: InstancedMesh;
  private shown: { place: Place; y: number; scale: number; beam: number }[] = [];
  private hidden: ReadonlySet<string> = new Set();
  private readonly matrix = new Matrix4();
  private readonly turn = new Quaternion();

  constructor(
    private readonly places: readonly Place[],
    private readonly collision: Collision,
  ) {
    const body = new OctahedronGeometry(1.25, 0).scale(0.8, 1.15, 0.8);
    this.tiles = new InstancedMesh(body, new MeshBasicMaterial({ toneMapped: false }), MOST);
    const beam = new CylinderGeometry(0.35, 0.9, BEAM, 12, 1, true).translate(0, BEAM / 2, 0);
    this.beams = new InstancedMesh(beam, beamMaterial(), MOST);
    for (const mesh of [this.tiles, this.beams]) {
      // The shaders need the colours to exist from the first frame.
      for (let i = 0; i < MOST; i++) mesh.setColorAt(i, WHITE);
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
    this.beams.renderOrder = 5;
  }

  /** The places already discovered, which need no mark. */
  setFound(found: ReadonlySet<string>): void {
    this.hidden = found;
  }

  /** Chooses the ones around the player; a few times per second. */
  update(focus: Vector3): void {
    const near = this.places
      .filter((place) => !this.hidden.has(place.id))
      .map((place) => ({ place, gap: Math.hypot(place.x - focus.x, place.z - focus.z) }))
      .filter(({ gap }) => gap < REACH)
      .sort((a, b) => a.gap - b.gap)
      .slice(0, MOST);
    this.shown = near.map(({ place, gap }) => ({
      place,
      y: this.collision.floorAt(place.x, place.z, 1e5) + 3.4,
      scale: Math.min((REACH - gap) / 120, 1) * Math.min(0.55 + gap / 260, 1.5),
      beam: Math.min(Math.max((BEAM_REACH - gap) / 60, 0), 1),
    }));
    this.shown.forEach(({ place }, i) => {
      TINT.set(CATEGORY_INFO[place.category].colour);
      this.beams.setColorAt(i, TINT);
      this.tiles.setColorAt(i, TINT.lerp(WHITE, 0.25));
    });
    for (const mesh of [this.tiles, this.beams]) {
      mesh.count = this.shown.length;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  animate(time: number): void {
    this.shown.forEach(({ place, y, scale, beam }, i) => {
      this.turn.setFromAxisAngle(UP, time * 1.4 + i);
      SPOT.set(place.x, y + Math.sin(time * 1.8 + i) * 0.35 * scale, place.z);
      this.tiles.setMatrixAt(i, this.matrix.compose(SPOT, this.turn, SIZE.setScalar(scale)));
      this.beams.setMatrixAt(
        i,
        this.matrix.compose(SPOT, this.turn, SIZE.set(scale * beam, beam, scale * beam)),
      );
    });
    this.tiles.instanceMatrix.needsUpdate = true;
    this.beams.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const mesh of [this.tiles, this.beams]) {
      mesh.geometry.dispose();
      (mesh.material as MeshBasicMaterial | ShaderMaterial).dispose();
      mesh.dispose();
    }
  }
}

function beamMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      varying float vUp;
      varying vec3 vTint;
      void main() {
        vUp = position.y / ${BEAM.toFixed(1)};
        vTint = instanceColor;
        gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying float vUp;
      varying vec3 vTint;
      void main() {
        gl_FragColor = vec4(mix(vTint, vec3(1.0), 0.35), pow(1.0 - vUp, 2.0) * 0.24);
      }`,
  });
}
