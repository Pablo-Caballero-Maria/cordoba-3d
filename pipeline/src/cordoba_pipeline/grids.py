"""Height rasters: sampling, repairing and carving the river bed."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import shapely
from scipy import ndimage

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


def carve(terrain: Grid, river: shapely.Geometry) -> tuple[Grid, Grid]:
    """Digs the river bed and returns the new terrain and the level of the water.

    The IGN's terrain is flat on the water and keeps the bridges as if they were dams. The level is the
    lowest ground of the surroundings, smoothed along the river; the bed goes down from the banks.
    """
    wet = terrain.mask(river)
    low = np.where(wet, terrain.values, 1e4)
    low = ndimage.minimum_filter(low, size=9)
    level = masked_smooth(low, wet & (low < 1e3), 8)
    depth = np.minimum(ndimage.distance_transform_edt(wet) * terrain.cell * 0.35, 3.0)
    ground = np.where(wet, level - 0.4 - depth, terrain.values)
    bank = ndimage.binary_dilation(wet, iterations=2) & ~wet
    ground = np.where(bank, np.maximum(ground, level + 0.5), ground)
    return (
        Grid(ground.astype(np.float32), terrain.box, terrain.cell),
        Grid(level.astype(np.float32), terrain.box, terrain.cell),
    )


def load(river: shapely.Geometry) -> Heights:
    terrain = Grid.load("terrain", DETAIL, 5.0)
    ground, water = carve(terrain, river)
    return Heights(
        terrain=ground,
        water=water,
        buildings=Grid.load("buildings", DETAIL, 2.5),
        vegetation=Grid.load("vegetation", DETAIL, 2.5),
        landscape=Grid.load("landscape", LANDSCAPE, 25.0),
    )
