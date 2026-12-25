/**
 * Published population values and correlation groups for the entropy estimate.
 *
 * ONLY values verified against the source text are listed. Every entry cites
 * where the number comes from. Signals without a verified value are reported as
 * "not quantified" rather than given an invented number.
 *
 * Source: Eckersley, P. (2010). How Unique Is Your Web Browser? PETS 2010.
 *   Table 2, "Mean surprisal for each variable in isolation", computed from
 *   470,161 fingerprint instances collected by the Panopticlick site.
 *   Verified from the paper's text (coveryourtracks.eff.org/static/browser-uniqueness.pdf).
 *
 * match:
 *   'same'    — the lab measures the same thing the study measured. Used in the
 *               conservative estimate.
 *   'related' — related but not identical measurement; used only in the upper
 *               estimate, with the difference explained.
 */
export const PRIORS = {
  userAgent: {
    bits: 10.0,
    match: 'same',
    source: 'Eckersley 2010, Table 2: “user agent”',
  },
  screen: {
    bits: 4.83,
    match: 'same',
    source: 'Eckersley 2010, Table 2: “video” (screen size and colour depth)',
  },
  timezone: {
    bits: 3.04,
    match: 'same',
    source: 'Eckersley 2010, Table 2: “timezone”',
    note: 'The study recorded the UTC offset; the lab records the named timezone, which is at least as specific.',
  },
  fonts: {
    bits: 13.9,
    match: 'related',
    source: 'Eckersley 2010, Table 2: “fonts”',
    note: 'The study read the complete system font list through Flash or Java. The lab tests 79 candidate fonts, so it can detect fewer.',
  },
  languages: {
    bits: 6.09,
    match: 'related',
    source: 'Eckersley 2010, Table 2: “http accept”',
    note: 'The study used the full HTTP Accept headers, which include Accept-Language. The lab uses the browser’s language list only.',
  },
}

/** Sample-size ceiling of the source study: entropy cannot be measured beyond log2(sample). */
export const PRIOR_SAMPLE_SIZE = 470161

/**
 * Correlation groups. Signals in one group are largely explained by the same
 * underlying cause, so within a group only the largest value is counted in the
 * conservative estimate. This grouping is a modelling choice, explained in the
 * methodology; it is not a measured correlation.
 */
export const GROUPS = {
  platform: { label: 'Browser and operating system', reason: 'All reflect the browser build and operating system.' },
  graphics: { label: 'Graphics hardware', reason: 'All are produced by the same GPU, driver and rendering engine.' },
  display: { label: 'Display', reason: 'All describe the same screen and its scaling.' },
  locale: { label: 'Location and language', reason: 'Both follow the user’s region and settings.' },
  hardware: { label: 'Device hardware', reason: 'All describe the same physical device.' },
  audio: { label: 'Audio stack', reason: 'Produced by the audio engine and CPU.' },
  preferences: { label: 'Preferences', reason: 'User and system settings.' },
  network: { label: 'Network', reason: 'Properties of the connection, not the browser.' },
  timing: { label: 'Timing', reason: 'The browser’s timer policy.' },
  stateful: { label: 'Stored identifiers', reason: 'Identifiers deliberately written into the browser.' },
}

export const SIGNAL_GROUP = {
  userAgent: 'platform',
  platform: 'platform',
  clientHints: 'platform',
  headerOrder: 'platform',
  fonts: 'platform',
  canvas: 'graphics',
  canvasEmoji: 'graphics',
  webglVendor: 'graphics',
  webglParams: 'graphics',
  webglImage: 'graphics',
  screen: 'display',
  devicePixelRatio: 'display',
  timezone: 'locale',
  languages: 'locale',
  hardwareConcurrency: 'hardware',
  deviceMemory: 'hardware',
  touch: 'hardware',
  mediaDevices: 'hardware',
  audio: 'audio',
  mediaFeatures: 'preferences',
  webrtcLocal: 'network',
  webrtcPublic: 'network',
  timerResolution: 'timing',
  hstsId: 'stateful',
}
