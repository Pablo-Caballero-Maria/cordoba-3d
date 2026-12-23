"""Height rasters: sampling, repairing and carving the river bed."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import shapely
from scipy import ndimage

from . import lidar
from .config import DETAIL, LANDSCAPE, RAW, Box


@dataclass(slots=True)
class Grid:
    """A raster whose row 0 is the north edge of its box."""

    values: np.ndarray
    box: Box
    cell: float

    @classmethod
    def load(cls, name: str, box: Box, cell: float) -> Grid:
        return cls(fill_gaps(np.load(RAW / "grids" / f"{name}.npy")), box, cell)

    def sample(self, x: np.ndarray | float, y: np.ndarray | float) -> np.ndarray:
        """Bilinear height at some points (cell centres hold the values)."""
        col = (np.asarray(x) - self.box.x0) / self.cell - 0.5
        row = (self.box.y1 - np.asarray(y)) / self.cell - 0.5
        return ndimage.map_coordinates(self.values, [np.atleast_1d(row), np.atleast_1d(col)], order=1, mode="nearest")

    def nearest(self, x: np.ndarray, y: np.ndarray) -> np.ndarray:
        col = np.clip(((x - self.box.x0) / self.cell).astype(int), 0, self.values.shape[1] - 1)
        row = np.clip(((self.box.y1 - y) / self.cell).astype(int), 0, self.values.shape[0] - 1)
        return self.values[row, col]

    def centres(self) -> tuple[np.ndarray, np.ndarray]:
        rows, cols = self.values.shape
        x = self.box.x0 + (np.arange(cols) + 0.5) * self.cell
        y = self.box.y1 - (np.arange(rows) + 0.5) * self.cell
        return x, y

    def mask(self, geometry: shapely.Geometry) -> np.ndarray:
        """The cells whose centre is inside a geometry."""
        found = np.zeros(self.values.shape, dtype=bool)
        x, y = self.centres()
        for piece in shapely.get_parts(geometry):
            shapely.prepare(piece)
            x0, y0, x1, y1 = piece.bounds
            cols = np.flatnonzero((x >= x0) & (x <= x1))
            rows = np.flatnonzero((y >= y0) & (y <= y1))
            if len(cols) and len(rows):
                gx, gy = np.meshgrid(x[cols], y[rows])
                found[rows[0] : rows[-1] + 1, cols[0] : cols[-1] + 1] |= shapely.contains_xy(piece, gx, gy)
        return found


def fill_gaps(values: np.ndarray) -> np.ndarray:
    """Replaces missing cells with their nearest neighbour."""
    empty = np.isnan(values)
    if not empty.any():
        return values
    nearest = ndimage.distance_transform_edt(empty, return_distances=False, return_indices=True)
    return values[tuple(nearest)]


def masked_smooth(values: np.ndarray, mask: np.ndarray, sigma: float) -> np.ndarray:
    """A Gaussian blur that only mixes the cells of the mask, and spreads their level outside it."""
    weight = ndimage.gaussian_filter(mask.astype(np.float32), sigma)
    total = ndimage.gaussian_filter(np.where(mask, values, 0).astype(np.float32), sigma)
    known = weight > 1e-4
    level = np.where(known, total / np.maximum(weight, 1e-4), np.nan)
    return fill_gaps(level.astype(np.float32))


@dataclass(slots=True)
class Heights:
    """Every height the world is built from."""

    terrain: Grid
    water: Grid
    buildings: Grid
    vegetation: Grid
    landscape: Grid
    # The half-metre survey, where there is one.
    survey: lidar.Survey = field(default_factory=lidar.Survey)


FINE = 2.5


def sharpen(terrain: Grid, survey: lidar.Survey) -> Grid:
    """The terrain with the detail of the fine survey: banks, ramps and slopes the national model smooths away.

    Where the laser did not reach the ground, under the buildings, the correction of the surroundings is spread.
    """
    times = round(terrain.cell / FINE)
    rows, cols = (side * times for side in terrain.values.shape)
    fine = Grid(np.empty((rows, cols), dtype=np.float32), terrain.box, FINE)
    x, y = fine.centres()
    col = (x - terrain.box.x0) / terrain.cell - 0.5
    row = (terrain.box.y1 - y) / terrain.cell - 0.5
    base = ndimage.map_coordinates(terrain.values, np.meshgrid(row, col, indexing="ij"), order=1, mode="nearest")
    change = np.full((rows, cols), np.nan, dtype=np.float32)
    block = round(FINE / lidar.CELL)
    side = lidar.CELLS // block
    for (west, south), layers in survey.squares.items():
        ground = np.asarray(layers[1]).reshape(side, block, side, block).transpose(0, 2, 1, 3).reshape(side, side, -1)
        seen = np.isfinite(ground).sum(axis=2)
        mean = np.where(seen > 3, np.nansum(ground, axis=2) / np.maximum(seen, 1), np.nan)
        left = round((west * lidar.SIDE - terrain.box.x0) / FINE)
        top = round((terrain.box.y1 - (south + 1) * lidar.SIDE) / FINE)
        r0, r1, c0, c1 = max(top, 0), min(top + side, rows), max(left, 0), min(left + side, cols)
        if r0 < r1 and c0 < c1:
            change[r0:r1, c0:c1] = mean[r0 - top : r1 - top, c0 - left : c1 - left] - base[r0:r1, c0:c1]
    # So far apart, one of the two is looking at something else: a bridge, a pit or a building site.
    known = np.isfinite(change) & (np.abs(change) < 8)
    if not known.any():
        return terrain
    spread = masked_smooth(np.where(known, change, 0), known, 3)
    fine.values = (base + np.where(known, change, spread)).astype(np.float32)
    return fine


def water_level(terrain: Grid, river: shapely.Geometry) -> Grid:
    """The level of the river: the lowest ground of the surroundings, smoothed along it.

    The IGN's terrain is flat on the water and keeps the bridges as if they were dams.
    """
    wet = terrain.mask(river)
    low = np.where(wet, terrain.values, 1e4)
    low = ndimage.minimum_filter(low, size=9)
    level = masked_smooth(low, wet & (low < 1e3), 8)
    return Grid(level.astype(np.float32), terrain.box, terrain.cell)


def dig(terrain: Grid, water: Grid, river: shapely.Geometry) -> Grid:
    """Digs the river bed, which goes down from the banks."""
    wet = terrain.mask(river)
    x, y = terrain.centres()
    gx, gy = np.meshgrid(x, y)
    level = water.sample(gx.ravel(), gy.ravel()).reshape(wet.shape)
    depth = np.minimum(ndimage.distance_transform_edt(wet) * terrain.cell * 0.35, 3.0)
    ground = np.where(wet, level - 0.4 - depth, terrain.values)
    bank = ndimage.binary_dilation(wet, iterations=max(round(10 / terrain.cell), 1)) & ~wet
    ground = np.where(bank, np.maximum(ground, level + 0.5), ground)
    return Grid(ground.astype(np.float32), terrain.box, terrain.cell)


def load(river: shapely.Geometry) -> Heights:
    terrain, survey = Grid.load("terrain", DETAIL, 5.0), lidar.load()
    water = water_level(terrain, river)
    return Heights(
        terrain=dig(sharpen(terrain, survey), water, river),
        water=water,
        buildings=Grid.load("buildings", DETAIL, 2.5),
        vegetation=Grid.load("vegetation", DETAIL, 2.5),
        landscape=Grid.load("landscape", LANDSCAPE, 25.0),
        survey=survey,
    )
