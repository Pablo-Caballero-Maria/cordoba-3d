"""The ground of the aerial photograph as it is without what stood on it that day.

The photograph has the real ground: the marks of the roads, the paving of the squares, the patches of the asphalt. But
it also has cars, the crowns of the trees and the shadows of the buildings, which in the game stand in 3D over it.
Where there is one of them, a street takes the colour of the same kind of ground around; the rest is left as it is.
"""

from __future__ import annotations

import math
import multiprocessing
import os
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
import shapely
from PIL import Image
from scipy import ndimage

from . import overhead, sunlight
from .config import TILE, WORK, Box, tile_box
from .ground import Area, Paving, Street, Surface, Way
from .lidar import CELL, Survey

BARE = WORK / "bare"
# Metres around a tile that are also looked at, for its edge to match that of the next one.
AROUND = 120
SMALL = int(TILE / CELL)

# The kinds of ground that are filled in. What isn't one of them, like the fields and the parks, is left as it is.
# OTHER is what no map says between the houses: yards, access roads, plots.
PAVEMENT, ROAD, LANE, SETTS, SLABS, EARTH, GREEN, OTHER = range(1, 9)
_PAVINGS = {
    Paving.ASPHALT: ROAD, Paving.SLABS: SLABS, Paving.SETTS: SETTS, Paving.PEBBLES: SETTS, Paving.EARTH: EARTH,
}  # fmt: skip
_AREAS = {
    Surface.PLAZA: SLABS, Surface.PARKING: ROAD, Surface.SETTS: SETTS, Surface.PEBBLES: SETTS, Surface.CONCRETE: ROAD,
    Surface.DIRT: EARTH, Surface.PLAYGROUND: EARTH, Surface.GRASS: GREEN, Surface.PARK: GREEN, Surface.FLOWERS: GREEN,
    Surface.CEMETERY: EARTH, Surface.PITCH: GREEN,
}  # fmt: skip
KINDS = 9
# Square metres of the smallest piece of ground that is kept.
CRUMB = 15
# Metres from a building that OTHER reaches. The trees of the hills stay in the picture: from afar it has to have them.
TOWN = 30
DRIVEN = (Way.MOTORWAY, Way.PRIMARY, Way.SECONDARY, Way.TERTIARY, Way.RESIDENTIAL, Way.LIVING)


@dataclass(slots=True)
class Plan:
    """What there is on the ground, to be found by place."""

    streets: list[Street]
    areas: list[Area]
    buildings: list[shapely.Polygon]
    lines: shapely.STRtree
    fields: shapely.STRtree
    houses: shapely.STRtree
    cars: dict[tuple[int, int], list[overhead.Car]]


def plan(streets: list[Street], areas: list[Area], buildings: list[shapely.Polygon]) -> Plan:
    over = [street for street in streets if not street.bridge and not street.tunnel and street.way != Way.RAIL]
    return Plan(
        over, areas, buildings, shapely.STRtree([s.line for s in over]), shapely.STRtree([a.polygon for a in areas]),
        shapely.STRtree(buildings), overhead.load(),
    )  # fmt: skip


class _Sheet:
    """A drawing of a rectangle seen from above, with its cells of CELL metres."""

    def __init__(self, box: Box) -> None:
        self.box = box
        self.cells = np.zeros((round((box.y1 - box.y0) / CELL), round((box.x1 - box.x0) / CELL)), dtype=np.uint8)

    def _points(self, coords: np.ndarray) -> np.ndarray:
        # Sixteenths of a cell, from the middle of the first one.
        cols, rows = (coords[:, 0] - self.box.x0) / CELL - 0.5, (self.box.y1 - coords[:, 1]) / CELL - 0.5
        return np.round(np.column_stack([cols, rows]) * 16).astype(np.int32)

    def line(self, line: shapely.LineString, width: float, value: int) -> None:
        points = self._points(shapely.get_coordinates(line))
        cv2.polylines(self.cells, [points], False, value, max(round(width / CELL), 1), cv2.LINE_8, 4)

    def fill(self, shape: shapely.Geometry, value: int, rim: float = 0) -> None:
        for polygon in shapely.get_parts(shape):
            rings = [self._points(shapely.get_coordinates(ring)) for ring in (polygon.exterior, *polygon.interiors)]
            cv2.fillPoly(self.cells, rings, value, cv2.LINE_8, 4)
            if rim:
                cv2.polylines(self.cells, rings[:1], True, value, round(rim / CELL), cv2.LINE_8, 4)


