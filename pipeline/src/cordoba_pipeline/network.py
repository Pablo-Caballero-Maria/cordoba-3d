"""The graph traffic and pedestrians move along."""

from __future__ import annotations

import itertools
from collections import Counter
from dataclasses import dataclass

import numpy as np

from .config import CITY
from .ground import Street, Way

DRIVABLE = (Way.PRIMARY, Way.SECONDARY, Way.TERTIARY, Way.RESIDENTIAL, Way.LIVING, Way.MOTORWAY)
# Every street but the motorways: many have no pavement of their own in OSM, and the browser avoids the big ones.
WALKABLE = tuple(way for way in Way if way not in (Way.MOTORWAY, Way.RAIL))


@dataclass(slots=True)
class Edge:
    start: int
    end: int
    way: int
    width: float
    oneway: bool
    bridge: bool
    points: np.ndarray


@dataclass(slots=True)
class Network:
    nodes: list[tuple[float, float]]
    edges: list[Edge]


def _key(point: np.ndarray) -> tuple[float, float]:
    return float(point[0]), float(point[1])


def build(streets: list[Street], ways: tuple[Way, ...], on_foot: bool = False) -> Network:
    """Cuts the streets where they meet. OSM shares the very same point between streets that touch.

    Nobody on foot minds which way the cars go.
    """
    lines = []
    for street in streets:
        if street.way in ways and not street.tunnel:
            points = np.asarray(street.line.coords)
            if CITY.grow(400).contains(*points.mean(axis=0)):
                lines.append((street, points[::-1] if street.oneway == -1 else points))
    uses: Counter[tuple[float, float]] = Counter()
    for _, points in lines:
        uses.update(map(_key, points))
        uses.update([_key(points[0]), _key(points[-1])])
    index: dict[tuple[float, float], int] = {}
    edges = []
    for street, points in lines:
        cuts = [i for i, point in enumerate(points) if uses[_key(point)] > 1]
        for a, b in itertools.pairwise(cuts):
            start = index.setdefault(_key(points[a]), len(index))
            end = index.setdefault(_key(points[b]), len(index))
            if start != end:
                edges.append(
                    Edge(
                        start,
                        end,
                        street.way,
                        street.width,
                        street.oneway != 0 and not on_foot,
                        street.bridge,
                        points[a : b + 1],
                    )
                )
    return Network(list(index), edges)
