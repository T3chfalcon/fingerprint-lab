# Changelog

## Unreleased

### Added
- GitHub Actions checks (backend tests, frontend tests, lint, build, Docker image) and a clearer README introduction.
- Validation script: visible-window mode (`--headful yes`), cross-site linkability mode (`--crosssite yes`), Brave QA page mode (`--brave-qa yes`), window-state and profile-relaunch options (`--window`, `--reuse-profile`), the Firefox fingerprintingProtection configuration in comparison runs, and a 2-minute limit per session with clean-up of stalled browsers.
- `scripts/redact-timezone.mjs`: removes the machine’s timezone from observation files and recomputes its stored hash.
- Research notes in `docs/research/`: Brave Shields linkability and the Firefox canvas protection, with their data in `docs/observations/`.

### Fixed
- `scripts/redact-timezone.mjs` skipped the first file when run without `--tz`.

## Milestone 7 — Security and Release (2026-12-25)

### Added
- **Rate limiting** per client address and request class, in memory, with `429` and `Retry-After` (`LAB_RATE_LIMIT`).
- **Request body limit** of 64 KB for declared and streamed bodies (`LAB_MAX_BODY_BYTES`).
- **Security headers:** a strict Content Security Policy on the app (no inline scripts, no `eval`, image sources widened only for configured experiment hosts), `default-src 'none'` on API responses, `X-Frame-Options`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, and `Cache-Control: no-store` on API responses.
- **LICENSE:** MIT. The bundled Inter font stays under the SIL Open Font License.
- **SECURITY.md** (protections, deliberate exceptions, safe deployment, reporting) and **CONTRIBUTING.md**.
- **`backend/requirements.lock`** with exact, audited versions, used by both Dockerfiles.
- **Tests:** 38 backend (was 17).

### Changed
- CORS: only the headers the app sends are allowed, `DELETE` is allowed (used by “Delete my stored hashes”), and `*` or malformed origins are refused at start-up.
- The interactive API docs, which load scripts from a CDN, are off unless `LAB_ENABLE_API_DOCS=true`.
- The theme script moved from inline HTML to `theme-init.js`, so the policy can forbid inline scripts.
- The Docker images send no `Server` header; docs and scripts are excluded from the build context.

### Fixed
- README: removed the out-of-date description of the old entropy calculation and the incorrect “system fonts only” statement; Methodology no longer calls built sections planned.

## Milestone 6 — Research Reports (2026-12-25)

### Added
- **Research Reports page:** choose a single run, a Defence Lab test or a browser comparison; choose the runs; generate; then **Save as PDF** (the browser’s print-to-PDF) or **Download JSON**. Both contain the same report.
- **Report contents:** environment and identification basis for each run, experiments run and not run, exposure and entropy, every signal with status and reason, findings, the comparison, general and run-specific limitations, and plain-language definitions.
- **“Leave out identifying values”,** on by default. Reports never contain hashes, IP addresses or the HSTS identifier.
- **Print stylesheet:** only the report prints, in light colours, with table rows kept together.
- **`--report yes` option** for `scripts/browser-check.mjs`, and an example PDF in `docs/reports/`.
- **Tests:** 171 frontend (was 161).

### Fixed
- **HSTS identifier in saved findings:** the HSTS finding title (“HSTS identifier recovered: 0x…”) was stored in saved runs as text, contrary to the privacy notice. It is now redacted when saving, importing and loading.

### Removed
- The “planned section” placeholder page: all seven sections are now built.

## Milestone 5 — Browser Comparison (2026-12-25)

### Added
- **Browser Comparison page:** save runs in each browser, export them, import them into one browser, choose browser A and B (plus optional repeat runs), and compare.
- **Environment records:** each run stores the browser’s self-report (User-Agent, Client Hints brands, `navigator.brave`, `navigator.webdriver`), an optional device name, and a measurement-method version. Browser, version, engine and OS are shown with the basis for each.
- **Unavailability reasons kept:** “not implemented”, “blocked”, “denied”, “timed out” and “failed” are stored, so a missing API is never counted as a protection.
- **Symmetric comparison** with four separate dimensions: exposure, linkability, detectability and consistency (a likely cause for every difference).
- **Fair-comparison checks** for engine, browser, version, OS, device, GPU, CPU cores, screen, pixel ratio, experiments, method version and automation.
- **File format version 2;** version 1 files still import.
- **`--compare yes` option** for `scripts/browser-check.mjs`.
- **Tests:** 161 frontend (was 125), including a real version 1 file and manipulated import files.

### Changed
- The save form and saved-runs list are shared by the Defence Lab and Browser Comparison pages. The save form has a device field and shows how the browser identifies itself.

## Milestone 4 — Defence Effectiveness Lab (2026-12-25)

### Added
- **Defence Lab page:** choose a protection, run the experiments, save a run, change one setting, run again, compare.
- **Saved runs** in the browser only (`fplab.runs.v1`), saved only when you press Save. IP addresses and the HSTS identifier are stored as hashes. Delete one run or all runs (with confirmation). At most 50 runs.
- **Export and import** of runs as JSON files, for protections that hide or erase site data (private windows, clearing site data). Imports are validated field by field; invalid runs are reported by name.
- **Comparison** with three separate answers: exposure (signal-by-signal outcomes and the entropy range), linkability (stable-signal fingerprint, part by part), and detectability (protections a page can see). Plus network observations (address and DNS resolver same/different, by hash) and findings that appeared or disappeared.
- **Control runs:** signals and findings that change with nothing changed are marked and not credited to the protection.
- **Caveats** for different browsers, a changed device pixel ratio, experiments present in one run only, and runs in the wrong order.
- **Eight protection guides:** Firefox resistFingerprinting, Firefox fingerprintingProtection, Brave Shields fingerprint blocking, WebRTC restriction, VPN or proxy, private window, clearing site data, and any other protection.
- **`--defence yes` option** for `scripts/browser-check.mjs`: an end-to-end check that drives the real page in Firefox. Results are in `docs/observations/`.
- **Tests:** 125 frontend (was 91).


