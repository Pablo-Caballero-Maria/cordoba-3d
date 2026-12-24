"""What every wall is: a façade on a street, the back of a yard or a blank party wall. And what opens in it: the
portals, where the cadastre says they are, and the shops of OpenStreetMap, with their names."""

from __future__ import annotations

import multiprocessing
from collections.abc import Callable
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from enum import IntEnum

import numpy as np
import shapely

from .addresses import Portal, plain
from .buildings import City, Volume, tile_of
from .ground import Area, Street, Surface, Way
from .osm import Osm

SIGHT = 16.0
DOOR = 1.7


class Face(IntEnum):
    """What a wall looks at (src/lib/world/styles.ts mirrors these numbers)."""

    STREET = 0
    YARD = 1
    BLANK = 2


class Trade(IntEnum):
    """What a sign announces (src/lib/world/styles.ts mirrors these numbers)."""

    SHOP = 0
    FOOD = 1
    PHARMACY = 2
    BANK = 3
    HOTEL = 4
    OFFICE = 5


@dataclass(slots=True)
class Opening:
    """A portal or a sign on a wall: the ring and the corner where the wall starts, and how far along it is."""

    ring: int
    corner: int
    along: float
    number: int = 0
    text: str = ""
    trade: int = 0


@dataclass(slots=True)
class Edges:
    """The walls of some volumes, one after another."""

    volume: np.ndarray
    ring: np.ndarray
    corner: np.ndarray
    start: np.ndarray
    end: np.ndarray

    @property
    def middle(self) -> np.ndarray:
        return (self.start + self.end) / 2

    @property
    def length(self) -> np.ndarray:
        return np.hypot(*(self.end - self.start).T)

    @property
    def outward(self) -> np.ndarray:
        along = self.end - self.start
        return np.column_stack([along[:, 1], -along[:, 0]]) / np.maximum(self.length, 1e-6)[:, None]


def edges(volumes: list[Volume], which: list[int]) -> Edges:
    rows, starts, ends = [], [], []
    for index in which:
        polygon = volumes[index].polygon
        for ring, line in enumerate((polygon.exterior, *polygon.interiors)):
            points = np.asarray(line.coords)
            count = len(points) - 1
            rows.append(np.column_stack([np.full(count, index), np.full(count, ring), np.arange(count)]))
            starts.append(points[:-1])
            ends.append(points[1:])
    if not rows:
        none = np.zeros(0, dtype=int)
        return Edges(none, none, none, np.zeros((0, 2)), np.zeros((0, 2)))
    table = np.concatenate(rows)
    return Edges(table[:, 0], table[:, 1], table[:, 2], np.concatenate(starts), np.concatenate(ends))


def _nearest_hit(
    tree: shapely.STRtree,
    shapes: np.ndarray,
    rays: np.ndarray,
    eyes: np.ndarray,
    passes: Callable[[np.ndarray, np.ndarray], np.ndarray] | None = None,
) -> np.ndarray:
    """How far each ray goes until it touches one of the shapes. `passes` says which rays go under which shapes."""
    away = np.full(len(rays), np.inf)
    ray, shape = tree.query(rays, predicate="intersects")
    if passes is not None:
        stops = ~passes(ray, shape)
        ray, shape = ray[stops], shape[stops]
    if len(ray):
        touched = shapely.intersection(rays[ray], shapes[shape])
        np.minimum.at(away, ray, shapely.distance(eyes[ray], touched))
    return away


