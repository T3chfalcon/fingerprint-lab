from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.security import LIMITS, Limit, TokenBuckets, classify, content_security_policy


@pytest.fixture
def make_client(monkeypatch):
    """Build a fresh app with the given LAB_* environment."""

    def build(**env):
        for k, v in env.items():
            monkeypatch.setenv(k, v)
        get_settings.cache_clear()
        from app.main import create_app

        return TestClient(create_app())

    yield build
    get_settings.cache_clear()


# ---------------------------------------------------------------- rate limiting

def test_token_bucket_allows_burst_then_refills():
    now = [0.0]
    b = TokenBuckets({"x": Limit(per_minute=60, burst=3)}, max_clients=10, clock=lambda: now[0])
    assert [b.take("1.2.3.4", "x") for _ in range(3)] == [0, 0, 0]
    wait = b.take("1.2.3.4", "x")
    assert wait == pytest.approx(1.0)  # one token per second
    assert b.take("5.6.7.8", "x") == 0  # other clients are unaffected
    now[0] += 1.0
    assert b.take("1.2.3.4", "x") == 0


def test_token_buckets_are_bounded():
    b = TokenBuckets({"x": Limit(per_minute=60, burst=1)}, max_clients=2)
    for ip in ["a", "b", "c", "d"]:
        b.take(ip, "x")
    assert len(b._buckets) == 2


@pytest.mark.parametrize(
    ("method", "path", "cls"),
    [
        ("POST", "/api/beacon", "beacon"),
        ("DELETE", "/api/beacon/" + "a" * 64, "beacon"),
        ("POST", "/api/network/analyze", "submit"),
        ("GET", "/api/hsts/read", "probe"),
        ("GET", "/api/timing/asset/abc", "probe"),
        ("GET", "/api/health", "api"),
        ("GET", "/index.html", None),
    ],
)
def test_classify(method, path, cls):
    assert classify(method, path) == cls


def test_beacon_requests_are_rate_limited_with_retry_after(make_client):
    c = make_client()
    body = {"fingerprint": "f" * 64, "components": {}}
    codes = [c.post("/api/beacon", json=body).status_code for _ in range(LIMITS["beacon"].burst + 1)]
    assert codes[:-1] == [200] * LIMITS["beacon"].burst
    assert codes[-1] == 429
    r = c.post("/api/beacon", json=body)
    assert r.status_code == 429
    assert int(r.headers["retry-after"]) >= 1
    assert r.json()["detail"].startswith("Too many requests")
    assert c.get("/api/health").status_code == 200  # other classes have their own budget
    c.delete("/api/beacon/" + "f" * 64)  # may itself be limited; the store expires anyway


def test_rate_limit_can_be_disabled(make_client):
    c = make_client(LAB_RATE_LIMIT="false")
    body = {"fingerprint": "e" * 64, "components": {}}
    assert all(c.post("/api/beacon", json=body).status_code == 200 for _ in range(LIMITS["beacon"].burst + 5))


# ---------------------------------------------------------------- body size

def test_oversized_bodies_are_rejected(make_client):
    c = make_client(LAB_MAX_BODY_BYTES="2048", LAB_RATE_LIMIT="false")
    r = c.post("/api/network/analyze", content=b"{" + b" " * 4000 + b"}", headers={"Content-Type": "application/json"})
    assert r.status_code == 413

    def chunks():  # no Content-Length: the streamed size is counted
        for _ in range(5):
            yield b" " * 1000

    r = c.post("/api/network/analyze", content=chunks(), headers={"Content-Type": "application/json"})
    assert r.status_code == 413


# ---------------------------------------------------------------- headers

def test_security_headers_on_api_and_pages(make_client):
    c = make_client()
    api = c.get("/api/health")
    assert api.headers["content-security-policy"] == "default-src 'none'; frame-ancestors 'none'"
    assert api.headers["x-content-type-options"] == "nosniff"
    assert api.headers["x-frame-options"] == "DENY"
    assert api.headers["cache-control"] == "no-store"
    assert api.headers["cross-origin-resource-policy"] == "same-origin"
    assert "camera=()" in api.headers["permissions-policy"]
    assert "strict-transport-security" not in api.headers  # deliberately not sent; see SECURITY.md
    assert "server" not in {k.lower() for k in api.headers} or "uvicorn" not in api.headers.get("server", "")


def test_timing_assets_keep_their_cache_policy(make_client):
    r = make_client().get("/api/timing/asset/abcdef0123456789")
    assert r.headers["cache-control"].startswith("public")


def test_hsts_images_can_be_loaded_cross_origin(make_client):
    r = make_client().get("/api/hsts/config")
    assert "cross-origin-resource-policy" not in r.headers


def test_csp_is_strict_and_widened_only_for_configured_hosts():
    base = content_security_policy(None, None)
    assert "script-src 'self';" in base
    assert "unsafe-inline" not in base and "unsafe-eval" not in base
    assert "img-src 'self' data:;" in base
    live = content_security_policy("hsts.example.com", "dns.example.com")
    assert "img-src 'self' data: https://*.hsts.example.com http://*.hsts.example.com https://*.dns.example.com;" in live


# ---------------------------------------------------------------- CORS and docs

def test_cors_allows_only_configured_origins_and_needed_headers(make_client):
    c = make_client(LAB_CORS_ORIGINS="https://lab.example.com")
    ok = c.options("/api/beacon", headers={"Origin": "https://lab.example.com", "Access-Control-Request-Method": "DELETE", "Access-Control-Request-Headers": "content-type"})
    assert ok.status_code == 200
    assert ok.headers["access-control-allow-origin"] == "https://lab.example.com"
    bad = c.options("/api/beacon", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"})
    assert "access-control-allow-origin" not in bad.headers
    hdr = c.options("/api/beacon", headers={"Origin": "https://lab.example.com", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "x-evil"})
    assert hdr.status_code == 400


@pytest.mark.parametrize("value", ["*", "lab.example.com", "https://lab.example.com/"])
def test_unsafe_cors_configuration_is_refused(monkeypatch, value):
    monkeypatch.setenv("LAB_CORS_ORIGINS", value)
    get_settings.cache_clear()
    with pytest.raises(ValueError, match="exact origins"):
        get_settings()
    get_settings.cache_clear()


def test_api_docs_are_off_by_default(make_client):
    c = make_client()
    assert c.get("/docs").status_code == 404
    assert c.get("/openapi.json").status_code == 404
    assert make_client(LAB_ENABLE_API_DOCS="true").get("/openapi.json").status_code == 200
