import numpy as np
import pytest

from cordoba_pipeline import lidar
from cordoba_pipeline.lidar import CELLS, Survey


def square(value: float) -> np.ndarray:
    return np.full((3, CELLS, CELLS), value, dtype=np.float32)


@pytest.mark.parametrize(
    ("name", "found"),
    [
        # The name says the north-west corner, and the south edge is a kilometre below.
        ("PNOA_2024_AND_343-4194_H30_NPC02.LAZ", (343, 4193)),
        ("pnoa_2024_and_343-4194_h30_npc02.laz", (343, 4193)),
        ("PNOA_2023_ARA_569-4570_H30_NPC02.LAZ", None),
        ("notes.txt", None),
    ],
)
def test_the_kilometre_of_a_file_is_in_its_name(name, found):
    assert lidar.corner(name) == found


def test_a_cell_on_an_edge_has_no_height():
    cell = np.array([0, 0, 1, 1, 3])
    z = np.array([10.0, 10.2, 5.0, 9.0, 7.0])
    found = lidar.level(cell, z, 4)
    assert found[0] == pytest.approx(10.1)
    assert np.isnan(found[1])
    assert np.isnan(found[2])
    assert found[3] == 7


def test_the_top_of_a_cell_is_its_highest_point():
    found = lidar.top(np.array([0, 0, 2]), np.array([3.0, 8.0, 4.0]), 3)
    assert found[0] == 8
    assert np.isnan(found[1])


def test_a_window_joins_the_squares_it_touches():
    survey = Survey({(343, 4193): square(1), (344, 4193): square(2)})
    window = survey.window((343_990.0, 4_193_500.0, 344_009.9, 4_193_509.9))
    assert window.roof.shape == (20, 40)
    assert (window.roof[:, :20] == 1).all()
    assert (window.roof[:, 20:] == 2).all()
    x, y = window.centres()
    assert x[0, 0] == 343_990.25
    assert y[0, 0] == 4_193_509.75


def test_a_window_is_empty_where_nobody_flew():
    survey = Survey({(343, 4193): square(1)})
    assert survey.covers((343_100, 4_193_100, 343_200, 4_193_200))
    assert not survey.covers((343_900, 4_193_100, 344_100, 4_193_200))
    assert np.isnan(survey.window((344_100, 4_193_100, 344_110, 4_193_110)).roof).all()


def test_a_file_cut_short_is_skipped(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(lidar, "CLOUDS", tmp_path / "clouds")
    monkeypatch.setattr(lidar, "LAYERS", tmp_path / "layers")
    (tmp_path / "clouds").mkdir()
    (tmp_path / "layers").mkdir()
    path = tmp_path / "clouds" / "PNOA_2024_AND_343-4194_H30_NPC02.LAZ"
    path.write_bytes(b"LASF" + bytes(80))
    assert not lidar._rasterise(path)
    assert "not complete" in capsys.readouterr().out


def test_without_files_there_is_no_survey(tmp_path, monkeypatch):
    monkeypatch.setattr(lidar, "CLOUDS", tmp_path / "nothing")
    assert lidar.load().squares == {}
