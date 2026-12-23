"""Finds the city's trees in the LiDAR vegetation heights and in the inventories."""

from __future__ import annotations

from dataclasses import dataclass
from enum import IntEnum

import numpy as np
import shapely
from scipy import ndimage, spatial

from .buildings import OLD_TOWN, Photo
from .config import MEDINA_AZAHARA, tile_box
from .grids import Grid, Heights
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


def find(
    osm: Osm, heights: Heights, blocked: np.ndarray, river: shapely.Geometry, tiles: list[tuple[int, int]]
) -> Trees:
    x, y, tall = crowns(heights.vegetation, blocked)
    keep = np.zeros(len(x), dtype=bool)
    for tile in tiles:
        box = tile_box(*tile)
        here = np.flatnonzero((x >= box.x0) & (x < box.x1) & (y >= box.y0) & (y < box.y1))
        if len(here):
            near = [
                photo_colours(tile, x[here] + dx, y[here] + dy) for dx, dy in ((0, 0), (1.2, 0), (0, 1.2), (-1, -1))
            ]
            red, green, blue = np.mean(near, axis=0).T
            keep[here] = (green - red > -7) & (green >= blue - 6)
    # The LiDAR also takes the bridges for tall plants in the middle of the river.
    keep &= ~shapely.contains_xy(river.buffer(-2), x, y)
    x, y, tall = x[keep], y[keep], tall[keep]
    kind = guess(x, y, tall, river)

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
    return Trees(
        x=np.concatenate([x, extra[:, 0]]),
        y=np.concatenate([y, extra[:, 1]]),
        height=np.concatenate([tall, np.where(extra[:, 2] > 1, extra[:, 2], usual * variety)]),
        species=np.concatenate([kind, extra_kind]).astype(np.uint8),
    )


_photos: dict[tuple[int, int], Photo] = {}


def photo_colours(tile: tuple[int, int], x: np.ndarray, y: np.ndarray) -> np.ndarray:
    if tile not in _photos:
        _photos.clear()
        _photos[tile] = Photo(tile)
    return _photos[tile].colours(x, y).astype(np.float32)
