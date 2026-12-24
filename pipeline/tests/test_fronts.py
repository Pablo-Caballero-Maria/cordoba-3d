"""Doors, signs, street names and what every wall looks at."""

import numpy as np
import pytest
import shapely

from cordoba_pipeline import addresses, foliage, fronts, ground, landmarks, looks, materials
from cordoba_pipeline.addresses import Portal
from cordoba_pipeline.buildings import City, Cover, Owner, Style, Volume
from cordoba_pipeline.fronts import Face, Trade
from cordoba_pipeline.ground import Street, Way
from cordoba_pipeline.osm import Feature, Osm


def house(x: float, owner: int, width: float = 10) -> Volume:
    """A house 10 m deep whose south wall is on y = 0."""
    ring = shapely.Polygon([(x, 0), (x + width, 0), (x + width, 10), (x, 10)])
    return Volume(ring, owner=owner, ground=0, base=0, top=7, floors=2, style=Style.WHITEWASHED, cover=Cover.TERRACE)


def street(name: str, y: float) -> Street:
    line = shapely.LineString([(-50, y), (80, y)])
    return Street(Way.RESIDENTIAL, line, 5.0, 2, 0, False, False, False, 0, name, {})


@pytest.fixture
def city() -> City:
    """Two houses side by side, with a street to the south."""
    owners = [Owner("left", "residential", 1900, 1), Owner("right", "residential", 1950, 2)]
    city = City(owners=owners, volumes=[house(0, 0), house(10, 1)])
    for volume in city.volumes:
        faces = fronts.classify(city.volumes, [volume.owner], [street("", -5).line], [])
        volume.faces = [faces]
    return city


def test_a_wall_looks_at_the_street_or_at_its_neighbour(city):
    left, right = (dict(zip("SENW", v.faces[0].tolist(), strict=True)) for v in city.volumes)
    assert left["S"] == right["S"] == Face.STREET
    assert left["E"] == right["W"] == Face.BLANK


def test_a_roof_on_posts_hides_no_front(city):
    def of_a_canopy(x0: float, y0: float, x1: float, y1: float, base: float) -> Volume:
        volume = house(0, 2)
        volume.polygon, volume.base, volume.top = shapely.box(x0, y0, x1, y1), base, 3.4
        volume.floating = base > 0
        return volume

    roof, post = of_a_canopy(1, -4, 9, -0.2, 3), of_a_canopy(4.9, -0.6, 5.1, -0.4, 0)
    faces = fronts.classify([*city.volumes, roof, post], [0], [street("", -5).line], [])
    assert dict(zip("SENW", faces.tolist(), strict=True))["S"] == Face.STREET


def test_a_wall_under_its_own_roof_is_indoors(city):
    nave = house(0, 0)
    nave.polygon, nave.base, nave.floating = shapely.box(0, -20, 10, -0.2), 5, True
    faces = fronts.classify([*city.volumes, nave], [0], [street("", -5).line], [])
    assert dict(zip("SENW", faces.tolist(), strict=True))["S"] != Face.STREET


def test_portals_go_to_the_front_of_their_building_with_the_name_of_the_map(city):
    portals = [Portal("left", 3, 1, 7, "Calle Capitan Galan")]
    placed = fronts.Fronts(city).add_portals(portals, [street("Calle Capitán Galán", -5)])
    assert placed == 1
    (door,) = city.volumes[0].doors
    assert (door.corner, door.number, door.text) == (0, 7, "Calle Capitán Galán")
    assert door.along == pytest.approx(3)
    # Nobody lives in a house without a door.
    (other,) = city.volumes[1].doors
    assert (other.number, other.along) == (0, pytest.approx(5))


def test_a_sign_hangs_on_the_nearest_front(city):
    nodes = [
        Feature(1, {"amenity": "pharmacy", "name": "Farmacia Sol"}, shapely.Point(14, 2)),
        Feature(2, {"amenity": "bench", "name": "Un banco"}, shapely.Point(5, 1)),
        Feature(3, {"shop": "yes", "name": "Demasiado lejos"}, shapely.Point(5, -90)),
    ]
    assert fronts.Fronts(city).add_signs(Osm(nodes=nodes, lines=[], areas=[])) == 1
    (sign,) = city.volumes[1].signs
    assert (sign.text, sign.trade) == ("Farmacia Sol", Trade.PHARMACY)


