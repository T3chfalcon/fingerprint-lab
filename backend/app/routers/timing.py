"""Subresources for the cache-timing side-channel experiment.

``/asset/{token}`` is aggressively cacheable, so the first fetch of a token
goes over the network and every later fetch is served from the HTTP cache.
``Timing-Allow-Origin: *`` lets Resource Timing expose full phase breakdowns
(and ``transferSize``, which is itself a cache-hit oracle) even cross-origin.
"""

from __future__ import annotations

import hashlib
import time
from typing import Annotated

from fastapi import APIRouter, Path, Query, Request, Response

router = APIRouter(prefix="/api/timing", tags=["timing"])

TOKEN = r"^[A-Za-z0-9_-]{4,64}$"


def _payload(token: str, kb: int) -> bytes:
    # Deterministic, incompressible bytes: the same token always yields the same body.
    return hashlib.shake_256(f"{token}:{kb}".encode()).digest(kb * 1024)


@router.get("/asset/{token}")
def asset(
    request: Request,
    token: Annotated[str, Path(pattern=TOKEN)],
    kb: Annotated[int, Query(ge=1, le=2048)] = 256,
) -> Response:
    t0 = time.perf_counter()
    etag = '"' + hashlib.sha256(f"{token}:{kb}".encode()).hexdigest()[:32] + '"'
    common = {
        "Cache-Control": "public, max-age=600, immutable",
        "ETag": etag,
        "Timing-Allow-Origin": "*",
    }
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=common)
    body = _payload(token, kb)
    common["Server-Timing"] = f"gen;dur={(time.perf_counter() - t0) * 1000:.3f}"
    return Response(content=body, media_type="application/octet-stream", headers=common)


@router.get("/ping")
def ping() -> Response:
    return Response(
        content=f'{{"server_ns":{time.time_ns()}}}',
        media_type="application/json",
        headers={"Cache-Control": "no-store", "Timing-Allow-Origin": "*"},
    )
