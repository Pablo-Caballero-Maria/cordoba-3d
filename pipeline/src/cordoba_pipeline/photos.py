"""Downloads the cadastre's photograph of every building, the only record of what the façades really look like.

The pictures stay in the cache: they may show people, so only what façades.py reads in them (colours, materials,
kinds of window) goes into the world. It is a public service meant to be read by programs, but with an hourly limit:
one picture at a time, slowly, never the same one twice, and it stops at the first refusal. The city centre comes first,
so it can be left at any time and run again another day.
"""

from __future__ import annotations

import asyncio
import math
import time
from io import BytesIO
from pathlib import Path

import httpx
from PIL import Image

from .catastro import Cadastre, load
from .config import RAW

SERVICE = "https://ovc.catastro.meh.es/OVCServWeb/OVCWcfLibres/OVCFotoFachada.svc/RecuperarFotoFachadaGet"
FOLDER = RAW / "facades"
# Where people walk most: Plaza de las Tendillas.
CENTRE = (343_520.0, 4_194_480.0)
WIDTH = 640
# The service refuses who asks too much in an hour: this is well under half of what it takes.
PACE = 1.5


def by_distance(cadastre: Cadastre) -> list[str]:
    """The references of every building, from the centre outwards."""
    found: dict[str, float] = {}
    for part in cadastre.parts:
        x, y = part.polygons[0][0][0]
        away = math.hypot(x - CENTRE[0], y - CENTRE[1])
        found[part.building] = min(away, found.get(part.building, math.inf))
    return [ref for ref in sorted(found, key=found.__getitem__) if len(ref) == 14]


def shrink(body: bytes) -> bytes | None:
    """The picture at the size it is studied, or nothing when the answer isn't a picture."""
    try:
        picture = Image.open(BytesIO(body)).convert("RGB")
    except OSError:
        return None
    if picture.width < 200:
        return None
    small = picture.resize((WIDTH, round(picture.height * WIDTH / picture.width)), Image.Resampling.LANCZOS)
    out = BytesIO()
    small.save(out, "JPEG", quality=84)
    return out.getvalue()


class Refused(Exception):
    """The service has had enough of us for this hour."""


def refuses(status: int, body: bytes) -> bool:
    """The hourly limit is announced with a page of a few words, not with the code meant for it."""
    return status in (403, 429) or (len(body) < 2000 and b"limite de peticiones" in body.lower())


async def _all(
    refs: list[str], folder: Path, pace: float = PACE, transport: httpx.AsyncBaseTransport | None = None
) -> int:
    """Downloads what is missing, one picture every `pace` seconds. Returns how many buildings were asked about."""
    folder.mkdir(parents=True, exist_ok=True)
    missing = [ref for ref in refs if not (folder / f"{ref}.jpg").exists() and not (folder / f"{ref}.none").exists()]
    headers = {"User-Agent": "city3d-pipeline/1.0 (open data map builder)"}
    timeout = httpx.Timeout(40, connect=15)
    async with httpx.AsyncClient(timeout=timeout, headers=headers, transport=transport) as client:
        for done, ref in enumerate(missing):
            started = time.monotonic()
            for attempt in range(4):
                try:
                    answer = await client.get(SERVICE, params={"ReferenciaCatastral": ref})
                except httpx.HTTPError:
                    await asyncio.sleep(pace * 3 * 2**attempt)
                    continue
                if refuses(answer.status_code, answer.content):
                    raise Refused(f"{done} of {len(missing)} buildings before the hourly limit")
                if answer.status_code < 400:
                    picture = shrink(answer.content)
                    (folder / f"{ref}.{'jpg' if picture else 'none'}").write_bytes(picture or b"")
                    break
                await asyncio.sleep(pace * 3 * 2**attempt)
            if done % 250 == 249:
                print(f"  {done + 1}/{len(missing)} buildings", flush=True)
            await asyncio.sleep(max(0.0, pace - (time.monotonic() - started)))
    return len(missing)


def main() -> None:
    """`uv run cordoba-photos`."""
    try:
        asyncio.run(_all(by_distance(load()), FOLDER))
    except Refused as refused:
        print(f"The cadastre asks to stop: {refused}. Run this again in an hour: it goes on where it was.")


if __name__ == "__main__":
    main()
