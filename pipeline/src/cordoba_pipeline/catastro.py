"""Reads the cadastre's INSPIRE buildings (GML) without building an XML tree: the files take 600 MB.

A building has a use, a year and one or more parts; each part has its own footprint and number of floors.
Courtyards come as holes of the parts, which is what gives the old town its texture.
"""

from __future__ import annotations

import itertools
import mmap
import pickle
import re
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from .config import CACHE, REGIONS, WORK

USES = ("residential", "agriculture", "industrial", "office", "retail", "publicServices", "")

_MEMBER = b"<gml:featureMember>"
_ID = re.compile(rb"<base:localId>([^<]+)</base:localId>")
_USE = re.compile(rb"<bu-ext2d:currentUse>([^<]*)<")
_YEAR = re.compile(rb"<bu-core2d:beginning>(\d{4})")
_CONDITION = re.compile(rb"<bu-core2d:conditionOfConstruction>([^<]+)<")
_FLOORS = re.compile(rb"numberOfFloorsAboveGround>(\d+)<")
_BELOW = re.compile(rb"heightBelowGround uom=\"m\">(\d+)<")
_DWELLINGS = re.compile(rb"<bu-ext2d:numberOfDwellings>(\d+)<")
_RING = re.compile(rb"<gml:(exterior|interior)>\s*<gml:LinearRing>\s*<gml:posList[^>]*>([^<]+)</gml:posList>")
_NATURE = re.compile(rb"<bu-ext2d:constructionNature>([^<]+)<")


@dataclass(slots=True)
class Part:
    """A volume of a building: footprints with holes and the number of floors above ground."""

    building: str
    floors: int
    polygons: list[list[np.ndarray]]


@dataclass(slots=True)
class Building:
    """What the cadastre knows about a whole building."""

    ref: str
    use: str
    year: int
    dwellings: int
    ruin: bool


@dataclass(slots=True)
class Cadastre:
    buildings: dict[str, Building] = field(default_factory=dict)
    parts: list[Part] = field(default_factory=list)
    others: list[tuple[str, list[list[np.ndarray]]]] = field(default_factory=list)


def _first(pattern: re.Pattern[bytes], text: bytes, default: str = "") -> str:
    match = pattern.search(text)
    return match.group(1).decode() if match else default


def _polygons(text: bytes) -> list[list[np.ndarray]]:
    polygons: list[list[np.ndarray]] = []
    for kind, numbers in _RING.findall(text):
        ring = np.array(numbers.split(), dtype=np.float64).reshape(-1, 2)
        if kind == b"exterior" or not polygons:
            polygons.append([ring])
        else:
            polygons[-1].append(ring)
    return polygons


def _wanted(polygons: list[list[np.ndarray]]) -> bool:
    if not polygons:
        return False
    x, y = polygons[0][0].mean(axis=0)
    return any(region.contains(x, y) for region in REGIONS)


def parse_building(text: bytes) -> Building | None:
    ref = _first(_ID, text)
    if not ref:
        return None
    year = int(_first(_YEAR, text, "0"))
    use = _first(_USE, text).rsplit("_", 1)[-1]
    return Building(
        ref=ref,
        use=use if use in USES else "",
        year=year if 700 < year < 2030 else 0,
        dwellings=int(_first(_DWELLINGS, text, "0")),
        ruin=_first(_CONDITION, text) in ("ruin", "declined"),
    )


def parse_part(text: bytes) -> Part | None:
    floors = int(_first(_FLOORS, text, "0"))
    polygons = _polygons(text)
    if floors < 1 or not _wanted(polygons):
        return None
    return Part(_first(_ID, text).rsplit("_part", 1)[0], floors, polygons)


def parse_other(text: bytes) -> tuple[str, list[list[np.ndarray]]] | None:
    polygons = _polygons(text)
    return (_first(_NATURE, text), polygons) if _wanted(polygons) else None


_PARSERS = {"building": parse_building, "part": parse_part, "other": parse_other}


def _parse_range(path: Path, start: int, end: int, kind: str) -> list:
    parse = _PARSERS[kind]
    with path.open("rb") as file, mmap.mmap(file.fileno(), 0, access=mmap.ACCESS_READ) as data:
        position = data.find(_MEMBER, start)
        found = []
        while position != -1 and position < end:
            following = data.find(_MEMBER, position + 1)
            item = parse(data[position : following if following != -1 else len(data)])
            if item is not None:
                found.append(item)
            position = following
        return found


def _parse_file(pool: ProcessPoolExecutor, path: Path, kind: str, pieces: int = 32) -> list:
    size = path.stat().st_size
    cuts = [size * i // pieces for i in range(pieces + 1)]
    jobs = [pool.submit(_parse_range, path, a, b, kind) for a, b in itertools.pairwise(cuts)]
    return [item for job in jobs for item in job.result()]


def load(folder: Path | None = None) -> Cadastre:
    """The cadastre inside the world's regions (kept in the cache after the first read)."""
    cached = WORK / "catastro.pickle"
    if cached.exists():
        return pickle.loads(cached.read_bytes())
    folder = folder or CACHE / "raw" / "catastro"
    prefix = "A.ES.SDGC.BU.14900"
    with ProcessPoolExecutor() as pool:
        buildings = _parse_file(pool, folder / f"{prefix}.building.gml", "building")
        parts = _parse_file(pool, folder / f"{prefix}.buildingpart.gml", "part")
        others = _parse_file(pool, folder / f"{prefix}.otherconstruction.gml", "other")
    used = {part.building for part in parts}
    cadastre = Cadastre({b.ref: b for b in buildings if b.ref in used}, parts, others)
    WORK.mkdir(parents=True, exist_ok=True)
    cached.write_bytes(pickle.dumps(cadastre))
    return cadastre
