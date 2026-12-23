/**
 * The trees around the player. Each species has three shapes: a full one for those nearby, a lighter one and,
 * for the rest, a picture of itself. Each is drawn with one call, however many trees there are.
 */
import {
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Quaternion,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  type BufferGeometry,
  type MeshDepthMaterial,
  type MeshStandardMaterial,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";

import { TILE_SIZE } from "@/lib/world/constants";
import { hash } from "@/lib/world/geometry";
import { SPECIES_COUNT } from "@/lib/world/styles";
import type { LibraryUniforms } from "../materials/library";
import type { SharedUniforms } from "../materials/shared";
import { distanceToTile, type World } from "../world";
import { createPlantMaterials, type Sheet } from "./material";
import { pictureTrees } from "./pictures";
import { cutout, shapeOf } from "./shapes";

/** Up to how many metres each shape is used, and how many trees fit in it. */
const LEVELS = [
  { reach: 55, room: 500 },
  { reach: 190, room: 2400 },
  { reach: Infinity, room: 16_000 },
];

interface Pool {
  mesh: InstancedMesh<BufferGeometry, MeshStandardMaterial>;
  count: number;
}

export class Vegetation {
  readonly group = new Group();
  private readonly pools: Pool[][];
  private readonly materials: ReturnType<typeof createPlantMaterials>[];
  private readonly sprigs: Sheet = { value: null };
  private readonly portraits: Sheet = { value: null };
  private portrait?: WebGLRenderTarget;
  private readonly last = new Vector3(Infinity, 0, 0);
  private stale = true;

  constructor(
    private readonly world: World,
    shared: SharedUniforms,
    private readonly share: number,
    library?: LibraryUniforms,
  ) {
    this.group.visible = false;
    const [close, far] = [
      createPlantMaterials(shared, this.sprigs, library),
      createPlantMaterials(shared, this.portraits),
    ];
    this.materials = [close, far];
    const species = Array.from({ length: SPECIES_COUNT }, (_, i) => i);
    this.pools = [
      species.map((kind) => this.pool(shapeOf(kind, true), LEVELS[0].room, close)),
      species.map((kind) => this.pool(shapeOf(kind, false), LEVELS[1].room, close)),
      species.map((kind) => this.pool(cutout(kind, SPECIES_COUNT), LEVELS[2].room, far)),
    ];
  }

  /** The pictures of the leaves. Until they arrive there are no trees. */
  async load(renderer: WebGLRenderer, anisotropy: number): Promise<void> {
    const sheet = await new TextureLoader().loadAsync("/materials/foliage.webp");
    sheet.flipY = false;
    sheet.colorSpace = SRGBColorSpace;
    sheet.anisotropy = anisotropy;
    this.portrait = pictureTrees(
      renderer,
      this.pools[0].map(({ mesh }) => mesh.geometry),
      sheet,
    );
    this.sprigs.value = sheet;
    this.portraits.value = this.portrait.texture;
    this.group.visible = true;
  }

  private pool(
    geometry: BufferGeometry,
    room: number,
    { surface, shadow }: { surface: MeshStandardMaterial; shadow: MeshDepthMaterial },
  ): Pool {
    const mesh = new InstancedMesh(geometry, surface, room);
    mesh.customDepthMaterial = shadow;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.count = 0;
    this.group.add(mesh);
    return { mesh, count: 0 };
  }

  /** The tiles have changed: place every tree again. */
  refresh(): void {
    this.stale = true;
  }

  update(focus: Vector3, reach: number): void {
    if (!this.stale && this.last.distanceToSquared(focus) < 12 ** 2) return;
    this.stale = false;
    this.last.copy(focus);
    const pools = this.pools.flat();
    for (const pool of pools) pool.count = 0;
    const matrix = new Matrix4();
    const turn = new Quaternion();
    const up = new Vector3(0, 1, 0);
    const spot = new Vector3();
    const size = new Vector3();
    const views = [...this.world.tiles.values()]
      .map((view) => ({ view, distance: distanceToTile(focus, view.col, view.row) }))
      .filter(({ distance }) => distance < reach)
      .sort((a, b) => a.distance - b.distance);
    for (const { view } of views) {
      const { spots, kinds } = view.data.trees;
      const [ox, oz] = [view.col * TILE_SIZE, view.row * TILE_SIZE];
      for (let i = 0; i < kinds.length; i++) {
        const [x, y, z, tall] = spots.subarray(i * 4, i * 4 + 4);
        const away = Math.hypot(x + ox - focus.x, y - focus.y, z + oz - focus.z);
        const chance = hash(i * 1.37 + view.col * 7 + view.row * 13);
        if (away > 350 && chance > this.share) continue;
        // On a modest machine the full shape is only for the nearest ones.
        const level = this.pools[LEVELS.findIndex((one) => away < one.reach * (0.35 + 0.65 * this.share))];
        const pool = (level ?? this.pools[2])[kinds[i]] ?? this.pools[2][0];
        if (pool.count >= pool.mesh.instanceMatrix.count) continue;
        const wide = tall * (0.88 + chance * 0.26);
        turn.setFromAxisAngle(up, chance * 40);
        matrix.compose(spot.set(x + ox, y - 0.05, z + oz), turn, size.set(wide, tall, wide));
        pool.mesh.setMatrixAt(pool.count++, matrix);
      }
    }
    for (const { mesh, count } of pools) {
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, count * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const { mesh } of this.pools.flat()) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    for (const { surface, shadow } of this.materials) {
      surface.dispose();
      shadow.dispose();
    }
    this.sprigs.value?.dispose();
    this.portrait?.dispose();
  }
}
