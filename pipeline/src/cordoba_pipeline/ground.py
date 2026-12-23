"""What is painted on the ground (parks, squares, streets) and what stands on it in lines (walls, hedges)."""

from __future__ import annotations

from dataclasses import dataclass
from enum import IntEnum

import numpy as np
import shapely

from .catastro import Cadastre
from .osm import OLD_TOWN, Feature, Osm, Tags, number, polygons


class Surface(IntEnum):
    """The material of an area (src/lib/world/styles.ts mirrors these numbers)."""

    GRASS = 0
    PARK = 1
    WOOD = 2
    DIRT = 3
    PLAZA = 4
    PARKING = 5
    PITCH = 6
    COURT = 7
    PLAYGROUND = 8
    POOL = 9
    WATER = 10
    FARM = 11
    FLOWERS = 12
    CONCRETE = 13
    WASTE = 14
    CEMETERY = 15
    BALLAST = 16
    # Squares that aren't paved with slabs.
    SETTS = 17
    PEBBLES = 18


class Way(IntEnum):
    """The kind of a street (src/lib/world/styles.ts mirrors these numbers)."""

    MOTORWAY = 0
    PRIMARY = 1
    SECONDARY = 2
    TERTIARY = 3
    RESIDENTIAL = 4
    LIVING = 5
    SERVICE = 6
    PEDESTRIAN = 7
    FOOTWAY = 8
    CYCLEWAY = 9
    STEPS = 10
    PATH = 11
    RAIL = 12


class Barrier(IntEnum):
    WALL = 0
    CITY_WALL = 1
    HEDGE = 2
    FENCE = 3
    RETAINING = 4


@dataclass(slots=True)
class Area:
    surface: int
    polygon: shapely.Polygon


class Paving(IntEnum):
    """What a street is covered with (src/lib/world/styles.ts mirrors these numbers)."""

    ASPHALT = 0
    SLABS = 1
    SETTS = 2
    # The river stones set on edge of the old town: "enchinado cordobés".
    PEBBLES = 3
    EARTH = 4


_PAVINGS = {
    "asphalt": Paving.ASPHALT, "concrete": Paving.ASPHALT, "paved": Paving.ASPHALT, "chipseal": Paving.ASPHALT,
    "paving_stones": Paving.SLABS, "concrete:plates": Paving.SLABS, "tiles": Paving.SLABS, "stone": Paving.SLABS,
    "sett": Paving.SETTS, "cobblestone": Paving.SETTS, "brick": Paving.SETTS, "bricks": Paving.SETTS,
    "unhewn_cobblestone": Paving.PEBBLES, "pebblestone": Paving.PEBBLES,
    "compacted": Paving.EARTH, "ground": Paving.EARTH, "dirt": Paving.EARTH, "unpaved": Paving.EARTH,
    "gravel": Paving.EARTH, "sand": Paving.EARTH, "fine_gravel": Paving.EARTH, "earth": Paving.EARTH,
}  # fmt: skip


def paving_of(tags: Tags, way: Way, old: bool) -> Paving:
    """What covers a street: what OpenStreetMap says or what is usual there."""
    if tags.get("surface") in _PAVINGS:
        return _PAVINGS[tags["surface"]]
    if way == Way.PATH:
        return Paving.EARTH
    if way in (Way.PEDESTRIAN, Way.FOOTWAY, Way.STEPS):
        return Paving.SLABS
    return Paving.SETTS if old and way in (Way.RESIDENTIAL, Way.LIVING, Way.SERVICE) else Paving.ASPHALT


@dataclass(slots=True)
class Street:
    way: int
    line: shapely.LineString
    width: float
    lanes: int
    oneway: int
    cobbled: bool
    bridge: bool
    tunnel: bool
    layer: int
    name: str
    tags: Tags
    paving: int = 0


@dataclass(slots=True)
class Fence:
    kind: int
    height: float
    line: shapely.LineString


