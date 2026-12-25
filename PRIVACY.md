# Privacy notice

A lab that teaches tracking must not become a tracker. This describes the software as published; whoever operates an instance can change it.

## The lab never

- loads advertising, analytics or third-party scripts;
- loads fonts or files from external services (Inter is bundled);
- sends a measurement anywhere unless the experiment page says so before it runs;
- keeps an identifier about you without your explicit consent.

## What leaves your browser

| When | Sent to | What |
|---|---|---|
| HSTS experiment | this lab’s server | ~25 small image requests per write or read |
| Timing experiment | this lab’s server | ~36 downloads of random test files |
| WebRTC/headers experiment | this lab’s server | user-agent, languages, timezone, platform, IP addresses found by WebRTC — analysed, not stored |
| WebRTC with STUN enabled (off by default) | the STUN server you choose (default Google) | one STUN request; reveals your public IP to that server |
| DNS experiment (only if the operator configured it) | your DNS resolver, then this lab’s DNS server | one lookup of a random name |
| Re-identification check (tick box + button, every time) | this lab’s server | SHA-256 hashes of the Canvas/WebGL/Audio/Hardware results |

Canvas, WebGL, Audio and Hardware measurements otherwise stay in your browser.

Hashing is **not** anonymisation: the same browser produces the same hashes.

## What the server keeps

| Data | Kept for | Keyed by |
|---|---|---|
| HSTS read results (which names arrived over HTTPS) | 1 hour | random session number |
| DNS experiment lookups | 1 hour | random name |
| Re-identification hashes you chose to send | 1 hour after last check, or until restart | the combined hash |
| Rate-limit counters (a token count and a timestamp per request class) | until evicted by newer addresses (at most `LAB_STORE_MAX_ENTRIES`), or until restart | your IP address as the server sees it |

Rate-limit counters exist to stop abuse; they hold no request content and are not linked to any experiment data. Turn them off with `LAB_RATE_LIMIT=false`.

All of it is held in memory only, never written to disk, and has a fixed maximum size (`LAB_STORE_MAX_ENTRIES`). The retention period is `LAB_STORE_TTL_SECONDS`.

The Docker images run the server with access logs turned off. If you run it another way, your web server or reverse proxy may log IP addresses and request paths.

## What is stored in your browser

- `localStorage`: `lab.theme`, `lab.hsts.simulatedStore.v1`, `lab.hsts.mode`, `lab.stun.enabled`, `lab.stun`
- Cookie: `lab.hsts.demoCookie` (the demonstration cookie that the HSTS experiment clears)
- `localStorage`: `fplab.runs.v1`, only when you press **Save** in the Defence Lab. It holds your saved runs: the browser’s self-report (User-Agent, Client Hints brands, whether it says it is Brave or automated), the device name you typed (if any), the signal values shown on the experiment pages (for example User-Agent, timezone, screen size), the findings, and SHA-256 hashes of the stable-signal fingerprint. IP addresses and the HSTS identifier are stored only as SHA-256 hashes, and both are removed from finding titles (before Milestone 6 the HSTS identifier was left in one finding title; that is fixed, and older stored runs are cleaned when they are loaded). A hash of an IPv4 address can be reversed by trying every address, so it hides the address from view, not from a determined reader. Saved runs are never sent to the server. Delete them individually or all at once on the Defence Lab page; at most 50 are kept.
- Runs move between browsers only as files you export and import (Defence Lab and Browser Comparison). Nothing is uploaded and there is no central database of runs.
- Research reports are generated in the browser from saved runs and are never uploaded. They never contain hashes, IP addresses or the HSTS identifier. By default they also leave out identifying values (signal values, the User-Agent string, device names and notes); if you switch that off, the report says it contains personal data.
- Exported run files (`fingerprint-lab-runs-….json`) contain the same data as saved runs. They are files you keep; treat them as personal data. Imported files are checked field by field, unknown fields are dropped, and invalid runs are reported, not silently skipped.

Use your browser’s “clear site data” to remove all of them.
