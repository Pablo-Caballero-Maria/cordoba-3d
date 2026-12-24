"""Writes the world's files. src/lib/world/format.ts reads exactly what is written here.

A file is gzip of: the length of a JSON header (uint32), the header, and typed arrays aligned to 4 bytes.
The header says where every array is. Plan coordinates are int16 in units of 5 cm from the tile's north-west
corner; heights are uint16 in centimetres above LOW.
"""

from __future__ import annotations

import gzip
import json
import struct
from pathlib import Path

import numpy as np
import shapely

from .buildings import City, Volume
from .config import TILE, tile_box, to_local
from .grids import Heights
from .ground import Area, Bridge, Fence, Street
from .looks import usual
from .measures import MOST_BANDS, Hung, Opened
from .network import Network
from .osm import polygons
from .props import Prop
from .trees import Trees

LOW = 60.0
UNIT = 0.05
TERRAIN_STEP = 5.0

_TYPES = {
    "int8": "i1",
    "uint8": "u1",
    "int16": "i2",
    "uint16": "u2",
    "int32": "i4",
    "uint32": "u4",
    "float32": "f4",
}


def pack(arrays: dict[str, np.ndarray], meta: dict | None = None) -> bytes:
    """Joins some arrays and a JSON header into one compressed file."""
    header: dict = {"arrays": {}, "meta": meta or {}}
    body = bytearray()
    for name, array in arrays.items():
        kind = array.dtype.name
        body.extend(b"\0" * (-len(body) % 4))
        header["arrays"][name] = [kind, len(body), int(array.size)]
        body.extend(array.astype("<" + _TYPES[kind]).tobytes())
    text = json.dumps(header, ensure_ascii=False, separators=(",", ":")).encode()
    text += b" " * (-(len(text) + 4) % 4)
    return gzip.compress(struct.pack("<I", len(text)) + text + bytes(body), 9, mtime=0)


def unpack(data: bytes) -> tuple[dict[str, np.ndarray], dict]:
    raw = gzip.decompress(data)
    size = struct.unpack_from("<I", raw)[0]
    header = json.loads(raw[4 : 4 + size])
    start = 4 + size
    arrays = {
        name: np.frombuffer(raw, dtype="<" + _TYPES[kind], count=count, offset=start + offset)
        for name, (kind, offset, count) in header["arrays"].items()
    }
    return arrays, header["meta"]


def height(values) -> np.ndarray:
    return np.clip(np.round((np.asarray(values) - LOW) * 100), 0, 65535).astype(np.uint16)


class Frame:
    """The coordinates inside a tile."""

    def __init__(self, tile: tuple[int, int]) -> None:
        self.tile, self.box = tile, tile_box(*tile)

    def plan(self, points: np.ndarray) -> np.ndarray:
        local = np.column_stack([points[:, 0] - self.box.x0, self.box.y1 - points[:, 1]])
        return np.clip(np.round(local / UNIT), -32767, 32767).astype(np.int16)


def _join(pieces: list[np.ndarray], dtype, width: int = 1) -> np.ndarray:
    if not pieces:
        return np.zeros(0, dtype=dtype)
    return np.concatenate(pieces).astype(dtype).reshape(-1) if width else np.concatenate(pieces)


def terrain(frame: Frame, heights: Heights) -> dict[str, np.ndarray]:
    steps = np.arange(0, TILE + 1, TERRAIN_STEP)
    gx, gy = np.meshgrid(frame.box.x0 + steps, frame.box.y1 - steps)
    ground = heights.terrain.sample(gx.ravel(), gy.ravel())
    return {"terrain": height(ground)}