def classify(volumes: list[Volume], which: list[int], ways: list[shapely.LineString], squares: list) -> np.ndarray:
    """The kind of every wall of some volumes. `volumes` must include their neighbours."""
    walls = edges(volumes, which)
    if not len(walls.volume):
        return np.zeros(0, dtype=np.uint8)
    prints = np.array([v.polygon for v in volumes])
    owners = np.array([v.owner for v in volumes])
    tops = np.array([v.top for v in volumes])
    # A roof on posts in front of a house doesn't hide it.
    floating = np.array([v.floating or v.polygon.area < 1 for v in volumes])
    solid = shapely.STRtree(prints)
    middle, outward = walls.middle, walls.outward

    # Next to the building of somebody else: nobody may open a window there.
    party = np.zeros(len(middle), dtype=bool)
    probe, other = solid.query(shapely.points(middle + outward * 0.35), predicate="within")
    theirs = (owners[other] != owners[walls.volume[probe]]) & ~floating[other]
    base = np.array([v.base for v in volumes])
    party[probe[theirs & (tops[other] > base[walls.volume[probe]] + 1.5)]] = True

    eyes = shapely.points(middle + outward * 0.4)
    rays = shapely.linestrings(np.stack([middle + outward * 0.4, middle + outward * SIGHT], axis=1))

    def under(ray: np.ndarray, shape: np.ndarray) -> np.ndarray:
        # Under its own roof a wall is indoors, like those of the hall of the Mezquita.
        return floating[shape] & (owners[shape] != owners[walls.volume[ray]])

    wall = _nearest_hit(solid, prints, rays, eyes, under)
    lines = np.array(ways, dtype=object)
    street = _nearest_hit(shapely.STRtree(lines), lines, rays, eyes) if len(lines) else np.full(len(rays), np.inf)
    public = np.zeros(len(rays), dtype=bool)
    if squares:
        public[shapely.STRtree(squares).query(shapely.points(middle + outward * 2.5), predicate="within")[0]] = True

    faces = np.full(len(rays), Face.YARD, dtype=np.uint8)
    faces[(street < wall) | (public & (wall > 2.5)) | (np.isinf(wall) & (walls.ring == 0))] = Face.STREET
    faces[wall < 1.5] = Face.BLANK
    faces[party] = Face.BLANK
    return faces


_shared: dict = {}


def _job(tile: tuple[int, int]) -> tuple[list[int], np.ndarray]:
    s = _shared
    which = s["by_tile"][tile]
    outline = shapely.union_all([shapely.box(*s["volumes"][i].polygon.bounds) for i in which]).buffer(SIGHT + 2)
    near = [int(i) for i in s["tree"].query(outline)]
    mine = set(which)
    around = which + [i for i in near if i not in mine]
    return which, classify(
        [s["volumes"][i] for i in around],
        list(range(len(which))),
        [s["ways"][i] for i in s["way_tree"].query(outline)],
        [s["squares"][i] for i in s["square_tree"].query(outline)],
    )


def look_at_walls(volumes: list[Volume], streets: list[Street], areas: list[Area]) -> None:
    """Fills `faces` in every volume."""
    ways = [s.line for s in streets if s.way < Way.PATH and not s.tunnel]
    open_ground = (
        Surface.PLAZA, Surface.SETTS, Surface.PEBBLES, Surface.PARK, Surface.GRASS, Surface.PARKING,
        Surface.PLAYGROUND, Surface.CONCRETE,
    )  # fmt: skip
    squares = [a.polygon for a in areas if a.surface in open_ground and a.polygon.area > 150]
    by_tile: dict[tuple[int, int], list[int]] = {}
    for index, volume in enumerate(volumes):
        by_tile.setdefault(tile_of(volume.polygon.centroid.x, volume.polygon.centroid.y), []).append(index)
    _shared.update(
        volumes=volumes, by_tile=by_tile, ways=ways, squares=squares,
        tree=shapely.STRtree([v.polygon for v in volumes]),
        way_tree=shapely.STRtree(ways), square_tree=shapely.STRtree(squares),
    )  # fmt: skip
    with ProcessPoolExecutor(mp_context=multiprocessing.get_context("fork")) as pool:
        for which, faces in pool.map(_job, list(by_tile)):
            at = 0
            for index in which:
                polygon, found = volumes[index].polygon, []
                for ring in (polygon.exterior, *polygon.interiors):
                    count = len(ring.coords) - 1
                    found.append(faces[at : at + count])
                    at += count
                volumes[index].faces = found
    _shared.clear()


