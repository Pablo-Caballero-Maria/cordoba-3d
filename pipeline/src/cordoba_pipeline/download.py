"""Downloads every source once and keeps it in the cache.

All of them are public services meant to be read by programs. Nothing here needs an account.
"""

from __future__ import annotations

import asyncio
import json
import zipfile
from io import BytesIO
from pathlib import Path

import httpx
import numpy as np
from PIL import Image

from .config import DETAIL, LANDSCAPE, ORTHO, ORTHO_PIXELS, RAW, Box, all_tiles, tile_box

CATASTRO = "https://www.catastro.hacienda.gob.es/INSPIRE/Buildings/14/14900-CORDOBA/A.ES.SDGC.BU.14900.zip"
ADDRESSES = "https://www.catastro.hacienda.gob.es/INSPIRE/Addresses/14/14900-CORDOBA/A.ES.SDGC.AD.14900.zip"
OSM = "https://download.geofabrik.de/europe/spain/andalucia-latest.osm.pbf"
WCS_TERRAIN = "https://servicios.idee.es/wcs-inspire/mdt"
WCS_SURFACE = "https://wcs-mds.idee.es/mds"
WMS_ORTHO = "https://www.ign.es/wms-inspire/pnoa-ma"
CKAN = "https://datosabiertos.cordoba.es/ckan/api/3/action/package_show"
# AUCORSA's timetable: https://mobilitydatabase.org/feeds/gtfs/mdb-2713
GTFS = "https://files.mobilitydatabase.org/mdb-2713/latest.zip"
WIKIDATA = "https://query.wikidata.org/sparql"

# Wikimedia asks programs to say what they are.
HEADERS = {"User-Agent": "city3d-pipeline/1.0 (open data map builder)"}

CKAN_DATASETS = (
    "arbolado",
    "patios",
    "tabernas-historicas",
    "fuentes-de-agua-para-beber",
    "zonas-verdes-por-distritos",
    "movilidad-cartografia",
    "contenedores-papeleras",
)

WIKIDATA_QUERY = """
SELECT ?item ?itemLabel ?itemDescription ?lat ?lon ?image ?article ?inception ?height ?heritageLabel WHERE {
  SERVICE wikibase:box {
    ?item wdt:P625 ?where .
    bd:serviceParam wikibase:cornerSouthWest "Point(-4.88 37.84)"^^geo:wktLiteral ;
                    wikibase:cornerNorthEast "Point(-4.72 37.93)"^^geo:wktLiteral .
  }
  ?item p:P625/psv:P625 ?node . ?node wikibase:geoLatitude ?lat ; wikibase:geoLongitude ?lon .
  OPTIONAL { ?item wdt:P18 ?image }
  OPTIONAL { ?item wdt:P571 ?inception }
  OPTIONAL { ?item wdt:P2048 ?height }
  OPTIONAL { ?item wdt:P1435 ?heritage }
  OPTIONAL { ?article schema:about ?item ; schema:isPartOf <https://es.wikipedia.org/> }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "es,en" }
}
"""


def parse_asc(body: bytes) -> np.ndarray:
    """The values of an ESRI ASCII grid, alone or inside the WCS's multipart answer."""
    start = body.lower().find(b"ncols")
    text = body[start:].split(b"\n--wcs")[0].decode("ascii", "ignore")
    header: dict[str, float] = {}
    lines = text.splitlines()
    row = 0
    while lines[row].split() and lines[row].split()[0][0].isalpha():
        key, value = lines[row].split()
        header[key.lower()] = float(value)
        row += 1
    values = np.array(" ".join(lines[row:]).split(), dtype=np.float32)
    grid = values[: int(header["ncols"] * header["nrows"])].reshape(int(header["nrows"]), -1)
    grid[grid == header.get("nodata_value", -9999)] = np.nan
    return grid


