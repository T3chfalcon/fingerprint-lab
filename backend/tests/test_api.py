from __future__ import annotations

import struct
from dataclasses import replace

from dnslib import EDNS0, DNSRecord, EDNSOption
from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import app
from app.services import hsts as codec
from app.services.dns_server import handle_query, parse_ecs
from app.store import dns_logs

client = TestClient(app)
SIM = get_settings().hsts_sim_domain


def png_width(body: bytes) -> int:
    assert body[:8] == b"\x89PNG\r\n\x1a\n"
    return struct.unpack(">I", body[16:20])[0]


def test_health():
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_codec_roundtrip():
    for value in (1, 0xABCDEF, (1 << 24) - 1):
        assert codec.decode(codec.encode(value, 24)) == value
    assert codec.parse_host("b07.hsts.lab.test:8080", "hsts.lab.test", 24) == 7
    assert codec.parse_host("m.hsts.lab.test", "hsts.lab.test", 24) == "marker"
    assert codec.parse_host("b30.hsts.lab.test", "hsts.lab.test", 24) is None
    assert codec.parse_host("evil.test", "hsts.lab.test", 24) is None


def test_hsts_write_only_over_https():
    r = client.get("/api/hsts/write", params={"host": f"b01.{SIM}"}, headers={"X-Lab-Simulated-Scheme": "https"})
    assert r.headers["strict-transport-security"].startswith("max-age=")
    assert "includesubdomains" not in r.headers["strict-transport-security"].lower()
    r = client.get("/api/hsts/write", params={"host": f"b01.{SIM}"}, headers={"X-Lab-Simulated-Scheme": "http"})
    assert "strict-transport-security" not in r.headers
    r = client.get("/api/hsts/clear", params={"host": f"b01.{SIM}"}, headers={"X-Lab-Simulated-Scheme": "https"})
    assert r.headers["strict-transport-security"] == "max-age=0"


def test_hsts_full_read_cycle():
    alloc = client.post("/api/hsts/allocate").json()
    session = "testsession01"
    for slot, bit in [("m", 1)] + [(label, b) for label, b in zip(alloc["labels"], alloc["bits"])]:
        scheme = "https" if bit else "http"
        r = client.get("/api/hsts/read", params={"host": f"{slot}.{SIM}", "session": session}, headers={"X-Lab-Simulated-Scheme": scheme})
        assert r.status_code == 200
        assert r.headers["x-lab-bit"] == str(bit)
        assert png_width(r.content) == (2 if bit else 1)
    result = client.get(f"/api/hsts/session/{session}").json()
    assert result["complete"] is True
    assert result["id"] == alloc["id"]


def test_hsts_rejects_foreign_host():
    r = client.get("/api/hsts/read", params={"host": "b01.example.com", "session": "abcdefgh"}, headers={"X-Lab-Simulated-Scheme": "http"})
    assert r.status_code == 400


def test_timing_asset_cache_headers():
    r = client.get("/api/timing/asset/tok12345", params={"kb": 4})
    assert r.status_code == 200
    assert len(r.content) == 4096
    assert "max-age" in r.headers["cache-control"]
    assert r.headers["timing-allow-origin"] == "*"
    r2 = client.get("/api/timing/asset/tok12345", params={"kb": 4}, headers={"If-None-Match": r.headers["etag"]})
    assert r2.status_code == 304


def test_network_analyze_flags_mismatches():
    r = client.post(
        "/api/network/analyze",
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
            "Accept-Language": "de-DE,de;q=0.9,en;q=0.5",
        },
        json={
            "user_agent": "Mozilla/5.0 (X11; Linux x86_64) Gecko/20100101 Firefox/128.0",
            "language": "en-US",
            "languages": ["en-US", "en"],
            "timezone": "Europe/Berlin",
            "timezone_offset_minutes": 300,
            "platform": "Linux x86_64",
            "webrtc_ips": ["192.168.1.20", "203.0.113.9"],
        },
    )
    assert r.status_code == 200
    ids = {f["id"] for f in r.json()["flags"]}
    assert {"ua-mismatch", "os-mismatch", "ch-missing", "lang-mismatch", "tz-offset-mismatch", "webrtc-local-leak"} <= ids


def test_beacon_reidentifies():
    fp = "a" * 64
    body = {"fingerprint": fp, "components": {"canvas": "b" * 64}}
    first = client.post("/api/beacon", json=body).json()
    second = client.post("/api/beacon", json=body).json()
    assert second["seen_before"] is True
    assert second["visits"] == first["visits"] + 1
    assert client.post("/api/beacon", json={"fingerprint": "zz"}).status_code == 422


