"""`uv run cordoba-pipeline`: downloads what is missing and writes public/world."""

from __future__ import annotations

import argparse
import multiprocessing
import time
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from datetime import UTC, datetime

import httpx
import numpy as np
import shapely
from PIL import Image, ImageDraw
from scipy import ndimage

from . import (
    addresses,
    buildings,
    canopies,
    cartography,
    catastro,
    download,
    elevations,
    facades,
    floor,
    fronts,
    grids,
    ground,
    imagery,
    landmarks,
    measures,
    network,
    osm,
    overhead,
    places,
    props,
    sunlight,
    tiles,
    transit,
    trees,
)
from .config import (
    BASE_HEIGHT,
    CITY,
    LANDSCAPE,
    MEDINA_AZAHARA,
    ORIGIN,
    OUT,
    TILE,
    all_tiles,
    tile_box,
    to_local,
)

SOURCES = [
    {"name": "Dirección General del Catastro",
     "what": "Plantas, alturas, usos y años de los edificios, sus portales y las fotografías de sus fachadas",
     "url": "https://www.catastro.hacienda.gob.es/webinspire/index.html", "licence": "Reutilización con cita"},
    {"name": "Instituto Geográfico Nacional",
     "what": "Tejados y árboles medidos con LiDAR en 2024, ortofoto PNOA y relieve",
     "url": "https://pnoa.ign.es", "licence": "CC BY 4.0 scne.es"},
    {"name": "OpenStreetMap", "what": "Calles, parques, monumentos en 3D, árboles y mobiliario",
     "url": "https://www.openstreetmap.org/copyright", "licence": "ODbL"},
    {"name": "Ayuntamiento de Córdoba", "what": "Monumentos, patios, tabernas, contenedores y zonas verdes",
     "url": "https://datosabiertos.cordoba.es", "licence": "Datos abiertos"},
    {"name": "AUCORSA", "what": "Líneas, paradas y horarios de autobús (GTFS)",
     "url": "https://www.aucorsa.es", "licence": "Licencia de datos NAP"},
    {"name": "Wikidata, Wikipedia y Wikimedia Commons", "what": "Textos, fechas y fotografías de los lugares",
     "url": "https://www.wikidata.org", "licence": "CC0 · CC BY-SA"},
    {"name": "Poly Haven", "what": "Fotografías de materiales: cal, ladrillo, piedra, tejas, adoquines y hierba",
     "url": "https://polyhaven.com", "licence": "CC0"},
    {"name": "Microsoft Rocketbox", "what": "Las figuras y los movimientos de los peatones",
     "url": "https://github.com/microsoft/Microsoft-Rocketbox", "licence": "MIT"},
    {"name": "Open-Meteo", "what": "El tiempo que hace ahora", "url": "https://open-meteo.com", "licence": "CC BY 4.0"},
]  # fmt: skip


class Clock:
    def __init__(self) -> None:
        self.start = time.time()

    def __call__(self, text: str) -> None:
        print(f"[{time.time() - self.start:6.1f} s] {text}", flush=True)


def footprint_mask(grid: grids.Grid, footprints: list[shapely.Polygon]) -> np.ndarray:
    """The cells a building covers, plus one all around: the LiDAR confuses its edges with plants."""
    image = Image.new("1", grid.values.shape[::-1])
    draw = ImageDraw.Draw(image)
    for polygon in footprints:
        points = [((x - grid.box.x0) / grid.cell, (grid.box.y1 - y) / grid.cell) for x, y in polygon.exterior.coords]
        draw.polygon(points, fill=1, outline=1)
    return ndimage.binary_dilation(np.array(image), iterations=1)


class Index:
    """What touches every tile."""

    def __init__(self, items: list, shape) -> None:
        self.items = items
        self.tree = shapely.STRtree([shape(item) for item in items])

    def around(self, box, margin: float) -> list:
        return [self.items[i] for i in sorted(self.tree.query(shapely.box(*box.grow(margin))))]


_world: dict = {}


