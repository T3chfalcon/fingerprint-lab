# Firefox’s canvas protection changes the file, not the pixels

*Fingerprint Lab research note · 25 December 2026 · Firefox 156.0 on Linux*

## Summary

Turning on Firefox’s fingerprinting protection (`privacy.fingerprintingProtection`) changed nothing that the lab measures: canvas pixels, the WebGL drawing and audio were identical to default Firefox across six sessions and two sites. Reading Firefox’s source code explains why.

- Firefox 156 protects canvas with an **“efficient” randomization** that is on for **every user by default**, and also in private windows and Strict tracking protection.
- It **does not change any pixels.** When a canvas is exported as a PNG (`toDataURL`, `toBlob`), Firefox adds a 16-byte data chunk named `deBG` whose content depends on a per-session key. The exported file, and therefore any hash of it, changes every session.
- **`getImageData()` returns the true pixels**, and so does decoding the PNG or ignoring the chunk. The WebGL drawing is not randomized either. A script that fingerprints pixels instead of the exported text gets a stable value.
- Mozilla knows: [Bug 2013976](https://bugzilla.mozilla.org/show_bug.cgi?id=2013976) reports it, and Mozilla’s fingerprinting lead describes the approach as a deliberate trade-off to avoid visible image glitches on websites while still stopping most fingerprinting scripts.
- Firefox’s strongest mode, `privacy.resistFingerprinting`, does randomize canvas and WebGL pixels on every read.

## Background

Firefox has three levels of fingerprinting protection:

| Level | Preference | On by default |
|---|---|---|
| Baseline | `privacy.baselineFingerprintingProtection` | **yes, for everyone** |
| Fingerprinting Protection (FPP) | `privacy.fingerprintingProtection`, `…pbmode` | in private windows (and Strict tracking protection) |
| Resist Fingerprinting (RFP) | `privacy.resistFingerprinting` | no (used by Tor Browser) |

Source: `modules/libpref/init/StaticPrefList.yaml` at tag `FIREFOX_156_0_RELEASE` in [mozilla-firefox/firefox](https://github.com/mozilla-firefox/firefox).

## Method

- **Lab probes:** the lab’s canvas probe records two hashes of the same drawing: the decoded pixels from `getImageData()`, and the PNG produced by `toDataURL()`. It also runs a repeat test and a known-answer test to detect randomization. Two sessions per configuration, each with a new temporary profile.
  `node scripts/browser-check.mjs --only firefox --runs 2`
- **Cross-site, cross-session:** three visible sessions per configuration, each loading the lab from two different sites (`localhost` and `127.0.0.1`).
  `node scripts/browser-check.mjs --crosssite yes --headful yes --runs 3`
- **Source code:** Firefox 156’s fingerprinting-protection target lists, canvas extraction code, PNG encoder and Web Audio code, at tag `FIREFOX_156_0_RELEASE`.
- **Bug tracker:** Mozilla Bugzilla’s public interface, for the bugs that introduced and discuss the behaviour.

## Results

### Pixels versus file (two sessions per configuration)

| Configuration | Canvas pixels (`getImageData`) | Canvas PNG (`toDataURL`) | WebGL drawing (`readPixels`) | Audio |
|---|---|---|---|---|
| Default (baseline protection) | identical | **different every session** | identical | identical |
| fingerprintingProtection on | identical | **different every session** | identical | identical |
| resistFingerprinting on | randomized on every read | randomized | randomized on every read | identical |

The known-answer test found the pixels unmodified under baseline and FPP. Data: [`firefox-canvas-paths-2026-12-25.json`](../observations/firefox-canvas-paths-2026-12-25.json).

Across two sites and three visible sessions, default Firefox and Firefox with fingerprintingProtection produced the same stable fingerprint everywhere; resistFingerprinting produced a fingerprint that was also the same everywhere, by its design of making all its users look alike. Data: [`cross-site-linkability-visible-2026-12-25.json`](../observations/cross-site-linkability-visible-2026-12-25.json).

### What the source code shows

1. **Which protections are on** (`toolkit/components/resistfingerprinting/`):
   - `RFPTargetsDefaultBaseline.inc` (everyone): `EfficientCanvasRandomization`, `ScreenAvailToResolution`, `MaxTouchPointsCollapse`.
   - `RFPTargetsDefault.inc` (FPP): `CanvasRandomization`, `EfficientCanvasRandomization`, `FontVisibilityLangPack`, `JSMathFdlibm`, `ScreenAvailToResolution`, `NavigatorHWConcurrencyTiered`, `MaxTouchPointsCollapse`, `IMEStyle`.
2. **Efficient mode wins** (`dom/canvas/CanvasUtils.cpp`, `ImageExtractionResult`): if `EfficientCanvasRandomization` is active, the function returns `EfficientRandomize` before it checks `CanvasRandomization`. Under FPP, where both are on, pixel randomization is therefore never selected.
3. **`getImageData` only adds noise in the other mode** (`dom/canvas/CanvasRenderingContext2D.cpp`): `nsRFPService::RandomizePixels` runs only for `ImageExtraction::Randomize`. `EfficientRandomize` is not handled there, so the true pixels are returned.
4. **The PNG gets a `deBG` chunk** (`image/encoders/png/nsPNGEncoder.cpp`, `MaybeAddCustomMetadata`): in efficient mode the encoder appends a 16-byte ancillary chunk named `deBG`, derived from the session randomization key and a hash of the image, after the image data. Pixels are not modified.
5. **Audio under resistFingerprinting** (`dom/media/webaudio/AudioContext.cpp`): RFP standardizes the sample rate and audio timing values; no code alters the rendered samples. The audio result can therefore only be uniform if Firefox computes identical output on every platform (see “Open question”).

### What Mozilla says

- [Bug 1980264](https://bugzilla.mozilla.org/show_bug.cgi?id=1980264), “Canvas randomization is too slow” (fixed October 2025), introduced the approach, placed under its own target “so we can pull the escape cord if we misjudged things”. [Bug 1993304](https://bugzilla.mozilla.org/show_bug.cgi?id=1993304) enabled it.
- [Bug 2013976](https://bugzilla.mozilla.org/show_bug.cgi?id=2013976) (February 2026, reopened) reports that with both targets on, `getImageData` and the WebGL image are not randomized. In the discussion, Mozilla’s fingerprinting lead explains that the efficient approach was adopted to avoid visible image artifacts (Bugs 1876149, 1882761, 1905884) “while retaining protection against most fingerprinters”, and that telemetry is used to watch whether fingerprinting scripts adapt before reintroducing pixel noise.

## Interpretation

- **The protection targets the common case.** Many fingerprinting scripts hash the string returned by `toDataURL()`; for those, Firefox’s change to the PNG is enough to give a different fingerprint every session, at almost no performance or compatibility cost.
- **It does not protect against scripts that read pixels.** Hashing `getImageData()`, decoding the PNG, or stripping ancillary chunks recovers the stable value. That is a known, deliberate gap, and Mozilla monitors whether fingerprinters exploit it.
- **The API path decides the outcome**, exactly as in our Brave note: the same drawing is protected through one API and not through another.
- **This also explains an earlier lab observation.** In Milestone 2 the lab saw Firefox’s PNG output change between sessions while the image looked identical, found a `deBG` chunk, and switched to hashing decoded pixels. That chunk is this protection.

## Open question: audio under resistFingerprinting

The audio result (`35.749972093850374`) was identical in every Firefox configuration on this machine, including resistFingerprinting. Because RFP does not change audio samples, it only protects if Firefox’s audio output is identical on every operating system and CPU. We have not yet tested a second platform. To compare, run this in the console of any web page in Firefox with `privacy.resistFingerprinting = true`, and compare the number with the one above:

```js
(async () => {
  const ctx = new OfflineAudioContext(1, 5000, 44100)
  const osc = ctx.createOscillator(); osc.type = 'triangle'; osc.frequency.setValueAtTime(10000, 0)
  const c = ctx.createDynamicsCompressor()
  c.threshold.setValueAtTime(-50, 0); c.knee.setValueAtTime(40, 0); c.ratio.setValueAtTime(12, 0); c.attack.setValueAtTime(0, 0); c.release.setValueAtTime(0.25, 0)
  osc.connect(c); c.connect(ctx.destination); osc.start(0)
  const b = await ctx.startRendering()
  let sum = 0; for (const v of b.getChannelData(0).slice(4500, 5000)) sum += Math.abs(v)
  console.log(sum)
})()
```

## Limitations

- One machine (Linux, Intel GPU), one Firefox version (156.0). Most canvas results were collected headless; the cross-site test used visible windows.
- The private-window and Strict tracking protection defaults were read from source, not tested in those modes; the lab enabled the same protection with the preference.
- Mozilla can override fingerprinting protections remotely per site; none applied to the local test sites as far as the results show.

## Reproduce

```bash
node scripts/browser-check.mjs --only firefox --runs 2
```

```bash
node scripts/browser-check.mjs --crosssite yes --headful yes --runs 3 --only firefox
```

Compare `canvasPixelHashSame` and `canvasPngHashSame` in the output file. Remove your machine’s timezone before publishing: `node scripts/redact-timezone.mjs <files>`.
