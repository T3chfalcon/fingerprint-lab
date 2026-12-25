import { describe, expect, it } from 'vitest'
import { classifyPair, compareBrowsers, fairnessChecks, summariseBrowsers } from './browsers'

const D = (c) => c.repeat(64)
const FF = 'Mozilla/5.0 (X11; Linux x86_64; rv:156.0) Gecko/20100101 Firefox/156.0'
const CR = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36'
let n = 0

function run(ua, signals, extra = {}) {
  n++
  return {
    id: `run-${n}-browsers`,
    name: `Run ${n}`,
    role: 'browser',
    defenceId: null,
    note: '',
    deviceLabel: 'laptop',
    methodVersion: 4,
    environment: { userAgent: ua, brands: ua === CR ? [{ brand: 'Chromium', version: '158' }] : null, uaPlatform: null, mobile: null, braveApi: extra.brave ?? false, webdriver: false },
    createdAt: new Date(2026, 11, 25, 12, n).toISOString(),
    imported: false,
    experiments: ['hardware', 'rendering'],
    signals: [['userAgent', 'exposed', D(ua === FF ? '1' : '2'), ua], ...signals].map(([id, status, digest, value = 'v', kind = null]) => ({
      id,
      label: id,
      experiment: 'hardware',
      status,
      reason: status === 'restricted' ? 'r' : null,
      kind: status === 'restricted' ? kind : null,
      value: status === 'restricted' ? '—' : value,
      withheld: false,
      digest: status === 'restricted' ? null : digest,
      source: 'browser',
    })),
    flags: [],
    network: null,
    correlation: null,
    reidentification: null,
    ...extra,
  }
}

describe('classifyPair', () => {
  const s = (status, digest = D('a'), kind = null) => ({ status, digest, kind })
  it.each([
    [s('exposed'), s('exposed'), 'same', undefined],
    [s('exposed'), s('exposed', D('b')), 'different', undefined],
    [s('exposed'), s('restricted', null, 'unsupported'), 'not-implemented', 'B'],
    [s('restricted', null, 'blocked'), s('exposed'), 'blocked-one', 'A'],
    [s('exposed'), s('restricted', null, 'timeout'), 'failed-one', 'B'],
    [s('exposed'), s('randomized'), 'randomized-one', 'B'],
    [s('modified'), s('exposed'), 'altered-one', 'A'],
    [s('restricted', null, 'unsupported'), s('restricted', null, 'blocked'), 'unavailable-both', undefined],
    [null, s('exposed'), 'not-measured', 'A'],
  ])('%o vs %o = %s', (a, b, outcome, side) => {
    const c = classifyPair(a, b)
    expect(c.outcome).toBe(outcome)
    expect(c.side).toBe(side)
  })

  it('labels blocking from older runs with no recorded kind', () => {
    expect(classifyPair(s('restricted', null, null), s('exposed'))).toMatchObject({ outcome: 'blocked-one', kindUnknown: true })
  })
})

