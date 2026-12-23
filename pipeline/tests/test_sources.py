"""What is read from every source: cadastre, OpenStreetMap, IGN, timetable."""

import numpy as np
import pytest
import shapely

from cordoba_pipeline import catastro, download, grids, ground, network, osm, transit, trees
from cordoba_pipeline.config import ORIGIN, Box, to_local
from cordoba_pipeline.ground import Street, Surface, Way
from cordoba_pipeline.osm import Feature, Osm

X, Y = ORIGIN


def street(points, oneway: int = 0) -> Street:
    line = shapely.LineString([(X + x, Y + y) for x, y in points])
    return Street(Way.RESIDENTIAL, line, 5.0, 2, oneway, False, False, False, 0, "Calle", {})


def test_game_axes_look_south():
    assert to_local(X + 10, Y + 20) == (10, -20)


@pytest.mark.parametrize(
    ("text", "value"),
    [("12", 12), ("12.5 m", 12.5), ("3;4", 3), ("7,5", 7.5), ("2m", 2), ("many", 0), (None, 0)],
)
def test_numbers_as_people_write_them(text, value):
    assert osm.number(text) == value


def test_the_piers_of_a_bridge_are_not_islands():
    hole = shapely.box(48, 20, 52, 30)
    water = shapely.Polygon(shapely.box(0, 0, 100, 50).exterior.coords, [hole.exterior.coords])
    city = Osm(areas=[Feature(1, {"natural": "water", "water": "river"}, water)])
    assert osm.rivers(city).area == pytest.approx(5000 - 40)
    assert osm.rivers(city, [shapely.box(45, 0, 55, 50)]).area == pytest.approx(5000)


def test_a_cadastre_part():
    x, y = X, Y
    ring = f"{x} {y} {x + 10} {y} {x + 10} {y + 8} {x} {y + 8} {x} {y}"
    text = f"""<bu-ext2d:BuildingPart><base:localId>4343901UG4944S_part2</base:localId>
      <gml:exterior><gml:LinearRing><gml:posList srsDimension="2" count="5">{ring}</gml:posList></gml:LinearRing>
      </gml:exterior><bu-ext2d:numberOfFloorsAboveGround>4</bu-ext2d:numberOfFloorsAboveGround>"""
    part = catastro.parse_part(text.encode())
    assert part is not None
    assert part.floors == 4
    assert part.building == "4343901UG4944S"
    assert shapely.Polygon(part.polygons[0][0]).area == pytest.approx(80)


def test_an_ascii_grid_inside_a_multipart_answer():
    body = b"--wcs\nContent-Type: x\n\nNCOLS 2\nNROWS 2\nCELLSIZE 5\nNODATA_VALUE -9999\n1 2\n3 -9999\n--wcs--"
    grid = download.parse_asc(body)
    assert grid.shape == (2, 2)
    assert grid[1, 0] == 3
    assert np.isnan(grid[1, 1])


def test_a_grid_is_sampled_between_its_cells():
    grid = grids.Grid(np.array([[0.0, 10.0], [0.0, 10.0]]), Box(0, 0, 20, 20), 10.0)
    assert grid.sample(10.0, 10.0)[0] == pytest.approx(5)
    assert grid.nearest(np.array([19.0]), np.array([1.0]))[0] == 10
    assert grid.mask(shapely.box(0, 0, 10, 10)).tolist() == [[False, False], [True, False]]


def test_missing_heights_take_the_nearest():
    assert grids.fill_gaps(np.array([[1.0, np.nan], [1.0, 7.0]])).tolist() in ([[1, 1], [1, 7]], [[1, 7], [1, 7]])


@pytest.mark.parametrize(
    ("tags", "surface"),
    [
        ({"leisure": "pitch", "sport": "soccer"}, Surface.PITCH),
        ({"leisure": "pitch", "sport": "padel"}, Surface.COURT),
        ({"amenity": "parking"}, Surface.PARKING),
        ({"amenity": "parking", "parking": "underground"}, None),
        ({"place": "square"}, Surface.PLAZA),
        ({"natural": "water", "water": "river"}, None),
        ({"amenity": "bank"}, None),
    ],
)
def test_what_an_area_is_made_of(tags, surface):
    assert ground.surface_of(tags) == surface


def test_the_width_of_a_street():
    assert ground.street_width({"width": "7 m"}, Way.RESIDENTIAL, 3.0, 2, 0, False) == 7
    assert ground.street_width({}, Way.RESIDENTIAL, 3.0, 2, 0, old=True) == 3.4
    assert ground.street_width({}, Way.PRIMARY, 3.3, 2, 0, False) == pytest.approx(6.6)


def test_streets_are_cut_where_they_meet():
    graph = network.build(
        [street([(0, 0), (50, 0), (100, 0)]), street([(50, 0), (50, 80)], oneway=1)], network.DRIVABLE
    )
    assert len(graph.nodes) == 4
    assert sorted(len(edge.points) for edge in graph.edges) == [2, 2, 2]
    assert [edge.oneway for edge in graph.edges] == [False, False, True]


def test_people_walk_both_ways():
    graph = network.build([street([(0, 0), (50, 0)], oneway=1)], network.WALKABLE, on_foot=True)
    assert [edge.oneway for edge in graph.edges] == [False]


def test_crowns_are_the_peaks_that_no_building_covers():
    values = np.zeros((20, 20), dtype=np.float32)
    row, col = np.mgrid[0:20, 0:20]
    for r, c in ((5, 5), (14, 14)):
        values = np.maximum(values, 8 - 1.5 * np.hypot(row - r, col - c))
    blocked = np.zeros_like(values, dtype=bool)
    blocked[10:, 10:] = True
    x, y, tall = trees.crowns(grids.Grid(values, Box(0, 0, 50, 50), 2.5), blocked)
    assert len(x) == 1
    assert abs(x[0] - 13.75) < 1
    assert abs(y[0] - 36.25) < 1
    assert tall[0] == pytest.approx(8)


def test_a_night_bus_leaves_after_midnight():
    assert transit.seconds("25:10:00") == 25 * 3600 + 600


def test_the_typical_day_is_the_busiest_one():
    dates = [
        {"date": "20260302", "service_id": "a", "exception_type": "1"},
        {"date": "20260302", "service_id": "b", "exception_type": "1"},
        {"date": "20260303", "service_id": "holiday", "exception_type": "1"},
        {"date": "20260307", "service_id": "s", "exception_type": "1"},
        {"date": "20260307", "service_id": "gone", "exception_type": "2"},
    ]
    assert transit.day_types(dates) == {"workday": ["a", "b"], "saturday": ["s"], "sunday": []}


def test_a_stop_is_never_before_the_previous_one():
    line = np.array([[0.0, 0.0], [100.0, 0.0], [0.0, 1.0]])
    along = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(line, axis=0).T))])
    assert transit._project(line, along, 20, 0, 0) == pytest.approx(20, abs=0.5)
    assert transit._project(line, along, 20, 0, 60) == pytest.approx(180, abs=1)
