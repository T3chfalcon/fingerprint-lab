# Methodology

How each experiment measures, what each result means, and what the lab cannot claim. This document describes the code as it is.

## 1. Result labels

Every result shown in the app carries exactly one label:

| Label | Meaning | Examples |
|---|---|---|
| **Browser-measured** | Computed by JavaScript in the visitor’s browser | canvas pixels, timer steps, screen size, WebRTC candidates |
| **Server-observed** | Seen by the lab’s server when the browser contacted it | request headers, client IP, the scheme of an HSTS read, DNS resolver |
| **Simulated** | Real server endpoints, with part of the browser’s behaviour modelled in JavaScript | HSTS experiment in simulation mode |
| **Inferred** | A conclusion calculated from measurements | randomization verdicts, timing guesses, font detection, cross-layer mismatches |

A measurement that cannot be taken is recorded as **unavailable**, with a reason and a category: unsupported, blocked, denied, timeout, or error. It is never recorded as 0, empty, or a default value. Unavailable values contribute no entropy.

## 2. Experiments

### HSTS supercookie
- **Write:** 1 marker hostname plus 24 bit hostnames. A bit of 1 is written by serving `Strict-Transport-Security: max-age=…` over HTTPS. A bit of 0 is written by serving `max-age=0`. `includeSubDomains` is never used.
- **Read:** every hostname is requested over plain HTTP. In live mode, the server records whether the request arrived over HTTPS, which means the browser upgraded it. The answer comes back as an image 1 px or 2 px wide.
- **Decoding:** an ID is decoded only if all 25 hostnames answered and the marker is set. A hostname that did not answer is unknown, never 0. The page and the server decode independently. “Verified” means both produced the same, non-empty ID.
- **Simulation:** a JavaScript model of RFC 6797 (header parsing, expiry, host matching) decides which scheme each read would use, and sends that scheme to the server in a header. It demonstrates the mechanism. It is **not** evidence about the visitor’s browser’s defences.

### Timing and cache probing
- **Clock precision:** the smallest step between consecutive `performance.now()` readings, from up to 400 samples or 250 ms. Jitter means the steps are not whole multiples of the smallest step.
- **Warm-up:** one request is made first and not counted, so TCP/TLS connection setup does not inflate the first uncached timing.
- **Calibration:** 8 pairs, each an uncached then a cached download of a 256 KB file. The decision threshold is the midpoint of the two medians. Medians and interquartile ranges are reported.
- **Blind test:** 20 new files, exactly 10 loaded beforehand, in random order. Each file is then classified from its latency alone. Exactly half are pre-loaded, so pure guessing scores 50%.
- **Uncertainty:** accuracy is reported with a 95% Wilson score interval (Wilson 1927), which behaves well for small samples. It is also tested against guessing with an exact one-sided binomial test.
  - If the interval’s lower bound is above 50%, the finding is “better than chance”.
  - Otherwise it is “inconclusive”. That is explicitly not evidence of protection.
- **transferSize:** scored the same way, but listed separately. It is a direct read-out, not a timing inference.

### WebRTC, DNS and headers
- **ICE gathering:** candidates are collected for up to 6 seconds, without a STUN server unless the visitor enables one. Candidates are parsed per RFC 8839 and classified as public, private, carrier-grade NAT, link-local, loopback, or mDNS.
- **Server analysis:** the server compares its own view (headers, Client Hints, IP address) with what the browser reports. Mismatch findings are labelled *inferred*. Direct observations (proxy headers, Do Not Track, missing TLS fingerprint) are labelled *server-observed*.
- **DNS:** an optional authoritative DNS server logs which resolver asked for a random name, and any EDNS Client Subnet (RFC 7871) the resolver attached.

### Canvas, WebGL and audio
Two tests are run for each output. Both run within a single page session.

1. **Repeat test:** the identical scene is drawn twice. A difference means noise is added on every read (**per-draw**).
2. **Known-answer test:** something whose correct output is exactly defined is drawn, and the result is compared value by value.
   - **Canvas:** four opaque, solid quadrants at integer coordinates (1,024 pixels).
   - **WebGL:** buffers cleared to (1, 0, 0) and to (0.2, 0.4, 0.6). These must read back as 255/0/0 and 51/102/153.
   - **Audio:** values written into an AudioBuffer must read back bit-identical, and a constant 0.25 signal rendered with no processing must come out as exactly 0.25.

| Repeat test | Known-answer test | Verdict |
|---|---|---|
| differs | any | Randomized on every read |
| identical | altered | Modified, stable within this session |
| identical | exact | Stable, no modification detected |
| identical | could not run | Stable, modification check unavailable |
| read-back refused or blank | — | Blocked |

