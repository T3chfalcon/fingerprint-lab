"""Minimal PNG encoder used for tracking-pixel responses.

The HSTS read endpoint answers with an image whose *width* encodes the bit
(1px = 0, 2px = 1). Image dimensions are readable cross-origin through
``HTMLImageElement.naturalWidth`` without CORS, which is exactly how real
pixel-based side channels exfiltrate a value to the page.
"""

from __future__ import annotations

import struct
import zlib
from functools import lru_cache


def _chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)


@lru_cache(maxsize=16)
def png(width: int, height: int = 1) -> bytes:
    """Return a fully transparent RGBA PNG of the given size."""
    if not (1 <= width <= 64 and 1 <= height <= 64):
        raise ValueError("pixel dimensions out of range")
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    row = b"\x00" + b"\x00\x00\x00\x00" * width  # filter byte + transparent pixels
    idat = zlib.compress(row * height, 9)
    return b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", idat) + _chunk(b"IEND", b"")
