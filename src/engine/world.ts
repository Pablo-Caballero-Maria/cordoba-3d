/**
 * The city on the screen: loads the tiles around the player (nearest first), drops the ones left behind
 * and paints the ground, sharper the closer it is.
 */
import {
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NoColorSpace,
  Sphere,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector3,
  Vector4,
  type MeshStandardMaterial,
  type Scene,
} from "three";

import type { WorldInfo } from "@/lib/world/info";
import type { MeshArrays } from "@/lib/world/mesh";
import type { GroundMode } from "@/lib/world/paint";
import { TERRAIN_SIDE, TERRAIN_STEP, TILE_SIZE, UNIT, tileKey } from "@/lib/world/constants";
import { load } from "@/lib/world/format";
import type { LoadedTile } from "@/worker/api";
import type { WorldClient } from "@/worker/client";
import { createFacadeMaterial, looksTexture, type TilePicture } from "./materials/facade";
import {
  createGroundMaterial,
  createGroundUniforms,
  createLandscapeMaterial,
  type GroundUniforms,
} from "./materials/ground";
import { createLibrary, loadLibrary } from "./materials/library";
import type { SharedUniforms } from "./materials/shared";
import { createWaterMaterial } from "./materials/water";

/** How far and how finely the city is drawn. */
export interface Quality {
  /** Metres of city around the player, on the ground and from the air. */
  near: number;
  far: number;
  /** Pixels of the sharp ground that follows the player and of a tile's. */
  windowPixels: number;
  tilePixels: number;
  /** Pixels of each map of shadows; 0 to do without them. */
  shadows: number;
  /** How many points tell how closed each corner is: 0 to do without the last stage of the image. */
  shade: number;
  trees: number;
  /** Share of the usual distance at which street furniture and parked cars are drawn. */
  props: number;
  cars: number;
  people: number;
  pixelRatio: number;
  /** Pixels of the photographed materials; 0 to do without them. */
  materials: 0 | 512 | 1024;
  /** Metres around the player where balconies, grilles and signs are modelled. */
  detail: number;
}

export interface TileView {
  col: number;
  row: number;
  data: LoadedTile;
  group: Group;
  picture: TilePicture;
  looks: Texture;
  materials: MeshStandardMaterial[];
  painted: "" | GroundMode | "painting";
}

const WINDOW = 190;

/** A picture painted by a worker, as a texture whose rows go from north to south. */
export function groundTexture(picture: ImageBitmap, anisotropy: number): Texture {
  const texture = new Texture(picture);
  texture.flipY = false;
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  // The page has no use for the bitmap once it is in the graphics card.
  texture.onUpdate = () => {
    picture.close();
    texture.onUpdate = null;
  };
  return texture;
}

export function solidGeometry(mesh: MeshArrays): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(mesh.position, 4));
  geometry.setAttribute("normal", new BufferAttribute(mesh.normal, 4, true));
  geometry.setAttribute("facade", new BufferAttribute(mesh.facade, 4));
  geometry.setAttribute("look", new BufferAttribute(mesh.look, 4));
  geometry.setAttribute("tint", new BufferAttribute(mesh.tint, 4));
  geometry.setAttribute("grid", new BufferAttribute(mesh.grid, 4));
  geometry.setAttribute("owner", new BufferAttribute(mesh.owner, 1));
  geometry.setIndex(new BufferAttribute(mesh.index, 1));
  return geometry;
}

export class World {
  readonly group = new Group();
  readonly tiles = new Map<string, TileView>();
  /** Called when tiles come or go, for what is placed over them. */
  onChange?: () => void;
  private readonly pending = new Set<string>();
  /** Tiles that could not be downloaded, and when to try again. */
  private readonly failed = new Map<string, number>();
  private readonly known: Set<string>;
  private readonly grid = createTerrainGrid();
  readonly library = createLibrary();
  private readonly ground: GroundUniforms;
  private readonly water: MeshStandardMaterial;
  private readonly landscapeMaterials: MeshStandardMaterial[] = [];
  private readonly plain = new Map<string, Mesh>();
  private plainMaterial?: MeshStandardMaterial;
  private mode: GroundMode = "map";
  private window = { x: Infinity, z: Infinity, size: WINDOW, busy: false, mode: "map" as GroundMode };
  private painting = 0;
  private landscape?: { heights: Float32Array; side: number; step: number; x: number; z: number };
  private disposed = false;

