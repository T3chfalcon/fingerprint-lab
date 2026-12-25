"""Application entry point: ``uvicorn app.main:app``."""

from __future__ import annotations

import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from . import __version__
from .config import get_settings
from .security import LIMITS, BodySizeLimitMiddleware, RateLimitMiddleware, TokenBuckets, content_security_policy, security_headers
from .routers import beacon, hsts, network, timing
from .services import geo
from .services.dns_server import start_dns_server

logging.basicConfig(level=os.getenv("LAB_LOG_LEVEL", "INFO"))
log = logging.getLogger("lab")

# Headers the frontend must be able to read on cross-origin API responses.
EXPOSED_HEADERS = [
    "Strict-Transport-Security",
    "X-Lab-Host",
    "X-Lab-Slot",
    "X-Lab-Bit",
    "X-Lab-Effective-Scheme",
    "X-Lab-Scheme-Source",
    "X-Lab-Note",
    "Server-Timing",
    "ETag",
]


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings = get_settings()
    dns_transport = await start_dns_server(settings)
    log.info(
        "Lab ready — HSTS live=%s sim=%s, DNS probe=%s, GeoIP=%s",
        settings.hsts_base_domain or "off",
        settings.allow_simulation,
        settings.dns_zone or "off",
        geo.available(),
    )
    try:
        yield
    finally:
        if dns_transport is not None:
            dns_transport.close()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Browser Fingerprinting & Anti-Surveillance Lab",
        version=__version__,
        description="Backend for client-side tracking PoCs: HSTS state, cache timing, network leaks, fingerprint re-identification.",
        lifespan=lifespan,
        docs_url="/docs" if settings.enable_api_docs else None,
        redoc_url="/redoc" if settings.enable_api_docs else None,
        openapi_url="/openapi.json" if settings.enable_api_docs else None,
    )
    csp = content_security_policy(settings.hsts_base_domain, settings.dns_zone)

    @app.middleware("http")
    async def baseline_headers(request, call_next):
        response = await call_next(request)
        for name, value in security_headers(request.url.path, csp).items():
            response.headers.setdefault(name, value)
        if request.url.path.startswith("/api/"):
            # API answers are per-request data; endpoints that must be cached (timing assets) set their own policy.
            response.headers.setdefault("Cache-Control", "no-store")
        else:
            # Ask for high-entropy Client Hints on the document navigation (prod build).
            response.headers.setdefault("Accept-CH", network.ACCEPT_CH)
        return response

    # Middleware added later runs first: CORS, then rate limit, then body size, then headers.
    app.add_middleware(BodySizeLimitMiddleware, max_bytes=settings.max_body_bytes)
    if settings.rate_limit_enabled:
        app.add_middleware(RateLimitMiddleware, buckets=TokenBuckets(LIMITS, max_clients=settings.store_max_entries))
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        # Only the headers the frontend actually sends.
        allow_headers=["Content-Type", "X-Lab-Simulated-Scheme"],
        expose_headers=EXPOSED_HEADERS,
        max_age=600,
    )

    @app.get("/api/health", tags=["meta"])
    def health() -> dict:
        return {
            "status": "ok",
            "version": __version__,
            "features": {
                "hsts_live": settings.hsts_base_domain is not None,
                "hsts_simulation": settings.allow_simulation,
                "dns_probe": settings.dns_zone is not None,
                "geoip": geo.available(),
            },
        }

    app.include_router(hsts.router)
    app.include_router(timing.router)
    app.include_router(network.router)
    app.include_router(beacon.router)

    # Serve the built React app when present (Docker image / `npm run build`).
    if settings.static_dir and os.path.isdir(settings.static_dir):
        app.mount("/", StaticFiles(directory=settings.static_dir, html=True), name="frontend")
        log.info("Serving frontend from %s", settings.static_dir)

    return app


app = create_app()
