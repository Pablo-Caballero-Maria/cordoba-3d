import numpy as np
import pytest
import shapely

from cordoba_pipeline import buildings, planes
from cordoba_pipeline.buildings import Cover, Style, Volume
from cordoba_pipeline.catastro import Building


def owner(use: str = "residential", year: int = 1975, dwellings: int = 10) -> Building:
    return Building(ref="1", use=use, year=year, dwellings=dwellings, ruin=False)


def volume(polygon: shapely.Polygon, top: float = 10.0) -> Volume:
    return Volume(polygon, owner=0, ground=0, base=0, top=top, floors=3, style=Style.PLASTER, cover=Cover.TERRACE)


def test_the_lidar_height_is_used_when_it_fits_the_floors():
    assert buildings.choose_height(3, 10.4, "residential") == 10.4


@pytest.mark.parametrize("measured", [0.0, 2.0, 60.0])
def test_an_unbelievable_height_gives_way_to_the_floors(measured):
    assert buildings.choose_height(3, measured, "residential") == buildings.expected_height(3)


def test_a_one_floor_warehouse_may_be_tall():
    assert buildings.choose_height(1, 14.0, "industrial") == 14.0
    assert buildings.choose_height(1, 14.0, "residential") == buildings.expected_height(1)


@pytest.mark.parametrize(
    ("building", "floors", "area", "old", "style"),
    [
        (owner("industrial"), 1, 900, False, Style.INDUSTRIAL),
        (owner(year=1900), 2, 120, True, Style.WHITEWASHED),
        (owner("publicServices", 1700), 2, 900, True, Style.STONE),
        (owner("office", 2005), 6, 800, False, Style.GLASS),
        (owner(dwellings=1, year=1990), 2, 130, False, Style.VILLA),
        (owner(year=1975), 7, 400, False, Style.BRICK),
        (owner(year=2010), 7, 400, False, Style.MODERN),
    ],
)
def test_the_facade_follows_the_use_the_year_and_the_quarter(building, floors, area, old, style):
    assert buildings.choose_style(building, floors, area, old) == style


def test_an_earthy_roof_of_the_old_town_is_of_tiles():
    clay, white = np.array([170, 140, 115]), np.array([210, 208, 205])
    assert buildings.choose_cover(clay, Style.WHITEWASHED, 2, 150, True) == (Cover.TILES, True)
    assert buildings.choose_cover(white, Style.WHITEWASHED, 2, 150, True) == (Cover.TERRACE, False)


def test_a_measured_slope_is_tiled_unless_it_is_white_or_large_and_grey():
    clay, white, grey = (np.array(colour) for colour in ([190, 130, 95], [252, 252, 252], [150, 150, 152]))
    assert buildings.measured_cover(clay, Style.WHITEWASHED, 60, True) == Cover.TILES
    assert buildings.measured_cover(white, Style.WHITEWASHED, 60, True) == Cover.TERRACE
    assert buildings.measured_cover(grey, Style.WHITEWASHED, 60, True) == Cover.TILES
    assert buildings.measured_cover(grey, Style.INDUSTRIAL, 400, True) == Cover.METAL


@pytest.mark.parametrize(
    ("colour", "expected"),
    [("#a08060", (160, 128, 96)), ("#5050ff", None), ("red", None), (None, None)],
)
def test_only_believable_roof_colours_are_taken_from_osm(colour, expected):
    assert buildings._hex(colour) == expected


def test_a_volume_inside_a_taller_one_is_dropped():
    big, small = volume(shapely.box(0, 0, 20, 20), top=15), volume(shapely.box(5, 5, 10, 10), top=9)
    assert buildings.drop_buried([big, small]) == [big]


def test_a_tower_over_a_lower_roof_stays():
    big, tower = volume(shapely.box(0, 0, 20, 20), top=9), volume(shapely.box(5, 5, 10, 10), top=15)
    assert len(buildings.drop_buried([big, tower])) == 2


def _plane(area: float, slope: float, height: float) -> planes.Plane:
    side = area / 10
    x, y = np.array([0, side, 0, side]), np.array([0, 0, 10, 10])
    samples = planes.Samples(x, y, height + slope * x, np.zeros(4, dtype=bool))
    return planes.Plane(shapely.box(0, 0, side, 10), samples, slope, 0.0, height)


def test_a_block_with_a_flat_roof_has_no_tiled_corners():
    terrace, aerial = _plane(200, 0.0, 20), _plane(30, 0.4, 21)
    buildings._level_blocks([terrace, aerial], lambda _: True)
    assert aerial.is_flat


def test_the_slopes_of_a_house_and_of_a_tiled_block_stay():
    house, tiled = _plane(30, 0.4, 6), [_plane(120, 0.4, 20), _plane(120, 0.4, 20)]
    buildings._level_blocks([_plane(200, 0.0, 6), house], lambda _: True)
    buildings._level_blocks(tiled, lambda _: True)
    assert not house.is_flat
    assert not any(plane.is_flat for plane in tiled)


def test_stepped_terraces_are_not_a_slope():
    strip, sheds = _plane(40, 0.6, 20), _plane(300, 0.2, 20)
    buildings._level_blocks([strip, sheds], lambda _: False)
    assert strip.is_flat
    assert not sheds.is_flat


def test_a_wall_in_a_yard_is_not_a_little_steep_roof():
    wedge, shed, steeple = _plane(12, 1.5, 3), _plane(12, 0.4, 3), _plane(60, 1.5, 6)
    buildings._level_blocks([wedge, shed, steeple], lambda _: True)
    assert [plane.is_flat for plane in (wedge, shed, steeple)] == [True, False, False]


def test_a_party_wall_is_drawn_only_if_one_end_of_it_sticks_out():
    # Two equal houses, and one behind them that is half a metre wider.
    houses = [volume(shapely.box(0, 0, 10, 8)), volume(shapely.box(10, 0, 20, 8)), volume(shapely.box(-0.5, 8, 20, 16))]
    every = [0, 1, 2]
    buildings.hide_party_walls(houses, every)

    def walls(index: int) -> dict[tuple[float, float], float]:
        points = np.asarray(houses[index].polygon.exterior.coords)
        middles = (points[:-1] + points[1:]) / 2
        return {(x, y): top for (x, y), top in zip(middles.tolist(), houses[index].hidden[0], strict=True)}

    assert walls(0)[10, 4] == 10
    assert walls(2)[9.75, 8] == 10
    buildings.show_corners(houses, every)
    assert walls(0)[10, 4] == 10
    assert walls(0)[5, 8] == 10
    assert walls(2)[9.75, 8] == 0
