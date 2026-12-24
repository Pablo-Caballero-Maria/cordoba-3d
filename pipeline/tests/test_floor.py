"""The ground of the aerial photograph without what stood on it, and the cars that were there."""

import math

import numpy as np
import pytest
import shapely

from cordoba_pipeline import floor, overhead, props, sunlight
from cordoba_pipeline.config import ORIGIN, tile_box
from cordoba_pipeline.ground import Street, Way
from cordoba_pipeline.overhead import METRE, Car

ASPHALT, WHITE, LEAVES = (90, 90, 95), (225, 225, 220), (50, 80, 45)


def street(line, way=Way.RESIDENTIAL, width=8.0) -> Street:
    return Street(way, shapely.LineString(line), width, 2, 0, False, False, False, 0, "", {})


def test_the_colour_comes_from_as_near_as_there_is_enough():
    colours = np.zeros((120, 200, 3), dtype=np.float32)
    colours[:, :100], colours[:, 100:] = ASPHALT, WHITE
    known = np.ones((120, 200), dtype=bool)
    known[50:70, 20:40] = known[50:70, 160:180] = False
    found = floor.spread(colours, known)
    assert found[60, 30] == pytest.approx(ASPHALT, abs=4)
    assert found[60, 170] == pytest.approx(WHITE, abs=4)
    # Without anything known there is nothing to say, but it doesn't break.
    assert np.isfinite(floor.spread(colours, np.zeros_like(known))).all()


def test_a_tree_and_a_shadow_go_and_the_marks_of_the_road_stay():
    cells, times = 100, 4
    small = np.full((cells, cells, 3), ASPHALT, dtype=np.uint8)
    ground = np.full((cells, cells), floor.ROAD, dtype=np.uint8)
    ground[:, 80:] = 0
    hidden, shaded, woods = np.zeros((3, cells, cells), dtype=bool)
    woods[:, 92:] = True
    hidden[20:35, 20:35] = shaded[60:90, 10:60] = True
    small[hidden] = LEAVES
    small[shaded] = np.array(ASPHALT) * 0.6
    picture = small.repeat(times, axis=0).repeat(times, axis=1)
    picture[45 * times : 46 * times] = WHITE
    done = floor.bared(picture, small, ground, hidden, shaded, woods, slice(0, cells)).astype(int)
    assert done[27 * times, 27 * times] == pytest.approx(ASPHALT, abs=12)
    assert done[75 * times, 35 * times] == pytest.approx(ASPHALT, abs=12)
    assert done[45 * times + 1, 60 * times] == pytest.approx(WHITE, abs=6)
    # What isn't a street is left as it is.
    assert (done[:, 83 * times : 88 * times] == picture[:, 83 * times : 88 * times]).all()
    # Under the woods it is green.
    red, green, blue = done[50 * times, 97 * times]
    assert green > red > blue


def test_the_bits_of_ground_between_two_crowns_are_hidden_too():
    hidden = np.ones((60, 60), dtype=bool)
    hidden[5:9, 5:9] = hidden[20:50, 20:50] = False
    hidden[9:20, 30] = False
    found = floor.without_crumbs(hidden)
    assert found[5:9, 5:9].all() and found[9:18, 30].all()
    assert not found[22:48, 22:48].any()


def test_the_kinds_of_ground_follow_the_streets():
    box = tile_box(0, 0)
    x, y = box.x0 + 100, box.y1 - 100
    house = shapely.box(x + 20, y - 20, x + 40, y + 20)
    where = floor.plan([street([(x, y - 90), (x, y + 90)])], [], [house])
    ground, roofs = floor.kinds(where, box)

    def at(east: float, north: float) -> tuple[int, bool]:
        row, col = int((box.y1 - north) / 0.5), int((east - box.x0) / 0.5)
        return int(ground[row, col]), bool(roofs[row, col])

    assert at(x + 1, y) == (floor.ROAD, False)
    assert at(x + 5, y) == (floor.PAVEMENT, False)
    assert at(x + 30, y) == (floor.PAVEMENT, True)
    assert at(x - 60, y) == (0, False)


