"""What the photographs of the façades say, and what is done with it."""

import asyncio
from io import BytesIO

import httpx
import numpy as np
import pytest
import shapely
from PIL import Image

from cordoba_pipeline import facades, photos
from cordoba_pipeline.buildings import City, Cover, Owner, Style, Volume
from cordoba_pipeline.facades import Seen, Sight
from cordoba_pipeline.looks import Material, Trait, usual

OCHRE = (214, 164, 84)
WHITE = (236, 234, 228)
SURE = {
    "material": [0.9, 0.02, 0.02, 0.02, 0.02, 0.02],
    "kind": [0.9, 0.02, 0.02, 0.02, 0.02, 0.02],
    "balconies": [0.8, 0.05, 0.05, 0.1],
    "grilles": [0.9, 0.1],
    "shops": [0.1, 0.9],
}


def front(wall: tuple[int, int, int], trim: tuple[int, int, int] | None = None) -> tuple[np.ndarray, list[list]]:
    """A drawing of a house under a blue sky, with four windows."""
    picture = np.full((480, 640, 3), (120, 160, 220), dtype=np.uint8)
    picture[90:420] = wall
    picture[420:] = (110, 108, 104)
    boxes = []
    for x in (140, 260, 380, 500):
        if trim:
            picture[165:285, x - 20 : x + 60] = trim
        picture[180:270, x - 5 : x + 45] = (30, 34, 40)
        boxes.append(["window", 0.8, x - 5, 180, x + 45, 270])
    return picture, boxes


def built() -> np.ndarray:
    mask = np.zeros((480, 640), dtype=bool)
    mask[90:420] = True
    return mask


@pytest.mark.parametrize("colour", [(255, 255, 255), (0, 0, 0), OCHRE, (30, 90, 160)])
def test_a_colour_comes_back_from_lab(colour):
    assert np.abs(np.array(facades.from_lab(facades.to_lab(np.array(colour)))) - colour).max() <= 1


@pytest.mark.parametrize("colour", [OCHRE, (178, 92, 66), WHITE])
def test_the_wall_is_told_from_its_windows_and_the_sky(colour):
    picture, boxes = front(colour)
    sight = Sight("1")
    facades.read_colours(picture, built(), boxes, sight)
    assert sight.wall is not None
    away = facades.to_lab(np.array(sight.wall)) - facades.to_lab(np.array(colour))
    assert np.hypot(away[1], away[2]) < 6
    assert not sight.framed


def test_painted_frames_are_seen():
    picture, boxes = front(WHITE, OCHRE)
    sight = Sight("1")
    facades.read_colours(picture, built(), boxes, sight)
    assert sight.framed
    assert sight.trim is not None and sight.trim[0] > sight.trim[2] + 60


def test_a_photograph_without_a_building_says_nothing():
    picture, _ = front(OCHRE)
    sight = Sight("1")
    facades.read_colours(picture, np.zeros((480, 640), dtype=bool), [], sight)
    assert sight.wall is None


def test_whitewash_in_the_shade_is_still_white():
    shaded = facades.to_lab(np.array([150, 156, 168]))
    red, green, blue = facades.from_lab(facades.settle(shaded, 80, np.zeros(2)))
    assert min(red, green, blue) > 205
    assert red >= blue


def test_a_white_house_in_a_yellowish_photograph_is_white():
    picture, boxes = front((228, 222, 202))
    picture[420:] = (120, 113, 96)
    sight = Sight("1")
    facades.read_colours(picture, built(), boxes, sight)
    assert sight.wall is not None
    assert np.hypot(*facades.to_lab(np.array(sight.wall))[1:]) < 6


def test_the_cast_of_a_photograph_is_read_only_from_a_grey_ground():
    picture, boxes = front(WHITE)
    picture[420:] = (120, 113, 96)
    assert facades.cast_of(picture, built(), boxes)[1] > 4
    picture[420:] = (60, 130, 40)
    assert (facades.cast_of(picture, built(), boxes) == facades.USUAL_CAST).all()
    assert (facades.cast_of(picture, np.ones((480, 640), dtype=bool), boxes) == facades.USUAL_CAST).all()


def test_a_mask_is_kept_in_a_few_letters():
    mask = built()
    again = facades.spread(facades.squeeze(mask), (640, 480))
    assert (again == mask).mean() > 0.98


@pytest.mark.parametrize(
    ("kind", "material", "floors", "style"),
    [
        ([0.9, 0, 0, 0, 0.1], [1, 0, 0], 2, Style.WHITEWASHED),
        ([0, 0.9, 0, 0, 0.1], [0, 0, 1], 6, Style.BRICK),
        ([0, 0.9, 0, 0, 0.1], [1, 0, 0], 6, Style.MODERN),
        ([0, 0, 0.9, 0, 0.1], [1, 0, 0], 3, Style.PLASTER),
        ([0, 0, 0, 0.9, 0.1], [1, 0, 0], 2, Style.VILLA),
        ([0.3, 0.3, 0.2, 0.1, 0.1], [1, 0, 0], 2, Style.MODERN),
    ],
)
def test_a_clear_photograph_corrects_the_style(kind, material, floors, style):
    sight = Sight("1", answers={"kind": kind, "material": material})
    assert facades.style_of(sight, Style.MODERN, floors) == style


