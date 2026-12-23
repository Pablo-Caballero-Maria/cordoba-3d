"""Cuts the footprint of a building into the planes its roof is made of, as the LiDAR saw them.

The footprint is divided again and again by a line parallel, perpendicular or at 45° to its walls, always the one that
best explains the measured heights with a plane at each side. Then the pieces that turn out to be the same plane are
joined again. What is left has straight, clean edges: slopes, terraces, stair towers and courtyards.
"""

from __future__ import annotations

import itertools
import math
from dataclasses import dataclass

import mapbox_earcut as earcut
import numpy as np
import shapely
from shapely import ops
from shapely.geometry.polygon import orient

from . import roofs
from .lidar import Survey

# How well a plane must fit, in metres, and the smallest things worth cutting out.
GOOD_FIT = 0.16
SMALLEST = 3.0
NARROWEST = 1.1
DEEPEST = 9
STEEPEST = 1.3
# Slopes under this are terraces with their fall to the drain.
FLAT = 0.07
MOST_SAMPLES = 5000
# Square metres from which a hole in a footprint is a courtyard.
COURTYARD = 0.6


@dataclass(slots=True)
class Samples:
    """Measured points of a footprint, in metres from its first corner, and whether they are of the ground."""

    x: np.ndarray
    y: np.ndarray
    z: np.ndarray
    low: np.ndarray

    def pick(self, chosen: np.ndarray) -> Samples:
        return Samples(self.x[chosen], self.y[chosen], self.z[chosen], self.low[chosen])


@dataclass(slots=True)
class Plane:
    """A flat piece of roof: z = a·x + b·y + c, in the same metres as its polygon."""

    polygon: shapely.Polygon
    samples: Samples
    a: float = 0.0
    b: float = 0.0
    c: float = 0.0

    def at(self, points: np.ndarray) -> np.ndarray:
        return points[:, 0] * self.a + points[:, 1] * self.b + self.c

    @property
    def is_flat(self) -> bool:
        return self.a == 0 and self.b == 0

    @property
    def slope(self) -> float:
        return math.hypot(self.a, self.b)

    @property
    def overshoot(self) -> float:
        """How much further it goes, at its corners, than anything measured on it: a long corner makes a false spire."""
        ends = self.at(np.asarray(self.polygon.exterior.coords))
        low, high = np.percentile(self.samples.z, (2, 98))
        return float(max(ends.max() - high, low - ends.min()))

    def flatten(self) -> None:
        """Makes it level, at the height most of its points have."""
        self.a, self.b, self.c = 0.0, 0.0, float(np.median(self.samples.z))

    @property
    def is_ground(self) -> bool:
        return len(self.samples.low) > 0 and float(self.samples.low.mean()) > 0.6

    @property
    def eaves(self) -> float:
        return float(self.at(np.asarray(self.polygon.exterior.coords)).min())


def sample(polygon: shapely.Polygon, survey: Survey) -> tuple[Samples, float]:
    """The heights inside a footprint (in its own coordinates) and which share of its cells has one."""
    window = survey.window(polygon.bounds)
    gx, gy = window.centres()
    inner = polygon.buffer(-0.3)
    inside = shapely.contains_xy(polygon if inner.is_empty else inner, gx, gy)
    total = int(inside.sum())
    roof, ground = window.roof[inside], window.ground[inside]
    x, y = gx[inside], gy[inside]
    low = np.isnan(roof) & np.isfinite(ground)
    z = np.where(low, ground, roof)
    seen = np.isfinite(z)
    if seen.sum() > MOST_SAMPLES:
        chosen = np.flatnonzero(seen)[:: math.ceil(seen.sum() / MOST_SAMPLES)]
        seen = np.zeros(len(z), dtype=bool)
        seen[chosen] = True
        return Samples(x[seen], y[seen], z[seen].astype(float), low[seen]), 1.0
    return Samples(x[seen], y[seen], z[seen].astype(float), low[seen]), float(seen.sum() / max(total, 1))


def _moments(s: Samples) -> np.ndarray:
    one = np.ones(len(s.x))
    return np.column_stack(
        [one, s.x, s.y, s.x * s.x, s.x * s.y, s.y * s.y, s.z, s.x * s.z, s.y * s.z, s.z * s.z]
    )  # fmt: skip


