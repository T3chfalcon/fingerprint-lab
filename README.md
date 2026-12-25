# Fingerprint Lab

[![Checks](https://github.com/T3chfalcon/fingerprint-lab/actions/workflows/ci.yml/badge.svg)](https://github.com/T3chfalcon/fingerprint-lab/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**See what your browser gives away without cookies, and test whether your privacy protections actually work.**

Fingerprint Lab is an open-source research instrument. It runs real tracking techniques (HSTS supercookies, cache timing, WebRTC and DNS leaks, canvas/WebGL/audio fingerprinting, hardware hints) against your own browser, explains each one in plain language, and measures the result. No mock data, no third-party scripts, nothing sent anywhere without your consent.

![Defence Lab comparison: Firefox before and after resistFingerprinting](docs/screenshots/milestone-4/02-comparison-summary.jpg)

**Try it in one command** (then open http://localhost:8000):

```bash
docker compose up --build
```

What you can do with it:

- **Experiments:** five techniques, each explained before it runs, with every result labelled as browser-measured, server-observed, simulated or inferred.
- **Defence Lab:** save a run, change one setting (resistFingerprinting, Brave Shields, a VPN, a private window…), run again, and see what was blocked, what changed, whether the two runs are still linkable, and whether the protection itself is visible. Control runs separate real effects from noise.
- **Browser Comparison:** compare runs from different browsers, with fairness checks that separate engine and environment differences from real protection.
- **Research Reports:** PDF and JSON reports built only from your own runs, with identifying values left out by default.

**Research notes** made with the lab are in [`docs/research/`](docs/research/): what Brave Shields actually changes between visits, and why Firefox’s canvas protection changes the exported file but not the pixels.

Every value is computed live in your browser or observed by the lab's own server. Nothing is mocked. Nothing goes to a third party unless you switch it on: the WebRTC STUN request is off by default, and the cookieless re-identification check only runs after you tick a consent box. See [PRIVACY.md](PRIVACY.md).

## Sections

| Section | Status |
|---|---|
| Overview | Available |
| Experiments: HSTS supercookie, timing and cache, WebRTC/DNS/headers, canvas/WebGL/audio, OS and hardware | Available |
| Defence Lab (before-and-after testing, saved runs, file export/import) | Available |
| Browser Comparison (your own runs from different browsers, with fair-comparison checks) | Available |
| Research Reports (PDF via the browser’s print-to-PDF, and JSON) | Available |
| Methodology | Available |
| About & Privacy | Available |

Each experiment page explains what it measures and what leaves your browser before you press **Run experiment**, and ends with a **Technical Breakdown and Remediation** section.

## Project layout

See [ARCHITECTURE.md](ARCHITECTURE.md) for how the code is organised. Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## Run locally

Requirements: Python 3.10+ and Node 20+.

**Backend** (terminal 1):

```bash
cd backend && python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
```

```bash
cd backend && .venv/bin/uvicorn app.main:app --reload --port 8000
```

**Frontend** (terminal 2). Vite proxies `/api` to `:8000`:

```bash
cd frontend && npm install && npm run dev
```

Open http://localhost:5173. To try HSTS, open **Experiments → HSTS supercookie**, click **Write new ID**, then **Clear cookies**, then **Run experiment**.

**Checks:**

```bash
cd backend && .venv/bin/python -m pytest -q
```

```bash
cd frontend && npm test && npm run lint && npm run build
```

**Cross-browser validation** (needs the dev server running; uses throwaway browser profiles):

```bash
node scripts/browser-check.mjs --runs 2
```

Results are written to `docs/observations/`. See [METHODOLOGY.md](METHODOLOGY.md) for what the experiments measure and cannot claim.

## Run with Docker

```bash
docker compose up --build
```

Open http://localhost:8000. This is one container, with FastAPI serving both the built UI and the API.

Security settings and safe deployment are described in [SECURITY.md](SECURITY.md). To contribute, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Configuration (`LAB_*` environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `LAB_CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Origins allowed to call the API |
| `LAB_HSTS_BASE_DOMAIN` | unset | Zone for live HSTS bit hosts (`m.`, `b00.`…`b23.`) |
| `LAB_HSTS_BITS` / `LAB_HSTS_MAX_AGE` | `24` / `31536000` | ID width and the pin's lifetime |
| `LAB_ALLOW_SIMULATION` | `true` | Allow `X-Lab-Simulated-Scheme`; **set `false` in public live deployments** |
| `LAB_DNS_ZONE`, `LAB_DNS_LISTEN_PORT`, `LAB_DNS_ANSWER_IP` | unset, `5353`, `127.0.0.1` | Authoritative DNS probe |
| `LAB_GEOIP_DB` | unset | Path to a GeoLite2-City `.mmdb` for the IP-vs-timezone check (offline) |
| `LAB_STATIC_DIR` | unset (`/app/static` in Docker) | Built UI to serve at `/` |
| `LAB_STORE_TTL_SECONDS`, `LAB_STORE_MAX_ENTRIES` | `3600`, `10000` | In-memory store limits |
| `LAB_RATE_LIMIT` | `true` | Per-address rate limits (see SECURITY.md) |
| `LAB_MAX_BODY_BYTES` | `65536` | Largest accepted request body |
| `LAB_ENABLE_API_DOCS` | `false` | Interactive API docs at `/docs` (they load scripts from a CDN; development only) |
| `FORWARDED_ALLOW_IPS` | `127.0.0.1` | Proxy IPs trusted for `X-Forwarded-*`. Also decides which address rate limits use |

## Deploying live HSTS behind a real TLS proxy

The browser keeps HSTS per hostname, so live mode needs real subdomains, all routed to this app:

1. **DNS:** add `*.hsts.example.com A <proxy IP>` and `lab.example.com A <proxy IP>`.
2. **TLS:** get a wildcard certificate for `*.hsts.example.com`. This requires an ACME DNS-01 challenge, because HTTP-01 cannot issue wildcards. With Caddy, build it with a DNS plugin (`xcaddy build --with github.com/caddy-dns/cloudflare`). With nginx, use `certbot --dns-<provider>`.
3. **Proxy:** serve the bit hosts on both :80 and :443, with no http→https redirect and no proxy-added HSTS header. Pass `Host` through and set `X-Forwarded-Proto` to the real scheme. See `deploy/Caddyfile` and `deploy/nginx.conf`.
4. **App:** set `LAB_HSTS_BASE_DOMAIN=hsts.example.com` and `LAB_ALLOW_SIMULATION=false`, and run uvicorn with `--proxy-headers --forwarded-allow-ips=<proxy IP>`.
5. **Run a single replica.** Read sessions live in process memory. If you scale out, you need sticky routing or a shared store.

Gotchas, each of which is also a real-world defense:

- **Mixed-content auto-upgrade.** On an `https://` page, browsers upgrade `http://` image loads, so every bit reads as 1. Run the read phase from `http://lab.example.com`. The UI warns you about this.
- **HSTS preload and parent policies.** Never set `includeSubDomains` HSTS on `example.com`, and never use a preloaded TLD (`.dev`, `.app`, `.page`, …). Either one pins every bit host.
- **Browser defenses.** Safari only accepts HSTS for the loaded host or its eTLD+1. Firefox partitions HSTS by top-level site. Private windows use an in-memory store. If a read finds no marker, the browser defended itself; that is a correct result, not a bug.

## Methodology notes

- **Entropy is an estimate with a range.** Only signal types with a verified published value (Eckersley 2010, Table 2) are counted; a conservative figure keeps one value per correlation group, an upper figure adds all of them. Everything else is “not quantified”. See METHODOLOGY.md and `frontend/src/lib/scoring.js`.
- **The cache-timing accuracy is a real result.** On localhost, proxy overhead and scheduler noise can blur the cold/warm gap. A low accuracy means latency alone did not separate the two in *your* environment.
- **The page never loads third-party scripts or fonts.** The Inter font is bundled with the app and served by the lab itself.

## Ethics

This lab is for education, defensive research, and testing your own browser configuration. Don't deploy the live HSTS or fingerprinting components against people who haven't consented.

## Licence

Fingerprint Lab is released under the [MIT License](LICENSE).

Bundled third-party material keeps its own licence: the Inter typeface (`@fontsource-variable/inter`) is under the SIL Open Font License 1.1. Other dependencies are installed from npm and PyPI under their own licences (see `frontend/package-lock.json` and `backend/requirements.lock`).
