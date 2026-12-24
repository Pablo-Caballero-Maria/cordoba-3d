"""How a photograph of a façade is understood: how the camera was turned and where it was."""

import math

import numpy as np
import pytest
from scipy.spatial import KDTree

from cordoba_pipeline import anchor, camera
from cordoba_pipeline.anchor import Anchor, Front, Walls
from cordoba_pipeline.camera import Pose
from cordoba_pipeline.fronts import Edges
from cordoba_pipeline.lidar import CELL, Survey

ZOOM = 285.0
SPOT = (300_000.0, 4_190_000.0)


def turned(yaw: float, pitch: float, roll: float = 0.0) -> Pose:
    """A camera that looks at a wall turned some degrees to the right, up and to a side."""
    y, p, r = (math.radians(v) for v in (yaw, pitch, roll))
    right = np.array([math.cos(y), 0, -math.sin(y)])
    ahead = np.array([math.sin(y), 0, math.cos(y)])
    down = np.array([0.0, 1, 0])
    tilt = np.array([[1, 0, 0], [0, math.cos(p), math.sin(p)], [0, -math.sin(p), math.cos(p)]])
    lean = np.array([[math.cos(r), -math.sin(r), 0], [math.sin(r), math.cos(r), 0], [0, 0, 1]])
    turn = lean @ tilt
    return Pose(ZOOM, turn @ down, turn @ right, turn @ ahead, 1000)


def drawn(pose: Pose) -> np.ndarray:
    """The edges of the windows of a wall two metres and a half high and five away, as the camera sees them."""
    lines = []
    for left in np.arange(-6, 6, 1.7):
        for low in (0.2, 3.1):
            x, y = np.array([left, left + 1.1]), np.array([low, low + 1.6])
            corners = [
                (x[0], y[0], x[0], y[1]),
                (x[1], y[0], x[1], y[1]),
                (*(x[0], y[0]), *(x[1], y[0])),
                (x[0], y[1], x[1], y[1]),
            ]
            for ax, ay, bx, by in corners:
                px, py = pose.points(np.array([ax, bx]) / 6, (np.array([ay, by]) - 2.2) / 6, np.ones(2))
                if np.isfinite([*px, *py]).all():
                    lines.append((px[0], py[0], px[1], py[1]))
    return np.array(lines)


@pytest.mark.parametrize(("yaw", "pitch", "roll"), [(0, 0, 0), (25, 12, 1.5), (-35, 20, -1)])
def test_the_lines_of_the_houses_tell_how_the_camera_was_turned(yaw, pitch, roll):
    truth = turned(yaw, pitch, roll)
    found = camera.pose(drawn(truth))
    assert found is not None
    for name in ("down", "right", "ahead"):
        assert getattr(found, name) @ getattr(truth, name) > math.cos(math.radians(2.5))


def test_a_picture_without_lines_says_nothing():
    assert camera.pose(np.zeros((3, 4))) is None


def test_a_point_of_the_wall_comes_back_from_the_picture():
    pose = turned(20, 8)
    right, up, ahead = pose.rays(*pose.points(np.array([0.3]), np.array([0.4]), np.array([1.0])))
    assert (right / ahead)[0] == pytest.approx(0.3)
    assert (up / ahead)[0] == pytest.approx(0.4)


