"""Optional IP geolocation using a local MaxMind GeoLite2-City database.

No network lookups are ever made. If ``LAB_GEOIP_DB`` is unset or the file is
missing, every lookup returns ``None`` and the timezone/IP cross-check reports
itself as unavailable instead of guessing.
"""

from __future__ import annotations

import ipaddress
import logging
import os
from functools import lru_cache
from typing import Any

from ..config import get_settings

log = logging.getLogger(__name__)


@lru_cache(maxsize=1)
def _reader() -> Any | None:
    path = get_settings().geoip_db_path
    if not path:
        return None
    if not os.path.isfile(path):
        log.warning("LAB_GEOIP_DB=%s does not exist; GeoIP disabled", path)
        return None
    import maxminddb  # imported lazily so the dependency stays optional at runtime

    return maxminddb.open_database(path)


def available() -> bool:
    return _reader() is not None


def lookup(ip: str) -> dict | None:
    reader = _reader()
    if reader is None:
        return None
    try:
        if not ipaddress.ip_address(ip).is_global:
            return None
        rec = reader.get(ip)
    except ValueError:
        return None
    if not rec:
        return None
    return {
        "country": (rec.get("country") or {}).get("iso_code"),
        "city": ((rec.get("city") or {}).get("names") or {}).get("en"),
        "time_zone": (rec.get("location") or {}).get("time_zone"),
        "accuracy_radius_km": (rec.get("location") or {}).get("accuracy_radius"),
    }
