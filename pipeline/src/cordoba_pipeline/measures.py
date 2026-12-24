"""Takes what the photographs say of each façade (elevations.py) to the walls of the city.

A wall may be in several photographs: its building's comes first and those of its neighbours fill in what a tree or a
lorry hid. What nobody saw is supposed to go on like the rest: the same windows one floor up, or one bay further.
"""

from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from enum import IntEnum, IntFlag
from itertools import pairwise

import numpy as np
import shapely
from scipy.spatial import KDTree

from .buildings import City, Volume
from .elevations import CELL, Elevation, Hole
from .facades import from_lab, to_lab
from .fronts import Face, edges
from .looks import Material, Rgb


class Kind(IntEnum):
    """What opens in a wall (Bay in src/lib/world/openings.ts mirrors these numbers)."""

    WINDOW = 1
    DOOR = 4
    SHOP = 5
    GARAGE = 6


class Extra(IntFlag):
    """What an opening has besides, in the same byte as its kind (src/lib/world/measures.ts mirrors these numbers)."""

    BARS = 16
    FRAMED = 32
    LEAVES = 64


class Hang(IntEnum):
    """What sticks out of a wall (src/lib/world/measures.ts mirrors these numbers)."""

    IRON = 1
    SOLID = 2
    GLAZED = 3
    AWNING = 4


@dataclass(slots=True)
class Opened:
    """An opening of a wall, in metres from its first corner and over its ground."""

    left: float
    right: float
    low: float
    high: float
    kind: Kind = Kind.WINDOW
    extra: int = 0
    # How much of it a shutter covers.
    blind: float = 0.0
    colour: Rgb = (90, 80, 70)
    frame: Rgb = (0, 0, 0)

    @property
    def middle(self) -> float:
        return (self.left + self.right) / 2

    @property
    def width(self) -> float:
        return self.right - self.left

    @property
    def height(self) -> float:
        return self.high - self.low


@dataclass(slots=True)
class Hung:
    """A balcony or an awning."""

    left: float
    right: float
    low: float
    high: float
    kind: Hang
    depth: float
    colour: Rgb


@dataclass(slots=True)
class Band:
    """The paint of a wall up to some height over its ground."""

    top: float
    colour: Rgb
    material: int


@dataclass(slots=True)
class Measured:
    """What is known of a wall: the ring and the corner where it starts, and what it has."""

    ring: int
    corner: int
    bands: list[Band] = field(default_factory=list)
    # Nothing if nobody saw enough of the wall: then its openings are made up.
    openings: list[Opened] | None = None
    hangs: list[Hung] = field(default_factory=list)


# Shares of a wall that have to be seen to believe that what is not there doesn't exist.
ENOUGH = 0.35
NARROWEST = 0.3
# How near and how close in time a building has to be to have windows like those of another.
ALIKE_WITHIN, SAME_YEARS = 150.0, 12
MOST_BANDS = 8


# --- One façade ---------------------------------------------------------------------------------------------


def aligned(values: np.ndarray, reach: float) -> np.ndarray:
    """The values, each changed for the median of those that are nearly the same."""
    order = np.argsort(values)
    groups = np.concatenate([[0], np.cumsum(np.diff(values[order]) > reach)]) if len(values) else np.zeros(0)
    found = values.copy()
    for group in np.unique(groups):
        its = order[groups == group]
        found[its] = np.median(values[its])
    return found


def lit(paint: np.ndarray, wall: Rgb) -> np.ndarray:
    """The colours of a façade as light as `wall`, the one of the whole building: photographed in the shade of its
    awnings and balconies, or of the house across the street, they come out darker than they are."""
    seen = paint[:, 0] >= 0
    if not seen.any():
        return paint
    tones = to_lab(paint[seen].astype(float))
    usual, own = np.median(tones, axis=0), to_lab(np.array([wall], dtype=float))[0]
    dark = min(float(own[0] - usual[0]) - 4, 18)
    # Another colour is not the same one in the shade.
    if dark <= 0 or math.hypot(*(own - usual)[1:]) > 14:
        return paint
    tones[:, 0] = np.maximum(tones[:, 0], np.minimum(tones[:, 0] + dark, 95))
    done = paint.copy()
    done[seen] = [from_lab(tone) for tone in tones]
    return done


