import { BulletList, PageHeader } from '../components/ui'
import { WORLD_POPULATION_BITS } from '../lib/entropy'
import { GROUPS, PRIORS, PRIOR_SAMPLE_SIZE, SIGNAL_GROUP } from '../lib/priors'

const MEASURES = [
  ['1. Complexity', 'How much does the browser expose?', 'Counts of signals that are exposed, modified, randomized or restricted.'],
  ['2. Stability', 'Will the values be the same next time?', 'Randomization verdicts for canvas, WebGL and audio, plus — when you run the re-identification experiment — which signals matched or changed against your stored check.'],
  ['3. Estimated population uniqueness', 'How rare are values like these?', 'A range of bits from published population averages, with correlation groups (below).'],
  ['4. Re-identification evidence', 'Was this browser actually recognised?', 'The result of the opt-in experiment against the lab’s server: recognised, partial match, or not recognised.'],
]

function ScoringSection() {
  return (
    <section className="max-w-3xl space-y-5">
      <h2 className="text-base font-semibold text-fg">How the scores are calculated</h2>
      <p className="text-sm text-fg-2">Four separate questions. They are reported side by side and never added into one number.</p>
      <table className="w-full text-left text-sm">
        <tbody>
          {MEASURES.map(([name, q, how]) => (
            <tr key={name} className="border-b border-line align-top">
              <td className="w-56 py-2 pr-4 font-medium text-fg">
                {name}
                <span className="block text-xs font-normal text-muted">{q}</span>
              </td>
              <td className="py-2 text-fg-2">{how}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div>
        <h3 className="text-sm font-semibold text-fg">Published values used</h3>
        <p className="mt-1 text-sm text-fg-2">
          Only values checked against the source text are used: Eckersley (2010), Table 2, from {PRIOR_SAMPLE_SIZE.toLocaleString()} browsers. Signals without a verified value are shown as “not quantified”, never given an invented number.
        </p>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[32rem] text-left text-sm">
            <thead className="text-muted">
              <tr className="border-b border-line">
                <th className="py-1.5 pr-3 font-medium">Lab signal</th>
                <th className="py-1.5 pr-3 font-medium">Bits</th>
                <th className="py-1.5 pr-3 font-medium">Used in</th>
                <th className="py-1.5 font-medium">Source and caveat</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(PRIORS).map(([id, p]) => (
                <tr key={id} className="border-b border-line align-top">
                  <td className="py-1.5 pr-3 text-fg">{id}</td>
                  <td className="py-1.5 pr-3 font-mono">{p.bits}</td>
                  <td className="py-1.5 pr-3 text-fg-2">{p.match === 'same' ? 'both estimates' : 'upper estimate only'}</td>
                  <td className="py-1.5 text-xs text-fg-2">
                    {p.source}
                    {p.note && <span className="block text-muted">{p.note}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold text-fg">Correlation</h3>
        <BulletList
          className="mt-1"
          items={[
            'Signals with the same underlying cause are put in one correlation group. This grouping is a modelling choice, not a measured correlation.',
            'Lower estimate: only values that measure the same thing as the study, and only the largest value in each group. Groups are assumed independent.',
            'Upper estimate: every available value, including related measurements, added as if independent.',
            `A sample of N browsers cannot show more than log₂ N bits: for the source study that is about ${Math.log2(PRIOR_SAMPLE_SIZE).toFixed(1)} bits. The study measured at least 18.1 bits for its combined fingerprint, although its single-variable values add up to 55.7 bits — a reminder of how much correlation matters.`,
            `Identity exposure is the estimate divided by ${WORLD_POPULATION_BITS.toFixed(1)} bits (enough to single out one of 8.1 billion people), shown as a range. Levels are quarters of that scale, judged from the lower figure: Low, Moderate, High, Very high.`,
          ]}
        />
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[28rem] text-left text-sm">
            <thead className="text-muted">
              <tr className="border-b border-line">
                <th className="py-1.5 pr-3 font-medium">Group</th>
                <th className="py-1.5 pr-3 font-medium">Signals</th>
                <th className="py-1.5 font-medium">Why grouped</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(GROUPS).map(([key, g]) => (
                <tr key={key} className="border-b border-line align-top">
                  <td className="py-1.5 pr-3 text-fg">{g.label}</td>
                  <td className="py-1.5 pr-3 font-mono text-xs text-fg-2">{Object.entries(SIGNAL_GROUP).filter(([, v]) => v === key).map(([k]) => k).join(', ')}</td>
                  <td className="py-1.5 text-xs text-fg-2">{g.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}

const SOURCES = [
  ['Browser-measured', 'Computed by JavaScript inside your browser (canvas pixels, timer steps, screen size).'],
  ['Server-observed', 'Seen by the lab’s own server when your browser contacted it (headers, IP address, the scheme of an HSTS read).'],
  ['Simulated', 'The real server code runs, but part of the browser’s behaviour is modelled in JavaScript. Used only by the HSTS experiment when live hostnames are not available.'],
  ['Inferred', 'A conclusion calculated from measurements: a randomization verdict, a timing guess, a font detected from text widths, a mismatch between two layers.'],
]

const PER_EXPERIMENT = [
  ['HSTS Supercookie', 'Writes HSTS instructions to 1 marker hostname and 24 bit hostnames, then requests each over plain HTTP. Live mode: the server records whether each request arrived over HTTPS. Simulation: a JavaScript model of RFC 6797 decides the scheme. An ID is decoded only when all 25 hostnames answered; a missing answer is unknown, never 0. The page and the server decode independently and must agree.'],
  ['Timing and Cache Probing', 'Clock precision: smallest step between consecutive performance.now() readings (up to 400 samples or 250 ms). One warm-up request opens the connection first. Calibration: 8 pairs of uncached/cached downloads of a 256 KB file; the threshold is the midpoint of the two medians. Blind test: 20 new files, exactly half loaded beforehand in random order, then classified by latency alone. Accuracy is reported with a 95% Wilson confidence interval and an exact one-sided binomial test against 50% guessing.'],
  ['WebRTC, DNS and Headers', 'ICE candidates are gathered for up to 6 seconds (parsed per RFC 8839) with no STUN server unless you enable one. The server compares its view of the headers with what the browser reports using fixed rules; each finding says whether it is a direct server observation or an inference from comparing layers.'],
  ['Canvas, WebGL and Audio', 'Two tests per output. Repeat test: the identical scene is drawn twice; a difference means per-read randomization. Known-answer test: something with an exactly defined result is drawn (solid opaque rectangles, a cleared WebGL buffer with channel values 0.2/0.4/0.6, a constant 0.25 audio signal and a sample round-trip); any deviation means the browser alters read-backs, even if consistently. The canvas fingerprint hashes decoded pixels, not the PNG file, because PNG output can contain encoder metadata unrelated to the drawing.'],
  ['Hardware Hints', 'Reads standard browser properties. A property the browser does not expose is recorded as “unavailable” with the reason — never as 0 or an empty value. Fonts are inferred by comparing text width against three generic fallback fonts for 79 candidates.'],
]

const CORRELATION = [
  'Included: canvas pixels, WebGL strings, limits and drawing, audio result, CPU cores, memory class, touch points, platform, detectable fonts, and stable Client Hints (platform, architecture, bitness, model).',
  'Excluded, because they change for ordinary reasons: colour scheme and other preferences, window and available-screen size, device pixel ratio (zoom), screen resolution (external monitors), timezone and languages, User-Agent and browser version lists, IP addresses, and any output randomized on every read.',
  'Outputs modified consistently within a session are kept, with a note: the re-identification check itself then shows whether that modification survives into a new session.',
]

const DEFENCE = [
  'A saved run is a snapshot of the current results, stored in this browser only when you press Save. Scores are recomputed from the stored signals with the current method.',
  'Exposure: each signal is classified by comparing its status and a SHA-256 digest of its value: now blocked, now randomized, now altered, value changed, readable again, unchanged, or not compared.',
  'Linkability: the stable-signal fingerprint used by the re-identification check is compared part by part: linked, partly linkable, or not linked.',
  'Detectability: signals that became blocked, randomized or altered are listed, because a page can see them. The lab does not say whether a protection makes you rarer; there is no population data for that.',
  'Control run: a second run with nothing changed. Signals and findings that differ between before and control are marked and not credited to the protection.',
]

const BROWSERS = [
  'Each run records the browser’s self-report: User-Agent, Client Hints brands, navigator.brave (Brave sends the same User-Agent as Chrome) and navigator.webdriver, plus an optional device name. Protections can change these reports.',
  'The comparison is symmetric and keeps four questions apart: exposure, linkability, detectability, and consistency (the likely cause of each difference).',
  'Causes: measured protection (randomized, altered or blocked, detected directly); browser engine (API not implemented); engine, version or protection (rendering, fonts, headers, timers); environment or reported value (screen, timezone, hardware); varies within one browser (from repeat runs); measurement failed; not measured.',
  'Fair-comparison checks are shown first: engine, browser, version, operating system, device, GPU, CPU cores, screen, pixel ratio, experiments, measurement method and automation.',
  'Browsers are never ranked. Two runs cannot show that one browser is more private in general.',
]

const REPORTS = [
  'Reports are built only from saved runs. One report object feeds both the PDF and the JSON, so they always contain the same results.',
  'Each report lists the environment, the experiments run and not run, every signal with its status and reason, the findings, any comparison, the limitations that apply, and definitions of the terms used.',
  'Reports never contain hashes, IP addresses or the HSTS identifier. By default they also leave out signal values, the User-Agent string, device names and notes.',
  'The PDF is made by your browser’s own print-to-PDF; no PDF library or external service is involved.',
]

const LIMITS = [
  'Browser identification relies on the browser’s self-report. Firefox with and without resistFingerprinting report the same browser and version.',
  'The entropy range uses published average values for each signal type. It cannot tell you how rare your particular values are.',
  'Population values exist for only five signal types, from a 2010 desktop population. Canvas, WebGL, audio and most hardware signals are not quantified, so the entropy range likely understates real uniqueness.',
  'A “no modification detected” verdict cannot rule out noise that only touches complex images, noise applied only to known tracker scripts, or noise that changes between sessions. Comparing runs from separate sessions is needed for that: save two runs in the Defence Lab (or use the re-identification check) and compare them.',
  'A Defence Lab comparison is one observation of two runs, not a measured effect. Some results vary between runs on their own; a control run shows which.',
  'The re-identification check proves recognition by this lab’s server only. It says nothing about recognition by other sites.',
  'Timing results depend on the network path. On localhost the gap between cached and uncached loads is small and noisy; small samples give wide confidence intervals.',
]

const REFERENCES = [
  'Eckersley, P. (2010). How Unique Is Your Web Browser? Privacy Enhancing Technologies Symposium.',
  'Laperdrix, P., Rudametkin, W., Baudry, B. (2016). Beauty and the Beast: Diverting modern web browsers to build unique browser fingerprints. IEEE S&P.',
  'Gómez-Boix, A., Laperdrix, P., Baudry, B. (2018). Hiding in the Crowd: an Analysis of the Effectiveness of Browser Fingerprinting at Large Scale. The Web Conference.',
  'Wilson, E. B. (1927). Probable inference, the law of succession, and statistical inference. Journal of the American Statistical Association.',
  'RFC 6797 — HTTP Strict Transport Security. RFC 7871 — Client Subnet in DNS Queries. RFC 8839 — SDP Offer/Answer for ICE.',
]

export function MethodologyPage() {
  return (
    <div className="space-y-10">
      <PageHeader eyebrow="Methodology" title="How the lab measures, and what it cannot claim">
        <p>This page describes the methods currently in the code. A longer version, with recorded browser observations, is in <code>METHODOLOGY.md</code>.</p>
      </PageHeader>

      <section>
        <h2 className="mb-3 text-base font-semibold text-fg">Result labels</h2>
        <p className="mb-3 max-w-3xl text-sm text-fg-2">Every displayed result carries one of these four labels.</p>
        <table className="w-full max-w-3xl text-left text-sm">
          <tbody>
            {SOURCES.map(([k, v]) => (
              <tr key={k} className="border-b border-line align-top">
                <td className="w-48 py-2 pr-4 font-medium text-fg">{k}</td>
                <td className="py-2 text-fg-2">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2 className="mb-3 text-base font-semibold text-fg">Method per experiment</h2>
        <div className="max-w-3xl space-y-4">
          {PER_EXPERIMENT.map(([k, v]) => (
            <div key={k}>
              <h3 className="text-sm font-semibold text-fg">{k}</h3>
              <p className="mt-0.5 text-sm text-fg-2">{v}</p>
            </div>
          ))}
        </div>
      </section>

      <ScoringSection />

      <section>
        <h2 className="mb-3 text-base font-semibold text-fg">Which signals the re-identification check uses</h2>
        <BulletList items={CORRELATION} className="max-w-3xl" />
      </section>

      <section>
        <h2 className="mb-3 text-base font-semibold text-fg">How the Defence Lab compares runs</h2>
        <BulletList items={DEFENCE} className="max-w-3xl" />
      </section>

      <section>
        <h2 className="mb-3 text-base font-semibold text-fg">How the Browser Comparison works</h2>
        <BulletList items={BROWSERS} className="max-w-3xl" />
      </section>

      <section>
        <h2 className="mb-3 text-base font-semibold text-fg">How reports are built</h2>
        <BulletList items={REPORTS} className="max-w-3xl" />
      </section>

      <section>
        <h2 className="mb-3 text-base font-semibold text-fg">Known limitations of the current version</h2>
        <BulletList items={LIMITS} className="max-w-3xl" />
      </section>

      <section>
        <h2 className="mb-3 text-base font-semibold text-fg">References</h2>
        <BulletList items={REFERENCES} className="max-w-3xl" />
      </section>
    </div>
  )
}