@pytest.mark.parametrize(
    ("tags", "trade"),
    [
        ({"amenity": "bar"}, Trade.FOOD),
        ({"shop": "shoes"}, Trade.SHOP),
        ({"tourism": "hotel"}, Trade.HOTEL),
        ({"amenity": "bank"}, Trade.BANK),
        ({"office": "lawyer"}, Trade.OFFICE),
        ({"shop": "vacant"}, None),
        ({"amenity": "fountain"}, None),
    ],
)
def test_only_businesses_hang_a_sign(tags, trade):
    assert fronts.trade_of(tags) == trade


def test_the_names_of_the_cadastre_are_written_as_people_do():
    assert addresses.tidy("CL ABAD DE RUTE") == "Calle Abad de Rute"
    assert addresses.plain("Calle José María") == {"jose", "maria"}
    assert fronts.official("Calle Otra Cosa", ["Avenida del Brillante"]) == "Calle Otra Cosa"


def test_portals_are_read_from_the_gml(tmp_path):
    gml = tmp_path / "a.gml"
    gml.write_text(
        """<base:localId>ES.SDGC.AD.14.900.3857310UG4935N</base:localId>
<gml:pos>343500.5 4193750.2</gml:pos>
<AD:designator>12</AD:designator>
<AD:component xlink:href="#ES.SDGC.TN.14.900.33"/>
<GN:text>nothing</GN:text>
"""
    )
    found = addresses.read(gml)
    assert all(p.number == 12 and p.x == 343500.5 for p in found)


@pytest.mark.parametrize("style", list(Style))
def test_every_style_has_a_usual_look_that_fits_in_24_bytes(style):
    for seed in range(40):
        look = looks.usual(style, seed, 4)
        packed = look.pack()
        assert len(packed) == 24
        # Nobody has measured its windows.
        assert packed[16:] == bytes(8)
        look.layout = (60, 24, 28, 18, 255)
        assert look.pack()[16:] == bytes([60, 24, 28, 18, 255, 0, 0, 0])


def test_neighbours_are_not_painted_alike():
    walls = {looks.usual(Style.PLASTER, seed, 3).wall for seed in range(30)}
    assert len(walls) >= 4


def test_a_material_changes_the_colour_little_on_average():
    noise = np.random.default_rng(1).uniform(0.2, 0.6, (256, 256, 3))
    gain = materials.neutral(noise, 0.3)
    assert gain.mean() == pytest.approx(0.5, abs=0.03)
    calm = materials.neutral(noise, 0.0, 0.3)
    assert calm.std() < materials.neutral(noise, 0.0).std() / 2


def test_linear_light_goes_and_comes_back():
    ramp = np.linspace(0, 1, 50)
    assert np.allclose(materials.to_srgb(materials.to_linear(ramp)), ramp, atol=1e-6)


def test_each_species_has_leaves_and_air_in_its_square_of_the_atlas():
    atlas = np.asarray(foliage.atlas())
    assert atlas.shape == (1024, 2048, 4)
    for row in range(2):
        for col in range(4):
            cell = atlas[row * 512 : (row + 1) * 512, col * 512 : (col + 1) * 512, 3] > 127
            assert 0.08 < cell.mean() < 0.9, (row, col)


def test_the_wall_opens_at_the_gate():
    wall = Feature(1, {"barrier": "city_wall"}, shapely.LineString([(0, 0), (100, 0)]))
    gate = Feature(landmarks.POINTS["puerta-almodovar"], {}, shapely.Point(50, 0))
    osm = Osm(nodes=[gate], lines=[wall], areas=[])
    found = ground.fences(osm, landmarks.gates(osm))
    assert len(found) == 2
    assert sum(f.line.length for f in found) == pytest.approx(100 - 14.4, abs=0.2)
