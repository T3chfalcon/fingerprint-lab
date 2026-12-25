/**
 * Comparison of runs from two browsers (Browser Comparison section).
 *
 * Unlike the Defence Lab comparison, there is no "before" and "after": the
 * comparison is symmetric. It keeps four questions apart:
 *   1. Exposure       — what each browser exposes, side by side
 *   2. Linkability    — would the measured stable signals connect the two runs?
 *   3. Detectability  — which protections each browser shows to a page
 *   4. Consistency    — which differences come from the engine, the environment,
 *                       within-browser variation, or a measured protection
 *
 * It never ranks browsers. A different value is not a privacy improvement:
 * two browsers on one machine are expected to differ in many signals.
 */
import { linkability } from './defence'
import { describeEnvironment } from './environment'
import { runScores } from './runs'

/** Symmetric outcomes. `side` is set when the outcome applies to one browser only. */
export const BROWSER_OUTCOMES = {
  same: { label: 'Same', tone: 'neutral' },
  different: { label: 'Different value', tone: 'accent' },
  'randomized-one': { label: 'Randomized in one', tone: 'ok' },
  'randomized-both': { label: 'Randomized in both', tone: 'ok' },
  'altered-one': { label: 'Altered in one', tone: 'accent' },
  'altered-both': { label: 'Altered in both', tone: 'accent' },
  'not-implemented': { label: 'Not implemented in one', tone: 'neutral' },
  'blocked-one': { label: 'Blocked in one', tone: 'ok' },
  'failed-one': { label: 'Failed in one', tone: 'warn' },
  'unavailable-both': { label: 'Unavailable in both', tone: 'neutral' },
  'not-measured': { label: 'Not measured in one', tone: 'neutral' },
}

/** Likely cause of a difference. Only "protection" is based on a direct measurement of protective behaviour. */
export const CAUSES = {
  protection: { label: 'Measured protection', detail: 'The lab detected blocking, randomization or alteration directly.' },
  engine: { label: 'Browser engine', detail: 'The API is not implemented in one browser. That is not a privacy setting.' },
  'engine-or-protection': {
    label: 'Engine, version or protection',
    detail: 'Rendering, fonts, headers and timers differ between engines and versions even without any protection. A different value alone is not evidence of protection.',
  },
  'environment-or-protection': {
    label: 'Environment or reported value',
    detail: 'Depends on the device, operating system, display and settings. A browser can also report a standardised value instead of the real one.',
  },
  noise: { label: 'Varies within one browser', detail: 'This signal also differed between repeat runs of the same browser.' },
  failure: { label: 'Measurement failed', detail: 'The measurement failed or timed out in one browser. No conclusion is drawn.' },
  missing: { label: 'Not measured', detail: 'The experiment did not run in one of the two runs.' },
}

const ENGINE_SENSITIVE = new Set(['canvas', 'canvasEmoji', 'webglVendor', 'webglParams', 'webglImage', 'audio', 'fonts', 'headerOrder', 'timerResolution', 'clientHints', 'userAgent'])

/** Renderer names that are placeholders, not hardware. Firefox resistFingerprinting reports "Mozilla" (observed 2026-12-25). */
const PLACEHOLDER_GPU = new Set(['Mozilla'])

const isBlockedKind = (s) => s.status === 'restricted' && (s.kind === 'blocked' || s.kind === 'denied')
const isFailedKind = (s) => s.status === 'restricted' && (s.kind === 'error' || s.kind === 'timeout')
const isUnsupported = (s) => s.status === 'restricted' && s.kind === 'unsupported'

/** Classify one signal measured in browsers A and B. */
export function classifyPair(a, b) {
  if (!a || !b) return { outcome: 'not-measured', side: !a ? 'A' : 'B' }
  if (a.status === 'restricted' && b.status === 'restricted') return { outcome: 'unavailable-both' }
  if (a.status === 'restricted' || b.status === 'restricted') {
    const [r, side] = a.status === 'restricted' ? [a, 'A'] : [b, 'B']
    if (isUnsupported(r)) return { outcome: 'not-implemented', side }
    if (isFailedKind(r)) return { outcome: 'failed-one', side }
    // Blocked/denied, or an older run without a recorded kind: treated as blocked and labelled so.
    return { outcome: 'blocked-one', side, kindUnknown: r.kind == null }
  }
  if (a.status === 'randomized' && b.status === 'randomized') return { outcome: 'randomized-both' }
  if (a.status === 'randomized' || b.status === 'randomized') return { outcome: 'randomized-one', side: a.status === 'randomized' ? 'A' : 'B' }
  if (a.status === 'modified' && b.status === 'modified') return { outcome: a.digest === b.digest ? 'same' : 'altered-both' }
  if (a.status === 'modified' || b.status === 'modified') return { outcome: 'altered-one', side: a.status === 'modified' ? 'A' : 'B' }
  return { outcome: a.digest === b.digest ? 'same' : 'different' }
}

