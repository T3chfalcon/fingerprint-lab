import { describe, expect, it } from 'vitest'
import { applySts, decodeObserved, isKnownHstsHost, parseStsHeader } from './hsts'

describe('parseStsHeader (RFC 6797 section 6.1)', () => {
  it('parses max-age and includeSubDomains', () => {
    expect(parseStsHeader('max-age=31536000')).toEqual({ maxAge: 31536000, includeSubDomains: false })
    expect(parseStsHeader('max-age="60"; includeSubDomains')).toEqual({ maxAge: 60, includeSubDomains: true })
  })

  it('rejects headers without max-age, with bad values, or duplicate directives', () => {
    expect(parseStsHeader('includeSubDomains')).toBeNull()
    expect(parseStsHeader('max-age=abc')).toBeNull()
    expect(parseStsHeader('max-age=1; max-age=2')).toBeNull()
    expect(parseStsHeader(null)).toBeNull()
  })
})

describe('simulated HSTS store', () => {
  const now = 1_000_000

  it('pins a host and removes it again with max-age=0', () => {
    let store = applySts({}, 'b01.lab.test', 'max-age=100', now)
    expect(isKnownHstsHost(store, 'b01.lab.test', now)).toBe(true)
    store = applySts(store, 'b01.lab.test', 'max-age=0', now)
    expect(isKnownHstsHost(store, 'b01.lab.test', now)).toBe(false)
  })

  it('expires policies after max-age', () => {
    const store = applySts({}, 'b02.lab.test', 'max-age=10', now)
    expect(isKnownHstsHost(store, 'b02.lab.test', now + 9_000)).toBe(true)
    expect(isKnownHstsHost(store, 'b02.lab.test', now + 10_000)).toBe(false)
  })

  it('only applies a parent policy to subdomains when includeSubDomains is set', () => {
    const plain = applySts({}, 'lab.test', 'max-age=100', now)
    expect(isKnownHstsHost(plain, 'b03.lab.test', now)).toBe(false)
    const wide = applySts({}, 'lab.test', 'max-age=100; includeSubDomains', now)
    expect(isKnownHstsHost(wide, 'b03.lab.test', now)).toBe(true)
  })

  it('ignores an invalid header instead of changing state', () => {
    const store = applySts({}, 'b04.lab.test', 'nonsense', now)
    expect(store).toEqual({})
  })
})

describe('decodeObserved', () => {
  const config = { bits: 4, marker_label: 'm', labels: ['b00', 'b01', 'b02', 'b03'] }

  it('decodes a complete read with the marker set', () => {
    const r = decodeObserved(config, { marker: 1, 0: 1, 1: 0, 2: 1, 3: 1 })
    expect(r).toMatchObject({ complete: true, id: 0b1101, hex: 'd' })
  })

  it('refuses to decode when any hostname gave no answer', () => {
    const r = decodeObserved(config, { marker: 1, 0: 1, 1: null, 2: 1, 3: 1 })
    expect(r.complete).toBe(false)
    expect(r.id).toBeNull()
    expect(r.failedHosts).toEqual(['b01'])
  })

  it('reports no ID when the marker is not pinned', () => {
    expect(decodeObserved(config, { marker: 0, 0: 0, 1: 0, 2: 0, 3: 0 }).id).toBeNull()
  })
})
