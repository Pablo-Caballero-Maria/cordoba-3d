"""Takes the haze and the sun out of the orthophoto.

Two kilometres of air lie between the camera and the ground, and their bluish light covers everything: not even the
blackest shadow is black. That light is subtracted first.

The aerial picture was taken on a sunny day: it carries the shadows of that hour, and the slopes that looked at the sun
are lighter than the others. The game has its own sun, so those shadows would be wrong all day long. The LiDAR knows the
height of everything, so the shadows can be computed: the position of the sun is the one whose shadows best match the
dark parts of the picture, and then the shaded pixels are lifted to the level of their lit neighbours.
"""

from __future__ import annotations

import math
import multiprocessing
import os
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from functools import partial
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

from .config import ORTHO, ORTHO_PIXELS, WORK, Box, tile_box
from .lidar import CELL, Survey

DAYLIGHT = WORK / "daylight"

# Shadows are followed this far; what stands further away hides very little sun.
REACH = 60.0
# What is around a tile throws shadows into it.
MARGIN = 60.0
RIM = int(MARGIN / CELL)
# How much of the light on level ground comes from the sky and not from the sun.
SKY = 0.35
# The most that a shadow changes a colour, apart from darkening it.
TINGE = 0.12
# Pictures are stored with this curve, and light adds up without it.
GAMMA = 2.2


# The darkest colour of the whole city's pictures: what the air adds. And how much light they lack.
HAZE = np.array([37, 47, 52]) / 255
GAIN = 1.5

_AIR = HAZE**GAMMA
_LEVELS = np.arange(256)[:, None] / 255
_CLEAR = np.clip(np.clip(_LEVELS**GAMMA - _AIR, 0, None) / (1 - _AIR) * GAIN, 0, 1) ** (1 / GAMMA) * 255


def clear(pixels: np.ndarray) -> np.ndarray:
    """The colours (0-255) of the ground without the air in between."""
    return np.stack([np.round(_CLEAR[pixels[..., c], c]) for c in range(3)], axis=-1).astype(np.uint8)


def through_air(colour: np.ndarray) -> np.ndarray:
    """How the camera saw a clear colour."""
    light = (np.asarray(colour, dtype=np.float64) / 255) ** GAMMA / GAIN * (1 - _AIR) + _AIR
    return light ** (1 / GAMMA) * 255


@dataclass(frozen=True, slots=True)
class Sun:
    """Where the light came from: degrees clockwise from the north and above the horizon."""

    azimuth: float
    elevation: float


@dataclass(frozen=True, slots=True)
class Relief:
    """Half-metre heights of a rectangle and MARGIN metres around it, and which cells are of a plant or a roof."""

    heights: np.ndarray
    plants: np.ndarray
    roofs: np.ndarray


def relief(survey: Survey, box: Box) -> Relief:
    """The height of whatever is on top in every cell, plants included."""
    around = (box.x0 - MARGIN, box.y0 - MARGIN, box.x1 + MARGIN - 1e-6, box.y1 + MARGIN - 1e-6)
    window = survey.window(around)
    hard = np.fmax(window.roof, window.ground)
    top = np.fmax(hard, window.plants)
    empty = np.isnan(top)
    if empty.all():
        return Relief(np.zeros_like(top), ~empty, ~empty)
    nearest = ndimage.distance_transform_edt(empty, return_distances=False, return_indices=True)
    low = ndimage.minimum_filter(np.where(np.isnan(window.ground), np.inf, window.ground), size=15)
    plants = (window.plants > low + 1.5) & ~(window.roof > window.plants - 0.5)
    roofs = ndimage.binary_closing(~np.isnan(window.roof), iterations=2) & np.isnan(window.ground)
    return Relief(top[tuple(nearest)], plants, roofs)


def _shift(values: np.ndarray, rows: float, cols: float) -> np.ndarray:
    """The raster moved some cells (rounded), repeating its edge."""
    r, c = round(rows), round(cols)
    height, width = values.shape
    at_row = np.clip(np.arange(height) - r, 0, height - 1)
    at_col = np.clip(np.arange(width) - c, 0, width - 1)
    return values[at_row[:, None], at_col[None, :]]


def shade(heights: np.ndarray, sun: Sun, cell: float = CELL, reach: float = REACH) -> np.ndarray:
    """How many metres under the edge of a shadow every cell is (negative if the sun reaches it)."""
    angle = math.radians(sun.azimuth)
    fall = math.tan(math.radians(sun.elevation))
    deepest = np.full(heights.shape, -np.inf, dtype=np.float32)
    distance = cell
    while distance < reach:
        # What stands towards the sun, seen from here.
        rows, cols = math.cos(angle) * distance / cell, -math.sin(angle) * distance / cell
        deepest = np.maximum(deepest, _shift(heights, rows, cols) - distance * fall - heights)
        distance += cell * (1 if distance < 12 else 2)
    return deepest


