"""The plan of the city for the map and the minimap of the game: one flat picture in the game's own colours."""

from __future__ import annotations

from collections.abc import Iterable

import shapely
from PIL import Image, ImageDraw

from .buildings import Style, Volume
from .config import CITY, OUT
from .ground import Area, Street, Surface, Way
from .imagery import OVERVIEW_METRES

PAPER = "#f1e8d6"
WATER = "#8fbccb"
_AREAS = {
    Surface.GRASS: "#d7e0b8", Surface.PARK: "#c6d8a6", Surface.WOOD: "#b3ca95", Surface.DIRT: "#e9dbbd",
    Surface.PLAZA: "#fbf3e2", Surface.PARKING: "#e6ddcd", Surface.PITCH: "#bcd49a", Surface.COURT: "#e2b48f",
    Surface.PLAYGROUND: "#ecd2a0", Surface.POOL: "#8fc7d6", Surface.WATER: WATER, Surface.FARM: "#e6e2bf",
    Surface.FLOWERS: "#dcbfae", Surface.CONCRETE: "#e6e0d4", Surface.WASTE: "#e4dcc4", Surface.CEMETERY: "#cddab8",
    Surface.BALLAST: "#d8cdbd", Surface.SETTS: "#fbf3e2", Surface.PEBBLES: "#fbf3e2",
}  # fmt: skip
# From the least to the most important, so that the avenues are drawn over the alleys.
_WAYS = [
    (Way.RAIL, "#a99a89", 1.6), (Way.PATH, "#f7efdd", 1.4), (Way.FOOTWAY, "#fffaf0", 1.6), (Way.STEPS, "#eadcc2", 2.0),
    (Way.CYCLEWAY, "#f3e6d0", 1.4), (Way.SERVICE, "#fbf4e6", 2.4), (Way.PEDESTRIAN, "#fffaf0", 3.4),
    (Way.LIVING, "#fffaf0", 4.0), (Way.RESIDENTIAL, "#fffaf0", 5.0), (Way.TERTIARY, "#fff3cf", 8.0),
    (Way.SECONDARY, "#fbe3a0", 10.0), (Way.PRIMARY, "#f5cf7b", 12.0), (Way.MOTORWAY, "#e9a75e", 13.0),
]  # fmt: skip
_MONUMENTAL = {int(Style.STONE), int(Style.ARCADED)}


def _rings(shape: shapely.Geometry) -> Iterable[shapely.Polygon]:
    return (piece for piece in shapely.get_parts(shape) if piece.geom_type == "Polygon" and not piece.is_empty)


class _Sheet:
    """A drawing twice as big as the picture, so that its edges come out smooth."""

    def __init__(self) -> None:
        self.scale = 2 / OVERVIEW_METRES
        self.image = Image.new("RGB", (round(CITY.width * self.scale), round(CITY.height * self.scale)), PAPER)
        self.pen = ImageDraw.Draw(self.image)

    def points(self, coords) -> list[tuple[float, float]]:
        return [((x - CITY.x0) * self.scale, (CITY.y1 - y) * self.scale) for x, y, *_ in coords]

    def fill(self, shape: shapely.Geometry, colour: str, outline: str | None = None) -> None:
        for piece in _rings(shape):
            self.pen.polygon(self.points(piece.exterior.coords), fill=colour, outline=outline)

    def line(self, line: shapely.LineString, colour: str, metres: float) -> None:
        width = max(round(metres * self.scale), 1)
        points = self.points(line.coords)
        self.pen.line(points, fill=colour, width=width, joint="curve")
        if width > 4:
            for x, y in (points[0], points[-1]):
                self.pen.ellipse((x - width / 2, y - width / 2, x + width / 2, y + width / 2), fill=colour)

    def save(self) -> int:
        target = OUT / "plan.webp"
        small = self.image.resize((self.image.width // 2, self.image.height // 2), Image.Resampling.LANCZOS)
        small.save(target, "WEBP", quality=80, method=5)
        return target.stat().st_size


def draw(areas: list[Area], streets: list[Street], volumes: list[Volume], river: shapely.Geometry) -> int:
    """Writes plan.webp, north up and with the corners of the city's box. Returns its size."""
    sheet = _Sheet()
    for area in sorted(areas, key=lambda area: -area.polygon.area):
        sheet.fill(area.polygon, _AREAS[Surface(area.surface)])
    sheet.fill(river, WATER)
    by_way: dict[int, list[Street]] = {}
    for street in streets:
        if not street.tunnel:
            by_way.setdefault(street.way, []).append(street)
    ground = [street for way, *_ in _WAYS for street in by_way.get(way, []) if street.way <= Way.PEDESTRIAN]
    for street in ground:
        sheet.line(street.line, "#d9c9ab", max(street.width, 3) + 2.5)
    for way, colour, least in _WAYS:
        for street in by_way.get(way, []):
            sheet.line(street.line, colour, max(street.width, least) if way != Way.RAIL else least)
    for volume in volumes:
        monumental = volume.style in _MONUMENTAL
        sheet.fill(volume.polygon, "#c98e6b" if monumental else "#dcc7a4", "#a96f4f" if monumental else "#c7ae87")
    return sheet.save()