## Milestone 3 — Scoring and Correlation (2026-12-25)

### Added
- **Four separate measures:** complexity (signal counts), stability (randomization verdicts plus cross-session comparison), estimated population uniqueness (an entropy range), and re-identification evidence. They are never combined into one weighted number.
- **Header bar on every page:** identity exposure (range), entropy (range), re-identification result, signals collected, and signals restricted or randomized.
- **Verified priors only:** published values are verified against Eckersley (2010) Table 2. Signals without a verified value are shown as “not quantified”, not given a guessed number.
- **Correlation groups,** with a conservative estimate (one value per group, same-measurement values only) and an upper estimate (all values, assumed independent).
- **Signal table:** every signal with its status, group, published value and source.
- **Re-identification experiment:** a guided four-step protocol; partial-match reporting (which signals matched or changed against the closest stored fingerprint); and “Delete my stored hashes” (`DELETE /api/beacon/{fingerprint}`).
- **`--reid yes` option** for `scripts/browser-check.mjs`. First cross-session results are in `docs/observations/`.
- **Tests:** 91 frontend (was 77), 17 backend (was 14).

### Found
- **Canvas output depends on display scaling.** In Firefox, canvas pixels differ between device pixel ratio 1 and 2, while staying stable at a fixed ratio. The re-identification panel now says this, and the observation is documented.

### Removed
- The previous score: summed guessed per-signal values, a 0.55 correlation factor, and warning-count weights.

### Fixed
- **Validation script cleanup:** it left headless Brave processes and temporary profiles behind. `brave-browser` is a launcher script, so the script now stops the browser’s whole process group.


## Milestone 2 — Core Experiments (2026-12-24)

### Added
- **Result labels.** Every result and finding is labelled Browser-measured, Server-observed, Simulated or Inferred, with a legend on each experiment page. Server findings carry their label from the API.
- **Unavailable values with reasons.** Unsupported, blocked, denied, timed-out and failed measurements are shown as “Unavailable — reason” instead of 0, empty or a default.
- **Randomization detection.** A known-answer test for canvas, WebGL and audio, alongside the repeat test. It separates per-read randomization from noise that is stable within a session.
- **Timing statistics.** A warm-up request; a balanced blind test (20 files, exactly half pre-loaded); 95% Wilson intervals; an exact test against guessing; an “inconclusive” finding when the interval includes 50%; sample sizes and interquartile ranges.
- **Stable re-identification fingerprint.** Explicit included and excluded signal lists with reasons, shown in the consent panel.
- `scripts/browser-check.mjs`: runs the lab’s probes in installed browsers using fresh temporary profiles, across sessions. First observations are in `docs/observations/`.
- `METHODOLOGY.md`.
- Tests: 77 frontend (was 35), 14 backend (was 13).

### Fixed
- **Live HSTS decoding:** a hostname that failed to load was decoded as bit 0, which could produce a wrong ID. Incomplete reads are now reported and not decoded.
- **HSTS “verified” status:** it was shown when neither side had found an ID.
- **Canvas fingerprint:** it hashed the PNG file. Firefox adds a per-session `deBG` chunk to that file, so the fingerprint changed between sessions while the pixels did not. It now hashes the decoded pixels.
- **Missing values shown as fallbacks:** a missing `maxTouchPoints` was shown as 0, and connection timing phases hidden by the browser were shown as 0 ms.
- **WebRTC gathering:** it ignored the gathering-complete state, so it often waited the full timeout.
- **Audio rendering:** it could hang forever. It now times out after 5 s, with a reason.
- **Small probabilities** were rounded to “0%”.
- **Lost section titles:** the Milestone 1 restyle script had removed several section titles (ICE candidates, Client Hints, fonts). They are restored.
- **Mobile layout:** key/value tables no longer wrap one character per line, and the network comparison stacks on narrow screens.


## Milestone 1 — Foundation (2026-12-24)

### Added
- Seven-section navigation: Overview, Experiments, Defence Lab, Browser Comparison, Research Reports, Methodology, About & Privacy.
- One page per experiment, with a plain-English introduction, “what this measures” and “what leaves your browser”, shown before the Run button.
- Overview page, draft Methodology page, About page with a full privacy notice (also `PRIVACY.md`).
- Defence Lab, Browser Comparison and Research Reports pages that state plainly they are not built yet.
- Design tokens (light and dark) in `index.css`; bundled Inter font; quieter visual style with fewer icons.
- HSTS results labelled “simulated” or “live browser observation”.
- Frontend tests (Vitest): 35 tests. Backend tests: 13 tests (adds expiry and validation).
- `ARCHITECTURE.md`, `PRIVACY.md`, this changelog.

### Changed (privacy fixes)
- The STUN request is now **off by default** and must be switched on per browser.
- The re-identification check is now **opt-in**: nothing is sent until you tick a consent box and press a button. The exact payload can be inspected first.
- Re-identification data now expires after one hour (previously it had only a size limit).
- Docker images disable per-request access logs.

### Known limitations carried forward
- The provisional entropy estimate and the 0.55 correlation factor are not scientifically derived (Milestone 3).
- The combined fingerprint includes values that change easily, such as the light/dark preference (Milestone 2).
- The cache-timing result has no margin of error yet (Milestone 2).

## 0.1 — Initial prototype

- Five experiments on a single page, FastAPI backend, Docker image.
