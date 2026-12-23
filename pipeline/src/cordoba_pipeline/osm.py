"""Reads OpenStreetMap (an Andalusian extract) and keeps what the world shows, projected to metres."""

from __future__ import annotations

import pickle
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import osmium
import osmium.filter
import osmium.osm
import pyproj
import shapely

from .config import CRS, DETAIL, RAW, WORK

LAT_LON = pyproj.Transformer.from_crs(4326, CRS, always_xy=True)
CLIP = osmium.osm.Box(-4.90, 37.83, -4.69, 37.95)

Tags = dict[str, str]

_AREA_KEYS = ("building", "building:part", "landuse", "leisure", "natural", "water", "waterway", "amenity")
_AREA_KEYS += ("highway", "place", "historic", "tourism", "man_made", "area:highway", "public_transport")
_LINE_KEYS = ("highway", "railway", "barrier", "waterway", "natural", "historic", "man_made")
_NODE_KEYS = (
    "highway",
    "amenity",
    "natural",
    "historic",
    "tourism",
    "shop",
    "barrier",
    "man_made",
    "leisure",
)


@dataclass(slots=True)
class Feature:
    """An OSM object: its tags and its geometry in EPSG:25830."""

    id: int
    tags: Tags
    shape: shapely.Geometry


@dataclass(slots=True)
class Osm:
    areas: list[Feature] = field(default_factory=list)
    lines: list[Feature] = field(default_factory=list)
    nodes: list[Feature] = field(default_factory=list)


def clip(source: Path, target: Path) -> None:
    """Cuts the city out of the regional extract (once: it takes a minute)."""
    with osmium.BackReferenceWriter(str(target), ref_src=str(source), overwrite=True, relation_depth=1) as out:
        nodes: set[int] = set()
        for node in osmium.FileProcessor(str(source), osmium.osm.NODE):
            if isinstance(node, osmium.osm.Node) and CLIP.contains(node.location):
                nodes.add(node.id)
                if len(node.tags):
                    out.add(node)
        ways: set[int] = set()
        for way in osmium.FileProcessor(str(source), osmium.osm.WAY):
            if isinstance(way, osmium.osm.Way) and any(ref.ref in nodes for ref in way.nodes):
                out.add(way)
                ways.add(way.id)
        for relation in osmium.FileProcessor(str(source), osmium.osm.RELATION):
            if not isinstance(relation, osmium.osm.Relation):
                continue
            if relation.tags.get("type") in ("multipolygon", "building") and any(
                member.type == "w" and member.ref in ways for member in relation.members
            ):
                out.add(relation)


def _project(points: list[tuple[float, float]]) -> np.ndarray:
    lon, lat = np.array(points).T
    return np.column_stack(LAT_LON.transform(lon, lat))


def _area_shape(area: osmium.osm.Area) -> shapely.Geometry | None:
    polygons = []
    for outer in area.outer_rings():
        shell = _project([(n.lon, n.lat) for n in outer])
        holes = [_project([(n.lon, n.lat) for n in inner]) for inner in area.inner_rings(outer)]
        polygons.append(shapely.Polygon(shell, holes))
    shape = shapely.make_valid(shapely.MultiPolygon(polygons) if len(polygons) > 1 else polygons[0])
    return shape if not shape.is_empty else None


def _has(tags: Tags, keys: tuple[str, ...]) -> bool:
    return any(key in tags for key in keys)


def read(path: Path) -> Osm:
    found = Osm()
    detail = shapely.box(*DETAIL)
    wanted = osmium.filter.KeyFilter(*{*_AREA_KEYS, *_LINE_KEYS, *_NODE_KEYS})
    for thing in osmium.FileProcessor(str(path)).with_areas().with_filter(wanted):
        tags = dict(thing.tags)
        if isinstance(thing, osmium.osm.Node):
            if _has(tags, _NODE_KEYS):
                x, y = LAT_LON.transform(thing.lon, thing.lat)
                if DETAIL.contains(x, y):
                    found.nodes.append(Feature(thing.id, tags, shapely.Point(x, y)))
        elif isinstance(thing, osmium.osm.Way) and _has(tags, _LINE_KEYS):
            points = [(n.lon, n.lat) for n in thing.nodes if n.location.valid()]
            if len(points) > 1:
                line = shapely.LineString(_project(points))
                if line.intersects(detail):
                    found.lines.append(Feature(thing.id, tags, line))
        elif isinstance(thing, osmium.osm.Area) and _has(tags, _AREA_KEYS):
            shape = _area_shape(thing)
            if shape is not None and shape.intersects(detail):
                found.areas.append(Feature(thing.orig_id(), tags, shape))
    return found


def load() -> Osm:
    cached = WORK / "osm.pickle"
    if cached.exists():
        return pickle.loads(cached.read_bytes())
    city = RAW / "osm" / "cordoba.osm.pbf"
    if not city.exists():
        clip(RAW / "osm" / "andalucia.osm.pbf", city)
    osm = read(city)
    WORK.mkdir(parents=True, exist_ok=True)
    cached.write_bytes(pickle.dumps(osm))
    return osm


def polygons(shape: shapely.Geometry) -> list[shapely.Polygon]:
    """The polygons of any geometry, without the lines and points an intersection may leave."""
    return [
        part for part in shapely.get_parts(shapely.get_parts(shape)) if part.geom_type == "Polygon" and part.area > 0
    ]


# The old town: the walled city (Villa and Axerquía) and the quarter of San Basilio.
OLD_TOWN = shapely.Polygon(
    np.column_stack(
        LAT_LON.transform(
            *np.array(
                [
                    (-4.7843, 37.8872), (-4.7790, 37.8897), (-4.7733, 37.8925), (-4.7690, 37.8937),
                    (-4.7650, 37.8905), (-4.7652, 37.8862), (-4.7662, 37.8828), (-4.7668, 37.8800),
                    (-4.7700, 37.8793), (-4.7745, 37.8785), (-4.7785, 37.8769), (-4.7825, 37.8755),
                    (-4.7868, 37.8743), (-4.7866, 37.8772), (-4.7852, 37.8805), (-4.7850, 37.8845),
                ]
            ).T
        )
    )
)  # fmt: skip


def number(value: str | None, default: float = 0.0) -> float:
    """A length or a count as people write them in OSM ("12", "12.5 m", "3;4")."""
    if not value:
        return default
    text = value.replace(",", ".").split(";")[0].strip().split(" ")[0].rstrip("m")
    try:
        return float(text)
    except ValueError:
        return default


def rivers(osm: Osm, spans: list[shapely.Geometry] | None = None) -> shapely.Geometry:
    """The surface of the Guadalquivir and the other mapped rivers.

    The piers of the bridges (`spans`) are holes in OSM's water: they are filled, or they would be islets.
    """
    shapes = [
        area.shape
        for area in osm.areas
        if (area.tags.get("natural") == "water" and area.tags.get("water") in ("river", "stream", "canal"))
        or area.tags.get("waterway") == "riverbank"
    ]
    if not shapes:
        return shapely.MultiPolygon()
    under = shapely.union_all([span.buffer(3) for span in spans or []])
    whole = []
    for polygon in polygons(shapely.make_valid(shapely.union_all(shapes))):
        holes = [h for h in polygon.interiors if not (shapely.Polygon(h).area < 1500 and under.intersects(h))]
        whole.append(shapely.Polygon(polygon.exterior, holes))
    return shapely.make_valid(shapely.union_all(whole))
