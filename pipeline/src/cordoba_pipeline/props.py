"""Street furniture: what is mapped (benches, signals, containers…) and what every street has (lamps, cars)."""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from enum import IntEnum

import numpy as np
import shapely

from . import sunlight
from .buildings import OLD_TOWN
from .config import RAW, tile_of
from .facades import to_lab
from .ground import Area, Street, Surface, Way
from .osm import Osm
from .overhead import Car


class Kind(IntEnum):
    """What a prop is (src/lib/world/styles.ts mirrors these numbers)."""

    LAMP = 0
    LANTERN = 1
    BENCH = 2
    SIGNAL = 3
    BIN = 4
    CONTAINER = 5
    BUS_STOP = 6
    FOUNTAIN = 7
    BOLLARD = 8
    BIKE_RACK = 9
    CAR = 10
    CROSSING = 11
    DRINKING_WATER = 12
    TABLE = 13
    PARASOL = 14


@dataclass(slots=True)
class Prop:
    kind: int
    x: float
    y: float
    angle: float
    variant: int = 0


_NODES = {
    ("highway", "street_lamp"): Kind.LAMP,
    ("amenity", "bench"): Kind.BENCH,
    ("highway", "traffic_signals"): Kind.SIGNAL,
    ("amenity", "waste_basket"): Kind.BIN,
    ("amenity", "fountain"): Kind.FOUNTAIN,
    ("amenity", "drinking_water"): Kind.DRINKING_WATER,
    ("barrier", "bollard"): Kind.BOLLARD,
    ("amenity", "bicycle_parking"): Kind.BIKE_RACK,
}
_WASTE = {"ENVASES": 1, "PAPEL": 2, "VIDRIO": 3, "ORGANICA": 4, "ORGÁNICA": 4}


# Where nobody parks.
_WALKED = (
    Surface.PLAZA,
    Surface.SETTS,
    Surface.PEBBLES,
    Surface.PLAYGROUND,
    Surface.COURT,
    Surface.POOL,
    Surface.WATER,
)

# The colours of the cars, in the order of PAINTS in src/engine/actors/vehicles.ts.
PAINTS = np.array([
    (242, 241, 237), (242, 241, 237), (201, 204, 206), (139, 144, 149), (60, 64, 70), (23, 25, 28), (163, 39, 31),
    (36, 64, 110), (91, 107, 82), (199, 180, 140),
])  # fmt: skip


# How the cars without a colour of their own share the paints from white to black. The photograph tells which are
# lighter, but the sun, the shade and the glass of the roofs all make them look grey.
_GREYS = ((0, 0.36), (2, 0.6), (3, 0.78), (4, 0.92), (5, 1.0))
_COLOURED = 6


