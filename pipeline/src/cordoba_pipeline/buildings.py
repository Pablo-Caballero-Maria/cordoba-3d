"""Turns the cadastre, the LiDAR heights, the orthophoto and OSM into the volumes of the world."""

from __future__ import annotations

import itertools
import math
import multiprocessing
from collections.abc import Callable
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field
from enum import IntEnum
from typing import TYPE_CHECKING

import numpy as np
import shapely
from PIL import Image
from shapely import affinity

from . import planes, roofs, sunlight
from .catastro import Building, Cadastre, Part
from .config import TILE, tile_box, tile_of
from .grids import Heights
from .landmarks import HALL_CEILING, HALL_VOID, is_nave
from .osm import OLD_TOWN, Feature, Osm, number, polygons

if TYPE_CHECKING:
    from .looks import Look

FLOOR = 3.05
# Metres of a wall that may stick out from behind a neighbour without being seen.
CORNER = 0.12


class Style(IntEnum):
    """How the walls are drawn (src/lib/world/styles.ts mirrors these numbers)."""

    WHITEWASHED = 0
    STONE = 1
    PLASTER = 2
    BRICK = 3
    MODERN = 4
    INDUSTRIAL = 5
    GLASS = 6
    VILLA = 7
    PLAIN = 8
    ARCADED = 9


class Cover(IntEnum):
    """What a roof is made of."""

    TERRACE = 0
    TILES = 1
    METAL = 2
    STONE = 3
    CLAY_TERRACE = 4


# Where to look along some walls, given how long they are: shares from 0 to 1.
Spots = Callable[[np.ndarray], list[np.ndarray]]


@dataclass(slots=True)
class Volume:
    """A piece of a building ready to be drawn. Heights are metres above the sea."""

    polygon: shapely.Polygon
    owner: int
    ground: float
    base: float
    top: float
    floors: int
    style: int
    cover: int = Cover.TERRACE
    tint: tuple[int, int, int] = (200, 195, 185)
    seed: int = 0
    pitched: bool = False
    floating: bool = False
    hidden: list[np.ndarray] = field(default_factory=list)
    # What each wall looks at, and the doors and signs on them (fronts.py).
    faces: list[np.ndarray] = field(default_factory=list)
    doors: list = field(default_factory=list)
    signs: list = field(default_factory=list)
    # What the photographs show of its walls (measures.py).
    measures: list = field(default_factory=list)
    roof: roofs.Roof | None = None
    shape: str = ""
    rise: float = 0.0
    direction: float = math.nan
    across: bool = False


@dataclass(slots=True)
class Owner:
    """What a click on a building tells."""

    ref: str
    use: str
    year: int
    dwellings: int
    floors: int = 0
    name: str = ""
    # What the cadastre's photograph shows (facades.py).
    look: Look | None = None


def clean(rings: list[np.ndarray], tolerance: float = 0.12) -> list[shapely.Polygon]:
    """Valid, simplified and counter-clockwise footprints."""
    polygon = shapely.make_valid(shapely.Polygon(rings[0], rings[1:]))
    simple = [piece.simplify(tolerance) for piece in polygons(polygon)]
    return [
        planes.solid(piece) for piece in simple if piece.is_valid and piece.geom_type == "Polygon" and piece.area > 2.5
    ]


def expected_height(floors: int) -> float:
    return floors * FLOOR + 0.5


def choose_height(floors: int, measured: float, use: str) -> float:
    """The LiDAR's height if it is believable for that many floors; if not (newer buildings), the floors'."""
    expected = expected_height(floors)
    tall_floor = use in ("industrial", "publicServices", "retail", "agriculture") and floors <= 2
    highest = 26.0 if tall_floor else expected * 1.5 + 1.2
    return measured if max(2.3, expected * 0.62) <= measured <= highest else expected


def measure(polygon: shapely.Polygon, heights: Heights) -> float:
    """The typical height of a roof above the ground, or 0 if the LiDAR saw nothing."""
    inner = polygon.buffer(-0.9)
    if inner.is_empty:
        inner = polygon
    x0, y0, x1, y1 = inner.bounds
    step = 1.25 if inner.area < 400 else 2.5
    gx, gy = np.meshgrid(np.arange(x0, x1 + step, step), np.arange(y0, y1 + step, step))
    inside = shapely.contains_xy(inner, gx, gy)
    if not inside.any():
        centre = inner.representative_point()
        return float(heights.buildings.nearest(np.array([centre.x]), np.array([centre.y]))[0])
    values = heights.buildings.nearest(gx[inside], gy[inside])
    seen = values[values > 1.5]
    return float(np.percentile(seen, 55)) if len(seen) >= 0.4 * len(values) else 0.0


