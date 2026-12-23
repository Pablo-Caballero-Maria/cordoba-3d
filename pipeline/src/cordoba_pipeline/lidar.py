"""The IGN's LiDAR point clouds (PNOA, third coverage, 2024) as fine rasters of roofs, ground and plants.

The files are downloaded by hand (pipeline/README.md says how) into `.cache/raw/lidar`. This module turns each square
kilometre into three layers of half-metre cells, which is what the roofs (planes.py) and the trees are read from.
Where there are no files the world is built from the IGN's 2.5 m models, as before.
"""

from __future__ import annotations

import os
import re
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from .config import RAW, WORK, Box

CLOUDS = RAW / "lidar"
LAYERS = WORK / "lidar"

CELL = 0.5
SIDE = 1000.0
CELLS = int(SIDE / CELL)

GROUND, ROOF = 2, 6
PLANTS = (3, 4, 5)
# A cell with points this far apart is on the edge of something: its mean is nobody's height.
EDGE = 0.8

NAME = re.compile(r"PNOA_\d{4}_AND_(\d{3})-(\d{4})_H30_NPC\d+\.laz$", re.IGNORECASE)


def corner(name: str) -> tuple[int, int] | None:
    """The kilometre of a file: the west and the *south* edge, in km (its name says the north-west corner)."""
    found = NAME.search(name)
    return (int(found[1]), int(found[2]) - 1) if found else None


def _cells(x: np.ndarray, y: np.ndarray, west: float, north: float) -> np.ndarray:
    col = np.clip(((x - west) / CELL).astype(np.int32), 0, CELLS - 1)
    row = np.clip(((north - y) / CELL).astype(np.int32), 0, CELLS - 1)
    return row * CELLS + col


def level(cell: np.ndarray, z: np.ndarray, count: int, edge: float = EDGE) -> np.ndarray:
    """The mean height of the points of every cell; NaN where there are none or they are of two levels."""
    number = np.bincount(cell, minlength=count)
    total = np.bincount(cell, z, minlength=count)
    high, low = np.full(count, -np.inf), np.full(count, np.inf)
    np.maximum.at(high, cell, z)
    np.minimum.at(low, cell, z)
    good = (number > 0) & (high - low <= edge)
    return np.where(good, total / np.maximum(number, 1), np.nan).astype(np.float32)


def top(cell: np.ndarray, z: np.ndarray, count: int) -> np.ndarray:
    """The highest point of every cell, or NaN."""
    high = np.full(count, -np.inf)
    np.maximum.at(high, cell, z)
    return np.where(np.isfinite(high), high, np.nan).astype(np.float32)


def _rasterise(path: Path) -> bool:
    """Writes the layers of a cloud, if they are not there yet. False if the file is cut short."""
    import laspy
    from lazrs import LazrsError  # ty: ignore[missing-module-member]

    west, south = corner(path.name) or (0, 0)
    out = LAYERS / f"{west}_{south}.npy"
    if out.exists() and out.stat().st_mtime > path.stat().st_mtime:
        return True
    try:
        cloud = laspy.read(path)
    except (LazrsError, laspy.errors.LaspyException, ValueError, EOFError) as error:
        print(f"  {path.name} is not complete, skipped ({error})")
        return False
    x, y, z = np.asarray(cloud.x), np.asarray(cloud.y), np.asarray(cloud.z)
    kind = np.asarray(cloud.classification)
    cell = _cells(x, y, west * 1000.0, south * 1000.0 + SIDE)
    count = CELLS * CELLS
    layers = [level(cell[kind == wanted], z[kind == wanted], count) for wanted in (ROOF, GROUND)]
    plants = np.isin(kind, PLANTS)
    layers.append(top(cell[plants], z[plants], count))
    partial = out.with_suffix(f".{os.getpid()}.npy")
    np.save(partial, np.stack(layers).reshape(3, CELLS, CELLS))
    partial.replace(out)
    return True


@dataclass(slots=True)
class Window:
    """A rectangle of the survey: heights above the sea, row 0 to the north, NaN where nothing was seen."""

    box: Box
    roof: np.ndarray
    ground: np.ndarray
    plants: np.ndarray

    def centres(self) -> tuple[np.ndarray, np.ndarray]:
        rows, cols = self.roof.shape
        return np.meshgrid(
            self.box.x0 + (np.arange(cols) + 0.5) * CELL,
            self.box.y1 - (np.arange(rows) + 0.5) * CELL,
        )


@dataclass(slots=True)
class Survey:
    """Every square kilometre there is a cloud for."""

    squares: dict[tuple[int, int], np.ndarray] = field(default_factory=dict)

    def covers(self, bounds: tuple[float, float, float, float]) -> bool:
        x0, y0, x1, y1 = (int(v // SIDE) for v in bounds)
        return all((col, row) in self.squares for col in range(x0, x1 + 1) for row in range(y0, y1 + 1))

    def window(self, bounds: tuple[float, float, float, float]) -> Window:
        """The cells that touch some bounds."""
        first_col, last_col = int(bounds[0] // CELL), int(bounds[2] // CELL) + 1
        first_row, last_row = int(bounds[1] // CELL), int(bounds[3] // CELL) + 1
        found = np.full((3, last_row - first_row, last_col - first_col), np.nan, dtype=np.float32)
        for (west, south), layers in self.squares.items():
            left, low = west * int(SIDE / CELL), south * int(SIDE / CELL)
            c0, c1 = max(first_col, left), min(last_col, left + CELLS)
            r0, r1 = max(first_row, low), min(last_row, low + CELLS)
            if c0 < c1 and r0 < r1:
                # Rows go down from the north edge, cells up from the south.
                found[:, last_row - r1 : last_row - r0, c0 - first_col : c1 - first_col] = layers[
                    :, low + CELLS - r1 : low + CELLS - r0, c0 - left : c1 - left
                ]
        box = Box(first_col * CELL, first_row * CELL, last_col * CELL, last_row * CELL)
        return Window(box, *found)


def load() -> Survey:
    """The survey, rasterising the clouds that are new. Empty if nobody has downloaded them."""
    paths = sorted(p for p in CLOUDS.glob("*") if corner(p.name)) if CLOUDS.exists() else []
    if not paths:
        return Survey()
    LAYERS.mkdir(parents=True, exist_ok=True)
    # Each cloud takes about 1 GB while it is read.
    with ProcessPoolExecutor(max_workers=min(6, os.cpu_count() or 1)) as pool:
        whole = list(pool.map(_rasterise, paths))
    squares = {}
    for path in (path for path, good in zip(paths, whole, strict=True) if good):
        west, south = corner(path.name) or (0, 0)
        squares[west, south] = np.load(LAYERS / f"{west}_{south}.npy", mmap_mode="r")
    return Survey(squares)
