"""How the camera of a cadastre's photograph looked at the façade.

The photographs are flat cuts of the panoramas a car took, always with one of a few zooms and nearly level. In a
town almost every line is either vertical or runs along a wall, so the lines of a picture say how it was turned, and
with that the façade can be seen as if from right in front (`Pose.wall`).

Directions are of the camera: x to the right of the picture, y down and z into it.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

# Points. Each zoom is 1.19 times the one before, from a field of view of 125 degrees to one of 77.
ZOOMS = (167.5, 200.0, 239.0, 285.0, 340.0, 405.0)
SIZE = (640, 480)

# A line this far from a direction (radians) does not follow it.
CLOSE = math.radians(1.6)
SHORTEST = 22.0


@dataclass(frozen=True, slots=True)
class Pose:
    """The directions of a wall seen by the camera, and how much of the picture's lines agree with them."""

    zoom: float
    down: np.ndarray
    right: np.ndarray
    ahead: np.ndarray
    support: float

    def rays(self, x: np.ndarray, y: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """Where some points of the picture look: to the right along the wall, up and towards it."""
        ray = np.stack([x - SIZE[0] / 2, y - SIZE[1] / 2, np.full(np.shape(x), self.zoom)], axis=-1)
        return ray @ self.right, -(ray @ self.down), ray @ self.ahead

    def points(self, right: np.ndarray, up: np.ndarray, ahead: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """The points of the picture where some directions are seen; NaN behind the camera."""
        ray = right[..., None] * self.right - up[..., None] * self.down + ahead[..., None] * self.ahead
        depth = np.where(ray[..., 2] > 0.05, ray[..., 2], np.nan)
        return ray[..., 0] / depth * self.zoom + SIZE[0] / 2, ray[..., 1] / depth * self.zoom + SIZE[1] / 2


def _planes(lines: np.ndarray, zoom: float) -> np.ndarray:
    """The plane each line makes with the camera: a direction in space is on it if the line follows it."""
    depth = np.full(len(lines), zoom)
    first = np.column_stack([lines[:, 0] - SIZE[0] / 2, lines[:, 1] - SIZE[1] / 2, depth])
    last = np.column_stack([lines[:, 2] - SIZE[0] / 2, lines[:, 3] - SIZE[1] / 2, depth])
    normal = np.cross(first, last)
    return normal / np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-9)


def _support(planes: np.ndarray, length: np.ndarray, directions: np.ndarray) -> np.ndarray:
    """How many points of line follow each direction."""
    return (np.clip(1 - np.abs(planes @ directions.T) / CLOSE, 0, 1) * length[:, None]).sum(0)


def _settle(planes: np.ndarray, length: np.ndarray, direction: np.ndarray) -> np.ndarray:
    """The direction that best fits the lines that nearly follow it."""
    for _ in range(4):
        weight = np.clip(1 - np.abs(planes @ direction) / CLOSE, 0, 1) * length
        if weight.sum() < 1e-6:
            break
        _, vectors = np.linalg.eigh((planes * weight[:, None]).T @ planes)
        direction = vectors[:, 0] * np.sign(vectors[:, 0] @ direction)
    return direction


def _look(lines: np.ndarray, zoom: float, rng: np.random.Generator) -> Pose | None:
    planes = _planes(lines, zoom)
    across, down = np.abs(lines[:, 2] - lines[:, 0]), np.abs(lines[:, 3] - lines[:, 1])
    length = np.hypot(across, down).clip(0, 160)
    steep = np.flatnonzero(down > across * math.tan(math.radians(50)))
    if len(steep) < 3:
        return None
    pairs = rng.choice(steep, (300, 2), p=length[steep] / length[steep].sum())
    guesses = np.cross(planes[pairs[:, 0]], planes[pairs[:, 1]])
    size = np.linalg.norm(guesses, axis=1)
    guesses = np.vstack([guesses[size > 1e-3] / size[size > 1e-3, None], [[0.0, 1.0, 0.0]]])
    guesses *= np.where(guesses[:, 1:2] < 0, -1, 1)
    # The car leans little; the camera is only raised or lowered.
    guesses = guesses[(guesses[:, 1] > 0.72) & (np.abs(guesses[:, 0]) < 0.26)]
    if not len(guesses):
        return None
    best = guesses[np.argmax(_support(planes[steep], length[steep], guesses))]
    plumb = _settle(planes[steep], length[steep], best)
    upright = float(_support(planes[steep], length[steep], plumb[None])[0])

    level = np.cross(plumb, [0.0, 0.0, 1.0])
    level /= np.linalg.norm(level)
    turn = np.radians(np.arange(-80, 80.5, 0.5))[:, None]
    walls = np.cos(turn) * level + np.sin(turn) * np.cross(level, plumb)
    others = np.abs(planes @ plumb) > CLOSE * 2
    if others.sum() < 3:
        return None
    # Between two streets, the one that is seen more from the front.
    found = _support(planes[others], length[others], walls) * np.cos(turn[:, 0]) ** 0.25
    right = walls[int(np.argmax(found))]
    right = right if right[0] > 0 else -right
    return Pose(zoom, plumb, right, np.cross(right, plumb), upright + float(found.max()))


def lines_of(grey: np.ndarray, built: np.ndarray) -> np.ndarray:
    """The straight lines of the buildings of a picture: x and y of both ends."""
    import cv2

    found = cv2.createLineSegmentDetector(cv2.LSD_REFINE_STD).detect(grey)[0]
    if found is None:
        return np.zeros((0, 4))
    lines = found.reshape(-1, 4).astype(np.float64)
    lines = lines[np.hypot(lines[:, 2] - lines[:, 0], lines[:, 3] - lines[:, 1]) > SHORTEST]
    col = ((lines[:, 0] + lines[:, 2]) / 2).astype(int).clip(0, built.shape[1] - 1)
    row = ((lines[:, 1] + lines[:, 3]) / 2).astype(int).clip(0, built.shape[0] - 1)
    return lines[built[row, col]]


def pose(lines: np.ndarray) -> Pose | None:
    """How the camera was turned, or nothing if the picture has too few lines to tell."""
    if len(lines) < 8:
        return None
    looks = [_look(lines, zoom, np.random.default_rng(1)) for zoom in ZOOMS]
    best = max((one for one in looks if one), key=lambda one: one.support, default=None)
    return best if best and best.support > 350 else None
