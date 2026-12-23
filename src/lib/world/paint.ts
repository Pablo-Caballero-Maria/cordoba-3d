/**
 * Paints the ground seen from above on a canvas: the aerial photo at the bottom and, over it, parks,
 * pavements, streets with their markings and zebra crossings. Runs in a worker.
 */
import { UNIT, TILE_SIZE } from "./constants";
import type { WorldArray } from "./format";
import type { Box } from "./info";
import { Prop, Style, Surface, Way } from "./styles";
import { HEAD, type Tile } from "./tile";

/** A square of ground: its north-west corner and side, in metres. */
export interface Patch {
  x: number;
  z: number;
  size: number;
}

export type GroundMode = "map" | "photo";

type Canvas2D = OffscreenCanvasRenderingContext2D;

const AREA_COLOURS: Record<number, [colour: string, alpha: number]> = {
  [Surface.Grass]: ["#7d9449", 0.7],
  [Surface.Park]: ["#728c46", 0.62],
  [Surface.Wood]: ["#5c7040", 0.45],
  [Surface.Dirt]: ["#c2a67c", 0.9],
  [Surface.Plaza]: ["#cbbfab", 0.96],
  [Surface.Parking]: ["#807d79", 0.95],
  [Surface.Pitch]: ["#5f9a45", 0.95],
  [Surface.Court]: ["#a9603f", 0.95],
  [Surface.Playground]: ["#c98f5c", 0.95],
  [Surface.Pool]: ["#52bfe0", 1],
  [Surface.Water]: ["#4a93a3", 1],
  [Surface.Farm]: ["#b5a067", 0.25],
  [Surface.Flowers]: ["#96824f", 0.85],
  [Surface.Concrete]: ["#bdb4a6", 0.6],
  [Surface.Waste]: ["#b9a27c", 0.35],
  [Surface.Cemetery]: ["#bcb49c", 0.5],
  [Surface.Ballast]: ["#94897c", 0.8],
};

const PAVEMENT = "#bdb3a4";
const ASPHALT = "#8b8884";
const COBBLES = "#b3a68f";
const PAVING = "#c6baa7";

interface StreetPaint {
  way: number;
  width: number;
  lanes: number;
  oneway: boolean;
  cobbled: boolean;
  first: number;
  count: number;
}

const DRIVEN = new Set<number>([Way.Primary, Way.Secondary, Way.Tertiary, Way.Residential, Way.Motorway]);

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
        cobbled: !!(flags & 2),
        first,
        count,
      });
    }
    first += count;
  }
  // The most important streets are painted last, over the ends of the others.
  return streets.sort((a, b) => b.way - a.way);
}

/** A small seamless picture of paving slabs or cobbles, 2 m wide. */
function pavingPattern(kind: "slabs" | "cobbles", scale: number): CanvasPattern | null {
  const side = Math.round(2 * scale);
  const canvas = new OffscreenCanvas(side, side);
  const pen = canvas.getContext("2d");
  if (!pen) return null;
  if (kind === "slabs") {
    pen.strokeStyle = "rgba(84,70,54,0.24)";
    pen.lineWidth = Math.max(1, scale * 0.05);
    const cell = side / 4;
    for (let row = 0; row < 4; row++) {
      pen.strokeRect(-1, row * cell, side + 2, cell);
      for (let col = 0; col < 3; col++) {
        const x = (col + (row % 2) / 2) * (side / 2);
        pen.beginPath();
        pen.moveTo(x, row * cell);
        pen.lineTo(x, (row + 1) * cell);
        pen.stroke();
      }
    }
  } else {
    const cells = 10;
    const cell = side / cells;
    for (let row = 0; row < cells; row++) {
      for (let col = 0; col < cells; col++) {
        const shade = ((row * 7 + col * 13 + row * col * 3) % 10) / 10;
        pen.fillStyle = `rgba(${shade > 0.5 ? "255,246,228" : "60,48,34"},${0.05 + shade * 0.12})`;
        pen.fillRect(col * cell + 0.5, row * cell + 0.5, cell - 1, cell - 1);
      }
    }
  }
  return pen.createPattern(canvas, "repeat");
}

/** Traces some rings of int16 pairs. */
function trace(pen: Canvas2D, plan: Int16Array, first: number, count: number, close: boolean): void {
  pen.moveTo(plan[first * 2], plan[first * 2 + 1]);
  for (let i = 1; i < count; i++) pen.lineTo(plan[(first + i) * 2], plan[(first + i) * 2 + 1]);
  if (close) pen.closePath();
}

