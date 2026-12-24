"""The roofs that no map has: the platforms of the stations, petrol stations, shelters of car parks and markets.

The cadastre only keeps what is a building, and not all of them. The laser saw everything: what it took for a roof
where the game has nothing is a cover on posts, or a building if it is as high as one.
"""

from __future__ import annotations

import math
import multiprocessing
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass

import cv2
import numpy as np
import shapely
from scipy import ndimage

from .buildings import City, Cover, Owner, Photo, Style, Volume
from .config import Box, tile_box, tile_of
from .grids import Heights
from .ground import Area, Street, Surface, Way
from .lidar import CELL
from .osm import polygons
from .planes import solid

# Square metres of the smallest one, and metres over the ground of the lowest and the highest.
SMALLEST, LOWEST, HIGHEST = 28, 2.2, 14
# What is higher than this has walls, unless it is over trains or parked cars.
WALLED = 5.5
# Metres that a cover is thick, and from post to post.
THICK, APART = 0.45, 9.0
# Metres around the tile to see whole those that are on its edge.
AROUND = 60

_shared: dict = {}


@dataclass(slots=True)
class Canopy:
    """Heights in metres above the sea."""

    polygon: shapely.Polygon
    ground: float
    top: float
    tint: tuple[int, int, int]
    walled: bool = False


def _mask(shapes: list[shapely.Geometry], box: Box, size: tuple[int, int]) -> np.ndarray:
    cells = np.zeros(size, dtype=np.uint8)
    for shape in shapes:
        for polygon in shapely.get_parts(shape):
            points = shapely.get_coordinates(polygon.exterior)
            at = np.column_stack([(points[:, 0] - box.x0) / CELL - 0.5, (box.y1 - points[:, 1]) / CELL - 0.5])
            cv2.fillPoly(cells, [np.round(at * 16).astype(np.int32)], 1, cv2.LINE_8, 4)
    return cells > 0


