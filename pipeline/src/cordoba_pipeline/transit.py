"""AUCORSA's timetable (GTFS), compact enough to know in the browser where every bus is right now."""

from __future__ import annotations

import csv
from collections import defaultdict
from datetime import date
from pathlib import Path

import numpy as np
import shapely

from .config import CITY, RAW, to_local
from .osm import LAT_LON


def _rows(name: str) -> list[dict[str, str]]:
    with Path(RAW / "gtfs" / f"{name}.txt").open(encoding="utf-8-sig", newline="") as file:
        return list(csv.DictReader(file))


def seconds(clock: str) -> int:
    """ "25:10:00" is ten past one in the morning of the next day."""
    hours, minutes, rest = clock.split(":")
    return int(hours) * 3600 + int(minutes) * 60 + int(rest)


def _simplify(points: np.ndarray, tolerance: float = 1.5) -> np.ndarray:
    return np.asarray(shapely.LineString(points).simplify(tolerance).coords)


def day_types(dates: list[dict[str, str]]) -> dict[str, list[str]]:
    """The services of a typical working day, Saturday and Sunday: those that run on most of them."""
    by_date: dict[str, set[str]] = defaultdict(set)
    for row in dates:
        if row["exception_type"] == "1":
            by_date[row["date"]].add(row["service_id"])
    groups: dict[str, list[set[str]]] = {"workday": [], "saturday": [], "sunday": []}
    for text, services in by_date.items():
        weekday = date(int(text[:4]), int(text[4:6]), int(text[6:])).weekday()
        groups["saturday" if weekday == 5 else "sunday" if weekday == 6 else "workday"].append(services)
    typical = {}
    for kind, days in groups.items():
        # Holidays run a Sunday service on working days: the biggest day is the typical one.
        typical[kind] = sorted(max(days, key=len)) if days else []
    return typical


def build() -> dict:
    """Lines, their stops and, per route shape, when each bus leaves and how long it takes to every stop."""
    routes = {r["route_id"]: r for r in _rows("routes")}
    stops = {}
    for row in _rows("stops"):
        x, y = LAT_LON.transform(float(row["stop_lon"]), float(row["stop_lat"]))
        stops[row["stop_id"]] = (row["stop_name"], x, y)
    shapes: dict[str, list[tuple[int, float, float]]] = defaultdict(list)
    for row in _rows("shapes"):
        x, y = LAT_LON.transform(float(row["shape_pt_lon"]), float(row["shape_pt_lat"]))
        shapes[row["shape_id"]].append((int(row["shape_pt_sequence"]), x, y))
    trips = {t["trip_id"]: t for t in _rows("trips")}
    calls: dict[str, list[tuple[int, str, int]]] = defaultdict(list)
    for row in _rows("stop_times"):
        if row["departure_time"]:
            calls[row["trip_id"]].append((int(row["stop_sequence"]), row["stop_id"], seconds(row["departure_time"])))
    services = day_types(_rows("calendar_dates"))

    stop_index: dict[str, int] = {}
    patterns: dict[tuple, dict] = {}
    for trip_id, trip in trips.items():
        when = calls.get(trip_id)
        used_on = [kind for kind, members in services.items() if trip["service_id"] in members]
        if not when or not used_on or trip["shape_id"] not in shapes:
            continue
        when.sort()
        ids = tuple(stop for _, stop, _ in when)
        key = (trip["route_id"], trip["shape_id"], ids)
        if key not in patterns:
            line = np.array([(x, y) for _, x, y in sorted(shapes[trip["shape_id"]])])
            if not any(CITY.contains(*point) for point in line):
                continue
            patterns[key] = {
                "route": trip["route_id"],
                "headsign": trip["trip_headsign"],
                "line": _simplify(line),
                "stops": [stop_index.setdefault(s, len(stop_index)) for s in ids],
                "places": [stops[s][1:] for s in ids],
                "offsets": [],
                "trips": {"workday": [], "saturday": [], "sunday": []},
            }
        pattern = patterns[key]
        start = when[0][2]
        pattern["offsets"].append([t - start for _, _, t in when])
        for kind in used_on:
            pattern["trips"][kind].append(start)
    return {
        "lines": [
            {
                "id": key,
                "name": r["route_short_name"],
                "title": r["route_long_name"],
                "color": f"#{r['route_color']}",
            }
            for key, r in routes.items()
        ],
        "stops": [[stops[s][0], *(round(v, 1) for v in to_local(stops[s][1], stops[s][2]))] for s in stop_index],
        "patterns": [_pack(pattern) for pattern in patterns.values()],
    }


def _pack(pattern: dict) -> dict:
    line = pattern["line"]
    local = np.column_stack(to_local(line[:, 0], line[:, 1]))
    along = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(local, axis=0).T))])
    distances, floor = [], 0.0
    for x, y in pattern["places"]:
        px, pz = to_local(x, y)
        distances.append(floor := _project(local, along, px, pz, floor))
    offsets = np.median(np.array(pattern["offsets"]), axis=0).astype(int)
    return {
        "line": pattern["route"],
        "headsign": pattern["headsign"],
        "path": local.round(1).ravel().tolist(),
        "stops": pattern["stops"],
        "distances": [round(d) for d in distances],
        "offsets": np.maximum.accumulate(offsets).tolist(),
        "trips": {kind: sorted(starts) for kind, starts in pattern["trips"].items()},
    }


def _project(line: np.ndarray, along: np.ndarray, x: float, z: float, floor: float) -> float:
    """How far along the route a stop is, never before the previous stop (routes may pass twice)."""
    start, step = line[:-1], np.diff(line, axis=0)
    length = np.maximum((step**2).sum(axis=1), 1e-9)
    share = np.clip(((np.array([x, z]) - start) * step).sum(axis=1) / length, 0, 1)
    gap = np.hypot(*(start + step * share[:, None] - (x, z)).T)
    place = along[:-1] + share * np.sqrt(length)
    ahead = place >= floor - 1
    if not ahead.any():
        return floor
    cost = np.where(ahead, gap + (place - floor) * 0.002, np.inf)
    return max(float(place[int(np.argmin(cost))]), floor)
