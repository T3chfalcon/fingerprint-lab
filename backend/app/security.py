"""Security middleware: rate limiting, request-size limit and response headers.

All three are plain ASGI/Starlette middleware with no extra dependencies and
no persistent state. Rate-limit buckets live in memory, are bounded in number,
and are keyed by the client address *as uvicorn reports it*: behind a reverse
proxy that is the forwarded address only when uvicorn is started with
``--proxy-headers --forwarded-allow-ips=<proxy address>`` (see SECURITY.md).
"""

from __future__ import annotations

import json
import math
import time
from collections import OrderedDict
from dataclasses import dataclass
from typing import Callable

from starlette.types import ASGIApp, Message, Receive, Scope, Send


# ---------------------------------------------------------------- rate limits

@dataclass(frozen=True)
class Limit:
    """``per_minute`` requests on average, with bursts of up to ``burst``."""

    per_minute: int
    burst: int


# Limits per client address. Sized from what one person running the lab needs,
# with headroom; a normal visit never reaches them:
#   - one HSTS read or write is 25 image requests;
#   - one timing run is about 36 asset requests plus pings;
#   - the re-identification experiment sends one beacon per press of a button.
LIMITS: dict[str, Limit] = {
    "beacon": Limit(per_minute=20, burst=10),
    "submit": Limit(per_minute=60, burst=20),  # POST /api/network/analyze, /api/hsts/allocate
    "probe": Limit(per_minute=900, burst=300),  # HSTS bit-host images, timing assets and pings
    "api": Limit(per_minute=300, burst=100),  # every other /api/ request
}


def classify(method: str, path: str) -> str | None:
    """Which limit applies. ``None`` = not limited (the static frontend)."""
    if not path.startswith("/api/"):
        return None
    if path.startswith("/api/beacon") and method in {"POST", "DELETE"}:
        return "beacon"
    if method == "POST":
        return "submit"
    if path.startswith(("/api/hsts/write", "/api/hsts/clear", "/api/hsts/read", "/api/timing/")):
        return "probe"
    return "api"


class TokenBuckets:
    """Token buckets per (client, class), at most ``max_clients`` tracked (oldest evicted)."""

    def __init__(self, limits: dict[str, Limit], max_clients: int, clock: Callable[[], float] = time.monotonic) -> None:
        self.limits = limits
        self.max_clients = max_clients
        self.clock = clock
        self._buckets: OrderedDict[tuple[str, str], tuple[float, float]] = OrderedDict()

    def take(self, client: str, cls: str) -> float:
        """Consume one token. Returns 0 if allowed, else seconds until a token is available."""
        limit = self.limits[cls]
        rate = limit.per_minute / 60.0
        now = self.clock()
        key = (client, cls)
        tokens, last = self._buckets.pop(key, (float(limit.burst), now))
        tokens = min(float(limit.burst), tokens + (now - last) * rate)
        if tokens >= 1.0:
            self._buckets[key] = (tokens - 1.0, now)
            wait = 0.0
        else:
            self._buckets[key] = (tokens, now)
            wait = (1.0 - tokens) / rate
        while len(self._buckets) > self.max_clients:
            self._buckets.popitem(last=False)
        return wait


async def _send_json(send: Send, status: int, body: dict, headers: list[tuple[bytes, bytes]] | None = None) -> None:
    payload = json.dumps(body).encode()
    await send(
        {
            "type": "http.response.start",
            "status": status,
            "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(payload)).encode()), (b"cache-control", b"no-store"), *(headers or [])],
        }
    )
    await send({"type": "http.response.body", "body": payload})


class RateLimitMiddleware:
    def __init__(self, app: ASGIApp, buckets: TokenBuckets) -> None:
        self.app = app
        self.buckets = buckets

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] == "OPTIONS":
            await self.app(scope, receive, send)
            return
        cls = classify(scope["method"], scope["path"])
        if cls is not None:
            client = (scope.get("client") or ("unknown", 0))[0]
            wait = self.buckets.take(client, cls)
            if wait > 0:
                retry = max(1, math.ceil(wait))
                await _send_json(
                    send,
                    429,
                    {"detail": f"Too many requests. Try again in {retry} s.", "retry_after": retry},
                    [(b"retry-after", str(retry).encode())],
                )
                return
        await self.app(scope, receive, send)


# ---------------------------------------------------------------- body size

class BodySizeLimitMiddleware:
    """Reject request bodies over ``max_bytes`` (413), declared or streamed."""

    def __init__(self, app: ASGIApp, max_bytes: int) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        declared = dict(scope.get("headers") or []).get(b"content-length")
        if declared is not None:
            try:
                too_big = int(declared) > self.max_bytes
            except ValueError:
                await _send_json(send, 400, {"detail": "Invalid Content-Length header."})
                return
            if too_big:
                await _send_json(send, 413, {"detail": f"Request body larger than {self.max_bytes} bytes."})
                return

        received = 0
        rejected = False
        response_started = False

        async def limited_receive() -> Message:
            nonlocal received, rejected
            if rejected:
                return {"type": "http.disconnect"}
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > self.max_bytes:
                    # Answer 413 now, then tell the app the client went away so it stops reading.
                    rejected = True
                    if not response_started:
                        await _send_json(send, 413, {"detail": f"Request body larger than {self.max_bytes} bytes."})
                    return {"type": "http.disconnect"}
            return message

        async def guarded_send(message: Message) -> None:
            nonlocal response_started
            if rejected:
                return  # the 413 has already been sent
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        await self.app(scope, limited_receive, guarded_send)


# ---------------------------------------------------------------- headers

def content_security_policy(hsts_base_domain: str | None, dns_zone: str | None) -> str:
    """CSP for the HTML app. Image sources are widened only for the hosts the experiments load."""
    img = ["'self'", "data:"]
    if hsts_base_domain:
        # Live HSTS: bit hosts are loaded over https (write) and http (read).
        img += [f"https://*.{hsts_base_domain}", f"http://*.{hsts_base_domain}"]
    if dns_zone:
        # DNS probe: one image request to a random subdomain (it only needs the DNS lookup).
        img.append(f"https://*.{dns_zone}")
    directives = {
        "default-src": ["'self'"],
        "script-src": ["'self'"],
        "style-src": ["'self'"],
        "img-src": img,
        "font-src": ["'self'"],
        "connect-src": ["'self'"],
        "object-src": ["'none'"],
        "base-uri": ["'none'"],
        "form-action": ["'none'"],
        "frame-ancestors": ["'none'"],
    }
    return "; ".join(f"{k} {' '.join(v)}" for k, v in directives.items())


# API responses are data, never documents.
API_CSP = "default-src 'none'; frame-ancestors 'none'"

# Features the lab never uses. Camera and microphone are off: the media-device
# experiment only counts devices and never asks for access.
PERMISSIONS_POLICY = "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=(), bluetooth=(), browsing-topics=()"


def security_headers(path: str, csp: str) -> dict[str, str]:
    """Headers added to every response (existing values are kept)."""
    api = path.startswith("/api/")
    headers = {
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "X-Frame-Options": "DENY",
        "Permissions-Policy": PERMISSIONS_POLICY,
        "Content-Security-Policy": API_CSP if api else csp,
        "Cross-Origin-Opener-Policy": "same-origin",
    }
    # HSTS bit-host images are loaded cross-origin by design; everything else is same-origin only.
    if not path.startswith("/api/hsts/"):
        headers["Cross-Origin-Resource-Policy"] = "same-origin"
    # Strict-Transport-Security is deliberately NOT sent for the lab itself: the
    # live HSTS read phase needs the lab page reachable over plain http (see SECURITY.md).
    return headers