def test_a_church_is_not_redrawn_as_a_house():
    assert facades.style_of(Sight("1", answers=SURE), Style.STONE, 2) == Style.STONE


def test_the_look_takes_what_the_photograph_shows():
    sight = Sight("1", wall=OCHRE, trim=WHITE, plinth=True, framed=True, counts={"balcony": 3}, answers=SURE)
    look = facades.look_of(sight, Style.WHITEWASHED, 3, 2)
    assert look.wall == OCHRE
    assert look.trim == WHITE
    assert look.plinth == 9
    assert look.material == Material.PLASTER
    for trait in (Trait.BALCONIES, Trait.GRILLES, Trait.FRAMED):
        assert look.traits & trait
    assert not look.traits & Trait.SHOPS


def test_without_a_photograph_the_look_is_the_usual_one():
    assert facades.look_of(Sight("1"), Style.PLASTER, 5, 3) == usual(Style.PLASTER, 5, 3)


def test_the_city_is_dressed_and_the_castle_keeps_its_stone():
    house, castle = shapely.box(0, 0, 10, 10), shapely.box(50, 0, 80, 30)
    volumes = [
        Volume(shape, owner=i, ground=0, base=0, top=9, floors=2, style=Style.WHITEWASHED, cover=Cover.TERRACE)
        for i, shape in enumerate((house, castle))
    ]
    owners = [Owner(ref, "residential", 1900, 1) for ref in ("house", "castle")]
    city = City(owners=owners, volumes=volumes)
    sights = {ref: Sight(ref, wall=OCHRE, answers=SURE) for ref in ("house", "castle")}
    assert facades.dress(city, sights, shapely.box(40, -10, 90, 40)) == 1
    assert owners[0].look is not None and owners[0].look.wall == OCHRE
    assert owners[1].look is None
    assert volumes[1].style == Style.STONE


def test_what_was_seen_is_read_back(tmp_path, monkeypatch):
    picture, boxes = front(OCHRE)
    Image.fromarray(picture).save(tmp_path / "7.jpg", quality=95)
    monkeypatch.setattr(facades, "FOLDER", tmp_path)
    sight = facades.understand(Seen("7", facades.squeeze(built()), boxes, SURE))
    assert sight.wall is not None and sight.wall[0] > sight.wall[2] + 60
    assert sight.counts["window"] == 4


# --- The cadastre's service ------------------------------------------------------------------------------------


def picture_bytes(width: int = 800) -> bytes:
    out = BytesIO()
    Image.new("RGB", (width, 600), OCHRE).save(out, "JPEG")
    return out.getvalue()


def ask(refs: list[str], folder, answers: dict[str, httpx.Response]) -> list[str]:
    asked: list[str] = []

    def serve(request: httpx.Request) -> httpx.Response:
        ref = request.url.params["ReferenciaCatastral"]
        asked.append(ref)
        return answers[ref]

    asyncio.run(photos._all(refs, folder, pace=0, transport=httpx.MockTransport(serve)))
    return asked


def test_every_photograph_is_asked_for_once(tmp_path):
    answers = {"a": httpx.Response(200, content=picture_bytes()), "b": httpx.Response(200, content=b"nothing here")}
    assert ask(["a", "b"], tmp_path, answers) == ["a", "b"]
    assert sorted(p.name for p in tmp_path.iterdir()) == ["a.jpg", "b.none"]
    assert ask(["a", "b"], tmp_path, answers) == []


@pytest.mark.parametrize(
    "refusal",
    [
        httpx.Response(403, content=b"Peticion denegada"),
        httpx.Response(429),
        httpx.Response(200, content=b"Ha superado el limite de peticiones por hora."),
    ],
)
def test_the_first_refusal_stops_everything_and_leaves_no_mark(tmp_path, refusal):
    with pytest.raises(photos.Refused):
        ask(["a", "b", "c"], tmp_path, {"a": httpx.Response(200, content=picture_bytes()), "b": refusal})
    assert [p.name for p in tmp_path.iterdir()] == ["a.jpg"]


def test_a_tiny_picture_means_there_is_none():
    assert photos.shrink(picture_bytes(120)) is None


def test_a_white_wall_under_the_sky_is_white_and_a_blue_one_is_blue():
    under_the_sky = facades.to_lab(np.array([[195, 211, 255]], dtype=float))[0]
    red, green, blue = facades.from_lab(facades.settle(under_the_sky, 90, np.zeros(2)))
    assert min(red, green, blue) > 220 and blue <= red
    painted = facades.to_lab(np.array([[44, 93, 155]], dtype=float))[0]
    red, green, blue = facades.from_lab(facades.settle(painted, 90, np.zeros(2)))
    assert blue - red > 80
