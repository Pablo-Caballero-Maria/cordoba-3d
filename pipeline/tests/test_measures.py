"""What the photographs say of each façade, on the walls of the city."""

import numpy as np
import pytest
import shapely

from cordoba_pipeline import elevations, measures, tiles
from cordoba_pipeline.buildings import City, Cover, Owner, Style, Volume
from cordoba_pipeline.elevations import CELL, Elevation, Hole
from cordoba_pipeline.fronts import Face
from cordoba_pipeline.looks import Material, usual
from cordoba_pipeline.measures import Extra, Hang, Hung, Kind, Opened

WHITE, OCHRE, STONE = (240, 238, 230), (205, 150, 80), (150, 140, 128)
GLASS = {"bars": [0.1, 0.9], "cover": [0.1, 0.1, 0.7, 0.1], "rail": [0.7, 0.1, 0.1, 0.1]}


def hole(kind: str, left: float, right: float, low: float, high: float, leaf: int = 6, stripes=0.2, **told) -> Hole:
    leaves = [0.0] * 7
    leaves[leaf] = 1.0
    answers = {**GLASS, "leaf": leaves, **told}
    return Hole(kind, 0.7, left, right, low, high, [60, 50, 40], [*STONE], 3.0, stripes, answers)


def photograph(ref: str, holes: list[Hole], span: tuple[float, float] = (-5, 5), seen=None) -> Elevation:
    """A façade of ten metres by seven whose middle is where x = 5."""
    clear = np.ones((28, 60), dtype=bool) if seen is None else seen
    paint = np.full((70, 3), WHITE)
    paint[:9] = STONE
    return Elevation(
        ref, 0.3, [0.0, 2.2, 7.0], [5.0, 0.0], [1.0, 0.0], 0.0, list(span), holes,
        np.packbits(clear).tobytes().hex(), [28, 60], -7.5, paint.ravel().tolist(),
    )  # fmt: skip


@pytest.fixture
def city() -> City:
    """A house whose front goes from x = 0 to x = 10, and its neighbour."""
    owners = [Owner("mine", "residential", 1950, 1), Owner("next", "residential", 1950, 1)]
    volumes = []
    for owner, (left, right) in enumerate(((0, 10), (10, 16))):
        ring = shapely.Polygon([(left, 0), (right, 0), (right, 9), (left, 9)])
        volume = Volume(ring, owner, ground=0, base=0, top=7, floors=2, style=Style.PLASTER, cover=Cover.TERRACE)
        volume.faces = [np.array([Face.STREET, Face.BLANK, Face.YARD, Face.BLANK], dtype=np.uint8)]
        volumes.append(volume)
        owners[owner].look = usual(Style.PLASTER, 1)
    return City(owners=owners, volumes=volumes)


FRONT = [
    hole("door", -0.6, 0.6, 0.5, 2.4, leaf=0),
    hole("window", -4, -2.8, 1, 2.4, bars=[0.9, 0.1]),
    hole("window", 2.8, 4, 1.05, 2.4),
    *(hole("window", x - 0.6, x + 0.6, 4.4, 6) for x in (-3.4, 0, 3.45)),
    hole("balcony", -1.2, 1.2, 3.6, 4.7),
]


def test_the_openings_go_to_their_wall_and_in_line(city):
    said: list[str] = []
    assert measures.dress(city, [photograph("mine", FRONT)], said.append) == 1
    (front, *others) = city.volumes[0].measures
    assert (front.ring, front.corner) == (0, 0)
    assert front.openings is not None
    door = next(one for one in front.openings if one.kind == Kind.DOOR)
    # The car in front hid its foot.
    assert (door.middle, door.low) == (pytest.approx(5), 0.02)
    windows = sorted((one for one in front.openings if one.kind == Kind.WINDOW), key=lambda one: (one.low, one.left))
    assert len(windows) == 5
    assert windows[0].low == windows[1].low
    assert windows[0].extra & Extra.BARS and not windows[1].extra & Extra.BARS
    # The balcony was nearer the camera than the wall, and its door goes down to its floor.
    (balcony,) = front.hangs
    assert balcony.kind == Hang.IRON
    assert 1.9 < balcony.right - balcony.left < 2.4
    behind = next(one for one in front.openings if one.low > 3 and abs(one.middle - 5) < 0.1)
    assert behind.low == pytest.approx(balcony.low + 0.12)
    # The rest of the building is painted like its front.
    assert [band.top for band in front.bands] == [0.9, 600]
    assert [wall.openings for wall in others] == [None]
    assert others[0].bands == front.bands
    assert city.owners[0].look is not None and city.owners[0].look.layout is not None


