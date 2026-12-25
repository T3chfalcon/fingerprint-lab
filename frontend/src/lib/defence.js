/**
 * Before/after comparison for the Defence Lab.
 *
 * It answers three questions separately, from two saved runs:
 *   1. Exposure      — which signals were blocked, randomized, altered, or are readable again?
 *   2. Linkability   — would a tracker using the lab's stable-signal fingerprint link the two runs?
 *   3. Detectability — which changes can a website see? (Seeing a protection is itself information.)
 *
 * Optional control run: a second "before" run taken with nothing changed. A
 * signal that differs between before and control changes on its own, so a
 * change after the defence cannot be credited to the defence.
 *
 * It does NOT say whether a protection makes you rarer: that depends on how
 * many other people use the same protection, which the lab cannot measure.
 */
import { runScores } from './runs'

export const OUTCOMES = {
  blocked: { label: 'Now blocked', tone: 'ok', summary: 'Readable before, unavailable after.' },
  randomized: { label: 'Now randomized', tone: 'ok', summary: 'Now changes on every read, so it cannot link visits.' },
  altered: { label: 'Now altered', tone: 'accent', summary: 'Now modified by the browser, but stable within a session.' },
  changed: { label: 'Value changed', tone: 'accent', summary: 'Still readable, with a different value. It breaks the link to the old value, but the new value can be a fingerprint too.' },
  'exposed-again': { label: 'Readable again', tone: 'crit', summary: 'Was blocked, randomized or altered before; readable after.' },
  unchanged: { label: 'Unchanged', tone: 'neutral', summary: 'Same status and value.' },
  'not-compared': { label: 'Not compared', tone: 'neutral', summary: 'Measured in only one of the two runs.' },
}

const PROTECTED = new Set(['restricted', 'randomized', 'modified'])

/** Classify one signal from its before and after records. */
export function classify(b, a) {
  if (!b || !a) return 'not-compared'
  if (b.status === a.status) {
    if (b.status === 'exposed' || b.status === 'modified') return b.digest === a.digest ? 'unchanged' : 'changed'
    return 'unchanged' // both blocked or both randomized
  }
  if (a.status === 'restricted') return 'blocked'
  if (a.status === 'randomized') return 'randomized'
  if (a.status === 'modified') return b.status === 'exposed' ? 'altered' : 'exposed-again'
  return 'exposed-again' // a.status === 'exposed', before was protected
}

/** Did this signal differ between two runs taken without any change? */
function differs(x, y) {
  if (!x || !y) return false
  return x.status !== y.status || (x.status !== 'randomized' && x.digest !== y.digest)
}

/** Compare the stable-signal fingerprints the same way the lab's server does. */
export function linkability(before, after) {
  const b = before.correlation
  const a = after.correlation
  if (!b || !a) return { status: 'unknown', reason: 'The Canvas/WebGL/Audio and Hardware experiments must be in both runs.' }
  const matching = []
  const differing = []
  for (const k of Object.keys(b.components)) {
    if (!(k in a.components)) continue
    ;(b.components[k] === a.components[k] ? matching : differing).push(k)
  }
  const onlyBefore = Object.keys(b.components).filter((k) => !(k in a.components))
  const onlyAfter = Object.keys(a.components).filter((k) => !(k in b.components))
  const status = b.fingerprint === a.fingerprint ? 'linked' : matching.length ? 'partial' : 'unlinked'
  return { status, matching, differing, onlyBefore, onlyAfter }
}

