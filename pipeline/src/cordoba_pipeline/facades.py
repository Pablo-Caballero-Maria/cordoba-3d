"""Reads in the cadastre's photographs how every façade looks: the colours of its walls, its mouldings and its door,
what it is made of, and whether it has balconies, grilles, awnings or shops.

Three open models do it on the graphics card (`uv sync --group vision`): OneFormer tells the building from the street
(MIT), Grounding DINO finds windows, doors and balconies (Apache 2.0) and SigLIP 2 answers questions about the whole
(Apache 2.0). Only their conclusions are kept, in `.cache/work/seen.jsonl`; a run goes on where the last one
stopped. The colours are read later, without the models, each time the world is built.
"""

from __future__ import annotations

import json
import time
from collections.abc import Iterator
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
from pathlib import Path

import numpy as np
import shapely
from PIL import Image

from .buildings import City, Style
from .config import WORK
from .looks import IRON, WHITE_METAL, Look, Material, Rgb, Trait, shade, usual
from .photos import FOLDER

FOUND = WORK / "seen.jsonl"
# The mask of the building is kept this small.
MASK = (64, 48)
BATCH = 4

THINGS = "window. door. balcony. awning. shop sign. garage door."
QUESTIONS: dict[str, tuple[str, ...]] = {
    "material": (
        "a building wall of white painted plaster",
        "a building wall of coloured painted plaster",
        "a building wall of exposed brick",
        "a building wall of stone blocks",
        "a building wall covered with ceramic tiles",
        "a building wall of concrete or stone cladding panels",
        "an industrial warehouse of metal sheets",
    ),
    "grilles": ("windows with iron bars", "windows without iron bars"),
    "balconies": (
        "a facade with iron balconies",
        "a facade with solid masonry balconies",
        "a facade with glazed enclosed balconies",
        "a facade without balconies",
    ),
    "shops": ("a building with shops on the ground floor", "a house without shops"),
    "kind": (
        "an old traditional andalusian house",
        "a modern block of flats",
        "an elegant 19th century building",
        "a detached house with garden",
        "an industrial building",
        "a church or historic monument",
        "an office building with glass facade",
    ),
}
# What is part of a building among ADE20K's classes.
_BUILT = ("building", "house", "wall", "skyscraper", "tower", "hovel", "windowpane", "door", "balcony", "railing")


@dataclass(slots=True)
class Seen:
    """What the models saw in a photograph."""

    ref: str
    # A bit per point of a MASK picture: whether it is building.
    built: str
    # What it is, how sure and its corners.
    boxes: list[list]
    answers: dict[str, list[float]]


@dataclass(slots=True)
class Sight:
    """What was read in a photograph. The colours are 0-255; a missing one is None."""

    ref: str
    wall: Rgb | None = None
    trim: Rgb | None = None
    plinth: bool = False
    framed: bool = False
    door: Rgb | None = None
    counts: dict[str, int] = field(default_factory=dict)
    # Width between height of the usual window.
    ratio: float = 0.0
    answers: dict[str, list[float]] = field(default_factory=dict)


# --- Colour ---------------------------------------------------------------------------------------------------

_XYZ = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
_WHITE = np.array([0.9505, 1.0, 1.089])
# Green-red and blue-yellow of the ground of a street in a neutral light, and what the cameras usually add to it.
GROUND = np.array([0.0, 4.0])
USUAL_CAST = np.array([-1.5, 5.5])


def to_lab(rgb: np.ndarray) -> np.ndarray:
    """Lightness, green-red and blue-yellow of some colours of 0-255."""
    c = np.asarray(rgb, dtype=np.float64) / 255
    linear = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    t = linear @ _XYZ.T / _WHITE
    f = np.where(t > 0.008856, np.cbrt(t), 7.787 * t + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], axis=-1)


