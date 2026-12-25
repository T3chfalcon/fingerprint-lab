import { describe, expect, it } from 'vitest'
import { unavailable } from './availability'
import { signal } from './entropy'
import { complexity, computeScores, identityExposure, reidentificationStatus, stability, uniqueness } from './scoring'

const base = () => [
  signal('userAgent', 'User-Agent', 'Mozilla/5.0'),
  signal('screen', 'Screen', '1920×1080'),
  signal('timezone', 'Timezone', 'Europe/Berlin'),
  signal('fonts', 'Fonts', '20 of 79'),
  signal('languages', 'Languages', 'de-DE'),
  signal('canvas', 'Canvas', 'abc', { verdict: 'unmodified' }),
  signal('webglImage', 'WebGL drawing', 'def', { verdict: 'per-draw' }),
  signal('audio', 'Audio', 'ghi', { verdict: 'session-stable' }),
  signal('deviceMemory', 'Memory', unavailable('Chromium-only')),
]

describe('complexity', () => {
  it('counts each status separately', () => {
    expect(complexity(base())).toEqual({ total: 9, exposed: 6, modified: 1, randomized: 1, restricted: 1 })
  })
})

describe('uniqueness', () => {
  it('uses only same-measurement priors, one per correlation group, for the conservative figure', () => {
    const u = uniqueness(base())
    // userAgent 10.0 (platform) + screen 4.83 (display) + timezone 3.04 (locale)
    expect(u.conservativeBits).toBeCloseTo(17.87, 2)
    // + fonts 13.9 and languages 6.09 (related measurements), no grouping
    expect(u.upperBits).toBeCloseTo(37.86, 2)
  })

  it('never invents a value for signals without a verified prior', () => {
    const u = uniqueness(base())
    expect(u.notQuantified).toContain('Canvas')
    expect(u.upperParts.map((p) => p.id)).not.toContain('canvas')
  })

  it('does not count restricted or randomized signals', () => {
    const s = [signal('userAgent', 'User-Agent', unavailable('blocked', 'blocked')), signal('timezone', 'Timezone', 'UTC')]
    expect(uniqueness(s).conservativeBits).toBeCloseTo(3.04, 2)
  })

  it('counts only the largest same-measurement value within one group', () => {
    // userAgent and platform share the "platform" group; platform has no prior, so only userAgent counts.
    const u = uniqueness([signal('userAgent', 'UA', 'x'), signal('platform', 'Platform', 'Linux')])
    expect(u.conservativeBits).toBeCloseTo(10, 5)
  })
})

describe('identityExposure', () => {
  it('expresses the range as a share of the bits needed to single out one person', () => {
    const e = identityExposure({ conservativeBits: 16.5, upperBits: 40 })
    expect(e.low).toBeCloseTo(50.1, 1)
    expect(e.high).toBe(100)
    expect(e.level).toBe('High')
  })
})

describe('stability', () => {
  it('summarises rendering verdicts and uses cross-session evidence when present', () => {
    const st = stability(base(), { comparison: { matching: ['fonts'], differing: ['canvas'] } })
    expect(st).toMatchObject({ measured: 3, stable: 1, changing: 1, modified: 1 })
    expect(st.crossSession).toEqual({ changed: ['canvas'], unchanged: ['fonts'] })
  })
})

describe('reidentificationStatus', () => {
  it.each([
    [null, 'not-run'],
    [{ seen_before: true, comparison: { matching: ['a'] } }, 'recognised'],
    [{ seen_before: false, comparison: { matching: ['a'], differing: ['b'] } }, 'partial'],
    [{ seen_before: false, comparison: null }, 'not-recognised'],
  ])('%o -> %s', (reid, status) => expect(reidentificationStatus(reid).status).toBe(status))
})

describe('computeScores', () => {
  it('keeps the four measures separate', () => {
    const s = computeScores(base(), null)
    expect(Object.keys(s)).toEqual(['complexity', 'stability', 'uniqueness', 'exposure', 'reidentification'])
  })
})