def test_what_a_tree_hides_goes_on_like_the_rest(city):
    seen = np.ones((28, 60), dtype=bool)
    seen[12:, 38:] = False
    holes = [one for one in FRONT if one.kind == "window" and one.left < 2.9]
    measures.dress(city, [photograph("mine", holes, seen=seen)], lambda _: None)
    openings = city.volumes[0].measures[0].openings
    upstairs = sorted(one.middle for one in openings if one.low > 3)
    assert upstairs == pytest.approx([1.6, 5, 8.4], abs=0.1)


def test_a_wall_that_was_hardly_seen_keeps_its_own_windows(city):
    seen = np.zeros((28, 60), dtype=bool)
    seen[:, :14] = True
    assert measures.dress(city, [photograph("mine", FRONT[1:2], seen=seen)], lambda _: None) == 0
    assert measures.dress(city, []) == 0


def test_the_photograph_of_the_neighbour_also_counts(city):
    theirs = [hole("window", 6, 7.2, 4.4, 6), hole("window", 9, 10.2, 4.4, 6)]
    view = photograph("mine", [*FRONT, *theirs])
    view.size, view.clear = [28, 80], np.packbits(np.ones((28, 80), dtype=bool)).tobytes().hex()
    assert measures.dress(city, [view], lambda _: None) == 2
    (front, *_) = city.volumes[1].measures
    assert front.openings is not None
    assert [one.left for one in sorted(front.openings, key=lambda one: one.left)] == pytest.approx([1, 4])
    # But not to say how it is painted.
    assert front.bands == []


def test_stripes_of_paint_are_told_from_dirt():
    rng = np.random.default_rng(1)
    paint = np.array([STONE] * 8 + [OCHRE] * 25 + [WHITE] * 3 + [OCHRE] * 25, dtype=float)
    paint = np.clip(paint + rng.normal(size=paint.shape) * 4, 0, 255)
    paint[40:46] = -1
    found = measures.bands(paint, Material.PLASTER)
    assert [band.top for band in found] == [0.8, 3.3, 3.6, 600]
    for band, colour in zip(found, (STONE, OCHRE, WHITE, OCHRE), strict=True):
        assert np.abs(np.array(band.colour) - colour).max() < 6
    assert measures.bands(np.full((40, 3), -1.0), Material.PLASTER) == []


def test_the_slabs_of_a_brick_building_are_rendered():
    paint = np.array([(170, 95, 70)] * 20 + [WHITE] * 4 + [(170, 95, 70)] * 20)
    found = measures.bands(paint, Material.BRICK)
    assert [band.material for band in found] == [Material.BRICK, Material.PLASTER, Material.BRICK]


@pytest.mark.parametrize(
    ("one", "kind"),
    [
        (hole("door", 0, 1, 0, 2.2, leaf=0), Kind.DOOR),
        (hole("door garage door", 0, 2.8, 0.1, 2.4, leaf=3), Kind.GARAGE),
        (hole("window shop window", 0, 3, 0.4, 2.6, leaf=4), Kind.SHOP),
        (hole("shop window", 0, 1.2, 1, 2.3, leaf=6), Kind.WINDOW),
        (hole("door", 0, 1, 3.4, 5.6, leaf=0), Kind.WINDOW),
        (hole("window", 0, 1.1, 0.1, 2.3, leaf=2), Kind.DOOR),
    ],
)
def test_what_an_opening_is(one, kind):
    assert measures.kind_of(one, 3.2) == kind


def test_what_is_nearly_in_line_is_put_in_line():
    found = measures.aligned(np.array([1.0, 5.0, 1.08, 1.05, 5.1]), 0.12)
    assert found.tolist() == pytest.approx([1.05, 5.05, 1.05, 1.05, 5.05])
    assert len(measures.aligned(np.zeros(0), 0.1)) == 0


def test_two_openings_never_overlap():
    big, small = Opened(0, 2, 0, 2), Opened(1.5, 3, 1, 1.9)
    awning = Hung(0, 2, 2.0, 3.0, Hang.AWNING, 0.8, OCHRE)
    balcony = Hung(0, 2, 1.5, 2.5, Hang.IRON, 0.45, OCHRE)
    openings, hangs = measures.tidy([small, big], [awning, balcony])
    assert openings == [big]
    assert awning in hangs and awning.low == balcony.high


