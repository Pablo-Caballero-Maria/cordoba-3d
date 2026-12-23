import shapely

from cordoba_pipeline import places
from cordoba_pipeline.config import ORIGIN
from cordoba_pipeline.places import Place

X, Y = ORIGIN


def place(name: str, x: float = 0, category: str = "monument", **more) -> Place:
    return Place(id="", name=name, category=category, x=X + x, y=Y, **more)


def test_the_same_name_with_other_words_around():
    assert places.same_name("Iglesia de San Lorenzo", "San Lorenzo Mártir, Córdoba")
    assert not places.same_name("Iglesia de San Pablo", "Iglesia de San Lorenzo")


def test_a_statue_on_a_bridge_is_not_the_bridge():
    assert not places.same_name("Puente Romano", "Triunfo de San Rafael del Puente Romano")


def test_ids_have_no_accents():
    assert places.slug("Torre de la Calahorra · Córdoba") == "torre-de-la-calahorra-cordoba"


def test_a_long_text_ends_in_a_whole_sentence():
    text = "Una frase con su final. " * 60
    short = places.shorten(text)
    assert len(short) <= 620
    assert short.endswith("final.")
    assert places.shorten("Corto[1]\u200b  y  limpio.") == "Corto y limpio."


def test_two_sources_make_one_place():
    official = [place("Torre de la Malmuerta", text="Del Ayuntamiento")]
    others = [place("Torre de la Malmuerta", 12, wikidata="Q1", image="torre.jpg"), place("Otra cosa", 12)]
    merged = places.merge(official, others)
    towers = [p for p in merged if "Malmuerta" in p.name]
    assert len(towers) == 1
    assert towers[0].image == "torre.jpg"
    assert towers[0].text == "Del Ayuntamiento"


def test_a_big_building_is_seen_from_further_away():
    class Volume:
        def __init__(self, owner: int, polygon: shapely.Polygon) -> None:
            self.owner, self.polygon = owner, polygon

    volumes = [
        Volume(0, shapely.box(X - 60, Y - 60, X + 60, Y + 60)),
        Volume(1, shapely.box(X + 495, Y, X + 505, Y + 9)),
    ]
    big, small, alone = places.reaches([place("a"), place("b", 500), place("c", 900)], volumes)  # ty: ignore[invalid-argument-type]
    assert big > 80
    assert small < 35
    assert alone == 40
