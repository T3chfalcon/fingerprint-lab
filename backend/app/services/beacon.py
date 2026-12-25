"""Cookieless re-identification demo (opt-in from the UI).

The page posts the hashes it computed (never raw values) only after the user
consents. We keep them in memory and answer "have I seen this browser before?"
— the same thing a fingerprinting vendor does, minus the long-term database.

Retention: every profile expires ``ttl_seconds`` after it was last seen
(LAB_STORE_TTL_SECONDS, default one hour), and at most ``max_entries``
profiles are kept. Nothing is written to disk.
"""

from __future__ import annotations

import threading
import time
from collections import OrderedDict
from typing import Any, Callable


class BeaconRegistry:
    def __init__(self, max_entries: int, ttl_seconds: float, clock: Callable[[], float] = time.time) -> None:
        self._max = max_entries
        self._ttl = ttl_seconds
        self._clock = clock
        # fingerprint -> profile, ordered oldest-seen first
        self._profiles: OrderedDict[str, dict[str, Any]] = OrderedDict()
        # component name -> component hash -> set of composite fingerprints
        self._components: dict[str, dict[str, set[str]]] = {}
        self._lock = threading.Lock()

    def _forget(self, fingerprint: str) -> None:
        profile = self._profiles.pop(fingerprint, None)
        if profile is None:
            return
        for name, value in profile["components"].items():
            bucket = self._components.get(name, {}).get(value)
            if bucket is not None:
                bucket.discard(fingerprint)
                if not bucket:
                    del self._components[name][value]

    def _expire(self, now: float) -> None:
        while self._profiles:
            fp, profile = next(iter(self._profiles.items()))
            if profile["last_seen"] + self._ttl > now and len(self._profiles) <= self._max:
                break
            self._forget(fp)

    def _closest(self, fingerprint: str, components: dict[str, str]) -> dict[str, Any] | None:
        """Compare against every other stored profile and return the best partial match.

        This is the correlation step a tracker performs when the exact
        fingerprint changed: most components may still match.
        """
        best: tuple[int, str, dict[str, Any]] | None = None
        for fp, profile in self._profiles.items():
            if fp == fingerprint:
                continue
            stored = profile["components"]
            score = sum(1 for k, v in components.items() if stored.get(k) == v)
            if score and (best is None or score > best[0]):
                best = (score, fp, profile)
        if best is None:
            return None
        _, _, profile = best
        stored = profile["components"]
        return {
            "matching": sorted(k for k, v in components.items() if stored.get(k) == v),
            "differing": sorted(k for k, v in components.items() if k in stored and stored[k] != v),
            "only_now": sorted(k for k in components if k not in stored),
            "only_before": sorted(k for k in stored if k not in components),
            "seen_seconds_ago": round(self._clock() - profile["last_seen"]),
        }

    def forget(self, fingerprint: str) -> bool:
        with self._lock:
            existed = fingerprint in self._profiles
            self._forget(fingerprint)
            return existed

    def record(self, fingerprint: str, components: dict[str, str]) -> dict[str, Any]:
        now = self._clock()
        with self._lock:
            self._expire(now)
            previous = self._profiles.get(fingerprint)
            if previous is not None:
                comparison = {"matching": sorted(components), "differing": [], "only_now": [], "only_before": [], "seen_seconds_ago": round(now - previous["last_seen"])}
            else:
                comparison = self._closest(fingerprint, components)
            seen_before = previous is not None
            first_seen = previous["first_seen"] if previous else now
            visits = (previous["visits"] if previous else 0) + 1
            self._forget(fingerprint)
            self._profiles[fingerprint] = {"first_seen": first_seen, "last_seen": now, "visits": visits, "components": dict(components)}

            matches: dict[str, int] = {}
            for name, value in components.items():
                bucket = self._components.setdefault(name, {}).setdefault(value, set())
                bucket.add(fingerprint)
                # How many *other* full profiles share this exact component value.
                matches[name] = len(bucket) - 1
            self._expire(now)

            return {
                "seen_before": seen_before,
                "visits": visits,
                "first_seen": first_seen,
                "last_seen": now,
                "known_profiles": len(self._profiles),
                "retention_seconds": self._ttl,
                "component_collisions": matches,
                # Exact match: compared with this fingerprint's previous record.
                # Otherwise: compared with the closest other stored fingerprint (None if nothing shares a component).
                "comparison": comparison,
            }

    def stats(self) -> dict[str, Any]:
        with self._lock:
            self._expire(self._clock())
            return {
                "known_profiles": len(self._profiles),
                "retention_seconds": self._ttl,
                "components": {name: len(values) for name, values in self._components.items()},
            }
