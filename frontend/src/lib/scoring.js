/**
 * Four separate measures. They answer different questions and are never
 * merged into one weighted number.
 *
 *   1. Complexity     — how much does the browser expose? (counts)
 *   2. Stability      — will the exposed values be the same next time? (verdicts + evidence)
 *   3. Uniqueness     — how rare are values like these in a population? (estimated bits, a range)
 *   4. Re-identification — was this browser actually recognised? (direct evidence)
 *
 * The Identity Exposure figure is derived from measure 3 only, and is
 * presented as an estimate with its range.
 */
import { WORLD_POPULATION, WORLD_POPULATION_BITS } from './entropy'
import { GROUPS, PRIOR_SAMPLE_SIZE } from './priors'

// ------------------------------------------------------------------ 1. complexity

export function complexity(signals) {
  const count = (s) => signals.filter((x) => x.status === s).length
  return {
    total: signals.length,
    exposed: count('exposed'),
    modified: count('modified'),
    randomized: count('randomized'),
    restricted: count('restricted'),
  }
}

// ------------------------------------------------------------------ 2. stability

const SURFACES = [
  ['canvas', 'Canvas'],
  ['webglImage', 'WebGL drawing'],
  ['audio', 'Audio'],
]

/**
 * @param {object[]} signals
 * @param {object|null} reid  latest re-identification result (with component comparison)
 */
export function stability(signals, reid) {
  const surfaces = SURFACES.map(([id, label]) => {
    const s = signals.find((x) => x.id === id)
    return { id, label, status: s ? s.status : 'not measured' }
  })
  const measured = surfaces.filter((s) => s.status !== 'not measured')
  const stable = measured.filter((s) => s.status === 'exposed').length
  const changing = measured.filter((s) => s.status === 'randomized').length
  const modified = measured.filter((s) => s.status === 'modified').length

  let crossSession = null
  if (reid?.comparison) {
    crossSession = { changed: reid.comparison.differing, unchanged: reid.comparison.matching }
  }
  return { surfaces, measured: measured.length, stable, changing, modified, crossSession }
}

// ------------------------------------------------------------------ 3. uniqueness

/** Signals that can carry a stable value into a population estimate. */
const counts = (s) => s.status === 'exposed' && s.prior

/**
 * Conservative estimate: only priors that measure the same thing ('same'),
 * and within each correlation group only the largest value.
 * Upper estimate: every available prior ('same' and 'related'), added as if
 * independent. The true value is expected to lie between them, under the
 * assumptions stated in the methodology.
 */
export function uniqueness(signals) {
  const usable = signals.filter(counts)
  const byGroup = {}
  for (const s of usable.filter((x) => x.prior.match === 'same')) {
    if (!byGroup[s.group] || s.prior.bits > byGroup[s.group].prior.bits) byGroup[s.group] = s
  }
  const conservativeParts = Object.values(byGroup)
  const conservative = conservativeParts.reduce((a, s) => a + s.prior.bits, 0)
  const upper = usable.reduce((a, s) => a + s.prior.bits, 0)

  const quantifiedIds = new Set(usable.map((s) => s.id))
  const notQuantified = signals.filter((s) => s.status === 'exposed' && !quantifiedIds.has(s.id))
  const droppedByGrouping = usable.filter((s) => s.prior.match === 'same' && !conservativeParts.includes(s))

  return {
    conservativeBits: conservative,
    upperBits: upper,
    conservativeParts: conservativeParts.map((s) => ({ id: s.id, label: s.label, bits: s.prior.bits, group: GROUPS[s.group]?.label })),
    upperParts: usable.map((s) => ({ id: s.id, label: s.label, bits: s.prior.bits, match: s.prior.match })),
    droppedByGrouping: droppedByGrouping.map((s) => s.label),
    notQuantified: notQuantified.map((s) => s.label),
    // "1 in N": average size of the group sharing values like these, in a population of WORLD_POPULATION.
    oneInConservative: Math.min(WORLD_POPULATION, 2 ** conservative),
    oneInUpper: Math.min(WORLD_POPULATION, 2 ** upper),
    sampleCeilingBits: Math.log2(PRIOR_SAMPLE_SIZE),
  }
}

// ------------------------------------------------------------------ identity exposure

const LEVELS = [
  [0.75, 'Very high'],
  [0.5, 'High'],
  [0.25, 'Moderate'],
  [0, 'Low'],
]

/** Share of the ~32.9 bits needed to single out one person, from the uniqueness range. */
export function identityExposure(u) {
  const pct = (bits) => Math.min(100, (bits / WORLD_POPULATION_BITS) * 100)
  const low = pct(u.conservativeBits)
  const high = pct(u.upperBits)
  const level = LEVELS.find(([t]) => low / 100 >= t)[1]
  return { low, high, level }
}

// ------------------------------------------------------------------ 4. re-identification

/** Turn the server's answer into an evidence statement. */
export function reidentificationStatus(reid) {
  if (!reid) return { status: 'not-run', label: 'Not run' }
  if (reid.seen_before) return { status: 'recognised', label: 'Recognised' }
  if (reid.comparison && reid.comparison.matching.length > 0) return { status: 'partial', label: 'Partial match' }
  return { status: 'not-recognised', label: 'Not recognised' }
}

export function computeScores(signals, reid) {
  const u = uniqueness(signals)
  return {
    complexity: complexity(signals),
    stability: stability(signals, reid),
    uniqueness: u,
    exposure: identityExposure(u),
    reidentification: reidentificationStatus(reid),
  }
}