describe('compareBrowsers', () => {
  const firefox = run(FF, [
    ['canvas', 'exposed', D('3')],
    ['deviceMemory', 'restricted', null, '—', 'unsupported'],
    ['timezone', 'exposed', D('4')],
    ['audio', 'exposed', D('5')],
  ])
  const brave = run(
    CR,
    [
      ['canvas', 'modified', D('6')],
      ['deviceMemory', 'exposed', D('7'), '8'],
      ['timezone', 'exposed', D('4')],
      ['audio', 'modified', D('8')],
    ],
    { brave: true },
  )

  it('separates engine differences from measured protection, and never treats a missing API as a protection', () => {
    const c = compareBrowsers(firefox, brave)
    const cause = (id) => c.rows.find((r) => r.id === id).cause
    expect(cause('deviceMemory')).toBe('engine')
    expect(cause('canvas')).toBe('protection')
    expect(cause('userAgent')).toBe('engine-or-protection')
    expect(cause('timezone')).toBe(null)
    expect(c.exposure.a.notImplemented).toBe(1)
    expect(c.exposure.a.blocked).toBe(0)
    expect(c.detectable.b).toEqual(['canvas', 'audio'])
  })

  it('marks differences that also vary between repeat runs of the same browser', () => {
    const brave2 = run(
      CR,
      [
        ['canvas', 'modified', D('9')], // Brave varies canvas per session
        ['deviceMemory', 'exposed', D('7'), '8'],
        ['timezone', 'exposed', D('4')],
        ['audio', 'modified', D('8')],
      ],
      { brave: true },
    )
    const c = compareBrowsers(firefox, brave, { repeatB: brave2 })
    // Altered in every session, differently each time: a measured protection that also varies.
    expect(c.rows.find((r) => r.id === 'canvas')).toMatchObject({ noisy: true, cause: 'protection' })
    expect(c.rows.find((r) => r.id === 'audio')).toMatchObject({ noisy: false, cause: 'protection' })
    const ff2 = run(FF, [
      ['canvas', 'exposed', D('3')],
      ['deviceMemory', 'restricted', null, '—', 'unsupported'],
      ['timezone', 'exposed', D('0')], // changed with nothing changed
      ['audio', 'exposed', D('5')],
    ])
    const brave3 = { ...brave, signals: brave.signals.map((x) => (x.id === 'timezone' ? { ...x, digest: D('1') } : x)) }
    expect(compareBrowsers(firefox, brave3, { repeatA: ff2 }).rows.find((r) => r.id === 'timezone')).toMatchObject({ noisy: true, cause: 'noise' })
  })

  it('warns when a repeat run is from a different browser', () => {
    expect(compareBrowsers(firefox, brave, { repeatA: brave }).repeatWarnings[0]).toMatch(/repeat run for browser A looks like a different browser \(Brave 158, not Firefox 156\)/)
  })

  it('does not compare experiments that ran in only one browser', () => {
    const net = run(FF, [['headerOrder', 'exposed', D('a')]], { experiments: ['hardware', 'network'] })
    const c = compareBrowsers(net, brave)
    expect(c.rows.find((r) => r.id === 'headerOrder')).toMatchObject({ outcome: 'not-measured', side: 'B', cause: 'missing' })
    expect(c.fair.checks.find((x) => x.id === 'experiments').status).toBe('different')
  })

  it('flags runs measured with different method versions', () => {
    expect(compareBrowsers(firefox, { ...brave, methodVersion: 5 }).incompatible).toBe(true)
    expect(compareBrowsers(firefox, brave).incompatible).toBe(false)
  })

  it('calls a comparison of one browser with itself a same-browser comparison', () => {
    const ff2 = run(FF, [['canvas', 'exposed', D('3')]])
    const c = compareBrowsers(firefox, ff2)
    expect(c.sameBrowser).toBe(true)
    expect(summariseBrowsers(c)).toMatch(/same-browser comparison/)
  })

  it('never ranks the browsers', () => {
    const text = summariseBrowsers(compareBrowsers(firefox, brave))
    expect(text).toMatch(/does not show that either browser is more private/)
    expect(text).not.toMatch(/more private than|less private than|better|worse/)
  })
})

describe('fairnessChecks', () => {
  it('reports engine, version, OS, device and screen differences, and unknown when not readable', () => {
    const a = run(FF, [
      ['screen', 'exposed', D('1'), '1366×768'],
      ['hardwareConcurrency', 'exposed', D('2'), '4'],
    ])
    const b = run(CR, [['screen', 'exposed', D('3'), '1920×1080'], ['hardwareConcurrency', 'restricted', null, '—', 'blocked']], { deviceLabel: 'desktop', brave: true })
    const { checks } = fairnessChecks(a, b)
    const st = (id) => checks.find((c) => c.id === id).status
    expect(st('engine')).toBe('different')
    expect(st('version')).toBe('different')
    expect(st('os')).toBe('same')
    expect(st('device')).toBe('different')
    expect(st('screen')).toBe('different')
    expect(st('cores')).toBe('unknown')
  })

  it('detects a different version of the same browser', () => {
    const a = run(FF, [])
    const b = run(FF.replace(/156/g, '157'), [])
    const { checks } = fairnessChecks(a, b)
    expect(checks.find((c) => c.id === 'browser').status).toBe('same')
    expect(checks.find((c) => c.id === 'version')).toMatchObject({ status: 'different', a: 'Firefox 156', b: 'Firefox 157' })
  })
})
