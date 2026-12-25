# Brave Shields: what changes between visits, and what stays the same

*Fingerprint Lab research note · 25 December 2026 · Brave 158.1.100.58 and Firefox 156.0 on Linux*

## Summary

Brave’s fingerprinting protection (“farbling”) is documented to give each site and each browser session a different fingerprint. We measured which values actually change, across two sites and three relaunched sessions, with the lab’s own probes and with Brave’s own QA test page.

- **Randomized per site and per session, as documented:** canvas pixels, Web Audio output, `navigator.deviceMemory`, plugins, and the WebGL drawing when exported with `toDataURL`.
- **Replaced with a common value, not randomized:** screen size. Brave never reported the real screen; it reported a standard size (1366×768 or 1280×800) that depends on the window and stays the same across sessions.
- **Unchanged across sites and sessions:** the WebGL vendor and renderer strings (the exact GPU model and driver), WebGL limits and extensions, the WebGL drawing read with `readPixels`, detectable fonts, and User-Agent Client Hints. Together these let a script connect visits across sites and relaunches on the same machine.
- **Why the GPU string was exposed:** in Brave 1.100.58 the default-mode protection for this value exists but is switched off by an internal feature flag. Brave removed the flag on 7 December 2026, so newer versions report “Brave” instead of the GPU name. This is a rollout in progress, not a defect.

## Background

