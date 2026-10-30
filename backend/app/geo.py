"""Geofence helpers — Haversine distance and untrusted device-location validation."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any


EARTH_RADIUS_M = 6_371_000.0


@dataclass(frozen=True)
class GeoPoint:
    lat: float
    lng: float


def haversine_meters(a: GeoPoint, b: GeoPoint) -> float:
    lat1, lon1 = math.radians(a.lat), math.radians(a.lng)
    lat2, lon2 = math.radians(b.lat), math.radians(b.lng)
    dlat = lat2 - lat1
    dlon = lon2 - lon1
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(h))


def parse_wgs84(lat: Any, lng: Any) -> GeoPoint | None:
    try:
        lat_f = float(lat)
        lng_f = float(lng)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(lat_f) or not math.isfinite(lng_f):
        return None
    if not (-90.0 <= lat_f <= 90.0 and -180.0 <= lng_f <= 180.0):
        return None
    return GeoPoint(lat=lat_f, lng=lng_f)


@dataclass(frozen=True)
class DeviceLocationResult:
    ok: bool
    point: GeoPoint | None
    reason: str | None


def validate_device_location(
    payload: dict | None,
    *,
    now: datetime | None = None,
    max_age_seconds: int = 120,
    max_accuracy_meters: float = 100.0,
) -> DeviceLocationResult:
    """Validate untrusted device GPS. Fail closed when required and invalid."""
    now = now or datetime.now(timezone.utc)
    if not payload:
        return DeviceLocationResult(False, None, "LOCATION_MISSING")
    if str(payload.get("source") or "") != "device":
        return DeviceLocationResult(False, None, "LOCATION_SOURCE_INVALID")
    point = parse_wgs84(payload.get("lat"), payload.get("lng"))
    if point is None:
        return DeviceLocationResult(False, None, "LOCATION_COORD_INVALID")
    try:
        accuracy = float(payload.get("accuracy_m"))
    except (TypeError, ValueError):
        return DeviceLocationResult(False, None, "LOCATION_ACCURACY_INVALID")
    if not math.isfinite(accuracy) or accuracy < 0 or accuracy > max_accuracy_meters:
        return DeviceLocationResult(False, None, "LOCATION_ACCURACY_EXCEEDED")
    raw_ts = payload.get("captured_at")
    try:
        if isinstance(raw_ts, datetime):
            captured = raw_ts
        else:
            captured = datetime.fromisoformat(str(raw_ts).replace("Z", "+00:00"))
        if captured.tzinfo is None:
            captured = captured.replace(tzinfo=timezone.utc)
    except (TypeError, ValueError):
        return DeviceLocationResult(False, None, "LOCATION_TIMESTAMP_INVALID")
    if captured > now + timedelta(seconds=60):
        return DeviceLocationResult(False, None, "LOCATION_TIMESTAMP_FUTURE")
    if now - captured > timedelta(seconds=max_age_seconds):
        return DeviceLocationResult(False, None, "LOCATION_STALE")
    return DeviceLocationResult(True, point, None)


def point_inside_geofence(point: GeoPoint, center: GeoPoint, radius_m: float) -> bool:
    """Boundary is inclusive (exact radius counts as inside)."""
    return haversine_meters(point, center) <= float(radius_m)
