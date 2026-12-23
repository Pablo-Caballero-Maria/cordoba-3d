"""The places to discover: the city council's inventories completed with Wikidata, Wikipedia and Commons."""

from __future__ import annotations

import csv
import json
import math
import re
import time
import unicodedata
import urllib.parse
from dataclasses import dataclass, field
from html import unescape
from pathlib import Path

import httpx
import numpy as np
import shapely

from .buildings import Volume
from .catastro import Cadastre
from .config import RAW, REGIONS, to_local
from .osm import LAT_LON, Osm

COMMONS = "https://commons.wikimedia.org/w/api.php"
WIKIPEDIA = "https://es.wikipedia.org/w/api.php"
CACHE_FILE = RAW / "wiki.json"

# The layers of the council's map of the city, by the name of the file they come from, and their category.
_LAYERS = {
    "banosarabes": "monument",
    "casasypalacios": "palace",
    "esculturas": "sculpture",
    "iglesias_fernandinas": "church",
    "monumentos": "monument",
    "museos": "museum",
    "puertasymurallas": "gate",
    "teatros": "theatre",
    "patios": "patio",
    "fuentesyjardines": "garden",
}

# What a Wikidata item is, from the first word of its name. The others (roads, battles, quarters) are left out.
_WORDS = {
    "puente": "bridge", "torre": "monument", "iglesia": "church", "convento": "church", "monasterio": "church",
    "capilla": "church", "ermita": "church", "oratorio": "church", "santuario": "church", "basilica": "church",
    "colegiata": "church", "parroquia": "church", "ermitas": "church", "palacio": "palace", "palacete": "palace",
    "casa": "palace", "molino": "mill", "puerta": "gate", "arco": "gate", "museo": "museum", "sinagoga": "monument",
    "mezquita": "monument", "alminar": "monument", "templo": "monument", "mausoleo": "monument", "teatro": "theatre",
    "gran": "theatre", "monumento": "sculpture", "triunfo": "sculpture", "estatua": "sculpture", "cristo": "sculpture",
    "fuente": "garden", "jardin": "garden", "jardines": "garden", "parque": "garden", "real": "monument",
    "plaza": "square", "mercado": "square", "posada": "palace", "hospital": "palace", "alcazar": "monument",
    "murallas": "gate", "anfiteatro": "monument", "salon": "monument", "madinat": "monument", "medina": "monument",
    "yacimiento": "monument", "sotos": "garden", "estadio": "monument", "balcon": "garden", "noria": "mill",
    "calle": "square", "calleja": "square", "cuesta": "square", "banos": "monument", "caballerizas": "monument",
    "chimeneon": "monument", "silo": "monument", "foro": "monument", "zoco": "square",
}  # fmt: skip


@dataclass(slots=True)
class Place:
    id: str
    name: str
    category: str
    x: float
    y: float
    text: str = ""
    address: str = ""
    year: str = ""
    wikidata: str = ""
    article: str = ""
    image: str = ""
    credit: str = ""
    source: list[str] = field(default_factory=list)


def plain(text: str) -> str:
    """Lower case and without accents, to compare names."""
    return "".join(c for c in unicodedata.normalize("NFD", text.lower()) if not unicodedata.combining(c))


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", plain(text)).strip("-")[:60]


_COMMON = {
    "de",
    "del",
    "la",
    "las",
    "los",
    "el",
    "y",
    "en",
    "cordoba",
    "san",
    "santa",
    "iglesia",
    "plaza",
    "e",
    "a",
}


def _words(name: str) -> set[str]:
    return {w for w in re.split(r"[^a-z0-9]+", plain(name)) if w and w not in _COMMON}


def same_name(one: str, two: str) -> bool:
    """Whether two names are of the same place. A statue on a bridge isn't the bridge."""
    kinds = {_WORDS.get(plain(name).split(" ")[0]) for name in (one, two)}
    if "sculpture" in kinds and len(kinds - {None}) > 1:
        return False
    a, b = _words(one), _words(two)
    return bool(a and b) and len(a & b) / min(len(a), len(b)) >= 0.6


