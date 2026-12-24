"""Measures every façade in the cadastre's photographs: where its windows, balconies and doors are, and their colours.

Each photograph is anchored to the wall it shows (anchor.py), seen from right in front, and there Grounding DINO
(Apache 2.0) finds what opens in the wall and SigLIP 2 (Apache 2.0) says how each opening is closed. Only measures leave
this module, in `.cache/work/elevations.jsonl`: a rectangle in metres and a few adjectives per opening. The photographs
themselves belong to the cadastre and are never published.

`uv run --group vision cordoba-elevations`; it goes on where the last run stopped.
"""

from __future__ import annotations

import json
import multiprocessing
import os
import pickle
import time
from collections.abc import Iterator
from concurrent.futures import ProcessPoolExecutor
from dataclasses import asdict, dataclass
from itertools import batched
from pathlib import Path

import numpy as np
import shapely
from PIL import Image
from scipy.spatial import KDTree

from . import addresses, buildings, camera, catastro, fronts, grids, ground, landmarks, lidar, osm, scenes
from .anchor import BUILT, DOUBTFUL, HOPELESS, Anchor, Walls, anchor, outlined
from .config import WORK, all_tiles
from .facades import cast_of, settle, to_lab
from .ground import Way
from .photos import FOLDER

WALLS = WORK / "walls.pickle"
ANCHORS = WORK / "anchors.pickle"
FOUND = WORK / "elevations.jsonl"

# Metres of the neighbours that are also read: another photograph may have a tree there.
BESIDE = 5.0
# Side of the cells that say what was seen.
CELL = 0.25
# The share of the wall that has to be clear at a height to say how it is painted there.
PLAIN = 0.4
SHARPEST = 50.0
LARGEST = 1000.0

THINGS = "window. door. garage door. balcony. shop window. awning."
QUESTIONS: dict[str, tuple[str, ...]] = {
    "bars": ("a window behind iron bars", "a window without bars"),
    "cover": (
        "a window with its roller shutter closed",
        "a window with its roller shutter half open",
        "a window with glass panes and curtains",
        "a window with closed wooden shutters",
    ),
    "rail": (
        "a balcony with an iron railing", "a balcony with a solid wall parapet", "an enclosed glazed balcony",
        "a window or a door without a balcony",
    ),
    "leaf": (
        "a wooden front door", "a metal and glass front door", "an iron gate", "a garage door", "a shop window",
        "a closed metal shop shutter", "a window",
    ),
}  # fmt: skip


@dataclass(slots=True)
class Hole:
    """Something that opens in a wall. Metres to the right of the origin of its front, and over the ground."""

    kind: str
    sure: float
    left: float
    right: float
    low: float
    high: float
    # What closes it and what frames it, 0-255.
    colour: list[int]
    frame: list[int]
    # How unlike the wall its frame is.
    framed: float
    # How much the lower part of a balcony changes from side to side: a lot if it has bars, little if it is a wall.
    stripes: float
    answers: dict[str, list[float]]


@dataclass(slots=True)
class Elevation:
    """What a photograph says of a wall."""

    ref: str
    misfit: float
    # Where the camera was: along the wall, over its ground and away from it.
    camera: list[float]
    # Where the measures start and which way they go, in EPSG:25830; and the height of the ground there.
    origin: list[float]
    along: list[float]
    ground: float
    # What the photograph was taken of.
    span: list[float]
    holes: list[Hole]
    # The cells of the wall that nothing hid, a bit each, by rows from the ground up; the first one's place.
    clear: str
    size: list[int]
    start: float
    # The colour of the wall every 10 cm up from the ground; -1 where it was not seen.
    paint: list[int]


