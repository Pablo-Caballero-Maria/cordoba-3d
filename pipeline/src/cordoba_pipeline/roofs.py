"""Pitched roofs over any footprint, with the straight skeleton.

The walls' edges move inwards at the same speed; the lines their corners draw are the ridges, hips and
valleys of a roof whose planes all have the same slope. Edges shared with a neighbour of the same height
(party walls) don't move: there the roof ends in a gable, as terraced houses do.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import mapbox_earcut as earcut
import numpy as np
import shapely

EPS = 1e-7


@dataclass(slots=True)
class Roof:
    """A mesh: points (x, y, metres above the eaves) and triangles. The first points are the footprint's."""

    points: np.ndarray
    triangles: np.ndarray

    @property
    def rise(self) -> float:
        return float(self.points[:, 2].max())


class RoofError(Exception):
    """The footprint has no clean skeleton; it gets a flat roof instead."""


@dataclass(slots=True)
class _Edge:
    nx: float
    ny: float
    offset: float
    speed: float


class _Corner:
    """A moving corner between two edges: where it was born and how it moves."""

    __slots__ = ("following", "left", "node", "previous", "right", "t", "vx", "vy", "x", "y")

    def __init__(self, x: float, y: float, t: float, left: int, right: int, node: int) -> None:
        self.x, self.y, self.t = x, y, t
        self.left, self.right, self.node = left, right, node
        self.vx = self.vy = 0.0
        self.previous: _Corner = self
        self.following: _Corner = self

    def at(self, t: float) -> tuple[float, float]:
        return self.x + self.vx * (t - self.t), self.y + self.vy * (t - self.t)


