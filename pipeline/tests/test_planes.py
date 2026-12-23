import numpy as np
import pytest
import shapely

from cordoba_pipeline import planes
from cordoba_pipeline.planes import Plane, Samples

HOUSE = shapely.box(0, 0, 12, 10)
RIDGE = 5.0


def read(height) -> list[Plane]:
    """The planes of the house when its roof has the height a function says."""
    steps = [np.arange(0.25, side, 0.5) for side in (12, 10)]
    x, y = (values.ravel() for values in np.meshgrid(*steps))
    noise = np.random.default_rng(2).normal(0, 0.03, len(x))
    return planes.read(HOUSE, Samples(x, y, height(x, y) + noise, np.zeros(len(x), dtype=bool)))


def test_a_gabled_roof_is_two_slopes_that_share_their_walls():
    found = read(lambda x, y: 110 - 0.4 * np.abs(y - RIDGE))
    slopes = [plane for plane in found if not plane.is_flat]
    assert len(slopes) == 2
    assert sorted(round(plane.b, 1) for plane in slopes) == [-0.4, 0.4]
    assert len(planes.groups(slopes)) == 1
    assert planes.outline(slopes).area == pytest.approx(HOUSE.area)


def test_a_tower_on_a_terrace_is_a_volume_of_its_own():
    found = read(lambda x, y: np.where(x > 8, 113.0, 110.0))
    assert sorted(round(plane.c) for plane in found) == [110, 113]
    assert all(plane.is_flat for plane in found)
    assert len(planes.groups(found)) == 2


def test_the_pieces_cover_the_footprint_without_overlapping():
    found = read(lambda x, y: np.where(y > 4, 109.0, 106.0))
    assert sum(plane.polygon.area for plane in found) == pytest.approx(HOUSE.area)
    assert shapely.union_all([plane.polygon for plane in found]).area == pytest.approx(HOUSE.area)


def test_a_step_between_two_slopes_is_closed_by_a_wall():
    found = read(lambda x, y: np.where(y > RIDGE, 110.8, 110) - 0.4 * np.abs(y - RIDGE))
    shape = planes.outline(found)
    roof = planes.mesh(shape, found, min(plane.eaves for plane in found))
    a, b, c = (roof.points[roof.triangles[:, i]] for i in range(3))
    normal = np.cross(b - a, c - a)
    upright = np.abs(normal[:, 2]) < 1e-6
    assert upright.any()
    # The flat faces look up, and seen from above they fill the outline.
    assert (normal[~upright][:, 2] > 0).all()
    assert normal[:, 2].sum() / 2 == pytest.approx(shape.area)


def test_a_flattened_piece_stays_at_the_height_most_of_it_has():
    slope = max(read(lambda x, y: 110 - 0.4 * np.abs(y - RIDGE)), key=lambda plane: plane.slope)
    assert slope.slope == pytest.approx(0.4, abs=0.05)
    slope.flatten()
    assert slope.is_flat
    assert slope.c == pytest.approx(109, abs=0.1)


def test_a_slope_that_runs_away_from_what_was_measured_is_noticed():
    middle = np.linspace(5, 7, 40)
    seen = Samples(middle, np.full(40, 5.0), 110 + middle, np.zeros(40, dtype=bool))
    # It was only seen in the middle, and its plane goes on to the corners.
    assert Plane(HOUSE, seen, a=1.0, c=110.0).overshoot == pytest.approx(5, abs=0.2)
    assert Plane(shapely.box(5, 0, 7, 10), seen, a=1.0, c=110.0).overshoot < 0.2


def test_a_footprint_keeps_its_courtyards_and_not_the_slivers_of_a_cut():
    ring = shapely.box(0, 0, 20, 20).exterior.coords
    courtyard = [(5, 5), (9, 5), (9, 9), (5, 9)]
    sliver = [(12, 12), (12.6, 12), (12, 12.4)]
    footprint = planes.solid(shapely.Polygon(ring, [courtyard, sliver]))
    assert footprint.area == pytest.approx(400 - 16)
    assert footprint.exterior.is_ccw
    assert [hole.is_ccw for hole in footprint.interiors] == [False]
