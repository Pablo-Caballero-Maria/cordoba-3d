"""The cars that the aerial photograph caught: where they are, how they are turned and their colour.

They are painted flat on the ground, so they have to be wiped off it (floor.py), and the parked ones stand in 3D in the
same place (props.py). A model that finds things by their name sees them well at 15 cm a point, but it also takes for
cars some skylights: whoever uses this has to leave out what is over a building.
"""

from __future__ import annotations

import json
import math
import time
from collections.abc import Iterator
from concurrent.futures import ProcessPoolExecutor
from dataclasses import asdict, dataclass
from itertools import batched
from pathlib import Path

import numpy as np
import shapely
from PIL import Image

from . import osm
from .config import ORTHO, ORTHO_PIXELS, TILE, WORK, all_tiles, tile_box
from .ground import Way, streets

FOUND = WORK / "cars.jsonl"
MODEL = "IDEA-Research/grounding-dino-base"
NAMES = "car. van. truck."

# The picture is studied in overlapping squares of this many points, enlarged for the model to see them better.
SIDE, STEP, SHOWN = 608, 544, 896
METRE = ORTHO_PIXELS / TILE
# Metres that a car is long and wide.
LONG, WIDE = 4.4, 1.85


@dataclass(slots=True)
class Car:
    """Metres in EPSG:25830; the angle, in radians, goes counter-clockwise from the east and may be half a turn off."""

    x: float
    y: float
    angle: float
    long: float
    wide: float
    sure: float
    colour: list[int]


def turn_of(piece: np.ndarray) -> tuple[float, float]:
    """The angle of the longest side of what stands out in the middle of a picture, and how much longer it is."""
    tall, wide = piece.shape[:2]
    grey = piece.astype(np.float32).mean(axis=2)
    rows, cols = np.mgrid[:tall, :wide]
    rim = np.minimum.reduce([rows, cols, tall - 1 - rows, wide - 1 - cols]) < max(min(tall, wide) * 0.1, 1)
    unlike = np.abs(piece.astype(np.float32) - np.median(piece[rim], axis=0)).sum(axis=2) + np.abs(grey - grey.mean())
    weight = np.where(unlike > np.percentile(unlike, 45), unlike, 0)
    total = max(float(weight.sum()), 1e-6)
    dx, dy = cols - (weight * cols).sum() / total, rows - (weight * rows).sum() / total
    xx, yy, xy = ((weight * v).sum() / total for v in (dx * dx, dy * dy, dx * dy))
    # Rows go down and the angle up.
    angle = -0.5 * math.atan2(2 * xy, xx - yy)
    spread = math.hypot(xx - yy, 2 * xy)
    return angle, math.sqrt((xx + yy + spread) / max(xx + yy - spread, 1e-6))


def fitted(wide: float, tall: float, hint: float) -> float:
    """The angle of a car from the rectangle around it, in metres. The rectangle doesn't tell which way it leans."""
    angles = np.radians(np.arange(0, 91, 3))
    width = LONG * np.cos(angles) + WIDE * np.sin(angles)
    height = LONG * np.sin(angles) + WIDE * np.cos(angles)
    share = (width + height) / max(wide + tall, 1e-6)
    lean = float(angles[np.argmin(np.hypot(width / share - wide, height / share - tall))])
    return min((lean, -lean), key=lambda angle: 1 - abs(math.cos(angle - hint)))


def _squares(tile: tuple[int, int]) -> list[tuple[int, int]]:
    """The squares of a tile with some street that cars use, by their corner."""
    box = tile_box(*tile)
    corners = [min(i * STEP, ORTHO_PIXELS - SIDE) for i in range(math.ceil((ORTHO_PIXELS - SIDE) / STEP) + 1)]
    found = []
    for top in corners:
        for left in corners:
            x, y = box.x0 + left / METRE, box.y1 - top / METRE
            square = shapely.box(x, y - SIDE / METRE, x + SIDE / METRE, y)
            if len(_roads.query(square, predicate="intersects")):
                found.append((left, top))
    return found


_roads: shapely.STRtree = shapely.STRtree([])


def _open(tile: tuple[int, int]) -> tuple[tuple[int, int], list[tuple[int, int]], np.ndarray]:
    with Image.open(ORTHO / f"{tile[0]}_{tile[1]}.jpg") as image:
        return tile, _squares(tile), np.asarray(image.convert("RGB"))


def _pictures(tiles: list[tuple[int, int]]) -> Iterator[tuple[tuple[int, int], list[tuple[int, int]], np.ndarray]]:
    with ProcessPoolExecutor(2) as pool:
        for four in batched(tiles, 4, strict=False):
            yield from pool.map(_open, four)