  constructor(
    scene: Scene,
    private readonly info: WorldInfo,
    private readonly client: WorldClient,
    private readonly shared: SharedUniforms,
    private quality: Quality,
    private readonly anisotropy: number,
  ) {
    this.known = new Set(info.tiles.map(([col, row]) => tileKey(col, row)));
    const { city } = info;
    this.ground = createGroundUniforms(new Vector4(city.x, city.z, city.width, city.depth));
    this.water = createWaterMaterial(shared);
    scene.add(this.group);
  }

  get loading(): number {
    return this.pending.size;
  }

  setQuality(quality: Quality): void {
    this.quality = quality;
    this.window.x = Infinity;
  }

  setMode(mode: GroundMode): void {
    this.mode = mode;
    this.shared.uPhoto.value = mode === "photo" ? 1 : 0;
  }

  /** The picture of the whole city and the hills around it. */
  async loadBackdrop(): Promise<void> {
    const loader = new TextureLoader();
    const picture = async (url: string): Promise<Texture> => {
      const texture = await loader.loadAsync(url);
      texture.flipY = false;
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = this.anisotropy;
      texture.needsUpdate = true;
      return texture;
    };
    const [overview, file] = await Promise.all([
      picture("/world/overview.webp"),
      load<{ side: number }>("/world/landscape.bin"),
    ]);
    if (this.disposed) return overview.dispose();
    this.ground.uOverview.value = overview;
    const { landscape, city, medinaAzahara, baseHeight, lowHeight } = this.info;
    const { side } = file.meta;
    const heights = Float32Array.from(file.arrays.heights, (v) => v / 100 + lowHeight - baseHeight);
    this.landscape = { heights, side, step: landscape.step, x: landscape.x, z: landscape.z };
    const holes = [city, medinaAzahara].map((box) => new Vector4(box.x, box.z, box.width, box.depth));
    const { photos, size } = landscape;
    const squares = (side - 1) / photos;
    const jobs: Promise<void>[] = [];
    for (let row = 0; row < photos; row++) {
      for (let col = 0; col < photos; col++) {
        const span = size / photos;
        const box = new Vector4(landscape.x + col * span, landscape.z + row * span, span, span);
        const photo = { value: null as Texture | null };
        const material = createLandscapeMaterial(this.shared, photo, box, holes);
        this.landscapeMaterials.push(material);
        const mesh = new Mesh(
          createHills(heights, side, landscape.step, col * squares, row * squares, squares),
          material,
        );
        mesh.position.set(box.x, 0, box.y);
        mesh.visible = false;
        this.group.add(mesh);
        jobs.push(
          picture(`/world/landscape/${col}_${row}.webp`).then((texture) => {
            photo.value = texture;
            mesh.visible = true;
          }),
        );
      }
    }
    this.spreadPlain();
    await Promise.allSettled(jobs);
  }

  /** The photographed materials of walls and ground. */
  async loadMaterials(): Promise<void> {
    const { materials } = this.quality;
    if (materials) await loadLibrary(this.library, this.client, materials, this.anisotropy);
  }

  private get rich(): boolean {
    return this.quality.materials > 0;
  }

  /** How lit the streets are at night. */
  async loadLights(): Promise<void> {
    const { city } = this.info;
    const picture = await this.client.lights(city, 3000);
    if (this.disposed) return picture.close();
    const texture = groundTexture(picture, 1);
    texture.colorSpace = NoColorSpace;
    this.shared.uLights.value = texture;
    this.shared.uLightsBox.value.set(city.x, city.z, city.width, city.depth);
  }

  /** A rough ground under every tile, seen until the good one loads. */
  private spreadPlain(): void {
    const picture: TilePicture = { uTileMap: { value: null }, uTileBox: { value: new Vector4(0, 0, 1, 0) } };
    this.plainMaterial = createGroundMaterial(this.shared, this.ground, picture, this.library, false);
    for (const [col, row] of this.info.tiles) {
      const mesh = new Mesh(this.plainGeometry(col, row), this.plainMaterial);
      mesh.position.set(col * TILE_SIZE, 0, row * TILE_SIZE);
      mesh.visible = !this.tiles.has(tileKey(col, row));
      this.group.add(mesh);
      this.plain.set(tileKey(col, row), mesh);
    }
  }

  private plainGeometry(col: number, row: number): BufferGeometry {
    const [count, step] = [11, TILE_SIZE / 10];
    const position = new Float32Array(count * count * 3);
    for (let i = 0; i < count * count; i++) {
      const [x, z] = [(i % count) * step, Math.floor(i / count) * step];
      position.set([x, this.hillAt(col * TILE_SIZE + x, row * TILE_SIZE + z) - 1, z], i * 3);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(position, 3));
    geometry.setAttribute("height", new BufferAttribute(new Float32Array(count * count), 1));
    geometry.setIndex(gridIndex(count));
    geometry.computeVertexNormals();
    return geometry;
  }

