import { describe, expect, it } from 'vitest'
import { classifyStability, compareRgba, compareSamples } from './stability'

describe('classifyStability', () => {
  it.each([
    [{ blocked: true, repeatIdentical: true }, 'blocked'],
    [{ repeatIdentical: false, knownAnswer: { ok: true } }, 'per-draw'],
    [{ repeatIdentical: false, knownAnswer: { ok: false } }, 'per-draw'],
    [{ repeatIdentical: true, knownAnswer: { ok: false } }, 'session-stable'],
    [{ repeatIdentical: true, knownAnswer: { ok: true } }, 'unmodified'],
    [{ repeatIdentical: true, knownAnswer: { ok: null, error: 'x' } }, 'unverified'],
    [{ repeatIdentical: true, knownAnswer: null }, 'unverified'],
  ])('%o -> %s', (input, verdict) => expect(classifyStability(input)).toBe(verdict))
})

describe('compareRgba', () => {
  const expected = () => [255, 0, 0, 255]

  it('accepts exact pixels', () => {
    expect(compareRgba(new Uint8Array([255, 0, 0, 255, 255, 0, 0, 255]), expected, 2)).toEqual({ ok: true, mismatched: 0, total: 2, maxDelta: 0 })
  })

  it('detects a single low-bit change, the kind farbling makes', () => {
    const r = compareRgba(new Uint8Array([255, 0, 0, 255, 254, 0, 0, 255]), expected, 2)
    expect(r).toMatchObject({ ok: false, mismatched: 1, maxDelta: 1 })
  })
})

describe('compareSamples', () => {
  it('detects a tiny multiplicative change in audio samples', () => {
    const r = compareSamples(new Float32Array([0.25, 0.25 * 1.0000001, 0.25]), () => 0.25, 3)
    expect(r.ok).toBe(false)
    expect(r.mismatched).toBe(1)
  })
})
