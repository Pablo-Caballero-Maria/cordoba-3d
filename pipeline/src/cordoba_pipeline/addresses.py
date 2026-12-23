"""Reads the cadastre's INSPIRE addresses: the exact point, number and street of every portal of the city."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path

from .config import RAW

FOLDER = RAW / "addresses"

_KINDS = {
    "CL": "Calle", "PZ": "Plaza", "AV": "Avenida", "CJ": "Calleja", "PJ": "Pasaje", "PS": "Paseo", "RD": "Ronda",
    "CR": "Carretera", "CM": "Camino", "GL": "Glorieta", "CT": "Cuesta", "PG": "Polígono", "UR": "Urbanización",
    "TR": "Travesía", "PQ": "Parque", "BO": "Barrio", "JR": "Jardín", "LG": "Lugar", "PL": "Plaza", "CZ": "Callejón",
}  # fmt: skip
_SMALL = {"de", "del", "la", "las", "los", "el", "y", "a", "en"}

_LINK = re.compile(r'xlink:href="#ES\.SDGC\.TN\.([\d.]+)"')
_NAME_ID = re.compile(r'<AD:ThoroughfareName gml:id="ES\.SDGC\.TN\.([\d.]+)"')
_TEXT = re.compile(r"<GN:text>([^<]*)</GN:text>")
_LOCAL = re.compile(r"<base:localId>[\d.]+\.([0-9A-Z]{14})</base:localId>")
_WHERE = re.compile(r"<gml:pos>([\d.]+) ([\d.]+)</gml:pos>")
_NUMBER = re.compile(r"<AD:designator>(\d+)")


@dataclass(slots=True)
class Portal:
    """The entrance of a building."""

    ref: str
    x: float
    y: float
    number: int
    street: str


def tidy(name: str) -> str:
    """ "CL ABAD DE RUTE" as people write it: "Calle Abad de Rute"."""
    words = name.split()
    if words and words[0] in _KINDS:
        words[0] = _KINDS[words[0]]
    return " ".join(
        w.lower() if i and w.lower() in _SMALL else w if w[:1].isupper() and not w.isupper() else w.capitalize()
        for i, w in enumerate(words)
    )


def plain(name: str) -> set[str]:
    """The words of a name that tell it apart, without accents."""
    text = unicodedata.normalize("NFD", name.lower())
    words = re.findall(r"[a-z0-9ñ]+", "".join(c for c in text if not unicodedata.combining(c)))
    kinds = {plain_kind.lower() for plain_kind in _KINDS.values()} | {"avda", "poligono", "jardin", "callejon"}
    return {w for w in words if w not in _SMALL and w not in kinds}


def read(path: Path) -> list[Portal]:
    """Every portal of a GML, line by line: it takes 180 MB and the names of the streets come at the end."""
    rows: list[tuple[str, float, float, int, str]] = []
    names: dict[str, str] = {}
    ref, number, x, y, naming = "", 0, 0.0, 0.0, ""
    with path.open(encoding="utf-8", errors="replace") as lines:
        for line in lines:
            if "localId>" in line:
                match = _LOCAL.search(line)
                if match:
                    ref, number, x = match[1], 0, 0.0
            elif "gml:pos>" in line:
                match = _WHERE.search(line)
                if match:
                    x, y = float(match[1]), float(match[2])
            elif "<AD:designator>" in line:
                match = _NUMBER.search(line)
                if match:
                    number = int(match[1])
            elif "SDGC.TN." in line:
                named = _NAME_ID.search(line)
                if named:
                    naming = named[1]
                    continue
                link = _LINK.search(line)
                if link and ref and x:
                    rows.append((ref, x, y, number, link[1]))
            elif naming and "<GN:text>" in line:
                match = _TEXT.search(line)
                if match:
                    names[naming] = tidy(match[1].strip())
                    naming = ""
    return [Portal(ref, x, y, number, names.get(street, "")) for ref, x, y, number, street in rows]


def load() -> list[Portal]:
    files = sorted(FOLDER.glob("*.AD.*.gml"))
    return read(files[0]) if files else []
