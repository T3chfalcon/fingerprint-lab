"""Server-side view of a request, and cross-layer consistency analysis.

Anti-fraud and tracking vendors rarely rely on one signal. They compare what the
network layer says (IP, headers, TLS) with what JavaScript reports and flag
contradictions. This module reproduces that logic so users can see which of
their privacy tweaks are *inconsistent* — inconsistency is itself a rare,
identifying trait.
"""

from __future__ import annotations

import hashlib
import ipaddress
import re
from datetime import datetime, timezone
from typing import Any

from fastapi import Request
from pydantic import BaseModel, Field

from . import geo

try:  # Python 3.9+
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
except ImportError:  # pragma: no cover
    ZoneInfo = None  # type: ignore[assignment]
    ZoneInfoNotFoundError = Exception  # type: ignore[assignment,misc]

REDACTED_HEADERS = {"cookie", "authorization", "proxy-authorization"}
PROXY_HEADERS = ("x-forwarded-for", "x-real-ip", "forwarded", "via", "x-forwarded-proto", "x-forwarded-host", "cf-connecting-ip", "true-client-ip")
JA3_HEADERS = ("x-ja3-fingerprint", "x-ja3", "cf-ja3")
JA4_HEADERS = ("x-ja4-fingerprint", "x-ja4", "cf-ja4")

_OS_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("Windows", re.compile(r"Windows NT|Win64|Win32", re.I)),
    ("Android", re.compile(r"Android", re.I)),
    ("iOS", re.compile(r"iPhone|iPad|iPod", re.I)),
    ("Chrome OS", re.compile(r"CrOS", re.I)),
    ("macOS", re.compile(r"Mac OS X|Macintosh", re.I)),
    ("Linux", re.compile(r"Linux|X11", re.I)),
]

_BRAND = re.compile(r'"([^"]*)"\s*;\s*v="([^"]*)"')


# --------------------------------------------------------------------------- models


class UABrand(BaseModel):
    brand: str = Field(max_length=128)
    version: str = Field(max_length=64)


class UAData(BaseModel):
    brands: list[UABrand] = Field(default_factory=list, max_length=16)
    mobile: bool | None = None
    platform: str | None = Field(default=None, max_length=64)


class ClientNetworkReport(BaseModel):
    """What the browser's JavaScript environment claims about itself."""

    user_agent: str = Field(max_length=2048)
    language: str | None = Field(default=None, max_length=64)
    languages: list[str] = Field(default_factory=list, max_length=32)
    timezone: str | None = Field(default=None, max_length=64)
    timezone_offset_minutes: int | None = Field(default=None, ge=-1440, le=1440)
    platform: str | None = Field(default=None, max_length=128)
    ua_data: UAData | None = None
    webrtc_ips: list[str] = Field(default_factory=list, max_length=64)


# --------------------------------------------------------------------------- helpers


def os_from_user_agent(ua: str | None) -> str | None:
    if not ua:
        return None
    for name, pattern in _OS_PATTERNS:
        if pattern.search(ua):
            return name
    return None


def normalize_platform(value: str | None) -> str | None:
    """Map navigator.platform / Sec-CH-UA-Platform spellings onto one vocabulary."""
    if not value:
        return None
    v = value.strip().strip('"').lower()
    if not v:
        return None
    if v.startswith("win"):
        return "Windows"
    if v in {"macintel", "macppc", "mac68k", "macos", "mac os x"} or v.startswith("mac"):
        return "macOS"
    if v in {"iphone", "ipad", "ipod", "ios"}:
        return "iOS"
    if v == "android":
        return "Android"
    if v in {"chrome os", "chromium os", "cros"}:
        return "Chrome OS"
    if v.startswith("linux") or v in {"x11", "freebsd", "openbsd"}:
        return "Linux"
    return value.strip().strip('"')


def _compatible_os(a: str | None, b: str | None) -> bool:
    if a is None or b is None or a == b:
        return True
    # Android's navigator.platform is "Linux armv8l"; Chrome OS reports Linux too.
    linuxish = {"Linux", "Android", "Chrome OS"}
    return a in linuxish and b in linuxish


