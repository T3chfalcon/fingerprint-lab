import { describe, expect, it } from 'vitest'
import { SECTIONS, parseRoute } from './router'

describe('parseRoute', () => {
  it('maps empty and root hashes to the overview', () => {
    expect(parseRoute('')).toEqual({ section: '/', param: null })
    expect(parseRoute('#/')).toEqual({ section: '/', param: null })
  })

  it('reads a section and an experiment id', () => {
    expect(parseRoute('#/experiments')).toEqual({ section: '/experiments', param: null })
    expect(parseRoute('#/experiments/hsts/')).toEqual({ section: '/experiments', param: 'hsts' })
  })

  it('marks unknown sections as not found', () => {
    expect(parseRoute('#/nope')).toEqual({ section: 'not-found', param: '/nope' })
  })

  it('defines the seven sections from the specification', () => {
    expect(SECTIONS.map((s) => s.label)).toEqual([
      'Overview',
      'Experiments',
      'Defence Lab',
      'Browser Comparison',
      'Research Reports',
      'Methodology',
      'About & Privacy',
    ])
  })
})