def test_ecs_parse_and_dns_handler():
    payload = (1).to_bytes(2, "big") + bytes([24, 0]) + bytes([198, 51, 100])
    assert parse_ecs(payload)["subnet"] == "198.51.100.0/24"

    s = replace(get_settings(), dns_zone="dns.lab.test")
    q = DNSRecord.question("noncexyz123.dns.lab.test", "A")
    q.add_ar(EDNS0(udp_len=4096, opts=[EDNSOption(8, payload)]))
    resp = DNSRecord.parse(handle_query(q.pack(), ("192.0.2.53", 5353), s))
    assert str(resp.rr[0].rdata) == s.dns_answer_ip
    log = dns_logs().get("noncexyz123")
    assert log and log[0]["resolver_ip"] == "192.0.2.53"
    assert log[0]["ecs"]["subnet"] == "198.51.100.0/24"

    r = client.get("/api/network/dns/noncexyz123").json()
    assert r["queries"][0]["ecs"]["source_prefix"] == 24


def test_beacon_profiles_expire_after_ttl():
    from app.services.beacon import BeaconRegistry

    now = [1000.0]
    reg = BeaconRegistry(max_entries=100, ttl_seconds=60, clock=lambda: now[0])
    fp, comp = "c" * 64, {"canvas": "d" * 64}
    assert reg.record(fp, comp)["seen_before"] is False
    now[0] += 30
    assert reg.record(fp, comp)["seen_before"] is True
    now[0] += 61  # past the TTL since last sighting
    again = reg.record(fp, comp)
    assert again["seen_before"] is False and again["visits"] == 1
    assert again["component_collisions"]["canvas"] == 0


def test_beacon_respects_max_entries():
    from app.services.beacon import BeaconRegistry

    reg = BeaconRegistry(max_entries=2, ttl_seconds=3600)
    for ch in "abc":
        reg.record(ch * 64, {"canvas": "e" * 64})
    stats = reg.stats()
    assert stats["known_profiles"] == 2
    assert stats["components"]["canvas"] == 1


def test_ttl_store_expiry(monkeypatch):
    import app.store as store_mod

    now = [500.0]
    monkeypatch.setattr(store_mod.time, "monotonic", lambda: now[0])
    s = store_mod.TTLStore(ttl_seconds=10, max_entries=3)
    s.set("k", 1)
    assert s.get("k") == 1
    now[0] += 11
    assert s.get("k") is None
    for k in "wxyz":
        s.set(k, k)
    assert len(s) == 3 and s.get("w") is None


def test_validation_errors_are_reported():
    assert client.get("/api/hsts/read", params={"host": f"b01.{SIM}", "session": "bad!"}).status_code == 422
    assert client.get("/api/timing/asset/x", params={"kb": 4}).status_code == 422
    assert client.get("/api/timing/asset/token1", params={"kb": 99999}).status_code == 422
    assert client.get("/api/hsts/read", params={"host": f"b01.{SIM}", "session": "abcdefgh"}, headers={"X-Lab-Simulated-Scheme": "ftp"}).status_code == 400
    assert client.post("/api/network/analyze", json={"user_agent": "x" * 5000}).status_code == 422


def test_analysis_flags_carry_a_source_label():
    r = client.post("/api/network/analyze", json={"user_agent": "test-agent", "webrtc_ips": ["192.168.0.2"]})
    flags = r.json()["flags"]
    assert flags and all(f["source"] in {"server", "inferred"} for f in flags)
    assert {f["id"]: f["source"] for f in flags}["webrtc-local-leak"] == "inferred"


def test_beacon_reports_partial_match_after_a_component_changes():
    from app.services.beacon import BeaconRegistry

    reg = BeaconRegistry(max_entries=100, ttl_seconds=3600)
    before = {"canvas": "1" * 64, "audio": "2" * 64, "fonts": "3" * 64}
    reg.record("a" * 64, before)
    after = {**before, "canvas": "9" * 64}  # e.g. session-varying canvas noise
    r = reg.record("b" * 64, after)
    assert r["seen_before"] is False
    assert r["comparison"]["matching"] == ["audio", "fonts"]
    assert r["comparison"]["differing"] == ["canvas"]


def test_beacon_exact_match_compares_with_itself_and_nothing_shared_gives_none():
    from app.services.beacon import BeaconRegistry

    reg = BeaconRegistry(max_entries=100, ttl_seconds=3600)
    comps = {"canvas": "1" * 64}
    assert reg.record("a" * 64, comps)["comparison"] is None
    again = reg.record("a" * 64, comps)
    assert again["seen_before"] is True and again["comparison"]["differing"] == []


def test_beacon_forget_endpoint_deletes_profile():
    fp = "f" * 64
    client.post("/api/beacon", json={"fingerprint": fp, "components": {"fonts": "e" * 64}})
    assert client.delete(f"/api/beacon/{fp}").json() == {"deleted": True}
    assert client.delete(f"/api/beacon/{fp}").json() == {"deleted": False}
    assert client.post("/api/beacon", json={"fingerprint": fp, "components": {"fonts": "e" * 64}}).json()["seen_before"] is False
    assert client.delete("/api/beacon/not-a-hash").status_code == 422
