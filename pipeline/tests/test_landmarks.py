import numpy as np
import pytest
import shapely

from cordoba_pipeline import landmarks
from cordoba_pipeline.config import ORIGIN, Box
from cordoba_pipeline.grids import Grid, Heights
from cordoba_pipeline.ground import Street, Way
from cordoba_pipeline.osm import Feature, Osm

EAST, NORTH = ORIGIN
FLAT = Grid(np.full((4, 4), 100.0, dtype=np.float32), Box(EAST - 200, NORTH - 200, EAST + 200, NORTH + 200), 100)
HEIGHTS = Heights(terrain=FLAT, water=FLAT, buildings=FLAT, vegetation=FLAT, landscape=FLAT)
STREET = Street(
    way=Way.RESIDENTIAL,
    line=shapely.LineString([(EAST + 20, NORTH - 90), (EAST + 20, NORTH + 90)]),
    width=6,
    lanes=1,
    oneway=0,
    cobbled=False,
    bridge=False,
    tunnel=False,
    layer=0,
    name="",
    tags={},
)


@pytest.mark.parametrize(
    ("tags", "expected"),
    [
        ({"name": "Monumento a Averroes", "memorial": "statue"}, (["seated"], "stone")),
        ({"memorial": "bust", "material": "stone"}, (["bust"], "stone")),
        ({"artwork_type": "statue"}, (["gentleman"], "bronze")),
        ({"name": "Triunfo de San Rafael", "historic": "memorial"}, (["triumph"], "stone")),
        ({"name": "Séneca", "memorial": "plaque"}, None),
        ({"name": "Monumento a los Enamorados", "memorial": "statue"}, None),
        ({"artwork_type": "sculpture"}, None),
        ({"name": "Calle de Séneca"}, None),
    ],
)
def test_who_a_statue_is_of(tags, expected):
    assert landmarks.figures_of(tags) == expected


def node(number: int, x: float, y: float) -> Feature:
    return Feature(number, {"artwork_type": "statue"}, shapely.Point(EAST + x, NORTH + y))


def test_statues_look_at_the_street_and_none_is_drawn_twice_or_indoors():
    osm = Osm(areas=[], lines=[], nodes=[node(1, 0, 0), node(2, 3, 0), node(3, 0, 50), node(4, 0, -80)])
    house = shapely.box(EAST - 10, NORTH + 40, EAST + 10, NORTH + 60)
    found = landmarks.statues(osm, HEIGHTS, [STREET], [house], [(EAST, NORTH - 85)])
    assert len(found) == 1
    assert (found[0]["x"], found[0]["z"], found[0]["ground"]) == (0, 0, 100)
    # The street is to the east.
    assert found[0]["angle"] == pytest.approx(np.pi / 2, abs=0.01)
