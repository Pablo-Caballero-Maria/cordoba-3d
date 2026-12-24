/**
 * Paints the ground seen from above on a canvas: the aerial photo at the bottom and, over it, parks,
 * pavements, streets with their markings and zebra crossings. Runs in a worker.
 */
import { UNIT, TILE_SIZE } from "./constants";
import type { WorldArray } from "./format";
import type { Box } from "./info";
import { Paving, Prop, Style, Surface, Way } from "./styles";
import { HEAD, type Tile } from "./tile";

/** A square of ground: its north-west corner and side, in metres. */
export interface Patch {
  x: number;
  z: number;
  size: number;
}

/** The aerial photo as it is, once the pipeline has bared its ground, or a drawing of the streets over it. */
export type GroundMode = "real" | "drawn";

export type Canvas2D = OffscreenCanvasRenderingContext2D;

/** The photo has no haze or shadows: the colours only gather its grain and hide the cars and people in it. */
const AREA_COLOURS: Record<number, [colour: string, alpha: number]> = {
  [Surface.Grass]: ["#7d9449", 0.3],
  [Surface.Park]: ["#728c46", 0.22],
  [Surface.Wood]: ["#5c7040", 0.18],
  [Surface.Dirt]: ["#c2a67c", 0.4],
  [Surface.Plaza]: ["#cbbfab", 0.55],
  [Surface.Parking]: ["#807d79", 0.75],
  [Surface.Pitch]: ["#5f9a45", 0.45],
  [Surface.Court]: ["#a9603f", 0.45],
  [Surface.Playground]: ["#c98f5c", 0.5],
  [Surface.Pool]: ["#52bfe0", 1],
  [Surface.Water]: ["#4a93a3", 1],
  [Surface.Farm]: ["#b5a067", 0.08],
  [Surface.Flowers]: ["#96824f", 0.35],
  [Surface.Concrete]: ["#bdb4a6", 0.3],
  [Surface.Waste]: ["#b9a27c", 0.1],
  [Surface.Cemetery]: ["#bcb49c", 0.18],
  [Surface.Ballast]: ["#94897c", 0.45],
  [Surface.Setts]: ["#a39c90", 0.55],
  [Surface.Pebbles]: ["#b1a58f", 0.55],
};

const PAVEMENT = "#bdb3a4";
const PAVINGS: Record<number, string> = {
  [Paving.Asphalt]: "#84817d",
  [Paving.Slabs]: "#beb3a2",
  [Paving.Setts]: "#a19a8e",
  [Paving.Pebbles]: "#aea28d",
  [Paving.Earth]: "#bfa67f",
};

export interface StreetPaint {
  way: number;
  width: number;
  lanes: number;
  oneway: boolean;
  paving: number;
  first: number;
  count: number;
}

export const DRIVEN = new Set<number>([
  Way.Primary,
  Way.Secondary,
  Way.Tertiary,
  Way.Residential,
  Way.Motorway,
]);

export function streetsOf(tile: Tile): StreetPaint[] {
  const streets: StreetPaint[] = [];
  let first = 0;
  for (let i = 0; i < tile.streetLength.length; i++) {
    const [way, width, lanes, flags] = tile.streetHead.subarray(i * 4, i * 4 + 4);
    const count = tile.streetLength[i];
    // Bridges have their own deck.
    if (!(flags & 4)) {
      streets.push({
        way,
        width: width / 5,
        lanes,
        oneway: !!(flags & 1),
        paving: flags >> 3,
        first,
        count,
      });
    }
    first += count;
  }
  // The most important streets are painted last, over the ends of the others.
  return streets.sort((a, b) => b.way - a.way);
}

/** Traces some rings of int16 pairs. */
export function trace(pen: Canvas2D, plan: Int16Array, first: number, count: number, close: boolean): void {
  pen.moveTo(plan[first * 2], plan[first * 2 + 1]);
  for (let i = 1; i < count; i++) pen.lineTo(plan[(first + i) * 2], plan[(first + i) * 2 + 1]);
  if (close) pen.closePath();
}