def _solve(sums: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The least-squares planes of some sums of moments, and the squared error each leaves."""
    n, x, y, xx, xy, yy, z, xz, yz, zz = np.moveaxis(sums, -1, 0)
    n = np.maximum(n, 1e-9)
    mx, my, mz = x / n, y / n, z / n
    # A little resistance to slopes: narrow strips would otherwise invent them.
    cxx, cyy, cxy = xx - n * mx * mx + 2.0, yy - n * my * my + 2.0, xy - n * mx * my
    cxz, cyz, czz = xz - n * mx * mz, yz - n * my * mz, zz - n * mz * mz
    det = cxx * cyy - cxy * cxy
    a = (cxz * cyy - cyz * cxy) / det
    b = (cyz * cxx - cxz * cxy) / det
    steep = np.hypot(a, b)
    shrink = np.minimum(1.0, STEEPEST / np.maximum(steep, 1e-9))
    a, b = a * shrink, b * shrink
    error = czz - 2 * (a * cxz + b * cyz) + a * a * cxx + b * b * cyy + 2 * a * b * cxy
    return np.stack([a, b, mz - a * mx - b * my], axis=-1), np.maximum(error, 0.0)


def main_directions(polygon: shapely.Polygon) -> list[float]:
    """The one or two directions (0 to 90°) most of the walls follow, in radians."""
    angles, lengths = [], []
    for ring in (polygon.exterior, *polygon.interiors):
        along = np.diff(np.asarray(ring.coords), axis=0)
        angles.append(np.degrees(np.arctan2(along[:, 1], along[:, 0])) % 90)
        lengths.append(np.hypot(*along.T))
    angle, length = np.concatenate(angles), np.concatenate(lengths)
    found: list[float] = []
    left = length.copy()
    for _ in range(2):
        gap = np.abs((angle[:, None] - angle[None, :] + 45) % 90 - 45)
        weight = np.where(gap < 7, left[None, :], 0).sum(axis=1)
        best = int(np.argmax(weight))
        if weight[best] < 0.2 * length.sum():
            break
        near = gap[best] < 7
        turn = (angle[near] - angle[best] + 45) % 90 - 45
        found.append(math.radians(float(angle[best] + np.average(turn, weights=np.maximum(left[near], 1e-9)))))
        left[near] = 0
    return found


def _best_cut(s: Samples, directions: list[float]) -> tuple[float, float, float]:
    """The line (angle of its normal and distance to the origin) that leaves the least error, and that error."""
    moments = _moments(s)
    total = moments.sum(axis=0)
    best = (math.inf, 0.0, 0.0)
    for turn in directions:
        for diagonal in (0, 1, 2, 3):
            angle = turn + diagonal * math.pi / 4
            along = s.x * math.cos(angle) + s.y * math.sin(angle)
            step = np.floor(along / 0.5).astype(int)
            first = step.min()
            count = step.max() - first + 1
            if count < 4:
                continue
            rows = np.zeros((count, moments.shape[1]))
            np.add.at(rows, step - first, moments)
            left = np.cumsum(rows, axis=0)[:-1]
            right = total - left
            _, one = _solve(left)
            _, two = _solve(right)
            # Diagonal cuts (hips and valleys) have to be clearly better.
            error = (one + two) * (1.12 if diagonal % 2 else 1.0)
            edge = (np.arange(count - 1) + first + 1) * 0.5
            wide = (edge - along.min() >= NARROWEST - 0.25) & (along.max() - edge >= NARROWEST - 0.25)
            enough = (left[:, 0] >= 6) & (right[:, 0] >= 6)
            error = np.where(wide & enough, error, np.inf)
            at = int(np.argmin(error))
            if error[at] < best[0]:
                best = (float(error[at]), angle, float(edge[at]))
    return best


def _cut(polygon: shapely.Polygon, angle: float, offset: float) -> list[shapely.Polygon]:
    """The pieces at both sides of a line."""
    x0, y0, x1, y1 = polygon.bounds
    reach = math.hypot(x1 - x0, y1 - y0) + 5
    nx, ny = math.cos(angle), math.sin(angle)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    away = offset - (cx * nx + cy * ny)
    px, py = cx + nx * away, cy + ny * away
    line = shapely.LineString([(px - ny * reach, py + nx * reach), (px + ny * reach, py - nx * reach)])
    return [piece for piece in ops.split(polygon, line).geoms if piece.area > 1e-3]


def _divide(polygon: shapely.Polygon, s: Samples, directions: list[float], depth: int) -> list[Plane]:
    whole = [Plane(polygon, s)]
    if depth >= DEEPEST or len(s.x) < 14 or polygon.area < 2 * SMALLEST:
        return whole
    _, error = _solve(_moments(s).sum(axis=0))
    if error < len(s.x) * GOOD_FIT**2:
        return whole
    after, angle, offset = _best_cut(s, directions)
    if error - after < max(0.12 * error, 2.0 + 0.01 * len(s.x)):
        return whole
    pieces = _cut(polygon, angle, offset)
    if len(pieces) < 2:
        return whole
    found = []
    for piece in pieces:
        inside = shapely.contains_xy(piece, s.x, s.y)
        found.extend(_divide(piece, s.pick(inside), directions, depth + 1))
    return found


def _join(planes: list[Plane]) -> list[Plane]:
    """Puts together again the neighbours that are one plane, and the scraps with whoever they touch most."""
    planes = list(planes)
    sums = [_moments(p.samples).sum(axis=0) for p in planes]
    errors = [float(_solve(m)[1]) for m in sums]
    links: dict[tuple[int, int], float] = {}

    def touch(i: int, j: int) -> float:
        if not planes[i].polygon.intersects(planes[j].polygon):
            return 0.0
        return planes[i].polygon.intersection(planes[j].polygon).length

    def cost(i: int, j: int) -> float:
        both = float(_solve(sums[i] + sums[j])[1]) - errors[i] - errors[j]
        count = sums[i][0] + sums[j][0]
        small = min(planes[i].polygon.area, planes[j].polygon.area)
        few = min(sums[i][0], sums[j][0]) < 5 or small < SMALLEST / 2
        return both / (1.5 + 0.02 * count) * (0.05 if few else 1.0)

    alive = set(range(len(planes)))
    for i in alive:
        for j in alive:
            if i < j and (shared := touch(i, j)) > 0.4:
                links[i, j] = shared
    while links:
        price, (i, j) = min((cost(*pair) / (1 + 0.02 * shared), pair) for pair, shared in links.items())
        if price > 1:
            break
        merged = shapely.union(planes[i].polygon, planes[j].polygon)
        if merged.geom_type != "Polygon":
            del links[i, j]
            continue
        one, two = planes[i].samples, planes[j].samples
        planes[i] = Plane(
            merged, Samples(*(np.concatenate([getattr(one, k), getattr(two, k)]) for k in ("x", "y", "z", "low")))
        )
        sums[i] = sums[i] + sums[j]
        errors[i] = float(_solve(sums[i])[1])
        alive.discard(j)
        links = {pair: shared for pair, shared in links.items() if j not in pair and i not in pair}
        for k in alive:
            if k != i and (shared := touch(i, k)) > 0.4:
                links[min(i, k), max(i, k)] = shared
    return [planes[i] for i in sorted(alive)]


def _settle(plane: Plane, directions: list[float]) -> None:
    """The final plane, without chimneys and aerials, falling square to the walls, or level if it hardly falls."""
    s = plane.samples
    keep = np.ones(len(s.x), dtype=bool)
    a = b = c = 0.0
    for _ in range(3):
        used = s.pick(keep)
        (a, b, c), error = _solve(_moments(used).sum(axis=0))
        gap = np.abs(s.z - (a * s.x + b * s.y + c))
        limit = max(0.3, 2.2 * math.sqrt(float(error) / max(len(used.x), 1)))
        again = gap <= limit
        if again.sum() < max(6, 0.5 * len(s.x)) or (again == keep).all():
            break
        keep = again
    used = s.pick(keep)
    slope = math.hypot(a, b)
    if slope < FLAT or len(used.x) < 10:
        plane.a, plane.b, plane.c = 0.0, 0.0, float(np.median(used.z))
        return
    fall = math.atan2(b, a)
    for turn in directions:
        off = (fall - turn + math.pi / 4) % (math.pi / 2) - math.pi / 4
        if abs(off) < math.radians(14):
            fall -= off
            slope *= math.cos(off)
            break
    plane.a, plane.b = slope * math.cos(fall), slope * math.sin(fall)
    plane.c = float(np.median(used.z - plane.a * used.x - plane.b * used.y))


def read(polygon: shapely.Polygon, samples: Samples) -> list[Plane]:
    """The planes of a roof. The polygon and the samples use the same coordinates, near the origin."""
    directions = main_directions(polygon) or [0.0]
    planes = _join(_divide(polygon, samples, directions, 0))
    for plane in planes:
        if len(plane.samples.x):
            _settle(plane, directions)
    return [plane for plane in planes if len(plane.samples.x)]


# --- From planes to something that can be drawn ------------------------------------------------------------


def groups(planes: list[Plane], step: float = 1.4, level: float = 0.35) -> list[list[Plane]]:
    """Neighbouring slopes whose eaves are about as high share their walls: they are one volume. So are the
    neighbouring terraces, if there is hardly a step between them."""
    owner = list(range(len(planes)))

    def root(i: int) -> int:
        while owner[i] != i:
            i = owner[i]
        return i

    eaves = [plane.eaves for plane in planes]
    for i in range(len(planes)):
        for j in range(i):
            if planes[i].is_flat != planes[j].is_flat:
                continue
            apart = abs(eaves[i] - eaves[j]) >= (level if planes[i].is_flat else step)
            if apart or planes[i].polygon.distance(planes[j].polygon) >= 0.01:
                continue
            if planes[i].polygon.intersection(planes[j].polygon).length > 0.5:
                owner[root(i)] = root(j)
    found: dict[int, list[Plane]] = {}
    for i, plane in enumerate(planes):
        found.setdefault(root(i), []).append(plane)
    return list(found.values())


def _triangles(polygon: shapely.Polygon) -> tuple[np.ndarray, np.ndarray]:
    rings = [np.asarray(ring.coords)[:-1] for ring in (polygon.exterior, *polygon.interiors)]
    points = np.concatenate(rings)
    ends = np.cumsum([len(ring) for ring in rings], dtype=np.uint32)
    return points, earcut.triangulate_float64(points, ends).reshape(-1, 3)


def solid(polygon: shapely.Polygon) -> shapely.Polygon:
    """A counter-clockwise footprint without the holes that are too small to be a courtyard: cuts leave slivers."""
    courtyards = [ring for ring in polygon.interiors if shapely.Polygon(ring).area >= COURTYARD]
    return orient(shapely.Polygon(polygon.exterior, courtyards))


def outline(planes: list[Plane]) -> shapely.Polygon:
    """The footprint of a volume, without the corners the cuts left in the middle of its walls."""
    whole = shapely.union_all([plane.polygon for plane in planes])
    for shape in (whole.simplify(0.03), whole, whole.buffer(0)):
        pieces = [piece for piece in shapely.get_parts(shape) if piece.geom_type == "Polygon"]
        if pieces and (biggest := max(pieces, key=lambda piece: piece.area)).is_valid:
            return solid(biggest)
    return shapely.Polygon()


def mesh(outline: shapely.Polygon, planes: list[Plane], eaves: float) -> roofs.Roof:
    """The roof of a volume over its outline: its planes and the vertical steps between them."""
    kept = sum(len(ring.coords) - 1 for ring in (outline.exterior, *outline.interiors))
    base = np.concatenate([np.asarray(ring.coords)[:-1] for ring in (outline.exterior, *outline.interiors)])
    points = [np.column_stack([base, np.zeros(kept)])]
    faces, count = [], kept
    for index, plane in enumerate(planes):
        polygon = orient(plane.polygon)
        flat, mesh_faces = _triangles(polygon)
        points.append(np.column_stack([flat, np.maximum(plane.at(flat) - eaves, 0.0)]))
        flip = roofs._areas(flat, mesh_faces) < 0
        mesh_faces[flip] = mesh_faces[flip][:, ::-1]
        faces.append(mesh_faces + count)
        count += len(flat)
        others = [other for at, other in enumerate(planes) if at != index]
        for ring in (polygon.exterior, *polygon.interiors):
            corners = np.asarray(ring.coords)
            for p, q in itertools.pairwise(corners):
                sides = _step(plane, others, p, q, eaves)
                if sides is None:
                    continue
                low_p, low_q, high_p, high_q = sides
                points.append(np.array([[*p, low_p], [*q, low_q], [*q, high_q], [*p, high_p]]))
                faces.append(np.array([[0, 1, 2], [0, 2, 3]]) + count)
                count += 4
    return roofs.Roof(np.vstack(points), np.vstack(faces))


def _step(
    plane: Plane, others: list[Plane], p: np.ndarray, q: np.ndarray, eaves: float
) -> tuple[float, float, float, float] | None:
    """How low and how high the vertical face on an edge of a plane goes, at both ends; None if there is none."""
    ends = np.array([p, q])
    high = np.maximum(plane.at(ends) - eaves, 0.0)
    low = np.zeros(2)
    middle = shapely.Point((p + q) / 2)
    for other in others:
        if other.polygon.distance(middle) < 0.02:
            low = np.maximum(other.at(ends) - eaves, 0.0)
            break
    if (high - low).max() < 0.03:
        return None
    low = np.minimum(low, high)
    return float(low[0]), float(low[1]), float(high[0]), float(high[1])