def storeys(floors: int, height: float, use: str) -> int:
    """How many floors a measured height has: the cadastre's, unless they would be dwarfs' or giants'."""
    tallest = 12.0 if use in ("industrial", "publicServices", "retail", "agriculture") else 4.8
    return floors if floors and 2.3 <= height / floors <= tallest else max(1, round((height - 0.5) / 3.2))


def choose_style(owner: Building, floors: int, area: float, old: bool) -> Style:
    """The kind of façade, from the use, the year and the neighbourhood."""
    use, year = owner.use, owner.year or 1970
    if use == "industrial" or use == "agriculture":
        return Style.INDUSTRIAL
    if old:
        if use == "publicServices" and year < 1900:
            return Style.STONE
        return Style.WHITEWASHED if floors <= 3 else Style.PLASTER
    if use == "publicServices":
        return Style.STONE if year < 1850 else Style.MODERN
    if use in ("office", "retail"):
        return Style.GLASS if year >= 1985 and area > 250 else Style.MODERN
    if floors <= 2 and owner.dwellings <= 2:
        return Style.VILLA if year >= 1960 else Style.WHITEWASHED
    if year < 1957:
        return Style.PLASTER
    return Style.BRICK if year < 1990 else Style.MODERN


def choose_cover(colour: np.ndarray, style: Style, floors: int, area: float, old: bool) -> tuple[Cover, bool]:
    """The material of a roof and whether it slopes, from the colour the orthophoto shows."""
    red, green, blue = (float(channel) for channel in sunlight.through_air(colour))
    warm, reddish = red - blue, red - green
    if style == Style.INDUSTRIAL:
        return (Cover.METAL, area > 150)
    earthy = warm > 16
    small = floors <= 3 and area < 1600
    if earthy and small and (old or style in (Style.VILLA, Style.WHITEWASHED, Style.STONE)):
        painted = reddish > 34 and old
        return (Cover.CLAY_TERRACE, False) if painted else (Cover.TILES, True)
    if reddish > 26:
        return Cover.CLAY_TERRACE, False
    return Cover.TERRACE, False


def measured_cover(colour: np.ndarray, style: Style, area: float, sloping: bool) -> Cover:
    """The material of a roof whose shape is known."""
    red, green, blue = (float(channel) for channel in sunlight.through_air(colour))
    if sloping:
        if red - blue >= 8:
            return Cover.TILES
        # Old tiles are grey too, but nobody has laid a new roof of white ones.
        large = style == Style.INDUSTRIAL or area > 250
        return Cover.METAL if large else Cover.TERRACE if min(red, green, blue) > 165 else Cover.TILES
    if style == Style.INDUSTRIAL and area > 150:
        return Cover.METAL
    return Cover.CLAY_TERRACE if red - green > 26 else Cover.TERRACE


class Photo:
    """The orthophoto of a tile, to look up colours."""

    def __init__(self, tile: tuple[int, int]) -> None:
        self.box = tile_box(*tile)
        with Image.open(sunlight.picture(tile)) as image:
            self.pixels = np.asarray(image.convert("RGB"))
        self.scale = self.pixels.shape[0] / TILE

    def colours(self, x: np.ndarray, y: np.ndarray) -> np.ndarray:
        last = self.pixels.shape[0] - 1
        col = np.clip(((x - self.box.x0) * self.scale).astype(int), 0, last)
        row = np.clip(((self.box.y1 - y) * self.scale).astype(int), 0, last)
        return self.pixels[row, col]

    def roof(self, polygon: shapely.Polygon) -> np.ndarray:
        inner = polygon.buffer(-0.8)
        inner = polygon if inner.is_empty else inner
        x0, y0, x1, y1 = inner.bounds
        step = max(0.5, math.sqrt(inner.area / 150))
        gx, gy = np.meshgrid(np.arange(x0, x1 + step, step), np.arange(y0, y1 + step, step))
        inside = shapely.contains_xy(inner, gx, gy)
        if not inside.any():
            return np.array([150, 142, 130])
        found = self.colours(gx[inside], gy[inside])
        bright = found.sum(axis=1)
        return np.median(found[bright >= np.percentile(bright, 35)], axis=0)


