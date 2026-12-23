"""The monuments with a model of their own in the game (src/lib/world/landmarks): where they are and how they turn."""

from __future__ import annotations

import math

import numpy as np
import shapely

from .config import ORIGIN, to_local
from .grids import Heights
from .ground import Span
from .osm import Feature, Osm, polygons

# Way ids in OpenStreetMap whose footprint is replaced by a handmade model.
REPLACED = {
    "calahorra": 94126687,
    "malmuerta": 96804855,
    "puerta-puente": 86304862,
    "albolafia": 249905651,
    "triunfo-puente": 568522401,
    "gran-capitan": 568525537,
    # src/engine/landmarks/churches.ts
    "iglesia-san-lorenzo": 96116159,
    "iglesia-santa-marina": 96804854,
    "iglesia-san-miguel": 89976365,
    "iglesia-san-nicolas": 96273338,
    "iglesia-san-pablo": 551114844,
    "iglesia-magdalena": 96639438,
    "iglesia-san-pedro": 20017709,
    "iglesia-santiago": 87051385,
}
# Those that only need their outline: what is around stays.
OUTLINED = {
    "mezquita": 12617845,
    "templo-romano": 96268494,
    "puente-romano": 403272673,
    "san-rafael": 570295778,
    "puente-andalucia": 570325394,
    "puente-abbas": 570325395,
    "miraflores": 570357968,
    "arenal": 570358189,
    "torre-leones": 434084030,
    "torre-belen": 363620641,
    "corredera": 35061457,
    "arcangel": 1407255,
    "alminar-san-juan": 283000902,
    "alcazar": 19024092,
}
POINTS = {
    "cristo-faroles": 11672285071,
    "puerta-almodovar": 5263950243,
    "torre-homenaje": 12777485532,
    "triunfo-compania": 1115937414,
    "triunfo-romano": 4056350338,
}

# The parts of the Mezquita that would fill the prayer hall, which can be walked: the historic extensions
# (they are areas of the plan, not volumes) and the strip where the arcade to the courtyard goes.
HALL_VOID = {1249448500, 1249448501, 1249448502, 1249448503, 1321666713, 12617845}
HALL_CEILING = 9.3
BELL_TOWER = shapely.Point(ORIGIN[0] - 69, ORIGIN[1] + 194.5).buffer(7.5)


# The great bridges: which landmark outlines them, how they are built and their name.
SPANS = {
    "puente-romano": ("roman", "Puente Romano"),
    "san-rafael": ("slab", "Puente de San Rafael"),
    "miraflores": ("slab", "Puente de Miraflores"),
    "arenal": ("slab", "Puente del Arenal"),
    "puente-andalucia": ("cable", "Puente de Andalucía"),
    "puente-abbas": ("arch", "Puente Abbas Ibn Firnás"),
}


def _by_id(features: list[Feature], wanted: int) -> Feature | None:
    return next((f for f in features if f.id == wanted), None)


def handmade_ground(osm: Osm) -> shapely.Geometry:
    """Where the ordinary buildings must not be drawn."""
    shapes = [f.shape for key in REPLACED.values() if (f := _by_id(osm.areas, key))]
    return shapely.union_all([*shapes, BELL_TOWER])


def gates(osm: Osm) -> shapely.Geometry:
    """Where the city's walls give way to a gate of the game."""
    gate = _by_id(osm.nodes, POINTS["puerta-almodovar"])
    return gate.shape.buffer(7.2) if gate else shapely.Point()


def spans(osm: Osm) -> list[Span]:
    found = []
    for key, (kind, name) in SPANS.items():
        feature = _by_id(osm.areas, OUTLINED[key])
        if feature:
            found.append(Span(kind, name, max(polygons(feature.shape), key=lambda p: p.area)))
    return found


def is_nave(feature: Feature) -> bool:
    """The gabled roofs of the hall's aisles, which float over the columns."""
    return feature.tags.get("roof:shape") == "gabled" and feature.tags.get("height") == "13"


def _record(key: str, shape: shapely.Geometry, heights: Heights) -> dict:
    polygon = max(polygons(shape), key=lambda p: p.area)
    corners = np.asarray(shapely.minimum_rotated_rectangle(polygon).exterior.coords)[:4]
    sides = np.diff(corners[:3], axis=0)
    lengths = np.hypot(*sides.T)
    long = int(np.argmax(lengths))
    dx, dy = sides[long] / lengths[long]
    outline = np.asarray(polygon.simplify(0.1).exterior.coords)[:-1]
    centre = corners.mean(axis=0)
    ground = heights.terrain.sample(outline[:, 0], outline[:, 1])
    x, z = to_local(*centre)
    return {
        "id": key,
        "x": round(float(x), 2),
        "z": round(float(z), 2),
        "length": round(float(lengths[long]), 2),
        "width": round(float(lengths[1 - long]), 2),
        "angle": round(math.atan2(dy, dx), 4),
        "ground": round(float(np.median(ground)), 2),
        "lowest": round(float(ground.min()), 2),
        "outline": [round(float(v), 2) for p in outline for v in to_local(*p)],
    }


def build(osm: Osm, heights: Heights, porticoes: list[list[float]]) -> list[dict]:
    """Every landmark. `porticoes` are the lines of the Corredera's arches (buildings.arcade)."""
    found = []
    for key, wanted in {**REPLACED, **OUTLINED}.items():
        feature = _by_id(osm.areas, wanted)
        if feature:
            found.append(_record(key, feature.shape, heights))
    found.append(_record("campanario", BELL_TOWER, heights))
    for record in found:
        if record["id"] == "corredera":
            lines = [[*to_local(ax, ay), *to_local(bx, by), low, high] for ax, ay, bx, by, low, high in porticoes]
            record["porticoes"] = np.round(np.array(lines, dtype=float), 2).tolist()
    for key, wanted in POINTS.items():
        feature = _by_id(osm.nodes, wanted)
        if feature:
            x, z = to_local(feature.shape.x, feature.shape.y)
            ground = float(heights.terrain.sample(feature.shape.x, feature.shape.y)[0])
            record = {"id": key, "x": round(x, 2), "z": round(z, 2), "length": 0, "width": 0, "angle": 0}
            found.append({**record, "ground": round(ground, 2), "lowest": round(ground, 2), "outline": []})
    return found