def buildings(frame: Frame, city: City, members: list[Volume]) -> tuple[dict[str, np.ndarray], list]:
    owners: dict[int, int] = {}
    main: dict[int, Volume] = {}
    head, tints, spans, rings, plans, hidden = [], [], [], [], [], []
    roof_counts, roof_plan, roof_height, roof_faces = [], [], [], []
    for volume in members:
        owner = owners.setdefault(volume.owner, len(owners))
        if owner not in main or volume.polygon.area > main[owner].polygon.area:
            main[owner] = volume
        lines = [np.asarray(r.coords)[:-1] for r in (volume.polygon.exterior, *volume.polygon.interiors)]
        spans.append((owner, volume.base, volume.top, volume.ground))
        head.append(
            (
                min(volume.floors, 255),
                volume.style,
                volume.cover,
                volume.seed,
                len(lines),
                int(volume.floating),
            )
        )
        tints.append(volume.tint)
        rings.extend(len(line) for line in lines)
        plans.extend(frame.plan(line) for line in lines)
        for line, covered in zip(lines, volume.hidden, strict=True):
            assert len(line) == len(covered)
            above = (covered - volume.base) / 0.25
            hidden.append(np.where(covered >= volume.top - 0.05, 255, np.clip(np.floor(above), 0, 254)))
        kept = sum(len(line) for line in lines)
        if volume.roof is None:
            roof_counts.append((0, 0))
        else:
            points, faces = volume.roof.points, volume.roof.triangles
            roof_counts.append((len(points) - kept, len(faces)))
            roof_plan.append(frame.plan(points[kept:, :2]))
            roof_height.append(np.round(points[kept:, 2] * 100))
            roof_faces.append(faces.ravel())
    if not members:
        return {}, []
    span = np.array(spans)
    looks = b"".join(
        (city.owners[i].look or usual(main[at].style, main[at].seed, main[at].floors)).pack()
        for at, i in enumerate(owners)
    )
    records = [[o.ref, o.use, o.year, o.dwellings, o.floors, o.name] for o in (city.owners[i] for i in owners)]
    return {
        "volumeOwner": span[:, 0].astype(np.uint16),
        "volumeBase": height(span[:, 1]),
        "volumeTop": height(span[:, 2]),
        "volumeGround": height(span[:, 3]),
        "volumeHead": np.array(head, dtype=np.uint8).ravel(),
        "volumeTint": np.array(tints, dtype=np.uint8).ravel(),
        "ringLength": np.array(rings, dtype=np.uint16),
        "ringPlan": np.concatenate(plans).ravel(),
        "wallHidden": np.concatenate(hidden).astype(np.uint8),
        "wallFace": np.concatenate([line for v in members for line in _faces(v)]).astype(np.uint8),
        "ownerLook": np.frombuffer(looks, dtype=np.uint8),
        "roofCount": np.array(roof_counts, dtype=np.uint16).ravel(),
        "roofPlan": _join([p.ravel() for p in roof_plan], np.int16),
        "roofHeight": _join(roof_height, np.uint16),
        "roofFace": _join(roof_faces, np.uint16),
    }, records


def _faces(volume: Volume) -> list[np.ndarray]:
    """What every wall of a volume looks at, ring by ring."""
    rings = (volume.polygon.exterior, *volume.polygon.interiors)
    return volume.faces or [np.zeros(len(ring.coords) - 1, dtype=np.uint8) for ring in rings]


def openings(members: list[Volume], names: list[str]) -> tuple[dict[str, np.ndarray], list[str]]:
    """The portals and the signs: the wall they are on (the number of its first corner in `ringPlan`), where they are
    along it and what they say. The streets of the portals are added to `names`."""
    known = {name: i for i, name in enumerate(names)}
    doors, signs, texts = [], [], []
    first = 0
    for volume in members:
        starts = []
        for ring in (volume.polygon.exterior, *volume.polygon.interiors):
            starts.append(first)
            first += len(ring.coords) - 1
        for door in volume.doors:
            if door.text not in known:
                known[door.text] = len(names)
                names.append(door.text)
            doors.append((starts[door.ring] + door.corner, door.along / UNIT, door.number, known[door.text]))
        for sign in volume.signs:
            signs.append((starts[sign.ring] + sign.corner, sign.along / UNIT, sign.trade))
            texts.append(sign.text)
    door = np.round(np.array(doors).reshape(-1, 4))
    sign = np.round(np.array(signs).reshape(-1, 3))
    return {
        "doorCorner": door[:, 0].astype(np.uint32),
        "doorAt": door[:, 1].astype(np.uint16),
        "doorNumber": door[:, 2].astype(np.uint16),
        "doorStreet": door[:, 3].astype(np.uint16),
        "signCorner": sign[:, 0].astype(np.uint32),
        "signAt": sign[:, 1].astype(np.uint16),
        "signTrade": sign[:, 2].astype(np.uint8),
    }, texts