def parse_accept_language(value: str | None) -> list[dict[str, Any]]:
    if not value:
        return []
    items: list[tuple[str, float, int]] = []
    for pos, part in enumerate(value.split(",")):
        part = part.strip()
        if not part:
            continue
        tag, _, params = part.partition(";")
        q = 1.0
        m = re.search(r"q\s*=\s*([0-9.]+)", params)
        if m:
            try:
                q = float(m.group(1))
            except ValueError:
                q = 0.0
        items.append((tag.strip(), q, pos))
    items.sort(key=lambda t: (-t[1], t[2]))
    return [{"tag": t, "q": q} for t, q, _ in items]


def parse_sec_ch_ua(value: str | None) -> list[dict[str, str]]:
    if not value:
        return []
    return [{"brand": b, "version": v} for b, v in _BRAND.findall(value)]


def _is_grease(brand: str) -> bool:
    # GREASE brands look like "Not-A.Brand", "Not)A;Brand", "Not_A Brand".
    return bool(re.match(r"^\W*Not\W*A\W*Brand\W*$", brand, re.I))


def ip_scope(ip: str | None) -> str:
    if not ip:
        return "unknown"
    try:
        addr = ipaddress.ip_address(ip.split("%", 1)[0])
    except ValueError:
        return "invalid"
    if addr.is_loopback:
        return "loopback"
    if addr.is_link_local:
        return "link-local"
    if isinstance(addr, ipaddress.IPv4Address) and addr in ipaddress.ip_network("100.64.0.0/10"):
        return "cgnat"
    if addr.is_private:
        return "private"
    if addr.is_global:
        return "public"
    return "reserved"


def _first(headers: Any, names: tuple[str, ...]) -> str | None:
    for n in names:
        v = headers.get(n)
        if v:
            return v
    return None