class Downloader:
    """Fetches with a few connections at a time, retrying what the servers drop."""

    def __init__(self, client: httpx.AsyncClient, connections: int = 4) -> None:
        self.client = client
        self.gate = asyncio.Semaphore(connections)

    async def get(self, url: str, params: dict | list | None = None, tries: int = 10) -> bytes:
        for attempt in range(tries):
            try:
                async with self.gate:
                    response = await self.client.get(url, params=params)
                response.raise_for_status()
                return response.content
            except httpx.HTTPError as error:
                if attempt == tries - 1:
                    raise
                print(f"  retry {url[:60]}: {type(error).__name__}")
                await asyncio.sleep(2 * (attempt + 1))
        raise RuntimeError("unreachable")

    async def file(self, path: Path, url: str, params: dict | None = None) -> None:
        if path.exists():
            return
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(await self.get(url, params))

    async def stream(self, path: Path, url: str) -> None:
        """For the files too big to hold in memory."""
        if path.exists():
            return
        path.parent.mkdir(parents=True, exist_ok=True)
        unfinished = path.with_suffix(".part")
        async with self.gate, self.client.stream("GET", url) as response:
            response.raise_for_status()
            with unfinished.open("wb") as file:
                async for chunk in response.aiter_bytes():
                    file.write(chunk)
        unfinished.rename(path)

    async def grid(self, name: str, url: str, coverage: str, box: Box, cell: float, chunk: float) -> None:
        """A raster of the IGN, asked for in squares of `chunk` metres and joined into one array."""
        path = RAW / "grids" / f"{name}.npy"
        if path.exists():
            return
        rows, cols = round(box.height / cell), round(box.width / cell)
        grid = np.full((rows, cols), np.nan, dtype=np.float32)
        side = round(chunk / cell)

        async def piece(row: int, col: int) -> None:
            height, width = min(side, rows - row), min(side, cols - col)
            x0, y1 = box.x0 + col * cell, box.y1 - row * cell
            params = [
                ("service", "WCS"),
                ("version", "2.0.1"),
                ("request", "GetCoverage"),
                ("coverageId", coverage),
                ("format", "application/asc"),
                ("subset", f"x({x0},{x0 + width * cell})"),
                ("subset", f"y({y1 - height * cell},{y1})"),
            ]
            saved = RAW / "grids" / "pieces" / f"{name}_{row}_{col}.asc"
            if not saved.exists():
                saved.parent.mkdir(parents=True, exist_ok=True)
                saved.write_bytes(await self.get(url, params))
            part = parse_asc(saved.read_bytes())[:height, :width]
            grid[row : row + part.shape[0], col : col + part.shape[1]] = part

        await asyncio.gather(*(piece(r, c) for r in range(0, rows, side) for c in range(0, cols, side)))
        path.parent.mkdir(parents=True, exist_ok=True)
        np.save(path, grid)
        print(f"  {name}: {grid.shape}, {np.isnan(grid).mean():.2%} empty")

    async def ortho(self, path: Path, box: Box, pixels: int) -> None:
        params = {
            "service": "WMS",
            "version": "1.3.0",
            "request": "GetMap",
            "layers": "OI.OrthoimageCoverage",
            "styles": "",
            "crs": "EPSG:25830",
            "bbox": f"{box.x0},{box.y0},{box.x1},{box.y1}",
            "width": pixels,
            "height": pixels,
            "format": "image/jpeg",
        }
        try:
            await self.file(path, WMS_ORTHO, params)
        except httpx.HTTPStatusError:
            await self.ortho_in_quarters(path, params, box, pixels)

    async def ortho_in_quarters(self, path: Path, params: dict, box: Box, pixels: int) -> None:
        """The server fails on a few exact rectangles, but not on their quarters."""
        half, side = pixels // 2, box.width / 2
        joined = Image.new("RGB", (pixels, pixels))
        for col in range(2):
            for row in range(2):
                x0, y1 = box.x0 + col * side, box.y1 - row * side
                piece = {
                    **params,
                    "bbox": f"{x0},{y1 - side},{x0 + side},{y1}",
                    "width": half,
                    "height": half,
                }
                body = await self.get(WMS_ORTHO, piece)
                joined.paste(Image.open(BytesIO(body)), (col * half, row * half))
        joined.save(path, quality=92)

    async def archive(self, folder: Path, url: str) -> None:
        if folder.exists() and any(folder.iterdir()):
            return
        folder.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(BytesIO(await self.get(url))) as bundle:
            for member in bundle.infolist():
                name = Path(member.filename).name
                if name:
                    (folder / name).write_bytes(bundle.read(member))

    async def ckan(self) -> None:
        async def dataset(name: str) -> None:
            listing = json.loads(await self.get(CKAN, {"id": name}))["result"]
            for index, resource in enumerate(listing["resources"]):
                kind = resource["format"].lower()
                served = "/download/" in resource["url"]
                if served and kind in ("csv", "geojson", "kml"):
                    await self.file(RAW / "ckan" / f"{name}__{index}.{kind}", resource["url"])

        await asyncio.gather(*(dataset(name) for name in CKAN_DATASETS))


async def streets(downloader: Downloader) -> None:
    """The regional extract is only needed to cut the city out of it (osm.py)."""
    if not (RAW / "osm" / "cordoba.osm.pbf").exists():
        await downloader.stream(RAW / "osm" / "andalucia.osm.pbf", OSM)


async def rasters(downloader: Downloader) -> None:
    await asyncio.gather(
        downloader.grid("terrain", WCS_TERRAIN, "Elevacion25830_5", DETAIL, 5.0, 2500),
        downloader.grid("buildings", WCS_SURFACE, "mdsn_e025", DETAIL, 2.5, 1500),
        downloader.grid("vegetation", WCS_SURFACE, "mdsn_v025", DETAIL, 2.5, 1500),
        downloader.grid("landscape", WCS_TERRAIN, "Elevacion25830_25", LANDSCAPE, 25.0, 10000),
    )


async def imagery(downloader: Downloader, part: int = 0, parts: int = 1) -> None:
    jobs = [downloader.ortho(ORTHO / f"{col}_{row}.jpg", tile_box(col, row), ORTHO_PIXELS) for col, row in all_tiles()]
    for col in range(8):
        for row in range(8):
            x0, y1 = LANDSCAPE.x0 + col * 5000, LANDSCAPE.y1 - row * 5000
            box = Box(x0, y1 - 5000, x0 + 5000, y1)
            jobs.append(downloader.ortho(RAW / "ortho-far" / f"{col}_{row}.jpg", box, 1024))
    await asyncio.gather(*jobs[part::parts])


async def everything() -> None:
    limits = httpx.Limits(max_connections=8)
    timeout = httpx.Timeout(90, connect=20)
    async with httpx.AsyncClient(limits=limits, timeout=timeout, headers=HEADERS, follow_redirects=True) as client:
        downloader = Downloader(client)
        await asyncio.gather(
            downloader.archive(RAW / "catastro", CATASTRO),
            downloader.archive(RAW / "addresses", ADDRESSES),
            downloader.archive(RAW / "gtfs", GTFS),
            streets(downloader),
            downloader.file(RAW / "wikidata.json", WIKIDATA, {"query": WIKIDATA_QUERY, "format": "json"}),
            downloader.ckan(),
            rasters(downloader),
            imagery(downloader),
        )


def run() -> None:
    asyncio.run(everything())
