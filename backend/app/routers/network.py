"""Network-layer inspection: headers, cross-layer mismatch analysis, DNS probe."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request, Response

from ..config import Settings, get_settings
from ..services.headers import ClientNetworkReport, analyze, build_server_view
from ..store import dns_logs

router = APIRouter(prefix="/api/network", tags=["network"])

# Ask Chromium for high-entropy hints on subsequent requests, as many sites do.
ACCEPT_CH = "Sec-CH-UA-Platform-Version, Sec-CH-UA-Model, Sec-CH-UA-Full-Version-List, Sec-CH-UA-Arch, Sec-CH-UA-Bitness"


@router.get("/headers")
def headers(request: Request, response: Response) -> dict:
    response.headers["Cache-Control"] = "no-store"
    response.headers["Accept-CH"] = ACCEPT_CH
    return build_server_view(request)


@router.post("/analyze")
def analyze_report(request: Request, report: ClientNetworkReport, response: Response) -> dict:
    response.headers["Cache-Control"] = "no-store"
    view = build_server_view(request)
    return {"server_view": view, "flags": analyze(view, report)}


@router.get("/dns/config")
def dns_config(settings: Annotated[Settings, Depends(get_settings)]) -> dict:
    return {"enabled": settings.dns_zone is not None, "zone": settings.dns_zone}


@router.get("/dns/{nonce}")
def dns_lookup_log(
    nonce: Annotated[str, Path(pattern=r"^[a-z0-9]{8,40}$")],
    response: Response,
) -> dict:
    response.headers["Cache-Control"] = "no-store"
    entries = dns_logs().get(nonce) or []
    return {"nonce": nonce, "queries": entries}
