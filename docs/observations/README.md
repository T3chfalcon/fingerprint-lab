# Browser observations

Recorded results from running the lab’s own measurement code in real browsers. Raw data is in the JSON files next to this one. Every entry says how it was produced. Nothing here is copied from other sources.

**Redaction before publication:** the test machine’s real timezone has been replaced with `[redacted timezone]` in every file, and the stored hash of that value was recomputed from the placeholder, so runs from the same machine still compare as equal. Timezones reported by a protection (for example `Atlantic/Reykjavik` under resistFingerprinting) are standard values and were kept. No other value was changed.

## How to reproduce

With the Vite dev server running (`cd frontend && npm run dev`):

```bash
node scripts/browser-check.mjs --runs 2
```

Each configuration is launched `--runs` times. Each launch uses a new, empty, temporary profile that is deleted afterwards, so each launch is a separate browser session. `--images yes` also stores the canvas PNGs. `--only firefox` limits the run to matching configurations.

Other modes:

| Option | What it does |
|---|---|
| `--headful yes` | Visible browser windows on the real display instead of headless mode (real GPU and screen). Combine with any mode. |
| `--compare yes` | Saves runs through the Browser Comparison page in every installed configuration. |
| `--defence yes` | Before/control/after runs through the Defence Lab page (Firefox default vs resistFingerprinting). |
| `--crosssite yes` | In each session, measures on two different sites (`localhost` and `127.0.0.1` by default, `--sites a,b` to change) and records which stable-fingerprint parts stay identical across sites and across sessions. |
| `--brave-qa yes` | Runs Brave’s own farbling QA page (dev-pages.brave.software) in fresh Brave sessions and records its values, to compare the lab with Brave’s own test. |
| `--window maximized\|normal` | With `--headful yes`: start Chromium-family browsers maximized or in a 1000×700 window (screen-related values can depend on window state). |
| `--reuse-profile yes` | With `--brave-qa yes`: close and relaunch the same profile each session instead of a new profile. |
| `--report yes --from f.json --pdf out.pdf` | Prints a Research Report to PDF through the page. |

Sessions that stall are stopped after 2 minutes and recorded as failed.

**Before publishing new files**, remove this machine’s timezone (it is read from the system, never written into the repository):

```bash
node scripts/redact-timezone.mjs docs/observations/new-file.json
```

## 2026-12-25 — Research report printed to PDF (`../reports/example-browser-comparison-2026-12-25.pdf`)

Produced with `node scripts/browser-check.mjs --report yes --from docs/observations/browser-comparison-runs-2026-12-25.json --pdf docs/reports/example-browser-comparison-2026-12-25.pdf`. Headless Brave opens the Research Reports page, imports the runs file through the page’s import control, chooses “A comparison of two browsers” (Firefox default session 1 vs Brave session 1, with both session-2 runs as repeats), presses Generate report, and prints with the browser’s print-to-PDF (the same path as the page’s “Save as PDF”). Result: 13 pages, US Letter (the browser’s default paper size). Checked with `pdftotext`: no app navigation or controls are printed; with the default redaction, the text contains no timezone, User-Agent, device name, GPU name, screen size or 64-character hashes.

## 2026-12-25 — Browser Comparison end to end: Firefox and Brave (`browser-comparison-runs-2026-12-25.json`)

Produced with `node scripts/browser-check.mjs --compare yes --runs 2`. The script uses the Browser Comparison page as a person would (Run all → choose role, name and device → Save) in two sessions of each installed configuration, each with a new temporary profile: Firefox 156 default, Firefox 156 with `privacy.resistFingerprinting`, Brave 158 default Shields. Chromium and Chrome are not installed on this machine and were skipped. No second version of either browser was available, so different-version comparisons are covered by unit tests only. All five experiments completed in all six sessions. The file was imported into the page and compared there.

Environment as recorded: Firefox runs identified from the User-Agent; Brave identified by `navigator.brave` and its `Brave` Client Hints brand (its User-Agent says “HeadlessChrome/158”). All runs report automation. Headless Brave reported a software GPU (SwiftShader); headless Firefox reported the real Intel GPU.

| Comparison | Signals that differ | Measured protection | Stable fingerprint |
|---|---|---|---|
| Firefox default, session 1 vs 2 | 0 of 22 | — | identical |
| Firefox resistFingerprinting, session 1 vs 2 | 3 of 22 (canvas, emoji, WebGL drawing: randomized in both) | 3 | identical |
| Brave, session 1 vs 2 | 3 of 22 (canvas, emoji, audio: altered in both, different per session) | 3 | 6 of 8 parts identical |
| Firefox default vs Firefox resistFingerprinting | 11 of 22 | 3 | 2 of 5 parts identical |
| Firefox default vs Brave (with repeat runs) | 15 of 22 | 3 | 0 of 7 parts identical |
| Firefox resistFingerprinting vs Brave | 19 of 22 | 4 | 0 parts identical |