function causeOf(id, c, noisy) {
  if (c.outcome === 'same' || c.outcome === 'unavailable-both') return null
  if (c.outcome === 'not-measured') return 'missing'
  // Measured protective behaviour wins over noise: Brave, for example, alters canvas
  // differently in every session, so it both varies and is a protection.
  if (['randomized-one', 'randomized-both', 'altered-one', 'altered-both', 'blocked-one'].includes(c.outcome)) return 'protection'
  if (noisy) return 'noise'
  if (c.outcome === 'not-implemented') return 'engine'
  if (c.outcome === 'failed-one') return 'failure'
  return ENGINE_SENSITIVE.has(id) ? 'engine-or-protection' : 'environment-or-protection'
}

function varies(x, y) {
  if (!x || !y) return false
  return x.status !== y.status || (x.status !== 'randomized' && x.digest !== y.digest)
}

const byId = (run) => Object.fromEntries(run.signals.map((s) => [s.id, s]))
const sig = (run, id) => run.signals.find((s) => s.id === id)
const readable = (s) => s && (s.status === 'exposed' || s.status === 'modified')

/**
 * Fair-comparison checks. Each is { id, label, status: 'same'|'different'|'unknown', detail }.
 * Values that protections can change are compared only when both are readable,
 * and the detail says so.
 */
export function fairnessChecks(a, b) {
  const ea = describeEnvironment(a.environment, sig(a, 'userAgent')?.value)
  const eb = describeEnvironment(b.environment, sig(b, 'userAgent')?.value)
  const checks = []
  const add = (id, label, va, vb, detail, { unknownIf } = {}) => {
    const unknown = unknownIf ?? (va == null || vb == null)
    checks.push({ id, label, a: va ?? 'unknown', b: vb ?? 'unknown', status: unknown ? 'unknown' : va === vb ? 'same' : 'different', detail })
  }
  add('engine', 'Browser engine', ea.engine, eb.engine, 'Different engines render, time and expose APIs differently. Many differences below are expected for that reason alone.')
  add('browser', 'Browser', ea.browser, eb.browser, null)
  add('version', 'Major version', ea.version && `${ea.browser} ${ea.version}`, eb.version && `${eb.browser} ${eb.version}`, 'Different versions can change rendering output and available APIs without any protection being involved.')
  add('os', 'Operating system', ea.os, eb.os, 'Fonts, rendering and hardware reports depend on the operating system.')

  const la = a.deviceLabel || null
  const lb = b.deviceLabel || null
  add('device', 'Device (your label)', la, lb, 'The device names typed when saving. If they are missing, the hardware checks below are the only hint.')
  const gpu = (r) => {
    const s = sig(r, 'webglVendor')
    return s?.status === 'exposed' && !PLACEHOLDER_GPU.has(s.value) ? s.value : null
  }
  add('gpu', 'GPU (WebGL renderer)', gpu(a), gpu(b), 'Compared only when both browsers reported a GPU name. Browsers may round or hide it, so a difference is a hint, not proof of different hardware.')
  const val = (r, id) => (readable(sig(r, id)) ? sig(r, id).value : null)
  add('cores', 'Logical CPU cores', val(a, 'hardwareConcurrency'), val(b, 'hardwareConcurrency'), 'Some protections report a fixed number instead of the real one.')
  add('screen', 'Screen size', val(a, 'screen'), val(b, 'screen'), 'Different displays, or a protection reporting a standard size, change screen-dependent signals.')
  add('dpr', 'Device pixel ratio', val(a, 'devicePixelRatio'), val(b, 'devicePixelRatio'), 'Canvas and WebGL drawings depend on display scaling.')

  const ex = (r) => [...r.experiments].sort().join(', ') || 'none'
  add('experiments', 'Experiments run', ex(a), ex(b), 'Signals from an experiment that ran in only one browser are not compared.', { unknownIf: false })
  add('method', 'Measurement method version', String(a.methodVersion ?? 'unknown'), String(b.methodVersion ?? 'unknown'), 'Runs measured with different versions of the lab’s probes may not measure the same thing.', { unknownIf: false })
  const auto = (e) => (e.automated == null ? null : e.automated ? 'automated or headless' : 'normal')
  add('automation', 'Automation', auto(ea), auto(eb), 'Headless and automated browsers can render and report differently from a normal window.')

  return { checks, envA: ea, envB: eb }
}

/** Is this signal comparable between the two runs at all? */
function incompatible(a, b) {
  return a.methodVersion != null && b.methodVersion != null && a.methodVersion !== b.methodVersion
}