def kinds(plan: Plan, box: Box) -> tuple[np.ndarray, np.ndarray]:
    """The kind of ground of every cell of a rectangle, and which are under a building (src/lib/world/paint.ts paints
    the same in the same order)."""
    sheet, roofs = _Sheet(box), _Sheet(box)
    square = shapely.box(box.x0 - 12, box.y0 - 12, box.x1 + 12, box.y1 + 12)
    houses = [plan.buildings[i] for i in plan.houses.query(square)]
    for house in houses:
        roofs.fill(house, 1)
    if houses:
        away = cv2.distanceTransform(1 - roofs.cells, cv2.DIST_L2, 3)
        sheet.cells[away < TOWN / CELL] = OTHER
    for house in houses:
        sheet.fill(house, PAVEMENT, rim=7)
    for i in sorted(plan.fields.query(square)):
        area = plan.areas[i]
        sheet.fill(area.polygon, _AREAS.get(Surface(area.surface), 0))
    near = sorted((plan.streets[i] for i in plan.lines.query(square)), key=lambda street: -street.way)
    for street in near:
        if street.way in DRIVEN and street.way != Way.MOTORWAY:
            sheet.line(street.line, street.width + 4.2, PAVEMENT)
    for street in near:
        if street.way != Way.PATH:
            kind = LANE if street.way == Way.CYCLEWAY else _PAVINGS[Paving(street.paving)]
            sheet.line(street.line, street.width, kind)
    return sheet.cells, roofs.cells > 0


def _cars(plan: Plan, tile: tuple[int, int], box: Box, sun: sunlight.Sun) -> np.ndarray:
    """The cells with a car or its shadow."""
    sheet = _Sheet(box)
    away, reach = math.radians(sun.azimuth), 1.5 / math.tan(math.radians(max(sun.elevation, 20)))
    shadow = (-math.sin(away) * reach, -math.cos(away) * reach)
    for col in (-1, 0, 1):
        for row in (-1, 0, 1):
            for car in plan.cars.get((tile[0] + col, tile[1] + row), []):
                along = np.array([math.cos(car.angle), math.sin(car.angle)]) * (car.long / 2 + 0.6)
                aside = np.array([-math.sin(car.angle), math.cos(car.angle)]) * (car.wide / 2 + 0.6)
                corners = np.array(
                    [(car.x, car.y) + along * a + aside * b for a, b in ((1, 1), (1, -1), (-1, -1), (-1, 1))]
                )
                sheet.fill(shapely.MultiPoint(np.vstack([corners, corners + shadow])).convex_hull, 1)
    return sheet.cells > 0


def without_crumbs(hidden: np.ndarray) -> np.ndarray:
    """What is hidden, with the bits of ground too small to tell what they are, like those between two crowns."""
    pieces, count = ndimage.label(ndimage.binary_opening(~hidden))
    sizes = np.bincount(pieces.ravel(), minlength=count + 1)
    sizes[0] = 0
    return sizes[pieces] < CRUMB / CELL**2