_LANDUSE = {
    "grass": Surface.GRASS, "meadow": Surface.GRASS, "greenery": Surface.PARK, "village_green": Surface.GRASS,
    "recreation_ground": Surface.PARK, "forest": Surface.WOOD, "orchard": Surface.FARM, "farmland": Surface.FARM,
    "vineyard": Surface.FARM, "flowerbed": Surface.FLOWERS, "greenfield": Surface.WASTE,
    "brownfield": Surface.WASTE, "construction": Surface.WASTE, "cemetery": Surface.CEMETERY,
    "railway": Surface.BALLAST, "plant_nursery": Surface.FARM,
}  # fmt: skip
_LEISURE = {
    "park": Surface.PARK, "garden": Surface.PARK, "playground": Surface.PLAYGROUND,
    "swimming_pool": Surface.POOL, "dog_park": Surface.DIRT, "golf_course": Surface.GRASS,
    "track": Surface.COURT,
}  # fmt: skip
_NATURAL = {
    "wood": Surface.WOOD, "scrub": Surface.WOOD, "grassland": Surface.GRASS, "sand": Surface.DIRT,
    "bare_rock": Surface.DIRT, "shrubbery": Surface.PARK, "water": Surface.WATER,
}  # fmt: skip


def surface_of(tags: Tags) -> Surface | None:
    """The material of an OSM area, if it is one that is painted."""
    if tags.get("leisure") == "pitch":
        grass = tags.get("surface") in ("grass", "artificial_turf") or tags.get("sport") in (
            "soccer",
            "rugby",
        )
        return Surface.PITCH if grass else Surface.COURT
    if tags.get("natural") == "water" and tags.get("water") in ("river", "stream", "canal"):
        return None
    if tags.get("amenity") == "fountain":
        return Surface.WATER
    if tags.get("amenity") == "parking" and tags.get("parking") not in ("underground", "multi-storey"):
        return Surface.PARKING
    if tags.get("amenity") in ("school", "college"):
        return Surface.CONCRETE
    paved = tags.get("highway") in ("pedestrian", "footway", "living_street") or tags.get("place") == "square"
    if paved or tags.get("area:highway") in ("pedestrian", "footway"):
        return {Paving.SETTS: Surface.SETTS, Paving.PEBBLES: Surface.PEBBLES, Paving.EARTH: Surface.DIRT}.get(
            _PAVINGS.get(tags.get("surface", ""), Paving.SLABS), Surface.PLAZA
        )
    for key, table in (("leisure", _LEISURE), ("landuse", _LANDUSE), ("natural", _NATURAL)):
        if tags.get(key) in table:
            return table[tags[key]]
    return None


# Bigger or vaguer things go first, so that the details stay on top.
_ORDER = (
    Surface.FARM, Surface.WASTE, Surface.CONCRETE, Surface.WOOD, Surface.BALLAST, Surface.CEMETERY, Surface.GRASS,
    Surface.PARK, Surface.DIRT, Surface.PARKING, Surface.PLAZA, Surface.SETTS, Surface.PEBBLES,
    Surface.PLAYGROUND, Surface.COURT, Surface.PITCH,
    Surface.FLOWERS, Surface.WATER, Surface.POOL,
)  # fmt: skip


def areas(osm: Osm, cadastre: Cadastre) -> list[Area]:
    found = []
    for area in osm.areas:
        if "building" in area.tags or "building:part" in area.tags:
            continue
        surface = surface_of(area.tags)
        if surface is not None:
            found.extend(Area(surface, p.simplify(0.15)) for p in polygons(area.shape))
    pools = shapely.union_all([a.polygon for a in found if a.surface == Surface.POOL])
    shapely.prepare(pools)
    for kind, rings in cadastre.others:
        if kind == "openAirPool":
            for polygon in rings:
                shape = shapely.Polygon(polygon[0])
                if shape.is_valid and shape.area > 4 and not pools.intersects(shape):
                    found.append(Area(Surface.POOL, shape.simplify(0.1)))
    found = [a for a in found if a.polygon.geom_type == "Polygon" and not a.polygon.is_empty]
    return sorted(found, key=lambda a: (_ORDER.index(a.surface), -a.polygon.area))


