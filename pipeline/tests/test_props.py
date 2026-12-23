import numpy as np
import shapely

from cordoba_pipeline.ground import Area, Street, Surface, Way
from cordoba_pipeline.props import Kind, lamps, parked, terraces

# A street of 600 m far from the old town, with houses only along its first 200.
WEST, SOUTH = 346000.0, 4197000.0
STREET = Street(
    way=Way.RESIDENTIAL,
    line=shapely.LineString([(WEST, SOUTH), (WEST + 600, SOUTH)]),
    width=8,
    lanes=2,
    oneway=0,
    cobbled=False,
    bridge=False,
    tunnel=False,
    layer=0,
    name="Calle de prueba",
    tags={},
)
HOUSES = [shapely.box(WEST + x, SOUTH + 8, WEST + x + 18, SOUTH + 20) for x in range(0, 200, 20)]


def along(props) -> np.ndarray:
    return np.array([prop.x - WEST for prop in props])


def test_cars_park_next_to_the_houses_and_not_along_the_country_road():
    cars = parked([STREET], [], shapely.STRtree(HOUSES))
    assert {car.kind for car in cars} == {Kind.CAR}
    assert len(cars) > 20
    assert along(cars).max() < 230


def test_the_lamps_go_a_little_further_than_the_houses():
    lit = along(lamps([STREET], shapely.STRtree(HOUSES)))
    assert 230 < lit.max() < 300


def test_nothing_is_placed_inside_a_building():
    wall = shapely.box(WEST - 5, SOUTH - 20, WEST + 700, SOUTH + 20)
    assert parked([STREET], [], shapely.STRtree([wall])) == []


def test_what_the_lidar_sees_in_a_square_becomes_tables_and_parasols():
    square = Area(Surface.PLAZA, shapely.box(WEST, SOUTH + 30, WEST + 50, SOUTH + 80))
    things = np.array(
        [
            [WEST + 10, SOUTH + 40, 1.1, 1.5],  # a table
            [WEST + 20, SOUTH + 40, 2.5, 3.0],  # a parasol
            [WEST + 30, SOUTH + 40, 9.0, 1.0],  # a lamp
            [WEST + 90, SOUTH + 40, 1.4, 4.0],  # a car in the street
        ]
    )
    found = terraces(things, [STREET], [square], shapely.STRtree(HOUSES))
    assert [prop.kind for prop in found] == [Kind.TABLE, Kind.PARASOL]
    assert terraces(np.zeros((0, 4)), [STREET], [square], shapely.STRtree(HOUSES)) == []
