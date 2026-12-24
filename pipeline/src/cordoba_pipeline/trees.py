"""Finds the city's trees in the LiDAR vegetation heights and in the inventories."""

from __future__ import annotations

import multiprocessing
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from enum import IntEnum

import numpy as np
import shapely
from PIL import Image, ImageDraw
from scipy import ndimage, spatial

from . import sunlight
from .buildings import OLD_TOWN, Photo
from .config import MEDINA_AZAHARA, Box, tile_box, tile_of
from .grids import Grid, Heights
from .lidar import CELL, SIDE
from .osm import Osm, number


class Species(IntEnum):
    """The shape of a tree (src/lib/world/styles.ts mirrors these numbers)."""

    BROADLEAF = 0
    ORANGE = 1
    PALM = 2
    CYPRESS = 3
    PINE = 4
    HOLM_OAK = 5
    OLIVE = 6
    POPLAR = 7


_NAMES = {
    "citrus": Species.ORANGE, "naranjo": Species.ORANGE, "phoenix": Species.PALM, "washingtonia": Species.PALM,
    "palm": Species.PALM, "trachycarpus": Species.PALM, "cupressus": Species.CYPRESS, "cipr": Species.CYPRESS,
    "pinus": Species.PINE, "pino": Species.PINE, "cedrus": Species.PINE, "quercus": Species.HOLM_OAK,
    "encina": Species.HOLM_OAK, "olea": Species.OLIVE, "olivo": Species.OLIVE, "populus": Species.POPLAR,
    "ulmus": Species.BROADLEAF, "platanus": Species.BROADLEAF, "celtis": Species.BROADLEAF,
}  # fmt: skip

USUAL_HEIGHT = {
    Species.BROADLEAF: 8.0, Species.ORANGE: 4.0, Species.PALM: 10.0, Species.CYPRESS: 9.0, Species.PINE: 10.0,
    Species.HOLM_OAK: 6.0, Species.OLIVE: 4.0, Species.POPLAR: 14.0,
}  # fmt: skip


@dataclass(slots=True)
class Trees:
    x: np.ndarray
    y: np.ndarray
    height: np.ndarray
    species: np.ndarray
    # Metres across the crown; 0 if nobody has measured it.
    width: np.ndarray
    # The colour (0-255) the orthophoto shows where they are.
    colour: np.ndarray
    # What the survey took for plants and the photo says is something else: x, y, height and width.
    others: np.ndarray


def species_of(text: str) -> Species | None:
    text = text.lower()
    return next((kind for name, kind in _NAMES.items() if name in text), None)


def _inventory(osm: Osm) -> list[tuple[float, float, float, int]]:
    """The trees people have mapped one by one or in rows: position, height (0 if unknown) and species (-1)."""
    found = []
    for node in osm.nodes:
        if node.tags.get("natural") == "tree":
            text = " ".join(
                node.tags.get(k, "") for k in ("species", "genus", "species:es", "taxon", "leaf_type", "name")
            )
            kind = species_of(text)
            found.append((node.shape.x, node.shape.y, number(node.tags.get("height")), -1 if kind is None else kind))
    for line in osm.lines:
        if line.tags.get("natural") == "tree_row":
            kind = species_of(" ".join(line.tags.values()))
            count = max(2, round(line.shape.length / 6.5) + 1)
            for step in np.linspace(0, line.shape.length, count):
                point = line.shape.interpolate(step)
                found.append((point.x, point.y, 0.0, -1 if kind is None else kind))
    return found