def _seed(text: str) -> int:
    value = 2166136261
    for char in text.encode():
        value = ((value ^ char) * 16777619) & 0xFFFFFFFF
    return value


# The third coverage was flown in 2024: what was built later is not in it.
FLOWN = 2024
# Tiles slide off anything steeper. In a small piece it is the wall next to it, or half of a step, seen by the laser.
STEEPEST = 0.7


def _level_blocks(standing: list[planes.Plane], tiled: Callable[[shapely.Polygon], bool]) -> None:
    """Flattens the false slopes: aerials, parapets, machines and stepped terraces on top of blocks, and walls and steps
    in the yards.

    `tiled` says whether a piece of roof has the colour of tiles in the photo.
    """
    for plane in standing:
        steep = plane.polygon.area < 30 and plane.slope > STEEPEST
        if not plane.is_flat and (steep or plane.overshoot > (1 if plane.polygon.area < 40 else 2)):
            plane.flatten()
    high = [plane for plane in standing if float(np.median(plane.samples.z)) > 10]
    area = sum(plane.polygon.area for plane in high)
    sloping = [plane for plane in high if not plane.is_flat]
    mostly_flat = sum(plane.polygon.area for plane in sloping) < 0.4 * area
    for plane in sloping:
        size = plane.polygon.area
        small = size < 14 and plane.slope > 0.3
        # The mean width of a strip is about twice its area over its perimeter.
        narrow = 2 * size / plane.polygon.length < 5
        if small or (mostly_flat and size < 60) or (narrow and not tiled(plane.polygon)):
            plane.flatten()


def surveyed(
    polygon: shapely.Polygon, index: int, owner: Building, floors: int, ground: float, heights: Heights, photo: Photo
) -> list[Volume] | None:
    """The volumes of a footprint with the roof the LiDAR measured, or None if it did not see enough of it.

    An empty list is an answer too: a footprint where there is nothing but ground is a courtyard or a building that
    is no longer there.
    """
    if not heights.survey.covers(polygon.bounds):
        return None
    points, share = planes.sample(polygon, heights.survey)
    if len(points.x) < 6 or share < 0.3:
        return None
    x0, y0, *_ = polygon.bounds
    points.x -= x0
    points.y -= y0
    points.z -= ground
    found = planes.read(affinity.translate(polygon, -x0, -y0), points)
    standing = [p for p in found if not p.is_ground and 1.7 < float(np.median(p.samples.z)) < 130]
    if not standing:
        return None if owner.year >= FLOWN else []

    def tiled(piece: shapely.Polygon) -> bool:
        red, _, blue = sunlight.through_air(photo.roof(affinity.translate(piece, x0, y0)))
        return float(red) - float(blue) >= 12

    _level_blocks(standing, tiled)
    old = OLD_TOWN.contains(polygon.centroid)
    volumes = []
    for group in planes.groups(standing):
        outline = planes.outline(group)
        if outline.area < 1.5:
            continue
        flat = group[0].is_flat
        level = float(np.average([p.c for p in group], weights=[p.polygon.area for p in group]))
        eaves = level if flat else max(min(p.eaves for p in group), 1.5)
        roof = None if flat else planes.mesh(outline, group, eaves)
        # Moving a footprint rounds its corners: a very narrow neck may now cross itself, and then it is cut there.
        moved = affinity.translate(outline, x0, y0)
        whole = [moved] if moved.is_valid else [planes.solid(p) for p in polygons(shapely.make_valid(moved))]
        whole.sort(key=lambda piece: -piece.area)
        if roof is not None:
            roof.points[:, :2] += (x0, y0)
        middle = level if flat else float(np.median(np.concatenate([p.samples.z for p in group])))
        count = storeys(floors, middle, owner.use)
        style = choose_style(owner, count, polygon.area, old)
        for piece in whole:
            if piece.area < 1.5:
                continue
            colour = photo.roof(piece)
            corners = np.asarray(piece.exterior.coords)
            lowest = float(heights.terrain.sample(corners[:, 0], corners[:, 1]).min())
            volumes.append(
                Volume(
                    polygon=piece,
                    owner=index,
                    ground=ground,
                    base=min(lowest, ground) - 0.4,
                    top=ground + eaves,
                    floors=count,
                    style=style,
                    cover=measured_cover(colour, style, outline.area, not flat),
                    tint=(int(colour[0]), int(colour[1]), int(colour[2])),
                    seed=_seed(owner.ref) & 0xFF,
                    # The largest carries the roof of them all.
                    pitched=not flat and piece is whole[0],
                    roof=roof if piece is whole[0] else None,
                )
            )
    return volumes