def street_walls() -> Walls:
    """The walls that look at a street, which take a while to work out: remove the file to do it again."""
    if not WALLS.exists():
        cadastre, city_map = catastro.load(), osm.load()
        river = osm.rivers(city_map, [span.shape for span in landmarks.spans(city_map)])
        heights = grids.load(river)
        city = buildings.build(cadastre, city_map, heights, all_tiles(), landmarks.handmade_ground(city_map))
        streets = ground.streets(city_map)
        fronts.look_at_walls(city.volumes, streets, ground.areas(city_map, cadastre))
        found = fronts.Fronts(city)
        found.add_portals(addresses.load(), streets)
        roads = [s.line for s in streets if s.way < Way.PATH and not s.tunnel]
        points = [shapely.get_coordinates(shapely.segmentize(line, 2.0)) for line in roads]
        volumes = [city.volumes[i] for i in found.walls.volume]
        refs = [owner.ref for owner in city.owners]
        levels = (np.array([v.ground for v in volumes]), np.array([v.top for v in volumes]))
        with WALLS.open("wb") as file:
            pickle.dump((found.walls, found.owner, *levels, np.concatenate(points), refs), file)
    with WALLS.open("rb") as file:
        edges, owner, low, top, road, refs = pickle.load(file)
    walls = Walls(edges, owner, low, top, KDTree(road))
    _shared["owners"] = {ref: number for number, ref in enumerate(refs) if ref}
    return walls


_shared: dict = {}


def _alone() -> None:
    """Each process does its own work: OpenCV must not start more threads."""
    import cv2

    cv2.setNumThreads(1)


def _locate(ref: str) -> tuple[str, Anchor | None]:
    owner = _shared["owners"].get(ref)
    if owner is None:
        return ref, None
    with Image.open(FOLDER / f"{ref}.jpg") as opened:
        if opened.size != camera.SIZE:
            return ref, None
        picture = opened.convert("RGB")
    kinds = scenes.kinds_of(ref)
    # Walls and fences run along the street too.
    pose = camera.pose(camera.lines_of(np.asarray(picture.convert("L")), np.isin(kinds, (BUILT, 3))))
    if pose is None:
        return ref, None
    return ref, anchor(np.asarray(picture), kinds, pose, _shared["walls"], owner, _shared["survey"])


