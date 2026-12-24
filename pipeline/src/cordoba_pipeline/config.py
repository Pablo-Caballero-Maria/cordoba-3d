"""Where the world is, how it is cut into tiles, and where files live.

Everything is in ETRS89 / UTM 30N (EPSG:25830), the reference system of the Spanish cadastre and the IGN.
The game uses metres from ORIGIN: x grows to the east, z grows to the south and y is the height above the
sea minus BASE_HEIGHT.
"""

from __future__ import annotations

from pathlib import Path
from typing import NamedTuple, overload

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
CACHE = ROOT / "pipeline" / ".cache"
RAW = CACHE / "raw"
WORK = CACHE / "work"
OUT = ROOT / "public" / "world"
# The orthophoto of every tile, at the detail it was published with (15 cm).
ORTHO = RAW / "ortho-15cm"
ORTHO_PIXELS = 3328

CRS = "EPSG:25830"

# The south-west corner of the Patio de los Naranjos, more or less: the heart of the city.
ORIGIN = (343_500.0, 4_193_750.0)
BASE_HEIGHT = 80.0

TILE = 500.0


class Box(NamedTuple):
    """An axis-aligned rectangle in EPSG:25830."""

    x0: float
    y0: float
    x1: float
    y1: float

    @property
    def width(self) -> float:
        return self.x1 - self.x0

    @property
    def height(self) -> float:
        return self.y1 - self.y0

    def grow(self, metres: float) -> Box:
        return Box(self.x0 - metres, self.y0 - metres, self.x1 + metres, self.y1 + metres)

    def contains(self, x: float, y: float) -> bool:
        return self.x0 <= x < self.x1 and self.y0 <= y < self.y1


# The continuous city: from the Sierra's first slopes to the campiña, and from Poniente to Levante.
CITY = Box(339_000, 4_190_500, 348_000, 4_198_500)
# Medina Azahara, the caliphs' city, 8 km to the west.
MEDINA_AZAHARA = Box(335_000, 4_194_500, 337_000, 4_196_500)
# Everything the detailed rasters must cover, and the distant landscape around it.
DETAIL = Box(334_500, 4_190_000, 348_500, 4_199_000)
LANDSCAPE = Box(323_500, 4_173_750, 363_500, 4_213_750)

REGIONS = (CITY, MEDINA_AZAHARA)


def tile_box(col: int, row: int) -> Box:
    """The rectangle of a tile. Columns grow to the east and rows to the south, from ORIGIN."""
    x0 = ORIGIN[0] + col * TILE
    y1 = ORIGIN[1] - row * TILE
    return Box(x0, y1 - TILE, x0 + TILE, y1)


def tile_of(x: float, y: float) -> tuple[int, int]:
    """The tile a point falls in."""
    return int((x - ORIGIN[0]) // TILE), int((ORIGIN[1] - y) // TILE)


def all_tiles() -> list[tuple[int, int]]:
    """Every tile of the detailed world: those whose centre is inside one of the regions."""
    cols = range(-20, 12)
    rows = range(-12, 10)
    found = []
    for col in cols:
        for row in rows:
            box = tile_box(col, row)
            cx, cy = (box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2
            if any(region.contains(cx, cy) for region in REGIONS):
                found.append((col, row))
    return found


@overload
def to_local(x: float, y: float) -> tuple[float, float]: ...
@overload
def to_local(x: np.ndarray, y: np.ndarray) -> tuple[np.ndarray, np.ndarray]: ...
def to_local(x, y):
    """EPSG:25830 to the game's (x, z)."""
    return x - ORIGIN[0], ORIGIN[1] - y