def _from_part(
    part: Part,
    index: int,
    owner: Building,
    ground: float,
    heights: Heights,
    photo: Photo,
    taken: shapely.Geometry | None = None,
) -> list[Volume]:
    """The volumes of a cadastre part, without the ground a better model already covers (`taken`)."""
    volumes = []
    for rings in part.polygons:
        pieces = clean(rings)
        if taken is not None:
            left = (p for piece in pieces for p in polygons(piece.difference(taken)))
            pieces = [planes.solid(p) for p in left if p.buffer(-0.4).area > 2]
        for polygon in pieces:
            measured = surveyed(polygon, index, owner, part.floors, ground, heights, photo)
            if measured is not None:
                volumes.extend(measured)
                continue
            old = OLD_TOWN.contains(polygon.centroid)
            style = choose_style(owner, part.floors, polygon.area, old)
            height = choose_height(part.floors, measure(polygon, heights), owner.use)
            colour = photo.roof(polygon)
            cover, pitched = choose_cover(colour, style, part.floors, polygon.area, old)
            if polygon.area < 14:
                pitched = False
            corners = np.asarray(polygon.exterior.coords)
            lowest = float(heights.terrain.sample(corners[:, 0], corners[:, 1]).min())
            volumes.append(
                Volume(
                    polygon=polygon,
                    owner=index,
                    ground=ground,
                    base=min(lowest, ground) - 0.4,
                    top=ground + height,
                    floors=part.floors,
                    style=style,
                    cover=cover,
                    tint=(int(colour[0]), int(colour[1]), int(colour[2])),
                    seed=_seed(part.building) & 0xFF,
                    pitched=pitched,
                )
            )
    return volumes


# --- OpenStreetMap's own 3D buildings ---------------------------------------------------------------------


def detailed(osm: Osm) -> list[tuple[Feature, list[Feature]]]:
    """The buildings somebody modelled in 3D (roof shapes, heights) with their parts."""
    outlines = [a for a in osm.areas if "building" in a.tags]
    parts = [a for a in osm.areas if "building:part" in a.tags]
    tree = shapely.STRtree([a.shape for a in outlines])
    groups: dict[int, list[Feature]] = {}
    for part in parts:
        hits = tree.query(part.shape.representative_point(), predicate="within")
        if len(hits):
            groups.setdefault(int(min(hits, key=lambda i: outlines[i].shape.area)), []).append(part)
    found = []
    for index, members in groups.items():
        rich = [p for p in members if "roof:shape" in p.tags or "min_height" in p.tags or "height" in p.tags]
        covered = sum(p.shape.area for p in members)
        if len(rich) >= 2 and covered > 0.6 * outlines[index].shape.area:
            found.append((outlines[index], members))
    alone = [a for a in outlines if "roof:shape" in a.tags and a.tags["roof:shape"] != "flat" and "height" in a.tags]
    taken = {id(outline) for outline, _ in found}
    found.extend((a, [a]) for a in alone if id(a) not in taken)
    return found


_MATERIALS = {
    "roof_tiles": Cover.TILES,
    "tile": Cover.TILES,
    "tiles": Cover.TILES,
    "metal": Cover.METAL,
    "stone": Cover.STONE,
    "concrete": Cover.TERRACE,
}


def _hex(colour: str | None) -> tuple[int, int, int] | None:
    """A colour written in OSM. Blues and purples, which no roof of the city has, are left to the photo."""
    if colour and colour.startswith("#") and len(colour) == 7:
        red, green, blue = int(colour[1:3], 16), int(colour[3:5], 16), int(colour[5:7], 16)
        return None if blue > max(red, green) + 12 else (red, green, blue)
    return None


