/**
 * Step-by-step guides for protections the lab cannot switch on for you.
 *
 * Rules for this file:
 *  - Describe how to switch a protection on and what it is designed to do,
 *    as its maker documents it. Do not predict results: the comparison shows them.
 *  - Menu wording changes between browser versions; say so instead of guessing.
 *  - `wipesStorage: true` when the change can erase this site's saved runs,
 *    so the guide tells the user to export the "before" run first.
 */

export const DEFENCES = [
  {
    id: 'firefox-rfp',
    name: 'Firefox: resistFingerprinting',
    browsers: 'Firefox',
    designedTo: 'Make Firefox users look alike by reporting standardised values (for example timezone, screen size and timer precision) instead of real ones. It is the protection Tor Browser is built on.',
    steps: [
      'Before: run the experiments in Firefox with default settings and save the run as “Before”.',
      'Open a new tab, go to about:config and accept the warning.',
      'Search for privacy.resistFingerprinting and set it to true.',
      'Reload this page (the setting applies to newly loaded pages), run the same experiments, and save the run as “After”.',
      'Afterwards, set the preference back to false if you do not want to keep it. Some websites behave differently with it on.',
    ],
    experiments: ['rendering', 'hardware', 'timing'],
    wipesStorage: false,
  },
  {
    id: 'firefox-fpp',
    name: 'Firefox: fingerprintingProtection',
    browsers: 'Firefox',
    designedTo: 'A lighter set of fingerprinting protections than resistFingerprinting, intended to break fewer websites.',
    steps: [
      'Before: run the experiments in Firefox with default settings and save the run as “Before”.',
      'Go to about:config, search for privacy.fingerprintingProtection and set it to true.',
      'Reload this page, run the same experiments, and save the run as “After”.',
      'Set the preference back afterwards if you do not want to keep it.',
    ],
    experiments: ['rendering', 'hardware', 'timing'],
    wipesStorage: false,
  },
  {
    id: 'brave-shields',
    name: 'Brave: fingerprint blocking in Shields',
    browsers: 'Brave',
    designedTo: 'Brave’s Shields make small, per-site and per-session changes to values such as canvas and audio output, so they cannot be used to link visits across sites and sessions.',
    steps: [
      'Open Brave Shields for this site (the lion icon in the address bar).',
      'Before: turn fingerprint blocking off for this site. The control’s name and place differ between Brave versions; it is usually under the advanced controls.',
      'Reload this page, run the experiments and save the run as “Before”.',
      'Turn fingerprint blocking back on for this site, reload, run the same experiments and save the run as “After”.',
    ],
    experiments: ['rendering', 'hardware'],
    wipesStorage: false,
  },
  {
    id: 'webrtc',
    name: 'Restrict WebRTC',
    browsers: 'Firefox, Chromium-based browsers',
    designedTo: 'Stop WebRTC from revealing local or public IP addresses, for example when a VPN or proxy is in use.',
    steps: [
      'Turn on the optional STUN request on the WebRTC experiment page if you want to test public-address exposure.',
      'Before: run the WebRTC/headers experiment and save the run as “Before”.',
      'Firefox: in about:config, set media.peerconnection.enabled to false (this switches WebRTC off entirely; video calls in the browser will stop working).',
      'Brave: in Settings → Privacy and security, look for the WebRTC IP handling policy and choose an option that disables non-proxied UDP. Wording varies between versions.',
      'Chrome and Edge have no built-in setting for this; a browser extension is needed.',
      'Reload this page, run the same experiment and save the run as “After”.',
    ],
    experiments: ['network'],
    wipesStorage: false,
  },
  {
    id: 'vpn',
    name: 'VPN or proxy',
    browsers: 'Any',
    designedTo: 'Hide your IP address from websites, and usually move DNS lookups to the VPN provider’s resolver.',
    steps: [
      'Before: with the VPN off, run the WebRTC/headers experiment and save the run as “Before”.',
      'Connect the VPN.',
      'Reload this page, run the same experiment and save the run as “After”.',
      'The comparison shows whether the address seen by the lab’s server and your DNS resolver changed. Addresses are stored only as hashes.',
      'A VPN is not expected to change the browser fingerprint itself; the comparison shows whether it did.',
    ],
    experiments: ['network', 'rendering', 'hardware'],
    wipesStorage: false,
  },
  {
    id: 'private-window',
    name: 'Private window',
    browsers: 'Any',
    designedTo: 'Keep no history, cookies or site data from the private session after the window is closed. It is not designed to change the fingerprint.',
    steps: [
      'Before: in a normal window, run the experiments and save the run as “Before”.',
      'Export the run to a file (Saved runs → Export). A private window cannot see what this site saved in a normal window.',
      'Open this page in a private window, run the same experiments and save the run as “After”.',
      'In the private window, import the exported file, then compare. Export again before closing the private window if you want to keep the “After” run.',
    ],
    experiments: ['rendering', 'hardware', 'network'],
    wipesStorage: true,
  },
  {
    id: 'clear-data',
    name: 'Clear cookies and site data',
    browsers: 'Any',
    designedTo: 'Remove cookies and other storage that websites use to recognise you. Fingerprinting does not need stored data, so this tests whether you are still recognisable without it.',
    steps: [
      'Before: run the experiments and save the run as “Before”.',
      'Export the run to a file. Clearing site data also deletes the runs saved here.',
      'Clear cookies and site data for this site (or for all sites).',
      'Reload this page, import the exported file, run the same experiments and save the run as “After”.',
    ],
    experiments: ['rendering', 'hardware'],
    wipesStorage: true,
  },
  {
    id: 'other',
    name: 'Another protection',
    browsers: 'Any',
    designedTo: 'Any setting, extension or browser you want to test: for example a canvas-blocking extension or a different browser profile.',
    steps: [
      'Before: run the experiments and save the run as “Before”. Describe the setting in the note field.',
      'If the change might clear site data, export the run first.',
      'Make the change, reload this page, run the same experiments and save the run as “After”.',
      'Change one thing at a time; otherwise the comparison cannot tell which change did what.',
    ],
    experiments: ['rendering', 'hardware', 'network', 'timing'],
    wipesStorage: false,
  },
]

export const DEFENCE_BY_ID = Object.fromEntries(DEFENCES.map((d) => [d.id, d]))
