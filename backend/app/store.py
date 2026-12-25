"""Small thread-safe, bounded, expiring key/value store.

The lab deliberately keeps all server-side state in process memory: nothing is
written to disk and everything expires. Restarting the server forgets it all.
"""

from __future__ import annotations

import threading
import time
from collections import OrderedDict
from functools import lru_cache
from typing import Callable, Generic, TypeVar

from .config import get_settings

V = TypeVar("V")


class TTLStore(Generic[V]):
    def __init__(self, ttl_seconds: float, max_entries: int) -> None:
        self._ttl = ttl_seconds
        self._max = max_entries
        self._data: OrderedDict[str, tuple[float, V]] = OrderedDict()
        self._lock = threading.Lock()

    def _evict(self, now: float) -> None:
        # Entries are kept in insertion/refresh order, so expired ones sit at the front.
        while self._data:
            key, (expires, _) = next(iter(self._data.items()))
            if expires > now and len(self._data) <= self._max:
                break
            self._data.pop(key)

    def get(self, key: str) -> V | None:
        now = time.monotonic()
        with self._lock:
            item = self._data.get(key)
            if item is None or item[0] <= now:
                return None
            return item[1]

    def set(self, key: str, value: V) -> None:
        now = time.monotonic()
        with self._lock:
            self._data.pop(key, None)
            self._data[key] = (now + self._ttl, value)
            self._evict(now)

    def update(self, key: str, factory: Callable[[], V], mutate: Callable[[V], None]) -> V:
        """Atomically fetch-or-create ``key``, apply ``mutate`` and refresh its TTL."""
        now = time.monotonic()
        with self._lock:
            item = self._data.pop(key, None)
            value = item[1] if item is not None and item[0] > now else factory()
            mutate(value)
            self._data[key] = (now + self._ttl, value)
            self._evict(now)
            return value

    def __len__(self) -> int:
        with self._lock:
            self._evict(time.monotonic())
            return len(self._data)


def _new_store() -> TTLStore:
    s = get_settings()
    return TTLStore(s.store_ttl_seconds, s.store_max_entries)


@lru_cache(maxsize=1)
def hsts_sessions() -> TTLStore[dict[str, int]]:
    return _new_store()


@lru_cache(maxsize=1)
def dns_logs() -> TTLStore[list[dict]]:
    return _new_store()