Brave’s documentation says its randomization seed “changes per session, per site (eTLD+1) and per storage area”, and its wiki tells testers they “should get a different fingerprint each time” after relaunching the browser ([Fingerprinting Protections wiki](https://github.com/brave/brave-browser/wiki/Fingerprinting-Protections)). Brave’s QA page ([farbling.html](https://dev-pages.brave.software/fingerprinting/farbling.html)) lists which values should differ in its “standard” (default) and “strict” modes.

## Method

All sessions used a new, empty, temporary profile (deleted afterwards), visible browser windows on the real display, and default settings unless stated. The scripts are in this repository, so every number below can be reproduced.

1. **Lab probes, two sites × three sessions.** In each browser session the lab was loaded from `http://localhost:5173` and from `http://127.0.0.1:5173`, which browsers treat as different sites. We recorded which parts of the lab’s stable-signal fingerprint stayed identical across sites and across sessions.
   `node scripts/browser-check.mjs --crosssite yes --headful yes --runs 3`
2. **Brave’s own QA page, three conditions × three sessions.** We opened Brave’s farbling QA page, pressed Start and recorded its “This Page” column: maximized window with a new profile each session; normal-size window with a new profile; normal window with the same profile closed and relaunched (the page’s own instruction). We also recorded the screen size and raw GPU string the page could see.
   `node scripts/browser-check.mjs --brave-qa yes --headful yes --runs 3 --window maximized|normal [--reuse-profile yes]`
3. **Source code.** We read the code that answers `UNMASKED_VENDOR_WEBGL` / `UNMASKED_RENDERER_WEBGL` in [brave/brave-core](https://github.com/brave/brave-core), at the release tag matching the installed browser and on the main branch.

Ground truth for this machine: display 2560×1440 at device pixel ratio 2 (1280×720 as websites see it); GPU Intel HD Graphics 620 (Mesa driver).

## Results

### Lab probes: two sites × three sessions

| Part of the stable fingerprint | Brave (default Shields) | Firefox (default) |
|---|---|---|
| Canvas pixels | different on every site and in every session | identical everywhere |
| Audio | different on every site and in every session | identical everywhere |
| Device properties (cores, memory, touch, platform) | different (memory reported as 4, 8 or 16) | identical everywhere |
| WebGL vendor and renderer | **identical everywhere** | identical everywhere |
| WebGL limits and extensions | **identical everywhere** | identical everywhere |
| WebGL drawing (`readPixels`) | **identical everywhere** | identical everywhere |
| Detectable fonts | **identical everywhere** (13 of 79) | identical everywhere (18 of 79) |
| Client Hints (platform, architecture, bitness, model) | **identical everywhere** | not implemented |

Data: [`cross-site-linkability-visible-2026-12-25.json`](../observations/cross-site-linkability-visible-2026-12-25.json), [`browser-comparison-visible-2026-12-25.json`](../observations/browser-comparison-visible-2026-12-25.json).

### Brave’s QA page: three conditions × three sessions

| Row (page’s mode, expectation) | Maximized, new profile | Normal, new profile | Normal, same profile relaunched |
|---|---|---|---|
| Canvas (both, differs) | changed | changed | changed |
| Web Audio (both, differs) | changed | changed | changed |
| WebGL Drawing (standard, differs) | changed | changed | changed |
| **WebGL Vendor and Render (standard, differs)** | **same ×3** | **same ×3** | **same ×3** |
| Screen resolution (both, differs) | same ×3 (1366×768) | same ×3 (1280×800) | same ×3 (1280×800) |
| Fonts (standard, sometimes same) | same | same | same |
| Hardware Concurrency (both, sometimes same) | same | same | same |

The GPU string the page could read in all nine sessions was `Google Inc. (Intel) ~ ANGLE (Intel, Mesa Intel(R) HD Graphics 620 (KBL GT2), OpenGL 4.6)`. For comparison, Firefox reports a rounded `Intel(R) HD Graphics 400, or similar`.

Data: [`brave-qa-page-visible-2026-12-25.json`](../observations/brave-qa-page-visible-2026-12-25.json), [`brave-qa-maximized-reuse-no-2026-12-25.json`](../observations/brave-qa-maximized-reuse-no-2026-12-25.json), [`brave-qa-normal-reuse-no-2026-12-25.json`](../observations/brave-qa-normal-reuse-no-2026-12-25.json), [`brave-qa-normal-reuse-yes-2026-12-25.json`](../observations/brave-qa-normal-reuse-yes-2026-12-25.json).

### Two different WebGL drawing results

The lab reads the WebGL drawing with `readPixels`; Brave’s QA page exports it with `toDataURL`. The first was identical across sessions, the second changed. Brave issue [#9188](https://github.com/brave/brave-browser/issues/9188) states that `readPixels` is left unchanged under default protection, while `toDataURL` goes through Brave’s canvas randomization. Both results are therefore as designed; they show that **which API a script uses decides whether the protection applies**.

### What the source code says about the GPU string

In `chromium_src/third_party/blink/renderer/modules/webgl/webgl_rendering_context_base.cc`, `GetWebGLDebugInfoValue`:

| Shields level | Brave 1.100.58 (installed, tagged 2026-11-18) | Brave main branch (2026-12-25) |
|---|---|---|
| Off | real GPU string | real GPU string |
| **Default (“balanced”)** | `"Brave"` **only if** the feature `kWebGLBalancedFingerprintingProtection` is enabled, otherwise the real string. The feature is `FEATURE_DISABLED_BY_DEFAULT`. | always `"Brave"` |
| Strict (“maximum”) | random 8-character string per session | random 8-character string per session |

Brave removed the feature flag in commit [`a1eefba48`](https://github.com/brave/brave-core/commit/a1eefba48) (“Clean up WebGLBalancedFingerprintingProtection feature flag”, #42419, 7 December 2026). Brave’s own browser test on main asserts that default farbling reports `"Brave,Brave"` for vendor and renderer. The change is contained in the 1.103.x versions (v1.103.54 and later), and not in 1.100.x, 1.101.x or 1.102.x, where the flag is still disabled by default.

## Interpretation

- Brave does what it documents for the values it randomizes: canvas, audio and memory differ per site and per session, so they cannot be used to link visits.
- **Linking does not need those values.** On this machine five parts of the fingerprint stayed identical across both sites and all three sessions: the exact GPU string, WebGL limits, the `readPixels` drawing, fonts and Client Hints. A tracker combining them could recognise the browser across sites and relaunches. How many other people share the same combination was not measured; on a common laptop model with the same driver, many may.
- **The GPU string is the strongest of these, and it is being fixed.** In the release we tested, the protection is built but off; in Brave’s current code it is on. When a version containing the change reaches the stable channel, rerunning the QA-page test above should show “Brave” instead of the GPU name.
- **Screen size is protected differently from what the QA page suggests.** It is not randomized per session; it is replaced by a common value. That hides the real screen, but the substituted value is stable and depends on the window.
- **The API path matters.** The same drawing is protected through `toDataURL` and not through `readPixels`. Fingerprinting scripts choose their API; protections have to cover all of them.

## Limitations

- One machine (Linux, Intel HD Graphics 620, Mesa), one Brave version, three sessions per condition. Results on Windows, macOS, Android or other GPUs may differ.
- The two sites were `localhost` and `127.0.0.1`. Brave keyed its randomization to them as separate sites (canvas and audio differed), but public websites were not tested.
- Brave can switch disabled-by-default features on remotely for some users; for this browser the feature was evidently off.
- Linkability was judged on this machine only. Whether the stable combination is rare in the population was not measured.

## Reproduce

Requirements: this repository, Node 22, the lab’s dev servers running (see the README), Brave and Firefox installed.

```bash
node scripts/browser-check.mjs --crosssite yes --headful yes --runs 3
```

```bash
node scripts/browser-check.mjs --brave-qa yes --headful yes --runs 3 --window normal --reuse-profile yes
```

Or by hand: open Brave’s [farbling QA page](https://dev-pages.brave.software/fingerprinting/farbling.html), press Start, note “WebGL Vendor and Render”, fully quit and reopen Brave, and repeat. Remove your machine’s timezone from any data before publishing: `node scripts/redact-timezone.mjs <files>`.
