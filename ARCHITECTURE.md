# Architecture

Fingerprint Lab has two parts: a browser app that runs the experiments and explains them, and a small server that the experiments talk to. This file explains how they fit together. It is kept short on purpose.

## The two parts

```
Browser (React app)                         Server (FastAPI)
─────────────────────                       ─────────────────────────────
pages/        what you see per section      routers/   one file per experiment area
modules/      one page per experiment         hsts.py      HSTS write/read/decode
lib/probes/   the measurements themselves     timing.py    cacheable test files
content/      all explanatory text            network.py   headers, mismatch analysis, DNS log
components/   shared building blocks          beacon.py    opt-in re-identification
layout/       sidebar + top bar             services/  the logic behind each router
router.js     #/section/page navigation     store.py   bounded, expiring in-memory storage
```

## Keeping kinds of information apart

The specification asks that browser measurements, server observations, simulation, calculations and explanations never get mixed up. The code keeps them apart like this:

| Kind | Where it lives | Example |
|---|---|---|
| Browser measurement | `frontend/src/lib/probes/*.js` | canvas pixels, timer steps |
| Server observation | `backend/app/routers/*`, `services/headers.py` | request headers, scheme of an HSTS read |
| Simulation | `lib/probes/hsts.js` (simulation functions), `X-Lab-Simulated-Scheme` header | modelled HSTS memory |
| Derived calculation | `lib/scoring.js`, `lib/priors.js`, `lib/entropy.js` (signal records), `lib/stability.js`, `lib/stats.js`, `lib/fingerprint.js`, `modules/definitions.js` | the four measures, randomization verdicts, confidence intervals, findings |
| Explanation | `content/experiments.js`, `content/breakdowns.js`, `pages/*` | intros, remediation advice |

Every displayed result carries one of four labels defined in `lib/sources.js` (Browser-measured, Server-observed, Simulated, Inferred). Measurements that cannot be taken are recorded with `lib/availability.js` as an explicit “unavailable” value with a reason.

A probe returns raw data only. `modules/definitions.js` turns raw data into **signals** (for scoring) and **findings** (for warnings). Page components only display things.

## Scoring

`modules/definitions.js` turns each experiment's raw data into signal records (`lib/entropy.js`), each with a status (exposed, modified, randomized, restricted), a correlation group and, where verified, a published value (`lib/priors.js`). `lib/scoring.js` computes the four measures from those records. The header bar and the Experiments page only display them. The in-app Methodology page reads the same `priors.js`, so the documentation and the calculation cannot drift apart.

## Saved runs and the Defence Lab

`lib/runs.js` builds a run from the current results, validates runs field by field (for storage and for imported files), and reads and writes `localStorage`. `lib/useSavedRuns.js` keeps runs in memory when storage is blocked and reports every write failure. `lib/defence.js` compares two runs (plus an optional control run). Nothing in this path talks to the server. Scores are recomputed from stored signals, not trusted from storage or files.

## Browser Comparison

`lib/environment.js` records and describes the collection environment of a run. `lib/browsers.js` compares two runs symmetrically, with fair-comparison checks and a likely cause for every difference. The save form and the saved-runs list (`components/RunTools.jsx`) are shared with the Defence Lab, so both sections use the same storage, export, import and deletion.

## Research Reports

`lib/report.js` turns saved runs into one report object, reusing the Defence Lab and Browser Comparison comparisons. `components/ReportView.jsx` renders only that object; the JSON download is the same object. Printing uses `@media print` rules in `index.css` and `print:` utilities that hide the app shell and controls.

## Security middleware

`backend/app/security.py` holds the rate limiter (token buckets per client address and request class), the request-body limit and the response headers, including the Content Security Policy built from the configured experiment hosts. `main.py` adds them in this order, outermost first: CORS, rate limit, body limit, headers. See SECURITY.md.

## Navigation

The app uses hash routes (`#/experiments/hsts`). They need no server rewrite rules and no extra library. `router.js` defines the seven sections.

## Design tokens

All colours are CSS variables defined once in `frontend/src/index.css` (`--bg`, `--surface`, `--line`, `--fg`, `--muted`, `--accent`, and the `ok` / `warn` / `crit` states), with a light and a dark set. Components use the token names (`bg-surface`, `text-muted`) through Tailwind, never raw palette colours. The Inter font is bundled with the app; there are no requests to font services.

## Server storage

Nothing is written to disk. `store.py` and `services/beacon.py` hold data in memory with a time limit (`LAB_STORE_TTL_SECONDS`, default 1 hour) and a size limit (`LAB_STORE_MAX_ENTRIES`). Restarting the server clears everything. Because of this, run a single server instance.

## Validation script

`scripts/browser-check.mjs` imports the same probe modules into locally installed browsers (Chrome DevTools Protocol for Chromium-family browsers, WebDriver BiDi for Firefox). It uses temporary profiles and writes JSON to `docs/observations/`.

## Tests

- Backend: `backend/tests/` (pytest), covering the API, input validation and expiry.
- Frontend: `*.test.js(x)` next to the code (Vitest + Testing Library), covering pure logic, navigation, consent behaviour and missing-server handling.