class Fronts:
    """The façades that touch the street, to hang things on them."""

    def __init__(self, city: City) -> None:
        self.city = city
        volumes = city.volumes
        low = [i for i, v in enumerate(volumes) if v.base < v.ground + 0.8 and not v.floating and v.faces]
        walls = edges(volumes, low)
        kinds = np.concatenate([line for i in low for line in volumes[i].faces]) if low else np.zeros(0)
        keep = (kinds == Face.STREET) & (walls.length > 1.6)
        self.walls = Edges(*(getattr(walls, name)[keep] for name in ("volume", "ring", "corner", "start", "end")))
        self.lines = shapely.linestrings(np.stack([self.walls.start, self.walls.end], axis=1))
        self.lengths, self.middles = self.walls.length, self.walls.middle
        self.tree = shapely.STRtree(self.lines)
        self.owner = np.array([volumes[i].owner for i in self.walls.volume], dtype=int)
        self.by_owner: dict[int, list[int]] = {}
        for wall, owner in enumerate(self.owner):
            self.by_owner.setdefault(int(owner), []).append(wall)

    def place(self, wall: int, point: shapely.Point, margin: float) -> Opening:
        length = float(self.lengths[wall])
        along = float(self.lines[wall].project(point))
        margin = min(margin, length / 2)
        return Opening(
            int(self.walls.ring[wall]), int(self.walls.corner[wall]), min(max(along, margin), length - margin)
        )

    def add_portals(self, portals: list[Portal], streets: list[Street]) -> int:
        """Puts every portal on its building, and a door on the buildings that have none."""
        by_ref = {owner.ref: i for i, owner in enumerate(self.city.owners) if owner.ref}
        named = [s for s in streets if s.name]
        tree = shapely.STRtree([s.line for s in named])
        served: set[int] = set()
        placed = 0
        # A street is called the same at all its portals: its name is looked up once.
        names: dict[str, str] = {}
        for portal in portals:
            point = shapely.Point(portal.x, portal.y)
            mine = self.by_owner.get(by_ref.get(portal.ref, -1), [])
            if mine:
                away = shapely.distance(self.lines[mine], point)
                wall, gap = mine[int(np.argmin(away))], float(away.min())
            else:
                near = self.tree.query_nearest(point, max_distance=3)
                wall, gap = (int(near[0]), 0.0) if len(near) else (-1, 99.0)
            if gap > 14:
                continue
            door = self.place(wall, point, DOOR / 2 + 0.2)
            door.number = min(portal.number, 65535)
            if portal.street not in names:
                around = {named[i].name for i in tree.query(shapely.box(*point.buffer(60).bounds))}
                names[portal.street] = official(portal.street, sorted(around))
            door.text = names[portal.street]
            if self._add_door(wall, door):
                placed += 1
            served.add(int(self.owner[wall]))
        for owner, mine in self.by_owner.items():
            if owner not in served:
                wall = max(mine, key=lambda i: self.lengths[i])
                middle = shapely.Point(self.middles[wall])
                self._add_door(wall, self.place(wall, middle, DOOR / 2 + 0.2))
        return placed

    def _add_door(self, wall: int, door: Opening) -> bool:
        doors = self.city.volumes[self.walls.volume[wall]].doors
        for other in doors:
            if (other.ring, other.corner) == (door.ring, door.corner) and abs(other.along - door.along) < 3:
                return False
        doors.append(door)
        return True

    def add_signs(self, osm: Osm) -> int:
        placed = 0
        for feature in [*osm.nodes, *osm.areas]:
            trade = trade_of(feature.tags)
            name = feature.tags.get("name", "").strip()
            if trade is None or not name:
                continue
            point = feature.shape if feature.shape.geom_type == "Point" else feature.shape.centroid
            near = self.tree.query_nearest(point, max_distance=16)
            if not len(near):
                continue
            wall = int(near[0])
            sign = self.place(wall, point, 1.6)
            sign.text, sign.trade = name[:40], int(trade)
            signs = self.city.volumes[self.walls.volume[wall]].signs
            if all((s.ring, s.corner) != (sign.ring, sign.corner) or abs(s.along - sign.along) > 3 for s in signs):
                signs.append(sign)
                placed += 1
        return placed


def official(name: str, around: list[str]) -> str:
    """The name of a street with its accents, if OpenStreetMap has it nearby; if not, the cadastre's."""
    words = plain(name)
    best, share = name, 0.49
    for other in around:
        theirs = plain(other)
        common = len(words & theirs) / max(len(words | theirs), 1)
        if common > share:
            best, share = other, common
    return best


_FOOD = ("restaurant", "pub", "cafe", "fast_food", "bar", "ice_cream", "food_court")
_CARE = ("clinic", "dentist", "doctors", "veterinary", "driving_school", "language_school", "post_office", "theatre")


def trade_of(tags) -> Trade | None:
    """The kind of business of a place, or nothing if it hangs no sign."""
    amenity = tags.get("amenity", "")
    if amenity == "pharmacy" or tags.get("healthcare") == "pharmacy":
        return Trade.PHARMACY
    if amenity in _FOOD:
        return Trade.FOOD
    if amenity in ("bank", "bureau_de_change"):
        return Trade.BANK
    if tags.get("tourism") in ("hotel", "hostel", "guest_house", "apartment"):
        return Trade.HOTEL
    if amenity in _CARE or "office" in tags or "healthcare" in tags:
        return Trade.OFFICE
    if tags.get("shop", "no") not in ("no", "vacant") or "craft" in tags:
        return Trade.SHOP
    return None