def _from_osm(
    feature: Feature, index: int, style: Style, ground: float, heights: Heights, photo: Photo
) -> list[Volume]:
    tags = feature.tags
    shape = tags.get("roof:shape", "flat")
    levels = number(tags.get("building:levels"))
    volumes = []
    if feature.id in HALL_VOID:
        return volumes
    for polygon in polygons(feature.shape):
        for piece in clean([np.asarray(ring.coords) for ring in (polygon.exterior, *polygon.interiors)], 0.05):
            height = number(tags.get("height")) or (levels * FLOOR + 0.6 if levels else measure(piece, heights) or 4.0)
            if height < 0.5:
                continue
            rise = number(tags.get("roof:height"))
            if shape not in ("flat", "") and not rise:
                rise = min(math.sqrt(piece.area) * 0.22, height * 0.4)
            low = number(tags.get("min_height")) or number(tags.get("building:min_level")) * FLOOR
            low = HALL_CEILING if is_nave(feature) else low
            red, green, blue = (int(c) for c in photo.roof(piece))
            cover = _MATERIALS.get(tags.get("roof:material", ""), Cover.TILES if rise else Cover.STONE)
            corners = np.asarray(piece.exterior.coords)
            lowest = float(heights.terrain.sample(corners[:, 0], corners[:, 1]).min())
            volumes.append(
                Volume(
                    polygon=piece,
                    owner=index,
                    ground=ground,
                    base=ground + low if low else min(lowest, ground) - 0.4,
                    top=ground + max(height - rise, low + 0.05),
                    floors=max(1, round(levels or height / 3.4)),
                    style=style,
                    cover=cover,
                    tint=_hex(tags.get("roof:colour")) or (red, green, blue),
                    seed=_seed(str(feature.id)) & 0xFF,
                    pitched=rise > 0,
                    floating=low > 0,
                    shape=shape if rise else "",
                    rise=rise,
                    direction=number(tags.get("roof:direction"), math.nan),
                    across=tags.get("roof:orientation") == "across",
                )
            )
    return volumes


def drop_buried(volumes: list[Volume]) -> list[Volume]:
    """Leaves out the volumes inside others: people map the same block twice, whole and by parts."""
    tree = shapely.STRtree([v.polygon for v in volumes])
    first, second = tree.query([v.polygon for v in volumes], predicate="intersects")
    buried: set[int] = set()
    for i, j in zip(first, second, strict=True):
        small, big = volumes[i], volumes[j]
        if i == j or j in buried or small.polygon.area > big.polygon.area * 1.02:
            continue
        if small.base < big.base - 0.6 or small.top + small.rise > big.top + big.rise + 0.3:
            continue
        if small.polygon.intersection(big.polygon).area > 0.9 * small.polygon.area:
            buried.add(int(i))
    return [v for i, v in enumerate(volumes) if i not in buried]


# --- Neighbours and roofs -----------------------------------------------------------------------------------


def _covered(
    volumes: list[Volume], tree: shapely.STRtree, index: int, ring: shapely.LinearRing, spots: Spots
) -> np.ndarray:
    """How high each wall of a ring is covered by other volumes, in the spot of its length where it is least."""
    points = np.asarray(ring.coords)
    start = points[:-1]
    along = points[1:] - start
    length = np.maximum(np.hypot(along[:, 0], along[:, 1]), 1e-6)
    outward = np.column_stack([along[:, 1], -along[:, 0]]) / length[:, None] * 0.3
    covered = np.full(len(start), np.inf)
    for share in spots(length):
        probes = shapely.points(start + along * share[:, None] + outward)
        heights = np.zeros(len(start))
        for probe, other in zip(*tree.query(probes, predicate="within"), strict=True):
            if other != index and not volumes[other].floating:
                heights[probe] = max(heights[probe], volumes[other].top)
        covered = np.minimum(covered, heights)
    return covered


def hide_party_walls(volumes: list[Volume], targets: list[int]) -> None:
    """Finds how high each wall is covered by the volume next to it, so that it is never drawn."""
    tree = shapely.STRtree([v.polygon for v in volumes])

    def spots(length: np.ndarray) -> list[np.ndarray]:
        return [np.full(len(length), share) for share in (0.12, 0.5, 0.88)]

    for index in targets:
        polygon = volumes[index].polygon
        rings = (polygon.exterior, *polygon.interiors)
        volumes[index].hidden = [_covered(volumes, tree, index, ring, spots) for ring in rings]


def show_corners(volumes: list[Volume], targets: list[int]) -> None:
    """Draws the walls that stick out at one end from behind the volume that covers the rest of them."""
    tree = shapely.STRtree([v.polygon for v in volumes])

    def spots(length: np.ndarray) -> list[np.ndarray]:
        corner = np.minimum(CORNER / length, 0.12)
        return [corner, 1 - corner]

    for index in targets:
        polygon = volumes[index].polygon
        for hidden, ring in zip(volumes[index].hidden, (polygon.exterior, *polygon.interiors), strict=True):
            np.minimum(hidden, _covered(volumes, tree, index, ring, spots), out=hidden)