def bands(paint: np.ndarray, material: int) -> list[Band]:
    """The stripes of colour of a façade, from the ground up, given its colour every 10 cm (-1 if it was not seen)."""
    seen = np.flatnonzero(paint[:, 0] >= 0)
    if len(seen) < 6:
        return []
    rows = np.arange(len(paint))
    paint = paint[seen[np.abs(rows[:, None] - seen).argmin(axis=1)]]
    tones = to_lab(paint.astype(float))
    pieces = [(row, row + 1) for row in range(len(paint))]

    def price(a: tuple[int, int], b: tuple[int, int]) -> float:
        """What is lost if two stripes are painted the same."""
        one, two = a[1] - a[0], b[1] - b[0]
        apart = np.median(tones[a[0] : a[1]], axis=0) - np.median(tones[b[0] : b[1]], axis=0)
        # Shades of the same colour are only light and dirt.
        unlike = float(np.linalg.norm(apart * (0.6, 1.2, 1.2)))
        return one * two / (one + two) * (max(unlike - 4, 0) ** 2 + 0.001 * unlike)

    prices = [price(a, b) for a, b in pairwise(pieces)]
    while prices:
        cheapest = int(np.argmin(prices))
        # Most have a plinth, a wall and a cornice: any more have to be plain to see.
        if len(pieces) <= MOST_BANDS and prices[cheapest] > 40 + 30 * max(len(pieces) - 3, 0):
            break
        pieces[cheapest : cheapest + 2] = [(pieces[cheapest][0], pieces[cheapest + 1][1])]
        del prices[cheapest]
        for at in (cheapest - 1, cheapest):
            if 0 <= at < len(prices):
                prices[at] = price(pieces[at], pieces[at + 1])
    found = []
    for first, last in pieces:
        red, green, blue = (int(v) for v in np.median(paint[first:last], axis=0))
        light, *cast = to_lab(np.array([[red, green, blue]], dtype=float))[0]
        # The slabs and lintels of a brick building are rendered.
        pale = material == Material.BRICK and (math.hypot(*cast) < 12 or light > 84)
        found.append(Band(last / 10, (red, green, blue), int(Material.PLASTER) if pale else material))
    # The last one goes on up to the roof.
    found[-1].top = 600.0
    return found


def _colour(values: list[int]) -> Rgb:
    red, green, blue = values
    return red, green, blue


def kind_of(hole: Hole, storey: float) -> Kind:
    """What an opening is, from what both models say and where it is."""
    if (hole.low + hole.high) / 2 > storey * 1.02 or hole.low > 1.9:
        return Kind.WINDOW
    wood, metal, gate, garage, shop, shutter, window = hole.answers["leaf"]
    wide = hole.right - hole.left
    closed = garage + shutter
    if hole.low < 1.2 and ("garage" in hole.kind or "door" in hole.kind):
        if wide > 1.9:
            return Kind.SHOP if shop > max(closed, wood + gate, 0.4) else Kind.GARAGE
        return Kind.SHOP if shop > 0.6 and wide > 1.5 else Kind.DOOR
    if "shop" in hole.kind and wide > 1.5 and shop + shutter > window:
        return Kind.GARAGE if shutter > shop and hole.low < 0.9 else Kind.SHOP
    if hole.low < 0.45 and hole.high > 1.9 and wood + metal + gate > max(window, shop):
        return Kind.DOOR
    return Kind.WINDOW