def _light(picture: np.ndarray) -> np.ndarray:
    return np.log(picture.astype(np.float32).mean(axis=2) + 6.0)


def _smaller(values: np.ndarray, times: int) -> np.ndarray:
    """The mean of every block of cells."""
    side = values.shape[0] // times
    return values[: side * times, : side * times].reshape(side, times, side, times).mean(axis=(1, 3), dtype=np.float32)


def find_sun(heights: np.ndarray, picture: np.ndarray) -> tuple[Sun, float]:
    """The sun whose shadows are where the picture is dark, and how much darker they are (in log units)."""
    best, gap = Sun(180, 48), 0.0

    def look(times: int, candidates: list[Sun]) -> None:
        nonlocal best, gap
        coarse, cell = heights[::times, ::times], CELL * times
        inside = slice(RIM // times, -RIM // times)
        side = coarse[inside, inside].shape[0]
        light = _light(np.asarray(Image.fromarray(picture).resize((side, side), Image.Resampling.BOX)))
        top = -1.0
        for sun in candidates:
            dark = shade(coarse, sun, cell, 40.0)[inside, inside] > 0
            share = float(dark.mean())
            if not 0.002 < share < 0.8:
                continue
            found = float(light[~dark].mean() - light[dark].mean())
            if found * math.sqrt(share * (1 - share)) > top:
                top, best, gap = found * math.sqrt(share * (1 - share)), sun, found

    def near(turn: float, lift: float, lifts: int) -> list[Sun]:
        around = range(-lifts, lifts + 1)
        return [Sun(best.azimuth + a * turn, best.elevation + e * lift) for a in (-1, 0, 1) for e in around]

    # The flights are around noon, from spring to autumn.
    look(4, [Sun(a, e) for a in range(90, 271, 15) for e in range(30, 76, 9)])
    look(2, near(7, 4.5, 2))
    look(2, near(3, 2, 1))
    return best, gap


def _slopes(heights: np.ndarray, sun: Sun) -> np.ndarray:
    """What to multiply every cell by so that the slopes that looked away from the sun match the others."""
    smooth = ndimage.gaussian_filter(heights, 1.5)
    down, right = np.gradient(smooth, CELL)
    angle, up = math.radians(sun.azimuth), math.radians(sun.elevation)
    # Rows go south: a slope that rises to the south looks north.
    direct = (-right * math.sin(angle) + down * math.cos(angle)) / math.tan(up) + 1
    direct = np.clip(direct / np.sqrt(1 + down**2 + right**2), 0.3, 1.5)
    gain = (SKY + (1 - SKY) * direct) ** (-1 / GAMMA)
    # Only on roofs and hillsides: the edge of a wall is not a slope.
    broken = ndimage.maximum_filter(np.hypot(down, right) > 1.0, size=3)
    return ndimage.gaussian_filter(np.where(broken, 1.0, gain), 1.0)


def _blurred(values: np.ndarray, mask: np.ndarray, sigma: float) -> tuple[np.ndarray, np.ndarray]:
    """The mean of the masked values around every cell, and how many there are."""
    # A wide blur looks the same from fewer cells.
    times = 4 if sigma >= 8 else 1
    part = _smaller(mask, times)
    weight = ndimage.gaussian_filter(part, sigma / times, truncate=2.5)
    total = ndimage.gaussian_filter(_smaller(np.where(mask, values, 0), times), sigma / times, truncate=2.5)
    mean = total / np.maximum(weight, 1e-4)

    def enlarged(layer: np.ndarray) -> np.ndarray:
        return np.asarray(Image.fromarray(layer).resize(values.shape[::-1], Image.Resampling.BILINEAR))

    return enlarged(mean), enlarged(weight)


def _gap(light: np.ndarray, lit: np.ndarray, dark: np.ndarray) -> np.ndarray:
    """How much darker the shadows are than the same kind of place next to them, from close or from further away."""
    typical = float(np.median(light[lit]) - np.median(light[dark])) if lit.any() and dark.any() else 0.6
    typical = min(max(typical, 0.3), 1.0)
    found = np.full(light.shape, typical, dtype=np.float32)
    for sigma in (24, 8):
        (bright, a), (dim, b) = _blurred(light, lit, sigma), _blurred(light, dark, sigma)
        trust = np.clip(np.minimum(a, b) / 0.12, 0, 1)
        found += (np.clip(bright - dim, 0.15, typical + 0.3) - found) * trust
    return ndimage.gaussian_filter(found, 4)


def remove(picture: np.ndarray, ground: Relief, sun: Sun) -> np.ndarray:
    """The picture without its shadows, as if it had been taken under an even sky."""
    side = picture.shape[0]
    inside = slice(RIM, -RIM)
    depth = shade(ground.heights, sun)[inside, inside]
    plants = ground.plants[inside, inside]
    cells = depth.shape[0]
    small = np.asarray(Image.fromarray(picture).resize((cells, cells), Image.Resampling.BOX))
    light = _light(small)

    def grown(values: np.ndarray) -> np.ndarray:
        return np.asarray(Image.fromarray(values.astype(np.float32)).resize((side, side), Image.Resampling.BILINEAR))

    shaded, clear = depth > 0.5, (depth < -0.3) & ~plants
    settled = ndimage.binary_erosion(shaded, iterations=1) & ~plants
    around, _ = _blurred(light, clear, 24)
    roofs = ground.roofs[inside, inside]

    def gap(values: np.ndarray) -> np.ndarray:
        """Streets are compared with lit streets, and roofs with lit roofs."""
        over, under = (_gap(values, clear & kind, settled & kind) for kind in (roofs, ~roofs))
        return np.where(roofs, over, under)

    usual = gap(light)
    # The geometry says where there may be a shadow and the picture where it is: both have to agree.
    may = grown(ndimage.gaussian_filter(ndimage.maximum_filter(shaded, size=3).astype(np.float32), 0.8))
    sharp = _light(picture)
    middle = grown(around - usual * 0.45)
    dark = np.clip((middle - sharp) / 0.25 + 0.5, 0, 1)
    dark = ndimage.gaussian_filter(np.maximum(dark, grown(settled) * 0.6 * (dark > 0.15)), 0.8)
    share = may * dark * grown(np.where(plants, 0.35, 1.0))

    out = picture.astype(np.float32) + 6.0
    for channel in range(3):
        own = gap(np.log(small[..., channel].astype(np.float32) + 6.0))
        # Shadows are bluish, but only a little.
        out[..., channel] *= np.exp(grown(usual + np.clip(own - usual, -TINGE, TINGE)) * share)
    out *= (1 + (grown(_slopes(ground.heights, sun)[inside, inside]) - 1) * (1 - share))[..., None]
    return np.clip(out - 6.0, 0, 255).astype(np.uint8)


def picture(tile: tuple[int, int]) -> Path:
    """The orthophoto of a tile after `prepare`: without haze and, where there is a survey, without shadows."""
    return DAYLIGHT / f"{tile[0]}_{tile[1]}.jpg"


# What the processes share: it is too big to be sent to each of them.
_shared: dict[str, Survey] = {}


def _prepare(newest: float, tile: tuple[int, int]) -> bool:
    survey, box = _shared["survey"], tile_box(*tile)
    source, target = ORTHO / f"{tile[0]}_{tile[1]}.jpg", DAYLIGHT / f"{tile[0]}_{tile[1]}.jpg"
    seen = survey.covers((box.x0, box.y0, box.x1 - 1e-6, box.y1 - 1e-6))
    # A tile that had no survey the last time may have it now: its picture is then half as wide.
    if target.exists() and target.stat().st_mtime > max(newest, source.stat().st_mtime):
        with Image.open(target) as image:
            if (image.width == ORTHO_PIXELS) == seen:
                return seen
    with Image.open(source) as image:
        pixels = np.asarray(image.convert("RGB"))
    if seen:
        ground = relief(survey, box)
        sun, gap = find_sun(ground.heights, pixels)
        # Without buildings or trees there is nothing to find the sun with, nor shadows to take out.
        clean = clear(remove(pixels, ground, sun) if gap > 0.12 else pixels)
    else:
        clean = clear(np.asarray(Image.fromarray(pixels).reduce(2)))
    unfinished = target.with_suffix(".part")
    Image.fromarray(clean).save(unfinished, "JPEG", quality=93)
    unfinished.replace(target)
    return seen


def prepare(survey: Survey, tiles: list[tuple[int, int]]) -> int:
    """Prepares the picture of every tile that has changed. Returns how many have no shadows."""
    DAYLIGHT.mkdir(parents=True, exist_ok=True)
    newest = Path(__file__).stat().st_mtime
    _shared["survey"] = survey
    workers = max(1, (os.cpu_count() or 2) * 2 // 3)
    try:
        with ProcessPoolExecutor(workers, mp_context=multiprocessing.get_context("fork")) as pool:
            return sum(pool.map(partial(_prepare, newest), tiles))
    finally:
        _shared.clear()
