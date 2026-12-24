/**
 * The trees around the player. Each species has three shapes: a full one for those nearby, a lighter one and,
 * for the rest, a picture of itself.
 */
import {
  Color,
  Group,
  Matrix4,
  Quaternion,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  type BufferGeometry,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";

import { WORLD_VERSION } from "@/lib/world/address";
import { TILE_SIZE } from "@/lib/world/constants";
import { hash } from "@/lib/world/geometry";
import { SPECIES_COUNT } from "@/lib/world/styles";
import type { LibraryUniforms } from "../materials/library";
import type { SharedUniforms } from "../materials/shared";
import type { Hideable } from "../occlusion";
import { LAYERS } from "../sun";
import { distanceToTile, type World } from "../world";
import { Flock } from "../flock";
import { greenOf } from "./greens";
import { createPlantMaterials, type Sheet } from "./material";
import { pictureTrees } from "./pictures";
import { cutout, shapeOf } from "./shapes";

/** Up to how many metres each shape is used, how many trees fit in it and the squares they are drawn by. */
const LEVELS = [
  { reach: 55, room: 900, side: 36 },
  { reach: 190, room: 6000, side: 110 },
  { reach: Infinity, room: 16_000, side: 500 },
];

export class Vegetation {
  readonly group = new Group();
  private readonly shapes: BufferGeometry[][];
  private readonly flocks: Flock[][];
  /** The lighter shape of the trees that are nearby, for the shadows that need no more. */
  private readonly doubles: Flock[];
  private readonly materials: ReturnType<typeof createPlantMaterials>[];
  private readonly sprigs: Sheet = { value: null };
  private readonly portraits: Sheet = { value: null };
  private portrait?: WebGLRenderTarget;
  /** How wide each species is when it is 1 m tall. */
  private readonly widths: number[];
  private readonly last = new Vector3(Infinity, 0, 0);
  private stale = true;

  constructor(
    private readonly world: World,
    shared: SharedUniforms,
    private readonly share: number,
    private readonly leaves: number,
    library?: LibraryUniforms,
  ) {
    this.group.visible = false;
    const [close, far] = [
      createPlantMaterials(shared, this.sprigs, library),
      createPlantMaterials(shared, this.portraits),
    ];
    this.materials = [close, far];
    const species = Array.from({ length: SPECIES_COUNT }, (_, i) => i);
    this.shapes = [
      species.map((kind) => shapeOf(kind, true)),
      species.map((kind) => shapeOf(kind, false)),
      species.map((kind) => cutout(kind, SPECIES_COUNT)),
    ];
    this.flocks = this.shapes.map((shapes, level) => {
      const { surface, shadow } = level < 2 ? close : far;
      const { room, side } = LEVELS[level];
      const layer = level ? 0 : LAYERS.sharp;
      return shapes.map((shape) => new Flock(shape, surface, room, { shadow, side, layer }));
    });
    const { surface, shadow } = close;
    const { room, side } = LEVELS[0];
    this.doubles = this.shapes[1].map(
      (shape) => new Flock(shape, surface, room, { shadow, side: side * 2, layer: LAYERS.wide }),
    );
    this.group.add(...this.everyone.map(({ group }) => group));
    this.widths = this.shapes[0].map((shape) => {
      shape.computeBoundingBox();
      const { min, max } = shape.boundingBox!;
      return (max.x - min.x + max.z - min.z) / 2;
    });
  }

  private get everyone(): Flock[] {
    return [...this.flocks.flat(), ...this.doubles];
  }

  get hideables(): Hideable[] {
    return this.flocks.flat().flatMap((flock) => flock.hideables);
  }

  /** The pictures of the leaves. Until they arrive there are no trees. */
  async load(renderer: WebGLRenderer, anisotropy: number): Promise<void> {
    const sheet = await new TextureLoader().loadAsync(`/materials/foliage.webp?v=${WORLD_VERSION}`);
    sheet.flipY = false;
    sheet.colorSpace = SRGBColorSpace;
    sheet.anisotropy = anisotropy;
    this.portrait = pictureTrees(renderer, this.shapes[0], sheet);
    this.sprigs.value = sheet;
    this.portraits.value = this.portrait.texture;
    this.group.visible = true;
  }

  /** The tiles have changed: place every tree again. */
  refresh(): void {
    this.stale = true;
  }

  update(focus: Vector3, reach: number): void {
    if (!this.stale && this.last.distanceToSquared(focus) < 12 ** 2) return;
    this.stale = false;
    this.last.copy(focus);
    const flocks = this.everyone;
    for (const flock of flocks) flock.start();
    const matrix = new Matrix4();
    const turn = new Quaternion();
    const up = new Vector3(0, 1, 0);
    const spot = new Vector3();
    const size = new Vector3();
    const colour = new Color();
    const views = [...this.world.tiles.values()]
      .map((view) => ({ view, distance: distanceToTile(focus, view.col, view.row) }))
      .filter(({ distance }) => distance < reach)
      .sort((a, b) => a.distance - b.distance);
    for (const { view } of views) {
      const { spots, kinds, widths, colours } = view.data.trees;
      const [ox, oz] = [view.col * TILE_SIZE, view.row * TILE_SIZE];
      for (let i = 0; i < kinds.length; i++) {
        const [x, y, z, tall] = spots.subarray(i * 4, i * 4 + 4);
        const away = Math.hypot(x + ox - focus.x, y - focus.y, z + oz - focus.z);
        const chance = hash(i * 1.37 + view.col * 7 + view.row * 13);
        if (away > 350 && chance > this.share) continue;
        let level = LEVELS.findIndex((one) => away < one.reach * this.leaves);
        // Where a shape has no room left, the lighter one does.
        while (level < 2 && this.flocks[level][kinds[i]].isFull) level += 1;
        const wide = widths[i]
          ? Math.min(Math.max(widths[i] / this.widths[kinds[i]], tall * 0.6), tall * 1.7)
          : tall * (0.88 + chance * 0.26);
        turn.setFromAxisAngle(up, chance * 40);
        matrix.compose(spot.set(x + ox, y - 0.05, z + oz), turn, size.set(wide, tall, wide));
        const [r, g, b] = colours.subarray(i * 3, i * 3 + 3);
        colour.setRGB(...greenOf(kinds[i], r, g, b, chance));
        this.flocks[level][kinds[i]].add(matrix, colour);
        if (!level) this.doubles[kinds[i]].add(matrix);
      }
    }
    for (const flock of flocks) flock.finish();
  }

  dispose(): void {
    for (const flock of this.everyone) flock.dispose();
    for (const { surface, shadow } of this.materials) {
      surface.dispose();
      shadow.dispose();
    }
    this.sprigs.value?.dispose();
    this.portrait?.dispose();
  }
}