def opened(hole: Hole, storey: float) -> Opened | None:
    """An opening as it will be drawn."""
    wide, tall = hole.right - hole.left, hole.high - hole.low
    if wide < NARROWEST or tall < NARROWEST or hole.sure < 0.26 or wide > 9 or tall > 6:
        return None
    kind = kind_of(hole, storey)
    closed, half, _, leaves = hole.answers["cover"]
    extra = 0
    if kind == Kind.WINDOW and hole.answers["bars"][0] > 0.5:
        extra |= Extra.BARS
    if hole.framed > 9:
        extra |= Extra.FRAMED
    blind = 0.0
    if kind == Kind.WINDOW:
        most = max(hole.answers["cover"])
        blind = 1.0 if most in (closed, leaves) else 0.45 if most == half else 0.0
        extra |= Extra.LEAVES if most == leaves else 0
    low = hole.low
    # Cars hide the foot of the doors.
    if kind in (Kind.DOOR, Kind.GARAGE) or (kind == Kind.SHOP and low < 0.5):
        low = 0.02
    return Opened(hole.left, hole.right, low, hole.high, kind, extra, blind, _colour(hole.colour), _colour(hole.frame))


def hung(hole: Hole, view: Elevation, storey: float) -> Hung | None:
    """A balcony or an awning. It is nearer the camera than the wall, so it looked larger and higher than it is."""
    along, up, away = view.camera
    awning = hole.kind == "awning"
    iron, solid, glazed, nothing = hole.answers["rail"]
    wide = hole.right - hole.left
    if not awning and (hole.low < 1.9 or wide < 0.7 or (nothing > 0.6 and wide < 3.5 and hole.sure < 0.45)):
        return None
    if awning and (hole.sure < 0.32 or wide < 0.8 or hole.high < 1.9):
        return None
    depth = 0.8 if awning else 0.45 if wide < 2.6 else 0.85
    nearer = max(away - depth, away * 0.7) / away
    left, right = (along + (v - along) * nearer for v in (hole.left, hole.right))
    low, high = (up + (v - up) * nearer for v in (hole.low, hole.high))
    colour = _colour(hole.colour)
    if awning:
        return Hung(left, right, low, high, Hang.AWNING, depth, colour)
    kind = Hang.IRON
    # Both models take the edge of the floor for a parapet, so it has to be clear, or have nothing like bars.
    if solid > max(iron, glazed) and ((solid > 0.5 and iron < 0.1) or (solid > 0.35 and hole.stripes < 0.066)):
        kind = Hang.SOLID
    elif glazed > max(iron, solid) and hole.high - hole.low > 1.6:
        kind = Hang.GLAZED
    tall = min(high - low, storey) if kind == Hang.GLAZED else min(max(high - low, 0.95), 1.1)
    return Hung(left, right, low, low + tall, kind, depth, colour)


def _touch(a: Opened | Hung, b: Opened | Hung, margin: float = 0.0) -> bool:
    across = min(a.right, b.right) - max(a.left, b.left)
    return across > -margin and min(a.high, b.high) - max(a.low, b.low) > -margin


def tidy(openings: list[Opened], hangs: list[Hung]) -> tuple[list[Opened], list[Hung]]:
    """Puts in line what was built in line, and joins every balcony with its door."""
    if openings:
        table = np.array([(o.middle, o.width, o.low, o.high) for o in openings])
        for at, reach in ((0, 0.16), (1, 0.12), (2, 0.12), (3, 0.12)):
            table[:, at] = aligned(table[:, at], reach)
        for one, (middle, width, low, high) in zip(openings, table.tolist(), strict=True):
            one.left, one.right, one.low, one.high = middle - width / 2, middle + width / 2, low, high
    kept: list[Hung] = []
    for one in sorted(hangs, key=lambda h: -(h.right - h.left)):
        if not any(o.kind == one.kind or Hang.AWNING not in (o.kind, one.kind) for o in kept if _touch(o, one, -0.15)):
            kept.append(one)
    balconies = [one for one in kept if one.kind != Hang.AWNING]
    if balconies:
        for one, low in zip(balconies, aligned(np.array([b.low for b in balconies]), 0.2).tolist(), strict=True):
            one.low, one.high = low, one.high - one.low + low
    for one in kept:
        for balcony in balconies:
            if one.kind == Hang.AWNING and _touch(one, balcony):
                one.low = min(max(one.low, balcony.high), one.high - 0.3)
    for one in openings:
        for balcony in balconies:
            inside = min(one.right, balcony.right) - max(one.left, balcony.left) > 0.6 * one.width
            if inside and balcony.low - 0.4 < one.low < balcony.low + 1.5 and one.high > balcony.low + 1.3:
                one.low = balcony.low + 0.12
                one.extra &= ~Extra.BARS
    separate: list[Opened] = []
    for one in sorted(openings, key=lambda o: -o.width * o.height):
        if one.width > NARROWEST and one.height > NARROWEST and not any(_touch(one, o, -0.04) for o in separate):
            separate.append(one)
    return separate, kept


