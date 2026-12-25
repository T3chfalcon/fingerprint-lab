import { describe, expect, it } from 'vitest'
import { unavailable } from './availability'
import { signal } from './entropy'
import { LIMITS, STORAGE_KEY, buildRun, exportFile, loadRuns, mergeRuns, parseFile, redactAddresses, runScores, storeRuns, validateRun } from './runs'

function memoryStorage(initial = {}) {
  const data = { ...initial }
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = String(v)
    },
    removeItem: (k) => {
      delete data[k]
    },
    data,
  }
}

async function sampleRun(overrides = {}) {
  const derived = {
    hardware: {
      signals: [signal('userAgent', 'User-Agent', 'Mozilla/5.0 Firefox/156.0'), signal('timezone', 'Timezone', 'Europe/London'), signal('deviceMemory', 'Memory class (GB)', unavailable('Chromium-only'))],
      flags: [{ id: 'fonts-many', severity: 'warning', source: 'inferred', title: '40 non-default fonts detectable' }],
    },
    network: {
      signals: [signal('webrtcPublic', 'WebRTC public IP address', '203.0.113.7')],
      flags: [{ id: 'dns-resolver', severity: 'info', source: 'server', title: 'Your DNS resolver: 198.51.100.2' }],
    },
    timing: { signals: [], flags: [] },
  }
  const results = {
    hardware: { status: 'done', data: {} },
    network: { status: 'done', data: { server: { client_ip: '203.0.113.7', client_ip_scope: 'public' }, dns: { queries: [{ resolver_ip: '198.51.100.2', ecs: null }] } } },
    timing: { status: 'idle' },
  }
  return buildRun({ name: 'Before', role: 'before', results, derived, correlation: null, scores: null, ...overrides })
}

describe('buildRun', () => {
  it('stores only experiments that finished, with a digest for every readable signal', async () => {
    const run = await sampleRun()
    expect(run.experiments).toEqual(['hardware', 'network'])
    const tz = run.signals.find((s) => s.id === 'timezone')
    expect(tz.value).toBe('Europe/London')
    expect(tz.digest).toMatch(/^[0-9a-f]{64}$/)
    expect(run.signals.find((s) => s.id === 'deviceMemory')).toMatchObject({ status: 'restricted', digest: null, reason: 'Chromium-only' })
  })

  it('never stores IP addresses as text', async () => {
    const run = await sampleRun()
    const text = JSON.stringify(run)
    expect(text).not.toContain('203.0.113.7')
    expect(text).not.toContain('198.51.100.2')
    expect(run.signals.find((s) => s.id === 'webrtcPublic')).toMatchObject({ value: null, withheld: true })
    expect(run.network.clientIp).toMatch(/^[0-9a-f]{64}$/)
    expect(run.network.ecs).toBe(false)
  })

  it('produces a run that passes its own validation', async () => {
    const run = await sampleRun()
    expect(validateRun(JSON.parse(JSON.stringify(run)))).toEqual(run)
  })

  it('recomputes scores from stored signals', async () => {
    const s = runScores(await sampleRun())
    expect(s.complexity.total).toBe(4)
    expect(s.uniqueness.conservativeBits).toBeGreaterThan(0)
  })
})

describe('redactAddresses', () => {
  it('removes IPv4 and IPv6 addresses', () => {
    expect(redactAddresses('resolver 192.0.2.1 and 2001:db8::1 and fe80::1')).toBe('resolver [address] and [address] and [address]')
    expect(redactAddresses('HSTS identifier recovered: 0x3fa9c1')).toBe('HSTS identifier recovered: [identifier]')
  })
})

describe('file import', () => {
  it('round-trips through export and marks runs as imported', async () => {
    const run = await sampleRun()
    const { runs, errors } = parseFile(exportFile([run]))
    expect(errors).toEqual([])
    expect(runs[0]).toEqual({ ...run, imported: true })
  })

  it('rejects files that are not runs files', () => {
    expect(() => parseFile('{"hello":1}')).toThrow(/not a Fingerprint Lab runs file/)
    expect(() => parseFile('not json')).toThrow(/not valid JSON/)
    expect(() => parseFile(JSON.stringify({ format: 'fingerprint-lab-runs', version: 99, runs: [] }))).toThrow(/Unsupported file version/)
    expect(() => parseFile('x'.repeat(LIMITS.maxFileBytes + 1))).toThrow(/larger than/)
  })

  it('reports invalid runs by name instead of dropping them silently', async () => {
    const good = await sampleRun()
    const bad = { ...good, id: 'other-run-1', name: 'Tampered', signals: [{ ...good.signals[0], status: 'invisible' }] }
    const { runs, errors } = parseFile(exportFile([good, bad]))
    expect(runs).toHaveLength(1)
    expect(errors[0]).toMatch(/Run 2 \(“Tampered”\) was skipped: signal 1 status has an unknown value/)
  })

  it('drops unknown fields and redacts addresses smuggled into findings', async () => {
    const run = await sampleRun()
    const tampered = { ...run, extra: '<script>', flags: [{ ...run.flags[0], title: 'leak 10.0.0.5', html: 'x' }] }
    const v = validateRun(tampered)
    expect(v.extra).toBeUndefined()
    expect(v.flags[0]).toEqual({ ...run.flags[0], title: 'leak [address]' })
  })

  it('keeps existing runs when an import contains the same id', async () => {
    const run = await sampleRun()
    const { runs, added, duplicates } = mergeRuns([run], [{ ...run, name: 'changed' }])
    expect(runs).toHaveLength(1)
    expect(runs[0].name).toBe('Before')
    expect([added, duplicates]).toEqual([0, 1])
  })
})

describe('storage', () => {
  it('saves and loads runs', async () => {
    const store = memoryStorage()
    const run = await sampleRun()
    storeRuns(store, [run])
    expect(loadRuns(store)).toEqual({ runs: [run], available: true, error: null })
    storeRuns(store, [])
    expect(store.data[STORAGE_KEY]).toBeUndefined()
  })

  it('explains blocked storage instead of failing silently', () => {
    const blocked = {
      getItem: () => {
        throw new DOMException('denied', 'SecurityError')
      },
    }
    const r = loadRuns(blocked)
    expect(r.available).toBe(false)
    expect(r.error).toMatch(/Browser storage is blocked/)
    expect(loadRuns(null).available).toBe(false)
  })

  it('reports unreadable stored data', () => {
    expect(loadRuns(memoryStorage({ [STORAGE_KEY]: '{oops' })).error).toMatch(/could not be read/)
  })
})