def test_one_rectangle_for_each_opening():
    built = np.ones((400, 400), dtype=bool)
    built[:, 300:] = False
    found = [
        ("window", 0.5, [100.0, 100, 160, 180]),
        ("window", 0.4, [94.0, 94, 166, 186]),
        ("balcony", 0.4, [80.0, 140, 180, 190]),
        ("door", 0.5, [310.0, 100, 350, 200]),
        ("window", 0.6, [0.0, 0, 390, 390]),
    ]
    kept = elevations.sift(found, built)
    assert [(kind, box[0]) for kind, _, box in kept] == [("window", 100), ("balcony", 80)]
    assert elevations.overlap([0, 0, 2, 2], [1, 0, 3, 2]) == (pytest.approx(1 / 3), pytest.approx(0.5))


def test_the_measures_travel_in_records_of_sixteen_bytes(city):
    measures.dress(city, [photograph("mine", FRONT)], lambda _: None)
    arrays = tiles.measures(city.volumes)
    openings, hangs = arrays["measureCount"].reshape(-1, 2).T
    assert arrays["measureCorner"].tolist() == [0, 2]
    assert openings.tolist() == [7, 0] and hangs.tolist() == [1, 0]
    records = arrays["measures"].reshape(-1, 16)
    assert len(records) == 3 + 6 + 1 + 3
    assert records[0, :4].tolist() == [*STONE, Material.PLASTER]
    tops = records[2].copy().view("<u2")
    assert tops[:3].tolist() == [90, 60000, 0]
    door = next(row for row in records[3:9] if row[8] & 15 == Kind.DOOR)
    left, low, width, height = (door[:8].copy().view("<u2") / 100).tolist()
    assert (left, low, width, height) == (pytest.approx(4.4), 0.02, pytest.approx(1.2), pytest.approx(2.38))
    assert tiles.measures([])["measures"].size == 0


def test_the_cells_are_the_ones_the_client_expects():
    # Whoever changes this must measure the photographs again.
    assert CELL == 0.25


@pytest.mark.parametrize(
    ("rail", "stripes", "kind"),
    [
        ([0.7, 0.1, 0.1, 0.1], 0.02, Hang.IRON),
        # The edge of the floor looks like a parapet, but there are bars over it.
        ([0.2, 0.45, 0.1, 0.25], 0.15, Hang.IRON),
        ([0.2, 0.45, 0.1, 0.25], 0.04, Hang.SOLID),
        ([0.02, 0.85, 0.03, 0.1], 0.1, Hang.SOLID),
    ],
)
def test_a_parapet_has_nothing_like_bars(rail, stripes, kind):
    view = photograph("mine", [])
    found = measures.hung(hole("balcony", -1, 1, 3.4, 4.5, rail=rail, stripes=stripes), view, 3.5)
    assert found is not None and found.kind == kind


def test_each_stripe_of_paint_has_to_stand_out_more_than_the_last():
    paint = np.full((120, 3), WHITE)
    paint[:10] = STONE
    paint[110:] = OCHRE
    assert len(measures.bands(paint, 0)) == 3
    # Light and dirt.
    for row in range(20, 100, 10):
        paint[row : row + 4] = np.array(WHITE) - (14, 17, 24)
    assert len(measures.bands(paint, 0)) == 3


def test_whoever_was_not_measured_takes_the_windows_of_the_house_next_door(city):
    # Its front was not photographed, and the photograph of the other shows nothing of it.
    measures.dress(city, [photograph("mine", FRONT, span=(-5, 5), seen=np.ones((28, 40), dtype=bool))], lambda _: None)
    mine, beside = (owner.look for owner in city.owners)
    assert mine is not None and beside is not None and mine.layout is not None
    assert beside.layout == mine.layout


def test_but_not_those_of_another_time(city):
    city.owners[1].year = 2010
    measures.dress(city, [photograph("mine", FRONT, seen=np.ones((28, 40), dtype=bool))], lambda _: None)
    look = city.owners[1].look
    assert look is not None and look.layout is None


def test_a_front_in_the_shade_is_as_light_as_its_building():
    paint = np.full((40, 3), -1.0)
    paint[5:] = (175, 163, 150)
    paint[30:] = (120, 110, 98)
    light = measures.lit(paint, (228, 214, 190))
    assert light[10].min() > 180 and (light[:5] == -1).all()
    # What is darker than the rest of the wall still is.
    assert light[35].max() < light[10].min()
    # A brick wall is not a white one in the shade, and nothing gets darker.
    brick = np.full((40, 3), (150.0, 80.0, 60.0))
    assert (measures.lit(brick, (235, 235, 230)) == brick).all()
    assert (measures.lit(np.full((40, 3), 230.0), (150, 150, 150)) == 230).all()