def measures(members: list[Volume]) -> dict[str, np.ndarray]:
    """What the photographs show of every wall, in records that go as they are to the graphics card
    (src/lib/world/measures.ts reads them): the bands of paint of a wall, 48 bytes, and then its openings and what hangs
    from it, 16 bytes each."""
    corners, counts, records = [], [], bytearray()
    first = 0

    def spot(one: Opened | Hung) -> bytes:
        centimetres = (one.left, max(one.low, 0), one.right - one.left, one.high - one.low)
        return np.round(np.array(centimetres) * 100).astype("<u2").tobytes()

    for volume in members:
        starts = []
        for ring in (volume.polygon.exterior, *volume.polygon.interiors):
            starts.append(first)
            first += len(ring.coords) - 1
        for wall in volume.measures:
            openings = wall.openings or []
            corners.append(starts[wall.ring] + wall.corner)
            # One more than there are, so that 0 means that nobody has seen them.
            counts.append((0 if wall.openings is None else len(openings) + 1, len(wall.hangs)))
            stripes = wall.bands[:MOST_BANDS]
            for band in stripes:
                records += bytes([*band.colour, band.material])
            records += bytes(4 * (MOST_BANDS - len(stripes)))
            tops = [round(min(band.top, 600) * 100) for band in stripes] + [0] * (MOST_BANDS - len(stripes))
            records += np.array(tops, dtype="<u2").tobytes()
            for one in openings:
                records += spot(one) + bytes([one.kind | one.extra, round(one.blind * 255), *one.colour, *one.frame])
            for one in wall.hangs:
                records += spot(one) + bytes([one.kind, round(one.depth * 50), *one.colour, 0, 0, 0])
    return {
        "measureCorner": np.array(corners, dtype=np.uint32),
        "measureCount": np.array(counts, dtype=np.uint16).reshape(-1),
        "measures": np.frombuffer(bytes(records), dtype=np.uint8),
    }


def areas(frame: Frame, members: list[Area]) -> dict[str, np.ndarray]:
    window = shapely.box(*frame.box.grow(4))
    head, rings, plans = [], [], []
    for area in members:
        for piece in polygons(shapely.intersection(area.polygon, window)):
            if piece.area < 0.5:
                continue
            lines = [np.asarray(r.coords)[:-1] for r in (piece.exterior, *piece.interiors)]
            head.append((area.surface, min(len(lines), 255)))
            rings.extend(len(line) for line in lines[:255])
            plans.extend(frame.plan(line) for line in lines[:255])
    return {
        "areaHead": np.array(head, dtype=np.uint8).ravel(),
        "areaRing": np.array(rings, dtype=np.uint16),
        "areaPlan": _join([p.ravel() for p in plans], np.int16),
    }


def streets(frame: Frame, members: list[Street]) -> tuple[dict[str, np.ndarray], list[str]]:
    window = shapely.box(*frame.box.grow(20))
    names: dict[str, int] = {"": 0}
    head, lengths, plans, labels = [], [], [], []
    for street in members:
        if street.tunnel:
            continue
        for piece in shapely.get_parts(shapely.intersection(street.line, window)):
            if piece.geom_type != "LineString" or piece.length < 0.5:
                continue
            points = np.asarray(piece.simplify(0.08).coords)
            flags = (street.oneway != 0) | street.cobbled << 1 | street.bridge << 2 | street.paving << 3
            head.append((street.way, min(round(street.width * 5), 255), min(street.lanes, 255), int(flags)))
            labels.append(names.setdefault(street.name, len(names)))
            lengths.append(len(points))
            plans.append(frame.plan(points))
    return {
        "streetHead": np.array(head, dtype=np.uint8).ravel(),
        "streetName": np.array(labels, dtype=np.uint16),
        "streetLength": np.array(lengths, dtype=np.uint16),
        "streetPlan": _join([p.ravel() for p in plans], np.int16),
    }, list(names)


def fences(frame: Frame, members: list[Fence]) -> dict[str, np.ndarray]:
    window = shapely.box(*frame.box)
    head, lengths, plans = [], [], []
    for fence in members:
        for piece in shapely.get_parts(shapely.intersection(fence.line, window)):
            if piece.geom_type == "LineString" and piece.length > 0.4:
                points = np.asarray(piece.coords)
                head.append((fence.kind, min(round(fence.height * 10), 255)))
                lengths.append(len(points))
                plans.append(frame.plan(points))
    return {
        "fenceHead": np.array(head, dtype=np.uint8).ravel(),
        "fenceLength": np.array(lengths, dtype=np.uint16),
        "fencePlan": _join([p.ravel() for p in plans], np.int16),
    }