  /** The height of the hills outside the city. */
  hillAt(x: number, z: number): number {
    if (!this.landscape) return 20;
    const { heights, side, step } = this.landscape;
    const gx = Math.min(Math.max((x - this.landscape.x) / step, 0), side - 1.001);
    const gz = Math.min(Math.max((z - this.landscape.z) / step, 0), side - 1.001);
    const [col, row] = [Math.floor(gx), Math.floor(gz)];
    const [fx, fz] = [gx - col, gz - row];
    const at = row * side + col;
    const north = heights[at] * (1 - fx) + heights[at + 1] * fx;
    const south = heights[at + side] * (1 - fx) + heights[at + side + 1] * fx;
    return north * (1 - fz) + south * fz;
  }

  /** Loads what is missing around a point and drops what is too far. Call a few times per second. */
  update(focus: Vector3, height: number, fine: boolean): void {
    const reach = height > 60 ? this.quality.far : this.quality.near;
    const wanted: { col: number; row: number; distance: number }[] = [];
    for (const [col, row] of this.info.tiles) {
      const distance = distanceToTile(focus, col, row);
      if (distance < reach) wanted.push({ col, row, distance });
    }
    wanted.sort((a, b) => a.distance - b.distance);
    for (const { col, row, distance } of wanted) {
      const key = tileKey(col, row);
      const view = this.tiles.get(key);
      if (!view) {
        const resting = (this.failed.get(key) ?? 0) > performance.now();
        if (!resting && !this.pending.has(key) && this.pending.size < this.client.capacity)
          void this.loadTile(col, row);
      } else if (
        distance < 900 &&
        view.painted !== this.mode &&
        view.painted !== "painting" &&
        this.painting < 2
      ) {
        void this.paintTile(view);
      }
    }
    for (const view of this.tiles.values()) {
      const distance = distanceToTile(focus, view.col, view.row);
      if (distance > Math.max(reach, this.quality.near) + 500) this.drop(view);
      else if (distance > 1500 && view.painted && view.painted !== "painting") this.unpaint(view);
    }
    this.updateWindow(focus, height, fine);
  }

  /** How much of what surrounds a point is on the scene, 0 to 1. */
  readiness(focus: { x: number; z: number }): number {
    const reach = Math.min(420, this.quality.near);
    const near = this.info.tiles.filter(([col, row]) => distanceToTile(focus, col, row) < reach);
    if (!near.length) return 1;
    return near.filter(([col, row]) => this.tiles.has(tileKey(col, row))).length / near.length;
  }

