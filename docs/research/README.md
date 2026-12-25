# Research notes

Investigations made with Fingerprint Lab. Each note states its method, data, sources and limitations, and can be reproduced with the scripts in this repository. Data files are in [`../observations/`](../observations/).

| Date | Note | In one sentence |
|---|---|---|
| 2026-12-25 | [Brave Shields: what changes between visits, and what stays the same](2026-12-25-brave-shields-what-changes-and-what-stays.md) | Canvas, audio and memory are randomized per site and session, but the exact GPU string, WebGL limits, fonts and Client Hints stay the same; the GPU-string protection is built but switched off in Brave 1.100 and on in newer code. |
| 2026-12-25 | [Firefox’s canvas protection changes the file, not the pixels](2026-12-25-firefox-canvas-protection-changes-the-file-not-the-pixels.md) | Firefox’s default canvas protection alters only exported PNG files, so `getImageData()` still returns stable pixels: a known, deliberate trade-off. |

Before publishing new data, remove the test machine’s timezone: `node scripts/redact-timezone.mjs <files>`.