def _utc_offset_minutes(tz_name: str) -> int | None:
    if ZoneInfo is None:
        return None
    try:
        offset = datetime.now(timezone.utc).astimezone(ZoneInfo(tz_name)).utcoffset()
    except (ZoneInfoNotFoundError, ValueError, KeyError):
        return None
    return int(offset.total_seconds() // 60) if offset is not None else None


# --------------------------------------------------------------------------- server view


def build_server_view(request: Request) -> dict[str, Any]:
    h = request.headers
    raw_names = [k.decode("latin-1").lower() for k, _ in request.scope.get("headers", [])]
    ordered = [
        {"name": k.decode("latin-1"), "value": "<redacted>" if k.decode("latin-1").lower() in REDACTED_HEADERS else v.decode("latin-1")}
        for k, v in request.scope.get("headers", [])
    ]
    client_ip = request.client.host if request.client else None
    xff = [p.strip() for p in (h.get("x-forwarded-for") or "").split(",") if p.strip()]

    ja3 = _first(h, JA3_HEADERS)
    ja4 = _first(h, JA4_HEADERS)
    return {
        "client_ip": client_ip,
        "client_ip_scope": ip_scope(client_ip),
        "transport_scheme": request.url.scheme,
        "http_version": request.scope.get("http_version"),
        "proxy_headers": {name: h.get(name) for name in PROXY_HEADERS if h.get(name)},
        "x_forwarded_for_chain": xff,
        "headers": ordered,
        "header_order": raw_names,
        "header_order_hash": hashlib.sha256("\n".join(raw_names).encode()).hexdigest(),
        "user_agent": h.get("user-agent"),
        "user_agent_os": os_from_user_agent(h.get("user-agent")),
        "accept_language": parse_accept_language(h.get("accept-language")),
        "accept_language_raw": h.get("accept-language"),
        "client_hints": {k: v for k, v in h.items() if k.startswith("sec-ch-")},
        "sec_ch_ua_brands": parse_sec_ch_ua(h.get("sec-ch-ua")),
        "fetch_metadata": {k: v for k, v in h.items() if k.startswith("sec-fetch-")},
        "privacy_signals": {"dnt": h.get("dnt"), "sec_gpc": h.get("sec-gpc")},
        "tls": {
            "ja3": ja3,
            "ja4": ja4,
            "available": bool(ja3 or ja4),
            "hook": "Terminate TLS at a proxy that computes JA3/JA4 from the ClientHello and forwards it as "
            "X-JA3-Fingerprint / X-JA4-Fingerprint (e.g. nginx + ja3 module, HAProxy, Cloudflare bot "
            "management, or a Go TLS terminator). The backend never sees the ClientHello itself.",
        },
        "geo": geo.lookup(client_ip) if client_ip else None,
        "geo_available": geo.available(),
    }


# --------------------------------------------------------------------------- analysis


# Where a finding comes from. Mismatch findings compare two layers, so they
# are inferences; a few findings are direct server observations.
SERVER_OBSERVED_FLAGS = {"proxy-headers", "dnt", "tls-unavailable", "geo-unavailable"}


def _flag(fid: str, severity: str, title: str, detail: str) -> dict[str, str]:
    source = "server" if fid in SERVER_OBSERVED_FLAGS else "inferred"
    return {"id": fid, "severity": severity, "title": title, "detail": detail, "source": source}


def analyze(view: dict[str, Any], report: ClientNetworkReport) -> list[dict[str, str]]:
    flags: list[dict[str, str]] = []

    # 1. User-Agent: header vs navigator.userAgent ------------------------------
    header_ua = view.get("user_agent") or ""
    if header_ua and report.user_agent and header_ua != report.user_agent:
        flags.append(_flag(
            "ua-mismatch", "warning", "User-Agent differs between HTTP and JavaScript",
            f"Header: {header_ua!r} — navigator.userAgent: {report.user_agent!r}. A spoofing extension is "
            "rewriting one layer but not the other; the contradiction is rarer than either real value.",
        ))

    # 2. OS consistency across UA header, navigator.platform, client hints ------
    ua_os = view.get("user_agent_os")
    nav_os = normalize_platform(report.platform)
    ch_os = normalize_platform(view["client_hints"].get("sec-ch-ua-platform"))
    uad_os = normalize_platform(report.ua_data.platform if report.ua_data else None)
    sources = {"UA header": ua_os, "navigator.platform": nav_os, "Sec-CH-UA-Platform": ch_os, "userAgentData.platform": uad_os}
    present = {k: v for k, v in sources.items() if v}
    vals = list(present.values())
    if any(not _compatible_os(a, b) for i, a in enumerate(vals) for b in vals[i + 1:]):
        flags.append(_flag(
            "os-mismatch", "warning", "Operating-system claims disagree",
            "; ".join(f"{k} = {v}" for k, v in present.items()) + ". Fingerprinting scripts treat this as evidence of spoofing.",
        ))

    # 3. Client Hints presence vs claimed browser --------------------------------
    m = re.search(r"Chrome/(\d+)", header_ua)
    claims_chromium = bool(m and int(m.group(1)) >= 90 and "Firefox/" not in header_ua)
    if claims_chromium and not view["client_hints"]:
        flags.append(_flag(
            "ch-missing", "warning", "UA claims Chromium but no Client Hints were sent",
            "Chromium 89+ sends Sec-CH-UA on secure contexts (https and localhost). Their absence suggests a "
            "non-Chromium engine with a spoofed UA string, or a proxy stripping headers.",
        ))

    # 4. Sec-CH-UA brands vs navigator.userAgentData.brands ---------------------
    if report.ua_data and report.ua_data.brands and view["sec_ch_ua_brands"]:
        js = {(b.brand, b.version) for b in report.ua_data.brands if not _is_grease(b.brand)}
        hdr = {(b["brand"], b["version"]) for b in view["sec_ch_ua_brands"] if not _is_grease(b["brand"])}
        if js != hdr:
            flags.append(_flag(
                "brands-mismatch", "warning", "Client Hint brands differ from navigator.userAgentData",
                f"Header brands {sorted(hdr)} vs JS brands {sorted(js)}.",
            ))

    # 5. Language: Accept-Language vs navigator.languages ------------------------
    header_langs = [i["tag"].lower() for i in view["accept_language"]]
    js_langs = [l.lower() for l in report.languages] or ([report.language.lower()] if report.language else [])
    if header_langs and js_langs and header_langs[0] != js_langs[0]:
        flags.append(_flag(
            "lang-mismatch", "warning", "Accept-Language disagrees with navigator.languages",
            f"HTTP prefers {header_langs[0]!r}, JavaScript reports {js_langs[0]!r}.",
        ))

    # 6. Timezone name vs Date offset -------------------------------------------
    if report.timezone and report.timezone_offset_minutes is not None:
        expected = _utc_offset_minutes(report.timezone)
        # Date.getTimezoneOffset() is UTC minus local, i.e. the negated UTC offset.
        if expected is not None and expected != -report.timezone_offset_minutes:
            flags.append(_flag(
                "tz-offset-mismatch", "warning", "Timezone name and clock offset disagree",
                f"Intl reports {report.timezone} (UTC{expected:+d} min) but Date reports UTC{-report.timezone_offset_minutes:+d} min. "
                "Typical of partial timezone spoofing.",
            ))

    # 7. GeoIP timezone vs browser timezone --------------------------------------
    g = view.get("geo")
    if g and g.get("time_zone") and report.timezone:
        exp = _utc_offset_minutes(g["time_zone"])
        act = _utc_offset_minutes(report.timezone)
        if exp is not None and act is not None and exp != act:
            flags.append(_flag(
                "tz-geo-mismatch", "critical", "Browser timezone does not match your IP's location",
                f"IP geolocates to {g.get('city') or g.get('country')} ({g['time_zone']}), browser says {report.timezone}. "
                "A VPN that leaves the system clock alone reveals your real region.",
            ))
    elif not view.get("geo_available"):
        flags.append(_flag(
            "geo-unavailable", "info", "IP-vs-timezone check not configured",
            "Set LAB_GEOIP_DB to a GeoLite2-City .mmdb file to enable it. No external GeoIP service is ever queried.",
        ))

    # 8. WebRTC vs HTTP-observed address -----------------------------------------
    server_ip = view.get("client_ip")
    server_scope = view.get("client_ip_scope")
    leaked_public = sorted({ip for ip in report.webrtc_ips if ip_scope(ip) == "public" and ip != server_ip})
    leaked_private = sorted({ip for ip in report.webrtc_ips if ip_scope(ip) in {"private", "cgnat", "link-local"}})
    if leaked_public and server_scope == "public":
        flags.append(_flag(
            "webrtc-public-leak", "critical", "WebRTC exposes a public IP your HTTP traffic does not use",
            f"HTTP arrived from {server_ip}; ICE/STUN revealed {', '.join(leaked_public)}. UDP is escaping your VPN/proxy.",
        ))
    elif leaked_public:
        flags.append(_flag(
            "webrtc-public-observed", "info", "WebRTC revealed a public address",
            f"STUN reports {', '.join(leaked_public)}. The server sees {server_ip} ({server_scope}), so it cannot "
            "confirm whether that differs from your HTTP egress — deploy the lab publicly to compare.",
        ))
    if leaked_private:
        flags.append(_flag(
            "webrtc-local-leak", "warning", "WebRTC exposes local network addresses",
            f"Host candidates include {', '.join(leaked_private)} instead of mDNS (.local) placeholders.",
        ))

    # 9. Proxy chain visibility --------------------------------------------------
    if view["proxy_headers"]:
        flags.append(_flag(
            "proxy-headers", "info", "Proxy headers present",
            "The request carried " + ", ".join(sorted(view["proxy_headers"])) + ". Transparent or misconfigured "
            "proxies can forward your original address in X-Forwarded-For.",
        ))

    # 10. Privacy signals that add entropy --------------------------------------
    sig = view["privacy_signals"]
    if sig.get("dnt") == "1":
        flags.append(_flag(
            "dnt", "info", "Do Not Track is enabled",
            "DNT is ignored by nearly every tracker, and only a minority of users send it, so it adds entropy.",
        ))

    # 11. TLS fingerprint hook ---------------------------------------------------
    if not view["tls"]["available"]:
        flags.append(_flag(
            "tls-unavailable", "info", "TLS fingerprint (JA3/JA4) not captured",
            "The backend sits behind TLS termination. Forward X-JA3-Fingerprint/X-JA4-Fingerprint from your proxy to populate it.",
        ))

    return flags