# --- One wall -----------------------------------------------------------------------------------------------


@dataclass(slots=True)
class Seen:
    """What has been seen of a wall, in cells of a quarter of a metre, by rows from the ground up."""

    cells: np.ndarray

    @classmethod
    def nothing(cls, length: float, height: float) -> Seen:
        return cls(np.zeros((max(math.ceil(height / CELL), 1), max(math.ceil(length / CELL), 1)), dtype=bool))

    def share(self, one: Opened | Hung) -> float:
        """How much of a rectangle had been seen."""
        rows, cols = self.cells.shape
        low, high = (min(max(int(v / CELL), 0), rows - 1) for v in (one.low, one.high))
        left, right = (min(max(int(v / CELL), 0), cols - 1) for v in (one.left, one.right))
        return float(self.cells[low : high + 1, left : right + 1].mean())


def _clear(view: Elevation) -> np.ndarray:
    rows, cols = view.size
    bits = np.unpackbits(np.frombuffer(bytes.fromhex(view.clear), dtype=np.uint8), count=rows * cols)
    return bits.reshape(rows, cols).astype(bool)


def go_on(found: list[Opened], hangs: list[Hung], seen: Seen, length: float, body: float, storey: float) -> None:
    """Fills what nobody saw with more of the same: the windows of another floor or, if there are none, the next bay."""
    upper = [o for o in found if o.low > storey * 0.75]
    floors = max(round(body / storey), 1)
    middles = np.unique(np.round([o.middle for o in upper], 1))
    gaps = np.diff(middles)
    gaps = gaps[(gaps > 1.2) & (gaps < 6)]
    bay = float(np.median(gaps)) if len(gaps) else 0.0
    ground = [o for o in found if o.low <= storey * 0.75 and o.kind == Kind.WINDOW]
    shifts = [(0.0, sign * n * storey) for n in range(1, floors) for sign in (-1, 1)]
    sideways = [(sign * n * bay, 0.0) for n in range(1, 12) for sign in (-1, 1)] if bay else []

    def fits(one: Opened | Hung, lowest: float) -> bool:
        inside = one.left > 0.25 and one.right < length - 0.25 and one.low > lowest and one.high < body - 0.1
        return inside and seen.share(one) < 0.3

    for group, moves, lowest in ((upper, [*shifts, *sideways], storey * 0.75), (ground, sideways, 0.0)):
        for x, y in moves:
            for one in [*group]:
                move = {"left": one.left + x, "right": one.right + x, "low": one.low + y, "high": one.high + y}
                copy = replace(one, **move)
                if fits(copy, lowest) and not any(_touch(copy, o, 0.35) for o in found):
                    found.append(copy)
                    group.append(copy)
                    balcony = next((h for h in hangs if h.kind != Hang.AWNING and _touch(h, one)), None)
                    if balcony is not None and balcony.right - balcony.left < one.width + 1.6:
                        both = {name: getattr(balcony, name) + (y if name in ("low", "high") else x) for name in move}
                        rail = replace(balcony, **both)
                        if not any(_touch(rail, h) for h in hangs):
                            hangs.append(rail)


@dataclass(slots=True)
class _Wall:
    """A street wall and the photographs it may be in, with how far along it their measures start."""

    volume: int
    ring: int
    corner: int
    length: float
    views: list[tuple[bool, Elevation, float]] = field(default_factory=list)


