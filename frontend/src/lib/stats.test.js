import { describe, expect, it } from 'vitest'
import { pValueVsChance, quantile, wilsonInterval } from './stats'
import { scoreGuesses } from './probes/timing'

describe('wilsonInterval', () => {
  it('matches published values for 6 of 10', () => {
    const ci = wilsonInterval(6, 10)
    expect(ci.low).toBeCloseTo(0.3127, 3)
    expect(ci.high).toBeCloseTo(0.8318, 3)
  })

  it('stays inside 0..1 at the extremes', () => {
    const all = wilsonInterval(10, 10)
    expect(all.high).toBeCloseTo(1, 12)
    expect(all.low).toBeCloseTo(0.7225, 3)
    expect(wilsonInterval(0, 10).low).toBe(0)
  })

  it('returns null when there is no data', () => {
    expect(wilsonInterval(0, 0)).toBeNull()
  })
})

describe('pValueVsChance', () => {
  it('is exact for small samples', () => {
    expect(pValueVsChance(10, 10)).toBeCloseTo(1 / 1024, 10)
    expect(pValueVsChance(0, 10)).toBeCloseTo(1, 10)
    expect(pValueVsChance(6, 10)).toBeCloseTo(386 / 1024, 10)
  })
})

describe('quantile', () => {
  it('interpolates linearly', () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5)
    expect(quantile([1, 2, 3, 4], 0.25)).toBe(1.75)
  })
})

describe('scoreGuesses', () => {
  it('reports a 60% result as consistent with guessing', () => {
    // Exactly 6 correct guesses out of 10.
    const rows = Array.from({ length: 10 }, (_, i) => ({ visited: i < 5, guess: i < 6 ? i < 5 : !(i < 5) }))
    const s = scoreGuesses(rows, 'guess')
    expect(s).toMatchObject({ n: 10, correct: 6, accuracy: 0.6 })
    expect(s.ci.low).toBeLessThan(0.5) // the interval includes chance: no conclusion
  })

  it('ignores rows where the value was not observable', () => {
    const s = scoreGuesses([{ visited: true, oracle: null }, { visited: false, oracle: false }], 'oracle')
    expect(s).toMatchObject({ n: 1, correct: 1 })
  })
})

describe('fmtProbability', () => {
  it('never rounds a small probability to zero', async () => {
    const { fmtProbability } = await import('../modules/definitions')
    expect(fmtProbability(0.0013)).toBe('0.13%')
    expect(fmtProbability(0.00001)).toBe('below 0.01%')
    expect(fmtProbability(0.377)).toBe('37.7%')
  })
})
