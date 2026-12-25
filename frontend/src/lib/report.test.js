import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildReport, reportJson } from './report'
import { parseFile } from './runs'

// Real runs saved by the validation script (Milestones 4 and 5).
const load = (f) => parseFile(readFileSync(resolve(process.cwd(), '../docs/observations', f), 'utf8')).runs
const DEF = load('defence-runs-2026-12-25.json')
const CMP = load('browser-comparison-runs-2026-12-25.json')
const byName = (runs, start) => runs.find((r) => r.name.startsWith(start))
const ffDefault = byName(CMP, 'Firefox (default) — session 1')
const brave = byName(CMP, 'Brave (default Shields) — session 1')

describe('buildReport', () => {
  it('reports a single run with its environment, exposure and every signal', () => {
    const r = buildReport({ type: 'run', runs: { main: ffDefault }, redact: false, now: new Date('2026-12-25T12:00:00Z') })
    expect(r).toMatchObject({ format: 'fingerprint-lab-report', version: 1, generatedAt: '2026-12-25T12:00:00.000Z', type: 'run', title: 'Fingerprinting report: Firefox 156' })
    expect(r.runs[0].environment).toMatchObject({ browser: 'Firefox', version: '156', engine: 'Gecko', os: 'Linux', automated: true, deviceLabel: 'test machine (headless)' })
    expect(r.runs[0].signals).toHaveLength(ffDefault.signals.length)
    expect(r.runs[0].signals.find((s) => s.label === 'Memory class (GB)').unavailableBecause).toMatch(/^not implemented: /)
    expect(r.runs[0].exposure.entropyBits).toEqual({ low: 17.9, high: 37.9 })
    expect(r.limitations.join(' ')).toMatch(/automated or headless/)
  })

  it('never contains digests, fingerprint hashes or IP addresses', () => {
    for (const redact of [true, false]) {
      const text = reportJson(buildReport({ type: 'browsers', runs: { a: ffDefault, b: brave }, redact }))
      expect(text).not.toMatch(/[0-9a-f]{64}/)
      expect(text).not.toMatch(/\b(?:\d{1,3}\.){3}\d{1,3}\b(?!.*Safari)/)
      expect(text).not.toContain(ffDefault.correlation.fingerprint.slice(0, 16))
    }
  })

  it('leaves out identifying values when redaction is on', () => {
    const text = reportJson(buildReport({ type: 'browsers', runs: { a: ffDefault, b: brave }, redact: true }))
    for (const v of ['[redacted timezone]', 'Mozilla/5.0', 'test machine', 'Intel(R) HD Graphics', '1366×768', '29f1be05ff05']) expect(text).not.toContain(v)
    const redacted = buildReport({ type: 'run', runs: { main: ffDefault }, redact: true })
    expect(redacted.runs[0].signals.every((s) => s.value === null)).toBe(true)
    expect(redacted.runs[0].environment.browser).toBe('Firefox') // the browser itself is still named
  })

  it('reports a protection test with its control and caveats', () => {
    const [before, control, after] = ['Firefox (default) — before', 'Firefox (default) — control', 'Firefox (privacy.resistFingerprinting) — after'].map((n) => byName(DEF, n))
    const r = buildReport({ type: 'defence', runs: { before, after, control }, redact: true })
    expect(r.runs.map((x) => x.ref)).toEqual(['Before', 'After', 'Control'])
    expect(r.comparison.control).toBe(true)
    expect(r.comparison.counts['Now randomized']).toBe(3)
    expect(r.comparison.findingsAppeared.find((f) => /better than chance/.test(f.title)).alsoInControl).toBe(true)
    expect(r.limitations.join(' ')).toMatch(/device pixel ratio differs/)
  })

  it('reports a browser comparison with fairness checks and no ranking', () => {
    const r = buildReport({ type: 'browsers', runs: { a: ffDefault, b: brave, repeatB: byName(CMP, 'Brave (default Shields) — session 2') }, redact: false })
    expect(r.comparison.fairness.find((f) => f.check === 'Browser engine')).toMatchObject({ a: 'Gecko', b: 'Blink', status: 'different' })
    expect(r.limitations.join(' ')).toMatch(/Browsers are not ranked/)
    expect(r.limitations.join(' ')).toMatch(/differ in: browser engine, browser, major version/)
    // Apart from the disclaimers that say ranking is impossible, nothing compares the browsers' privacy.
    const claims = reportJson(r).replace(/(cannot|does not) show that (one|either) browser is more private[^."]*/g, '')
    expect(claims).not.toMatch(/more private|less private|safer than|better than (?!chance)|worse than/)
  })

  it('refuses to build a report with a required run missing', () => {
    expect(() => buildReport({ type: 'defence', runs: { before: ffDefault, after: null } })).toThrow(/Choose every required run/)
  })

  it('keeps an HSTS identifier out of findings', () => {
    const run = { ...ffDefault, flags: [{ experiment: 'hsts', id: 'hsts-id', severity: 'critical', source: 'server', title: 'HSTS identifier recovered: 0xabc123' }] }
    expect(reportJson(buildReport({ type: 'run', runs: { main: run }, redact: false }))).not.toContain('abc123')
  })
})