@pytest.mark.parametrize("degrees", [0, 30, 90, 150])
def test_a_car_is_turned_as_it_was(degrees):
    angle = math.radians(degrees)
    side = 90
    rows, cols = np.mgrid[:side, :side] - side // 2
    along = (cols * math.cos(angle) - rows * math.sin(angle)) / METRE
    aside = (cols * math.sin(angle) + rows * math.cos(angle)) / METRE
    body = (abs(along) < 2.2) & (abs(aside) < 0.92)
    picture = np.full((side, side, 3), ASPHALT, dtype=np.uint8)
    picture[body] = (170, 30, 30)
    at_row, at_col = np.nonzero(body)
    box = [float(v) for v in (at_col.min(), at_row.min(), at_col.max() + 1, at_row.max() + 1)]
    # The model gives it twice, because its squares overlap.
    cars = overhead.cars_of((0, 0), picture, [(0.5, box), (0.4, [v + 1 for v in box])])
    assert len(cars) == 1
    assert abs(math.cos(cars[0].angle - angle)) > 0.98
    assert cars[0].colour == [170, 30, 30]
    assert cars[0].long == pytest.approx(4.4, abs=0.4)


def test_what_is_parked_stands_there_and_what_was_moving_does_not():
    x, y = ORIGIN[0] + 100, ORIGIN[1] - 100
    axes = props.Axes([street([(x, y - 90), (x, y + 90)])])
    north = math.pi / 2
    cars = [
        Car(x + 3.2, y, north, 4.4, 1.8, 0.5, [150, 40, 35]),
        Car(x + 1.2, y + 30, north, 4.4, 1.8, 0.5, [200, 200, 200]),
        Car(x + 3.2, y + 50, north, 2.1, 0.9, 0.5, [20, 20, 20]),
        Car(x + 30, y, north, 5.5, 2, 0.5, [200, 200, 200]),
    ]
    roof = shapely.STRtree([shapely.box(x + 25, y - 10, x + 35, y + 10)])
    square = shapely.box(x + 3, y + 60, x + 40, y + 90)
    cars.append(Car(x + 10, y + 70, north, 4.4, 1.8, 0.5, [200, 200, 200]))
    [parked] = props.photographed(cars, axes, roof, square)
    assert (parked.x, parked.y) == (x + 3.2, y)
    # It is on the right of who goes north, so it looks that way: half a turn from the south.
    assert abs(parked.angle) == pytest.approx(math.pi, abs=0.01)


def test_the_paints_keep_the_order_of_the_photograph_and_its_few_colours():
    greys = [[v, v, v] for v in range(40, 240, 2)]
    found = props.paints(np.array([*greys, [150, 45, 40], [50, 70, 130]]))
    light = props.PAINTS[found[: len(greys)]].mean(axis=1)
    assert (np.diff(light) >= 0).all()
    assert 0.3 < (light > 230).mean() < 0.42
    assert [tuple(props.PAINTS[i]) for i in found[len(greys) :]] == [(163, 39, 31), (36, 64, 110)]
    assert len(props.paints(np.zeros((0, 3)))) == 0


def test_only_the_shade_among_the_trees_turns_green():
    picture = np.zeros((4, 4, 3), dtype=np.float32)
    picture[:2], picture[2:] = (30, 36, 44), (205, 200, 190)
    done = floor.understory(picture, np.ones((4, 4), dtype=np.float32))
    red, green, blue = done[0, 0]
    assert green > red > blue
    assert (done[2:] == picture[2:]).all()


@pytest.mark.parametrize("elevation", [25, 34, 37, 45, 60])
def test_flat_ground_is_never_in_the_shade_and_that_behind_a_wall_is(elevation):
    heights = np.zeros((80, 80), dtype=np.float32)
    heights[:, 60:62] = 6
    # The sun is in the east, so the shadow goes west.
    shaded = floor.in_shade(heights, sunlight.Sun(90, elevation))
    assert shaded[40, 55:59].all()
    assert not shaded[40, 64:].any() and not shaded[40, :20].any()
