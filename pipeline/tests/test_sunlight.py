import numpy as np
import pytest

from cordoba_pipeline import sunlight
from cordoba_pipeline.sunlight import RIM, Relief, Sun


def block(height: float = 12.0, cells: int = 400) -> np.ndarray:
    """Level ground with a building of 20 x 20 m in the middle."""
    ground = np.zeros((cells + 2 * RIM, cells + 2 * RIM), dtype=np.float32)
    middle = len(ground) // 2
    ground[middle - 20 : middle + 20, middle - 20 : middle + 20] = height
    return ground


def photograph(heights: np.ndarray, sun: Sun, dark: float = 0.55) -> np.ndarray:
    """What a camera sees from above: grey ground, darker in the shadows."""
    shaded = sunlight.shade(heights, sun)[RIM:-RIM, RIM:-RIM] > 0
    noise = np.random.default_rng(3).normal(0, 3, shaded.shape)
    grey = np.where(shaded, 150 * dark, 150) + noise
    fine = np.repeat(np.repeat(grey, 2, axis=0), 2, axis=1)
    return np.clip(np.stack([fine] * 3, axis=-1), 0, 255).astype(np.uint8)


def test_the_shadow_is_opposite_to_the_sun_and_as_long_as_the_wall_is_tall():
    heights = block()
    depth = sunlight.shade(heights, Sun(90, 45))
    middle = len(heights) // 2
    row = depth[middle]
    # With the sun in the east at 45°, twelve metres of shadow to the west.
    assert row[middle - 20 - 22] > 0
    assert row[middle - 20 - 26] < 0
    assert row[middle + 20 + 4] < 0
    assert depth[middle - 24, middle] < 0


@pytest.mark.parametrize("sun", [Sun(98, 42), Sun(180, 60), Sun(225, 50)])
def test_the_sun_is_found_from_its_shadows(sun):
    heights = block()
    found, gap = sunlight.find_sun(heights, photograph(heights, sun))
    assert found.azimuth == pytest.approx(sun.azimuth, abs=6)
    assert found.elevation == pytest.approx(sun.elevation, abs=5)
    assert gap > 0.3


def test_the_shadow_disappears_and_the_rest_stays():
    heights, sun = block(), Sun(98, 42)
    before = photograph(heights, sun)
    nothing = np.zeros(heights.shape, dtype=bool)
    after = sunlight.remove(before, Relief(heights, nothing, heights > 1), sun).astype(float).mean(axis=2)
    depth = sunlight.shade(heights, sun)[RIM:-RIM, RIM:-RIM]
    shaded = np.asarray(np.kron(depth, np.ones((2, 2))), dtype=np.float32)
    assert before[shaded > 2].mean() < 90
    assert after[shaded > 2].mean() == pytest.approx(150, abs=12)
    assert after[shaded < -3].mean() == pytest.approx(150, abs=3)


def test_the_air_is_taken_away_and_can_be_put_back():
    colours = np.array([[[37, 47, 52], [129, 120, 111], [90, 100, 80]]], dtype=np.uint8)
    clear = sunlight.clear(colours)
    assert clear[0, 0].tolist() == [0, 0, 0]
    # Without the bluish light the terracotta is warmer.
    assert int(clear[0, 1, 0]) - int(clear[0, 1, 2]) > 129 - 111
    assert sunlight.through_air(clear[0, 1:]) == pytest.approx(colours[0, 1:], abs=1)