def water(frame: Frame, river: shapely.Geometry, heights: Heights) -> dict[str, np.ndarray]:
    """The river cut into 50 m squares, so that its surface can go down along its course."""
    rings, plans, levels = [], [], []
    window = shapely.box(*frame.box)
    if river.intersects(window):
        for col in range(10):
            for row in range(10):
                x0, y1 = frame.box.x0 + col * 50, frame.box.y1 - row * 50
                for piece in polygons(shapely.intersection(river, shapely.box(x0, y1 - 50, x0 + 50, y1))):
                    # Holes (islets) are higher than the water: covering them is enough.
                    points = np.asarray(piece.exterior.coords)[:-1]
                    rings.append(len(points))
                    plans.append(frame.plan(points))
                    levels.append(height(heights.water.sample(points[:, 0], points[:, 1])))
    return {
        "waterRing": np.array(rings, dtype=np.uint16),
        "waterPlan": _join([p.ravel() for p in plans], np.int16),
        "waterLevel": _join(levels, np.uint16),
    }


def trees(frame: Frame, every: Trees) -> dict[str, np.ndarray]:
    box = frame.box
    here = (every.x >= box.x0) & (every.x < box.x1) & (every.y > box.y0) & (every.y <= box.y1)
    plan = frame.plan(np.column_stack([every.x[here], every.y[here]]))
    return {
        "treePlan": plan.ravel(),
        "treeHeight": np.clip(np.round(every.height[here] * 5), 5, 255).astype(np.uint8),
        "treeSpecies": every.species[here].astype(np.uint8),
        # Fifths of a metre, like the height; 0 is the usual one for that species.
        "treeWidth": np.clip(np.round(every.width[here] * 5), 0, 255).astype(np.uint8),
        "treeColour": np.clip(np.round(every.colour[here]), 0, 255).astype(np.uint8).ravel(),
    }


def props(frame: Frame, members: list[Prop]) -> dict[str, np.ndarray]:
    plan = frame.plan(np.array([(p.x, p.y) for p in members]).reshape(-1, 2))
    head = [(p.kind, round(p.angle / (2 * np.pi) * 256) % 256, min(p.variant, 255)) for p in members]
    return {"propPlan": plan.ravel(), "propHead": np.array(head, dtype=np.uint8).ravel()}


def network(graph: Network) -> bytes:
    """The graph for traffic, in decimetres from the world's origin."""
    points = [np.column_stack(to_local(e.points[:, 0], e.points[:, 1])) for e in graph.edges]
    nodes = np.array([to_local(*n) for n in graph.nodes])
    return pack(
        {
            "nodes": np.round(nodes * 10).astype(np.int32).ravel(),
            "edgeNodes": np.array([(e.start, e.end) for e in graph.edges], dtype=np.uint16).ravel(),
            "edgeHead": np.array(
                [(e.way, min(round(e.width * 5), 255), int(e.oneway) | int(e.bridge) << 1) for e in graph.edges],
                dtype=np.uint8,
            ).ravel(),
            "edgeLength": np.array([len(p) for p in points], dtype=np.uint16),
            "edgePlan": np.round(np.concatenate(points) * 10).astype(np.int32).ravel(),
        }
    )


def bridges(found: list[Bridge]) -> list[dict]:
    def flat(points: np.ndarray, heights: np.ndarray) -> list[float]:
        return np.column_stack([*to_local(points[:, 0], points[:, 1]), heights]).round(2).ravel().tolist()

    packed = []
    for b in found:
        record = {"kind": b.kind, "name": b.name, "way": int(b.way), "width": round(b.width, 1)}
        record["axis"] = flat(b.axis, b.heights)
        if b.outline is not None and b.edge is not None:
            record["outline"] = flat(b.outline, b.edge)
        packed.append(record)
    return packed


def write(path: Path, data: bytes | dict | list) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    if not isinstance(data, bytes):
        data = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
    path.write_bytes(data)
    return len(data)