function paintAreas(pen: Canvas2D, tile: Tile, slabs: CanvasPattern | null): void {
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
    if (surface === Surface.Plaza && slabs) {
      pen.fillStyle = slabs;
      pen.fill("evenodd");
    }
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

/**
 * What is between the buildings of a street: first a plain grey that hides the shadows and the cars of the
 * photo, then the pavement next to the walls.
 */
function paintAprons(pen: Canvas2D, tile: Tile, step: "streets" | "pavements"): void {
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
  pen.lineJoin = "round";
  if (step === "streets") {
    pen.strokeStyle = "#a59d92";
    for (const [width, alpha] of [
      [44, 0.45],
      [30, 0.7],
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

function strokeStreet(pen: Canvas2D, tile: Tile, street: StreetPaint, width: number): void {
  pen.beginPath();
  trace(pen, tile.streetPlan, street.first, street.count, false);
  pen.lineWidth = width / UNIT;
  pen.stroke();
}

function paintStreets(
  pen: Canvas2D,
  tile: Tile,
  detailed: boolean,
  slabs: CanvasPattern | null,
  cobbles: CanvasPattern | null,
): void {
  const streets = streetsOf(tile);
  pen.lineCap = "round";
  pen.lineJoin = "round";
  pen.strokeStyle = PAVEMENT;
  for (const street of streets) {
    if (street.way <= Way.Living && street.way !== Way.Motorway)
      strokeStreet(pen, tile, street, street.width + 4.2);
  }
  // The kerb.
  pen.strokeStyle = "#9f978a";
  for (const street of streets) {
    if (DRIVEN.has(street.way)) strokeStreet(pen, tile, street, street.width + 0.5);
  }
  for (const street of streets) {
    if (street.way === Way.Path) {
      pen.strokeStyle = "rgba(190,163,122,0.8)";
      strokeStreet(pen, tile, street, street.width);
    } else if (street.way === Way.Rail) {
      pen.strokeStyle = "#8d8276";
      strokeStreet(pen, tile, street, 3.4);
      pen.lineCap = "butt";
      pen.setLineDash([0.25 / UNIT, 0.4 / UNIT]);
      pen.strokeStyle = "#5d544b";
      strokeStreet(pen, tile, street, 2.4);
      pen.setLineDash([]);
      pen.lineCap = "round";
    } else if (street.way === Way.Cycleway) {
      pen.strokeStyle = "#a5604b";
      strokeStreet(pen, tile, street, street.width);
    } else if (street.way === Way.Footway || street.way === Way.Steps || street.way === Way.Pedestrian) {
      pen.strokeStyle = PAVING;
      strokeStreet(pen, tile, street, street.width);
      const pattern = street.way === Way.Pedestrian && street.cobbled ? cobbles : slabs;
      if (pattern) {
        pen.strokeStyle = pattern;
        strokeStreet(pen, tile, street, street.width);
      }
    } else {
      pen.strokeStyle = street.cobbled ? COBBLES : ASPHALT;
      strokeStreet(pen, tile, street, street.width);
      if (street.cobbled && cobbles) {
        pen.strokeStyle = cobbles;
        strokeStreet(pen, tile, street, street.width);
      }
    }
  }
  if (detailed) paintMarkings(pen, tile, streets);
}

/** The white lines between lanes. */
function paintMarkings(pen: Canvas2D, tile: Tile, streets: StreetPaint[]): void {
  pen.lineCap = "butt";
  pen.strokeStyle = "rgba(240,238,230,0.85)";
  for (const street of streets) {
    if (street.way > Way.Tertiary || street.cobbled || street.lanes < 2) continue;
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

/** Paints a patch from the tiles it touches. `photos` are their aerial pictures, if they have loaded. */
export function paintGround(
  pen: Canvas2D,
  patch: Patch,
  pixels: number,
  tiles: readonly Tile[],
  photos: readonly (CanvasImageSource | null)[],
  mode: GroundMode,
): void {
  const scale = pixels / patch.size;
  const detailed = scale > 1.5;
  const slabs = scale > 5 ? pavingPattern("slabs", scale) : null;
  const cobbles = scale > 3 ? pavingPattern("cobbles", scale) : null;
  // The patterns are drawn in pixels; the rest, in the tile's units.
  const toPixels = new DOMMatrix().scale(1 / (scale * UNIT));
  slabs?.setTransform(toPixels);
  cobbles?.setTransform(toPixels);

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
  if (mode === "photo") return;

  const passes: ((tile: Tile) => void)[] = [
    (tile) => paintAprons(pen, tile, "streets"),
    (tile) => paintAprons(pen, tile, "pavements"),
    (tile) => paintAreas(pen, tile, slabs),
    (tile) => paintStreets(pen, tile, detailed, slabs, cobbles),
    (tile) => (detailed ? paintCrossings(pen, tile) : undefined),
  ];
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
