import numpy as np
import pytest
import shapely

from cordoba_pipeline import buildings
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