function paintAreas(pen: Canvas2D, tile: Tile): void {
  let ring = 0;
  let point = 0;
  for (let area = 0; area < tile.areaHead.length / 2; area++) {
    const surface = tile.areaHead[area * 2];
    const rings = tile.areaHead[area * 2 + 1];
    pen.beginPath();
    for (let r = 0; r < rings; r++) {
      const count = tile.areaRing[ring++];
      trace(pen, tile.areaPlan, point, count, true);
      point += count;
    }
    const [colour, alpha] = AREA_COLOURS[surface] ?? [PAVEMENT, 0.5];
    pen.globalAlpha = alpha;
    pen.fillStyle = colour;
    pen.fill("evenodd");
    pen.globalAlpha = 1;
    if (surface === Surface.Pool || surface === Surface.Water) {
      pen.strokeStyle = "#e8e0d2";
      pen.lineWidth = 0.5 / UNIT;
      pen.stroke();
    }
    if (surface === Surface.Pitch || surface === Surface.Court) {
      pen.strokeStyle = "rgba(255,255,255,0.75)";
      pen.lineWidth = 0.18 / UNIT;
      pen.stroke();
    }
  }
}

/** The outlines of the buildings: those that touch the street, and the villas and sheds with their own plot. */
export function outlines(tile: Tile): [Path2D, Path2D] {
  let ring = 0;
  let point = 0;
  const groups: [Path2D, Path2D] = [new Path2D(), new Path2D()];
  for (let volume = 0; volume < tile.volumeOwner.length; volume++) {
    const style = tile.volumeHead[volume * HEAD + 1];
    const rings = tile.volumeHead[volume * HEAD + 4];
    const path = groups[style === Style.Villa || style === Style.Industrial ? 1 : 0];
    for (let r = 0; r < rings; r++) {
      const count = tile.ringLength[ring++];
      path.moveTo(tile.ringPlan[point * 2], tile.ringPlan[point * 2 + 1]);
      for (let i = 1; i < count; i++)
        path.lineTo(tile.ringPlan[(point + i) * 2], tile.ringPlan[(point + i) * 2 + 1]);
      path.closePath();
      point += count;
    }
  }
  return groups;
}

/**
 * What is between the buildings of a street: first a plain grey that hides the shadows and the cars of the
 * photo, then the pavement next to the walls.
 */
function paintAprons(pen: Canvas2D, tile: Tile, step: "streets" | "pavements"): void {
  const groups = outlines(tile);
  pen.lineJoin = "round";
  if (step === "streets") {
    pen.strokeStyle = "#a59d92";
    for (const [width, alpha] of [
      [44, 0.18],
      [30, 0.35],
    ]) {
      pen.globalAlpha = alpha;
      pen.lineWidth = width / UNIT;
      pen.stroke(groups[0]);
    }
    pen.globalAlpha = 1;
    return;
  }
  pen.strokeStyle = PAVEMENT;
  pen.fillStyle = PAVEMENT;
  pen.lineWidth = 1.8 / UNIT;
  pen.stroke(groups[1]);
  pen.lineWidth = 7 / UNIT;
  pen.stroke(groups[0]);
  pen.fill(groups[0]);
}

export function strokeStreet(pen: Canvas2D, tile: Tile, street: StreetPaint, width: number): void {
  pen.beginPath();
  trace(pen, tile.streetPlan, street.first, street.count, false);
  pen.lineWidth = width / UNIT;
  pen.stroke();
}

function paintStreets(pen: Canvas2D, tile: Tile, detailed: boolean): void {
  const streets = streetsOf(tile);
  pen.lineCap = "round";
  pen.lineJoin = "round";
  pen.strokeStyle = PAVEMENT;
  for (const street of streets) {
    if (street.way <= Way.Living && street.way !== Way.Motorway)
      strokeStreet(pen, tile, street, street.width + 4.2);
  }
  // The kerb: a line of pale stone and, below it, the dirt of the gutter.
  const driven = streets.filter(({ way }) => DRIVEN.has(way));
  if (detailed) {
    for (const [colour, extra] of [
      ["#8d857a", 0.62],
      ["#cfc7ba", 0.54],
      ["#5f5b56", 0.2],
    ] as const) {
      pen.strokeStyle = colour;
      for (const street of driven) strokeStreet(pen, tile, street, street.width + extra);
    }
  }
  for (const street of streets) {
    if (street.way === Way.Rail) {
      pen.strokeStyle = "#8d8276";
      strokeStreet(pen, tile, street, 3.4);
      pen.lineCap = "butt";
      pen.setLineDash([0.25 / UNIT, 0.4 / UNIT]);
      pen.strokeStyle = "#5d544b";
      strokeStreet(pen, tile, street, 2.4);
      pen.setLineDash([]);
      pen.lineCap = "round";
      continue;
    }
    pen.strokeStyle =
      street.way === Way.Cycleway
        ? "#a5604b"
        : street.way === Way.Path
          ? "rgba(190,163,122,0.8)"
          : PAVINGS[street.paving];
    strokeStreet(pen, tile, street, street.width);
  }
  if (detailed) paintMarkings(pen, tile, streets);
}

