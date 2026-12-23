"""The binary files the browser reads."""

import numpy as np
import pytest

from cordoba_pipeline import tiles
from cordoba_pipeline.config import tile_box
from cordoba_pipeline.network import Edge, Network
from cordoba_pipeline.props import Kind, Prop


def test_what_is_packed_comes_back():
    arrays = {
        "bytes": np.array([1, 2, 3], dtype=np.uint8),
        "numbers": np.array([-5, 70000], dtype=np.int32),
        "none": np.zeros(0, dtype=np.uint16),
    }
    back, meta = tiles.unpack(tiles.pack(arrays, {"names": ["Calle Cairuán"]}))
    assert meta == {"names": ["Calle Cairuán"]}
    assert {name: values.tolist() for name, values in back.items()} == {
        "bytes": [1, 2, 3],
        "numbers": [-5, 70000],
        "none": [],
    }


def test_the_same_data_gives_the_same_file():
    data = {"a": np.arange(10, dtype=np.int16)}
    assert tiles.pack(data) == tiles.pack(data)


def test_heights_in_centimetres_never_overflow():
    values = tiles.height([tiles.LOW, tiles.LOW + 1.234, -1e6, 1e6])
    assert values.tolist() == [0, 123, 0, 65535]


def test_points_are_measured_from_the_north_west_corner_of_the_tile():
    box = tile_box(0, 0)
    plan = tiles.Frame((0, 0)).plan(np.array([[box.x0 + 10, box.y1 - 20]]))
    assert (plan * tiles.UNIT).tolist() == [[pytest.approx(10), pytest.approx(20)]]


def test_props_keep_their_kind_and_turn():
    box = tile_box(0, 0)
    kind = next(iter(Kind))
    packed = tiles.props(tiles.Frame((0, 0)), [Prop(kind, box.x0 + 1, box.y1 - 1, np.pi, 3)])
    assert packed["propHead"].tolist() == [int(kind), 128, 3]


def test_a_network_packs_every_edge():
    points = np.array([[343500.0, 4193750.0], [343510.0, 4193750.0]])
    graph = Network([(343500.0, 4193750.0), (343510.0, 4193750.0)], [Edge(0, 1, 2, 5.0, True, False, points)])
    arrays, _ = tiles.unpack(tiles.network(graph))
    assert arrays["nodes"].tolist() == [0, 0, 100, 0]
    assert arrays["edgeHead"].tolist() == [2, 25, 1]
    assert arrays["edgePlan"].tolist() == [0, 0, 100, 0]
