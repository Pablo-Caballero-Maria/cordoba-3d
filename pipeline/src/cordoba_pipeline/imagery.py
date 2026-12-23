"""The orthophoto as WebP: one picture of the whole city, one per tile and one per square of the landscape."""

from __future__ import annotations

from concurrent.futures import ProcessPoolExecutor
from functools import partial
from pathlib import Path

from PIL import Image, ImageEnhance

from .config import CITY, OUT, RAW, tile_box

OVERVIEW_METRES = 2.5


def _enhance(image: Image.Image) -> Image.Image:
    """The aerial pictures are dull and dark: a little more light and colour."""
    image = ImageEnhance.Brightness(image.convert("RGB")).enhance(1.22)
    return ImageEnhance.Color(image).enhance(1.12)


def _tile(folder: Path, quality: int, tile: tuple[int, int]) -> int:
    source, target = RAW / "ortho" / f"{tile[0]}_{tile[1]}.jpg", folder / f"{tile[0]}_{tile[1]}.webp"
    with Image.open(source) as image:
        _enhance(image).save(target, "WEBP", quality=quality, method=5)
    return target.stat().st_size


def _far(folder: Path, quality: int, square: tuple[int, int]) -> int:
    source, target = (
        RAW / "ortho-far" / f"{square[0]}_{square[1]}.jpg",
        folder / f"{square[0]}_{square[1]}.webp",
    )
    with Image.open(source) as image:
        _enhance(image).resize((768, 768), Image.Resampling.LANCZOS).save(target, "WEBP", quality=quality, method=5)
    return target.stat().st_size


def _overview(tiles: list[tuple[int, int]]) -> int:
    scale = 1 / OVERVIEW_METRES
    whole = Image.new("RGB", (round(CITY.width * scale), round(CITY.height * scale)))
    for tile in tiles:
        box = tile_box(*tile)
        if box.x0 < CITY.x0 - 250 or box.x0 >= CITY.x1:
            continue
        side = round(500 * scale)
        with Image.open(RAW / "ortho" / f"{tile[0]}_{tile[1]}.jpg") as image:
            small = image.convert("RGB").resize((side, side), Image.Resampling.BOX)
        whole.paste(small, (round((box.x0 - CITY.x0) * scale), round((CITY.y1 - box.y1) * scale)))
    target = OUT / "overview.webp"
    _enhance(whole).save(target, "WEBP", quality=62, method=5)
    return target.stat().st_size


def build(tiles: list[tuple[int, int]]) -> dict[str, int]:
    near, far = OUT / "photo", OUT / "landscape"
    for folder in (near, far):
        folder.mkdir(parents=True, exist_ok=True)
    squares = [(col, row) for col in range(8) for row in range(8)]
    with ProcessPoolExecutor() as pool:
        overview = pool.submit(_overview, tiles)
        sizes = sum(pool.map(partial(_tile, near, 50), tiles))
        distant = sum(pool.map(partial(_far, far, 50), squares))
        return {"overview": overview.result(), "photo": sizes, "landscape": distant}