/** The white lines between lanes. */
function paintMarkings(pen: Canvas2D, tile: Tile, streets: StreetPaint[]): void {
  pen.lineCap = "butt";
  pen.strokeStyle = "rgba(240,238,230,0.85)";
  for (const street of streets) {
    if (street.way > Way.Tertiary || street.paving !== Paving.Asphalt || street.lanes < 2) continue;
    if (!street.oneway && street.lanes === 2) {
      pen.setLineDash([2.5 / UNIT, 3 / UNIT]);
      strokeStreet(pen, tile, street, 0.13);
      pen.setLineDash([]);
      continue;
    }
    const lane = street.width / street.lanes;
    for (let line = 1; line < street.lanes; line++) {
      const centre = !street.oneway && line === street.lanes / 2;
      pen.setLineDash(centre ? [] : [2.5 / UNIT, 4 / UNIT]);
      pen.lineWidth = 0.13 / UNIT;
      offsetLine(pen, tile.streetPlan, street, (line * lane - street.width / 2) / UNIT);
    }
    pen.setLineDash([]);
  }
}

/** Strokes a line parallel to a street. */
function offsetLine(pen: Canvas2D, plan: Int16Array, street: StreetPaint, offset: number): void {
  pen.beginPath();
  for (let i = 0; i < street.count; i++) {
    const at = (street.first + i) * 2;
    const before = i > 0 ? at - 2 : at;
    const after = i + 1 < street.count ? at + 2 : at;
    const dx = plan[after] - plan[before];
    const dz = plan[after + 1] - plan[before + 1];
    const length = Math.hypot(dx, dz) || 1;
    const x = plan[at] - (dz / length) * offset;
    const z = plan[at + 1] + (dx / length) * offset;
    if (i === 0) pen.moveTo(x, z);
    else pen.lineTo(x, z);
  }
  pen.stroke();
}

/** Zebra crossings: bars along the street, side by side across it. */
function paintCrossings(pen: Canvas2D, tile: Tile): void {
  pen.fillStyle = "rgba(244,242,235,0.92)";
  for (let i = 0; i < tile.propHead.length / 3; i++) {
    if (tile.propHead[i * 3] !== Prop.Crossing) continue;
    const angle = (tile.propHead[i * 3 + 1] / 256) * Math.PI * 2;
    const width = tile.propHead[i * 3 + 2] / 10 / UNIT;
    pen.save();
    pen.translate(tile.propPlan[i * 2], tile.propPlan[i * 2 + 1]);
    // An angle of 0 looks to the south: turn the canvas so that its y axis follows the street.
    pen.rotate(-angle);
    const bar = 0.5 / UNIT;
    for (let x = -width / 2 + bar / 2; x + bar <= width / 2; x += bar * 2) {
      pen.fillRect(x, -1.7 / UNIT, bar, 3.4 / UNIT);
    }
    pen.restore();
  }
}

/** The ground under the roofs on posts: the photo only has their top. */
function paintShelters(pen: Canvas2D, tile: Tile): void {
  const under = new Path2D();
  let ring = 0;
  let point = 0;
  for (let volume = 0; volume < tile.volumeOwner.length; volume++) {
    const [rings, floating] = tile.volumeHead.subarray(volume * HEAD + 4, volume * HEAD + 6);
    for (let r = 0; r < rings; r++) {
      const count = tile.ringLength[ring++];
      for (let i = 0; i < count && floating; i++) {
        const at = (point + i) * 2;
        if (i === 0) under.moveTo(tile.ringPlan[at], tile.ringPlan[at + 1]);
        else under.lineTo(tile.ringPlan[at], tile.ringPlan[at + 1]);
      }
      if (floating) under.closePath();
      point += count;
    }
  }
  pen.fillStyle = PAVINGS[Paving.Asphalt];
  pen.fill(under);
}

/** Puts the photo back where the buildings are, for their roofs to wear it. */
function paintRoofs(pen: Canvas2D, tile: Tile, photo: CanvasImageSource): void {
  pen.save();
  const all = new Path2D();
  for (const group of outlines(tile)) all.addPath(group);
  pen.clip(all);
  pen.drawImage(photo, 0, 0, TILE_SIZE / UNIT, TILE_SIZE / UNIT);
  pen.restore();
}

