"""Finds the wall a photograph shows, and where on it, to a few decimetres.

Nobody says where the car stood. But the LiDAR knows the height of every roof, so the skyline of each place where it
could have been can be worked out, and only from the right one does it match the edge of the sky in the picture. Two
more clues settle it: the foot of the wall, which gives the scale, and the change of paint between a house and the next.
"""

from __future__ import annotations

import math
import warnings
from collections import defaultdict
from dataclasses import dataclass, field

import numpy as np
from scipy.spatial import KDTree

from .camera import SIZE, Pose
from .fronts import Edges
from .lidar import CELL, Survey

# What a point of a photograph is (Cityscapes' classes, see streets.py).
PAVED, BUILT, SKY = (0, 1), 2, 10

# Metres from the building that are looked at, and how far the skyline can be.
AROUND = 70.0
STEPS = np.concatenate([np.arange(0.75, 20, 0.5), np.arange(20, 56, 1.0)])
# The camera is on the roof of a car.
RAISED = 2.2
NOTHING = -99.0
# Columns of the picture where the edge of the sky has to be seen to trust the skyline of a whole street.
SKYLINE = 8
# A place that fits worse than this may be another, and worse than the second is another.
DOUBTFUL, HOPELESS = 0.62, 1.1
# Tangents of the angles where the seams between houses are looked for.
FAN = np.arange(-3, 3.001, 0.02)


@dataclass(slots=True)
class Walls:
    """The street walls of the city, from fronts.py, and what stands on them."""

    edges: Edges
    owner: np.ndarray
    ground: np.ndarray
    top: np.ndarray
    # A point every few metres of the streets where cars drive.
    road: KDTree
    by_owner: dict[int, list[int]] = field(default_factory=dict)
    tree: KDTree | None = None

    def __post_init__(self) -> None:
        groups: dict[int, list[int]] = defaultdict(list)
        for wall, owner in enumerate(self.owner):
            groups[int(owner)].append(wall)
        self.by_owner, self.tree = dict(groups), KDTree(self.edges.middle)


@dataclass(frozen=True, slots=True)
class Front:
    """A flat façade: a point of it, the direction to the right as seen from the street, and what it spans."""

    origin: np.ndarray
    along: np.ndarray
    outward: np.ndarray
    start: float
    end: float
    ground: float
    top: float
    # Where the buildings in line with it begin and end.
    joints: np.ndarray