def council() -> list[Place]:
    """The inventories of the city council."""
    names = _layer_files()
    found = []
    for layer, category in _LAYERS.items():
        path = names.get(layer)
        if path is None:
            continue
        for feature in json.loads(path.read_text())["features"]:
            info, spot = feature["properties"], feature.get("geometry") or {}
            if spot.get("type") != "Point":
                continue
            x, y = LAT_LON.transform(*spot["coordinates"][:2])
            address = (info.get("direccion") or info.get("dirección") or "").strip()
            name = (info.get("nombre") or "").strip()
            if category == "patio":
                name = f"Patio de {address}" if name.lower() in ("patio", "") else name
            if name:
                text = re.sub(r"\s*\[…\].*$", "", (info.get("descripcion") or "").strip(), flags=re.S)
                found.append(Place("", name, category, x, y, text, address, source=["Ayuntamiento de Córdoba"]))
    return found


def _layer_files() -> dict[str, Path]:
    """The layers are numbered in the catalogue: their content says which is which."""
    marks = {
        "banosarabes": "Baños del Alcázar califal", "casasypalacios": "Archivo Municipial",
        "esculturas": "Agricultor, agricultura y progreso", "iglesias_fernandinas": "Iglesia de la Magdalena",
        "monumentos": "Patrimonio de la Humanidad desde 1984", "museos": "Museo Arqueológico",
        "puertasymurallas": "Arco de Caballerizas", "teatros": "Teatro", "patios": '"zona"',
        "fuentesyjardines": "El Balcón del Río",
    }  # fmt: skip
    found: dict[str, Path] = {}
    paths = sorted(RAW.glob("ckan/movilidad-cartografia__*.geojson"), key=lambda p: p.stat().st_size)
    for path in paths:
        text = path.read_text()
        for layer, mark in marks.items():
            if layer not in found and mark in text and '"nombre"' in text:
                found[layer] = path
                break
    return found


def taverns(cadastre: Cadastre) -> list[Place]:
    """The historic taverns, placed by the cadastral reference of their building."""
    path = next(RAW.glob("ckan/tabernas-historicas__*.csv"), None)
    if path is None:
        return []
    spots = {part.building: part.polygons[0][0].mean(axis=0) for part in cadastre.parts}
    raw = path.read_bytes()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("latin-1")
    found = []
    for row in csv.DictReader(text.splitlines(), delimiter=";"):
        spot = spots.get((row.get("REFERENCIA_CATASTRAL") or "").strip()[:14])
        if spot is None:
            continue
        name = row["NOMBRE_ESTABLECIMIENTO"].strip().title()
        story = (row.get("SINGULARIDAD") or row.get("TRAYECTORIA_HISTORICA") or "").strip()
        address = row["DIRECCION_COMPLETA"].strip().title()
        year = (row.get("APERTURA") or "").strip()
        found.append(Place("", name, "tavern", *spot, story, address, year, source=["Ayuntamiento de Córdoba"]))
    return found


def wikidata() -> list[Place]:
    found: dict[str, Place] = {}
    for row in json.loads((RAW / "wikidata.json").read_text())["results"]["bindings"]:
        key = row["item"]["value"].rsplit("/", 1)[-1]
        name = row["itemLabel"]["value"]
        words = re.split(r"[^a-z0-9]+", plain(name))
        category = _WORDS.get(words[0]) if words else None
        if category is None or key in found or name == key:
            continue
        x, y = LAT_LON.transform(float(row["lon"]["value"]), float(row["lat"]["value"]))
        if not any(region.contains(x, y) for region in REGIONS):
            continue
        year = row.get("inception", {}).get("value", "")[:4]
        place = Place("", name[0].upper() + name[1:], category, x, y, year=year, wikidata=key, source=["Wikidata"])
        place.text = row.get("itemDescription", {}).get("value", "")
        place.article = row.get("article", {}).get("value", "")
        place.image = urllib.parse.unquote(row.get("image", {}).get("value", "").rsplit("/", 1)[-1])
        found[key] = place
    return list(found.values())


