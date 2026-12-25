"""HSTS supercookie endpoints.

=============================================================================
PRODUCTION (LIVE) SETUP — required for the real attack, not for the simulator
=============================================================================
The browser keeps HSTS policy per *hostname*, so the tracker needs N+1 real
hostnames under a zone it controls, all routed to this app:

  DNS     *.hsts.example.com.   A/AAAA  <your proxy IP>         (wildcard record)
  TLS     one wildcard certificate for *.hsts.example.com (ACME DNS-01 challenge,
          since HTTP-01 cannot issue wildcards)
  Proxy   Caddy/Nginx listening on BOTH :80 and :443 for *.hsts.example.com,
          *without* redirecting :80 -> :443 and *without* adding its own HSTS
          header. It must pass the original Host header and set
          X-Forwarded-Proto to the real scheme (http|https).
  App     LAB_HSTS_BASE_DOMAIN=hsts.example.com
          LAB_ALLOW_SIMULATION=false
          uvicorn ... --proxy-headers --forwarded-allow-ips=<proxy IP>

Pitfalls that silently break it:
  * The zone must not be covered by an HSTS policy with includeSubDomains
    (from the parent site or the browser preload list). Whole TLDs such as
    .dev, .app, .page are preloaded — every bit would read as 1.
  * Modern browsers auto-upgrade mixed-content images. The *read* phase must be
    triggered from a page loaded over http:// (or through top-level redirects),
    otherwise every http:// probe is upgraded regardless of HSTS.
  * Safari only accepts HSTS for the hostname being loaded or its eTLD+1, and
    Firefox partitions HSTS by top-level site. The lab shows this honestly:
    a read that returns no marker means the browser defended itself.

See deploy/Caddyfile and deploy/nginx.conf for complete examples.
=============================================================================
"""

from __future__ import annotations

import secrets
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, Response

from ..config import Settings, get_settings
from ..services import hsts as codec
from ..services.pixel import png
from ..store import hsts_sessions

router = APIRouter(prefix="/api/hsts", tags=["hsts"])

SESSION_PATTERN = r"^[A-Za-z0-9_-]{8,64}$"
SIM_SCHEME_HEADER = "x-lab-simulated-scheme"


def _effective_scheme(request: Request, settings: Settings) -> tuple[str, str]:
    """Return (scheme, source). In simulation the browser model tells us which
    scheme the request *would* have used after its own HSTS rewrite."""
    simulated = (request.headers.get(SIM_SCHEME_HEADER) or "").lower()
    if simulated:
        if not settings.allow_simulation:
            raise HTTPException(403, "Simulation is disabled on this deployment")
        if simulated not in {"http", "https"}:
            raise HTTPException(400, "X-Lab-Simulated-Scheme must be http or https")
        return simulated, "simulated"
    # With uvicorn --proxy-headers, request.url.scheme already reflects a trusted
    # X-Forwarded-Proto, so this is the scheme the browser actually used.
    return request.url.scheme, "transport"


def _resolve_slot(request: Request, host: str | None, settings: Settings) -> tuple[str, codec.Slot]:
    if host is not None:
        if not settings.allow_simulation:
            raise HTTPException(403, "Explicit ?host= addressing is only allowed in simulation mode")
        zone = settings.hsts_sim_domain
        target = host
    else:
        if not settings.hsts_base_domain:
            raise HTTPException(409, "Live mode is not configured (LAB_HSTS_BASE_DOMAIN is unset)")
        zone = settings.hsts_base_domain
        target = request.headers.get("host", "")
    slot = codec.parse_host(target, zone, settings.hsts_bits)
    if slot is None:
        raise HTTPException(400, f"{codec.normalize_host(target)!r} is not a bit host under {zone}")
    return codec.normalize_host(target), slot


def _pixel(width: int, headers: dict[str, str]) -> Response:
    headers = {"Cache-Control": "no-store, max-age=0", **headers}
    return Response(content=png(width, 1), media_type="image/png", headers=headers)


@router.get("/config")
def hsts_config(settings: Annotated[Settings, Depends(get_settings)]) -> dict:
    return {
        "bits": settings.hsts_bits,
        "marker_label": codec.MARKER_LABEL,
        "labels": codec.labels(settings.hsts_bits),
        "max_age": settings.hsts_max_age,
        "live": {
            "enabled": settings.hsts_base_domain is not None,
            "base_domain": settings.hsts_base_domain,
        },
        "simulation": {
            "enabled": settings.allow_simulation,
            "domain": settings.hsts_sim_domain,
        },
    }