def _flat_shape(volume: Volume, apex: str) -> roofs.Roof:
    """The roofs of OSM that are not a skeleton: a point, a slope or a dome over the outline."""
    ring = np.asarray(volume.polygon.exterior.coords)[:-1]
    count = len(ring)
    if apex == "skillion":
        angle = math.radians(volume.direction if not math.isnan(volume.direction) else 0)
        along = ring @ np.array([math.sin(angle), math.cos(angle)])
        height = (along.max() - along) / max(np.ptp(along), 1e-6) * volume.rise
        points = np.vstack([np.column_stack([ring, np.zeros(count)]), np.column_stack([ring, height])])
        cap = roofs._triangulate(ring) + count
        sides = [
            ((i, j, count + j), (i, count + j, count + i)) for i, j in ((i, (i + 1) % count) for i in range(count))
        ]
        return roofs.Roof(points, np.vstack([cap, np.array(sides).reshape(-1, 3)]))
    centre = np.array([volume.polygon.centroid.x, volume.polygon.centroid.y])
    steps = 1 if apex == "pyramidal" else 5
    layers = [np.column_stack([ring, np.zeros(count)])]
    for step in range(1, steps):
        angle = step / steps * math.pi / 2
        layers.append(
            np.column_stack([centre + (ring - centre) * math.cos(angle), np.full(count, volume.rise * math.sin(angle))])
        )
    points = np.vstack([*layers, [[*centre, volume.rise]]])
    triangles = []
    for layer in range(steps):
        a, b = layer * count, (layer + 1) * count
        for i in range(count):
            j = (i + 1) % count
            if layer == steps - 1:
                triangles.append((a + i, a + j, len(points) - 1))
            else:
                triangles.extend([(a + i, a + j, b + j), (a + i, b + j, b + i)])
    return roofs.Roof(points, np.array(triangles))


def _gable_ends(volume: Volume) -> list[np.ndarray]:
    """The edges across the ridge of a gabled roof."""
    corners = np.asarray(shapely.minimum_rotated_rectangle(volume.polygon).exterior.coords)
    sides = np.diff(corners[:3], axis=0)
    lengths = np.hypot(*sides.T)
    ridge = sides[int(np.argmin(lengths) if volume.across else np.argmax(lengths))]
    ridge = ridge / max(np.hypot(*ridge), 1e-6)
    ends = []
    for ring in (volume.polygon.exterior, *volume.polygon.interiors):
        along = np.diff(np.asarray(ring.coords), axis=0)
        along /= np.maximum(np.hypot(*along.T), 1e-6)[:, None]
        ends.append(np.abs(along @ ridge) < 0.6)
    return ends


def raise_roof(volume: Volume) -> None:
    """Gives a volume its sloping roof, keeping the height that was measured at the middle of the slopes."""
    if not volume.pitched or volume.roof is not None:
        return
    try:
        if volume.shape in ("pyramidal", "skillion", "dome", "onion", "cone"):
            volume.polygon = shapely.Polygon(volume.polygon.exterior)
            volume.hidden = volume.hidden[:1]
            volume.roof = _flat_shape(volume, "dome" if volume.shape == "onion" else volume.shape)
            return
        if volume.shape:
            still = None if volume.shape == "hipped" else _gable_ends(volume)
            roof = roofs.build(volume.polygon, still, slope=1.0, limit=60)
            roof.points[:, 2] *= volume.rise / max(roof.rise, 1e-6)
            volume.roof = roof
            return
        metal = volume.cover == Cover.METAL
        still = [hidden >= volume.top - 0.8 for hidden in volume.hidden]
        roof = _with_gables(volume.polygon, still, 0.16 if metal else 0.36, 14.0 if metal else 7.0)
        volume.roof = roof
        volume.top -= min(roof.rise * 0.45, (volume.top - volume.ground) * 0.25)
    except roofs.RoofError:
        volume.roof, volume.pitched = None, False


def _with_gables(polygon: shapely.Polygon, still: list[np.ndarray], slope: float, limit: float) -> roofs.Roof:
    free = sum(int((~fixed).sum()) for fixed in still)
    if free >= 2:
        try:
            return roofs.build(polygon, still, slope, limit)
        except roofs.RoofError:
            pass
    return roofs.build(polygon, None, slope, limit)