def _measure(wall: _Wall, city: City) -> Measured | None:
    volume = city.volumes[wall.volume]
    height, bottom = volume.top - volume.ground, volume.base - volume.ground
    storey = max(volume.top - volume.base, 2.4) / max(volume.floors, 1)
    seen = Seen.nothing(wall.length, height)
    rows, cols = seen.cells.shape
    openings: list[Opened] = []
    hangs: list[Hung] = []
    for _, view, start in sorted(wall.views, key=lambda v: (not v[0], v[1].misfit)):
        lift = view.ground - volume.ground
        now, over = [], []
        for hole in view.holes:
            thing: Opened | Hung | None
            thing = hung(hole, view, storey) if hole.kind in ("balcony", "awning") else opened(hole, storey)
            if thing is None:
                continue
            whole = thing.right - thing.left
            on_ground = thing.low < 0.05
            thing.left, thing.right = max(thing.left + start, 0.08), min(thing.right + start, wall.length - 0.08)
            thing.low, thing.high = thing.low + (0.0 if on_ground else lift), thing.high + lift
            if thing.right - thing.left < 0.6 * whole or not bottom - 0.1 < (thing.low + thing.high) / 2 < height:
                continue
            thing.low, thing.high = max(thing.low, bottom + 0.02), min(thing.high, height - 0.05)
            if thing.high - thing.low < NARROWEST or seen.share(thing) > 0.5:
                continue
            (now if isinstance(thing, Opened) else over).append(thing)
        now, over = tidy(now, over)
        openings += [one for one in now if not any(_touch(one, o, -0.04) for o in openings)]
        hangs += [one for one in over if not any(_touch(one, o, -0.1) for o in hangs)]
        clear = _clear(view)
        at_row = ((np.arange(rows) + 0.5) * CELL - lift) / CELL
        at_col = ((np.arange(cols) + 0.5) * CELL - start - view.start) / CELL
        good_row, good_col = (at_row >= 0) & (at_row < clear.shape[0]), (at_col >= 0) & (at_col < clear.shape[1])
        there = clear[np.ix_(at_row[good_row].astype(int), at_col[good_col].astype(int))]
        seen.cells[np.ix_(good_row, good_col)] |= there
    # What is behind an opening doesn't count as a wall that has been seen, but it was.
    for one in openings:
        low, high, left, right = (int(v / CELL) for v in (one.low, one.high, one.left, one.right))
        seen.cells[low : high + 1, left : right + 1] = True
    visible = seen.cells[max(int(bottom / CELL), 0) :]
    if visible.mean() < ENOUGH or (not openings and visible.mean() < 0.7):
        return None
    go_on(openings, hangs, seen, wall.length, height, storey)
    return Measured(wall.ring, wall.corner, [], openings, hangs)


# --- The city -----------------------------------------------------------------------------------------------


def _walls(city: City, views: list[Elevation]) -> list[_Wall]:
    """The street walls that some photograph shows."""
    street = [i for i, v in enumerate(city.volumes) if v.faces]
    every = edges(city.volumes, street)
    faces = np.concatenate([line for i in street for line in city.volumes[i].faces]) if street else np.zeros(0)
    length, outward = every.length, every.outward
    good = np.flatnonzero((faces == Face.STREET) & (length > 1.2))
    tree = shapely.STRtree(shapely.linestrings(np.stack([every.start[good], every.end[good]], axis=1)))
    found: dict[int, _Wall] = {}
    for view in views:
        origin, along = np.array(view.origin), np.array(view.along)
        out = np.array([along[1], -along[0]])
        left, right = view.start, view.start + view.size[1] * CELL
        reach = shapely.linestrings([origin + along * left, origin + along * right]).buffer(1.6)
        for near in good[tree.query(reach)]:
            offset = (every.start[near] - origin) @ out
            if outward[near] @ out < 0.985 or not -0.7 < offset < 1.5:
                continue
            begins = float((every.start[near] - origin) @ along)
            if min(begins + length[near], right) - max(begins, left) < 1:
                continue
            index = int(every.volume[near])
            wall = found.setdefault(
                int(near), _Wall(index, int(every.ring[near]), int(every.corner[near]), float(length[near]))
            )
            own = city.owners[city.volumes[index].owner].ref == view.ref
            wall.views.append((own, view, -begins))
    return list(found.values())


