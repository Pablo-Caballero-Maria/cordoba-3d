"""Paints the leaves of the city's trees: a sprig of each species, seen from the front and with nothing behind.

The trees of the game are made of hundreds of little pictures of these. They are drawn here instead of photographed
because what matters at that size is the shape of the leaf, how leaves overlap and their colour.
"""

from __future__ import annotations

import math
from collections.abc import Callable
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from .config import ROOT

SIDE = 512
# Each cell is painted this many times bigger and then shrunk.
FINE = 3
CELLS = (4, 2)
# How much of its colour a leaf keeps in a crown: from a few metres it is mixed with the sky it reflects and with shade.
KEPT = 0.45
OUT = ROOT / "public" / "materials" / "foliage.webp"

type Rgb = tuple[int, int, int]
type Profile = Callable[[float], float]


@dataclass(frozen=True)
class Leaf:
    """A leaf: half its width along its length, how long it is in the picture and its colours."""

    half_width: Profile
    length: float
    shades: tuple[Rgb, ...]
    vein: float = 1.25
    curl: float = 0.0


def lance(width: float, widest: float = 0.45) -> Profile:
    """A leaf with a point at each end."""
    return lambda t: width * (math.sin(math.pi * t ** (math.log(0.5) / math.log(widest))) ** 0.85)


def heart(width: float) -> Profile:
    return lambda t: width * math.sqrt(max(math.sin(math.pi * min(t * 1.02, 1) ** 0.55), 0)) * (1 - 0.25 * t)


def toothed(width: float, teeth: int) -> Profile:
    base = lance(width, 0.42)
    return lambda t: base(t) * (1 + 0.16 * abs(math.sin(teeth * math.pi * t)))


def _shift(colour: Rgb, gain: float) -> Rgb:
    red, green, blue = (int(min(max(c * gain, 0), 255)) for c in colour)
    return red, green, blue


class Sprig:
    """A cell being painted. Places go from 0 to 1, with the stem at the middle of the bottom."""

    def __init__(self, seed: int, stem: Rgb) -> None:
        self.luck = np.random.default_rng(seed)
        self.stem = stem
        self.side = SIDE * FINE
        self.picture = Image.new("RGBA", (self.side, self.side), (0, 0, 0, 0))
        self.pen = ImageDraw.Draw(self.picture)

    def px(self, x: float, y: float) -> tuple[float, float]:
        return x * self.side, (1 - y) * self.side

    def leaf(self, leaf: Leaf, x: float, y: float, angle: float, size: float, light: float) -> None:
        """`angle` in radians from the vertical; `light` is lower for the ones behind."""
        tip = (x + math.sin(angle) * leaf.length * size, y + math.cos(angle) * leaf.length * size)
        if not (min(*tip, x) > 0.03 and max(*tip, x) < 0.97):
            return  # It would be cut by the edge of the picture.
        shade = leaf.shades[self.luck.integers(len(leaf.shades))]
        steps = 12
        spine, sides = [], ([], [])
        bend = leaf.curl * float(self.luck.normal())
        px, py, turn = x, y, angle
        long = leaf.length * size
        for i in range(steps + 1):
            t = i / steps
            half = leaf.half_width(t) * long
            across = (math.cos(turn), -math.sin(turn))
            spine.append(self.px(px, py))
            for k, sign in enumerate((-1, 1)):
                sides[k].append(self.px(px + across[0] * half * sign, py + across[1] * half * sign))
            px += math.sin(turn) * long / steps
            py += math.cos(turn) * long / steps
            turn += bend / steps
        gain = light * float(self.luck.uniform(0.86, 1.14))
        # One half looks at the sun and the other doesn't.
        lit = 1 if math.sin(angle - 0.6) < 0 else 0
        for k in (0, 1):
            self.pen.polygon(
                [*spine, *reversed(sides[k])], fill=(*_shift(shade, gain * (1.1 if k == lit else 0.87)), 255)
            )
        if leaf.vein != 1:
            self.pen.line(
                spine[:-1], fill=(*_shift(shade, gain * leaf.vein), 255), width=max(int(long * self.side * 0.018), 1)
            )

    def twig(self, points: list[tuple[float, float]], width: float, light: float) -> None:
        self.pen.line(
            [self.px(*p) for p in points],
            fill=(*_shift(self.stem, light), 255),
            width=max(int(width * self.side), 2),
            joint="curve",
        )

    def branch(
        self, x: float, y: float, angle: float, length: float, bend: float, steps: int = 14
    ) -> list[tuple[float, float, float]]:
        """The points of a curved twig with its direction at each one."""
        points = []
        for i in range(steps + 1):
            turn = angle + bend * i / steps
            points.append((x, y, turn))
            x += math.sin(turn) * length / steps
            y += math.cos(turn) * length / steps
        return points

    def finish(self) -> Image.Image:
        """Shrinks the cell. What is transparent takes the colour of the leaves, or they would have a dark rim."""
        small = self.picture.resize((SIDE, SIDE), Image.Resampling.BOX)
        data = np.asarray(small, dtype=np.float32)
        alpha = data[..., 3:] / 255
        # The box filter mixes with the black of the empty parts.
        solid = np.where(alpha > 0.02, data[..., :3] / np.maximum(alpha, 0.02), 0)
        near = Image.fromarray(np.uint8(np.clip(np.concatenate([solid * (alpha > 0.02), alpha * 255], -1), 0, 255)))
        spread = np.asarray(near.convert("RGBa").filter(ImageFilter.GaussianBlur(24)), dtype=np.float32)
        mean = (data[..., :3].sum((0, 1)) / np.maximum(alpha.sum(), 1)).reshape(1, 1, 3)
        weight = spread[..., 3:] / 255
        filled = np.where(weight > 0.01, spread[..., :3] / np.maximum(weight, 0.01), mean)
        colour = np.where(alpha > 0.02, solid, filled)
        return Image.fromarray(np.uint8(np.clip(np.concatenate([colour, alpha * 255], -1), 0, 255)))