# --- The whole city -----------------------------------------------------------------------------------------


@dataclass(slots=True)
class City:
    owners: list[Owner]
    volumes: list[Volume]


_shared: dict = {}


def _heights_job(tile: tuple[int, int]) -> list[Volume]:
    cadastre, heights = _shared["cadastre"], _shared["heights"]
    photo = Photo(tile)
    volumes: list[Volume] = []
    for position in _shared["parts"].get(tile, ()):
        part = cadastre.parts[position]
        index = _shared["index"][part.building]
        volumes.extend(
            _from_part(
                part, index, cadastre.buildings[part.building], _shared["ground"][index], heights, photo,
                _shared["cuts"].get(position),
            )
        )  # fmt: skip
    for feature, index, style, ground in _shared["models"].get(tile, ()):
        volumes.extend(_from_osm(feature, index, style, ground, heights, photo))
    return volumes


def _roofs_job(tile: tuple[int, int]) -> list[Volume]:
    volumes, by_tile = _shared["volumes"], _shared["by_tile"]
    mine = by_tile[tile]
    around = [i for dc in (-1, 0, 1) for dr in (-1, 0, 1) for i in by_tile.get((tile[0] + dc, tile[1] + dr), ())]
    box = tile_box(*tile).grow(60)
    near = [i for i in around if _touches(volumes[i].polygon.bounds, box)]
    local = {index: position for position, index in enumerate(near)}
    subset = [volumes[i] for i in near]
    targets = [local[i] for i in mine if i in local]
    hide_party_walls(subset, targets)
    for position in targets:
        raise_roof(subset[position])
    show_corners(subset, targets)
    return [subset[position] for position in targets]


def arcade(volumes: list[Volume], square: shapely.Geometry) -> list[list[float]]:
    """The uniform façades with porticoes that close the Plaza de la Corredera.

    Returns the lines where the upper floors stand on arches: both ends, the ground and the ceiling.
    """
    edge = square.buffer(4)
    shapely.prepare(edge)
    for volume in volumes:
        if volume.floors >= 2 and edge.intersects(volume.polygon) and not square.contains(volume.polygon.centroid):
            volume.style = Style.ARCADED
    porticoes = []
    front = square.exterior.buffer(1.2) if isinstance(square, shapely.Polygon) else edge
    for volume in volumes:
        if volume.style != Style.ARCADED or not volume.floating or volume.base - volume.ground < 2.5:
            continue
        points = np.asarray(volume.polygon.exterior.coords)
        for (ax, ay), (bx, by) in itertools.pairwise(points):
            if math.hypot(bx - ax, by - ay) > 1.5 and front.contains(shapely.LineString([(ax, ay), (bx, by)])):
                porticoes.append([ax, ay, bx, by, volume.ground, volume.base])
    return porticoes


def _touches(bounds: tuple[float, float, float, float], box: tuple[float, float, float, float]) -> bool:
    return bounds[0] < box[2] and bounds[2] > box[0] and bounds[1] < box[3] and bounds[3] > box[1]


def _tile_of(polygon: shapely.Geometry) -> tuple[int, int]:
    centre = polygon.centroid
    return tile_of(centre.x, centre.y)


def _model_style(outline: Feature) -> Style:
    tags = outline.tags
    if tags.get("building") in ("apartments", "residential", "house"):
        return Style.PLASTER
    if tags.get("building") in ("industrial", "warehouse"):
        return Style.INDUSTRIAL
    if "historic" in tags or tags.get("building") in ("church", "mosque", "cathedral", "chapel", "monastery"):
        return Style.STONE
    if tags.get("amenity") == "place_of_worship":
        return Style.STONE
    return Style.MODERN


def covered_by_models(prints: np.ndarray, modelled: shapely.Geometry) -> tuple[dict[int, shapely.Geometry], set[int]]:
    """The cadastre parts under the buildings somebody modelled: what to cut from some, and which ones go."""
    pieces = shapely.get_parts(modelled)
    tree = shapely.STRtree(pieces)
    hits: dict[int, list[int]] = {}
    for part, piece in tree.query(prints, predicate="intersects").T:
        hits.setdefault(int(part), []).append(int(piece))
    cuts, replaced = {}, set()
    for part, found in hits.items():
        taken = shapely.union_all(pieces[found])
        share = prints[part].intersection(taken).area
        if share > 0.6 * prints[part].area:
            replaced.add(part)
        elif share > 1:
            cuts[part] = taken
    return cuts, replaced


