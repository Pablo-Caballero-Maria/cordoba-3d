/**
 * What the ground is made of, seen from above: the same shapes as in paint.ts, but each colour is a material.
 * Every material is a corner of the cube of colours, so that the graphics card can blend the picture and the
 * nearest corner still says which one it is.
 */
import { UNIT, TILE_SIZE } from "./constants";
import {
  DRIVEN,
  outlines,
  streetsOf,
  strokeStreet,
  trace,
  type Canvas2D,
  type Patch,
  type StreetPaint,
} from "./paint";
import { Paving, Surface, Way } from "./styles";
import type { Tile } from "./tile";

/** The number of each corner: 1 for red, 2 for green and 4 for blue. */
export const GroundStuff = {
  /** Earth or grass: the photo's colour tells which. */
  Photo: 0,
  Asphalt: 1,
  Slabs: 2,
  Setts: 3,
  Grass: 4,
  Pebbles: 5,
  Gravel: 6,
  Paving: 7,
} as const;

export const stuffColour = (stuff: number): string =>
  `rgb(${stuff & 1 ? 255 : 0},${stuff & 2 ? 255 : 0},${stuff & 4 ? 255 : 0})`;

const AREAS: Partial<Record<number, number>> = {
  [Surface.Grass]: GroundStuff.Grass,
  [Surface.Pitch]: GroundStuff.Grass,
  [Surface.Dirt]: GroundStuff.Gravel,
  [Surface.Playground]: GroundStuff.Gravel,
  [Surface.Ballast]: GroundStuff.Gravel,
  [Surface.Plaza]: GroundStuff.Slabs,
  [Surface.Setts]: GroundStuff.Setts,
  [Surface.Pebbles]: GroundStuff.Pebbles,
  [Surface.Parking]: GroundStuff.Asphalt,
  [Surface.Court]: GroundStuff.Asphalt,
  [Surface.Concrete]: GroundStuff.Asphalt,
  [Surface.Pool]: GroundStuff.Asphalt,
  // The bed of the fountains: whatever it is, nothing grows there.
  [Surface.Water]: GroundStuff.Asphalt,
};

const PAVINGS: Record<number, number> = {
  [Paving.Asphalt]: GroundStuff.Asphalt,
  [Paving.Slabs]: GroundStuff.Slabs,
  [Paving.Setts]: GroundStuff.Setts,
  [Paving.Pebbles]: GroundStuff.Pebbles,
  [Paving.Earth]: GroundStuff.Gravel,
};

const stuffOf = (street: StreetPaint): number =>
  street.way === Way.Rail
    ? GroundStuff.Gravel
    : street.way === Way.Cycleway
      ? GroundStuff.Asphalt
      : (PAVINGS[street.paving] ?? GroundStuff.Asphalt);

function paintTile(pen: Canvas2D, tile: Tile): void {
  const pavement = stuffColour(GroundStuff.Paving);
  const [touching, apart] = outlines(tile);
  pen.lineJoin = "round";
  pen.lineCap = "round";
  pen.strokeStyle = stuffColour(GroundStuff.Asphalt);
  pen.lineWidth = 30 / UNIT;
  pen.stroke(touching);
  pen.strokeStyle = pavement;
  pen.fillStyle = pavement;
  pen.lineWidth = 7 / UNIT;
  pen.stroke(touching);
  pen.lineWidth = 1.8 / UNIT;
  pen.stroke(apart);
  let [ring, point] = [0, 0];
  for (let area = 0; area < tile.areaHead.length / 2; area++) {
    const stuff = AREAS[tile.areaHead[area * 2]] ?? GroundStuff.Photo;
    pen.beginPath();
    for (let r = 0; r < tile.areaHead[area * 2 + 1]; r++) {
      const count = tile.areaRing[ring++];
      trace(pen, tile.areaPlan, point, count, true);
      point += count;
    }
    pen.fillStyle = stuffColour(stuff);
    pen.fill("evenodd");
  }
  const streets = streetsOf(tile);
  pen.strokeStyle = pavement;
  for (const street of streets) {
    if (DRIVEN.has(street.way) || street.way === Way.Living)
      strokeStreet(pen, tile, street, street.width + 4.2);
  }
  for (const street of streets) {
    pen.strokeStyle = stuffColour(stuffOf(street));
    strokeStreet(pen, tile, street, street.way === Way.Rail ? 3.4 : street.width);
  }
}

export function paintStuff(pen: Canvas2D, patch: Patch, pixels: number, tiles: readonly Tile[]): void {
  const scale = pixels / patch.size;
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.fillStyle = "#000";
  pen.fillRect(0, 0, pixels, pixels);
  for (const tile of tiles) {
    const [x, z] = [(tile.col * TILE_SIZE - patch.x) * scale, (tile.row * TILE_SIZE - patch.z) * scale];
    pen.setTransform(scale * UNIT, 0, 0, scale * UNIT, x, z);
    paintTile(pen, tile);
  }
  pen.setTransform(1, 0, 0, 1, 0, 0);
}