def merge(official: list[Place], others: list[Place]) -> list[Place]:
    """Adds to the official places what Wikidata knows of them, and the places only Wikidata has."""
    found = list(official)
    for extra in others:
        gaps = [np.hypot(p.x - extra.x, p.y - extra.y) for p in found]
        twin = next(
            (found[i] for i in np.argsort(gaps) if gaps[i] < 160 and same_name(found[i].name, extra.name)),
            None,
        )
        if twin is None:
            known = extra.article or (
                extra.image and extra.category in ("church", "bridge", "gate", "mill", "monument")
            )
            if known:
                found.append(extra)
            continue
        for name in ("wikidata", "article", "image", "year"):
            if not getattr(twin, name):
                setattr(twin, name, getattr(extra, name))
        if not twin.text:
            twin.text = extra.text
        twin.source = sorted({*twin.source, *extra.source})
    return found


def _dedupe(places: list[Place]) -> list[Place]:
    kept: list[Place] = []
    for place in places:
        twin = next(
            (
                p
                for p in kept
                if ((gap := np.hypot(p.x - place.x, p.y - place.y)) < 60 and same_name(p.name, place.name))
                or (gap < 200 and slug(p.name) == slug(place.name))
            ),
            None,
        )
        if twin is None:
            kept.append(place)
        elif not twin.text:
            twin.text = place.text
    return kept


def _batches(items: list[str], size: int) -> list[list[str]]:
    return [items[i : i + size] for i in range(0, len(items), size)]


def _ask(client: httpx.Client, url: str, params: dict) -> dict:
    """Wikimedia's APIs, at the pace they ask for."""
    for _ in range(5):
        response = client.get(url, params=params)
        if response.status_code != 429:
            return response.raise_for_status().json()["query"]
        time.sleep(min(float(response.headers.get("retry-after", 5)), 20))
    raise RuntimeError(f"{url} keeps asking to wait")


def enrich(places: list[Place], client: httpx.Client) -> None:
    """The first paragraph of the Spanish Wikipedia and the author and licence of every picture."""
    saved = json.loads(CACHE_FILE.read_text()) if CACHE_FILE.exists() else {"extracts": {}, "images": {}}
    title = {
        p.article: urllib.parse.unquote(p.article.rsplit("/", 1)[-1]).replace("_", " ") for p in places if p.article
    }
    missing = sorted({t for t in title.values() if t not in saved["extracts"]})
    for batch in _batches(missing, 20):
        params = {"action": "query", "format": "json", "formatversion": 2, "prop": "extracts", "exintro": 1}
        params |= {"explaintext": 1, "exlimit": 20, "redirects": 1, "titles": "|".join(batch)}
        answer = _ask(client, WIKIPEDIA, params)
        moved = {r["from"]: r["to"] for r in answer.get("redirects", [])}
        texts = {page["title"]: page.get("extract", "") for page in answer["pages"]}
        for name in batch:
            saved["extracts"][name] = texts.get(moved.get(name, name), "")
        CACHE_FILE.write_text(json.dumps(saved, ensure_ascii=False))
    images = sorted({p.image for p in places if p.image and p.image not in saved["images"]})
    for batch in _batches(images, 40):
        params = {
            "action": "query",
            "format": "json",
            "formatversion": 2,
            "prop": "imageinfo",
            "iiurlwidth": 640,
        }
        params |= {"iiprop": "url|extmetadata", "titles": "|".join(f"File:{name}" for name in batch)}
        answer = _ask(client, COMMONS, params)
        renamed = {n["to"]: n["from"] for n in answer.get("normalized", [])}
        for page in answer["pages"]:
            info = (page.get("imageinfo") or [{}])[0]
            name = renamed.get(page["title"], page["title"]).removeprefix("File:")
            meta = info.get("extmetadata", {})
            author = re.sub(r"<[^>]+>", "", unescape(meta.get("Artist", {}).get("value", ""))).strip()
            licence = meta.get("LicenseShortName", {}).get("value", "")
            credit = " · ".join(part for part in (" ".join(author.split())[:70], licence) if part)
            saved["images"][name] = {"url": info.get("thumburl", "").split("?")[0], "credit": credit}
        CACHE_FILE.write_text(json.dumps(saved, ensure_ascii=False))
    for place in places:
        extract = saved["extracts"].get(title.get(place.article, ""), "")
        if len(extract) > len(place.text):
            place.text = extract
            place.source = sorted({*place.source, "Wikipedia"})
        picture = saved["images"].get(place.image) or saved["images"].get(place.image.replace("_", " "))
        place.image, place.credit = (picture["url"], picture["credit"]) if picture and picture["url"] else ("", "")