@dataclass(frozen=True, slots=True)
class Anchor:
    """Where the camera was: metres from the wall, along it and over its ground, and a last touch to its turn."""

    front: Front
    pose: Pose
    away: float
    along: float
    up: float
    turn: float
    # How badly it fits: under DOUBTFUL it can be trusted.
    misfit: float
    # Whether only the building itself was looked at.
    alone: bool = False

    def seen_at(self, along: np.ndarray, up: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """The points of the picture where some points of the wall are."""
        right, rise = (along - self.along) / self.away, (up - self.up) / self.away
        cos, sin = math.cos(self.turn), math.sin(self.turn)
        return self.pose.points(right * cos - sin, rise, right * sin + cos)


def fronts_of(walls: Walls, owner: int) -> list[Front]:
    """The flat façades of a building, the longest first."""
    edges, length = walls.edges, walls.edges.length
    middle, outward = edges.middle, edges.outward
    left = sorted((w for w in walls.by_owner.get(owner, []) if length[w] > 1.5), key=lambda w: -length[w])
    found = []
    while left:
        main = left[0]
        out = outward[main]
        # To the right as seen from the street is the way the ring goes.
        along = np.array([-out[1], out[0]])
        flat = [w for w in left if outward[w] @ out > 0.97 and abs((middle[w] - middle[main]) @ out) < 1.5]
        left = [w for w in left if w not in flat]
        ends = np.concatenate([edges.start[flat], edges.end[flat]]) @ along - middle[main] @ along
        assert walls.tree is not None
        near = np.array(walls.tree.query_ball_point(middle[main], 30))
        near = near[(outward[near] @ out > 0.95) & (np.abs((middle[near] - middle[main]) @ out) < 1.5)]
        limits = []
        for other in np.unique(walls.owner[near]):
            its = near[walls.owner[near] == other]
            span = np.concatenate([edges.start[its], edges.end[its]]) @ along - middle[main] @ along
            limits += [span.min(), span.max()]
        limits = np.sort(limits)
        found.append(Front(
            middle[main], along, out, float(ends.min()), float(ends.max()), float(walls.ground[main]),
            float(walls.top[flat].max()), limits[np.concatenate([[True], np.diff(limits) > 0.3])],
        ))  # fmt: skip
    return found


@dataclass(frozen=True, slots=True)
class Roofs:
    """The height of the roofs around a building in half-metre cells, row 0 to the south; NOTHING on open ground."""

    x: float
    y: float
    heights: np.ndarray

    def at(self, x: np.ndarray, y: np.ndarray) -> np.ndarray:
        rows, cols = self.heights.shape
        col = ((x - self.x) / CELL).astype(int).clip(0, cols - 1)
        return self.heights[((y - self.y) / CELL).astype(int).clip(0, rows - 1), col]


def roofs_around(survey: Survey, x: float, y: float) -> Roofs | None:
    bounds = (x - AROUND, y - AROUND, x + AROUND, y + AROUND)
    if not survey.covers(bounds):
        return None
    window = survey.window(bounds)
    roof, ground = window.roof[::-1], window.ground[::-1]
    # The cells on an edge have two heights and are empty: they belong to the roof beside them.
    padded = np.pad(roof, 1, constant_values=np.nan)
    rows, cols = roof.shape
    beside = np.fmax.reduce(
        [padded[1 + a : rows + 1 + a, 1 + b : cols + 1 + b] for a in (-1, 0, 1) for b in (-1, 0, 1)]
    )
    edge = np.where(np.isfinite(ground), NOTHING, np.nan_to_num(beside, nan=NOTHING))
    return Roofs(window.box.x0, window.box.y0, np.where(np.isfinite(roof), roof, edge).astype(np.float32))


@dataclass(frozen=True, slots=True)
class Clues:
    """What a picture tells of the place, as tangents of angles from the camera."""

    # Along the wall and towards it, and the slope up to the edge of the sky; or, if it is out of the picture, at least.
    right: np.ndarray
    ahead: np.ndarray
    slope: np.ndarray
    cut: np.ndarray
    # The foot of the buildings.
    foot: np.ndarray
    drop: np.ndarray
    # How much the paint changes across each vertical line of FAN.
    seams: np.ndarray
    # Where the middle of the picture looks.
    centre: tuple[float, float]


def _seams(picture: np.ndarray, kinds: np.ndarray, pose: Pose) -> np.ndarray:
    """How sharply the colour of the buildings changes across each vertical line of the wall, 0 to 1."""
    wide = 6
    tangent, up = np.meshgrid(FAN, np.linspace(-0.35, 0.9, 40))
    x, y = pose.points(tangent, up, np.ones_like(tangent))
    inside = (x >= 0) & (x < SIZE[0] - 1) & (y >= 0) & (y < SIZE[1] - 1)
    col, row = np.where(inside, x, 0).astype(int), np.where(inside, y, 0).astype(int)
    inside &= kinds[row, col] == BUILT
    total = np.cumsum(np.where(inside[..., None], picture[row, col], 0).astype(np.float64), axis=1)
    number = np.cumsum(inside, axis=1).astype(np.float64)
    at = np.arange(wide + 1, len(FAN) - wide - 1)
    before, after = number[:, at - 1] - number[:, at - 1 - wide], number[:, at + wide] - number[:, at]
    left = (total[:, at - 1] - total[:, at - 1 - wide]) / np.maximum(before, 1)[..., None]
    right = (total[:, at + wide] - total[:, at]) / np.maximum(after, 1)[..., None]
    both = (before > wide * 0.6) & (after > wide * 0.6)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        change = np.nanmedian(np.where(both, np.abs(left - right).mean(axis=2), np.nan), axis=0)
    change = np.where(both.sum(axis=0) >= 8, np.nan_to_num(change), 0)
    if not (change > 0).any():
        return np.zeros(len(FAN))
    change = np.maximum(change - np.median(change[change > 0]), 0)
    found = np.zeros(len(FAN))
    found[at] = np.clip(change / max(float(np.percentile(change, 97)), 6), 0, 1)
    return found


def read(picture: np.ndarray, kinds: np.ndarray, pose: Pose) -> Clues | None:
    """The clues of a picture, or nothing if it shows neither the skyline nor the foot of the buildings."""
    cols, rows, cut = [], [], []
    for col in range(4, SIZE[0] - 4, 8):
        solid = np.flatnonzero(kinds[:, col] != SKY)
        if len(solid) and (kinds[solid[0] : solid[0] + 14, col] == BUILT).mean() > 0.85:
            cols.append(col)
            rows.append(solid[0])
            cut.append(solid[0] == 0)
    right, up, ahead = pose.rays(np.array(cols, dtype=float), np.array(rows, dtype=float))
    feet = []
    for col in range(4, SIZE[0] - 4, 12):
        built = np.flatnonzero(kinds[:, col] == BUILT)
        if len(built) and built[-1] < SIZE[1] - 8 and np.isin(kinds[built[-1] + 1 : built[-1] + 7, col], PAVED).all():
            feet.append((col, built[-1]))
    if len(cols) - sum(cut) < SKYLINE and len(feet) < 6:
        return None
    foot, drop, depth = pose.rays(*np.array(feet, dtype=float).reshape(-1, 2).T)
    front = depth > 0.05
    centre = pose.rays(np.array(SIZE[0] / 2), np.array(SIZE[1] / 2))
    return Clues(
        right, ahead, up / np.hypot(right, ahead), np.array(cut, dtype=bool),
        foot[front] / depth[front], drop[front] / depth[front],
        _seams(picture, kinds, pose), (float(centre[0]), float(centre[2])),
    )  # fmt: skip


def misfits(
    places: np.ndarray, clues: Clues, front: Front, roofs: Roofs, road: KDTree, alone: bool = False
) -> np.ndarray:
    """How badly some places fit. Each is a row: metres away from the wall, along it, over the ground, and a turn.

    `alone` trusts the edge of the roof of the building itself, its foot and that it is in the middle of the picture,
    and forgets the rest of the street: there may be trees, or houses that have changed since.
    """
    away, along, up, turn = places.T
    spot = front.origin + front.outward * away[:, None] + front.along * along[:, None]
    cos, sin = np.cos(turn)[:, None], np.sin(turn)[:, None]
    right, ahead = clues.right * cos + clues.ahead * sin, clues.ahead * cos - clues.right * sin
    flat = np.hypot(clues.right, clues.ahead)
    east = (right * front.along[0] - ahead * front.outward[0]) / flat
    north = (right * front.along[1] - ahead * front.outward[1]) / flat
    heights = roofs.at(
        spot[:, 0, None, None] + east[..., None] * STEPS, spot[:, 1, None, None] + north[..., None] * STEPS
    )
    slopes = (heights - (front.ground + up)[:, None, None]) / STEPS
    highest = slopes.argmax(axis=2)
    skyline = np.take_along_axis(slopes, highest[..., None], axis=2)[..., 0]
    # Metres the picture is over the roofs. Parapets and railings are too thin for the laser.
    over = (clues.slope - skyline) * STEPS[highest]
    over = np.where(clues.cut, np.maximum(over, 0), over)
    wrong = np.clip(np.where(over > 0, over - 0.9, -over - 0.35) / 1.3, 0, 1)
    if alone:
        hit = along[:, None] + away[:, None] * right / np.maximum(ahead, 1e-3)
        own = (hit > front.start) & (hit < front.end) & (ahead > 0)
        sky = np.where(own.sum(axis=1) > 3, (wrong * own).sum(axis=1) / np.maximum(own.sum(axis=1), 1), 0.5)
    else:
        sky = wrong.mean(axis=1) if wrong.size else np.ones(len(places))

    foot = np.full(len(places), 0.45)
    tilt = np.tan(turn)[:, None]
    if len(clues.foot) > 4:
        where = along[:, None] + away[:, None] * (clues.foot + tilt) / (1 - clues.foot * tilt)
        its = (where > front.start - 0.5) & (where < front.end + 0.5)
        gap = np.clip(np.abs(up[:, None] + away[:, None] * clues.drop - 0.1) / 0.8, 0, 1)
        foot = np.where(its.sum(axis=1) > 3, (gap * its).sum(axis=1) / np.maximum(its.sum(axis=1), 1), foot)

    angle = (front.joints - along[:, None]) / away[:, None]
    at = np.round(((angle - tilt) / (1 + angle * tilt) - FAN[0]) / 0.02).astype(int)
    seen = (at > 6) & (at < len(FAN) - 7)
    at = at.clip(3, len(FAN) - 4)
    sharp = np.max([clues.seams[at + i] * (1 - 0.12 * abs(i)) for i in range(-3, 4)], axis=0)
    joint = 1 - (sharp * seen).sum(axis=1) / np.maximum(seen.sum(axis=1), 1.5)

    # Whoever took the picture put the building in the middle of it, from the street.
    looks = along + away * (clues.centre[0] + tilt[:, 0] * clues.centre[1]) / np.maximum(
        clues.centre[1] - tilt[:, 0] * clues.centre[0], 1e-3
    )
    aside = np.abs(looks - (front.start + front.end) / 2) / max(front.end - front.start, 5)
    kerb = np.clip((road.query(spot)[0] - 2.5) / 3, 0, 1)
    unusual = 0.25 * np.abs(up - RAISED) + 1.2 * np.abs(turn)
    middle, base = (0.4, 0.75) if alone else (0.18, 0.55)
    return sky + base * foot + 0.35 * joint + middle * np.clip(aside, 0, 1.5) + 0.25 * kerb + unusual


def _search(clues: Clues, front: Front, roofs: Roofs, road: KDTree, pose: Pose, alone: bool = False) -> Anchor | None:
    away, along = np.meshgrid(np.arange(2, 19, 0.75), np.arange(front.start - 10, front.end + 10.1, 0.6))
    away, along = away.ravel(), along.ravel()
    side, depth = clues.centre
    if depth < 0.12 * pose.zoom:
        return None
    looks = along + away * side / depth
    spot = front.origin + front.outward * away[:, None] + front.along * along[:, None]
    good = (looks > front.start - 2) & (looks < front.end + 2) & (roofs.at(*spot.T) == NOTHING)
    if not good.any():
        return None
    count = int(good.sum())
    places = np.column_stack([away[good], along[good], np.full(count, RAISED), np.zeros(count)])
    fits = np.concatenate(
        [misfits(places[i : i + 150], clues, front, roofs, road, alone) for i in range(0, count, 150)]
    )
    starts: list[int] = []
    for i in np.argsort(fits):
        if all(np.hypot(*(places[i, :2] - places[j, :2])) > 1.8 for j in starts):
            starts.append(int(i))
        if len(starts) == 4:
            break
    rng = np.random.default_rng(3)
    best, least = places[starts[0]], float(fits[starts[0]])
    for start in starts:
        place, fit = places[start], float(fits[start])
        for size in (0.5, 0.25, 0.12, 0.06):
            tries = place + rng.normal(size=(60, 4)) * (size, size, size * 0.6, size * 0.06)
            tries = np.clip(tries, (1.2, -np.inf, 1.7, -0.06), (20, np.inf, 2.9, 0.06))
            found = misfits(tries, clues, front, roofs, road, alone)
            if found.min() < fit:
                place, fit = tries[int(found.argmin())], float(found.min())
        if fit < least:
            best, least = place, fit
    return Anchor(front, pose, *(float(v) for v in best), least, alone)


def anchor(
    picture: np.ndarray, kinds: np.ndarray, pose: Pose, walls: Walls, owner: int, survey: Survey
) -> Anchor | None:
    """The façade of a building that a picture shows and where it was taken from, or nothing if it can't be told."""
    fronts = fronts_of(walls, owner)[:4]
    clues = read(picture, kinds, pose) if fronts else None
    if clues is None:
        return None
    roofs = roofs_around(survey, *np.mean([front.origin for front in fronts], axis=0))
    if roofs is None:
        return None
    street = (~clues.cut).sum() >= SKYLINE
    for alone in (False, True) if street else (True,):
        found = [_search(clues, front, roofs, walls.road, pose, alone) for front in fronts]
        best = min((one for one in found if one), key=lambda one: one.misfit, default=None)
        if best is not None and best.misfit < DOUBTFUL:
            break
    return best


def outlined(place: Anchor, kinds: np.ndarray) -> bool:
    """Whether a doubtful place is right after all: the outline of the façade is full of building, and over it there is
    none."""
    front = place.front
    top = front.top - front.ground

    def seen(ups: np.ndarray) -> np.ndarray:
        """What there is in the picture at some heights all along the façade."""
        along, up = np.meshgrid(np.linspace(front.start + 0.1, front.end - 0.1, 24), ups)
        col, row = (np.round(np.nan_to_num(v, nan=-1)) for v in place.seen_at(along.ravel(), up.ravel()))
        inside = (col >= 0) & (col < SIZE[0]) & (row >= 0) & (row < SIZE[1])
        return kinds[row[inside].astype(int), col[inside].astype(int)]

    # There may be an attic over the roof, but not another two floors.
    wall, above = seen(np.linspace(0.3, top - 0.3, 16)), seen(np.linspace(top + 3.2, top + 4.7, 4))
    if len(wall) < 40 or (wall == BUILT).mean() < 0.8:
        return False
    corners = place.seen_at(
        np.array([front.start, front.end, front.end, front.start]), np.array([0, 0, top, top], dtype=float)
    )
    x, y = (np.nan_to_num(v).clip(0, most) for v, most in zip(corners, SIZE, strict=True))
    large = abs(x @ np.roll(y, 1) - y @ np.roll(x, 1)) / 2 > 0.06 * SIZE[0] * SIZE[1]
    # If the roof is out of the picture nothing says that it isn't there.
    return bool(large and (len(above) < 24 or (above != BUILT).mean() > 0.4))