def from_lab(lab: np.ndarray) -> Rgb:
    fy = (lab[0] + 16) / 116
    f = np.array([fy + lab[1] / 500, fy, fy - lab[2] / 200])
    t = np.where(f > 0.206893, f**3, (f - 16 / 116) / 7.787) * _WHITE
    linear = np.clip(np.linalg.solve(_XYZ, t), 0, 1)
    c = np.where(linear <= 0.0031308, linear * 12.92, 1.055 * linear ** (1 / 2.4) - 0.055)
    red, green, blue = (int(v) for v in np.round(c * 255))
    return red, green, blue


def clusters(lab: np.ndarray, count: int = 5, turns: int = 8) -> np.ndarray:
    """The group of each colour (k-means). Shade changes the lightness of a wall more than its tone."""
    points = lab * (0.4, 1.0, 1.0)
    order = np.argsort(points[:, 0] + points[:, 2] * 0.5)
    centres = points[order[np.linspace(0, len(points) - 1, count + 2).astype(int)[1:-1]]]
    group = np.zeros(len(points), dtype=int)
    for _ in range(turns):
        group = np.argmin(((points[:, None] - centres[None]) ** 2).sum(-1), axis=1)
        for i in range(count):
            if (group == i).any():
                centres[i] = points[group == i].mean(0)
    return group


def wall_colour(lab: np.ndarray, weight: np.ndarray) -> np.ndarray:
    """The commonest colour of a façade. Dark things are rarely the wall: they are glass, shade or iron."""
    group = clusters(lab)
    sizes = np.bincount(group, weights=weight, minlength=5)
    tone = np.array([lab[group == i].mean(0) if sizes[i] else np.full(3, 999.0) for i in range(5)])
    main = tone[int(np.argmax(sizes * np.clip((tone[:, 0] - 18) / 40, 0.05, 1)))]
    alike = np.hypot(tone[:, 1] - main[1], tone[:, 2] - main[2]) < 7
    alike &= np.abs(tone[:, 0] - main[0]) < 38
    mine = alike[group]
    lights = lab[mine, 0]
    lit = lab[mine][(lights >= np.percentile(lights, 60)) & (lights <= np.percentile(lights, 92))]
    return lit.mean(0)


