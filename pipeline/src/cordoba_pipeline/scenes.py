"""Tells the buildings of every cadastre's photograph from the sky, the trees, the cars and the people.

OneFormer (MIT), trained with streets, does it on the graphics card. Its answers are kept in `.cache/work/segments`, a
small picture for each photograph whose points are Cityscapes' classes.
"""

from __future__ import annotations

import time
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

from .config import WORK
from .photos import FOLDER

SEGMENTS = WORK / "segments"
MODEL = "shi-labs/oneformer_cityscapes_swin_large"
BATCH = 8
# Photographs in memory at once.
HELD = 64


def kinds_of(ref: str) -> np.ndarray:
    """What every point of a photograph is."""
    with Image.open(SEGMENTS / f"{ref}.png") as image:
        return np.asarray(image)


def _batches(paths: list[Path], hands: ThreadPoolExecutor) -> Iterator[list[tuple[Path, Image.Image]]]:
    """The photographs in groups of the same size."""
    waiting: dict[tuple[int, int], list[tuple[Path, Image.Image]]] = {}

    def opened(path: Path) -> tuple[Path, Image.Image]:
        with Image.open(path) as image:
            return path, image.convert("RGB")

    for first in range(0, len(paths), HELD):
        for path, image in hands.map(opened, paths[first : first + HELD]):
            group = waiting.setdefault(image.size, [])
            group.append((path, image))
            if len(group) == BATCH:
                yield waiting.pop(image.size)
    yield from waiting.values()


def segment() -> int:
    """Studies the photographs nobody has studied yet. Returns how many."""
    SEGMENTS.mkdir(parents=True, exist_ok=True)
    paths = [path for path in sorted(FOLDER.glob("*.jpg")) if not (SEGMENTS / f"{path.stem}.png").exists()]
    if not paths:
        return 0
    import torch
    from transformers import OneFormerForUniversalSegmentation, OneFormerProcessor

    reader = OneFormerProcessor.from_pretrained(MODEL)
    model = OneFormerForUniversalSegmentation.from_pretrained(MODEL, dtype=torch.float16).to("cuda").eval()

    def save(kinds: np.ndarray, path: Path) -> None:
        unfinished = SEGMENTS / f"{path.stem}.part"
        Image.fromarray(kinds).save(unfinished, "PNG", optimize=True)
        unfinished.replace(SEGMENTS / f"{path.stem}.png")

    done, started = 0, time.monotonic()
    with ThreadPoolExecutor(8) as hands, torch.inference_mode(), torch.autocast("cuda", torch.float16):
        for group in _batches(paths, hands):
            images = [image for _, image in group]
            size = {"height": 480, "width": 640}
            asked = reader(images, ["semantic"] * len(images), return_tensors="pt", size=size).to("cuda")
            maps = reader.post_process_semantic_segmentation(
                model(**asked), target_sizes=[image.size[::-1] for image in images]
            )
            list(hands.map(save, [m.to(torch.uint8).cpu().numpy() for m in maps], [path for path, _ in group]))
            done += len(group)
            if done % 400 < BATCH:
                print(
                    f"  {done} of {len(paths)} scenes, {done / (time.monotonic() - started):.1f} a second", flush=True
                )
    return done
