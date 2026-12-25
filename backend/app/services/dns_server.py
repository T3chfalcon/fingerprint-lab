"""Tiny authoritative DNS server for resolver-leak and EDNS Client Subnet probing.

How the probe works
-------------------
1. Delegate a zone (``LAB_DNS_ZONE``, e.g. ``dns.lab.example.com``) to this
   server with an NS record, and expose UDP/53 (map it to LAB_DNS_LISTEN_PORT).
2. The browser loads ``https://<nonce>.dns.lab.example.com/``. It cannot
   resolve that name from cache, so its recursive resolver asks us.
3. We log *which resolver* asked (its source IP) and, if the resolver attached
   one, the EDNS Client Subnet option (RFC 7871) — the truncated client subnet
   that resolvers like Google Public DNS forward to authoritative servers.
4. The page polls ``/api/network/dns/<nonce>`` to see what we observed.

If the resolver IP belongs to your ISP while your HTTP traffic exits through a
VPN, you have a DNS leak. If an ECS subnet is present, every authoritative
server you touch learns your approximate network location.
"""

from __future__ import annotations

import asyncio
import ipaddress
import logging
import time
from typing import Any

from dnslib import EDNS0, QTYPE, RCODE, RR, A, DNSRecord, EDNSOption

from ..config import Settings
from ..store import dns_logs

log = logging.getLogger(__name__)

ECS_OPTION_CODE = 8


def parse_ecs(data: bytes) -> dict[str, Any] | None:
    """Decode an RFC 7871 CLIENT-SUBNET option payload."""
    if len(data) < 4:
        return None
    family = int.from_bytes(data[0:2], "big")
    source_prefix = data[2]
    scope_prefix = data[3]
    addr_bytes = data[4:]
    try:
        if family == 1:
            addr = ipaddress.IPv4Address(addr_bytes.ljust(4, b"\x00")[:4])
            network = ipaddress.IPv4Network((addr, min(source_prefix, 32)), strict=False)
        elif family == 2:
            addr = ipaddress.IPv6Address(addr_bytes.ljust(16, b"\x00")[:16])
            network = ipaddress.IPv6Network((addr, min(source_prefix, 128)), strict=False)
        else:
            return {"family": family, "source_prefix": source_prefix, "scope_prefix": scope_prefix, "subnet": None}
    except ValueError:
        return None
    return {"family": family, "source_prefix": source_prefix, "scope_prefix": scope_prefix, "subnet": str(network)}


def handle_query(data: bytes, addr: tuple[str, int], settings: Settings) -> bytes | None:
    """Pure request -> response function (unit-tested without sockets)."""
    try:
        request = DNSRecord.parse(data)
    except Exception:  # malformed packet: drop silently like a real server
        return None
    if not request.questions:
        return None

    zone = (settings.dns_zone or "").lower()
    qname = str(request.q.qname).rstrip(".").lower()
    qtype = QTYPE.get(request.q.qtype, str(request.q.qtype))

    ecs_raw: bytes | None = None
    has_opt = False
    for rr in request.ar:
        if rr.rtype == QTYPE.OPT:
            has_opt = True
            for opt in rr.rdata or []:
                if getattr(opt, "code", None) == ECS_OPTION_CODE:
                    ecs_raw = bytes(opt.data)
    ecs = parse_ecs(ecs_raw) if ecs_raw is not None else None

    reply = request.reply()
    in_zone = bool(zone) and (qname == zone or qname.endswith("." + zone))
    if not in_zone:
        reply.header.rcode = RCODE.REFUSED
    else:
        if request.q.qtype == QTYPE.A:
            reply.add_answer(RR(request.q.qname, QTYPE.A, ttl=0, rdata=A(settings.dns_answer_ip)))
        label = qname[: -len(zone) - 1] if qname != zone else ""
        nonce = label.split(".")[-1] if label else ""
        if nonce:
            entry = {
                "resolver_ip": addr[0],
                "resolver_port": addr[1],
                "qname": qname,
                "qtype": qtype,
                "ecs": ecs,
                "received_at": time.time(),
            }
            dns_logs().update(nonce, list, lambda lst: lst.append(entry) if len(lst) < 32 else None)

    if has_opt:
        opts = []
        if ecs_raw is not None and len(ecs_raw) >= 4:
            # Echo ECS with scope == source prefix so resolvers cache per-subnet correctly.
            opts.append(EDNSOption(ECS_OPTION_CODE, ecs_raw[:3] + bytes([ecs_raw[2]]) + ecs_raw[4:]))
        reply.add_ar(EDNS0(udp_len=1232, opts=opts))
    return reply.pack()


class _DNSProtocol(asyncio.DatagramProtocol):
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.transport: asyncio.DatagramTransport | None = None

    def connection_made(self, transport: asyncio.BaseTransport) -> None:
        self.transport = transport  # type: ignore[assignment]

    def datagram_received(self, data: bytes, addr: tuple[str, int]) -> None:
        response = handle_query(data, addr, self.settings)
        if response is not None and self.transport is not None:
            self.transport.sendto(response, addr)


async def start_dns_server(settings: Settings) -> asyncio.DatagramTransport | None:
    if not settings.dns_zone:
        return None
    loop = asyncio.get_running_loop()
    try:
        transport, _ = await loop.create_datagram_endpoint(
            lambda: _DNSProtocol(settings),
            local_addr=(settings.dns_listen_host, settings.dns_listen_port),
        )
    except OSError as exc:
        log.error("DNS probe server could not bind %s:%s: %s", settings.dns_listen_host, settings.dns_listen_port, exc)
        return None
    log.info("DNS probe server authoritative for %s on udp/%s:%s", settings.dns_zone, settings.dns_listen_host, settings.dns_listen_port)
    return transport  # type: ignore[return-value]