def paints(colours: np.ndarray) -> np.ndarray:
    """The paint of each car (its place in PAINTS) from the colour of its roof in the photograph."""
    if not len(colours):
        return np.zeros(0, dtype=int)
    seen = to_lab(sunlight.clear(np.asarray(colours, dtype=np.uint8)).astype(float))
    # A grey car is a bit blue in the dark and not in the light: what most of those as light as it have is no colour.
    order = np.argsort(seen[:, 0], kind="stable")
    bands = np.array_split(order, min(max(len(order) // 8, 1), 24))
    middle = [np.median(seen[band], axis=0) for band in bands]
    level, *casts = np.array(middle).T
    hue = seen[:, 1:] - np.column_stack([np.interp(seen[:, 0], level, cast) for cast in casts])
    known = to_lab(PAINTS[_COLOURED:].astype(float))[:, 1:]
    # The direction of the colour counts, not how strong it is.
    towards = hue @ (known / np.linalg.norm(known, axis=1, keepdims=True)).T
    found = _COLOURED + np.argmax(towards, axis=1)
    grey = np.linalg.norm(hue, axis=1) < 11
    dark = -seen[grey, 0]
    order = np.searchsorted(np.sort(dark), dark) / max(int(grey.sum()), 1)
    steps = np.array([upto for _, upto in _GREYS])
    found[grey] = np.array([paint for paint, _ in _GREYS])[np.searchsorted(steps, order, side="right")]
    return found


def _look(paint: int, body: int) -> int:
    """The variant of a parked car: its colour, and whether it is small, tall or a van."""
    return paint + body * len(PAINTS)


def _angle(dx: float, dy: float) -> float:
    """The heading of a direction in the game: 0 looks south (+z) and it grows counter-clockwise."""
    return math.atan2(dx, -dy)


class Axes:
    """Finds the street next to a point and how it runs."""

    def __init__(self, streets: list[Street]) -> None:
        self.streets = [s for s in streets if s.way <= Way.SERVICE and not s.tunnel]
        self.tree = shapely.STRtree([s.line for s in self.streets])

    def near(self, x: float, y: float, within: float = 25) -> tuple[Street, float, float, shapely.Point] | None:
        point = shapely.Point(x, y)
        hits = self.tree.query_nearest(point, max_distance=within)
        if not len(hits):
            return None
        street = self.streets[int(hits[0])]
        along = street.line.project(point)
        a, b = street.line.interpolate(max(along - 1, 0)), street.line.interpolate(along + 1)
        length = math.hypot(b.x - a.x, b.y - a.y) or 1.0
        return street, (b.x - a.x) / length, (b.y - a.y) / length, street.line.interpolate(along)


def mapped(osm: Osm, axes: Axes) -> list[Prop]:
    found = []
    for node in osm.nodes:
        x, y = node.shape.x, node.shape.y
        if node.tags.get("highway") == "crossing":
            street = axes.near(x, y, 3)
            if street and node.tags.get("crossing") != "unmarked" and street[0].way != Way.MOTORWAY:
                found.append(Prop(Kind.CROSSING, x, y, _angle(street[1], street[2]), round(street[0].width * 10)))
            continue
        kind = next((k for (key, value), k in _NODES.items() if node.tags.get(key) == value), None)
        if kind is None:
            continue
        street = axes.near(x, y)
        angle = 0.0
        if street:
            _, dx, dy, foot = street
            angle = _angle(foot.x - x, foot.y - y) if kind != Kind.SIGNAL else _angle(dx, dy)
            if kind == Kind.SIGNAL:
                side = street[0].width / 2 + 0.7
                x, y = x + dy * side, y - dx * side
        found.append(Prop(kind, x, y, angle))
    return found


def containers(axes: Axes) -> list[Prop]:
    """The city council's inventory of waste containers and litter bins."""
    path = next(RAW.glob("ckan/contenedores-papeleras__*.geojson"), None)
    if path is None:
        return []
    found = []
    for feature in json.loads(path.read_text())["features"]:
        info = feature["properties"]
        x, y = info.get("x"), info.get("Y")
        if not isinstance(x, int | float) or not isinstance(y, int | float):
            continue
        street = axes.near(x, y)
        angle = _angle(street[3].x - x, street[3].y - y) if street else 0.0
        big = float(info.get("VOLUMEN_L") or 0) > 300
        found.append(Prop(Kind.CONTAINER if big else Kind.BIN, x, y, angle, _WASTE.get(info.get("RESIDUO", ""), 0)))
    return found


def lamps(streets: list[Street], solid: shapely.STRtree) -> list[Prop]:
    """Street lamps every 28 m, on alternate sides: their real position is not published."""
    found = []
    for street in streets:
        if street.tunnel or street.bridge or street.way in (Way.PATH, Way.RAIL, Way.STEPS, Way.CYCLEWAY, Way.SERVICE):
            continue
        if street.way == Way.FOOTWAY and street.line.length < 60:
            continue
        old = bool(OLD_TOWN.contains(street.line.centroid))
        gap = 22.0 if old else 28.0
        for step, along in enumerate(np.arange(gap / 2, street.line.length, gap)):
            a, b = street.line.interpolate(along), street.line.interpolate(along + 0.5)
            length = math.hypot(b.x - a.x, b.y - a.y)
            if length < 0.1:
                continue
            dx, dy = (b.x - a.x) / length, (b.y - a.y) / length
            side = (street.width / 2 + (0.35 if old else 0.9)) * (1 if step % 2 else -1)
            x, y = a.x - dy * side, a.y + dx * side
            found.append(Prop(Kind.LANTERN if old else Kind.LAMP, x, y, _angle(a.x - x, a.y - y)))
    return _outside(_beside(found, solid, 90), solid)


def photographed(cars: list[Car], axes: Axes, solid: shapely.STRtree, squares: shapely.Geometry) -> list[Prop]:
    """The cars that were parked when the aerial photograph was taken, where they were and of their colour.

    Those on `squares`, where people walk, were unloading or were not cars.
    """
    # Motorbikes have no shape of their own.
    cars = [car for car in cars if car.long >= 3 and not shapely.intersects_xy(squares, car.x, car.y)]
    found = []
    for car, paint in zip(cars, paints(np.array([car.colour for car in cars])), strict=True):
        dx, dy = math.cos(car.angle), math.sin(car.angle)
        near = axes.near(car.x, car.y, 14)
        if near:
            street, ux, uy, foot = near
            offset = ux * (car.y - foot.y) - uy * (car.x - foot.x)
            along = dx * ux + dy * uy
            # Whoever was in the middle of the road was on their way.
            if abs(along) > 0.85 and street.width > 5 and abs(offset) < street.width * 0.27:
                continue
            # They look where the traffic of their side goes.
            if along * (1 if offset < 0 else -1) < 0:
                dx, dy = -dx, -dy
        body = 2 if car.long > 5.3 else 1 if car.long > 4.7 else 0
        found.append(Prop(Kind.CAR, car.x, car.y, _angle(dx, dy), _look(int(paint), body)))
    return _outside(found, solid)


def _any_car(rng: np.random.Generator) -> int:
    """Mostly small cars, some tall ones and a few vans."""
    return _look(int(rng.integers(len(PAINTS))), int(rng.choice(3, p=(0.58, 0.32, 0.1))))


def parked(streets: list[Street], areas: list[Area], solid: shapely.STRtree) -> list[Prop]:
    """Parked cars along the kerbs and in the car parks, for where nobody has looked for the real ones."""
    rng = np.random.default_rng(3)
    found = []
    for street in streets:
        if street.way not in (Way.TERTIARY, Way.RESIDENTIAL) or street.tunnel or street.bridge:
            continue
        if OLD_TOWN.contains(street.line.centroid) or street.width < 4.5 or street.line.length < 25:
            continue
        for side in (-1, 1):
            for along in np.arange(9.0, street.line.length - 9.0, 5.6):
                if rng.random() > 0.55:
                    continue
                a, b = street.line.interpolate(along), street.line.interpolate(along + 0.5)
                length = math.hypot(b.x - a.x, b.y - a.y) or 1.0
                dx, dy = (b.x - a.x) / length, (b.y - a.y) / length
                offset = (street.width / 2 - 0.15) * side
                heading = _angle(dx * -side, dy * -side)
                found.append(Prop(Kind.CAR, a.x - dy * offset, a.y + dx * offset, heading, _any_car(rng)))
    # Nobody parks along a country road.
    found = _beside(found, solid, 28)
    for area in areas:
        if area.surface == Surface.PARKING and area.polygon.area > 120:
            found.extend(_rows(area.polygon, rng))
    return _outside(found, solid)


def _rows(polygon: shapely.Polygon, rng: np.random.Generator) -> list[Prop]:
    corners = np.asarray(shapely.minimum_rotated_rectangle(polygon).exterior.coords)
    sides = np.diff(corners[:3], axis=0)
    lengths = np.hypot(*sides.T)
    long, short = int(np.argmax(lengths)), int(np.argmin(lengths))
    u, v = sides[long] / lengths[long], sides[short] / lengths[short]
    inner = polygon.buffer(-1.6)
    shapely.prepare(inner)
    found = []
    row = 2.6
    facing = 1
    while row < lengths[short] - 1:
        for along in np.arange(2.0, lengths[long] - 1.5, 2.6):
            x, y = corners[0] + u * along + v * row
            if rng.random() < 0.6 and shapely.contains_xy(inner, x, y):
                found.append(Prop(Kind.CAR, x, y, _angle(*(v * facing)), _any_car(rng)))
        row += 5.2 if facing == 1 else 10.8
        facing = -facing
    return found


def terraces(things: np.ndarray, streets: list[Street], areas: list[Area], solid: shapely.STRtree) -> list[Prop]:
    """The tables and parasols of the bars, where the LiDAR saw something of their size in a square."""
    paved = (Surface.PLAZA, Surface.SETTS, Surface.PEBBLES)
    squares = [area.polygon for area in areas if area.surface in paved]
    walks = [street.line.buffer(street.width / 2) for street in streets if street.way == Way.PEDESTRIAN]
    if not len(things) or not squares + walks:
        return []
    low = things[(things[:, 2] > 0.9) & (things[:, 2] < 3.6) & (things[:, 3] < 6)]
    inside = np.unique(shapely.STRtree([*squares, *walks]).query(shapely.points(low[:, :2]), predicate="within")[0])
    rng = np.random.default_rng(17)
    found = [
        Prop(Kind.PARASOL if tall > 1.8 else Kind.TABLE, x, y, rng.uniform(0, math.pi), int(rng.integers(256)))
        for x, y, tall, _ in low[inside]
    ]
    return _outside(found, solid)


def _beside(props: list[Prop], solid: shapely.STRtree, reach: float) -> list[Prop]:
    """Keeps the props that have a building within reach, in metres."""
    if not props:
        return []
    points = shapely.points([p.x for p in props], [p.y for p in props])
    near = set(solid.query(points, predicate="dwithin", distance=reach)[0].tolist())
    return [prop for i, prop in enumerate(props) if i in near]


def _outside(props: list[Prop], solid: shapely.STRtree) -> list[Prop]:
    """Drops the props that fall inside a building."""
    if not props:
        return []
    points = shapely.points([p.x for p in props], [p.y for p in props])
    inside = set(solid.query(points, predicate="within")[0].tolist())
    return [prop for i, prop in enumerate(props) if i not in inside]


def every(
    osm: Osm,
    streets: list[Street],
    areas: list[Area],
    footprints: list[shapely.Polygon],
    things: np.ndarray,
    cars: dict[tuple[int, int], list[Car]] | None = None,
) -> list[Prop]:
    """`things` is what stands in the streets and is not a plant: x, y, height and width. `cars` are those of the aerial
    photograph, by tile."""
    axes, solid, cars = Axes(streets), shapely.STRtree(footprints), cars or {}
    squares = shapely.union_all([a.polygon.buffer(-1) for a in areas if a.surface in _WALKED])
    shapely.prepare(squares)
    invented = [car for car in parked(streets, areas, solid) if tile_of(car.x, car.y) not in cars]
    return [
        *mapped(osm, axes),
        *containers(axes),
        *lamps(streets, solid),
        *photographed([car for tile in cars.values() for car in tile], axes, solid, squares),
        *invented,
        *terraces(things, streets, areas, solid),
    ]