/** Rough browser family from a User-Agent, used only to warn when two runs look like different browsers. */
export function browserFamily(ua) {
  if (!ua) return null
  if (/Firefox\//.test(ua)) return 'Firefox'
  if (/Edg\//.test(ua)) return 'Edge'
  if (/OPR\//.test(ua)) return 'Opera'
  if (/Chrome\//.test(ua)) return 'Chromium-based'
  if (/Safari\//.test(ua)) return 'Safari'
  return null
}

const byId = (run) => Object.fromEntries(run.signals.map((s) => [s.id, s]))

function caveats(before, after, control, rows) {
  const out = []
  const ua = (r) => r.signals.find((s) => s.id === 'userAgent')?.value
  const fb = browserFamily(ua(before))
  const fa = browserFamily(ua(after))
  if (fb && fa && fb !== fa)
    out.push(`The two runs look like different browsers (${fb} and ${fa}). This compares browsers, not one protection. The Browser Comparison section is meant for that.`)

  const dpr = rows.find((r) => r.id === 'devicePixelRatio')
  if (dpr?.before && dpr?.after && dpr.before.digest !== dpr.after.digest)
    out.push('The device pixel ratio differs between the runs. That can come from page zoom, a different display, or the protection itself reporting a different value. Canvas and WebGL drawings change with display scaling, so check zoom and display before crediting the protection with a change in them.')

  const onlyOne = [...new Set([...before.experiments, ...after.experiments])].filter((e) => !(before.experiments.includes(e) && after.experiments.includes(e)))
  if (onlyOne.length) out.push(`Some experiments ran in only one of the two runs (${onlyOne.join(', ')}); their signals are not compared.`)

  if (!control) out.push('No control run was chosen. Some signals can change between sessions on their own (for example, Brave varies canvas and audio per session). Save a second run with nothing changed and select it as the control to tell those apart.')
  if (before.createdAt > after.createdAt) out.push('The “before” run was saved after the “after” run. Check that the runs are the right way round.')
  return out
}

/**
 * @param {object} before saved run
 * @param {object} after  saved run
 * @param {object|null} control  optional saved run taken without changing anything
 */
export function compareRuns(before, after, control = null) {
  const B = byId(before)
  const A = byId(after)
  const C = control ? byId(control) : null
  const order = [...before.signals.map((s) => s.id), ...after.signals.filter((s) => !B[s.id]).map((s) => s.id)]

  const rows = order.map((id) => {
    const b = B[id] || null
    const a = A[id] || null
    const outcome = classify(b, a)
    const noisy = C ? differs(b, C[id]) : false
    return { id, label: (b || a).label, experiment: (b || a).experiment, before: b, after: a, outcome, noisy }
  })

  const count = (o) => rows.filter((r) => r.outcome === o).length
  const counts = Object.fromEntries(Object.keys(OUTCOMES).map((o) => [o, count(o)]))
  // Changes that also happen with no protection cannot be credited to it.
  const attributable = rows.filter((r) => !['unchanged', 'not-compared'].includes(r.outcome) && !r.noisy)

  const flagKey = (f) => `${f.experiment}:${f.id}`
  const beforeFlags = new Map(before.flags.map((f) => [flagKey(f), f]))
  const afterFlags = new Map(after.flags.map((f) => [flagKey(f), f]))
  const sharedExperiments = before.experiments.filter((e) => after.experiments.includes(e))
  const inShared = (f) => sharedExperiments.includes(f.experiment)
  // A finding is noisy when it is present in only one of before/control (it changes with nothing changed).
  const controlFlags = control && new Set(control.flags.map(flagKey))
  const noisyFinding = (f) => Boolean(controlFlags && control.experiments.includes(f.experiment) && beforeFlags.has(flagKey(f)) !== controlFlags.has(flagKey(f)))
  const newFindings = after.flags.filter((f) => inShared(f) && !beforeFlags.has(flagKey(f))).map((f) => ({ ...f, noisy: noisyFinding(f) }))
  const goneFindings = before.flags.filter((f) => inShared(f) && !afterFlags.has(flagKey(f))).map((f) => ({ ...f, noisy: noisyFinding(f) }))

  // A website can see a signal that is missing, randomized or altered (this lab does).
  const detectable = rows.filter((r) => r.after && PROTECTED.has(r.after.status) && r.outcome !== 'unchanged' && r.outcome !== 'not-compared')

  const sb = runScores(before)
  const sa = runScores(after)
  const visible = (s) => s.complexity.exposed + s.complexity.modified

  let network = null
  if (before.network && after.network) {
    const same = (k) => (before.network[k] && after.network[k] ? before.network[k] === after.network[k] : null)
    network = { clientIp: same('clientIp'), resolver: same('resolver'), ecsBefore: before.network.ecs, ecsAfter: after.network.ecs }
  }

  return {
    rows,
    counts,
    attributable: attributable.length,
    noisy: rows.filter((r) => r.noisy).map((r) => r.label),
    scores: { before: sb, after: sa, readableBefore: visible(sb), readableAfter: visible(sa) },
    linkability: linkability(before, after),
    detectable,
    newFindings,
    goneFindings,
    network,
    caveats: caveats(before, after, control, rows),
  }
}

/** One-paragraph plain-English summary. Every clause is derived from the comparison. */
export function summarise(cmp) {
  const c = cmp.counts
  const parts = []
  const protectedNow = c.blocked + c.randomized + c.altered
  if (protectedNow) parts.push(`${protectedNow} signal(s) became protected (${c.blocked} blocked, ${c.randomized} randomized, ${c.altered} altered).`)
  if (c.changed) parts.push(`${c.changed} signal(s) are still readable but report a different value.`)
  if (c['exposed-again']) parts.push(`${c['exposed-again']} signal(s) that were protected before are readable again.`)
  if (!protectedNow && !c.changed && !c['exposed-again']) parts.push('No compared signal changed status or value.')
  if (cmp.noisy.length) parts.push(`${cmp.noisy.length} signal(s) also changed in the control run, so changes in them are not credited to the protection.`)
  const l = cmp.linkability
  if (l.status === 'linked') parts.push('The stable-signal fingerprint is identical in both runs: a tracker using it would link them.')
  else if (l.status === 'partial') parts.push(`The stable-signal fingerprint changed, but ${l.matching.length} of ${l.matching.length + l.differing.length} shared parts are identical: a tracker matching the closest stored fingerprint could still link them.`)
  else if (l.status === 'unlinked') parts.push('No part of the stable-signal fingerprint matches: this lab could not link the two runs.')
  return parts.join(' ')
}