def crowns(vegetation: Grid, blocked: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """The tops of the vegetation: local maxima that are not the noise of a building's edge."""
    values = np.where(blocked, 0, vegetation.values)
    solid = ndimage.uniform_filter((values > 1.8).astype(np.float32), 3) >= 0.4
    smooth = ndimage.gaussian_filter(values, 0.8)
    peaks = (smooth == ndimage.maximum_filter(smooth, size=3)) & (values > 2.4) & (values < 38) & solid
    rows, cols = np.nonzero(peaks)
    jitter = np.random.default_rng(7).uniform(-0.9, 0.9, (2, len(rows)))
    x = vegetation.box.x0 + (cols + 0.5) * vegetation.cell + jitter[0]
    y = vegetation.box.y1 - (rows + 0.5) * vegetation.cell + jitter[1]
    return x, y, ndimage.maximum_filter(values, size=3)[rows, cols]


def _apart(points: np.ndarray, height: np.ndarray) -> np.ndarray:
    """Which tops are trees and not another branch of a taller neighbour: the taller, the wider its crown."""
    tree = spatial.KDTree(points)
    reach = np.maximum(2.0, 0.7 + 0.17 * height)
    kept = np.ones(len(points), dtype=bool)
    for i in np.argsort(-height):
        if kept[i]:
            near = np.array(tree.query_ball_point(points[i], reach[i]), dtype=int)
            kept[near[near != i]] = False
    return kept


def measure_crowns(tall: np.ndarray, blocked: np.ndarray, cell: float = CELL) -> np.ndarray:
    """The trees in a raster of plant heights above the ground (0 where there are none): one row each with its
    column, its row (in cells), its height and the width of its crown."""
    tall = np.where(tall > 45, 0, tall)
    # The laser goes through the leaves: small holes belong to the crown around them, but not what is beyond its edge.
    filled = np.where(tall > 0, tall, ndimage.grey_closing(tall, 3))
    smooth = ndimage.gaussian_filter(filled, 1.2)
    peaks = (smooth == ndimage.maximum_filter(smooth, size=5)) & (smooth > 1.4) & ~blocked
    rows, cols = np.nonzero(peaks)
    if not len(rows):
        return np.zeros((0, 4))
    height = ndimage.maximum_filter(tall, 3)[rows, cols]
    points = np.column_stack([cols, rows]) * cell
    good = height > 2.0
    good[good] = _apart(points[good], height[good])
    points, height = points[good], height[good]
    if not len(points):
        return np.zeros((0, 4))
    # Every leafy cell belongs to the nearest tree that is tall enough to have it.
    leaf_rows, leaf_cols = np.nonzero(filled > 1.2)
    leaves = np.column_stack([leaf_cols, leaf_rows]) * cell
    distance, owner = spatial.KDTree(points).query(leaves, distance_upper_bound=9.0)
    mine = np.isfinite(distance)
    mine[mine] = filled[leaf_rows, leaf_cols][mine] > 0.3 * height[owner[mine]]
    area = np.bincount(owner[mine], minlength=len(points)) * cell * cell
    solid = area >= 2.5
    width = 2 * np.sqrt(area / np.pi)
    return np.column_stack([points / cell, height, width])[solid]


def surveyed(heights: Heights, footprints: list[shapely.Polygon]) -> np.ndarray:
    """The trees of the fine survey: x, y, height and width."""
    tree = shapely.STRtree(footprints)
    jobs = []
    for west, south in heights.survey.squares:
        box = Box(west * SIDE, south * SIDE, west * SIDE + SIDE, south * SIDE + SIDE)
        inside = [footprints[i] for i in tree.query(shapely.box(*box))]
        jobs.append((box, (west, south), inside))
    global _heights
    _heights = heights
    with ProcessPoolExecutor(8, mp_context=multiprocessing.get_context("fork")) as pool:
        found = list(pool.map(_square, jobs))
    return np.concatenate(found) if found else np.zeros((0, 4))


# What the processes share: it is too big to be sent to each of them.
_heights: Heights | None = None


def _square(job: tuple[Box, tuple[int, int], list[shapely.Polygon]]) -> np.ndarray:
    box, square, inside = job
    assert _heights is not None
    layers = _heights.survey.squares[square]
    plants = np.asarray(layers[2])
    count = plants.shape[0]
    image = Image.new("1", (count, count))
    draw = ImageDraw.Draw(image)
    for polygon in inside:
        draw.polygon([((x - box.x0) / CELL, (box.y1 - y) / CELL) for x, y in polygon.exterior.coords], fill=1)
        for ring in polygon.interiors:
            draw.polygon([((x - box.x0) / CELL, (box.y1 - y) / CELL) for x, y in ring.coords], fill=0)
    steps = (np.arange(count) + 0.5) * CELL
    gx, gy = np.meshgrid(box.x0 + steps, box.y1 - steps)
    ground = _heights.terrain.sample(gx.ravel(), gy.ravel()).reshape(count, count)
    tall = np.where(np.isfinite(plants), plants - ground, 0)
    found = measure_crowns(np.maximum(tall, 0), np.array(image) | np.isfinite(layers[0]))
    x, y = box.x0 + (found[:, 0] + 0.5) * CELL, box.y1 - (found[:, 1] + 0.5) * CELL
    return np.column_stack([x, y, found[:, 2], found[:, 3]])


def guess(x: np.ndarray, y: np.ndarray, height: np.ndarray, river: shapely.Geometry) -> np.ndarray:
    """The likeliest species of a tree nobody has identified, from where it grows and how tall it is."""
    rng = np.random.default_rng(11)
    dice = rng.random(len(x))
    points = shapely.points(x, y)
    kind = np.full(len(x), int(Species.BROADLEAF))
    hills = (y > 4_197_300) | (x < MEDINA_AZAHARA.x1)
    kind[hills] = np.where(dice[hills] < 0.6, Species.HOLM_OAK, Species.PINE)
    old = shapely.contains(OLD_TOWN, points)
    kind[old & (height < 6.5)] = Species.ORANGE
    kind[old & (height >= 9) & (dice < 0.3)] = Species.PALM
    shapely.prepare(river)
    shore = shapely.dwithin(river, points, 45)
    kind[shore] = np.where(dice[shore] < 0.65, Species.POPLAR, Species.BROADLEAF)
    town = ~hills & ~old & ~shore
    kind[town & (dice < 0.07) & (height > 7)] = Species.PALM
    kind[town & (dice > 0.86) & (height > 6)] = Species.PINE
    kind[town & (dice > 0.8) & (height < 5)] = Species.OLIVE
    return kind


def slender(height: np.ndarray, width: np.ndarray) -> np.ndarray:
    """Tall and thin: palms, cypresses and poplars."""
    return (width > 0) & (height > 6) & (height > 1.9 * width)


def find(
    osm: Osm,
    heights: Heights,
    blocked: np.ndarray,
    river: shapely.Geometry,
    tiles: list[tuple[int, int]],
    footprints: list[shapely.Polygon],
) -> Trees:
    x, y, tall = crowns(heights.vegetation, blocked)
    squares = heights.survey.squares
    coarse = np.array([(int(a // SIDE), int(b // SIDE)) not in squares for a, b in zip(x, y, strict=True)], dtype=bool)
    x, y, tall = x[coarse], y[coarse], tall[coarse]
    keep = np.zeros(len(x), dtype=bool)
    for tile in tiles:
        box = tile_box(*tile)
        here = np.flatnonzero((x >= box.x0) & (x < box.x1) & (y >= box.y0) & (y < box.y1))
        if len(here):
            near = [
                photo_colours(tile, x[here] + dx, y[here] + dy) for dx, dy in ((0, 0), (1.2, 0), (0, 1.2), (-1, -1))
            ]
            red, green, blue = sunlight.through_air(np.mean(near, axis=0)).T
            keep[here] = (green - red > -7) & (green >= blue - 6)
    # The LiDAR also takes the bridges for tall plants in the middle of the river.
    keep &= ~shapely.contains_xy(river.buffer(-2), x, y)
    x, y, tall = x[keep], y[keep], tall[keep]
    fine = surveyed(heights, footprints)
    world = set(tiles)
    fine = fine[np.array([tile_of(a, b) in world for a, b in fine[:, :2]], dtype=bool)]
    alive = are_plants(look_at(fine[:, 0], fine[:, 1], fine[:, 3]), fine[:, 2])
    others, fine = fine[~alive], fine[alive]
    wide = np.concatenate([np.zeros(len(x)), fine[:, 3]])
    x, y, tall = (np.concatenate([old, fine[:, i]]) for i, old in enumerate((x, y, tall)))
    kind = guess(x, y, tall, river)
    thin = slender(tall, wide)
    dice = np.random.default_rng(13).random(len(x))
    shore = kind == Species.POPLAR
    kind[thin & ~shore] = np.where(dice[thin & ~shore] < 0.6, Species.PALM, Species.CYPRESS)
    kind[(kind == Species.PALM) & (wide > 7)] = Species.BROADLEAF

    mapped = np.array(_inventory(osm))
    known = spatial.KDTree(mapped[:, :2])
    distance, nearest = known.query(np.column_stack([x, y]), distance_upper_bound=5)
    named = np.isfinite(distance)
    said = mapped[nearest[named], 3].astype(int)
    kind[named] = np.where(said >= 0, said, kind[named])

    seen = spatial.KDTree(np.column_stack([x, y]))
    alone = ~np.isfinite(seen.query(mapped[:, :2], distance_upper_bound=4)[0])
    extra = mapped[alone]
    extra_kind = np.where(
        extra[:, 3] >= 0, extra[:, 3], guess(extra[:, 0], extra[:, 1], np.full(len(extra), 5.0), river)
    )
    usual = np.array([USUAL_HEIGHT[Species(int(k))] for k in extra_kind])
    variety = np.random.default_rng(5).uniform(0.8, 1.2, len(extra))
    x, y = np.concatenate([x, extra[:, 0]]), np.concatenate([y, extra[:, 1]])
    wide = np.concatenate([wide, np.zeros(len(extra))])
    return Trees(
        x=x,
        y=y,
        height=np.concatenate([tall, np.where(extra[:, 2] > 1, extra[:, 2], usual * variety)]),
        species=np.concatenate([kind, extra_kind]).astype(np.uint8),
        width=wide,
        colour=crown_colours(look_at(x, y, wide)),
        others=others,
    )


def look_at(x: np.ndarray, y: np.ndarray, width: np.ndarray) -> np.ndarray:
    """What the photo shows in every crown: the colour of nine points of each. Black where there is no photo."""
    found = np.zeros((len(x), 9, 3), dtype=np.float32)
    reach = np.where(width > 0, width, 3.0) * 0.25
    where = np.array([tile_of(a, b) for a, b in zip(x, y, strict=True)]).reshape(-1, 2)
    for tile in np.unique(where, axis=0):
        here = (where == tile).all(axis=1)
        spot, away = (int(tile[0]), int(tile[1])), reach[here]
        # People have also mapped trees beyond the edge of the world.
        if not sunlight.picture(spot).exists():
            continue
        near = [photo_colours(spot, x[here], y[here])]
        for turn in np.linspace(0, 2 * np.pi, 8, endpoint=False):
            near.append(photo_colours(spot, x[here] + away * np.cos(turn), y[here] + away * np.sin(turn)))
        found[here] = np.stack(near, axis=1)
    return found


def greenness(colours: np.ndarray) -> np.ndarray:
    """How much greener than grey: the excess of green over red and blue, as a share of all the light."""
    red, green, blue = np.moveaxis(colours, -1, 0)
    return (2 * green - red - blue) / (red + green + blue + 1)


LEAF = 0.04


def are_plants(seen: np.ndarray, height: np.ndarray) -> np.ndarray:
    """Tells plants from the parasols, tables, lamps and awnings that the LiDAR also takes for them."""
    leaves = (greenness(seen) > LEAF).sum(axis=1)
    light = seen.mean(axis=(1, 2))
    # What stands as high as a tree is one more easily: some have lost their leaves.
    return np.where(height < 6, leaves >= 2, (leaves >= 1) | (light < 90)) & (light > 0)


def crown_colours(seen: np.ndarray) -> np.ndarray:
    """The mean colour of the leaves of every crown; black if none are seen."""
    leaves = greenness(seen) > LEAF
    count = leaves.sum(axis=1, keepdims=True)
    mean = (seen * leaves[..., None]).sum(axis=1) / np.maximum(count, 1)
    return np.where(count >= 2, mean, 0).astype(np.float32)


_photos: dict[tuple[int, int], Photo] = {}


def photo_colours(tile: tuple[int, int], x: np.ndarray, y: np.ndarray) -> np.ndarray:
    if tile not in _photos:
        _photos.clear()
        _photos[tile] = Photo(tile)
    return _photos[tile].colours(x, y).astype(np.float32)
