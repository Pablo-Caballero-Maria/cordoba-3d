"""What is measured in the view of a façade."""

import numpy as np
import pytest

from cordoba_pipeline import elevations
from cordoba_pipeline.anchor import Anchor, Front
from cordoba_pipeline.camera import Pose
from cordoba_pipeline.elevations import View

WALL, STONE = (225, 220, 210), (120, 110, 100)
SCALE = 40


@pytest.fixture
def view() -> View:
    """A wall of ten metres by seven with a plinth of one, seen from the front."""
    front = Front(np.zeros(2), np.array([1.0, 0.0]), np.array([0.0, -1.0]), 0.0, 10.0, 0.0, 7.0, np.zeros(0))
    pose = Pose(200, np.array([0.0, -1.0, 0.0]), np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.0, 1.0]), 1.0)
    picture = np.zeros((8 * SCALE, 10 * SCALE, 3), dtype=np.uint8)
    picture[:] = WALL
    picture[7 * SCALE :] = STONE
    built = np.ones(picture.shape[:2], dtype=bool)
    built[:SCALE] = False
    return View(Anchor(front, pose, 7.0, 5.0, 2.2, 0.0, 0.3), "one", picture, built, 0.0, 8.0, SCALE)


def test_the_paint_is_not_read_between_balconies(view):
    balcony = ("balcony", 0.8, [1.0 * SCALE, 3 * SCALE, 9.0 * SCALE, 4 * SCALE])
    view.picture[3 * SCALE : int(4.4 * SCALE)] = (90, 70, 40)
    paint = np.array(
        elevations._paint(view, elevations._bare(view, [balcony]), 95.0, np.zeros(2)),
    ).reshape(-1, 3)
    assert len(paint) == 70
    assert (paint[42:48] == -1).all()
    assert (paint[2:8] >= 0).all()
    assert (paint[12:30] >= 0).all()
    assert paint[5].sum() < paint[20].sum()


def test_bars_change_from_side_to_side_and_a_parapet_does_not(view):
    box = [2.0 * SCALE, 3.0 * SCALE, 4.0 * SCALE, 4.0 * SCALE]
    assert elevations._stripes(view, box) < 0.01
    view.picture[3 * SCALE : 4 * SCALE, ::6] = 30
    assert elevations._stripes(view, box) > 0.1


def test_a_long_balcony_is_looked_at_in_three_places(view):
    assert len(elevations.closer(view, [0, 100, 1.5 * SCALE, 140])) == 1
    areas = elevations.closer(view, [0, 100, 8 * SCALE, 140])
    assert [round(x0 / SCALE, 1) for x0, *_ in areas] == [0, 2.9, 5.8]
    # As much of it as there is.
    assert elevations._crop(view, (-50, -50, 5000, 5000)).size == (10 * SCALE, 8 * SCALE)
