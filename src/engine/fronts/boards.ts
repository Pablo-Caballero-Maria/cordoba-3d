/** Signs with words: every text is painted in a square of one shared picture, and each board shows its own. */
import {
  BoxGeometry,
  CanvasTexture,
  InstancedBufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  SRGBColorSpace,
  type Matrix4,
} from "three";

import { patchShader, type SharedUniforms } from "../materials/shared";
import { Flock } from "../flock";

export type Painter = (pen: CanvasRenderingContext2D, width: number, height: number) => void;

export interface Board {
  /** What is painted: two boards with the same key share their picture. */
  key: string;
  paint: Painter;
  matrix: Matrix4;
}

export class Boards {
  readonly flock: Flock;
  private readonly canvas = document.createElement("canvas");
  private readonly pen: CanvasRenderingContext2D;
  private readonly texture: CanvasTexture;
  private readonly cells: InstancedBufferAttribute;
  private readonly material: MeshStandardMaterial;
  /** Which square each text is in, and which squares have been asked for lately. */
  private readonly known = new Map<string, number>();

  constructor(
    private readonly cell: { width: number; height: number; cols: number; rows: number },
    shared: SharedUniforms,
    /** How much it shines at night. */
    glow: number,
  ) {
    const { width, height, cols, rows } = cell;
    this.canvas.width = width * cols;
    this.canvas.height = height * rows;
    const pen = this.canvas.getContext("2d");
    if (!pen) throw new Error("No canvas");
    this.pen = pen;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.minFilter = LinearMipmapLinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.anisotropy = 8;
    this.material = new MeshStandardMaterial({ map: this.texture, roughness: 0.5 });
    this.material.onBeforeCompile = (shader) =>
      patchShader(shader, shared, {
        vertexHead: "attribute vec2 cell;\nvarying float vFront;\n",
        fragmentHead: "uniform float uNight;\nvarying float vFront;\n",
        vertex: {
          uv_vertex: /* glsl */ `
            vec2 grid = vec2(${(1 / cols).toFixed(6)}, ${(1 / rows).toFixed(6)});
            vMapUv = (cell + mix(vec2(0.01, 0.98), uv, step(0.5, normal.z)) * 0.98 + 0.01) * grid;
            vFront = step(0.5, normal.z);`,
        },
        fragment: {
          emissivemap_fragment: `totalEmissiveRadiance += diffuseColor.rgb * uNight * vFront * ${glow.toFixed(2)};`,
        },
      });
    this.material.customProgramCacheKey = () => `boards ${cols} ${rows} ${glow}`;
    const geometry = new BoxGeometry(1, 1, 1).translate(0, 0, 0.5);
    this.cells = new InstancedBufferAttribute(new Float32Array(cols * rows * 2 * 2), 2);
    geometry.setAttribute("cell", this.cells);
    this.flock = new Flock(geometry, this.material, cols * rows * 2, { cast: false });
  }

  /** Shows these boards and no others; the nearest should come first, in case they don't all fit. */
  show(boards: readonly Board[]): void {
    const { width, height, cols, rows } = this.cell;
    const wanted = new Map<string, Painter>();
    for (const { key, paint } of boards) if (wanted.size < cols * rows) wanted.set(key, paint);
    for (const key of this.known.keys()) if (!wanted.has(key)) this.known.delete(key);
    const taken = new Set(this.known.values());
    let free = 0;
    let painted = false;
    for (const [key, paint] of wanted) {
      if (this.known.has(key)) continue;
      while (taken.has(free)) free += 1;
      taken.add(free);
      this.known.set(key, free);
      this.pen.save();
      this.pen.translate((free % cols) * width, Math.floor(free / cols) * height);
      this.pen.beginPath();
      this.pen.rect(0, 0, width, height);
      this.pen.clip();
      paint(this.pen, width, height);
      this.pen.restore();
      painted = true;
    }
    if (painted) this.texture.needsUpdate = true;
    this.flock.start();
    for (const { key, matrix } of boards) {
      const square = this.known.get(key);
      if (square === undefined) continue;
      const index = this.flock.add(matrix);
      // The rows of the picture grow downwards and those of the texture upwards.
      if (index >= 0) this.cells.setXY(index, square % cols, rows - 1 - Math.floor(square / cols));
    }
    this.cells.needsUpdate = true;
    this.flock.finish();
  }

  dispose(): void {
    this.flock.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}