class _Skeleton:
    def __init__(self, rings: list[np.ndarray], still: list[np.ndarray], limit: float) -> None:
        self.edges: list[_Edge] = []
        self.nodes: list[tuple[float, float, float]] = []
        self.arcs: list[list[tuple[int, int]]] = []
        self.corners: set[_Corner] = set()
        self.tops: list[list[int]] = []
        self.limit = limit
        self.now = 0.0
        for ring, fixed in zip(rings, still, strict=True):
            self._add_ring(ring, fixed)

    def _add_ring(self, ring: np.ndarray, fixed: np.ndarray) -> None:
        count, first = len(ring), len(self.edges)
        for i in range(count):
            (ax, ay), (bx, by) = ring[i], ring[(i + 1) % count]
            length = math.hypot(bx - ax, by - ay)
            if length < 1e-3:
                raise RoofError("repeated point")
            nx, ny = -(by - ay) / length, (bx - ax) / length
            self.edges.append(_Edge(nx, ny, nx * ax + ny * ay, 0.0 if fixed[i] else 1.0))
            self.nodes.append((float(ax), float(ay), 0.0))
            self.arcs.append([])
        loop = []
        for i in range(count):
            corner = _Corner(*map(float, ring[i]), 0.0, first + (i - 1) % count, first + i, first + i)
            loop.append(corner)
        for i, corner in enumerate(loop):
            corner.previous, corner.following = loop[i - 1], loop[(i + 1) % count]
            self._aim(corner)
        self.corners.update(loop)

    def _aim(self, corner: _Corner) -> None:
        """The velocity that keeps a corner on both of its moving edges."""
        a, b = self.edges[corner.left], self.edges[corner.right]
        cross = a.nx * b.ny - a.ny * b.nx
        if abs(cross) < 1e-6:
            if a.nx * b.nx + a.ny * b.ny > 0 and a.speed == b.speed:
                corner.vx, corner.vy = a.nx * a.speed, a.ny * a.speed
                return
            cross = math.copysign(1e-6, cross or 1.0)
        corner.vx = (a.speed * b.ny - b.speed * a.ny) / cross
        corner.vy = (b.speed * a.nx - a.speed * b.nx) / cross

    def _node(self, x: float, y: float, t: float) -> int:
        self.nodes.append((x, y, t))
        return len(self.nodes) - 1

    def _trace(self, corner: _Corner, node: int) -> None:
        """Records the line a corner drew from its birth to a node, on both of its faces."""
        if corner.node != node:
            self.arcs[corner.left].append((corner.node, node))
            self.arcs[corner.right].append((corner.node, node))

    def _collapse_time(self, corner: _Corner) -> float:
        """When the edge that starts in a corner gets as short as a point."""
        edge, end = self.edges[corner.right], corner.following
        dx, dy = edge.ny, -edge.nx
        (ax, ay), (bx, by) = corner.at(self.now), end.at(self.now)
        gap = (bx - ax) * dx + (by - ay) * dy
        closing = (corner.vx - end.vx) * dx + (corner.vy - end.vy) * dy
        if gap <= EPS:
            return self.now if closing >= -EPS else math.inf
        return self.now + gap / closing if closing > 1e-9 else math.inf

    def _is_reflex(self, corner: _Corner) -> bool:
        a, b = self.edges[corner.left], self.edges[corner.right]
        return a.nx * b.ny - a.ny * b.nx < -1e-6

    def _split(self, corner: _Corner, start: _Corner, best: float) -> float:
        """When a reflex corner hits the edge that starts in another corner, if it is before `best`."""
        edge = self.edges[start.right]
        if start.right in (corner.left, corner.right):
            return math.inf
        x, y = corner.at(self.now)
        distance = edge.nx * x + edge.ny * y - edge.offset - edge.speed * self.now
        approach = edge.speed - (corner.vx * edge.nx + corner.vy * edge.ny)
        if distance < -EPS or approach < 1e-9:
            return math.inf
        t = self.now + max(distance, 0.0) / approach
        if t >= best:
            return math.inf
        px, py = corner.at(t)
        dx, dy = edge.ny, -edge.nx
        (ax, ay), (bx, by) = start.at(t), start.following.at(t)
        along = (px - ax) * dx + (py - ay) * dy
        length = (bx - ax) * dx + (by - ay) * dy
        return t if -1e-6 <= along <= length + 1e-6 else math.inf

    def run(self) -> None:
        for _ in range(12 * len(self.edges) + 20):
            if not self.corners:
                return
            best, action = self.limit, None
            for corner in self.corners:
                t = self._collapse_time(corner)
                if t < best - 1e-12:
                    best, action = t, (corner, None)
            for corner in self.corners:
                if self._is_reflex(corner):
                    for start in self.corners:
                        t = self._split(corner, start, best - 1e-9)
                        if t < best:
                            best, action = t, (corner, start)
            self.now = max(best, self.now)
            if action is None:
                self._cap()
                return
            corner, start = action
            if start is None:
                self._collapse(corner)
            else:
                self._divide(corner, start)
        raise RoofError("too many events")

    def _cap(self) -> None:
        """Closes what is left at the maximum height with a flat top."""
        while self.corners:
            first = next(iter(self.corners))
            loop, corner = [], first
            while True:
                node = self._node(*corner.at(self.now), self.now)
                self._trace(corner, node)
                loop.append((corner, node))
                self.corners.discard(corner)
                corner = corner.following
                if corner is first:
                    break
            for (one, a), (_, b) in zip(loop, loop[1:] + loop[:1], strict=True):
                self.arcs[one.right].append((a, b))
            self.tops.append([node for _, node in loop])

    def _collapse(self, start: _Corner) -> None:
        end = start.following
        (ax, ay), (bx, by) = start.at(self.now), end.at(self.now)
        node = self._node((ax + bx) / 2, (ay + by) / 2, self.now)
        self._trace(start, node)
        self._trace(end, node)
        self.corners.discard(start)
        self.corners.discard(end)
        if start.previous is end:
            return
        if start.previous is end.following:
            last = start.previous
            self._trace(last, node)
            self.corners.discard(last)
            return
        merged = _Corner(*self.nodes[node], start.left, end.right, node)
        self._link(start.previous, merged)
        self._link(merged, end.following)
        self._aim(merged)
        self.corners.add(merged)

    def _divide(self, corner: _Corner, start: _Corner) -> None:
        node = self._node(*corner.at(self.now), self.now)
        self._trace(corner, node)
        end = start.following
        self.corners.discard(corner)
        one = _Corner(*self.nodes[node], corner.left, start.right, node)
        two = _Corner(*self.nodes[node], start.right, corner.right, node)
        before, after = corner.previous, corner.following
        self._link(before, one)
        self._link(one, end)
        self._link(start, two)
        self._link(two, after)
        for piece in (one, two):
            if piece.previous is piece.following:
                other = piece.following
                self._trace(other, node)
                self.corners.discard(other)
            else:
                self._aim(piece)
                self.corners.add(piece)

    @staticmethod
    def _link(one: _Corner, two: _Corner) -> None:
        one.following, two.previous = two, one


def _merge_nodes(nodes: np.ndarray, kept: int, tolerance: float = 0.06) -> np.ndarray:
    """For every node, the first one that is in the same place (the footprint's are never merged)."""
    owner = np.arange(len(nodes))
    for i in range(kept, len(nodes)):
        gaps = np.abs(nodes[:i] - nodes[i]).max(axis=1)
        near = np.flatnonzero(gaps < tolerance)
        if len(near):
            owner[i] = owner[near[0]]
    return owner


