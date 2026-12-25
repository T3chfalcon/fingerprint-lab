/**
 * Research reports, built only from saved runs.
 *
 * One plain data object feeds both outputs: the JSON download and the printed
 * (PDF) view. Nothing is added that is not in the runs or derived from them by
 * the lab's documented methods. The report never contains value digests or the
 * stable-signal fingerprint hashes, and with "redact identifying values" on it
 * also leaves out every signal value, the User-Agent string and the device name.
 */
import { BROWSER_OUTCOMES, CAUSES, compareBrowsers, summariseBrowsers } from './browsers'
import { OUTCOMES, compareRuns, summarise } from './defence'
import { describeEnvironment } from './environment'
import { METHOD_VERSION, ROLES, redactAddresses, runScores } from './runs'
import { EXPERIMENTS, EXPERIMENT_IDS } from '../content/experiments'

export const REPORT_FORMAT = 'fingerprint-lab-report'
export const REPORT_VERSION = 1

export const REPORT_TYPES = {
  run: 'A single run',
  defence: 'A protection test (Defence Lab)',
  browsers: 'A comparison of two browsers',
}

export const STATUS_WORDS = {
  exposed: 'readable',
  modified: 'altered by the browser',
  randomized: 'randomized on every read',
  restricted: 'unavailable',
}

const KIND_WORDS = { unsupported: 'not implemented', blocked: 'blocked', denied: 'permission denied', timeout: 'timed out', error: 'failed' }

/** Plain-language definitions printed with every report. */
export const GLOSSARY = [
  ['Fingerprint', 'Properties of a browser and device that a website can read without asking, and that together can recognise a browser without cookies.'],
  ['Readable', 'The lab read a real value.'],
  ['Altered', 'The browser changed the value, but consistently within one session.'],
  ['Randomized', 'The value changes every time it is read, so it cannot link visits.'],
  ['Unavailable', 'The value could not be read: not implemented by the browser, blocked, denied, timed out or failed. The reason is given.'],
  ['Entropy (bits)', 'An estimate of how identifying a set of signals is, from published population averages. Each extra bit halves the group of people who share the values. About 33 bits single out one person on Earth.'],
  ['Stable-signal fingerprint', 'A combination of signals that should not change between visits (canvas, WebGL, audio, fonts, device properties). Used to test whether two runs can be connected.'],
  ['Browser-measured / Server-observed / Inferred', 'Measured by JavaScript in the browser; seen by the lab’s own server; or calculated from measurements.'],
]

const GENERAL_LIMITATIONS = [
  'These results describe the runs listed in this report, collected on the devices and at the times shown. They are not general statements about any browser.',
  'The entropy estimate uses published 2010 population averages for five signal types only. It is an average for the type of signal, not a measurement of how rare these particular values are, and it likely understates real uniqueness.',
  'The lab measures a fixed set of signals. Trackers can use others, so a signal that is protected here does not mean a browser cannot be fingerprinted.',
  'Linkability is judged with the lab’s stable-signal fingerprint only. IP addresses, accounts and other signals can connect visits too.',
]

function envOf(run) {
  return describeEnvironment(run.environment, run.signals.find((s) => s.id === 'userAgent')?.value)
}

