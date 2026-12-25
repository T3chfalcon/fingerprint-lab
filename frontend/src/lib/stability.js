/**
 * Randomization verdicts for rendering fingerprints.
 *
 * Two independent tests, both run inside one page session:
 *   1. Repeat test  — draw the identical scene twice. Different output means
 *      noise is added on every read ("per-draw").
 *   2. Known-answer test — draw something whose exact output is defined by the
 *      standards (a solid opaque rectangle, a cleared WebGL buffer, a constant
 *      audio signal). Any deviation means the browser altered the read-back,
 *      even if the alteration is identical on every read ("session-stable").
 *
 * What this cannot tell: whether session-stable noise CHANGES between sessions
 * or sites. That needs runs from separate sessions compared side by side, which
 * this module does not claim to do.
 */

export const VERDICTS = {
  blocked: {
    label: 'Blocked',
    tone: 'ok',
    summary: 'The browser refused to return the output, or returned an empty one.',
  },
  'per-draw': {
    label: 'Randomized on every read',
    tone: 'ok',
    summary: 'Two identical draws produced different output, so noise is added each time it is read.',
  },
  'session-stable': {
    label: 'Modified, stable within this session',
    tone: 'ok',
    summary:
      'Repeated draws match, but a reference with an exactly known answer came back altered. The browser modifies this output in a way that stays fixed during this session. Whether it changes in a new session or on another site was not tested here.',
  },
  unmodified: {
    label: 'Stable, no modification detected',
    tone: 'warn',
    summary:
      'Repeated draws match and the known-answer reference came back exact. This output can link your visits. Noise that only affects complex images, or that applies only to known trackers, cannot be ruled out.',
  },
  unverified: {
    label: 'Stable, modification check unavailable',
    tone: 'warn',
    summary: 'Repeated draws match, but the known-answer reference could not be run, so a consistent modification cannot be ruled out.',
  },
}

/**
 * @param {{ blocked?: boolean, repeatIdentical: boolean, knownAnswer?: { ok: boolean } | null }} t
 */
export function classifyStability({ blocked = false, repeatIdentical, knownAnswer = null }) {
  if (blocked) return 'blocked'
  if (!repeatIdentical) return 'per-draw'
  if (!knownAnswer || typeof knownAnswer.ok !== 'boolean') return 'unverified'
  return knownAnswer.ok ? 'unmodified' : 'session-stable'
}

/** Compare RGBA bytes against expected per-pixel colours. Returns mismatch details. */
export function compareRgba(actual, expectedAt, pixelCount) {
  let mismatched = 0
  let maxDelta = 0
  for (let p = 0; p < pixelCount; p++) {
    const exp = expectedAt(p)
    let bad = false
    for (let c = 0; c < 4; c++) {
      const d = Math.abs(actual[p * 4 + c] - exp[c])
      if (d) {
        bad = true
        if (d > maxDelta) maxDelta = d
      }
    }
    if (bad) mismatched++
  }
  return { ok: mismatched === 0, mismatched, total: pixelCount, maxDelta }
}

/** Compare float samples exactly. */
export function compareSamples(actual, expectedAt, count) {
  let mismatched = 0
  let maxDelta = 0
  for (let i = 0; i < count; i++) {
    const d = Math.abs(actual[i] - expectedAt(i))
    if (d) {
      mismatched++
      if (d > maxDelta) maxDelta = d
    }
  }
  return { ok: mismatched === 0, mismatched, total: count, maxDelta }
}