In Firefox default vs Brave, 12 differences were attributed to the engine, version or environment (for example deviceMemory and Client Hints not implemented in Firefox, different fonts count 18 vs 13, different headless screen sizes), not to protection.

Corrections made after looking at these results:
- Brave’s per-session canvas and audio changes were first classed only as “varies within one browser”. They are Brave’s measured protection, so measured protection now takes precedence, with the variation still noted.
- Firefox default vs resistFingerprinting was described as a same-browser comparison showing only measurement variation. Both report Firefox 156, so the lab cannot tell the configurations apart; the summary now says a changed setting is possible and points to the Defence Lab.
- The linkability text said identical parts could connect the browsers when no part matched; it now says no measured part matches.

Limits: one machine, headless, two sessions per configuration. These results describe these runs, not the browsers in general.

## 2026-12-25 — Defence Lab end to end: Firefox resistFingerprinting (`defence-runs-2026-12-25.json`)

Produced with `node scripts/browser-check.mjs --defence yes`. The script uses the Defence Lab page as a person would: it presses **Run all experiments**, chooses the role, types a name and presses **Save**, then reads the saved run back from the page’s storage. Three headless Firefox 156 sessions on Linux, each with a new temporary profile: default settings (**before**), default settings again (**control**), and `privacy.resistFingerprinting = true` (**after**). All five experiments completed in each. The file is in the export format and was imported into the Defence Lab page for checking. It contains no IP addresses (only hashes), but it does contain the test machine’s timezone and screen size.

What the comparison showed (before → after, with the control selected):

- **Before and control:** identical stable-signal fingerprint, identical values for every signal compared.
- **Now randomized:** canvas pixels, emoji pixels, WebGL drawing.
- **Value changed:** timer resolution 1.000 ms → 16.667 ms; WebGL renderer string “Intel(R) HD Graphics 400, or similar” → “Mozilla”; WebGL limits; screen 1366×768 → 1200×600; device pixel ratio 1 → 2; timezone → Atlantic/Reykjavik; max touch points 0 → 5; media preferences.
- **Unchanged:** User-Agent, platform, detectable fonts (18 of 79), languages, CPU cores (4), audio result, HTTP header order.
- **Linkability:** partly linkable — audio and fonts identical; WebGL strings, WebGL limits and device properties different.
- **Readable signals:** 19 → 16. The entropy estimate did not move (17.9–37.9 bits), because the signals it counts were still readable.
- **Noise caught by the control:** the timing finding went from “inconclusive” (before) to “better than chance” (control and after). The comparison marks it as also differing between before and control, so it is not credited to the protection.

Limits: one machine, headless, one session per configuration. The changed device pixel ratio means the canvas change cannot be separated from display scaling in this run, which the comparison states.

## 2026-12-25 — Canvas output depends on display scaling (`firefox-device-pixel-ratio-2026-12-25.json`)

**How this came up.** In the in-app browser (Chromium 156), a re-identification check after a plain page reload gave a partial match with only the canvas changed. Within each page load, the canvas was identical on repeat and passed the known-answer test. Afterwards, the canvas hash stayed identical across two more reloads and after running every other experiment first. The page then reported a device pixel ratio of 1; the Milestone 2 run had reported 2, with a different canvas hash. The ratio at the time of the earlier baseline was not recorded, so the cause of that particular change is not proven.

**Controlled test.** Firefox 156 (default), headless, two fresh sessions each at device pixel ratio 1 and at 2 (set with `layout.css.devPixelsPerPx`):

| Device pixel ratio | Session 1 canvas pixel hash | Session 2 |
|---|---|---|
| 1 | `29f1be05ff05…` | `29f1be05ff05…` |
| 2 | `a010bfe36e3e…` | `a010bfe36e3e…` |

**Conclusion.** The canvas fingerprint is stable at a fixed scale, but changes with display scaling: page zoom, or moving the window to a monitor with different scaling. The same may apply to Chromium (suggested by the in-app observation, not tested under controlled conditions). A changed canvas in the re-identification experiment can therefore come from display scaling as well as from privacy noise.

## 2026-12-25 — Cross-session re-identification (`browser-check-2026-12-25-reid.json`)

Same machine and headless setup as below. Each configuration was launched twice, each time with a new empty profile (two separate sessions). In each session, the script built the re-identification fingerprint exactly as the app does (`lib/fingerprint.js`) and sent it to the local lab server, which was restarted first so it held nothing. Each configuration’s hashes were deleted from the server afterwards; the server held 0 fingerprints at the end.