_WAYS = {
    "motorway": (Way.MOTORWAY, 3.6, 2), "motorway_link": (Way.MOTORWAY, 4.2, 1),
    "trunk": (Way.MOTORWAY, 3.5, 2), "trunk_link": (Way.MOTORWAY, 4.2, 1),
    "primary": (Way.PRIMARY, 3.3, 2), "primary_link": (Way.PRIMARY, 4.0, 1),
    "secondary": (Way.SECONDARY, 3.3, 2), "secondary_link": (Way.SECONDARY, 4.0, 1),
    "tertiary": (Way.TERTIARY, 3.2, 2), "tertiary_link": (Way.TERTIARY, 4.0, 1),
    "residential": (Way.RESIDENTIAL, 3.0, 2), "unclassified": (Way.RESIDENTIAL, 3.0, 2),
    "living_street": (Way.LIVING, 3.0, 1), "service": (Way.SERVICE, 3.4, 1), "busway": (Way.SERVICE, 3.4, 1),
    "pedestrian": (Way.PEDESTRIAN, 3.2, 1), "footway": (Way.FOOTWAY, 2.2, 1), "cycleway": (Way.CYCLEWAY, 2.2, 1),
    "steps": (Way.STEPS, 2.4, 1), "path": (Way.PATH, 1.6, 1), "track": (Way.PATH, 2.8, 1),
    "bridleway": (Way.PATH, 1.6, 1),
}  # fmt: skip
_COBBLES = ("sett", "cobblestone", "unhewn_cobblestone", "paving_stones", "pebblestone")


def street_width(tags: Tags, way: Way, lane: float, lanes: int, oneway: int, old: bool) -> float:
    """The carriageway's width: what OSM says, or the lanes, plus the parked cars of the usual streets."""
    tagged = number(tags.get("width"))
    if tagged:
        return min(max(tagged, 1.2), 30.0)
    if old and way in (Way.RESIDENTIAL, Way.LIVING, Way.SERVICE):
        return 3.4
    width = lane * lanes
    if way in (Way.TERTIARY, Way.RESIDENTIAL) and "parking:both" not in tags:
        width += 2.0 if oneway else 0.8
    return width


def streets(osm: Osm) -> list[Street]:
    found = []
    for line in osm.lines:
        tags = line.tags
        tunnel = tags.get("tunnel", "no") not in ("no", "building_passage")
        layer = int(number(tags.get("layer")))
        bridge = tags.get("bridge", "no") != "no"
        if tags.get("railway") in ("rail", "light_rail"):
            found.append(Street(Way.RAIL, line.shape, 3.2, 1, 0, False, bridge, tunnel or layer < 0, layer, "", tags))
            continue
        if tags.get("highway") not in _WAYS or tags.get("area") == "yes" or tags.get("indoor") == "yes":
            continue
        way, lane, usual = _WAYS[tags["highway"]]
        old = bool(OLD_TOWN.contains(line.shape.centroid))
        oneway = {"yes": 1, "-1": -1, "1": 1}.get(tags.get("oneway", ""), 0)
        oneway = 1 if tags.get("junction") == "roundabout" or tags["highway"] in ("motorway", "trunk") else oneway
        lanes = int(number(tags.get("lanes"))) or (1 if oneway and way >= Way.PRIMARY and usual == 2 else usual)
        cobbled = tags.get("surface") in _COBBLES or (old and way in (Way.LIVING, Way.PEDESTRIAN, Way.RESIDENTIAL))
        width = street_width(tags, way, lane, lanes, oneway, old)
        found.append(
            Street(
                way,
                line.shape,
                width,
                lanes,
                oneway,
                cobbled,
                bridge,
                tunnel,
                layer,
                tags.get("name", ""),
                tags,
                paving_of(tags, way, old),
            )
        )
    return found


def fences(osm: Osm, gates: shapely.Geometry) -> list[Fence]:
    """Walls, hedges and railings, open where a gate made by hand stands."""
    table = {
        "wall": (Barrier.WALL, 2.1), "city_wall": (Barrier.CITY_WALL, 7.0), "hedge": (Barrier.HEDGE, 1.1),
        "fence": (Barrier.FENCE, 1.6), "retaining_wall": (Barrier.RETAINING, 1.2), "guard_rail": (Barrier.FENCE, 0.8),
    }  # fmt: skip
    found = []
    lines: list[Feature] = osm.lines
    for line in lines:
        tags = line.tags
        kind = "city_wall" if tags.get("historic") == "citywalls" else tags.get("barrier")
        if kind not in table or "highway" in tags:
            continue
        barrier, height = table[kind]
        height = min(number(tags.get("height")) or height, 14.0)
        for piece in shapely.get_parts(line.shape.simplify(0.1).difference(gates)):
            found.append(Fence(barrier, height, piece))
    return found