def _write_tile(tile: tuple[int, int]) -> int:
    frame, w = tiles.Frame(tile), _world
    box = tile_box(*tile)
    volumes, owners = tiles.buildings(frame, w["city"], w["volumes"].get(tile, []))
    lines, names = tiles.streets(frame, w["streets"].around(box, 20))
    arrays = {
        **tiles.terrain(frame, w["heights"]),
        **volumes,
        **lines,
        **tiles.areas(frame, w["areas"].around(box, 4)),
        **tiles.fences(frame, w["fences"].around(box, 0)),
        **tiles.water(frame, w["river"], w["heights"]),
        **tiles.trees(frame, w["trees"]),
        **tiles.props(frame, w["props"].get(tile, [])),
    }
    doors, signs = tiles.openings(w["volumes"].get(tile, []), names)
    seen = tiles.measures(w["volumes"].get(tile, []))
    data = tiles.pack({**arrays, **doors, **seen}, {"owners": owners, "names": names, "signs": signs})
    return tiles.write(OUT / "tiles" / f"{tile[0]}_{tile[1]}.bin", data)


def street_index(streets: list[ground.Street]) -> list[list]:
    """Every street with a name, with the point in the middle of its longest stretch, for the search box."""
    longest: dict[str, tuple[float, shapely.Point]] = {}
    for street in streets:
        centre = street.line.interpolate(0.5, normalized=True)
        if street.name and CITY.contains(centre.x, centre.y):
            size = street.line.length
            if size > longest.get(street.name, (0, None))[0]:
                longest[street.name] = (size, centre)
    return [[name, *(round(v) for v in to_local(p.x, p.y))] for name, (_, p) in sorted(longest.items())]


def landscape(heights: grids.Heights) -> bytes:
    """The relief around the city, a height every 100 m."""
    steps = np.arange(0, LANDSCAPE.width + 1, 100)
    gx, gy = np.meshgrid(LANDSCAPE.x0 + steps, LANDSCAPE.y1 - steps)
    smooth = grids.Grid(ndimage.uniform_filter(heights.landscape.values, 3), LANDSCAPE, 25.0)
    return tiles.pack({"heights": tiles.height(smooth.sample(gx.ravel(), gy.ravel()))}, {"side": len(steps)})