@pytest.fixture
def block() -> tuple[Walls, Survey]:
    """Three houses in a row, of 7, 10 and 4 metres, whose fronts look south to a street."""
    x, y = SPOT
    starts = np.array([(x + left, y) for left in (0.0, 8.0, 20.0)])
    ends = np.array([(x + right, y) for right in (8.0, 20.0, 27.0)])
    numbers = np.arange(3)
    walls = Walls(
        Edges(numbers, numbers * 0, numbers * 0, starts, ends), numbers, np.full(3, 100.0),
        np.array([107.0, 110.0, 104.0]), KDTree([(x + along, y - 6) for along in range(-40, 70, 2)]),
    )  # fmt: skip
    size = int(1000 / CELL)
    layers = np.full((3, size, size), np.nan, dtype=np.float32)
    layers[1] = 100.0
    survey = Survey({(int(x // 1000) + col, int(y // 1000) + row): layers.copy() for col in (-1, 0) for row in (-1, 0)})
    for (col, row), square in survey.squares.items():
        # The first row of a square is the northernmost.
        for left, right, height in ((0, 8, 107), (8, 20, 110), (20, 27, 104)):
            if (col, row) == (int(x // 1000), int(y // 1000)):
                rows, cols = slice(size - int(12 / CELL), size), slice(int(left / CELL), int(right / CELL))
                square[0, rows, cols], square[1, rows, cols] = height, np.nan
    return walls, survey


def scene(walls: Walls, pose: Pose, away: float, along: float) -> tuple[np.ndarray, np.ndarray]:
    """What the camera sees of the row of houses from some place in front of the second one, each of a colour."""
    front = anchor.fronts_of(walls, 1)[0]
    x, y = np.meshgrid(np.arange(640.0), np.arange(480.0))
    right, up, ahead = pose.rays(x, y)
    depth = np.where(ahead > 1e-3, ahead, np.nan)
    at, height = along + right / depth * away, 2.2 + up / depth * away
    kinds = np.full((480, 640), 10, dtype=np.uint8)
    picture = np.full((480, 640, 3), (130, 170, 230), dtype=np.uint8)
    assert front.start == pytest.approx(-6)
    for left, high, colour in ((-14, 7, (230, 225, 210)), (-6, 10, (180, 90, 60)), (6, 4, (220, 190, 120))):
        ends = {-14: -6, -6: 6, 6: 13}[left]
        house = (at >= left) & (at < ends) & (height >= 0) & (height < high)
        kinds[house], picture[house] = 2, colour
    kinds[height < 0] = 0
    kinds[~np.isfinite(at) & (up < 0)] = 0
    picture[kinds == 0] = (90, 90, 92)
    return picture, kinds


def test_the_skyline_tells_where_the_car_was(block):
    walls, survey = block
    pose = turned(8, 14)
    picture, kinds = scene(walls, pose, away=6.0, along=-1.5)
    found = anchor.anchor(picture, kinds, pose, walls, 1, survey)
    assert found is not None
    assert found.misfit < 0.6
    assert found.along == pytest.approx(-1.5, abs=0.5)
    assert found.away == pytest.approx(6.0, abs=0.6)
    assert found.up == pytest.approx(2.2, abs=0.3)


def test_a_place_that_does_not_fit_is_worse(block):
    walls, survey = block
    pose = turned(8, 14)
    picture, kinds = scene(walls, pose, away=6.0, along=-1.5)
    clues = anchor.read(picture, kinds, pose)
    roofs = anchor.roofs_around(survey, *SPOT)
    front = anchor.fronts_of(walls, 1)[0]
    assert clues is not None and roofs is not None
    good, moved = anchor.misfits(np.array([[6.0, -1.5, 2.2, 0], [6.0, 2.5, 2.2, 0]]), clues, front, roofs, walls.road)
    assert good < 0.45
    assert moved > good + 0.2


def test_the_joints_are_where_the_neighbours_begin(block):
    walls, _ = block
    front = anchor.fronts_of(walls, 1)[0]
    assert front.joints == pytest.approx([-14, -6, 6, 13])
    assert front.along == pytest.approx([1, 0])
    assert anchor.fronts_of(walls, 9) == []


def test_an_anchored_photograph_knows_where_every_point_is_seen():
    front = Front(np.zeros(2), np.array([1.0, 0]), np.array([0, -1.0]), -5, 5, 0, 7, np.array([-5.0, 5]))
    place = Anchor(front, turned(0, 0), away=5, along=1, up=2.2, turn=0, misfit=0.1)
    x, y = place.seen_at(np.array([1.0, 2.0]), np.array([2.2, 2.2]))
    assert x == pytest.approx([320, 320 + ZOOM / 5])
    assert y == pytest.approx([240, 240])


def test_without_the_sky_the_foot_of_the_wall_is_enough(block):
    walls, survey = block
    pose = turned(0, -6)
    picture, kinds = scene(walls, pose, away=5.0, along=0.0)
    # A tree over the roofs hides where they end.
    hidden = kinds.copy()
    hidden[: 480 // 3] = 8
    assert not (hidden == 10).any()
    found = anchor.anchor(picture, hidden, pose, walls, 1, survey)
    assert found is not None and found.alone
    assert found.away == pytest.approx(5.0, abs=0.6)
    assert found.along == pytest.approx(0, abs=1)


def test_a_doubtful_place_is_confirmed_by_its_outline(block):
    walls, survey = block
    pose = turned(0, 18)
    picture, kinds = scene(walls, pose, away=9.0, along=0.0)
    found = anchor.anchor(picture, kinds, pose, walls, 1, survey)
    assert found is not None and anchor.outlined(found, kinds)
    # Behind a hedge there is no building to be seen.
    hedge = np.where(kinds == anchor.BUILT, 8, kinds)
    assert not anchor.outlined(found, hedge)
    # The house goes on up over where its roof should be.
    assert not anchor.outlined(found, np.where(kinds == anchor.SKY, anchor.BUILT, kinds))