@dataclass(slots=True)
class Span:
    """One of the great bridges over the river: its deck as OSM outlines it."""

    kind: str
    name: str
    shape: shapely.Polygon


@dataclass(slots=True)
class Bridge:
    """Something in the air: the axis of a street, or the outline of a great bridge, with the deck's heights."""

    kind: str
    name: str
    way: int
    width: float
    axis: np.ndarray
    heights: np.ndarray
    outline: np.ndarray | None = None
    edge: np.ndarray | None = None


class _Slope:
    """The height of a great bridge's deck: from bank to bank, a little higher in the middle."""

    def __init__(self, span: Span, terrain) -> None:
        corners = np.asarray(shapely.minimum_rotated_rectangle(span.shape).exterior.coords)[:4]
        sides = np.diff(np.vstack([corners, corners[:1]]), axis=0)
        long = int(np.argmax(np.hypot(*sides.T)))
        self.length = float(np.hypot(*sides[long]))
        self.way = sides[long] / self.length
        self.width = span.shape.area / self.length
        self.start = corners.mean(axis=0) - self.way * self.length / 2
        self.first, self.last = (self._bank(terrain, t) for t in (0.0, self.length))

    def _bank(self, terrain, along: float) -> float:
        around = np.array([[dx, dy] for dx in (-5, 0, 5) for dy in (-5, 0, 5)]) + self.start + self.way * along
        return float(np.max(terrain.sample(around[:, 0], around[:, 1])))

    def __call__(self, points: np.ndarray) -> np.ndarray:
        share = np.clip((points - self.start) @ self.way / self.length, 0, 1)
        return self.first + (self.last - self.first) * share + np.sin(np.pi * share) * min(1.2, self.length * 0.01)


def bridges(all_streets: list[Street], terrain, river: shapely.Geometry, spans: list[Span]) -> list[Bridge]:
    """The bridges, joined end to end, with a deck that goes straight from bank to bank.

    The streets over a great bridge (kind "lane") lie on its deck; any other is a bridge by itself ("beam").
    """
    found, slopes = [], [_Slope(span, terrain) for span in spans]
    for span, slope in zip(spans, slopes, strict=True):
        axis = slope.start + np.linspace(0, slope.length, 25)[:, None] * slope.way
        outline = np.asarray(shapely.segmentize(span.shape.simplify(0.4), 10).exterior.coords)[:-1]
        found.append(Bridge(span.kind, span.name, 0, slope.width, axis, slope(axis), outline, slope(outline)))
    groups: dict[tuple, list[Street]] = {}
    for street in all_streets:
        if street.bridge and not street.tunnel:
            groups.setdefault((street.name, street.way, round(street.width, 1)), []).append(street)
    for (name, way, width), members in groups.items():
        merged = shapely.line_merge(shapely.union_all([m.line for m in members]))
        for line in shapely.get_parts(merged):
            if line.length < 6:
                continue
            axis = np.asarray(shapely.segmentize(line, 8).coords)
            under = next((i for i, s in enumerate(spans) if s.shape.buffer(6).contains(line.centroid)), None)
            if under is not None:
                found.append(Bridge("lane", spans[under].name, way, width, axis, slopes[under](axis)))
                continue
            along = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(axis, axis=0).T))])
            ends = terrain.sample(axis[[0, -1], 0], axis[[0, -1], 1])
            heights = ends[0] + (ends[1] - ends[0]) * along / along[-1]
            wet = line.intersects(river)
            heights += np.sin(np.pi * along / along[-1]) * min(1.2 if wet else 0.6, line.length * 0.01)
            found.append(Bridge("beam", name, way, width, axis, heights))
    return found
