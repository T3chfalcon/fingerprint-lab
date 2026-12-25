# Security

Fingerprint Lab runs real tracking techniques against the visitor’s own browser. This document describes how the lab protects visitors and operators, how to deploy it safely, and how to report a vulnerability.

## Reporting a vulnerability

Please report security problems privately to the project maintainers through the repository’s private vulnerability-reporting feature (for example GitHub “Report a vulnerability”), not in a public issue. Include the affected version or commit, steps to reproduce, and the impact you observed. You will get an acknowledgement, and a fix or a decision, as soon as the maintainers can review it.

Please do not test against deployments you do not operate.

## What the lab protects

- **Visitors’ measurements.** Experiments run in the visitor’s browser. The server receives only what each experiment page says it sends. The re-identification experiment sends SHA-256 hashes, and only after explicit consent each time. Server data is held in memory only, with a time limit and a size limit, and is never written to disk (see [PRIVACY.md](PRIVACY.md)).
- **Saved runs and reports** stay in the visitor’s browser. Moving them between browsers is done with files the visitor exports and imports. Imported files are validated field by field.
- **No third parties.** No analytics, advertising, external fonts or external scripts. The optional STUN request is off by default and shown before it is sent.

## Built-in protections

| Protection | Default | Setting |
|---|---|---|
| Rate limiting per client address (token bucket, in memory) | on | `LAB_RATE_LIMIT` |
| Request body limit (declared and streamed bodies) | 64 KB | `LAB_MAX_BODY_BYTES` |
| CORS: exact origins only; `*` and malformed origins are refused at start-up | Vite dev origins | `LAB_CORS_ORIGINS` |
| Content Security Policy on the app: `script-src 'self'`, `style-src 'self'`, no inline scripts, no `eval`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, `frame-ancestors 'none'` | on | widened automatically for `LAB_HSTS_BASE_DOMAIN` and `LAB_DNS_ZONE` image hosts |
| API responses: `default-src 'none'`, `Cache-Control: no-store` (except cacheable timing assets) | on | — |
| `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin` (not on HSTS bit-host images, which are loaded cross-origin by design), `Permissions-Policy` disabling camera, microphone, geolocation and similar | on | — |
| Interactive API docs (`/docs`, `/redoc`, `/openapi.json`), which load scripts from a CDN | off | `LAB_ENABLE_API_DOCS` |
| Input validation (pydantic models with length and pattern limits) | on | — |
| Non-root container user, no access log, no `Server` header | on | Dockerfile |

Rate limits per client address (see `backend/app/security.py`):

| Class | Requests | Average per minute | Burst |
|---|---|---|---|
| Re-identification beacon (POST/DELETE `/api/beacon`) | one per button press | 20 | 10 |
| Other submissions (POST) | network report, HSTS session | 60 | 20 |
| Probes (HSTS bit hosts, timing assets, pings) | 25 per HSTS read; ~40 per timing run | 900 | 300 |
| Other API requests | | 300 | 100 |

Exceeded limits answer `429 Too Many Requests` with `Retry-After`. The static app is not limited.

## Deliberate exceptions

- **No `Strict-Transport-Security` header for the lab itself.** The live HSTS experiment must load its bit hosts over plain `http://` during the read phase, and an `https://` page would auto-upgrade them. Serve the lab’s UI over both http and https as described in the README, and never set `includeSubDomains` HSTS on the parent domain.
- **The lab deliberately exposes measurement endpoints** (header echo, timing assets with `Timing-Allow-Origin: *`). They return only what the requesting browser itself sent or generic test data.

## Deploying safely

1. **Put a TLS reverse proxy in front** (see `deploy/Caddyfile`, `deploy/nginx.conf`). Do not publish port 8000 directly on a public host.
2. **Trust forwarded headers only from the proxy.** Run uvicorn with `--proxy-headers --forwarded-allow-ips=<proxy address>` (the Docker image reads `FORWARDED_ALLOW_IPS`, default `127.0.0.1`). With `*`, any client can forge `X-Forwarded-For` and evade rate limits; use `*` only when port 8000 is reachable from the proxy alone. Rate limits key on the address uvicorn reports, so this setting decides whether they apply per visitor or per proxy.
3. **Set `LAB_CORS_ORIGINS`** to the exact public origin(s) of the UI, or leave it at the development default when the UI and API share one origin (the Docker image serves both).
4. **Set `LAB_ALLOW_SIMULATION=false`** for a public live-HSTS deployment, so clients cannot choose the scheme the server reports.
5. **Run one replica.** Rate-limit buckets and experiment state are per process. Several replicas multiply the effective limits and break HSTS read sessions.
6. **Keep logs off or minimal.** The image runs without access logs. A reverse proxy may log IP addresses and paths; configure it according to your own privacy notice.
7. **Leave `LAB_ENABLE_API_DOCS` off** in production.

## Dependencies

- Frontend: exact versions in `frontend/package-lock.json`; `npm ci` installs them. `npm audit` reported 0 vulnerabilities on 2026-12-25.
- Backend: supported ranges in `backend/requirements.txt`; exact release versions in `backend/requirements.lock`, used by both Dockerfiles. Checked against the OSV database (osv.dev) on 2026-12-25: no known vulnerabilities.
- Re-run both checks before each release (see [CONTRIBUTING.md](CONTRIBUTING.md)).

## Known limitations

- Rate limiting is per process and in memory. It slows abuse from one address; it is not protection against distributed attacks, which belongs at the proxy or network edge.
- The Content Security Policy is sent by the FastAPI server. The Vite development server does not send it.
- Error responses produced by the rate and size limits carry `Cache-Control: no-store` but not the full header set above.