def cast_of(picture: np.ndarray, built: np.ndarray, boxes: list[list]) -> np.ndarray:
    """How much red and yellow the camera added, judging by the ground, which is asphalt or granite: grey."""
    tall = built.shape[0]
    ground = ~built
    ground[: int(tall * 0.8)] = False
    for _, _, x0, y0, x1, y1 in boxes:
        ground[max(int(y0), 0) : int(y1) + 1, max(int(x0), 0) : int(x1) + 1] = False
    if ground.mean() < 0.02:
        return USUAL_CAST
    lab = to_lab(picture[ground][:: max(int(ground.sum()) // 3000, 1)])
    grey = (np.hypot(lab[:, 1], lab[:, 2]) < 26) & (lab[:, 0] > 18) & (lab[:, 0] < 92)
    # Grass, red tiles or somebody's car say nothing about the light.
    if grey.mean() < 0.6:
        return USUAL_CAST
    return np.clip(np.median(lab[grey], axis=0)[1:] - GROUND, (-3, -8), (3, 9))


def settle(lab: np.ndarray, brightest: float, cast: np.ndarray) -> np.ndarray:
    """A colour as it would be in a well exposed photograph. The shade of a street is bluish; its walls are not."""
    lab = lab - (0, *cast)
    chroma = float(np.hypot(lab[1], lab[2]))
    # Next to a deep red or an ochre there may be nothing white to tell how dark the photograph is.
    gain = min(94 / max(brightest, 40), 1.15 if chroma > 22 else 2.35)
    light = float(np.clip(lab[0] * gain, 12, 95))
    red, yellow = float(lab[1]), float(lab[2])
    # Only a strong blue is paint: lavender and sky blue walls are white ones under the sky, the lighter the bluer.
    if yellow < 1 and chroma < 24 + 0.7 * max(light - 70, 0):
        red, yellow, chroma = min(red * 0.4, 1.0), 3.0, 3.0
    if chroma < 9:
        # Whitewash and pale renders are never as grey as the shade makes them.
        light = max(light, 60 + 0.36 * light)
        if light > 84:
            red, yellow, light = red * 0.5, 2.5 + yellow * 0.4, max(light, 91)
    elif chroma < 22:
        light = max(light, 52 + 0.42 * light)
        # The cameras give pale walls a greenish cast.
        red = red if red > 0 else red * 0.25
    return np.array([light, red, yellow])


def read_colours(picture: np.ndarray, built: np.ndarray, boxes: list[list], sight: Sight) -> None:
    """Fills the colours of a sight from the picture, the mask of the building and what was found in it."""
    tall, wide = built.shape
    clear = built.copy()
    margin = int(wide * 0.12)
    clear[:, :margin] = clear[:, wide - margin :] = False
    clear[int(tall * 0.8) :] = False
    for _, _, x0, y0, x1, y1 in boxes:
        clear[max(int(y0), 0) : int(y1) + 1, max(int(x0), 0) : int(x1) + 1] = False
    ys, xs = np.nonzero(clear)
    if len(ys) < 1500:
        return
    step = max(len(ys) // 5000, 1)
    ys, xs = ys[::step], xs[::step]
    # The building that was photographed is in the middle; its neighbours, at the sides.
    wall = wall_colour(to_lab(picture[ys, xs]), np.exp(-(((xs / wide - 0.5) / 0.26) ** 2)))
    brightest = float(np.percentile(to_lab(picture[built][:: max(built.sum() // 4000, 1)])[:, 0], 97))
    cast = cast_of(picture, built, boxes)
    sight.wall = from_lab(settle(wall, brightest, cast))

    def unlike(colours: np.ndarray) -> np.ndarray:
        """Which colours are another paint, not the wall in another light."""
        tone = np.hypot(colours[:, 1] - wall[1], colours[:, 2] - wall[2])
        return (tone > 11) & (colours[:, 0] > 14)

    # Around the openings.
    rings = []
    for label, _, x0, y0, x1, y1 in boxes:
        if "window" not in label and "door" not in label:
            continue
        band = max((x1 - x0) * 0.13, 5)
        a0, b0 = max(int(x0 - band), 0), max(int(y0 - band), 0)
        a1, b1 = min(int(x1 + band), wide), min(int(y1 + band), tall)
        around = built[b0:b1, a0:a1].copy()
        around[int(y0) - b0 : int(y1) - b0, int(x0) - a0 : int(x1) - a0] = False
        found = to_lab(picture[b0:b1, a0:a1][around])
        if len(found) > 40:
            rings.append(found[:: max(len(found) // 400, 1)])
    if rings:
        ring = np.concatenate(rings)
        other = ring[unlike(ring)]
        if len(other) > 0.2 * len(ring):
            chroma = np.hypot(other[:, 1], other[:, 2])
            vivid = other[chroma >= np.median(chroma)]
            if len(other) > 0.4 * len(ring) or np.median(np.hypot(vivid[:, 1], vivid[:, 2])) > 20:
                sight.framed = True
                sight.trim = from_lab(settle(np.median(vivid, axis=0), brightest, cast))
    # The foot of the wall.
    feet = []
    for x in range(margin, wide - margin, 4):
        column = np.nonzero(built[:, x])[0]
        if len(column) and tall * 0.55 < column[-1] < tall * 0.985:
            low = column[-1]
            feet.append(picture[max(low - int(tall * 0.07), 0) : low - int(tall * 0.015), x])
    if len(feet) > 12:
        foot = to_lab(np.concatenate(feet))
        other = unlike(foot)
        if other.mean() > 0.5:
            sight.plinth = True
            colour = from_lab(settle(np.median(foot[other], axis=0), brightest, cast))
            sight.trim = sight.trim or colour
    doors = [b for b in boxes if b[0].startswith("door") and b[1] > 0.32]
    if doors:
        _, _, x0, y0, x1, y1 = max(doors, key=lambda b: b[1] * (b[4] - b[2]) * (b[5] - b[3]))
        dx, dy = (x1 - x0) * 0.22, (y1 - y0) * 0.2
        inner = picture[int(y0 + dy) : int(y1 - dy) + 1, int(x0 + dx) : int(x1 - dx) + 1].reshape(-1, 3)
        if len(inner) > 30:
            tone = np.median(to_lab(inner), axis=0)
            tone[0] = min(tone[0] / max(brightest, 40) * 100, 90)
            sight.door = from_lab(tone)


# --- The models -----------------------------------------------------------------------------------------------


class Eyes:
    """The three models, loaded once."""

    def __init__(self) -> None:
        import torch
        from transformers import (
            AutoModel,
            AutoModelForZeroShotObjectDetection,
            AutoProcessor,
            OneFormerForUniversalSegmentation,
            OneFormerProcessor,
        )

        self.torch = torch
        where = "cuda" if torch.cuda.is_available() else "cpu"
        self.where = where
        names = ("shi-labs/oneformer_ade20k_swin_tiny", "IDEA-Research/grounding-dino-tiny")
        self.cut = OneFormerProcessor.from_pretrained(names[0])
        self.cutter = OneFormerForUniversalSegmentation.from_pretrained(names[0]).to(where).eval()
        labels = self.cutter.config.id2label
        self.built = [i for i, label in labels.items() if label.split(",")[0].strip() in _BUILT]
        self.seek = AutoProcessor.from_pretrained(names[1])
        self.seeker = AutoModelForZeroShotObjectDetection.from_pretrained(names[1]).to(where).eval()
        self.ask = AutoProcessor.from_pretrained("google/siglip2-base-patch16-256")
        self.judge = AutoModel.from_pretrained("google/siglip2-base-patch16-256").to(where).eval()
        self.questions = [text for group in QUESTIONS.values() for text in group]

    def look(self, pictures: list[Image.Image]) -> list[tuple[np.ndarray, list[list], dict[str, list[float]]]]:
        """For every picture: which points are building, what is in it and the answers to the questions."""
        torch, where = self.torch, self.where
        sizes = [p.size[::-1] for p in pictures]
        with torch.inference_mode(), torch.autocast(where, torch.bfloat16):
            small = self.cut(
                pictures, ["semantic"] * len(pictures), return_tensors="pt", size={"height": 384, "width": 512}
            )
            maps = self.cut.post_process_semantic_segmentation(self.cutter(**small.to(where)), target_sizes=sizes)
            asked = self.seek(
                images=pictures, text=[THINGS] * len(pictures), return_tensors="pt",
                size={"shortest_edge": 560, "longest_edge": 840},
            ).to(where)  # fmt: skip
            found = self.seek.post_process_grounded_object_detection(
                self.seeker(**asked), asked.input_ids, threshold=0.28, text_threshold=0.22, target_sizes=sizes
            )
            judged = self.ask(
                text=self.questions, images=pictures, padding="max_length", max_length=64, return_tensors="pt"
            ).to(where)
            scores = self.judge(**judged).logits_per_image.float()
        results = []
        built = torch.tensor(self.built, device=maps[0].device)
        for i, one in enumerate(found):
            boxes = [
                [str(label), round(float(score), 2), *(round(v) for v in box)]
                for label, score, box in zip(
                    one["text_labels"], one["scores"].tolist(), one["boxes"].tolist(), strict=True
                )
            ]
            answers, at = {}, 0
            for name, group in QUESTIONS.items():
                share = torch.softmax(scores[i, at : at + len(group)], 0)
                answers[name] = [round(v, 3) for v in share.tolist()]
                at += len(group)
            results.append((torch.isin(maps[i], built).cpu().numpy(), boxes, answers))
        return results


def squeeze(built: np.ndarray) -> str:
    small = Image.fromarray(built.astype(np.uint8) * 255).resize(MASK, Image.Resampling.BOX)
    return np.packbits(np.asarray(small) > 127).tobytes().hex()


def spread(built: str, size: tuple[int, int]) -> np.ndarray:
    bits = np.unpackbits(np.frombuffer(bytes.fromhex(built), dtype=np.uint8))
    small = Image.fromarray(bits.reshape(MASK[1], MASK[0]) * 255)
    return np.asarray(small.resize(size, Image.Resampling.BILINEAR)) > 127


def understand(seen: Seen) -> Sight:
    """Reads the colours of a photograph where the models said that things are."""
    with Image.open(FOLDER / f"{seen.ref}.jpg") as opened:
        picture = opened.convert("RGB")
    # A box around everything says nothing.
    area = picture.width * picture.height
    boxes = [b for b in seen.boxes if (b[4] - b[2]) * (b[5] - b[3]) < area * 0.5]
    built = spread(seen.built, picture.size)
    sight = Sight(seen.ref, answers=seen.answers)
    for thing in ("window", "door", "balcony", "awning", "shop sign", "garage door"):
        sight.counts[thing] = sum(thing in b[0] for b in boxes)
    shapes = [(b[4] - b[2]) / max(b[5] - b[3], 1) for b in boxes if "window" in b[0]]
    sight.ratio = round(float(np.median(shapes)), 2) if shapes else 0.0
    read_colours(np.asarray(picture), built, boxes, sight)
    return sight


def _pending(folder: Path, known: set[str]) -> Iterator[list[Path]]:
    """The photographs nobody has looked at yet, in groups of the same size."""
    waiting: dict[tuple[int, int], list[Path]] = {}
    for path in sorted(folder.glob("*.jpg"), key=lambda p: p.stat().st_mtime):
        if path.stem in known:
            continue
        with Image.open(path) as picture:
            group = waiting.setdefault(picture.size, [])
        group.append(path)
        if len(group) == BATCH:
            yield waiting.pop(picture.size)
    yield from waiting.values()


def main() -> None:
    """`uv run --group vision cordoba-facades`."""
    known = {json.loads(line)["ref"] for line in FOUND.read_text().splitlines()} if FOUND.exists() else set()
    eyes = Eyes()
    done, started = 0, time.monotonic()
    with FOUND.open("a") as out, ThreadPoolExecutor(BATCH) as hands:
        for group in _pending(FOLDER, known):
            pictures = list(hands.map(lambda path: Image.open(path).convert("RGB"), group))
            seen = eyes.look(pictures)
            for path, (built, boxes, answers) in zip(group, seen, strict=True):
                out.write(json.dumps(asdict(Seen(path.stem, squeeze(built), boxes, answers))) + "\n")
            done += len(group)
            if done % 200 < BATCH:
                out.flush()
                print(f"  {done} photographs, {done / (time.monotonic() - started):.1f} a second", flush=True)


# --- From what was seen to how it is drawn --------------------------------------------------------------------

_MATERIALS = (
    Material.PLASTER, Material.PLASTER, Material.BRICK, Material.ASHLAR, Material.TILE, Material.CONCRETE,
    Material.SHEET,
)  # fmt: skip
# The styles a photograph may correct; what a monument or a warehouse is, the cadastre knows better.
_PLAIN = (Style.WHITEWASHED, Style.PLASTER, Style.BRICK, Style.MODERN, Style.VILLA)


def style_of(sight: Sight, style: int, floors: int) -> int:
    """The kind of façade the photograph shows, if it is clear about it."""
    if style not in _PLAIN or not sight.answers:
        return style
    old, block, grand, villa, *_ = sight.answers["kind"]
    if block > 0.6 and floors >= 3:
        return Style.BRICK if sight.answers["material"][2] > 0.4 else Style.MODERN
    if old > 0.6 and floors <= 3:
        return Style.WHITEWASHED
    if grand > 0.6 and floors >= 2:
        return Style.PLASTER
    if villa > 0.6 and floors <= 2:
        return Style.VILLA
    return style


def look_of(sight: Sight, style: int, seed: int, floors: int) -> Look:
    """How to draw a façade: what the photograph shows and, where it says nothing, what is usual."""
    look = usual(style, seed, floors)
    if sight.wall is None or not sight.answers:
        return look
    answers, counts = sight.answers, sight.counts
    block = style in (Style.BRICK, Style.MODERN)
    look.wall = sight.wall
    if style in _PLAIN:
        best = int(np.argmax(answers["material"]))
        sure = answers["material"][best] > 0.42
        look.material = int(_MATERIALS[best]) if sure else int(Material.PLASTER)
        if look.material == Material.SHEET:
            look.material = int(Material.PLASTER)
    look.trim = sight.trim or shade(sight.wall, 0.93)
    look.plinth = 9 if sight.plinth else 0
    if sight.door:
        look.door = sight.door
    iron, solid, glazed, none = answers["balconies"]
    traits = Trait(0)
    if counts.get("balcony") and none < 0.6:
        traits |= Trait.BALCONIES
        traits |= Trait.SOLID if solid > max(iron, glazed) else Trait(0)
        traits |= Trait.GLAZED if glazed > 0.5 else Trait(0)
    if answers["grilles"][0] > 0.5 and not block:
        traits |= Trait.GRILLES
    if sight.framed:
        traits |= Trait.FRAMED
    if counts.get("awning"):
        traits |= Trait.AWNINGS
    if counts.get("shop sign") and answers["shops"][0] > 0.8 and floors > 1:
        traits |= Trait.SHOPS
    if block or style == Style.VILLA:
        traits |= Trait.BLINDS
    look.terraces = (2 if counts.get("balcony", 0) > 3 else 3) if block and counts.get("balcony") else 0
    look.metal = WHITE_METAL if block and solid + none > 0.5 else IRON
    look.traits = int(traits)
    return look


def load(path: Path = FOUND) -> dict[str, Sight]:
    """What every photograph shows, or nothing if they haven't been studied."""
    if not path.exists():
        return {}
    seen = [Seen(**json.loads(line)) for line in path.read_text().splitlines()]
    seen = [one for one in seen if (FOLDER / f"{one.ref}.jpg").exists()]
    with ProcessPoolExecutor() as pool:
        return {sight.ref: sight for sight in pool.map(understand, seen, chunksize=40)}


def dress(city: City, sights: dict[str, Sight], stone: shapely.Geometry | None = None) -> int:
    """Gives every building that was photographed its look. Returns how many.

    What stands on `stone` keeps its ashlar whatever the photograph shows, which may be a later wing.
    """
    dressed = 0
    main: dict[int, tuple[float, int]] = {}
    for index, volume in enumerate(city.volumes):
        if volume.polygon.area > main.get(volume.owner, (0.0, 0))[0]:
            main[volume.owner] = (volume.polygon.area, index)
    styles: dict[int, tuple[int, int]] = {}
    for number, owner in enumerate(city.owners):
        sight = sights.get(owner.ref)
        if sight is None or number not in main:
            continue
        volume = city.volumes[main[number][1]]
        if stone is not None and stone.contains(volume.polygon.centroid):
            styles[number] = (volume.style, int(Style.STONE))
            continue
        style = style_of(sight, volume.style, owner.floors or volume.floors)
        styles[number] = (volume.style, style)
        owner.look = look_of(sight, style, volume.seed, owner.floors or volume.floors)
        dressed += sight.wall is not None
    for volume in city.volumes:
        before, after = styles.get(volume.owner, (-1, -1))
        if volume.style == before:
            volume.style = after
    return dressed


if __name__ == "__main__":
    main()