# How dark each of the layers is, from the one behind to the one in front.
LAYERS = (0.55, 0.76, 1.0)


def leafy(
    seed: int,
    leaf: Leaf,
    stem: Rgb,
    twigs: int = 7,
    every: int = 2,
    spread: float = 1.05,
    droop: float = 0.3,
    steps: int = 14,
) -> Image.Image:
    """Twigs that open like a fan, with smaller ones at their sides, and leaves along all of them."""
    sprig = Sprig(seed, stem)

    def dress(points: list[tuple[float, float, float]], light: float, first: int) -> None:
        sprig.twig([(x, y) for x, y, _ in points], 0.0055, light)
        for k, (x, y, turn) in enumerate(points[first:]):
            if k % every and k < len(points) - 3:
                continue
            for sign in (-1, 1):
                side = turn + sign * float(sprig.luck.uniform(0.55, 1.25))
                sprig.leaf(leaf, x, y, side, float(sprig.luck.uniform(0.72, 1.08)), light)
        x, y, turn = points[-1]
        sprig.leaf(leaf, x, y, turn, 1.0, light)

    for light in LAYERS:
        for i in range(twigs):
            fan = (i + 0.5) / twigs * 2 - 1
            angle = fan * spread + float(sprig.luck.normal(0, 0.12))
            length = float(sprig.luck.uniform(0.55, 0.86)) * (1 - 0.28 * abs(fan))
            bend = droop * fan * float(sprig.luck.uniform(0.3, 1.4))
            points = sprig.branch(0.5 + fan * 0.06, 0.06, angle, length, bend, steps)
            for k in range(3, len(points) - 3, 4):
                x, y, turn = points[k]
                sign = 1 if k % 8 == 3 else -1
                dress(sprig.branch(x, y, turn + sign * 0.8, length * 0.26, -sign * 0.4, steps // 3), light, 1)
            dress(points, light, 2)
    return sprig.finish()


def needles(seed: int, shades: tuple[Rgb, ...], stem: Rgb) -> Image.Image:
    """The tufts of a Mediterranean pine."""
    sprig = Sprig(seed, stem)
    for light in LAYERS:
        for i in range(7):
            fan = (i + 0.5) / 7 * 2 - 1
            points = sprig.branch(0.5, 0.05, fan * 1.1, 0.55 * (1 - 0.2 * abs(fan)), -0.5 * fan)
            sprig.twig([(x, y) for x, y, _ in points], 0.012, light)
            for x, y, turn in points[4:]:
                for _ in range(20):
                    angle = turn + float(sprig.luck.normal(0, 0.75))
                    long = float(sprig.luck.uniform(0.1, 0.19))
                    end = (x + math.sin(angle) * long, y + math.cos(angle) * long)
                    colour = _shift(
                        shades[sprig.luck.integers(len(shades))], light * float(sprig.luck.uniform(0.8, 1.2))
                    )
                    sprig.pen.line([sprig.px(x, y), sprig.px(*end)], fill=(*colour, 255), width=6)
    return sprig.finish()


def scales(seed: int, shades: tuple[Rgb, ...], stem: Rgb) -> Image.Image:
    """The sprays of a cypress, which grow upwards."""
    sprig = Sprig(seed, stem)

    def spray(x: float, y: float, angle: float, length: float, depth: int, light: float) -> None:
        points = sprig.branch(x, y, angle, length, float(sprig.luck.normal(-angle * 0.6, 0.1)))
        width = 0.009 if depth else 0.013
        colour = _shift(shades[sprig.luck.integers(len(shades))], light * float(sprig.luck.uniform(0.8, 1.2)))
        sprig.pen.line(
            [sprig.px(a, b) for a, b, _ in points], fill=(*colour, 255), width=int(width * sprig.side), joint="curve"
        )
        if depth == 0:
            return
        for k, (a, b, turn) in enumerate(points[2:]):
            sign = 1 if k % 2 else -1
            spray(
                a,
                b,
                turn + sign * float(sprig.luck.uniform(0.35, 0.7)),
                length * 0.3 * (1.25 - k / 14),
                depth - 1,
                light,
            )

    for light in LAYERS:
        for i in range(9):
            fan = (i + 0.5) / 9 * 2 - 1
            spray(
                0.5 + fan * 0.12,
                0.04,
                fan * 0.42,
                float(sprig.luck.uniform(0.62, 0.88)) * (1 - 0.2 * abs(fan)),
                2,
                light,
            )
    return sprig.finish()


def frond(seed: int) -> Image.Image:
    """A whole leaf of a date palm, with its leaflets at both sides."""
    sprig = Sprig(seed, (128, 124, 66))
    shades: tuple[Rgb, ...] = ((92, 112, 58), (80, 102, 52), (104, 122, 66))
    leaflet = Leaf(lance(0.045, 0.3), 0.38, shades, vein=1.12, curl=0.25)
    count = 62
    for light in (0.72, 1.0):
        for i in range(count):
            t = i / (count - 1)
            long = (0.55 + 0.6 * math.sin(math.pi * min(t * 0.9 + 0.14, 1))) * (1 - 0.35 * t)
            for sign in (-1, 1):
                angle = sign * (1.02 - 0.62 * t + float(sprig.luck.normal(0, 0.06)))
                sprig.leaf(leaflet, 0.5, 0.03 + t * 0.8, angle, long, light)
    sprig.twig([(0.5, 0.0), (0.5, 0.86)], 0.012, 1.0)
    return sprig.finish()


def _in_a_crown(sheet: Image.Image) -> Image.Image:
    """The leaves with the colour that they have on the tree, much greyer than in the hand."""
    data = np.asarray(sheet).astype(float) / 255
    light = data[..., :3] ** 2.2
    grey = light @ np.array([0.2126, 0.7152, 0.0722])
    data[..., :3] = (grey[..., None] + (light - grey[..., None]) * KEPT) ** (1 / 2.2)
    return Image.fromarray(np.uint8(np.round(data * 255)))


def atlas() -> Image.Image:
    """The cells in the order of the species (trees.Species)."""
    brown, grey = (92, 74, 54), (120, 110, 96)
    plane = Leaf(toothed(0.42, 4), 0.088, ((96, 122, 52), (84, 112, 46), (112, 134, 60)))
    orange = Leaf(lance(0.24), 0.14, ((44, 82, 32), (36, 72, 28), (58, 98, 38)), vein=1.4)
    oak = Leaf(toothed(0.27, 5), 0.066, ((64, 80, 44), (54, 70, 38), (80, 94, 58)))
    olive = Leaf(lance(0.1), 0.1, ((112, 122, 88), (96, 108, 74), (142, 148, 120)), vein=1.15)
    poplar = Leaf(heart(0.46), 0.06, ((112, 138, 56), (98, 126, 48), (128, 152, 70)))
    cells = [
        leafy(1, plane, brown, twigs=8, every=2, steps=24),
        leafy(2, orange, (70, 78, 44), twigs=6, every=3),
        frond(3),
        scales(4, ((52, 74, 44), (44, 64, 38), (64, 86, 50)), brown),
        needles(5, ((84, 108, 56), (70, 94, 48), (98, 120, 66)), brown),
        leafy(6, oak, grey, twigs=8, every=2, steps=26),
        leafy(7, olive, grey, twigs=8, every=2, droop=0.5, steps=20),
        leafy(8, poplar, brown, twigs=8, every=2, droop=0.4, steps=30),
    ]
    sheet = Image.new("RGBA", (SIDE * CELLS[0], SIDE * CELLS[1]))
    for i, cell in enumerate(cells):
        sheet.paste(cell, (i % CELLS[0] * SIDE, i // CELLS[0] * SIDE))
    return _in_a_crown(sheet)


def main() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    atlas().save(OUT, "WEBP", quality=82, alpha_quality=80, method=6, exact=True)
    print(f"{OUT.name}: {OUT.stat().st_size / 1e3:.0f} KB")


if __name__ == "__main__":
    main()