function reportRun(run, ref, redact) {
  const env = envOf(run)
  const scores = runScores(run)
  const missing = EXPERIMENT_IDS.filter((id) => !run.experiments.includes(id))
  return {
    ref,
    name: run.name,
    role: ROLES[run.role] || run.role,
    createdAt: run.createdAt,
    imported: run.imported,
    note: redact ? null : run.note || null,
    environment: {
      browser: env.browser,
      version: env.version,
      engine: env.engine,
      os: env.os,
      automated: env.automated,
      basis: env.basis,
      deviceLabel: redact ? null : run.deviceLabel || null,
      userAgent: redact ? null : run.environment?.userAgent || run.signals.find((s) => s.id === 'userAgent')?.value || null,
    },
    methodVersion: run.methodVersion,
    experiments: run.experiments.map((id) => EXPERIMENTS[id]?.title || id),
    missingExperiments: missing.map((id) => EXPERIMENTS[id]?.title || id),
    exposure: {
      ...scores.complexity,
      entropyBits: { low: round1(scores.uniqueness.conservativeBits), high: round1(scores.uniqueness.upperBits) },
      identityExposurePercent: { low: Math.round(scores.exposure.low), high: Math.round(scores.exposure.high), level: scores.exposure.level },
      notQuantified: scores.uniqueness.notQuantified,
    },
    signals: run.signals.map((s) => ({
      label: s.label,
      experiment: EXPERIMENTS[s.experiment]?.short || s.experiment,
      status: STATUS_WORDS[s.status],
      unavailableBecause: s.status === 'restricted' ? [KIND_WORDS[s.kind], s.reason].filter(Boolean).join(': ') || 'reason not recorded' : null,
      value: redact || s.withheld || s.status === 'restricted' || s.status === 'randomized' ? null : s.value,
      source: s.source,
    })),
    findings: run.flags.map((f) => ({ experiment: EXPERIMENTS[f.experiment]?.short || f.experiment, severity: f.severity, source: f.source, title: redactAddresses(f.title) })),
  }
}

const round1 = (x) => Math.round(x * 10) / 10
const valueOf = (s, redact) => (!s ? 'not measured' : s.status === 'restricted' ? `unavailable${s.kind ? ` (${KIND_WORDS[s.kind]})` : ''}` : s.status === 'randomized' ? 'randomized' : redact || s.withheld ? STATUS_WORDS[s.status] : s.value)

function defenceSection(before, after, control, redact) {
  const c = compareRuns(before, after, control)
  return {
    kind: 'defence',
    summary: summarise(c),
    caveats: c.caveats,
    readableSignals: { before: c.scores.readableBefore, after: c.scores.readableAfter },
    counts: Object.fromEntries(Object.entries(c.counts).map(([k, n]) => [OUTCOMES[k].label, n])),
    linkability: { status: c.linkability.status, matching: c.linkability.matching || [], differing: c.linkability.differing || [] },
    detectable: c.detectable.map((r) => r.label),
    findingsAppeared: c.newFindings.map((f) => ({ title: redactAddresses(f.title), alsoInControl: f.noisy })),
    findingsDisappeared: c.goneFindings.map((f) => ({ title: redactAddresses(f.title), alsoInControl: f.noisy })),
    rows: c.rows.map((r) => ({ label: r.label, before: valueOf(r.before, redact), after: valueOf(r.after, redact), outcome: OUTCOMES[r.outcome].label, alsoChangedInControl: r.noisy })),
    control: Boolean(control),
  }
}

function browsersSection(a, b, repeatA, repeatB, redact) {
  const c = compareBrowsers(a, b, { repeatA, repeatB })
  return {
    kind: 'browsers',
    summary: summariseBrowsers(c),
    incompatibleMethods: c.incompatible,
    repeatWarnings: c.repeatWarnings,
    fairness: c.fair.checks.map((x) => ({ check: x.label, a: redact && ['device', 'gpu', 'screen', 'cores'].includes(x.id) ? x.status : x.a, b: redact && ['device', 'gpu', 'screen', 'cores'].includes(x.id) ? x.status : x.b, status: x.status })),
    exposure: c.exposure,
    linkability: { status: c.linkability.status, matching: c.linkability.matching || [], differing: c.linkability.differing || [] },
    detectable: c.detectable,
    causes: Object.fromEntries(Object.entries(c.causeCounts).map(([k, n]) => [CAUSES[k].label, n])),
    rows: c.rows.map((r) => ({ label: r.label, a: valueOf(r.a, redact), b: valueOf(r.b, redact), outcome: BROWSER_OUTCOMES[r.outcome].label + (r.side ? ` (${r.side})` : ''), cause: r.cause ? CAUSES[r.cause].label : null, variedInRepeats: r.noisy })),
    repeats: c.repeats,
  }
}