def locate(refs: list[str]) -> dict[str, Anchor | None]:
    """Where every photograph was taken from. It takes about half an hour, and is remembered."""
    known: dict[str, Anchor | None] = {}
    if ANCHORS.exists():
        with ANCHORS.open("rb") as file:
            known = pickle.load(file)
    new = [ref for ref in refs if ref not in known and (scenes.SEGMENTS / f"{ref}.png").exists()]
    if new:
        _shared.update(walls=street_walls(), survey=lidar.load())
        started = time.monotonic()
        hands = max(1, (os.cpu_count() or 2) * 2 // 3)
        # Forked, so that they share the walls and the survey.
        with ProcessPoolExecutor(hands, multiprocessing.get_context("fork"), _alone) as pool:
            for group in batched(new, 2000, strict=False):
                known.update(pool.map(_locate, group, chunksize=8))
                unfinished = ANCHORS.with_suffix(".part")
                with unfinished.open("wb") as file:
                    pickle.dump(known, file)
                unfinished.replace(ANCHORS)
                good = sum(one is not None and one.misfit < DOUBTFUL for one in known.values())
                print(f"  {good} of {len(known)} anchored, {time.monotonic() - started:.0f} s", flush=True)
    return known


# --- Seen from right in front ---------------------------------------------------------------------------------


def _sure(ref: str, place: Anchor) -> bool:
    return place.misfit < DOUBTFUL or (place.misfit < HOPELESS and outlined(place, scenes.kinds_of(ref)))


def trusted(places: dict[str, Anchor | None]) -> dict[str, Anchor]:
    """The photographs whose place can be trusted, the best first."""
    known = {ref: place for ref, place in places.items() if place}
    with ProcessPoolExecutor(6, initializer=_alone) as pool:
        sure = pool.map(_sure, known.keys(), known.values(), chunksize=40)
        good = [ref for ref, yes in zip(known, sure, strict=True) if yes]
    return {ref: known[ref] for ref in sorted(good, key=lambda ref: known[ref].misfit)}


@dataclass(slots=True)
class View:
    """A wall as if photographed from right in front: `scale` points a metre, its first row at the top."""

    anchor: Anchor
    ref: str
    picture: np.ndarray
    # Which points are of a building and inside the photograph.
    built: np.ndarray
    left: float
    top: float
    scale: float

    def metres(self, box: list[float]) -> tuple[float, float, float, float]:
        """Left, right, low and high of a rectangle of the picture."""
        x0, y0, x1, y1 = box
        return (
            self.left + x0 / self.scale,
            self.left + x1 / self.scale,
            self.top - y1 / self.scale,
            self.top - y0 / self.scale,
        )


def view_of(ref: str, place: Anchor) -> View:
    import cv2

    front = place.front
    left, right = front.start - BESIDE, front.end + BESIDE
    # As far as the wall is seen without too much of a slant.
    left, right = max(left, place.along - place.away * 2.2), min(right, place.along + place.away * 2.2)
    top = min(front.top - front.ground + 1.2, place.up + place.away * 2.5)
    scale = min(SHARPEST, LARGEST / max(right - left, top + 0.3, 1))
    x, y = np.meshgrid(np.arange(left, right, 1 / scale) + 0.5 / scale, np.arange(top, -0.3, -1 / scale) - 0.5 / scale)
    col, row = (np.nan_to_num(v, nan=-9).astype(np.float32) - 0.5 for v in place.seen_at(x, y))
    with Image.open(FOLDER / f"{ref}.jpg") as opened:
        picture = np.asarray(opened.convert("RGB"))
    kinds = cv2.remap(scenes.kinds_of(ref), col, row, cv2.INTER_NEAREST, borderValue=255)
    return View(place, ref, cv2.remap(picture, col, row, cv2.INTER_AREA), kinds == BUILT, left, top, scale)


def _median(points: np.ndarray, brightest: float, cast: np.ndarray, paint: bool) -> list[int]:
    """The usual colour of some points, in a good light."""
    from .facades import from_lab

    tone = np.median(to_lab(points[:: max(len(points) // 500, 1)]), axis=0)
    if paint:
        return list(from_lab(settle(tone, brightest, cast)))
    tone[0] = min(tone[0] / max(brightest, 40) * 100, 92)
    return list(from_lab(tone - (0, *cast)))


def _bare(view: View, boxes: list[tuple[str, float, list[float]]]) -> np.ndarray:
    """The points where only the wall of the building itself is seen."""
    bare, scale, front = view.built.copy(), view.scale, view.anchor.front
    for kind, _, (x0, y0, x1, y1) in boxes:
        edge = 0.12 * scale
        # What sticks out throws its shadow on the wall.
        shadow = edge if kind not in ("balcony", "awning") else 0.45 * scale
        bare[max(int(y0 - edge), 0) : int(y1 + shadow) + 1, max(int(x0 - edge), 0) : int(x1 + edge) + 1] = False
    first, last = (int((v - view.left) * scale) for v in (front.start + 0.2, front.end - 0.2))
    bare[:, : max(first, 0)] = bare[:, max(last, 0) :] = False
    return bare


def _paint(view: View, bare: np.ndarray, brightest: float, cast: np.ndarray) -> list[int]:
    """The colour of a wall every 10 cm up from the ground, or -1 where too little of it is seen to tell."""
    scale, front = view.scale, view.anchor.front
    first, last = (max(int((v - view.left) * scale), 0) for v in (front.start + 0.2, front.end - 0.2))
    paint: list[int] = []
    for step in range(int((front.top - front.ground) * 10)):
        low, high = (max(round((view.top - at / 10) * scale), 0) for at in (step + 1, step))
        rows = slice(low, high)
        points = view.picture[rows][bare[rows]]
        # Between balconies there are only shadows and corners, and they don't say how the rest is painted.
        enough = max(0.6 * scale * (high - low), PLAIN * view.built[rows, first:last].sum(), 1)
        paint += _median(points, brightest, cast, True) if len(points) > enough else [-1] * 3
    return paint


def _stripes(view: View, box: list[float]) -> float:
    """How much the tone of the railing of a balcony changes from side to side, as a share of it."""
    import cv2

    x0, _, x1, y1 = box
    top = max(box[1], y1 - 1.35 * view.scale)
    rail = view.picture[int(top) : int(y1 - 0.05 * view.scale), int(x0) : int(x1) + 1]
    if rail.shape[0] < 4 or rail.shape[1] < 6:
        return 1.0
    grey = cv2.cvtColor(rail, cv2.COLOR_RGB2GRAY).astype(np.float32)
    fine = np.abs(grey - cv2.GaussianBlur(grey, (0, 0), max(0.1 * view.scale, 1), sigmaY=0.01)).mean(axis=1)
    half = max(int(0.5 * view.scale), 3)
    most = max(float(np.median(fine[i : i + half])) for i in range(max(len(fine) - half, 0) + 1))
    return most / max(float(grey.mean()), 25)


def closer(view: View, box: list[float]) -> list[tuple[float, float, float, float]]:
    """Where to look closer at the railing of a balcony: in the middle, and at both ends if it is long."""
    x0, y0, x1, y1 = box
    metre = view.scale
    wide = min(x1 - x0, 2.2 * metre)
    centres = [(x0 + x1) / 2] if x1 - x0 < 3 * metre else [x0 + wide / 2, (x0 + x1) / 2, x1 - wide / 2]
    top, bottom = max(y0, y1 - 1.3 * metre) - 0.25 * metre, y1 + 0.15 * metre
    return [(centre - wide / 2, top, centre + wide / 2, bottom) for centre in centres]


def measure(
    view: View, boxes: list[tuple[str, float, list[float]]], answers: list[dict[str, list[float]]]
) -> Elevation:
    """Turns what was found in a view into metres and colours."""
    place, picture, built = view.anchor, view.picture, view.built
    tall, wide = built.shape
    with Image.open(FOLDER / f"{view.ref}.jpg") as opened:
        whole = np.asarray(opened.convert("RGB"))
    kinds = scenes.kinds_of(view.ref) == BUILT
    brightest = float(np.percentile(to_lab(whole[kinds][:: max(int(kinds.sum()) // 4000, 1)])[:, 0], 97))
    cast = cast_of(whole, kinds, [])

    bare = _bare(view, boxes)
    paint = _paint(view, bare, brightest, cast)

    holes = []
    for (kind, sure, box), told in zip(boxes, answers, strict=True):
        x0, y0, x1, y1 = box
        dx, dy = (x1 - x0) * 0.2, (y1 - y0) * 0.2
        inner = picture[int(y0 + dy) : int(y1 - dy) + 1, int(x0 + dx) : int(x1 - dx) + 1].reshape(-1, 3)
        band = max(0.16 * view.scale, 2)
        a, b = (
            slice(max(int(lo - band), 0), min(int(hi + band), most))
            for lo, hi, most in ((y0, y1, tall), (x0, x1, wide))
        )
        around = built[a, b].copy()
        around[max(int(y0) - a.start, 0) : int(y1) - a.start, max(int(x0) - b.start, 0) : int(x1) - b.start] = False
        ring = picture[a, b][around]
        far = 0.45 * view.scale
        c, d = (
            slice(max(int(lo - far), 0), min(int(hi + far), most)) for lo, hi, most in ((y0, y1, tall), (x0, x1, wide))
        )
        wall = picture[c, d][bare[c, d]]
        if len(inner) < 12:
            continue
        frame = _median(ring, brightest, cast, True) if len(ring) > 12 else [0, 0, 0]
        unlike = 0.0
        if len(ring) > 12 and len(wall) > 12:
            unlike = float(np.linalg.norm(np.median(to_lab(ring), axis=0) - np.median(to_lab(wall), axis=0)))
        left, right, low, high = view.metres(box)
        holes.append(Hole(
            kind, round(sure, 2), *(round(v, 2) for v in (left, right, low, high)),
            _median(inner, brightest, cast, False), frame, round(unlike, 1),
            round(_stripes(view, box), 3) if kind == "balcony" else 1.0, told,
        ))  # fmt: skip

    cols, rows = int(wide / view.scale / CELL), int((view.top) / CELL)
    clear = np.zeros((rows, cols), dtype=bool)
    for row in range(rows):
        low = int((view.top - (row + 1) * CELL) * view.scale)
        for col in range(cols):
            cell = built[
                max(low, 0) : max(int(low + CELL * view.scale), 1),
                int(col * CELL * view.scale) : int((col + 1) * CELL * view.scale),
            ]
            clear[row, col] = cell.size > 0 and cell.mean() > 0.7
    front = place.front
    return Elevation(
        view.ref, round(place.misfit, 3), [round(v, 2) for v in (place.along, place.up, place.away)],
        [round(float(v), 2) for v in front.origin],
        [round(float(v), 5) for v in front.along], round(front.ground, 2),
        [round(front.start, 2), round(front.end, 2)],
        holes, np.packbits(clear).tobytes().hex(), [rows, cols], round(view.left, 2), paint,
    )  # fmt: skip


# --- The models -----------------------------------------------------------------------------------------------


class Reader:
    """The two models, loaded once."""

    def __init__(self) -> None:
        import torch
        from transformers import AutoModel, AutoModelForZeroShotObjectDetection, AutoProcessor

        self.torch = torch
        finder, judge = "IDEA-Research/grounding-dino-base", "google/siglip2-base-patch16-256"
        self.seek = AutoProcessor.from_pretrained(finder)
        self.finder = AutoModelForZeroShotObjectDetection.from_pretrained(finder).to("cuda").eval()
        self.ask = AutoProcessor.from_pretrained(judge)
        self.judge = AutoModel.from_pretrained(judge).to("cuda").eval()
        self.questions = [text for group in QUESTIONS.values() for text in group]

    def find(self, views: list[View]) -> list[list[tuple[str, float, list[float]]]]:
        """What opens in some walls: what it is, how sure and its corners in points."""
        try:
            return self._find(views)
        except self.torch.OutOfMemoryError:
            if len(views) == 1:
                raise
        # They were too large to be studied together.
        self.torch.cuda.empty_cache()
        half = len(views) // 2
        return self.find(views[:half]) + self.find(views[half:])

    def _find(self, views: list[View]) -> list[list[tuple[str, float, list[float]]]]:
        torch = self.torch
        pictures = [Image.fromarray(view.picture) for view in views]
        with torch.inference_mode(), torch.autocast("cuda", torch.float16):
            asked = self.seek(
                images=pictures, text=[THINGS] * len(views), return_tensors="pt",
                size={"shortest_edge": 640, "longest_edge": 960},
            ).to("cuda")  # fmt: skip
            found = self.seek.post_process_grounded_object_detection(
                self.finder(**asked), asked.input_ids, threshold=0.25, text_threshold=0.2,
                target_sizes=[picture.size[::-1] for picture in pictures],
            )  # fmt: skip
        results = []
        for view, one in zip(views, found, strict=True):
            every = zip(one["text_labels"], one["scores"].tolist(), one["boxes"].tolist(), strict=True)
            results.append(sift([(str(label), score, box) for label, score, box in every], view.built))
        return results

    def tell(self, crops: list[Image.Image]) -> list[dict[str, list[float]]]:
        """The answers to the questions about some pictures of openings."""
        torch = self.torch
        told: list[dict[str, list[float]]] = []
        for group in batched(crops, 64, strict=False):
            with torch.inference_mode(), torch.autocast("cuda", torch.float16):
                asked = self.ask(
                    text=self.questions, images=list(group), padding="max_length", max_length=64, return_tensors="pt"
                ).to("cuda")
                scores = self.judge(**asked).logits_per_image.float()
            at = 0
            shares = {}
            for name, texts in QUESTIONS.items():
                shares[name] = torch.softmax(scores[:, at : at + len(texts)], 1).cpu().numpy().round(2)
                at += len(texts)
            told += [{name: share[i].tolist() for name, share in shares.items()} for i in range(len(group))]
        return told


def overlap(a: list[float], b: list[float]) -> tuple[float, float]:
    """The share of both rectangles that is common to them, and the share of the smaller one."""
    width, height = min(a[2], b[2]) - max(a[0], b[0]), min(a[3], b[3]) - max(a[1], b[1])
    if width <= 0 or height <= 0:
        return 0.0, 0.0
    both = width * height
    areas = [(r[2] - r[0]) * (r[3] - r[1]) for r in (a, b)]
    return both / (sum(areas) - both), both / min(areas)


def sift(found: list[tuple[str, float, list[float]]], built: np.ndarray) -> list[tuple[str, float, list[float]]]:
    """One rectangle for each opening. The model often gives two: the hole, and the hole with its frame."""
    tall, wide = built.shape
    kept: list[tuple[str, float, list[float]]] = []
    for label, score, box in sorted(found, key=lambda one: (one[2][2] - one[2][0]) * (one[2][3] - one[2][1])):
        x0, y0, x1, y1 = max(box[0], 0), max(box[1], 0), min(box[2], wide), min(box[3], tall)
        inside = built[int(y0) : int(y1) + 1, int(x0) : int(x1) + 1]
        if inside.size < 60 or inside.mean() < 0.55 or (x1 - x0) * (y1 - y0) > 0.45 * tall * wide:
            continue
        # A balcony goes with its window; an awning, with what it shades.
        kind = next((k for k in ("balcony", "awning") if label.strip() == k), "hole")
        same = [
            k for k in kept if (k[0] in ("balcony", "awning")) == (kind != "hole") and (kind == "hole" or k[0] == kind)
        ]
        if any(
            shared > 0.6 or (covered > 0.8 and kind == "hole") for shared, covered in (overlap(box, k[2]) for k in same)
        ):
            continue
        kept.append((kind if kind != "hole" else label, score, [x0, y0, x1, y1]))
    return kept


def _views(jobs: list[tuple[str, Anchor]]) -> Iterator[list[View]]:
    """The views, prepared by other processes a few ahead."""
    with ProcessPoolExecutor(6) as pool:
        for group in batched(jobs, 48, strict=False):
            views = list(pool.map(view_of, *zip(*group, strict=True), chunksize=4))
            # Those of a like shape waste less when they are studied together.
            views.sort(key=lambda view: view.picture.shape[1] / view.picture.shape[0])
            for four in batched(views, 4, strict=False):
                yield list(four)


def _crop(view: View, area: tuple[float, float, float, float]) -> Image.Image:
    """A piece of a view, as much of it as there is."""
    tall, wide = view.built.shape
    x0, y0, x1, y1 = (round(v) for v in area)
    left, top = min(max(x0, 0), wide - 1), min(max(y0, 0), tall - 1)
    return Image.fromarray(view.picture).crop((left, top, max(min(x1, wide), left + 1), max(min(y1, tall), top + 1)))


def read(places: dict[str, Anchor]) -> None:
    known = {json.loads(line)["ref"] for line in FOUND.read_text().splitlines()} if FOUND.exists() else set()
    jobs = [(ref, place) for ref, place in places.items() if ref not in known]
    if not jobs:
        return
    reader = Reader()
    done, started = 0, time.monotonic()
    with FOUND.open("a") as out, ProcessPoolExecutor(6) as pool:
        waiting: list[tuple[View, list]] = []

        def flush() -> None:
            crops, close = [], []
            for view, boxes in waiting:
                for kind, _, box in boxes:
                    margin = 0.18 * max(box[2] - box[0], box[3] - box[1])
                    crops.append(_crop(view, (box[0] - margin, box[1] - margin, box[2] + margin, box[3] + margin)))
                    if kind == "balcony":
                        close.append([_crop(view, area) for area in closer(view, box)])
            told = iter(reader.tell(crops))
            closely = iter(reader.tell([crop for crops in close for crop in crops]))
            looks = iter(close)
            answers = []
            for _, boxes in waiting:
                answers.append([next(told) for _ in boxes])
                for (kind, _, _), answer in zip(boxes, answers[-1], strict=True):
                    if kind == "balcony":
                        near = np.mean([next(closely)["rail"] for _ in next(looks)], axis=0)
                        answer["rail"] = ((np.array(answer["rail"]) + near) / 2).round(2).tolist()
            for one in pool.map(measure, *zip(*waiting, strict=True), answers, chunksize=4):
                out.write(json.dumps(asdict(one), separators=(",", ":")) + "\n")
            out.flush()
            waiting.clear()

        for views in _views(jobs):
            waiting += zip(views, reader.find(views), strict=True)
            done += len(views)
            if len(waiting) >= 48:
                flush()
                print(
                    f"  {done} of {len(jobs)} façades, {done / (time.monotonic() - started):.1f} a second", flush=True
                )
        if waiting:
            flush()


def load(path: Path = FOUND) -> list[Elevation]:
    """What has been measured, or nothing if the photographs haven't been studied."""
    if not path.exists():
        return []
    found = []
    with path.open() as file:
        for line in file:
            row = json.loads(line)
            row["holes"] = [Hole(**hole) for hole in row["holes"]]
            found.append(Elevation(**row))
    return found


def main() -> None:
    scenes.segment()
    refs = [path.stem for path in sorted(FOLDER.glob("*.jpg"))]
    places = locate(refs)
    good = trusted(places)
    print(f"{len(good)} of {len(refs)} photographs anchored to their wall", flush=True)
    read(good)


if __name__ == "__main__":
    main()