| Configuration | Second session compared with the first |
|---|---|
| Brave 158 (default Shields) | **Partial match:** 6 of 8 signals matched (WebGL strings, limits and drawing; device hardware; fonts; Client Hints). Canvas and audio differed. |
| Firefox 156 (default) | **Recognised:** identical fingerprint. |
| Firefox 156, `privacy.resistFingerprinting` | **Recognised:** identical fingerprint. Canvas and WebGL drawing were excluded, because they are randomized on every read. |
| Firefox 156, `privacy.fingerprintingProtection` | **Recognised:** identical fingerprint. |

How to read this:

- **Brave:** Brave’s per-session noise changed canvas and audio, so the exact fingerprint did not repeat. But the remaining signals were enough for a partial match on this small server.
- **resistFingerprinting:** this mode aims to make every user report the same values. On one machine, “recognised” cannot distinguish “this browser” from “any browser in resistFingerprinting mode”. Measuring that needs many different machines.
- **The server held only these test fingerprints.** A real tracker’s database would contain many browsers with similar values, which makes partial matches less conclusive.

## 2026-12-24 — Linux, headless (`browser-check-2026-12-24.json`)

Machine: Linux x86_64, 4 logical cores, Intel HD Graphics 620. All browsers ran **headless**. Brave rendered WebGL with the SwiftShader software renderer, so its GPU-related results describe that setup, not a visible desktop window. Two sessions per configuration.

| Configuration | Canvas | WebGL drawing | Audio | Same value in both sessions? |
|---|---|---|---|---|
| Brave 158 (default Shields) | modified, stable within session (210 and 202 of 1,024 reference pixels altered by 1 level) | no modification detected | modified, stable within session (2,032 of 2,048 reference samples altered; largest change 0.00018 and 0.00025) | canvas pixels: **no**, audio: **no**, WebGL: yes |
| Firefox 156 (default) | no modification detected | no modification detected | no modification detected | canvas pixels: yes, WebGL: yes, audio: yes |
| Firefox 156, `privacy.resistFingerprinting` | randomized on every read | randomized on every read | no modification detected | canvas: no, WebGL: no, audio: yes |
| Firefox 156, `privacy.fingerprintingProtection` | no modification detected | no modification detected | no modification detected | canvas pixels: yes, WebGL: yes, audio: yes |

Other values observed:

- **Brave:** `deviceMemory` reported **4** in one session and **16** in the other on the same machine. Brave appears to vary this value between sessions. Client Hints available. Timer step 0.1 ms. WebRTC returned only an mDNS host candidate.
- **Firefox default:** `deviceMemory` unavailable (Chromium-only). Client Hints unavailable. Timer step 1 ms. WebGL renderer reported as the generic “Intel(R) HD Graphics 400, or similar”.
- **Firefox with resistFingerprinting:** timer step 16.67 ms. Timezone reported as `Atlantic/Reykjavik`, screen as 1200×600, and touch points as 5. WebGL renderer reported as “Mozilla”. This is consistent with RFP replacing these values.

### Finding: Firefox adds per-session metadata to canvas PNG output

A separate run of Firefox 156 (default), with three sessions and images saved (`firefox-default-canvas-images-2026-12-24.json`), was decoded with a PNG decoder:
- The canvas **pixels** were identical in all three sessions.
- The PNG files returned by `toDataURL()` were not. Each contained a private ancillary chunk named `deBG`, holding 16 ASCII hexadecimal characters, with a different value in every session.

Within each session, both draws returned identical PNGs. In the main run, the fingerprintingProtection configuration showed the same pattern (matching pixel hashes, differing PNG hashes), but its PNG chunks were not decoded.

The purpose of the chunk was not established; it is reported as observed.

Consequence for the lab: the canvas fingerprint now hashes decoded pixels, which describe the rendering. The PNG hash is still shown, but only for comparison. Before this change, the lab would have wrongly reported Firefox’s canvas fingerprint as changing between sessions.

### Note on record keeping

An earlier run on the same day, before the canvas fingerprint switched to pixel hashing, was replaced by this file and is not kept. Every number above comes from `browser-check-2026-12-24.json` in this folder.

### What these observations do not show

- Headful (visible window) behaviour, other operating systems, Safari, Chrome, or Tor Browser — none of these were tested.
- Whether `privacy.fingerprintingProtection` alters outputs for scripts on Firefox’s fingerprinter lists. Only the lab’s own page was tested.
- Population-level uniqueness. These are single-machine observations.