  has(x: number, z: number): boolean {
    return this.tiles.has(tileKey(Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE)));
  }

  /** Whether the pipeline made a tile there, loaded or not. */
  exists(x: number, z: number): boolean {
    return this.known.has(tileKey(Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE)));
  }

  private async loadTile(col: number, row: number): Promise<void> {
    const key = tileKey(col, row);
    this.pending.add(key);
    try {
      const data = await this.client.build(col, row);
      if (!this.disposed) this.show(col, row, data);
    } catch (error) {
      this.failed.set(key, performance.now() + 8000);
      if (!this.disposed) console.warn(`Tile ${key} failed`, error);
    } finally {
      this.pending.delete(key);
    }
  }

  private show(col: number, row: number, data: LoadedTile): void {
    const group = new Group();
    group.position.set(col * TILE_SIZE, 0, row * TILE_SIZE);
    const picture: TilePicture = {
      uTileMap: { value: null },
      uTileBox: { value: new Vector4(col * TILE_SIZE, row * TILE_SIZE, TILE_SIZE, 0) },
    };
    const { library, rich } = this;
    const looks = looksTexture(data.looks);
    const groundMaterial = createGroundMaterial(this.shared, this.ground, picture, library, rich);
    const facade = createFacadeMaterial(this.shared, {
      library,
      rich,
      detail: this.quality.detail,
      picture,
      looks,
    });
    const terrain = new Mesh(terrainGeometry(this.grid, data), groundMaterial);
    terrain.receiveShadow = true;
    group.add(terrain);
    if (data.solid) {
      const geometry = solidGeometry(data.solid);
      geometry.computeBoundingSphere();
      const solid = new Mesh(geometry, facade);
      solid.scale.setScalar(UNIT);
      solid.castShadow = true;
      solid.receiveShadow = true;
      group.add(solid);
    }
    if (data.water) {
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(data.water.position, 3));
      geometry.setIndex(new BufferAttribute(data.water.index, 1));
      const normals = new Float32Array(data.water.position.length);
      for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
      geometry.setAttribute("normal", new BufferAttribute(normals, 3));
      // earcut's triangles may look down.
      this.water.side = 2;
      const water = new Mesh(geometry, this.water);
      water.receiveShadow = true;
      group.add(water);
    }
    group.traverse((child) => {
      child.matrixAutoUpdate = false;
      child.updateMatrix();
    });
    this.group.add(group);
    group.updateMatrixWorld(true);
    const view: TileView = {
      col,
      row,
      data,
      group,
      picture,
      looks,
      materials: [groundMaterial, facade],
      painted: "",
    };
    this.tiles.set(tileKey(col, row), view);
    this.showPlain(col, row, false);
    this.onChange?.();
  }

  private showPlain(col: number, row: number, visible: boolean): void {
    const mesh = this.plain.get(tileKey(col, row));
    if (mesh) mesh.visible = visible;
  }

  private async paintTile(view: TileView): Promise<void> {
    const mode = this.mode;
    view.painted = "painting";
    this.painting += 1;
    try {
      const box = view.picture.uTileBox.value;
      const picture = await this.client.paint(
        { x: box.x, z: box.y, size: TILE_SIZE },
        this.quality.tilePixels,
        mode,
      );
      if (!this.tiles.has(tileKey(view.col, view.row))) return picture.close();
      view.picture.uTileMap.value?.dispose();
      view.picture.uTileMap.value = groundTexture(picture, this.anisotropy);
      box.w = 1;
      view.painted = mode;
    } catch {
      view.painted = "";
    } finally {
      this.painting -= 1;
    }
  }

  private unpaint(view: TileView): void {
    view.picture.uTileMap.value?.dispose();
    view.picture.uTileMap.value = null;
    view.picture.uTileBox.value.w = 0;
    view.painted = "";
  }

  /** The sharp ground around the player, painted again when they get near its edge. */
  private updateWindow(focus: Vector3, height: number, fine: boolean): void {
    const { window } = this;
    if (window.busy || height > 220) return;
    const size = height > 60 ? WINDOW * 2 : WINDOW;
    const away = Math.max(Math.abs(focus.x - window.x), Math.abs(focus.z - window.z));
    if (away < window.size * 0.16 && window.mode === this.mode && window.size === size) return;
    window.busy = true;
    const mode = this.mode;
    const x = Math.round(focus.x / 8) * 8;
    const z = Math.round(focus.z / 8) * 8;
    const patch = { x: x - size / 2, z: z - size / 2, size };
    const { windowPixels } = this.quality;
    Promise.all([
      this.client.paint(patch, windowPixels, mode, fine),
      this.rich ? this.client.paintStuff(patch, windowPixels / 2) : null,
    ])
      .then(([picture, stuff]) => {
        if (this.disposed) {
          stuff?.close();
          return picture.close();
        }
        this.ground.uWindowMap.value?.dispose();
        this.ground.uWindowMap.value = groundTexture(picture, this.anisotropy);
        if (stuff) {
          this.ground.uWindowStuff.value?.dispose();
          const texture = groundTexture(stuff, 1);
          texture.colorSpace = NoColorSpace;
          texture.generateMipmaps = false;
          texture.minFilter = LinearFilter;
          this.ground.uWindowStuff.value = texture;
        }
        this.ground.uWindow.value.set(x - size / 2, z - size / 2, size, 1);
        Object.assign(window, { x, z, mode, size });
      })
      .catch((error: unknown) => console.warn("Ground not painted", error))
      .finally(() => (window.busy = false));
  }

  private drop(view: TileView): void {
    this.tiles.delete(tileKey(view.col, view.row));
    this.showPlain(view.col, view.row, true);
    this.group.remove(view.group);
    this.unpaint(view);
    view.group.traverse((child) => {
      if (child instanceof Mesh) (child.geometry as BufferGeometry).dispose();
    });
    for (const material of view.materials) material.dispose();
    view.looks.dispose();
    this.onChange?.();
  }

  dispose(): void {
    this.disposed = true;
    for (const view of [...this.tiles.values()]) this.drop(view);
    for (const material of this.landscapeMaterials) material.dispose();
    this.ground.uOverview.value?.dispose();
    this.ground.uWindowMap.value?.dispose();
    this.ground.uWindowStuff.value?.dispose();
    this.library.uColours.value.dispose();
    this.library.uReliefs.value.dispose();
    this.shared.uLights.value?.dispose();
    this.plainMaterial?.dispose();
    for (const mesh of this.plain.values()) mesh.geometry.dispose();
    this.water.dispose();
  }
}