def build(with_photos: bool = True) -> None:
    say = Clock()
    every = all_tiles()
    cadastre, city_map = catastro.load(), osm.load()
    spans = landmarks.spans(city_map)
    river = osm.rivers(city_map, [span.shape for span in spans])
    heights = grids.load(river)
    say(f"read {len(cadastre.parts)} cadastre parts and {len(city_map.areas)} OSM areas")

    say(f"{sunlight.prepare(heights.survey, every)} aerial pictures without shadows")

    handmade = landmarks.handmade_ground(city_map)
    city = buildings.build(cadastre, city_map, heights, every, handmade)
    outlines = {a.id: a.shape for a in city_map.areas}
    square, castle = (outlines[landmarks.OUTLINED[name]] for name in ("corredera", "alcazar"))
    porticoes = buildings.arcade(city.volumes, square)
    streets, painted = ground.streets(city_map), ground.areas(city_map, cadastre)
    say(f"{len(city.volumes)} volumes, {sum(v.roof is not None for v in city.volumes)} pitched roofs")
    covers = canopies.add(city, heights, streets, painted, handmade, every)
    footprints = [v.polygon for v in city.volumes]
    say(f"{covers} roofs that no map has")

    photographed = facades.dress(city, facades.load(), castle)
    say(f"{photographed} buildings as their photographs show")
    fronts.look_at_walls(city.volumes, streets, painted)
    walls = fronts.Fronts(city)
    portals = walls.add_portals(addresses.load(), streets)
    signs = walls.add_signs(city_map)
    say(f"{portals} portals and {signs} signs")
    measured = measures.dress(city, elevations.load(), say)
    towers = [
        piece
        for piece in shapely.get_parts(shapely.union_all([handmade.buffer(2), landmarks.gates(city_map)]))
        if piece.geom_type == "Polygon"
    ]
    solid = [*footprints, *towers]
    wood = trees.find(city_map, heights, footprint_mask(heights.vegetation, solid), river, every, solid)
    furniture = props.every(city_map, streets, painted, footprints, wood.others, overhead.load())
    say(f"{len(streets)} streets, {len(wood.x)} trees, {len(furniture)} props")
    if with_photos:
        bare = floor.prepare(heights.survey, floor.plan(streets, painted, footprints), every)
        say(f"{bare} aerial pictures with their ground bare")

    by_tile: dict = defaultdict(list)
    for volume in city.volumes:
        by_tile[buildings.tile_of(volume.polygon.centroid.x, volume.polygon.centroid.y)].append(volume)
    props_by_tile: dict = defaultdict(list)
    for prop in furniture:
        props_by_tile[buildings.tile_of(prop.x, prop.y)].append(prop)
    shapely.prepare(river)
    _world.update(
        city=city, volumes=by_tile, props=props_by_tile, trees=wood, river=river, heights=heights,
        streets=Index(streets, lambda s: s.line), areas=Index(painted, lambda a: a.polygon),
        fences=Index(ground.fences(city_map, landmarks.gates(city_map)), lambda f: f.line),
    )  # fmt: skip
    with ProcessPoolExecutor(mp_context=multiprocessing.get_context("fork")) as pool:
        size = sum(pool.map(_write_tile, every))
    _world.clear()
    say(f"{len(every)} tiles, {size / 1e6:.1f} MB")

    with httpx.Client(headers=download.HEADERS, timeout=40, follow_redirects=True) as client:
        found = places.build(cadastre, city.volumes, city_map, client)
    tiles.write(OUT / "places.json", found)
    tiles.write(OUT / "streets.json", street_index(streets))
    monuments = landmarks.build(city_map, heights, porticoes)
    taken = [(record["x"] + ORIGIN[0], ORIGIN[1] - record["z"]) for record in monuments if record["length"] < 40]
    monuments += landmarks.statues(city_map, heights, streets, footprints, taken)
    say(f"{sum(record['id'] == 'statue' for record in monuments)} statues")
    tiles.write(OUT / "landmarks.json", monuments)
    tiles.write(OUT / "bridges.json", tiles.bridges(ground.bridges(streets, heights.terrain, river, spans)))
    tiles.write(OUT / "transit.json", transit.build())
    tiles.write(OUT / "drive.bin", tiles.network(network.build(streets, network.DRIVABLE)))
    tiles.write(OUT / "walk.bin", tiles.network(network.build(streets, network.WALKABLE, on_foot=True)))
    tiles.write(OUT / "landscape.bin", landscape(heights))
    counts = {
        "buildings": len(city.owners) - covers, "volumes": len(city.volumes), "photographed": photographed,
        "measured": measured, "portals": portals, "signs": signs, "trees": len(wood.x), "places": len(found),
    }  # fmt: skip
    tiles.write(OUT / "world.json", manifest(every, counts))
    say(f"{len(found)} places")
    size = cartography.draw(painted, streets, city.volumes, river)
    say(f"plan of the city, {size / 1e6:.1f} MB")
    if with_photos:
        sizes = imagery.build(every)
        say("photos: " + ", ".join(f"{name} {size / 1e6:.1f} MB" for name, size in sizes.items()))


def manifest(every: list[tuple[int, int]], counts: dict[str, int]) -> dict:
    corner = to_local(CITY.x0, CITY.y1)
    far = to_local(LANDSCAPE.x0, LANDSCAPE.y1)
    ruins = to_local(MEDINA_AZAHARA.x0, MEDINA_AZAHARA.y1)
    return {
        "built": datetime.now(UTC).date().isoformat(),
        "origin": ORIGIN,
        "baseHeight": BASE_HEIGHT,
        "lowHeight": tiles.LOW,
        "tileSize": TILE,
        "terrainStep": tiles.TERRAIN_STEP,
        "city": {"x": corner[0], "z": corner[1], "width": CITY.width, "depth": CITY.height},
        "medinaAzahara": {"x": ruins[0], "z": ruins[1], "width": MEDINA_AZAHARA.width, "depth": MEDINA_AZAHARA.height},
        "landscape": {"x": far[0], "z": far[1], "size": LANDSCAPE.width, "step": 100, "photos": 8},
        "tiles": [list(tile) for tile in every],
        "counts": counts,
        "sources": SOURCES,
    }  # fmt: skip


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--no-download", action="store_true", help="use only what is already in the cache")
    parser.add_argument("--no-photos", action="store_true", help="don't write the orthophoto again")
    options = parser.parse_args()
    if not options.no_download:
        download.run()
    build(with_photos=not options.no_photos)


if __name__ == "__main__":
    main()
