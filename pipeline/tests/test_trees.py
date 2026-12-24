import numpy as np
import pytest

from cordoba_pipeline import trees


def wood(crowns: list[tuple[int, int, float, float]], cells: int = 120) -> np.ndarray:
    """Plant heights with round crowns: column, row, height and radius in metres, on half-metre cells."""
    rows, cols = np.mgrid[:cells, :cells]
    tall = np.zeros((cells, cells))
    for col, row, height, radius in crowns:
        away = np.hypot(cols - col, rows - row) * 0.5
        tall = np.maximum(tall, np.where(away < radius, height * (1 - 0.35 * (away / radius) ** 2), 0))
    return tall


def test_every_crown_is_a_tree_with_its_height_and_width():
    found = trees.measure_crowns(wood([(30, 30, 12, 4), (80, 70, 6, 2)]), np.zeros((120, 120), dtype=bool))
    assert len(found) == 2
    tallest, other = found[np.argsort(-found[:, 2])]
    assert tallest == pytest.approx([30, 30, 12, 8], abs=1.2)
    assert other == pytest.approx([80, 70, 6, 4], abs=1)


def test_the_holes_of_a_crown_are_filled_without_widening_it():
    tall = wood([(60, 60, 6, 2)])
    tall[::3, ::3] = 0
    (_, _, _, width) = trees.measure_crowns(tall, np.zeros((120, 120), dtype=bool))[0]
    assert width == pytest.approx(4, abs=0.4)


def test_roofs_have_no_trees():
    blocked = np.zeros((120, 120), dtype=bool)
    blocked[:, :60] = True
    found = trees.measure_crowns(wood([(30, 30, 12, 4), (80, 70, 6, 2)]), blocked)
    assert found[:, 0].tolist() == [80]


def test_grass_and_cranes_are_not_trees():
    flat = np.full((120, 120), 0.4)
    assert len(trees.measure_crowns(flat, np.zeros((120, 120), dtype=bool))) == 0
    flat[50:54, 50:54] = 60
    assert len(trees.measure_crowns(flat, np.zeros((120, 120), dtype=bool))) == 0


def test_the_tall_and_thin_are_told_apart():
    height, width = np.array([12.0, 12.0, 4.0, 12.0]), np.array([3.0, 8.0, 1.0, 0.0])
    assert trees.slender(height, width).tolist() == [True, False, False, False]


LEAVES, PAVING, SHADE = (90, 110, 60), (165, 163, 158), (62, 60, 58)


def seen(*colours: tuple[int, int, int]) -> np.ndarray:
    """What the photo shows in a crown: the first colours, and paving in the rest of its nine points."""
    return np.array([[*colours, *[PAVING] * (9 - len(colours))]], dtype=np.float32)


def test_a_parasol_is_not_a_tree_and_a_bush_is():
    assert not trees.are_plants(seen(), np.array([2.4]))[0]
    assert not trees.are_plants(seen(LEAVES), np.array([2.4]))[0]
    assert trees.are_plants(seen(LEAVES, LEAVES), np.array([1.2]))[0]


def test_a_tall_tree_needs_less_to_be_believed():
    assert trees.are_plants(seen(LEAVES), np.array([12.0]))[0]
    assert trees.are_plants(seen(*[SHADE] * 9), np.array([12.0]))[0]
    assert not trees.are_plants(seen(), np.array([12.0]))[0]
    # Where there is no photo nothing can be said for it.
    assert not trees.are_plants(np.zeros((1, 9, 3)), np.array([12.0]))[0]


def test_the_colour_of_a_crown_is_that_of_its_leaves():
    assert trees.crown_colours(seen(LEAVES, LEAVES, LEAVES))[0].tolist() == list(LEAVES)
    assert trees.crown_colours(seen())[0].tolist() == [0, 0, 0]