/** Limitations specific to the runs in this report, derived from them. */
function specificLimitations(runs, comparison) {
  const out = []
  if (runs.some((r) => r.environment.automated)) out.push('At least one run reports an automated or headless browser, which can render and report differently from a normal window.')
  if (runs.some((r) => r.environment.basis.some((b) => b.startsWith('Older run')))) out.push('At least one run was saved before environments were recorded; its browser and OS are inferred from the User-Agent only.')
  for (const r of runs) if (r.missingExperiments.length) out.push(`Run ${r.ref} (“${r.name}”) did not include: ${r.missingExperiments.join(', ')}.`)
  if (comparison?.kind === 'defence') {
    out.push(...comparison.caveats)
  }
  if (comparison?.kind === 'browsers') {
    if (comparison.incompatibleMethods) out.push('The runs were measured with different versions of the lab’s probes, so some signals may not be comparable.')
    out.push(...comparison.repeatWarnings)
    const diff = comparison.fairness.filter((f) => f.status === 'different').map((f) => f.check.toLowerCase())
    if (diff.length) out.push(`The two runs differ in: ${diff.join(', ')}. Differences in the results may come from these rather than from any protection.`)
    if (!comparison.repeats.a && !comparison.repeats.b) out.push('No repeat runs were included, so variation within one browser was not measured.')
    out.push('Browsers are not ranked. Two runs cannot show that one browser is more private than another in general.')
  }
  return out
}

/**
 * @param {object} p
 * @param {'run'|'defence'|'browsers'} p.type
 * @param {object} p.runs   { main } | { before, after, control } | { a, b, repeatA, repeatB }
 * @param {boolean} p.redact
 * @param {string} [p.title]
 * @param {string} [p.note]  the author's own note, printed as written
 */
export function buildReport({ type, runs, redact = true, title, note, now = new Date() }) {
  const required = { run: ['main'], defence: ['before', 'after'], browsers: ['a', 'b'] }[type]
  if (!required) throw new Error(`Unknown report type: ${type}`)
  if (required.some((k) => !runs?.[k])) throw new Error('Choose every required run before generating the report.')
  let included = []
  let comparison = null
  if (type === 'run') included = [[runs.main, 'A']]
  else if (type === 'defence') {
    included = [
      [runs.before, 'Before'],
      [runs.after, 'After'],
      ...(runs.control ? [[runs.control, 'Control']] : []),
    ]
    comparison = defenceSection(runs.before, runs.after, runs.control || null, redact)
  } else if (type === 'browsers') {
    included = [
      [runs.a, 'A'],
      [runs.b, 'B'],
      ...(runs.repeatA ? [[runs.repeatA, 'A (repeat)']] : []),
      ...(runs.repeatB ? [[runs.repeatB, 'B (repeat)']] : []),
    ]
    comparison = browsersSection(runs.a, runs.b, runs.repeatA || null, runs.repeatB || null, redact)
  }

  const reportRuns = included.map(([r, ref]) => reportRun(r, ref, redact))
  return {
    format: REPORT_FORMAT,
    version: REPORT_VERSION,
    generatedAt: now.toISOString(),
    generator: { name: 'Fingerprint Lab', methodVersion: METHOD_VERSION },
    type,
    typeLabel: REPORT_TYPES[type],
    title: String(title || '').trim() || defaultTitle(type, reportRuns),
    authorNote: String(note || '').trim() || null,
    redacted: redact,
    runs: reportRuns,
    comparison,
    limitations: [...GENERAL_LIMITATIONS, ...specificLimitations(reportRuns, comparison)],
    glossary: GLOSSARY,
  }
}

function defaultTitle(type, runs) {
  const env = (r) => [r.environment.browser, r.environment.version].filter(Boolean).join(' ') || 'unknown browser'
  if (type === 'run') return `Fingerprinting report: ${env(runs[0])}`
  if (type === 'defence') return `Protection test: ${runs[0].name} vs ${runs[1].name}`
  return `Browser comparison: ${env(runs[0])} and ${env(runs[1])}`
}

export function reportJson(report) {
  return JSON.stringify(report, null, 2)
}
