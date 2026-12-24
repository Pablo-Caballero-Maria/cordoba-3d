"""How the façade of every building looks: colours, material and what hangs from it.

The cadastre's photographs say it (facades.py). A building nobody photographed gets what is usual in its kind.
"""

from __future__ import annotations

from dataclasses import astuple, dataclass
from enum import IntEnum, IntFlag

from .buildings import Style

Rgb = tuple[int, int, int]


class Material(IntEnum):
    """What a wall is made of (src/lib/world/styles.ts mirrors these numbers)."""

    PLASTER = 0
    BRICK = 1
    ASHLAR = 2
    CONCRETE = 3
    SHEET = 4
    GLASS = 5
    TILE = 6


class Trait(IntFlag):
    """What a façade has (src/lib/world/styles.ts mirrors these numbers)."""

    BALCONIES = 1
    GRILLES = 2
    BLINDS = 4
    AWNINGS = 8
    GLAZED = 16
    SOLID = 32
    SHOPS = 64
    FRAMED = 128


@dataclass(slots=True)
class Look:
    """24 bytes: four colours, each with a number behind it, and the usual window."""

    wall: Rgb
    material: int
    trim: Rgb
    # Decimetres; 0 when there is none.
    plinth: int
    door: Rgb
    # A terrace every so many windows; 0 for none.
    terraces: int
    metal: Rgb
    traits: int
    # From one window to the next, its width, its height and its sill, in units of 5 cm; and how many have bars, out of
    # 255. Nothing if nobody has measured it: then it is the usual of its style.
    layout: tuple[int, ...] | None = None

    def pack(self) -> bytes:
        wall, material, trim, plinth, door, terraces, metal, traits, layout = astuple(self)
        window = (*(layout or ()), *bytes(8))[:8]
        return bytes([*wall, material, *trim, plinth, *door, terraces, *metal, traits, *window])


def _pick(options: list[tuple[float, Rgb]], share: float) -> Rgb:
    for limit, colour in options:
        if share < limit:
            return colour
    return options[-1][1]


def shade(colour: Rgb, share: float) -> Rgb:
    """A lighter or darker version of a colour."""
    red, green, blue = (min(round(c * share), 250) for c in colour)
    return red, green, blue


WHITES = [(0.5, (244, 241, 233)), (0.68, (241, 232, 212)), (0.8, (236, 214, 168)), (0.9, (229, 199, 156)),
          (1, (226, 218, 206))]  # fmt: skip
ACCENTS = [(0.4, (212, 160, 74)), (0.55, (78, 110, 148)), (0.75, (150, 146, 138)), (0.9, (158, 92, 66)),
           (1, (96, 114, 86))]  # fmt: skip
STUCCOS = [(0.25, (231, 217, 186)), (0.45, (220, 196, 156)), (0.62, (226, 204, 186)), (0.85, (234, 229, 218)),
           (1, (203, 162, 130))]  # fmt: skip
BRICKS = [(0.3, (168, 104, 80)), (0.5, (184, 130, 100)), (0.72, (200, 162, 120)), (0.86, (148, 86, 68)),
          (1, (216, 200, 176))]  # fmt: skip
RENDERS = [(0.4, (235, 231, 222)), (0.6, (212, 204, 190)), (0.75, (182, 130, 102)), (0.9, (223, 207, 178)),
           (1, (172, 166, 158))]  # fmt: skip
SHEETS = [(0.4, (206, 204, 198)), (0.6, (220, 211, 193)), (0.75, (152, 168, 179)), (0.88, (184, 134, 110)),
          (1, (130, 146, 130))]  # fmt: skip
WOODS = [(0.5, (92, 60, 38)), (0.7, (62, 42, 30)), (0.85, (50, 72, 60)), (1, (118, 82, 52))]
IRON: Rgb = (40, 38, 36)
WHITE_METAL: Rgb = (214, 213, 208)


def usual(style: int, seed: int, floors: int = 2) -> Look:
    """The commonest look of a kind of building; `seed` tells its neighbours apart."""

    def luck(turn: int) -> float:
        return ((seed * 2654435761 + turn * 40503) >> 7) % 997 / 997

    door = _pick(WOODS, luck(4))
    if style in (Style.WHITEWASHED, Style.VILLA):
        villa = style == Style.VILLA
        wall = _pick(WHITES, luck(1) * (0.85 if villa else 1))
        traits = Trait.GRILLES | Trait.BLINDS if villa else Trait.GRILLES | Trait.BALCONIES
        if luck(3) < 0.45:
            traits |= Trait.FRAMED
        plinth = 9 if luck(2) < 0.62 else 0
        return Look(wall, Material.PLASTER, _pick(ACCENTS, luck(5)), plinth, door, 0, IRON, traits)
    if style == Style.PLASTER:
        wall = _pick(STUCCOS, luck(1))
        trim = shade(wall, 1.08)
        traits = Trait.BALCONIES | Trait.FRAMED | (Trait.SHOPS if floors > 1 and luck(6) < 0.6 else 0)
        return Look(wall, Material.PLASTER, trim, 6, door, 0, IRON, int(traits))
    if style in (Style.BRICK, Style.MODERN):
        brick = style == Style.BRICK
        wall = _pick(BRICKS if brick else RENDERS, luck(1))
        trim = (222, 213, 197) if brick else shade(wall, 0.88)
        traits = Trait.BLINDS | (Trait.SOLID if luck(2) < 0.5 else 0)
        traits |= Trait.SHOPS if floors > 3 and luck(6) < 0.6 else 0
        traits |= Trait.AWNINGS if luck(7) < 0.7 else 0
        terraces = (2 if luck(8) < 0.5 else 3) if floors > 2 else 0
        material = Material.BRICK if brick else Material.PLASTER
        return Look(wall, material, trim, 0, (70, 66, 62), terraces, WHITE_METAL, int(traits))
    if style == Style.INDUSTRIAL:
        return Look(_pick(SHEETS, luck(1)), Material.SHEET, (150, 150, 150), 0, (120, 128, 134), 0, (120, 124, 128), 0)
    if style == Style.GLASS:
        return Look((172, 176, 178), Material.GLASS, (176, 178, 178), 0, (70, 74, 78), 0, (150, 154, 158), 0)
    if style == Style.ARCADED:
        return Look((206, 146, 104), Material.BRICK, (236, 214, 172), 0, door, 0, (52, 70, 58), int(Trait.BALCONIES))
    if style == Style.STONE:
        light = luck(1)
        wall = (round(204 - 16 * light), round(178 - 20 * light), round(134 - 20 * light))
        return Look(wall, Material.ASHLAR, (214, 192, 150), 0, door, 0, IRON, 0)
    return Look((226, 218, 204), Material.PLASTER, (200, 192, 178), 0, door, 0, IRON, 0)
