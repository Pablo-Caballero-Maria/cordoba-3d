/** Sunlight with two maps of shadows: a sharp one for what is in front of the player and a wide one for the rest. */
import {
  Frustum,
  Matrix4,
  Vector3,
  type Camera,
  type Light,
  type OrthographicCamera,
  type PerspectiveCamera,
  type Vector4,
} from "three";
import { SunLight } from "three/addons/lights/SunLight.js";
import { SunLightShadow } from "three/addons/lights/SunLightShadow.js";

/** What the renderer reads from three's own shadow of two cascades, which its types leave out. */
interface Cascades {
  _cameras: OrthographicCamera[];
  _matrices: Matrix4[];
  _frustums: Frustum[];
  _cascadeData: Vector4[];
  _viewports: Vector4[];
  _updateMatrix(camera: OrthographicCamera, matrix: Matrix4, frustum: Frustum, viewport: Vector4): void;
}

const UP = new Vector3(0, 1, 0);
const ORIGIN = new Vector3();
/**
 * Layers for what isn't for everyone. In only one of the two maps of shadows: a detailed shape in the sharp one, which
 * is seen as usual, and a plain one that takes its place in the wide one and is never seen. And what the player
 * can't see because a building hides it, though its shadow may show.
 */
export const LAYERS = { sharp: 1, wide: 2, hidden: 3 } as const;
/** Share of the sharp map that fades into the wide one. */
const FADE = 0.15;

export interface Ball {
  /** Metres in front of the camera. */
  ahead: number;
  radius: number;
}

/** The smallest ball that holds what the camera sees between two distances; `spread` is the tangent of its corners. */
export function ballAround(near: number, far: number, spread: number): Ball {
  const wide = spread * spread;
  const ahead = Math.min(((near + far) / 2) * (1 + wide), far);
  return { ahead, radius: Math.hypot(far - ahead, far * spread) };
}

class CityShadow extends SunLightShadow {
  /** Metres from the camera where the sharp shadows end, and where all of them do. */
  sharp = 40;
  reach = 420;
  /** How far towards the sun something can be and still cast its shadow here. */
  ceiling = 300;

  constructor() {
    super();
    // With more than the first layer, the renderer asks this camera and not the player's what casts shadows.
    this.camera.layers.enable(LAYERS.sharp);
  }

  /** The renderer asks for it just before it draws each map. */
  override getCamera(cascade = 0): OrthographicCamera {
    this.camera.layers.set(0);
    this.camera.layers.enable(cascade ? LAYERS.wide : LAYERS.sharp);
    this.camera.layers.enable(LAYERS.hidden);
    return super.getCamera(cascade) as OrthographicCamera;
  }

  override updateMatrices(light: Light, view?: Camera): void {
    if (!view || !("fov" in view)) return;
    const inner = this as unknown as Cascades;
    const camera = view as PerspectiveCamera;
    const up = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom;
    const spread = up * Math.hypot(1, camera.aspect);
    const down = new Vector3().setFromMatrixPosition(light.matrixWorld).normalize();
    const turn = new Matrix4().lookAt(down, ORIGIN, Math.abs(down.y) > 0.99 ? new Vector3(0, 0, 1) : UP);
    const back = turn.clone().transpose();
    const ahead = camera.getWorldDirection(new Vector3());
    const inset = Math.min(0.25, (Math.ceil(this.radius) + 1) / this.mapSize.x);
    const texels = this.mapSize.x * (1 - 2 * inset);

    for (const i of [0, 1]) {
      const from = i ? this.sharp * (1 - FADE) : camera.near;
      const to = i ? this.reach : this.sharp;
      inner._cascadeData[i].set(i ? from : -1e10, to, to - FADE * (to - from), 0);
      inner._viewports[i].set(i + inset, inset, 1 - 2 * inset, 1 - 2 * inset);
      const ball = ballAround(from, to, spread);
      const radius = ball.radius / (1 - 1 / texels);
      const centre = new Vector3()
        .setFromMatrixPosition(camera.matrixWorld)
        .addScaledVector(ahead, ball.ahead);
      // Whole texels, or the edges of the shadows crawl as the player moves.
      const texel = (2 * radius) / texels;
      centre.applyMatrix4(back);
      centre.x = Math.round(centre.x / texel) * texel;
      centre.y = Math.round(centre.y / texel) * texel;
      centre.z += radius + this.ceiling;
      centre.applyMatrix4(turn);
      const lens = inner._cameras[i];
      lens.position.copy(centre);
      lens.quaternion.setFromRotationMatrix(turn);
      lens.left = lens.bottom = -radius;
      lens.right = lens.top = radius;
      lens.near = 0;
      lens.far = 2 * radius + this.ceiling;
      lens.coordinateSystem = this.camera.coordinateSystem;
      lens.updateProjectionMatrix();
      lens.updateMatrixWorld();
      inner._updateMatrix(lens, inner._matrices[i], inner._frustums[i], inner._viewports[i]);
    }
  }
}

export class CitySun extends SunLight {
  declare shadow: CityShadow;

  constructor() {
    super(0xffffff, 3);
    this.shadow = new CityShadow();
    this.castShadow = true;
    this.shadow.bias = -0.00016;
    this.shadow.normalBias = 0.035;
    this.shadow.radius = 1.6;
  }

  private frame = 0;

  /** From the street the shadows must be sharp; from the air, reach the whole view. */
  aim(direction: Vector3, height: number): void {
    this.position.copy(direction);
    // From the air there is a lot to draw and nothing moves fast: every other frame is enough.
    this.shadow.autoUpdate = height < 25;
    this.shadow.needsUpdate = ++this.frame % 2 === 0;
    // The more points the map has, the more ground it can cover without looking blurred.
    const near = this.shadow.mapSize.x > 2048 ? 52 : 38;
    this.shadow.sharp = Math.min(near + height * 1.6, 520);
    this.shadow.reach = Math.min(420 + height * 9, 3600);
    this.shadow.ceiling = Math.min(120 / Math.max(direction.y, 0.12), 700);
  }
}