The canvas fingerprint is the SHA-256 of the **decoded pixels** (`getImageData`), not of the PNG from `toDataURL`. PNG output can contain encoder metadata that is unrelated to the drawing (see the Firefox observation below). The PNG hash is still displayed, but only for comparison.

**What the verdicts cannot tell:**
- whether session-stable noise changes between sessions or sites;
- whether noise is applied only to complex images, or only to scripts on a tracker list.

These need runs from separate sessions compared with each other. `scripts/browser-check.mjs` does this outside the app (section 4). Inside the app, the Defence Lab (section 6) and Browser Comparison (section 7) do this with saved runs.

### OS and hardware hints
Standard browser properties are read as reported. Fonts are inferred: a candidate counts as installed when sample text measures differently from at least one of three generic fallback fonts. 79 candidates are tested.

## 3. Cookieless re-identification

This is an opt-in check. Only signals that should not change between visits of the same browser on the same device are used:

- **Included:** canvas pixels; WebGL vendor/renderer strings, limits and extensions, and drawing; the audio result; CPU cores, memory class, touch points, and platform; detectable fonts; and stable Client Hints (platform, architecture, bitness, model).
- **Excluded:** media preferences, window and available-screen size, device pixel ratio, screen resolution, timezone and languages, the User-Agent and browser version lists, IP addresses, and anything randomized on every read.
- **Kept with a note:** outputs modified consistently within a session. The check then directly shows whether that modification survives a new session.

A recognition result is evidence about **this server only**. Hashing is not anonymisation.

## 4. Cross-browser validation

`scripts/browser-check.mjs` runs the app’s own probe modules in locally installed Chromium-family browsers and in Firefox. Each run uses a fresh temporary profile, and repeated launches act as separate sessions. Results are stored in `docs/observations/`, which also contains a written summary. The first recorded run (2026-12-24, headless, Linux) found:

- **Brave:** canvas and audio noise was stable within a session but different between sessions.
- **Firefox with `privacy.resistFingerprinting`:** canvas and WebGL were randomized on every read.
- **Firefox (default):** a per-session `deBG` metadata chunk in canvas PNG output, with unchanged pixels.

## 5. Scoring

The lab answers four separate questions, and never merges them into one weighted number.

| Measure | Question | How it is calculated | Label |
|---|---|---|---|
| 1. Complexity | How much does the browser expose? | Count of signals that are exposed, modified, randomized, or restricted | Browser-measured |
| 2. Stability | Will the values be the same next time? | Randomization verdicts for canvas, WebGL and audio; plus, when available, the signals that matched or changed against a stored check | Inferred (plus server-observed) |
| 3. Estimated population uniqueness | How rare are values like these? | Entropy range from published population averages (below) | Inferred |
| 4. Re-identification evidence | Was this browser actually recognised? | Result of the opt-in experiment against the lab’s server | Server-observed |

### 5.1 Signal status
Every experiment reports every signal it attempts. Each signal has exactly one status:

- **exposed** — a real value.
- **modified** — read, but altered by the browser consistently within the session.
- **randomized** — different on every read.
- **restricted** — unavailable, blocked, denied or failed.

A signal that was not attempted is not counted. For example, the WebRTC public address is left out when the STUN request is switched off, because nothing was measured.

### 5.2 Published values (priors)
Only values verified against the source text are used. The source is Eckersley (2010), Table 2, “Mean surprisal for each variable in isolation”, from 470,161 browsers.

| Lab signal | Study variable | Bits | Use |
|---|---|---|---|
| User-Agent | user agent | 10.0 | same measurement → both estimates |
| Screen size and colour depth | video | 4.83 | same measurement → both estimates |
| Timezone | timezone | 3.04 | same measurement → both estimates. The study recorded the UTC offset; the lab’s named timezone is at least as specific. |
| Detectable fonts | fonts | 13.9 | related measurement → upper estimate only. The study read the complete font list; the lab tests 79 candidates. |
| Languages | http accept | 6.09 | related measurement → upper estimate only. The study used all Accept headers. |

Canvas, WebGL, audio, hardware, Client Hints, media preferences, header order and WebRTC have **no verified published value** here. They are listed as “not quantified” and contribute nothing to the bits.

The AmIUnique (2016) and “Hiding in the Crowd” (2018) papers do report values for some of these. Their hosting sites blocked automated access, so those values were not verified and are not used. To add them, place the PDFs in the repository so the tables can be transcribed and cited.

### 5.3 Correlation
Signals are not independent: the operating system predicts both the User-Agent and the installed fonts.