@router.post("/allocate")
def allocate(settings: Annotated[Settings, Depends(get_settings)]) -> dict:
    """Mint a fresh tracking ID, as the tracker would on a first visit."""
    n = settings.hsts_bits
    value = secrets.randbits(n) or 1
    return {
        "id": value,
        "hex": f"{value:0{(n + 3) // 4}x}",
        "bits": codec.encode(value, n),
        "labels": codec.labels(n),
        "marker_label": codec.MARKER_LABEL,
    }


@router.get("/write")
def write(
    request: Request,
    settings: Annotated[Settings, Depends(get_settings)],
    host: Annotated[str | None, Query(max_length=253)] = None,
) -> Response:
    """Pin HSTS on one bit host (bit = 1, or the marker)."""
    target, slot = _resolve_slot(request, host, settings)
    scheme, source = _effective_scheme(request, settings)
    headers = {
        "X-Lab-Host": target,
        "X-Lab-Slot": codec.slot_key(slot),
        "X-Lab-Effective-Scheme": scheme,
        "X-Lab-Scheme-Source": source,
    }
    if scheme == "https":
        # Deliberately NO includeSubDomains: each bit host must be independent.
        headers["Strict-Transport-Security"] = f"max-age={settings.hsts_max_age}"
    else:
        headers["X-Lab-Note"] = "HSTS headers received over plain HTTP are ignored (RFC 6797 section 8.1)"
    return _pixel(1, headers)


@router.get("/clear")
def clear(
    request: Request,
    settings: Annotated[Settings, Depends(get_settings)],
    host: Annotated[str | None, Query(max_length=253)] = None,
) -> Response:
    """Remove HSTS from one bit host (bit = 0) by sending max-age=0."""
    target, slot = _resolve_slot(request, host, settings)
    scheme, source = _effective_scheme(request, settings)
    headers = {
        "X-Lab-Host": target,
        "X-Lab-Slot": codec.slot_key(slot),
        "X-Lab-Effective-Scheme": scheme,
        "X-Lab-Scheme-Source": source,
    }
    if scheme == "https":
        headers["Strict-Transport-Security"] = "max-age=0"
    return _pixel(1, headers)


@router.get("/read")
def read(
    request: Request,
    settings: Annotated[Settings, Depends(get_settings)],
    session: Annotated[str, Query(pattern=SESSION_PATTERN)],
    host: Annotated[str | None, Query(max_length=253)] = None,
) -> Response:
    """Probe one bit host. The page requested http://; if we see https the
    browser upgraded it from its HSTS store, so the bit is 1.

    The bit is returned two ways: image width (1px/2px, readable cross-origin
    via naturalWidth) and the session record fetched later by the page.
    """
    target, slot = _resolve_slot(request, host, settings)
    scheme, source = _effective_scheme(request, settings)
    bit = 1 if scheme == "https" else 0
    key = codec.slot_key(slot)
    hsts_sessions().update(session, dict, lambda rec: rec.__setitem__(key, bit))
    return _pixel(
        2 if bit else 1,
        {
            "X-Lab-Host": target,
            "X-Lab-Slot": key,
            "X-Lab-Bit": str(bit),
            "X-Lab-Effective-Scheme": scheme,
            "X-Lab-Scheme-Source": source,
        },
    )


@router.get("/session/{session}")
def session_result(
    settings: Annotated[Settings, Depends(get_settings)],
    session: Annotated[str, Path(pattern=SESSION_PATTERN)],
) -> dict:
    """Server-side decode of everything observed for one read session."""
    rec = hsts_sessions().get(session) or {}
    n = settings.hsts_bits
    bits = [rec.get(str(i)) for i in range(n)]
    marker = rec.get("marker")
    complete = marker is not None and all(b is not None for b in bits)
    value = codec.decode([b or 0 for b in bits]) if complete and marker == 1 else None
    return {
        "session": session,
        "observed": len(rec),
        "expected": n + 1,
        "complete": complete,
        "marker": marker,
        "bits": bits,
        "id": value,
        "hex": f"{value:0{(n + 3) // 4}x}" if value is not None else None,
    }