def _walk(edges: list[tuple[int, int]], start: int, end: int) -> list[int]:
    """The chain of nodes from the end of a wall back to its start."""
    links: dict[int, list[int]] = {}
    for a, b in edges:
        if a != b:
            links.setdefault(a, []).append(b)
            links.setdefault(b, []).append(a)
    chain, previous, node = [end], -1, end
    while node != start:
        options = [n for n in links.get(node, []) if n != previous]
        if not options or len(chain) > len(edges) + 2:
            raise RoofError("open face")
        previous, node = node, options[0]
        links[previous].remove(node)
        chain.append(node)
    return chain


def _triangulate(flat: np.ndarray) -> np.ndarray:
    return earcut.triangulate_float64(flat, np.array([len(flat)], dtype=np.uint32)).reshape(-1, 3)


def build(
    polygon: shapely.Polygon, still: list[np.ndarray] | None = None, slope: float = 0.38, limit: float = 9.0
) -> Roof:
    """The roof of a footprint. `still` marks, ring by ring, the edges that end in a gable.

    The polygon must be oriented (outer ring counter-clockwise). `limit` is how far from the eaves the slope
    can go before the roof turns flat.
    """
    rings = [np.asarray(ring.coords)[:-1] for ring in (polygon.exterior, *polygon.interiors)]
    still = still or [np.zeros(len(ring), dtype=bool) for ring in rings]
    if all(fixed.all() for fixed in still):
        raise RoofError("nothing slopes")
    skeleton = _Skeleton(rings, still, limit)
    skeleton.run()
    nodes = np.array(skeleton.nodes)
    kept = len(skeleton.edges)
    owner = _merge_nodes(nodes, kept)

    triangles: list[np.ndarray] = []
    first = 0
    for ring in rings:
        for i in range(len(ring)):
            wall, end = first + i, first + (i + 1) % len(ring)
            arcs = [(int(owner[a]), int(owner[b])) for a, b in skeleton.arcs[wall]]
            face = [wall, *_walk(arcs, wall, end)[:-1]]
            if len(face) > 2:
                edge = skeleton.edges[wall]
                points = nodes[face]
                if edge.speed == 0:
                    along = points[:, 0] * edge.ny - points[:, 1] * edge.nx
                    flat = np.column_stack([along, points[:, 2]])
                else:
                    flat = points[:, :2]
                triangles.append(np.array(face)[_triangulate(flat)])
        first += len(ring)
    for top in skeleton.tops:
        loop = [int(owner[node]) for node in top]
        loop = [node for i, node in enumerate(loop) if node != loop[i - 1]]
        if len(loop) > 2:
            triangles.append(np.array(loop)[_triangulate(nodes[loop][:, :2])])
    if not triangles:
        raise RoofError("empty roof")
    mesh = np.concatenate(triangles)
    _check(polygon, nodes, mesh)

    used = np.unique(np.concatenate([np.arange(kept), mesh.ravel()]))
    renumber = np.zeros(len(nodes), dtype=int)
    renumber[used] = np.arange(len(used))
    points = nodes[used]
    points[:, 2] *= slope
    return Roof(points, _face_up(points, renumber[mesh]))


def _areas(points: np.ndarray, mesh: np.ndarray) -> np.ndarray:
    a, b, c = points[mesh[:, 0]], points[mesh[:, 1]], points[mesh[:, 2]]
    return ((b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])) / 2


def _check(polygon: shapely.Polygon, nodes: np.ndarray, mesh: np.ndarray) -> None:
    covered = np.abs(_areas(nodes, mesh)).sum()
    if abs(covered - polygon.area) > max(0.02 * polygon.area, 0.3):
        raise RoofError(f"covers {covered:.1f} of {polygon.area:.1f} m²")
    x0, y0, x1, y1 = polygon.bounds
    if nodes[:, 0].min() < x0 - 1 or nodes[:, 0].max() > x1 + 1:
        raise RoofError("out of bounds")
    if nodes[:, 1].min() < y0 - 1 or nodes[:, 1].max() > y1 + 1:
        raise RoofError("out of bounds")


def _face_up(points: np.ndarray, mesh: np.ndarray) -> np.ndarray:
    """Counter-clockwise triangles seen from above (gables keep their order: they are drawn on both sides)."""
    flip = _areas(points, mesh) < 0
    mesh[flip] = mesh[flip][:, ::-1]
    return mesh
