import numpy as np
import pytest
import shapely
from shapely.geometry import Polygon

from cordoba_pipeline import roofs


def oriented(polygon: Polygon) -> Polygon:
    return shapely.geometry.polygon.orient(polygon)


def ridge(roof: roofs.Roof) -> float:
    return roof.rise


def test_a_square_gets_a_pyramid():
    roof = roofs.build(oriented(shapely.box(0, 0, 10, 10)), slope=0.5)
    assert ridge(roof) == pytest.approx(2.5, abs=0.01)
    assert len(roof.triangles) == 4


def test_a_rectangle_gets_a_hipped_roof_with_a_ridge():
    roof = roofs.build(oriented(shapely.box(0, 0, 20, 8)), slope=0.5)
    assert ridge(roof) == pytest.approx(2.0, abs=0.01)
    top = roof.points[roof.points[:, 2] > 1.9]
    assert np.ptp(top[:, 0]) == pytest.approx(12, abs=0.1)


def test_party_walls_end_in_gables():
    box = oriented(shapely.box(0, 0, 20, 8))
    ring = np.asarray(box.exterior.coords)[:-1]
    ends = np.array([abs(a[0] - b[0]) < 1e-9 for a, b in zip(ring, np.roll(ring, -1, axis=0), strict=True)])
    roof = roofs.build(box, [ends], slope=0.5)
    top = roof.points[roof.points[:, 2] > 1.9]
    assert np.ptp(top[:, 0]) == pytest.approx(20, abs=0.1)


@pytest.mark.parametrize(
    "polygon",
    [
        Polygon([(0, 0), (20, 0), (20, 8), (8, 8), (8, 20), (0, 20)]),
        Polygon([(0, 0), (30, 0), (30, 10), (20, 10), (20, 25), (10, 25), (10, 10), (0, 10)]),
        Polygon([(0, 0), (24, 0), (24, 24), (0, 24)], [[(8, 8), (16, 8), (16, 16), (8, 16)]]),
        Polygon([(0, 0), (12, 1), (15, 9), (7, 14), (-2, 8)]),
    ],
    ids=["L", "T", "courtyard", "irregular"],
)
def test_the_roof_covers_the_whole_footprint(polygon):
    polygon = oriented(polygon)
    roof = roofs.build(polygon)
    assert np.abs(roofs._areas(roof.points, roof.triangles)).sum() == pytest.approx(polygon.area, rel=0.02)
    assert roof.points[:, 2].min() >= 0


def test_a_deep_building_is_flat_on_top():
    roof = roofs.build(oriented(shapely.box(0, 0, 60, 60)), slope=0.4, limit=5)
    assert ridge(roof) == pytest.approx(2.0, abs=0.01)


def test_a_block_without_free_walls_has_no_slope():
    with pytest.raises(roofs.RoofError):
        roofs.build(oriented(shapely.box(0, 0, 9, 9)), [np.ones(4, dtype=bool)])
