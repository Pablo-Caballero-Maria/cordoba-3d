"""Prepares the photographed materials the game covers the city with (public/materials).

They come from Poly Haven, which gives them away (CC0). The game already knows the colour of every wall and street, so
what it needs is only the substance: each picture is divided by its own average, and mid grey means "leave the colour
as it is". A second picture holds the relief: the normal's x and y, and the roughness.
"""

from __future__ import annotations

import asyncio
import json
from pathlib import Path

import httpx
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

from .config import RAW, ROOT

API = "https://api.polyhaven.com"
OUT = ROOT / "public" / "materials"
SIDE = 1024

# How much of its contrast a picture keeps, when it is too stained for a whole city.
CALM = {"plaster": 0.4, "concrete": 0.6, "slabs": 0.8}
# In the order of the layers in src/engine/materials/library.ts, with how much of its own tint each one keeps.
MATERIALS: dict[str, tuple[str, float]] = {
    "plaster": ("white_plaster_02", 0.1),
    "render": ("beige_wall_002", 0.1),
    "brick": ("brick_wall_003", 0.45),
    "ashlar": ("seaworn_sandstone_brick", 0.4),
    "concrete": ("dirty_concrete", 0.2),
    "tiles": ("clay_roof_tiles_02", 0.12),
    "asphalt": ("asphalt_01", 0.1),
    "setts": ("cobblestone_floor_08", 0.35),
    "slabs": ("concrete_pavement", 0.2),
    "paving": ("floor_pavement", 0.25),
    "grass": ("leafy_grass", 0.5),
    "earth": ("dirt_floor", 0.35),
    "gravel": ("gravel_floor_02", 0.3),
    "pebbles": ("multicolored_pebble_floor", 0.6),
    "bark": ("bark_brown_02", 0.4),
    "planks": ("brown_planks_03", 0.2),
}


def neutral(picture: np.ndarray, tint: float, contrast: float = 1) -> np.ndarray:
    """A linear picture as the gain it gives to a colour, halved so that twice as bright still fits."""
    mean = picture.reshape(-1, 3).mean(0)
    grey = picture.mean(2, keepdims=True) / mean.mean()
    # Large stains would give the repetition away.
    stains = gaussian_filter(grey[..., 0], SIDE / 9, mode="wrap")[..., None]
    grey = 1 + (grey / stains**0.85 - 1) * contrast
    return np.clip((grey * (1 - tint) + picture / mean * tint) * 0.5, 0, 1)


def to_linear(picture: np.ndarray) -> np.ndarray:
    return np.where(picture <= 0.04045, picture / 12.92, ((picture + 0.055) / 1.055) ** 2.4)


def to_srgb(picture: np.ndarray) -> np.ndarray:
    return np.where(picture <= 0.0031308, picture * 12.92, 1.055 * np.clip(picture, 0, 1) ** (1 / 2.4) - 0.055)


def _pixels(path: Path, channels: str = "RGB") -> np.ndarray:
    picture = Image.open(path).convert(channels).resize((SIDE, SIDE), Image.Resampling.LANCZOS)
    return np.asarray(picture, dtype=np.float32) / 255


def _save(pixels: np.ndarray, name: str, quality: int) -> None:
    picture = Image.fromarray((np.clip(pixels, 0, 1) * 255 + 0.5).astype(np.uint8))
    OUT.mkdir(parents=True, exist_ok=True)
    picture.save(OUT / f"{name}.webp", quality=quality, method=6)
    picture.resize((SIDE // 2, SIDE // 2), Image.Resampling.LANCZOS).save(
        OUT / f"{name}-small.webp", quality=quality, method=6
    )


async def _download(folder: Path) -> dict[str, float]:
    """The pictures of every material, and how many metres each one covers."""
    folder.mkdir(parents=True, exist_ok=True)
    sizes: dict[str, float] = {}
    headers = {"User-Agent": "city3d-pipeline/1.0 (open data map builder)"}
    async with httpx.AsyncClient(timeout=60, headers=headers, follow_redirects=True) as client:

        async def one(name: str, asset: str) -> None:
            described = folder / f"{name}.json"
            if not described.exists():
                info = (await client.get(f"{API}/info/{asset}")).raise_for_status().json()
                files = (await client.get(f"{API}/files/{asset}")).raise_for_status().json()
                for kind, key in (("colour", "Diffuse"), ("relief", "nor_gl"), ("rough", "Rough")):
                    link = files[key]["2k"]["jpg"]["url"]
                    (folder / f"{name}-{kind}.jpg").write_bytes((await client.get(link)).raise_for_status().content)
                described.write_text(json.dumps({"metres": info["dimensions"][0] / 1000}))
            sizes[name] = json.loads(described.read_text())["metres"]

        await asyncio.gather(*(one(name, asset) for name, (asset, _) in MATERIALS.items()))
    return sizes


def main() -> None:
    """`uv run cordoba-materials`."""
    folder = RAW / "materials"
    sizes = asyncio.run(_download(folder))
    for name, (_, tint) in MATERIALS.items():
        _save(to_srgb(neutral(to_linear(_pixels(folder / f"{name}-colour.jpg")), tint, CALM.get(name, 1))), name, 78)
        relief = _pixels(folder / f"{name}-relief.jpg")
        rough = _pixels(folder / f"{name}-rough.jpg", "L")
        _save(np.dstack([relief[..., 0], relief[..., 1], rough]), f"{name}-relief", 84)
    print(json.dumps({name: sizes[name] for name in MATERIALS}))


if __name__ == "__main__":
    main()