def shape_of(cells: np.ndarray) -> shapely.Polygon | None:
    """The outline of a patch of cells, in cells: a rectangle if it is almost one."""
    rings, _ = cv2.findContours(cells.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    ring = max(rings, key=len)[:, 0].astype(float)
    if len(ring) < 8:
        return None
    # The contour goes through the middle of the cells.
    whole = shapely.Polygon(ring).buffer(0.5, join_style="mitre")
    # The laser leaves the edge of the large ones more ragged.
    ragged = min(max(math.sqrt(whole.area) * 0.045, 1.6), 5)
    if whole.geom_type != "Polygon":
        return None
    box = whole.minimum_rotated_rectangle
    plain = box if whole.area > 0.86 * box.area else whole.simplify(ragged)
    return solid(plain) if plain.geom_type == "Polygon" and plain.is_valid and not plain.is_empty else None


def posts(polygon: shapely.Polygon) -> list[shapely.Polygon]:
    """What holds a cover: posts along its longest axis, on both sides if it is wide."""
    box = np.asarray(polygon.minimum_rotated_rectangle.exterior.coords)[:4]
    a, b = box[1] - box[0], box[2] - box[1]
    if np.hypot(*a) < np.hypot(*b):
        a, b, box = b, -a, np.roll(box, -1, axis=0)
    long, wide = float(np.hypot(*a)), float(np.hypot(*b))
    along = np.linspace(0, 1, max(math.ceil(long / APART), 1) + 1)
    along = np.clip(along, 0.8 / long, 1 - 0.8 / long)
    rows = max(round(wide / APART), 1)
    across = [0.5] if wide < 5 else [min(max(k / rows, 0.8 / wide), 1 - 0.8 / wide) for k in range(rows + 1)]
    spots = [box[0] + a * u + b * v for u in along for v in across]
    inner = polygon.buffer(-0.3)
    return [
        shapely.box(x - 0.15, y - 0.15, x + 0.15, y + 0.15) for x, y in spots if inner.contains(shapely.Point(x, y))
    ]


def _job(tile: tuple[int, int]) -> list[Canopy]:
    """The covers whose middle is in a tile."""
    heights: Heights = _shared["heights"]
    box = tile_box(*tile).grow(AROUND)
    bounds = (box.x0, box.y0, box.x1 - 1e-6, box.y1 - 1e-6)
    inner = tile_box(*tile)
    if not heights.survey.covers((inner.x0, inner.y0, inner.x1 - 1e-6, inner.y1 - 1e-6)):
        return []
    window = heights.survey.window(bounds)
    size = window.roof.shape
    steps_x = box.x0 + (np.arange(size[1]) + 0.5) * CELL
    steps_y = box.y1 - (np.arange(size[0]) + 0.5) * CELL
    gx, gy = np.meshgrid(steps_x[::4], steps_y[::4])
    ground = heights.terrain.sample(gx.ravel(), gy.ravel()).reshape(gx.shape).astype(np.float32)
    ground = cv2.resize(ground, size[::-1], interpolation=cv2.INTER_LINEAR)
    # Not every cell got a point: the small holes take the height around them.
    over = ndimage.grey_closing(np.nan_to_num(window.roof - ground, nan=0.0), size=(5, 5))
    square = shapely.box(*bounds)
    known = [_shared["prints"][i] for i in _shared["tree"].query(square)]
    taken = ndimage.binary_dilation(_mask(known, box, size), iterations=2)
    high = (over > LOWEST) & (over < HIGHEST) & ~taken
    # A step of the roof is the edge between two of them.
    smooth = cv2.medianBlur(over.astype(np.float32), 5)
    flat = ndimage.maximum_filter(smooth, 3) - ndimage.minimum_filter(smooth, 3) < 1.2
    clean = ndimage.binary_opening(ndimage.binary_closing(high & flat, iterations=2) & ~taken, iterations=2)
    patches, count = ndimage.label(clean)
    found: list[Canopy] = []
    photo: Photo | None = None
    for number, where in enumerate(ndimage.find_objects(patches, count), 1):
        cells = patches[where] == number
        if cells.sum() * CELL**2 < SMALLEST:
            continue
        outline = shape_of(np.pad(cells, 1))
        if outline is None or outline.area * CELL**2 < SMALLEST:
            continue
        rows, cols = where
        points = shapely.get_coordinates(outline)
        x = box.x0 + (points[:, 0] + cols.start - 1 + 0.5) * CELL
        y = box.y1 - (points[:, 1] + rows.start - 1 + 0.5) * CELL
        # Looking for steps took a cell from every edge.
        polygon = solid(shapely.Polygon(np.column_stack([x, y])).buffer(CELL, join_style="mitre"))
        if tile_of(*polygon.centroid.coords[0]) != tile or not polygon.is_valid:
            continue
        # Something long and thin is the parapet of a bridge or a wall.
        if polygon.buffer(-0.9).is_empty:
            continue
        floor = float(np.median(ground[where][cells]))
        photo = photo or Photo(tile)
        red, green, blue = (int(v) for v in photo.roof(polygon))
        # The photograph is newer than the laser: where it sees earth there is nothing any more.
        if polygon.area > 900 and red - blue > 20:
            continue
        height = float(np.median(over[where][cells]))
        walled = height > WALLED and not _shared["open"].intersects(polygon)
        found.append(Canopy(polygon, floor, floor + height, (red, green, blue), walled))
    return found


def cut(polygon: shapely.Polygon) -> list[shapely.Polygon]:
    """The part of a roof in each tile: a tile only has the picture of its own ground."""
    x0, y0, x1, y1 = polygon.bounds
    (first, top), (last, bottom) = tile_of(x0, y1), tile_of(x1, y0)
    found = []
    for col in range(first, last + 1):
        for row in range(top, bottom + 1):
            box = tile_box(col, row)
            found += polygons(polygon.intersection(shapely.box(box.x0, box.y0, box.x1, box.y1)))
    return [solid(piece) for piece in found if piece.area > 1]


def _pieces(one: Canopy, owner: int) -> list[Volume]:
    """A building, or a cover and its posts."""
    if one.walled:
        tiled = one.tint[0] - one.tint[2] >= 25
        look = (Style.PLASTER, Cover.TILES) if tiled else (Style.INDUSTRIAL, Cover.METAL)
        floors = max(round((one.top - one.ground) / 3.6), 1)
        return [
            Volume(part, owner, one.ground, one.ground - 0.4, one.top, floors, *look, one.tint)
            for part in cut(one.polygon)
        ]
    under = one.top - THICK
    look = (1, Style.INDUSTRIAL, Cover.METAL)
    covers = [
        Volume(part, owner, one.ground, under, one.top, *look, one.tint, floating=True) for part in cut(one.polygon)
    ]
    low, grey = one.ground - 0.4, (150, 150, 150)
    return [*covers, *(Volume(post, owner, one.ground, low, under, *look, grey) for post in posts(one.polygon))]


def add(
    city: City,
    heights: Heights,
    streets: list[Street],
    areas: list[Area],
    taken: shapely.Geometry,
    tiles: list[tuple[int, int]],
) -> int:
    """Adds to the city the roofs that are missing. `taken` is the ground of what is modelled by hand."""
    bridges = [s.line.buffer(s.width / 2 + 4) for s in streets if s.bridge]
    handmade = [p for p in shapely.get_parts(taken.buffer(4)) if not p.is_empty]
    prints = [v.polygon for v in city.volumes] + bridges + handmade
    open_ = [a.polygon for a in areas if a.surface == Surface.PARKING] + [s.line for s in streets if s.way == Way.RAIL]
    _shared.update(heights=heights, prints=prints, tree=shapely.STRtree(prints), open=shapely.union_all(open_))
    shapely.prepare(_shared["open"])
    try:
        with ProcessPoolExecutor(8, mp_context=multiprocessing.get_context("fork")) as pool:
            found = [cover for some in pool.map(_job, tiles) for cover in some]
    finally:
        _shared.clear()
    for one in found:
        pieces = _pieces(one, len(city.owners))
        for piece in pieces:
            rings = (piece.polygon.exterior, *piece.polygon.interiors)
            piece.hidden = [np.zeros(len(ring.coords) - 1, dtype=np.uint8) for ring in rings]
        city.volumes += pieces
        city.owners.append(Owner("", "", 0, 0, 1))
    return len(found)