def spread(colours: np.ndarray, known: np.ndarray) -> np.ndarray:
    """The colour of the known cells around every cell: from as near as there are enough of them."""
    found = np.zeros_like(colours, dtype=np.float32)
    settled = np.zeros(known.shape, dtype=np.float32)
    weight = known.astype(np.float32)
    whole = colours[known].mean(axis=0) if known.any() else np.array([128.0] * 3)
    for sigma in (3, 9, 27, 81):
        times = 1 if sigma < 9 else 3 if sigma < 27 else 9
        size = (max(known.shape[1] // times, 1), max(known.shape[0] // times, 1))
        few = cv2.resize(weight, size, interpolation=cv2.INTER_AREA)
        sums = cv2.resize(colours.astype(np.float32) * weight[..., None], size, interpolation=cv2.INTER_AREA)
        few, sums = (cv2.GaussianBlur(v, (0, 0), sigma / times) for v in (few, sums))
        mean = sums / np.maximum(few, 1e-5)[..., None]
        mean, few = (cv2.resize(v, known.shape[::-1], interpolation=cv2.INTER_LINEAR) for v in (mean, few))
        share = np.clip(few / 0.12, 0, 1) * (1 - settled)
        found = found + mean * share[..., None]
        settled = settled + share
    return found + whole.astype(np.float32) * (1 - settled)[..., None]


def around(colours: np.ndarray, known: np.ndarray) -> np.ndarray:
    """The mean colour of the known cells in some 40 m around every cell: the same on both sides of a tile's edge."""
    size = (max(known.shape[1] // 9, 1), max(known.shape[0] // 9, 1))
    weight = known.astype(np.float32)
    few, sums = (
        cv2.GaussianBlur(cv2.resize(v, size, interpolation=cv2.INTER_AREA), (0, 0), 9)
        for v in (weight, colours.astype(np.float32) * weight[..., None])
    )
    mean = np.where(few[..., None] > 1e-3, sums / np.maximum(few, 1e-3)[..., None], colours[known].mean(axis=0))
    return cv2.resize(mean.astype(np.float32), known.shape[::-1], interpolation=cv2.INTER_LINEAR)


def understory(picture: np.ndarray, share: np.ndarray) -> np.ndarray:
    """The ground under the woods, by `share`: green instead of the blue black that is seen between the crowns."""
    seen = picture.mean(axis=2, keepdims=True)
    # What is bright is no shade between crowns: it is a wall, a path or dry grass with a branch over it.
    share = share[..., None] * np.clip((120 - seen) / 45, 0, 1) * 0.8
    light = 38 + 0.84 * seen
    return picture + (light * np.array([0.97, 1.04, 0.72], dtype=np.float32) - picture) * share


def bared(
    picture: np.ndarray,
    small: np.ndarray,
    ground: np.ndarray,
    hidden: np.ndarray,
    shaded: np.ndarray,
    woods: np.ndarray,
    inner: slice,
) -> np.ndarray:
    """A picture with its ground filled in.

    The rest are cells of the picture and what is around it, and `inner` says which are of the picture: their mean
    colour, the kind of ground (0 is left alone), what something hides, what was in the
    shade and which of what is left alone are woods.
    """
    side = picture.shape[0]
    light = small.astype(np.float32)
    # Metres of ground that have nothing around to be compared with keep their colour.
    want, gain, lift = light.copy(), np.ones_like(light), np.zeros_like(light)
    soft = cv2.GaussianBlur(light, (0, 0), 1.5)
    blue = soft[..., 2] / np.maximum(soft[..., 0], 1)
    for kind in range(1, KINDS):
        its = ground == kind
        seen = its & ~hidden
        lit = seen & ~shaded
        if lit.sum() < 60:
            lit = seen
        if not lit.any():
            continue
        # Shadows that the survey didn't foresee, like those of awnings: dark, and blue as the sky that lights them.
        typical = around(light, lit)
        bluish = blue > typical[..., 2] / np.maximum(typical[..., 0], 1) * 1.1
        missed = lit & bluish & (soft.mean(axis=2) < typical.mean(axis=2) * 0.76)
        if (lit & ~missed).sum() >= 60:
            lit &= ~missed
        usual = spread(light, lit)
        want[its] = usual[its]
        dim = seen & ~lit
        if dim.any():
            # What was in the shade keeps its marks and joints, but not its tone.
            before = spread(light, dim)
            level = np.clip(usual / np.maximum(before, 12), 0.6, 2.2)
            gain[dim] = level[dim]
            # So dark that its marks would be mostly noise: the rest of the light is added, not multiplied.
            lift[dim] = (usual - before * level)[dim]
    fill = (hidden & (ground > 0)).astype(np.float32)

    def grown(values: np.ndarray) -> np.ndarray:
        return cv2.resize(values[inner, inner], (side, side), interpolation=cv2.INTER_LINEAR)

    # The kerbs are drawn cell by cell: this takes their teeth away.
    want = cv2.GaussianBlur(want, (0, 0), 0.75)
    share = np.clip(grown(cv2.GaussianBlur(fill, (0, 0), 0.7)) * 2.2 - 0.35, 0, 1)[..., None]
    level, more = (grown(cv2.GaussianBlur(values, (0, 0), 1.0)) for values in (gain, lift))
    # Flat colour would look like a patch: it has the grain of the ground around.
    grain = np.random.default_rng(5).normal(0, 3.2, (side, side, 1)).astype(np.float32)
    out = (picture.astype(np.float32) * level + more) * (1 - share) + (
        grown(want) + cv2.GaussianBlur(grain, (0, 0), 0.8)[..., None] * 1.6
    ) * share
    out = understory(out, grown(cv2.GaussianBlur(woods.astype(np.float32), (0, 0), 1.0)))
    return np.clip(np.rint(out), 0, 255).astype(np.uint8)


def picture(tile: tuple[int, int]) -> Path:
    """The aerial picture of a tile with its ground bare, if it could be done, or as it was."""
    path = BARE / f"{tile[0]}_{tile[1]}.jpg"
    return path if path.exists() else sunlight.picture(tile)


def _small(tile: tuple[int, int]) -> np.ndarray | None:
    path = sunlight.picture(tile)
    if not path.exists():
        return None
    with Image.open(path) as image:
        image.draft("RGB", (SMALL, SMALL))
        return np.asarray(image.convert("RGB").resize((SMALL, SMALL), Image.Resampling.BOX))


# What the processes share.
_shared: dict = {}


def in_shade(heights: np.ndarray, sun: sunlight.Sun) -> np.ndarray:
    """The cells in the shade, and those that only just escape it: the survey isn't that precise."""
    # Flat ground escapes the shadow of the cell next to it by this much: with a low sun, by very little.
    flat = CELL * math.tan(math.radians(sun.elevation))
    return sunlight.shade(heights, sun) > -min(0.4, 0.6 * flat)


def _bare(tile: tuple[int, int]) -> bool:
    # Every process does its own work.
    cv2.setNumThreads(1)
    survey: Survey = _shared["survey"]
    target, source = BARE / f"{tile[0]}_{tile[1]}.jpg", sunlight.picture(tile)
    if target.exists() and target.stat().st_mtime > max(source.stat().st_mtime, _shared["newest"]):
        return True
    box = tile_box(*tile)
    wide = box.grow(AROUND)
    if not survey.covers((box.x0, box.y0, box.x1 - 1e-6, box.y1 - 1e-6)):
        return False
    ground, roofs = kinds(_shared["plan"], wide)
    if not ground.any():
        return False
    edge = int(AROUND / CELL)
    small = np.zeros((*ground.shape, 3), dtype=np.uint8)
    missing = np.ones(ground.shape, dtype=bool)
    for col in (-1, 0, 1):
        for row in (-1, 0, 1):
            part = _small((tile[0] + col, tile[1] + row))
            if part is None:
                continue
            top, left = edge + row * SMALL, edge + col * SMALL
            rows, cols = (slice(max(v, 0), min(v + SMALL, ground.shape[0])) for v in (top, left))
            small[rows, cols] = part[rows.start - top : rows.stop - top, cols.start - left : cols.stop - left]
            missing[rows, cols] = False
    relief = sunlight.relief(survey, wide)
    rim = (relief.heights.shape[0] - ground.shape[0]) // 2
    inside = (slice(rim, rim + ground.shape[0]), slice(rim, rim + ground.shape[1]))
    with Image.open(sunlight.ORTHO / f"{tile[0]}_{tile[1]}.jpg") as image:
        raw = np.asarray(image.convert("RGB"))
    heart = sunlight.relief(survey, box)
    sun, gap = sunlight.find_sun(heart.heights, raw)
    shaded = in_shade(relief.heights, sun)[inside] if gap > 0.12 else np.zeros(ground.shape, dtype=bool)
    plants = ndimage.binary_dilation(relief.plants[inside], iterations=2)
    # Along the edge of a shadow there is always a line that is neither lit nor dark.
    edge_of_shade = ndimage.binary_dilation(shaded) & ~ndimage.binary_erosion(shaded)
    walls = ndimage.binary_dilation(roofs | relief.roofs[inside], iterations=1)
    hidden = plants | walls | missing | edge_of_shade | _cars(_shared["plan"], tile, wide, sun)
    hidden = without_crumbs(hidden)
    # The roofs wear their own photograph.
    ground = np.where(roofs, 0, ground)
    woods = plants & ~roofs & (ground == 0)
    with Image.open(sunlight.picture(tile)) as image:
        whole = np.asarray(image.convert("RGB"))
    done = bared(whole, small, ground, hidden, shaded, woods, slice(edge, edge + SMALL))
    unfinished = target.with_suffix(".part")
    Image.fromarray(done).save(unfinished, "JPEG", quality=93)
    unfinished.replace(target)
    return True


def prepare(survey: Survey, where: Plan, tiles: list[tuple[int, int]]) -> int:
    """Bares the ground of every tile with a survey that has changed. Returns how many are done."""
    BARE.mkdir(parents=True, exist_ok=True)
    made_of = [path for path in (Path(__file__), overhead.FOUND) if path.exists()]
    _shared.update(survey=survey, plan=where, newest=max(path.stat().st_mtime for path in made_of))
    workers = max(1, (os.cpu_count() or 2) // 2)
    try:
        with ProcessPoolExecutor(workers, mp_context=multiprocessing.get_context("fork")) as pool:
            return sum(pool.map(_bare, tiles))
    finally:
        _shared.clear()