/**
 * @param {object} a  run from browser A
 * @param {object} b  run from browser B
 * @param {{ repeatA?: object|null, repeatB?: object|null }} [repeats]  optional second runs of the same browsers
 */
export function compareBrowsers(a, b, { repeatA = null, repeatB = null } = {}) {
  const A = byId(a)
  const B = byId(b)
  const RA = repeatA ? byId(repeatA) : null
  const RB = repeatB ? byId(repeatB) : null
  const order = [...a.signals.map((s) => s.id), ...b.signals.filter((s) => !A[s.id]).map((s) => s.id)]

  const rows = order.map((id) => {
    const sa = A[id] || null
    const sb = B[id] || null
    const c = classifyPair(sa, sb)
    const noisy = (RA ? varies(sa, RA[id]) : false) || (RB ? varies(sb, RB[id]) : false)
    return { id, label: (sa || sb).label, a: sa, b: sb, ...c, noisy, cause: causeOf(id, c, noisy) }
  })

  const fair = fairnessChecks(a, b)
  const exposure = (run) => {
    const s = runScores(run)
    const count = (pred) => run.signals.filter(pred).length
    return {
      readable: count(readable),
      randomized: count((x) => x.status === 'randomized'),
      altered: count((x) => x.status === 'modified'),
      blocked: count(isBlockedKind),
      notImplemented: count(isUnsupported),
      failed: count(isFailedKind),
      unknownKind: count((x) => x.status === 'restricted' && x.kind == null),
      bits: [s.uniqueness.conservativeBits, s.uniqueness.upperBits],
      total: run.signals.length,
    }
  }
  // Protections each browser shows to a page: measured randomization, alteration or blocking.
  const detectable = (run) => run.signals.filter((x) => x.status === 'randomized' || x.status === 'modified' || isBlockedKind(x)).map((x) => x.label)

  const repeatWarnings = []
  for (const [main, rep, side] of [
    [a, repeatA, 'A'],
    [b, repeatB, 'B'],
  ]) {
    if (!rep) continue
    const em = describeEnvironment(main.environment, sig(main, 'userAgent')?.value)
    const er = describeEnvironment(rep.environment, sig(rep, 'userAgent')?.value)
    if (em.label !== er.label) repeatWarnings.push(`The repeat run for browser ${side} looks like a different browser (${er.label}, not ${em.label}). A repeat run must come from the same browser.`)
  }

  const causeCounts = {}
  for (const r of rows) if (r.cause) causeCounts[r.cause] = (causeCounts[r.cause] || 0) + 1

  return {
    rows,
    fair,
    incompatible: incompatible(a, b),
    sameBrowser: fair.envA.label === fair.envB.label,
    exposure: { a: exposure(a), b: exposure(b) },
    detectable: { a: detectable(a), b: detectable(b) },
    linkability: linkability(a, b),
    causeCounts,
    repeats: { a: Boolean(repeatA), b: Boolean(repeatB) },
    repeatWarnings,
  }
}

/** Plain-English summary. It describes differences; it never ranks the browsers. */
export function summariseBrowsers(cmp) {
  const { envA, envB } = cmp.fair
  const parts = []
  if (cmp.sameBrowser)
    parts.push(
      `Both runs report the same browser and version (${envA.label}), so this is a same-browser comparison. If nothing was changed between them, differences show how much the measurements vary. If a setting was changed, the Defence Lab gives a before-and-after view; the lab cannot see settings, only their effects.`,
    )
  const diff = cmp.rows.filter((r) => r.cause).length
  const compared = cmp.rows.filter((r) => r.outcome !== 'not-measured').length
  parts.push(`${diff - (cmp.causeCounts.missing || 0)} of ${compared} compared signals differ between ${envA.label} (A) and ${envB.label} (B).`)
  const p = cmp.causeCounts.protection || 0
  if (p) parts.push(`${p} of the differences are measured protective behaviour (randomization, alteration or blocking).`)
  const other = (cmp.causeCounts['engine-or-protection'] || 0) + (cmp.causeCounts['environment-or-protection'] || 0) + (cmp.causeCounts.engine || 0)
  if (other) parts.push(`${other} are expected from different engines, versions or environments and are not, on their own, evidence of protection.`)
  const noisy = cmp.rows.filter((r) => r.noisy).length
  if (noisy) parts.push(`${noisy} signal(s) also varied between repeat runs of the same browser.`)
  const l = cmp.linkability
  if (l.status === 'linked') parts.push('The stable-signal fingerprint is identical in both runs.')
  else if (l.status === 'partial') parts.push(`${l.matching.length} of ${l.matching.length + l.differing.length} shared parts of the stable-signal fingerprint are identical.`)
  else if (l.status === 'unlinked') parts.push('No part of the stable-signal fingerprint matches.')
  parts.push('This describes two runs. It does not show that either browser is more private in general.')
  return parts.join(' ')
}