def _typical(openings: list[Opened], storey: float) -> tuple[int, ...] | None:
    """The usual window of a building, for its walls that nobody photographed: see `Look.layout`."""
    floors: dict[int, list[Opened]] = defaultdict(list)
    for one in openings:
        if one.kind == Kind.WINDOW:
            floors[int((one.low + one.high) / 2 / storey)].append(one)
    upper = [o for level, group in floors.items() if level for o in group] or floors.get(0, [])
    if len(upper) < 2:
        return None
    width, height = (float(np.median([getattr(o, name) for o in upper])) for name in ("width", "height"))
    sill = float(np.median([o.low - int((o.low + o.high) / 2 / storey) * storey for o in upper]))
    pairs = [pair for group in floors.values() for pair in pairwise(sorted(o.middle for o in group))]
    gaps = [b - a for a, b in pairs if 1.2 < b - a < 7]
    bay = float(np.median(gaps)) if gaps else max(width + 1.6, 2.6)
    barred = sum(o.extra & Extra.BARS > 0 for o in upper) / len(upper)
    values = (bay * 20, width * 20, height * 20, max(sill, 0.1) * 20, barred * 254)
    return tuple(min(max(round(v), 1), 255) for v in values)


def _borrow(city: City, largest: dict[int, Volume]) -> None:
    """Gives the buildings that nobody measured the usual window of the nearest one like them."""
    kinds: dict[tuple[int, int], list[int]] = defaultdict(list)
    spots = {number: shapely.get_coordinates(main.polygon.centroid)[0] for number, main in largest.items()}
    for number, main in largest.items():
        kinds[int(main.style), min(main.floors, 5)].append(number)
    for alike in kinds.values():
        known = [n for n in alike if (look := city.owners[n].look) is not None and look.layout is not None]
        if not known:
            continue
        near = KDTree([spots[n] for n in known])
        for number in alike:
            owner = city.owners[number]
            if owner.look is None or owner.look.layout is not None:
                continue
            away, others = near.query(spots[number], k=[*range(1, min(len(known), 8) + 1)])
            for metres, other in zip(away, others, strict=True):
                model = city.owners[known[other]]
                if metres < ALIKE_WITHIN and model.look is not None and abs(model.year - owner.year) <= SAME_YEARS:
                    owner.look.layout = model.look.layout
                    break


def dress(city: City, views: list[Elevation], say: Callable[[str], None] = print) -> int:
    """Hangs on every volume what the photographs show of its walls. Returns how many walls were measured."""
    if not views:
        return 0
    numbers = {owner.ref: i for i, owner in enumerate(city.owners) if owner.ref}
    painted: dict[int, list[Band]] = {}
    for view in views:
        number = numbers.get(view.ref)
        look = city.owners[number].look if number is not None else None
        if number is not None and look is not None:
            stripes = bands(lit(np.array(view.paint).reshape(-1, 3), look.wall), look.material)
            if stripes:
                painted[number] = stripes
    measured: dict[tuple[int, int, int], Measured] = {}
    seen: dict[int, list[Opened]] = defaultdict(list)
    for wall in _walls(city, views):
        found = _measure(wall, city)
        if found is not None and found.openings is not None:
            measured[wall.volume, wall.ring, wall.corner] = found
            seen[city.volumes[wall.volume].owner] += found.openings
    for index, volume in enumerate(city.volumes):
        stripes = painted.get(volume.owner, [])
        its = []
        for ring, faces in enumerate(volume.faces):
            for corner, face in enumerate(faces):
                known = measured.get((index, ring, corner))
                if known is not None or (stripes and face != Face.BLANK):
                    known = known or Measured(ring, corner)
                    known.bands = stripes
                    its.append(known)
        volume.measures = its
    largest: dict[int, Volume] = {}
    for volume in city.volumes:
        if volume.owner not in largest or volume.polygon.area > largest[volume.owner].polygon.area:
            largest[volume.owner] = volume
    for number, openings in seen.items():
        look, main = city.owners[number].look, largest[number]
        if look is not None:
            look.layout = _typical(openings, max(main.top - main.ground, 2.4) / max(main.floors, 1))
    _borrow(city, largest)
    say(f"{len(painted)} façades painted as they are, {len(measured)} walls with their own openings")
    return len(measured)
