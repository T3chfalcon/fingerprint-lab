// Technical Breakdown & Remediation copy for each module.
// Inline `code` is rendered as monospace by <RichText>.

export const BREAKDOWNS = {
  hsts: {
    leaking: [
      'RFC 6797 makes the browser remember, per hostname, that a site demanded HTTPS. On any later `http://` request to that host it rewrites the URL to `https://` before a single packet leaves the machine (Chromium shows this as `307 Internal Redirect`).',
      'That memory is writable by any site that controls hostnames. A tracker owns `b00…b23.zone`; serving `Strict-Transport-Security: max-age=31536000` from a subset of them stores a 24-bit ID — one bit per hostname — in the HSTS store, not in cookies.',
      'Reading is a timing-free side channel: request `http://bNN.zone/pixel` for every bit. Hosts that arrive over HTTPS were pinned. The server answers with a 1px or 2px image, and `naturalWidth` hands the bit back to the page with no CORS involved.',
    ],
    threat: [
      'The HSTS store is historically managed separately from cookies, so "clear cookies" or blocking third-party cookies left the ID intact. The 2015 Greenhalgh PoC also survived into incognito in several browsers.',
      'Trackers use it as a respawn anchor: when the cookie is gone, read the HSTS ID and silently restore the cookie — linking the "fresh" session to the old profile.',
      'It needs no JavaScript beyond image loads, works in any context that can embed images, and looks like ordinary HTTPS hygiene to network monitoring.',
    ],
    mitigate: [
      'Safari/WebKit (2018): accepts HSTS only for the loaded hostname or its eTLD+1, and ignores HSTS for subresource loads to domains classified as trackers — the multi-subdomain write fails.',
      'Firefox: Network Partitioning (FF 85+) keys the HSTS cache by top-level site, so bits written while embedded on site A are invisible on site B. Private windows start with an empty, in-memory store.',
      'Chromium: clearing "Cookies and other site data" also drops dynamic HSTS entries; mixed-content auto-upgrade converts `http://` image loads on HTTPS pages to HTTPS, which collapses every bit to 1.',
      'Tor Browser / Mullvad Browser: always-private mode plus first-party isolation; state dies with the session.',
      'HTTPS-Only / HTTPS-First modes upgrade every request, so every probe reads 1 and the ID degenerates to a constant.',
    ],
    failures: [
      'Clearing only "cookies" (not "site settings"/"history") does not purge HSTS in every browser or embedded WebView — test it here after a clear.',
      'Long-lived desktop profiles that never clear site data keep the ID for the full max-age (a year here).',
      'Partitioning still lets a first party (the site you are on) persist an ID across its own visits after you clear cookies.',
    ],
  },

  timing: {
    leaking: [
      '`performance.now()` and Resource Timing (`responseStart`, `duration`, `transferSize`) expose how long a subresource took. A cache hit returns in microseconds; a network fetch takes milliseconds — the gap is the side channel.',
      '`transferSize === 0` with a non-zero `decodedBodySize` is an explicit cache-hit oracle whenever the server sends `Timing-Allow-Origin`.',
      'DNS, connection reuse, and TLS session state leak the same way through `domainLookupStart/End` and `connectStart/End`: a 0 ms lookup means the name was resolved recently.',
    ],
    threat: [
      'History sniffing: probe whether a site\'s logo or script is cached to learn which sites you visited or whether you are logged in (an XS-Leak).',
      'Cache as storage: a tracker can encode an ID in which of N URLs are cached, or in ETag revalidation — another cookie-less supercookie.',
      'High-resolution timers are also the measuring stick for Spectre-class microarchitectural attacks, which is why browsers coarsened them in 2018.',
    ],
    mitigate: [
      'HTTP cache partitioning — Chrome 86+, Firefox 85+, Safari long before — keys cached entries by top-level site, so site B cannot probe what site A loaded.',
      'Timer coarsening: Chromium clamps `performance.now()` to 100 µs with jitter (5 µs only when `crossOriginIsolated`); Firefox clamps to the 100 µs–1 ms range; `privacy.resistFingerprinting` (Tor, Mullvad, LibreWolf) coarsens it to tens of milliseconds.',
      'Avoid serving `Timing-Allow-Origin: *` on sensitive resources; set `Cache-Control: no-store` or `private` on per-user responses.',
      'Clearing cache on exit (Tor/Mullvad do this by default) removes any cache-encoded state.',
    ],
    failures: [
      'Clamping without enough jitter is defeated by edge-thresholding, and jitter by averaging repeated trials — the calibration above is exactly that amplification.',
      'Same-site probes are unaffected by partitioning: a site can always test its own cache.',
      'Attackers can build their own clocks (a `SharedArrayBuffer` counter in a Worker, `postMessage` loops, CSS animations) where isolation headers permit.',
      'A coarse timer is itself a fingerprint: a 16 ms or 100 ms step announces RFP, putting you in a small, identifiable bucket outside Tor\'s crowd.',
    ],
  },

  network: {
    leaking: [
      'WebRTC gathers ICE candidates: `host` candidates list local interface addresses, and `srflx` candidates from a STUN server reveal the public IP:port your UDP traffic maps to — even when HTTP goes through a proxy.',
      'Modern Chrome, Edge and Firefox replace host IPs with random `.local` mDNS names unless camera/microphone permission is granted; the srflx public address is still exposed.',
      'Every HTTP request carries `Accept-Language`, `User-Agent`, Client Hints (`Sec-CH-UA-*`), and a header order specific to the browser build. The TLS ClientHello (JA3/JA4) fingerprints the real engine regardless of what the UA claims.',
      'DNS: the recursive resolver that queries the tracker\'s authoritative nameserver reveals its own IP (often your ISP), and with EDNS Client Subnet (RFC 7871) it forwards a truncated copy of your subnet.',
    ],
    threat: [
      'A SOCKS/HTTP proxy or a browser-only VPN extension usually carries TCP only, so STUN over UDP reveals the real ISP address — instantly de-anonymizing the session.',
      'Cross-layer contradictions are how anti-fraud and state-level traffic analysis flag "privacy users": a US exit IP with a Europe/Berlin clock and `de-DE` language pins you to a small population.',
      'A DNS leak hands your ISP (and any authoritative server via ECS) a log of every hostname you resolve, outside the VPN tunnel.',
    ],
    mitigate: [
      'Route the whole OS through the VPN (WireGuard/OpenVPN with kill-switch) so STUN also exits the tunnel: srflx should equal the VPN exit IP.',
      'Chromium: enterprise policy `WebRtcIPHandlingPolicy = disable_non_proxied_udp`; uBlock Origin → Settings → "Prevent WebRTC from leaking local IP addresses".',
      'Firefox/LibreWolf: `media.peerconnection.ice.default_address_only = true`, `media.peerconnection.ice.proxy_only_if_behind_proxy = true`, or `media.peerconnection.enabled = false` to remove WebRTC entirely. Tor Browser ships with WebRTC disabled.',
      'DNS: use the VPN\'s resolver or DoH to a resolver that does not send ECS (Quad9 `9.9.9.9`, Cloudflare `1.1.1.1`); block plain port-53 egress at the firewall.',
      'Keep timezone and language consistent with the exit location — or use Tor/Mullvad Browser, which report `UTC` and `en-US` for everyone.',
    ],
    failures: [
      'Disabling WebRTC is itself detectable (`RTCPeerConnection` missing) and rare outside Tor, adding entropy.',
      'UA-switcher extensions rewrite `navigator.userAgent` but rarely the header, Client Hints, `navigator.userAgentData`, or the TLS fingerprint — the mismatch is far more unique than your real UA.',
      'Spoofing timezone to UTC while sending a non-English `Accept-Language` stands out more than either real value.',
      'JA3/JA4 identify Chrome vs Firefox vs curl from the handshake; no in-page tweak changes it.',
    ],
  },

  rendering: {
    leaking: [
      'Canvas 2D: `toDataURL()`/`getImageData()` return the exact pixels your GPU, driver, OS font rasterizer, sub-pixel anti-aliasing and emoji font produced. Tiny differences give a stable hash.',
      'WebGL: `WEBGL_debug_renderer_info` exposes the GPU model string (`UNMASKED_RENDERER_WEBGL`), plus dozens of limits, precisions and extensions; rendering a shader and hashing `readPixels()` adds hardware-level variance.',
      'AudioContext: an `OfflineAudioContext` renders an oscillator through a `DynamicsCompressor` without making a sound. Floating-point differences in the DSP path (CPU, SIMD, browser build) produce a stable sum.',
    ],
    threat: [
      'These values do not change when you clear cookies, open a private window, or switch VPN servers — they are properties of the machine.',
      'Commercial fingerprinting and anti-fraud SDKs combine them into a visitor ID that re-identifies you across sites and sessions, and joins "anonymous" browsing to logged-in identities.',
      'GPU strings alone narrow you to a hardware model; together with fonts and screen geometry they often single out one device.',
    ],
    mitigate: [
      'Tor Browser / Mullvad Browser (RFP): canvas reads return placeholder data or prompt, WebGL reports generic vendor/renderer strings, audio and timing are normalized — everyone looks the same.',
      'Brave "farbling": per-site, per-session noise on canvas, WebGL and audio outputs, so the hash changes between sites and sessions.',
      'Firefox: Fingerprinting Protection (default in private windows; opt-in via ETP Strict) randomizes canvas readback; ETP also blocks known fingerprinting scripts by list.',
      'Safari 17+: Advanced Fingerprinting Protection adds noise to canvas/audio in private browsing and for known trackers.',
      'LibreWolf: `privacy.resistFingerprinting = true` by default; CanvasBlocker extension for stock Firefox.',
    ],
    failures: [
      'Randomization is detectable: render the same scene twice (as this lab does) — differing hashes reveal a noise defense, which is a rare trait outside Brave/Safari private mode.',
      'Noise on canvas alone does nothing if WebGL renderer, audio and fonts remain stable — the remaining signals still link sessions.',
      'Blocking canvas entirely returns a uniform blank image: everyone with that blocker shares a hash, but the blocker population is tiny.',
      'Extensions that override prototypes leave traces (`toDataURL.toString()` no longer returns `[native code]`).',
      'RFP works because many people share it. A customized LibreWolf with unusual prefs, window size and fonts is unique again.',
    ],
  },

  hardware: {
    leaking: [
      'Screen geometry (`width/height`, `availWidth/availHeight` → taskbar/dock size), `devicePixelRatio` (also reveals zoom level), `colorDepth`.',
      '`hardwareConcurrency` (logical cores), `deviceMemory` (RAM bucket), `maxTouchPoints`, `platform`, storage quota (`navigator.storage.estimate()` correlates with disk size).',
      'Installed fonts, detected by measuring text in each candidate font against generic fallbacks — reveals OS, language packs and installed software (Office, Adobe, dev tools).',
      'User-Agent Client Hints: `navigator.userAgentData.getHighEntropyValues()` returns OS version, CPU architecture, bitness, device model and full browser version lists to any script.',
      'Media features (`prefers-color-scheme`, `prefers-reduced-motion`, `color-gamut`, `forced-colors`) and media-device counts from `enumerateDevices()`.',
    ],
    threat: [
      'Individually low-entropy, these values combine multiplicatively; together with fonts they routinely exceed the ~33 bits needed to single out one person on Earth.',
      'Accessibility settings (forced colors, reduced motion) are both rare and sensitive — they can disclose disability-related needs.',
      'Device model and OS version from Client Hints let trackers target known-vulnerable builds.',
    ],
    mitigate: [
      'Tor/Mullvad Browser: letterboxing rounds the viewport to 200×100 px steps, a fixed `hardwareConcurrency`, a bundled font allowlist, and frozen UA/timezone/locale.',
      'Firefox: `layout.css.font-visibility.*` restricts fonts to system-bundled ones; RFP fixes many navigator values.',
      'Safari restricts web-visible fonts to system-bundled ones and freezes much of the UA string; Brave randomizes `hardwareConcurrency` and restricts fonts.',
      'Keep the browser window at its default or maximized size, at 100% zoom; avoid exotic font installs in your privacy browser profile.',
    ],
    failures: [
      'Letterboxing without RFP (or vice versa) creates a rare combination.',
      'Spoofing extensions that claim Windows while fonts and WebGL say Linux produce an impossible device — more unique than the truth.',
      'Disabling JavaScript removes nearly all of this, but no-JS users are rare and still leak headers, CSS media queries and font loading via CSS.',
    ],
  },
}