def describe_models(
    owners: list[Owner], outlines: list[tuple[int, shapely.Geometry]], cadastre: Cadastre, prints: np.ndarray
) -> None:
    """Gives the buildings modelled in OSM what the cadastre says of the building under them."""
    tree = shapely.STRtree(prints)
    for index, outline in outlines:
        best: dict[str, float] = {}
        for part in tree.query(outline, predicate="intersects"):
            key = cadastre.parts[part].building
            best[key] = best.get(key, 0.0) + outline.intersection(prints[part]).area
        building = cadastre.buildings.get(max(best, key=lambda key: best[key])) if best else None
        if building and max(best.values()) > 0.3 * outline.area:
            owner = owners[index]
            owner.ref, owner.use, owner.dwellings = building.ref, building.use, building.dwellings
            owner.year = owner.year or building.year


def build(cadastre: Cadastre, osm: Osm, heights: Heights, tiles: list[tuple[int, int]], skip: shapely.Geometry) -> City:
    """Every volume of the city. `skip` is the ground of the landmarks modelled by hand."""
    owners: list[Owner] = []
    index: dict[str, int] = {}
    corners: dict[str, list[np.ndarray]] = {}
    known = set(tiles)
    models: dict[tuple[int, int], list] = {}
    shapes = []
    outlines: list[tuple[int, shapely.Geometry]] = []
    shapely.prepare(skip)
    for outline, members in detailed(osm):
        centre = outline.shape.centroid
        if skip.contains(centre):
            shapes.append(outline.shape)
            continue
        ground = float(np.median(heights.terrain.sample(*np.asarray(shapely.get_coordinates(outline.shape)).T)))
        owners.append(
            Owner(
                "",
                "",
                int(number(outline.tags.get("start_date", "")[:4])),
                0,
                0,
                outline.tags.get("name", ""),
            )
        )
        outlines.append((len(owners) - 1, outline.shape))
        style = _model_style(outline)
        for member in members:
            tile = _tile_of(member.shape)
            if tile in known and not skip.contains(member.shape.representative_point()):
                models.setdefault(tile, []).append((member, len(owners) - 1, style, ground))
        shapes.append(outline.shape)
    modelled = shapely.union_all([*shapes, skip]) if shapes else skip
    shapely.prepare(modelled)

    parts: dict[tuple[int, int], list[int]] = {}
    prints = shapely.make_valid(np.array([shapely.Polygon(p.polygons[0][0]) for p in cadastre.parts]))
    centres = shapely.get_coordinates(shapely.point_on_surface(prints))
    cuts, replaced = covered_by_models(prints, modelled)
    describe_models(owners, outlines, cadastre, prints)
    for position, part in enumerate(cadastre.parts):
        tile = tile_of(*centres[position])
        if position in replaced or tile not in known:
            continue
        if part.building not in index:
            building = cadastre.buildings.get(part.building)
            if building is None:
                continue
            index[part.building] = len(owners)
            owners.append(Owner(building.ref, building.use, building.year, building.dwellings))
        owner = owners[index[part.building]]
        owner.floors = max(owner.floors, part.floors)
        parts.setdefault(tile, []).append(position)
        corners.setdefault(part.building, []).append(part.polygons[0][0])
    ground = {
        index[ref]: float(np.median(heights.terrain.sample(*np.concatenate(rings).T))) for ref, rings in corners.items()
    }

    fork = multiprocessing.get_context("fork")
    _shared.update(
        cadastre=cadastre, heights=heights, parts=parts, index=index, ground=ground, models=models, cuts=cuts
    )
    with ProcessPoolExecutor(mp_context=fork) as pool:
        volumes = drop_buried([v for found in pool.map(_heights_job, tiles) for v in found])
    by_tile: dict[tuple[int, int], list[int]] = {}
    for position, volume in enumerate(volumes):
        by_tile.setdefault(_tile_of(volume.polygon), []).append(position)
    _shared.update(volumes=volumes, by_tile=by_tile)
    with ProcessPoolExecutor(mp_context=fork) as pool:
        volumes = [v for found in pool.map(_roofs_job, list(by_tile)) for v in found]
    _shared.clear()
    return City(owners, volumes)
