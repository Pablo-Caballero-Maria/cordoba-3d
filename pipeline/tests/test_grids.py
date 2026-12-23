import numpy as np
import pytest
import shapely

from cordoba_pipeline import grids, lidar
from cordoba_pipeline.config import Box
from cordoba_pipeline.grids import Grid

BOX = Box(0, 0, 1000, 1000)


def hill(x: np.ndarray, y: np.ndarray) -> np.ndarray:
    """A bank three metres high that the coarse terrain knows nothing about."""
    return 100 + np.where(x > 500, 3.0, 0.0)


def survey(hidden: Box | None = None) -> lidar.Survey:
    steps = (np.arange(lidar.CELLS) + 0.5) * lidar.CELL
    x, y = np.meshgrid(steps, lidar.SIDE - steps)
    ground = hill(x, y).astype(np.float32)
    if hidden:
        ground[(x > hidden.x0) & (x < hidden.x1) & (y > hidden.y0) & (y < hidden.y1)] = np.nan
    nothing = np.full_like(ground, np.nan)
    return lidar.Survey({(0, 0): np.stack([nothing, ground, nothing])})


FLAT = Grid(np.full((200, 200), 101.0, dtype=np.float32), BOX, 5.0)


def test_the_terrain_takes_the_detail_of_the_survey():
    fine = grids.sharpen(FLAT, survey())
    assert fine.cell == grids.FINE
    assert fine.sample(np.array([480, 520]), np.array([500, 500])) == pytest.approx([100, 103], abs=0.05)


def test_under_a_building_the_ground_goes_on_as_around_it():
    fine = grids.sharpen(FLAT, survey(hidden=Box(600, 600, 640, 640)))
    assert fine.sample(620, 620)[0] == pytest.approx(103, abs=0.1)


def test_without_a_survey_the_terrain_stays_as_it_was():
    assert grids.sharpen(FLAT, lidar.Survey()) is FLAT


def test_the_river_has_a_bed_and_its_banks_stay_dry():
    river = shapely.box(0, 400, 1000, 500)
    water = grids.water_level(FLAT, river)
    bed = grids.dig(grids.sharpen(FLAT, survey()), water, river)
    level = water.sample(200, 450)[0]
    assert level == pytest.approx(101, abs=0.1)
    assert bed.sample(200, 450)[0] < level - 3
    assert bed.sample(200, 503)[0] >= level + 0.4
    assert bed.sample(200, 700)[0] == pytest.approx(100, abs=0.05)
