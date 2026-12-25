/**
 * Plain-English introductions shown BEFORE an experiment runs: what the
 * technique is, what we measure, and exactly what leaves the browser.
 * Keep this file free of jargon; define any term the first time it appears.
 */

export const EXPERIMENTS = {
  hsts: {
    short: 'HSTS supercookie',
    number: 1,
    title: 'HSTS Supercookie',
    summary: 'Can a website store an identifier in a browser security feature that survives clearing cookies?',
    intro: [
      'HSTS (HTTP Strict Transport Security) is a security feature. A website can tell your browser: "from now on, only ever connect to me over HTTPS". The browser remembers that instruction for each website name, often for a year.',
      'That memory can be misused. A tracker controls 25 website names. By giving the HSTS instruction to some names and not others, it writes a 24-bit number into your browser — one yes/no answer per name, plus one marker name. Later it asks for each name over plain HTTP and watches which requests the browser quietly upgrades to HTTPS. That reveals the number again, even after cookies are cleared.',
      'Modern browsers have defences against this (see the breakdown below), so the technique does not work everywhere. This experiment shows whether it works in your browser.',
    ],
    modes: [
      'Simulation (default on your own computer): the real server endpoints run, but the browser’s HSTS memory is modelled in JavaScript, because real HSTS needs real website names with HTTPS certificates. Results are labelled “simulated”.',
      'Live: real website names on a domain you control, and your browser’s real HSTS memory. Requires deployment (see README). Results are labelled “live browser observation”.',
    ],
    measures: ['Whether an identifier written into HSTS state can be read back', 'Whether it survives clearing the lab’s cookie', 'Whether the server independently decodes the same identifier'],
    leaves: ['About 25 small image requests per write or read, to this lab’s server only', 'Nothing is sent to any third party'],
    steps: ['Write new ID', 'Clear cookies', 'Run experiment to read the ID back'],
  },
  timing: {
    short: 'Timing and cache',
    number: 2,
    title: 'Timing and Cache Probing',
    summary: 'Can loading times reveal which resources your browser has seen before?',
    intro: [
      'Browsers keep a cache: copies of files they have already downloaded. Loading a file from the cache is much faster than downloading it again. If a page can measure that difference, it can guess whether you loaded the same file earlier — for example, a logo from a site you visited. This is called history sniffing.',
      'Precise measurement needs a precise clock. Browsers deliberately make their clock (performance.now()) less precise and add small random variations, called jitter, to blunt this.',
      'The experiment first measures your browser’s clock precision, then times uncached and cached downloads, and finally runs a blind test: it secretly loads half of ten files and then tries to guess which ones from timing alone.',
    ],
    measures: ['Clock precision and jitter', 'Uncached vs. cached download times', 'Accuracy of a blind cache-guessing test', 'Whether the transferSize value reveals cache hits directly'],
    leaves: ['About 36 downloads of random test files from this lab’s server', 'Nothing is sent to any third party'],
    limitations: 'The blind test uses only 10 samples, so its accuracy figure has a wide margin of error. Results on localhost are noisier than on a real network.',
  },
  network: {
    short: 'WebRTC, DNS, headers',
    number: 3,
    title: 'WebRTC, DNS and HTTP Headers',
    summary: 'What does your network connection reveal, and do the browser and the network tell the same story?',
    intro: [
      'WebRTC is the browser technology behind video calls. To connect two people directly, the browser lists its network addresses. Some of these can reveal your real IP address even when you use a VPN or proxy, because WebRTC traffic can take a different route.',
      'A STUN server is a public helper that tells your browser what IP address the internet sees. Using one shows your public address. It is an external request, so it is off unless you turn it on below.',
      'Every request your browser sends also carries headers: your language, browser name and version, and Client Hints (extra details Chromium-based browsers send). The lab’s server compares these with what JavaScript reports. Mismatches — for example, a user-agent changed by an extension in one place but not the other — make a browser more recognisable, not less.',
    ],
    measures: ['Network addresses offered by WebRTC (local, public, or hidden behind random “.local” names)', 'Headers and Client Hints as seen by the server', 'Contradictions between server-observed and browser-reported information', 'Optional: which DNS resolver looks up names for you'],
    leaves: [
      'To this lab’s server: your user-agent, languages, timezone, platform and any IP addresses WebRTC found, for comparison. The server analyses them and does not store them.',
      'Only if enabled below: one STUN request to the server you choose.',
      'Only if the operator configured the DNS experiment: one DNS lookup of a random name under the lab’s domain.',
    ],
  },
  rendering: {
    short: 'Canvas, WebGL, audio',
    number: 4,
    title: 'Canvas, WebGL and Audio',
    summary: 'Does your device draw pictures and process sound in a recognisably unique way?',
    intro: [
      'Websites can ask the browser to draw text and shapes (Canvas), render 3D graphics (WebGL), or process a sound signal without playing it (Web Audio). The result depends on your graphics hardware, drivers, installed fonts, operating system and browser version.',
      'The lab draws the same picture and processes the same sound twice, then turns each output into a short fingerprint using SHA-256, a one-way hash. Identical outputs mean a stable fingerprint. Different outputs mean your browser adds random noise — a defence, but one that can itself be detected.',
    ],
    measures: ['A canvas drawing and an emoji drawing', 'Graphics card name, capabilities and a WebGL drawing', 'An offline audio-processing result', 'Whether each output is stable or randomised between two runs'],
    leaves: ['Nothing. All of this is computed inside your browser.'],
  },
  hardware: {
    short: 'OS and hardware',
    number: 5,
    title: 'Operating System and Hardware Hints',
    summary: 'What can a page learn about your device from properties the browser exposes?',
    intro: [
      'Browsers expose many small facts to every page: screen size, number of processor cores, approximate memory, touch support, languages, timezone, accessibility preferences and more. Each one is shared by many people, but combined they narrow you down quickly.',
      'Installed fonts are detected indirectly: the lab measures the width of sample text in each candidate font and compares it with a fallback font. Chromium-based browsers also offer detailed “high-entropy” Client Hints such as your exact operating system version and device model.',
      'These values are what the browser reports. They can be rounded, capped or deliberately changed by privacy features, so they do not always match your real hardware.',
    ],
    measures: ['Screen and window geometry', 'Reported CPU cores, memory and touch points', 'Detectable fonts', 'Media preferences, media device counts and storage quota', 'User-Agent Client Hints where supported'],
    leaves: ['Nothing. All of this is computed inside your browser.'],
  },
}

export const EXPERIMENT_IDS = ['hsts', 'timing', 'network', 'rendering', 'hardware']