/**
 * Paints a patch from the tiles it touches. `photos` are their aerial pictures, if they have loaded. With `roofs`
 * the buildings show their photo too; without it, the pavement goes on under them.
 */
export function paintGround(
  pen: Canvas2D,
  patch: Patch,
  pixels: number,
  tiles: readonly Tile[],
  photos: readonly (CanvasImageSource | null)[],
  mode: GroundMode,
  roofs = false,
): void {
  const scale = pixels / patch.size;
  const detailed = scale > 1.5;

  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.fillStyle = "#a89a7f";
  pen.fillRect(0, 0, pixels, pixels);
  pen.imageSmoothingQuality = "high";
  const corner = (tile: Tile): [number, number] => [
    (tile.col * TILE_SIZE - patch.x) * scale,
    (tile.row * TILE_SIZE - patch.z) * scale,
  ];
  tiles.forEach((tile, i) => {
    const photo = photos[i];
    if (photo) pen.drawImage(photo, ...corner(tile), TILE_SIZE * scale + 0.5, TILE_SIZE * scale + 0.5);
  });
  const passes: ((tile: Tile) => void)[] =
    mode === "real"
      ? // The roofs wear the picture of the whole tile; the one around the player is only for the ground.
        roofs
        ? []
        : [(tile) => paintShelters(pen, tile)]
      : [
          (tile) => paintAprons(pen, tile, "streets"),
          (tile) => paintAprons(pen, tile, "pavements"),
          (tile) => paintAreas(pen, tile),
          (tile) => paintStreets(pen, tile, detailed),
          (tile) => (detailed ? paintCrossings(pen, tile) : undefined),
        ];
  if (roofs && mode === "drawn") {
    passes.push((tile) => {
      const photo = photos[tiles.indexOf(tile)];
      if (photo) paintRoofs(pen, tile, photo);
    });
  }
  for (const pass of passes) {
    for (const tile of tiles) {
      const [x, z] = corner(tile);
      pen.setTransform(scale * UNIT, 0, 0, scale * UNIT, x, z);
      pass(tile);
    }
  }
  pen.setTransform(1, 0, 0, 1, 0, 0);
}

/** Paints the glow of the street lamps along every street: wide and faint, then narrow and bright. */
export function paintLights(
  pen: Canvas2D,
  city: Box,
  pixels: number,
  networks: readonly Record<string, WorldArray>[],
): void {
  const scale = pixels / city.width;
  pen.fillStyle = "#000";
  pen.fillRect(0, 0, pixels, Math.round(city.depth * scale));
  // The plan of the networks is in decimetres.
  pen.setTransform(scale / 10, 0, 0, scale / 10, -city.x * scale, -city.z * scale);
  pen.globalCompositeOperation = "lighten";
  pen.lineCap = "round";
  pen.lineJoin = "round";
  const paths = networks.flatMap(({ edgePlan, edgeHead, edgeLength }) => {
    // Avenues shine more than alleys.
    const [bright, dim] = [new Path2D(), new Path2D()];
    let first = 0;
    edgeLength.forEach((count: number, i: number) => {
      const way = edgeHead[i * 3];
      const path = way <= Way.Tertiary ? bright : dim;
      // The tracks of the hills have no lamps.
      if (way !== Way.Path) {
        path.moveTo(edgePlan[first * 2], edgePlan[first * 2 + 1]);
        for (let k = first + 1; k < first + count; k++) path.lineTo(edgePlan[k * 2], edgePlan[k * 2 + 1]);
      }
      first += count;
    });
    return [
      { path: bright, gain: 1, wide: 1.5 },
      { path: dim, gain: 0.62, wide: 1 },
    ];
  });
  for (const [width, level] of [
    [34, 0.16],
    [24, 0.32],
    [15, 0.55],
    [8, 0.85],
  ]) {
    for (const { path, gain, wide } of paths) {
      const shade = Math.round(level * gain * 255);
      pen.strokeStyle = `rgb(${shade},${shade},${shade})`;
      pen.lineWidth = width * wide * 10;
      pen.stroke(path);
    }
  }
  pen.globalCompositeOperation = "source-over";
  pen.setTransform(1, 0, 0, 1, 0, 0);
}
