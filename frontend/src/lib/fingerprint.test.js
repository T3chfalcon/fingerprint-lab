// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { unavailable } from './availability'
import { buildCorrelationFingerprint } from './fingerprint'

const H = (c) => c.repeat(64)

function sample(overrides = {}) {
  const rendering = {
    canvas: { pixelHash: H('a'), verdict: 'unmodified' },
    webgl: { supported: true, identityHash: H('b'), paramsHash: H('c'), image: { hash: H('d'), verdict: 'unmodified' } },
    audio: { supported: true, hash: H('e'), verdict: 'unmodified' },
    ...overrides.rendering,
  }
  const hardware = {
    hardware: { hardwareConcurrency: 8, deviceMemory: 8, maxTouchPoints: 0, platform: 'Linux x86_64' },
    hashes: { fonts: H('f'), media: H('1'), screen: H('2'), locale: H('3') },
    clientHints: { supported: true, high: { platform: 'Linux', architecture: 'x86', bitness: '64', model: '', mobile: false, platformVersion: '6.1', fullVersionList: [] } },
    ...overrides.hardware,
  }
  return { rendering: { data: rendering }, hardware: { data: hardware } }
}

describe('buildCorrelationFingerprint', () => {
  it('returns null until both experiments have run', async () => {
    expect(await buildCorrelationFingerprint({ rendering: { data: null }, hardware: { data: null } })).toBeNull()
  })

  it('ignores preferences, screen, locale and version changes', async () => {
    const base = await buildCorrelationFingerprint(sample())
    const changed = await buildCorrelationFingerprint(
      sample({
        hardware: {
          hashes: { fonts: H('f'), media: H('9'), screen: H('8'), locale: H('7') }, // dark mode, new monitor, travel
          clientHints: { supported: true, high: { platform: 'Linux', architecture: 'x86', bitness: '64', model: '', mobile: false, platformVersion: '6.9', fullVersionList: [{ brand: 'X', version: '2' }] } },
        },
      }),
    )
    expect(changed.fingerprint).toBe(base.fingerprint)
    expect(Object.keys(base.components)).not.toContain('media')
    expect(Object.keys(base.components)).not.toContain('screen')
  })

  it('changes when a device trait changes', async () => {
    const base = await buildCorrelationFingerprint(sample())
    const other = await buildCorrelationFingerprint(sample({ hardware: { hashes: { fonts: H('0') } } }))
    expect(other.fingerprint).not.toBe(base.fingerprint)
  })

  it('leaves out outputs randomized on every read, and says so', async () => {
    const r = await buildCorrelationFingerprint(sample({ rendering: { canvas: { pixelHash: H('a'), verdict: 'per-draw' } } }))
    expect(r.components.canvas).toBeUndefined()
    expect(r.skipped.map(([label]) => label)).toContain('Canvas 2D')
  })

  it('keeps session-stable outputs, with a note, because the experiment can test them', async () => {
    const r = await buildCorrelationFingerprint(sample({ rendering: { canvas: { pixelHash: H('a'), verdict: 'session-stable' } } }))
    expect(r.components.canvas).toBe(H('a'))
    expect(r.included.find((i) => i.key === 'canvas').note).toMatch(/new session/)
  })

  it('hashes only measured hardware values', async () => {
    const withMissing = await buildCorrelationFingerprint(sample({ hardware: { hardware: { hardwareConcurrency: 8, deviceMemory: unavailable('Chromium-only'), maxTouchPoints: 0, platform: 'Linux x86_64' } } }))
    const without = await buildCorrelationFingerprint(sample({ hardware: { hardware: { hardwareConcurrency: 8, maxTouchPoints: 0, platform: 'Linux x86_64' } } }))
    expect(withMissing.components.device).toBe(without.components.device)
  })
})