- **Correlation groups** collect signals with the same underlying cause: browser and OS, graphics hardware, display, location and language, device hardware, audio stack, preferences, network, timing. The grouping is a modelling choice and is shown in the signal table.
- **Conservative (lower) estimate:** only same-measurement values; within each group, only the largest counts. Groups are assumed independent of each other.
- **Upper estimate:** every available value, same and related, added as if all were independent.

The true figure is expected to lie between the two, for the quantified signals. Signals that are not quantified would raise both figures.

**Sample-size ceiling.** Entropy measured from a sample of N browsers cannot exceed log₂ N. For the source study that is log₂ 470,161 ≈ 18.8 bits. The study’s combined fingerprint measured at least 18.1 bits, close to that ceiling. The per-variable values (55.7 bits added naively) far exceed it, which shows how much correlation and sample size matter.

### 5.4 Identity exposure
Identity exposure = estimated bits ÷ log₂(8.1 billion) ≈ 32.9 bits, shown as a percentage range from the conservative and upper estimates, capped at 100%. The level word comes from the conservative figure, in quarters of the scale: Low (below 25%), Moderate (25–50%), High (50–75%), Very high (75% and above).

It describes how much identifying information values like these carry **on average**. It is not a measurement of how rare this particular browser is, and it does not include stored identifiers or leaks such as WebRTC (those are reported as findings).

“About 1 in N” is 2^bits, capped at the world population. It is the average size of the group of browsers that share values like these.

### 5.5 Re-identification experiment
This is opt-in: the visitor ticks a consent box and presses a button for every check, and can delete their stored hashes at any time.

The server compares the submitted component hashes with stored fingerprints:

- **Recognised:** the exact combined fingerprint was stored earlier.
- **Partial match:** the exact fingerprint is new, but the closest stored fingerprint shares at least one component. The server reports which components matched and which differed. This is the step a tracker takes when a fingerprint changes slightly.
- **Not recognised:** no stored fingerprint shares any component.

A partial match may be another visitor with similar hardware, and the server cannot tell the difference. A shared value links visits only if few others share it.

## 6. Defence Lab (before-and-after comparison)

A **run** is a snapshot of the current results, saved only when the user presses Save, and kept in the browser (`lib/runs.js`). Comparing two runs (`lib/defence.js`) answers three questions separately:

1. **Exposure.** Each signal is classified from its status and a SHA-256 digest of its value in both runs: *now blocked*, *now randomized*, *now altered* (session-stable modification), *value changed* (still readable, different value), *readable again* (protected before, readable after), *unchanged*, or *not compared* (measured in one run only). The entropy range of section 5 is recomputed for both runs with the current method, never read from the file.
2. **Linkability.** The stable-signal fingerprint of section 3 is compared part by part, the way the lab’s server compares fingerprints: *linked* (identical), *partly linkable* (some parts identical), or *not linked*. This is evidence about these signals only; IP addresses and other signals might still link the runs.
3. **Detectability.** Signals that became blocked, randomized or altered are listed, because a page can see them (this lab does). The lab does not say whether a protection makes a browser rarer: that depends on how many people use the same protection, and there is no population data for that.

**Control run.** A second run with nothing changed. A signal or finding that differs between *before* and *control* changes on its own, so a difference after the protection is marked and not credited to it. Without a control run, the comparison says that it cannot separate the two.

**Caveats shown with every comparison** (when they apply): the runs look like different browsers; the device pixel ratio differs (canvas and WebGL depend on display scaling); some experiments ran in only one run; the “before” run is newer than the “after” run.

The protection guides (`content/defences.js`) say how to switch a protection on and what its maker says it is designed to do. They do not predict results.

## 7. Browser Comparison

Runs from two browsers are compared symmetrically (`lib/browsers.js`); there is no “before” and “after”. Since Milestone 5 every run also records its **environment**: the browser’s own User-Agent, its User-Agent Client Hints brands, whether `navigator.brave.isBrave()` says it is Brave (Brave sends the same User-Agent as Chrome), and whether it reports automation (`navigator.webdriver`). The user can add a **device name**. Signals also keep **why** they were unavailable (not implemented, blocked, denied, timed out, failed), so an API a browser does not implement is not counted as a protection.

Four questions are kept apart:

1. **Exposure:** for each browser, how many signals are readable, altered, randomized, blocked, not implemented or failed, and the entropy range. Fewer readable signals is not reported as “more private”.
2. **Linkability:** the stable-signal fingerprint, part by part. Its meaning depends on the device names: same device → identical parts could connect the two browsers; different devices → identical parts are shared common values; no names → the lab says it cannot tell.
3. **Detectability:** the protections each browser shows to a page (measured randomization, alteration or blocking).
4. **Consistency:** each difference gets one likely cause:
   - *Measured protection:* randomized, altered or blocked, detected directly. This takes precedence; a protection that also changes between sessions (Brave) is marked as varying too.
   - *Browser engine:* the API is not implemented in one browser.
   - *Engine, version or protection:* rendering, fonts, headers, timers, User-Agent and Client Hints, which differ between engines and versions even without protection.
   - *Environment or reported value:* screen, pixel ratio, timezone, languages, hardware and media values, which depend on the device or may be standardised by a protection.
   - *Varies within one browser:* it also differed between repeat runs of the same browser.
   - *Measurement failed* and *Not measured.*

**Fair-comparison checks,** shown first: engine, browser, major version, operating system, device name, GPU name (only when both report a real name), CPU cores and screen size (only when both are readable), pixel ratio, experiments run, measurement-method version and automation. A different measurement-method version is shown as a prominent warning. A repeat run that looks like a different browser is flagged.

The summary never ranks browsers, and ends by saying that two runs do not show that either browser is more private in general.

**File compatibility:** run files are format version 2. Version 1 files (Milestone 4) are still read; their browser and OS are inferred from the saved User-Agent and labelled as such, and their unavailability reasons are shown as “not recorded”.

## 8. Research Reports

A report (`lib/report.js`) is built only from saved runs: a single run, a Defence Lab test (before, after, optional control) or a browser comparison (A, B, optional repeats). One report object feeds both outputs, so the PDF and the JSON always contain the same results. Comparisons inside a report are computed with the same code as the Defence Lab and Browser Comparison pages; scores are recomputed from stored signals.

Each report contains: the date and measurement-method version; each run’s browser, version, engine, OS, automation status and how the browser was identified; the experiments run and not run; exposure counts, the entropy range and identity exposure; every signal with its status, unavailability reason and source; the findings; the comparison (when there is one); general and run-specific limitations; and plain-language definitions.

**Never in a report:** value digests, stable-signal fingerprint hashes, IP addresses or the HSTS identifier. **With “leave out identifying values” (on by default):** no signal values, no User-Agent string, no device names, no run notes; fairness checks on device, GPU, CPU cores and screen show only “same” or “different”.

**PDF** uses the browser’s own print-to-PDF with a print stylesheet that prints only the report, in light colours. No PDF library or external script is used.

## 9. Known limitations

- **Entropy and exposure figures:** they rely on 2010 averages from a desktop-only population, for five signal types. They are averages for the signal types, not measurements of this browser’s rarity.
- **Re-identification on one server:** a lab instance holds few fingerprints, so a recognition here is much easier than in a large tracker database, where many browsers can share the same values.
- **Untested environments:** headful browsers, Safari, Chrome, plain Chromium, Edge, Tor Browser, mobile devices and second versions of any browser have not been tested with the validation script.
- **Timing:** results depend strongly on the network path. Localhost results are noisy.
- **Canvas and display scaling:** in Firefox, the canvas pixels change with the device pixel ratio (page zoom, monitor scaling), while staying stable at a fixed ratio. A canvas change between two checks is therefore not proof of privacy noise.
- **Server state:** stored in memory on one server instance, and lost on restart.
- **Browser identification:** it relies on the browser’s self-report. Protections can change the User-Agent. Firefox with and without resistFingerprinting report the same browser and version, so the lab cannot tell such runs apart by environment; it says so. Some embedded Chromium browsers report only the Chromium brand and are shown as “Chromium”.
- **Browser Comparison:** a handful of runs per browser on one machine; no browser-wide conclusions can be drawn. Headless browsers may use software rendering (headless Brave reported a SwiftShader GPU), which is an environment difference, not a browser property.
- **Reports:** a report is only as good as the runs in it; it inherits every limitation above and lists the ones that apply. PDF layout depends on the browser’s print engine and paper size.
- **Defence Lab:** a comparison of two runs is one observation, not a measured effect size. Timing results and some rendering outputs vary between runs; use a control run. The “value changed” outcome cannot say whether the new value is more or less common than the old one.

## References

- Eckersley, P. (2010). *How Unique Is Your Web Browser?* PETS.
- Laperdrix, P., Rudametkin, W., Baudry, B. (2016). *Beauty and the Beast: Diverting modern web browsers to build unique browser fingerprints.* IEEE S&P.
- Gómez-Boix, A., Laperdrix, P., Baudry, B. (2018). *Hiding in the Crowd.* The Web Conference.
- Wilson, E. B. (1927). *Probable inference, the law of succession, and statistical inference.* JASA.
- RFC 6797 (HSTS), RFC 7871 (EDNS Client Subnet), RFC 8839 (ICE candidates in SDP).
