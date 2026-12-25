"""HSTS supercookie codec.

Layout (N = LAB_HSTS_BITS, default 24):

    m.<zone>     marker host — pinned whenever an ID has been written. Lets the
                 reader distinguish "ID is all zeros" from "no ID present".
    b00.<zone>   bit 0 (least significant)
    ...
    bNN.<zone>   bit N-1

Writing bit i = 1  -> load https://bII.<zone>/api/hsts/write   (response carries
                      ``Strict-Transport-Security: max-age=...``)
Writing bit i = 0  -> load https://bII.<zone>/api/hsts/clear   (``max-age=0``)
Reading bit i      -> load  http://bII.<zone>/api/hsts/read    — if the browser
                      holds an HSTS policy for that host it silently upgrades the
                      request to https before it leaves the machine, so the
                      server observes the scheme and therefore the bit.
"""

from __future__ import annotations

import re
from typing import Literal, Union

MARKER_LABEL = "m"
_BIT_LABEL = re.compile(r"b(\d{2})")

Slot = Union[int, Literal["marker"]]


def bit_label(index: int) -> str:
    return f"b{index:02d}"


def labels(bits: int) -> list[str]:
    return [bit_label(i) for i in range(bits)]


def normalize_host(host: str) -> str:
    host = host.strip().lower().rstrip(".")
    # Strip a port, but leave bracketed IPv6 literals alone (never valid here anyway).
    if host.count(":") == 1:
        host = host.split(":", 1)[0]
    return host


def parse_host(host: str, zone: str, bits: int) -> Slot | None:
    """Map ``b07.<zone>`` -> 7, ``m.<zone>`` -> "marker", anything else -> None."""
    host = normalize_host(host)
    suffix = "." + zone.lower().strip(".")
    if not host.endswith(suffix):
        return None
    label = host[: -len(suffix)]
    if label == MARKER_LABEL:
        return "marker"
    match = _BIT_LABEL.fullmatch(label)
    if not match:
        return None
    index = int(match.group(1))
    return index if index < bits else None


def slot_key(slot: Slot) -> str:
    return "marker" if slot == "marker" else str(slot)


def encode(value: int, bits: int) -> list[int]:
    if value < 0 or value >= 1 << bits:
        raise ValueError("value does not fit in the configured bit width")
    return [(value >> i) & 1 for i in range(bits)]


def decode(bit_values: list[int]) -> int:
    return sum((b & 1) << i for i, b in enumerate(bit_values))