export function distanceToTile(point: { x: number; z: number }, col: number, row: number): number {
  const dx = Math.max(col * TILE_SIZE - point.x, 0, point.x - (col + 1) * TILE_SIZE);
  const dz = Math.max(row * TILE_SIZE - point.z, 0, point.z - (row + 1) * TILE_SIZE);
  return Math.hypot(dx, dz);
}

interface TerrainGrid {
  position: BufferAttribute;
  index: BufferAttribute;
  /** The vertex of the grid each vertex takes its height from. */
  source: Uint16Array;
}

/** The flat grid every tile's terrain shares, with a skirt that hides the cracks between tiles. */
function createTerrainGrid(): TerrainGrid {
  const side = TERRAIN_SIDE;
  const rim: number[] = [];
  for (let i = 0; i < side - 1; i++) rim.push(i);
  for (let i = 0; i < side - 1; i++) rim.push(i * side + side - 1);
  for (let i = side - 1; i > 0; i--) rim.push((side - 1) * side + i);
  for (let i = side - 1; i > 0; i--) rim.push(i * side);
  const position = new Float32Array((side * side + rim.length) * 3);
  const source = new Uint16Array(side * side + rim.length);
  for (let i = 0; i < side * side; i++) {
    position.set([(i % side) * TERRAIN_STEP, 0, Math.floor(i / side) * TERRAIN_STEP], i * 3);
    source[i] = i;
  }
  rim.forEach((at, i) => {
    position.set(
      [(at % side) * TERRAIN_STEP, -4, Math.floor(at / side) * TERRAIN_STEP],
      (side * side + i) * 3,
    );
    source[side * side + i] = at;
  });
  const index: number[] = [];
  for (let row = 0; row < side - 1; row++) {
    for (let col = 0; col < side - 1; col++) {
      const nw = row * side + col;
      const [ne, sw, se] = [nw + 1, nw + side, nw + side + 1];
      index.push(nw, sw, ne, ne, sw, se);
    }
  }
  rim.forEach((at, i) => {
    const next = (i + 1) % rim.length;
    const [low, lowNext] = [side * side + i, side * side + next];
    index.push(at, rim[next], low, rim[next], lowNext, low);
  });
  return {
    position: new BufferAttribute(position, 3),
    index: new BufferAttribute(Uint16Array.from(index), 1),
    source,
  };
}

function terrainGeometry(grid: TerrainGrid, data: LoadedTile): BufferGeometry {
  const height = Float32Array.from(grid.source, (at) => data.heights[at]);
  const normal = new Int8Array(grid.source.length * 4);
  grid.source.forEach((at, i) => normal.set(data.normals.subarray(at * 4, at * 4 + 4), i * 4));
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", grid.position);
  geometry.setAttribute("height", new BufferAttribute(height, 1));
  geometry.setAttribute("normal", new BufferAttribute(normal, 4, true));
  geometry.setIndex(grid.index);
  const low = height.reduce((a, b) => Math.min(a, b), Infinity);
  const high = height.reduce((a, b) => Math.max(a, b), -Infinity);
  const half = TILE_SIZE / 2;
  geometry.boundingSphere = new Sphere(
    new Vector3(half, (low + high) / 2, half),
    Math.hypot(half, half, (high - low) / 2 + 4),
  );
  return geometry;
}

/** A square of the hills, from their heights every 100 m. */
function createHills(
  heights: Float32Array,
  side: number,
  step: number,
  col: number,
  row: number,
  squares: number,
): BufferGeometry {
  const count = squares + 1;
  const position = new Float32Array(count * count * 3);
  for (let i = 0; i < count * count; i++) {
    const [x, z] = [i % count, Math.floor(i / count)];
    position.set([x * step, heights[(row + z) * side + col + x], z * step], i * 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setIndex(gridIndex(count));
  geometry.computeVertexNormals();
  return geometry;
}

/** The triangles of a square grid with `count` points on a side. */
function gridIndex(count: number): number[] {
  const index: number[] = [];
  for (let z = 0; z < count - 1; z++) {
    for (let x = 0; x < count - 1; x++) {
      const nw = z * count + x;
      index.push(nw, nw + count, nw + 1, nw + 1, nw + count, nw + count + 1);
    }
  }
  return index;
}
