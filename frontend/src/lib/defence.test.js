import { describe, expect, it } from 'vitest'
import { browserFamily, classify, compareRuns, linkability, summarise } from './defence'

const D = (c) => c.repeat(64)
let n = 0
function run(signals, extra = {}) {
  n++
  return {
    id: `run-${n}-abcdef`,
    name: `Run ${n}`,
    role: 'other',
    defenceId: null,
    note: '',
    createdAt: new Date(2026, 11, 25, 10, n).toISOString(),
    imported: false,
    experiments: ['hardware', 'rendering'],
    signals: signals.map(([id, status, digest, value = 'v']) => ({ id, label: id, experiment: 'hardware', status, reason: null, value: status === 'restricted' ? '—' : value, withheld: false, digest: status === 'restricted' ? null : digest, source: 'browser' })),
    flags: [],
    network: null,
    correlation: null,
    reidentification: null,
    ...extra,
  }
}

describe('classify', () => {
  const s = (status, digest = D('a')) => ({ status, digest })
  it.each([
    [s('exposed'), s('exposed'), 'unchanged'],
    [s('exposed'), s('exposed', D('b')), 'changed'],
    [s('exposed'), s('restricted', null), 'blocked'],
    [s('exposed'), s('randomized'), 'randomized'],
    [s('exposed'), s('modified'), 'altered'],
    [s('restricted', null), s('exposed'), 'exposed-again'],
    [s('randomized'), s('modified'), 'exposed-again'],
    [s('randomized'), s('randomized', D('c')), 'unchanged'],
    [s('exposed'), null, 'not-compared'],
  ])('%o -> %o = %s', (b, a, want) => {
    expect(classify(b, a)).toBe(want)
  })
})

describe('compareRuns', () => {
  const before = run([
    ['timezone', 'exposed', D('1')],
    ['canvas', 'exposed', D('2')],
    ['audio', 'exposed', D('3')],
    ['userAgent', 'exposed', D('4'), 'Mozilla/5.0 Firefox/156.0'],
    ['devicePixelRatio', 'exposed', D('5')],
  ])
  const after = run([
    ['timezone', 'exposed', D('9')],
    ['canvas', 'restricted'],
    ['audio', 'randomized', D('8')],
    ['userAgent', 'exposed', D('4'), 'Mozilla/5.0 Firefox/156.0'],
    ['devicePixelRatio', 'exposed', D('5')],
  ])

  it('counts each outcome', () => {
    const c = compareRuns(before, after)
    expect(c.counts).toMatchObject({ changed: 1, blocked: 1, randomized: 1, unchanged: 2 })
    expect(c.detectable.map((r) => r.id)).toEqual(['canvas', 'audio'])
    expect(c.scores.readableBefore).toBe(5)
    expect(c.scores.readableAfter).toBe(3)
  })

  it('does not credit changes that also happen in the control run', () => {
    const control = run([
      ['timezone', 'exposed', D('1')],
      ['canvas', 'exposed', D('2')],
      ['audio', 'exposed', D('7')], // changed with nothing changed
      ['userAgent', 'exposed', D('4'), 'Mozilla/5.0 Firefox/156.0'],
      ['devicePixelRatio', 'exposed', D('5')],
    ])
    const c = compareRuns(before, after, control)
    expect(c.rows.find((r) => r.id === 'audio').noisy).toBe(true)
    expect(c.noisy).toEqual(['audio'])
    expect(c.attributable).toBe(2) // timezone changed, canvas blocked
    expect(c.caveats.join(' ')).not.toMatch(/No control run/)
  })

  it('warns when the runs look like different browsers or a different display scale', () => {
    const chrome = run([
      ['userAgent', 'exposed', D('6'), 'Mozilla/5.0 Chrome/140.0 Safari/537.36'],
      ['devicePixelRatio', 'exposed', D('0')],
    ])
    const text = compareRuns(before, chrome).caveats.join(' ')
    expect(text).toMatch(/different browsers \(Firefox and Chromium-based\)/)
    expect(text).toMatch(/device pixel ratio differs/)
    expect(text).toMatch(/No control run/)
  })

  it('compares findings only for experiments present in both runs', () => {
    const b = run([], { flags: [{ experiment: 'rendering', id: 'webgl-unmasked', severity: 'warning', source: 'browser', title: 'GPU exposed' }] })
    const a = run([], {
      experiments: ['hardware', 'rendering', 'network'],
      flags: [
        { experiment: 'rendering', id: 'webgl-masked', severity: 'ok', source: 'browser', title: 'GPU hidden' },
        { experiment: 'network', id: 'dns-resolver', severity: 'info', source: 'server', title: 'resolver' },
      ],
    })
    const c = compareRuns(b, a)
    expect(c.newFindings.map((f) => f.id)).toEqual(['webgl-masked'])
    expect(c.goneFindings.map((f) => f.id)).toEqual(['webgl-unmasked'])
    expect(c.caveats.join(' ')).toMatch(/ran in only one of the two runs \(network\)/)
  })

  it('marks findings that also change between before and control', () => {
    const t = (id) => ({ experiment: 'timing', id, severity: 'info', source: 'inferred', title: id })
    const exp = { experiments: ['timing'] }
    const b = run([], { ...exp, flags: [t('cache-sniff-inconclusive')] })
    const ctl = run([], { ...exp, flags: [t('cache-sniff')] })
    const a = run([], { ...exp, flags: [t('cache-sniff'), t('timer-rfp')] })
    const c = compareRuns(b, a, ctl)
    expect(c.newFindings.map((f) => [f.id, f.noisy])).toEqual([
      ['cache-sniff', true],
      ['timer-rfp', false],
    ])
    expect(c.goneFindings.map((f) => [f.id, f.noisy])).toEqual([['cache-sniff-inconclusive', true]])
  })
})

describe('linkability', () => {
  const corr = (components) => ({ fingerprint: Object.values(components).join('').slice(0, 64).padEnd(64, '0'), components })
  it('reports linked, partial, unlinked and unknown', () => {
    const a = corr({ canvas: D('a'), fonts: D('b') })
    expect(linkability(run([], { correlation: a }), run([], { correlation: a })).status).toBe('linked')
    const p = linkability(run([], { correlation: a }), run([], { correlation: corr({ canvas: D('c'), fonts: D('b') }) }))
    expect(p).toMatchObject({ status: 'partial', matching: ['fonts'], differing: ['canvas'] })
    expect(linkability(run([], { correlation: a }), run([], { correlation: corr({ canvas: D('c'), fonts: D('d') }) })).status).toBe('unlinked')
    expect(linkability(run([]), run([], { correlation: a })).status).toBe('unknown')
  })
})

describe('summarise', () => {
  it('states only what the comparison found', () => {
    const same = run([['timezone', 'exposed', D('1')]])
    expect(summarise(compareRuns(same, { ...same, id: 'run-x-abcdef' }))).toBe('No compared signal changed status or value.')
  })
})

describe('browserFamily', () => {
  it('recognises common browsers and returns null otherwise', () => {
    expect(browserFamily('Mozilla/5.0 (X11; Linux x86_64; rv:156.0) Gecko/20100101 Firefox/156.0')).toBe('Firefox')
    expect(browserFamily('Mozilla/5.0 AppleWebKit/537.36 Chrome/140.0 Safari/537.36 Edg/140.0')).toBe('Edge')
    expect(browserFamily('Mozilla/5.0 Version/18.0 Safari/605.1.15')).toBe('Safari')
    expect(browserFamily('curl/8')).toBe(null)
  })
})