def cars_of(tile: tuple[int, int], picture: np.ndarray, boxes: list[tuple[float, list[float]]]) -> list[Car]:
    """The cars of a tile from the rectangles found in its picture, once each: the squares overlap."""
    corner = tile_box(*tile)
    kept: list[tuple[list[float], Car]] = []
    for sure, (x0, y0, x1, y1) in sorted(boxes, reverse=True):
        wide, tall = (x1 - x0) / METRE, (y1 - y0) / METRE
        if not 1.5 < max(wide, tall) < 9.5 or min(wide, tall) < 0.9:
            continue
        middle = ((x0 + x1) / 2, (y0 + y1) / 2)
        if any(b[0] < middle[0] < b[2] and b[1] < middle[1] < b[3] for b, _ in kept):
            continue
        piece = picture[int(y0) : int(y1) + 1, int(x0) : int(x1) + 1]
        hint, _ = turn_of(piece)
        rows, cols = (slice(int(n * 0.32), max(int(n * 0.68), int(n * 0.32) + 1)) for n in piece.shape[:2])
        roof = np.median(piece[rows, cols].reshape(-1, 3), axis=0)
        angle = fitted(wide, tall, hint)
        # A van is longer than a car, and a motorbike shorter. The rectangle grows as the car leans.
        size = (wide + tall) / ((LONG + WIDE) * (abs(math.cos(angle)) + abs(math.sin(angle))))
        size = min(max(size, 0.45), 1.6)
        kept.append(([x0, y0, x1, y1], Car(
            round(corner.x0 + middle[0] / METRE, 2), round(corner.y1 - middle[1] / METRE, 2),
            round(angle, 2), round(LONG * size, 1), round(WIDE * min(size, 1.2), 1),
            round(sure, 2), [int(v) for v in roof],
        )))  # fmt: skip
    return [car for _, car in kept]


def find(tiles: list[tuple[int, int]], batch: int = 3) -> None:
    """Looks for the cars of some tiles, those that aren't done, and adds them to FOUND."""
    import torch
    from transformers import AutoModelForZeroShotObjectDetection, AutoProcessor

    global _roads
    driven = (Way.MOTORWAY, Way.PRIMARY, Way.SECONDARY, Way.TERTIARY, Way.RESIDENTIAL, Way.LIVING, Way.SERVICE)
    _roads = shapely.STRtree([street.line for street in streets(osm.load()) if street.way in driven])
    done = {tuple(json.loads(line)["tile"]) for line in FOUND.read_text().splitlines()} if FOUND.exists() else set()
    tiles = [tile for tile in tiles if tile not in done and (ORTHO / f"{tile[0]}_{tile[1]}.jpg").exists()]
    if not tiles:
        return
    seek = AutoProcessor.from_pretrained(MODEL)
    model = AutoModelForZeroShotObjectDetection.from_pretrained(MODEL).to("cuda").eval()
    started, seen = time.monotonic(), 0
    with FOUND.open("a") as out:
        for count, (tile, squares, picture) in enumerate(_pictures(tiles), 1):
            boxes: list[tuple[float, list[float]]] = []
            for group in batched(squares, batch, strict=False):
                pieces = [Image.fromarray(picture[top : top + SIDE, left : left + SIDE]) for left, top in group]
                large = [piece.resize((SHOWN, SHOWN), Image.Resampling.BICUBIC) for piece in pieces]
                with torch.inference_mode(), torch.autocast("cuda", torch.float16):
                    asked = seek(
                        images=large, text=[NAMES] * len(large), return_tensors="pt",
                        size={"shortest_edge": SHOWN, "longest_edge": SHOWN},
                    ).to("cuda")  # fmt: skip
                    answers = seek.post_process_grounded_object_detection(
                        model(**asked), asked.input_ids, threshold=0.2, text_threshold=0.15,
                        target_sizes=[(SIDE, SIDE)] * len(large),
                    )  # fmt: skip
                for (left, top), one in zip(group, answers, strict=True):
                    for sure, (x0, y0, x1, y1) in zip(one["scores"].tolist(), one["boxes"].tolist(), strict=True):
                        boxes.append((sure, [x0 + left, y0 + top, x1 + left, y1 + top]))
            found = cars_of(tile, picture, boxes)
            out.write(json.dumps({"tile": tile, "cars": [asdict(car) for car in found]}, separators=(",", ":")) + "\n")
            out.flush()
            seen += len(found)
            if count % 10 == 0:
                print(f"  {count} of {len(tiles)} tiles, {seen} cars, {time.monotonic() - started:.0f} s", flush=True)


def load(path: Path = FOUND) -> dict[tuple[int, int], list[Car]]:
    """The cars of every tile, or nothing if nobody has looked for them."""
    if not path.exists():
        return {}
    rows = [json.loads(line) for line in path.read_text().splitlines()]
    return {(row["tile"][0], row["tile"][1]): [Car(**car) for car in row["cars"]] for row in rows}


def main() -> None:
    find(all_tiles())


if __name__ == "__main__":
    main()
