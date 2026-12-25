"""Runtime configuration.

Every setting is read once from an environment variable prefixed with ``LAB_``.
Nothing here is secret; the lab keeps no credentials.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache


def _env_str(name: str) -> str | None:
    raw = os.getenv(name)
    if raw is None:
        return None
    raw = raw.strip()
    return raw or None


def _env_bool(name: str, default: bool) -> bool:
    raw = _env_str(name)
    if raw is None:
        return default
    return raw.lower() in {"1", "true", "yes", "on"}


def _env_int(name: str, default: int, *, lo: int, hi: int) -> int:
    raw = _env_str(name)
    if raw is None:
        return default
    value = int(raw)
    if not lo <= value <= hi:
        raise ValueError(f"{name} must be between {lo} and {hi}, got {value}")
    return value


@dataclass(frozen=True)
class Settings:
    # Origins allowed to call the API cross-origin (the Vite dev server by default).
    cors_origins: tuple[str, ...]

    # --- HSTS supercookie -------------------------------------------------
    # Live mode: the registrable zone whose wildcard (*.<zone>) points at this
    # server through a TLS-terminating proxy. Unset = live mode disabled.
    hsts_base_domain: str | None
    # Pseudo-zone used for hostnames in local simulation mode. Never resolved.
    hsts_sim_domain: str
    hsts_bits: int
    hsts_max_age: int
    # Allow the X-Lab-Simulated-Scheme header and ?host= addressing. Turn this
    # OFF for a public live deployment so the real transport scheme is used.
    allow_simulation: bool

    # --- Authoritative DNS probe (ECS / resolver leak) --------------------
    dns_zone: str | None
    dns_listen_host: str
    dns_listen_port: int
    dns_answer_ip: str

    # --- Optional GeoIP (MaxMind GeoLite2-City .mmdb) ---------------------
    geoip_db_path: str | None

    # --- Built frontend to serve at / (set in the Docker image) ------------
    static_dir: str | None

    # --- In-memory stores (HSTS read sessions, DNS logs, beacons) ----------
    store_ttl_seconds: int
    store_max_entries: int

    # --- Abuse protection --------------------------------------------------
    rate_limit_enabled: bool
    max_body_bytes: int
    # Interactive API docs (/docs, /redoc) load scripts from a CDN, so they are
    # off unless explicitly enabled for local development.
    enable_api_docs: bool


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    origins = _env_str("LAB_CORS_ORIGINS") or "http://localhost:5173,http://127.0.0.1:5173"
    cors = tuple(o.strip() for o in origins.split(",") if o.strip())
    for origin in cors:
        # A wildcard would let any website call the API from a visitor's browser.
        if origin == "*" or not origin.startswith(("http://", "https://")) or origin.endswith("/"):
            raise ValueError(f"LAB_CORS_ORIGINS must list exact origins such as https://lab.example.com (no '*', no trailing slash); got {origin!r}")
    return Settings(
        cors_origins=cors,
        hsts_base_domain=(_env_str("LAB_HSTS_BASE_DOMAIN") or "").lower().strip(".") or None,
        hsts_sim_domain=(_env_str("LAB_HSTS_SIM_DOMAIN") or "hsts.lab.test").lower().strip("."),
        hsts_bits=_env_int("LAB_HSTS_BITS", 24, lo=4, hi=32),
        hsts_max_age=_env_int("LAB_HSTS_MAX_AGE", 31_536_000, lo=60, hi=63_072_000),
        allow_simulation=_env_bool("LAB_ALLOW_SIMULATION", True),
        dns_zone=(_env_str("LAB_DNS_ZONE") or "").lower().strip(".") or None,
        dns_listen_host=_env_str("LAB_DNS_LISTEN_HOST") or "0.0.0.0",
        dns_listen_port=_env_int("LAB_DNS_LISTEN_PORT", 5353, lo=1, hi=65535),
        dns_answer_ip=_env_str("LAB_DNS_ANSWER_IP") or "127.0.0.1",
        geoip_db_path=_env_str("LAB_GEOIP_DB"),
        static_dir=_env_str("LAB_STATIC_DIR"),
        store_ttl_seconds=_env_int("LAB_STORE_TTL_SECONDS", 3600, lo=30, hi=30 * 86400),
        store_max_entries=_env_int("LAB_STORE_MAX_ENTRIES", 10_000, lo=100, hi=1_000_000),
        rate_limit_enabled=_env_bool("LAB_RATE_LIMIT", True),
        # The largest legitimate body is the network report (~4 KB); 64 KB leaves wide headroom.
        max_body_bytes=_env_int("LAB_MAX_BODY_BYTES", 65_536, lo=1024, hi=10_485_760),
        enable_api_docs=_env_bool("LAB_ENABLE_API_DOCS", False),
    )