def shorten(text: str, limit: int = 620) -> str:
    """Whole sentences up to a length."""
    text = re.sub(r"\s+", " ", re.sub(r"\[\d+\]|\u200b", "", text)).strip()
    if len(text) <= limit:
        return text
    cut = text[:limit]
    end = max(cut.rfind(". "), cut.rfind(".» "))
    return cut[: end + 1] if end > 120 else cut.rsplit(" ", 1)[0] + "…"


def reaches(places: list[Place], volumes: list[Volume]) -> list[int]:
    """How near one has to be, in metres, to have seen each place: more for the big buildings."""
    tree = shapely.STRtree([volume.polygon for volume in volumes])
    parts: dict[int, list[shapely.Geometry]] = {}
    for volume in volumes:
        parts.setdefault(volume.owner, []).append(volume.polygon)
    found = []
    for place in places:
        inside = tree.query(shapely.Point(place.x, place.y), predicate="intersects")
        if len(inside):
            hull = shapely.convex_hull(shapely.multipolygons(parts[volumes[inside[0]].owner]))
            found.append(round(min(24 + math.sqrt(hull.area / math.pi), 130)))
        else:
            found.append({"garden": 45, "bridge": 45, "gate": 40, "monument": 40, "church": 40}.get(place.category, 30))
    return found


# What makes of a named thing in OSM a place to visit, and not the street or the bus stop called like it.
_SIGHTS = ("historic", "tourism", "man_made", "leisure", "amenity", "building")


def put_right(places: list[Place], osm: Osm) -> int:
    """Moves the places that are away from where OSM draws them, which is measured. Returns how many."""
    things = [f for f in (*osm.nodes, *osm.areas) if "name" in f.tags and any(key in f.tags for key in _SIGHTS)]
    if not things:
        return 0
    tree = shapely.STRtree([f.shape for f in things])
    moved = 0
    for place in places:
        here = shapely.Point(place.x, place.y)
        near = [things[i] for i in tree.query(here, predicate="dwithin", distance=90)]
        same = [f for f in near if place.wikidata and f.tags.get("wikidata") == place.wikidata]
        same = same or [f for f in near if slug(f.tags["name"]) == slug(place.name)]
        # A few metres away it is as good, and it may be the door.
        if not same or (gap := min(f.shape.distance(here) for f in same)) < 6:
            continue
        found = next(f for f in same if f.shape.distance(here) == gap)
        there = found.shape.representative_point()
        place.x, place.y = there.x, there.y
        moved += 1
    return moved


def build(cadastre: Cadastre, volumes: list[Volume], osm: Osm, client: httpx.Client) -> list[dict]:
    places = _dedupe(merge([*council(), *taverns(cadastre)], wikidata()))
    places = [p for p in places if any(region.contains(p.x, p.y) for region in REGIONS)]
    put_right(places, osm)
    enrich(places, client)
    used: set[str] = set()
    packed = []
    places.sort(key=lambda p: (p.category, p.name))
    for place, reach in zip(places, reaches(places, volumes), strict=True):
        key = base = slug(place.name)
        count = 2
        while key in used:
            key, count = f"{base}-{count}", count + 1
        used.add(key)
        x, z = to_local(place.x, place.y)
        record = {
            "id": key, "name": place.name, "category": place.category, "x": round(float(x), 1), "z": round(float(z), 1),
            "reach": reach, "text": shorten(place.text), "address": place.address, "year": place.year,
            "article": place.article, "image": place.image, "credit": place.credit, "sources": place.source,
        }  # fmt: skip
        packed.append({k: v for k, v in record.items() if v not in ("", [])})
    return packed
