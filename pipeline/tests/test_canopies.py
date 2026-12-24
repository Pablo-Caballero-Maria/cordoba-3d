"""The roofs the laser saw where no map has a building."""

import numpy as np
import pytest
import shapely

from cordoba_pipeline import canopies
from cordoba_pipeline.buildings import Style
from cordoba_pipeline.canopies import Canopy
from cordoba_pipeline.config import Box, tile_box


def test_a_ragged_patch_becomes_the_rectangle_it_was():
    cells = np.zeros((60, 90), dtype=bool)
    cells[10:40, 10:80] = True
    cells[10:12, 30:34] = cells[36:40, 60:62] = False
    outline = canopies.shape_of(cells)
    assert outline is not None
    assert len(outline.exterior.coords) == 5
    assert outline.area == pytest.approx(30 * 70, rel=0.06)


def test_an_elbow_keeps_its_shape():
    cells = np.zeros((70, 70), dtype=bool)
    cells[5:60, 5:20] = cells[45:60, 5:65] = True
    outline = canopies.shape_of(cells)
    assert outline is not None
    assert outline.area == pytest.approx(cells.sum(), rel=0.12)


def test_a_cover_stands_on_posts_inside_it():
    narrow, wide = shapely.box(0, 0, 30, 3), shapely.box(0, 0, 30, 18)
    assert len(canopies.posts(narrow)) == 5
    assert len(canopies.posts(wide)) == 5 * 3
    assert all(wide.contains(post) for post in canopies.posts(wide))


def test_a_cover_can_be_walked_under_and_a_building_cannot():
    shape = shapely.box(0, 0, 12, 6)
    cover, *posts = canopies._pieces(Canopy(shape, 100, 104, (90, 90, 95)), 7)
    assert cover.floating and cover.base > 103
    assert posts and all(post.top == cover.base and not post.floating for post in posts)
    [walled] = canopies._pieces(Canopy(shape, 100, 111, (180, 120, 90), walled=True), 7)
    assert (walled.floating, walled.floors, walled.style) == (False, 3, Style.PLASTER)


def test_a_roof_between_two_tiles_is_cut_at_their_edge():
    box = tile_box(0, 0)
    parts = canopies.cut(shapely.box(box.x1 - 10, box.y1 - 30, box.x1 + 20, box.y1 - 20))
    assert sorted(round(part.area) for part in parts) == [100, 200]


class Flat:
    """A survey of level ground with some roofs on it."""

    def __init__(self, box: Box, roofs: list[tuple[shapely.Polygon, float]]) -> None:
        self.box, self.roofs = box, roofs

    def covers(self, _bounds) -> bool:
        return True

    def window(self, bounds):
        from cordoba_pipeline.lidar import CELL, Window

        x0, y0, x1, y1 = (round(v / CELL) * CELL for v in bounds)
        gx, gy = np.meshgrid(np.arange(x0, x1, CELL) + CELL / 2, np.arange(y1, y0, -CELL) - CELL / 2)
        roof = np.full(gx.shape, np.nan, dtype=np.float32)
        for shape, height in self.roofs:
            roof[shapely.contains_xy(shape, gx, gy)] = height
        # One cell in ten got no point.
        roof[np.random.default_rng(1).random(roof.shape) < 0.1] = np.nan
        return Window(Box(x0, y0, x1, y1), roof, np.zeros_like(roof), np.full_like(roof, np.nan))


def test_only_what_has_no_building_is_added(monkeypatch):
    box = tile_box(0, 0)
    x, y = box.x0 + 200, box.y1 - 200
    known, shelter, hall, deck = (
        shapely.box(x + dx, y, x + dx + 20, y + 12) for dx in (0, 40, 80, 120)
    )  # fmt: skip
    survey = Flat(box, [(known, 9.0), (shelter, 3.5), (hall, 9.0), (deck, 9.0)])

    class Level:
        def __init__(self) -> None:
            self.survey, self.terrain = survey, self

        def sample(self, xs, _ys):
            return np.zeros(len(xs))

    class Grey:
        def __init__(self, _tile) -> None: ...

        def roof(self, _polygon):
            return np.array([120, 120, 122])

    monkeypatch.setattr(canopies, "Photo", Grey)
    rails = shapely.LineString([(x + 130, y - 50), (x + 130, y + 50)])
    canopies._shared.update(
        heights=Level(), prints=[known], tree=shapely.STRtree([known]), open=rails,
    )  # fmt: skip
    try:
        found = sorted(canopies._job((0, 0)), key=lambda one: one.polygon.centroid.x)
    finally:
        canopies._shared.clear()
    assert [one.walled for one in found] == [False, True, False]
    assert [round(one.top - one.ground, 1) for one in found] == [3.5, 9.0, 9.0]
    assert found[1].polygon.intersection(hall).area > 0.9 * hall.area
