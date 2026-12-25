import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { parseFile } from '../lib/runs'
import { useSavedRuns } from '../lib/useSavedRuns'
import { ComparePage } from './ComparePage'

// A real file exported by the Milestone 4 validation run (format version 1, no environment records).
const V1_FILE = readFileSync(resolve(process.cwd(), '../docs/observations/defence-runs-2026-12-25.json'), 'utf8')

function memoryStorage() {
  const data = {}
  return { getItem: (k) => data[k] ?? null, setItem: (k, v) => (data[k] = String(v)), removeItem: (k) => delete data[k], data }
}

const EMPTY = { hsts: { signals: [], flags: [] }, timing: { signals: [], flags: [] }, network: { signals: [], flags: [] }, rendering: { signals: [], flags: [] }, hardware: { signals: [], flags: [] } }

function Harness({ storage }) {
  const saved = useSavedRuns(storage)
  return <ComparePage results={{}} derived={EMPTY} correlation={null} scores={null} runAll={() => {}} runningAll={false} saved={saved} />
}

async function importText(text, name = 'runs.json') {
  const input = screen.getByTestId('import-input')
  await act(async () => fireEvent.change(input, { target: { files: [new File([text], name, { type: 'application/json' })] } }))
}

function choose(label, optionText) {
  const select = screen.getByLabelText(label)
  const option = [...select.options].find((o) => o.text.startsWith(optionText))
  fireEvent.change(select, { target: { value: option.value } })
}

describe('Browser Comparison', () => {
  it('imports a version 1 file and compares a browser with itself as a same-browser comparison', async () => {
    render(<Harness storage={memoryStorage()} />)
    await importText(V1_FILE)
    expect(screen.getByText(/Imported 3 run/)).toBeTruthy()
    choose('Browser A', 'Firefox (default) — before')
    choose('Browser B', 'Firefox (default) — control')
    const view = screen.getByTestId('browser-comparison')
    expect(within(view).getByText(/same-browser comparison/)).toBeTruthy()
    expect(within(view).getAllByText(/Older run: browser and OS inferred from the saved User-Agent only/).length).toBeGreaterThan(0)
    expect(within(view).getByText(/0 of \d+ compared signals differ/)).toBeTruthy()
  })

  it('shows protection and environment differences separately, with a repeat run', async () => {
    render(<Harness storage={memoryStorage()} />)
    await importText(V1_FILE)
    choose('Browser A', 'Firefox (default) — before')
    choose('Browser B', 'Firefox (privacy.resistFingerprinting) — after')
    choose('Repeat run of A (optional)', 'Firefox (default) — control')
    const view = screen.getByTestId('browser-comparison')
    expect(within(view).getAllByText('Measured protection').length).toBeGreaterThan(0)
    expect(within(view).getAllByText('Environment or reported value').length).toBeGreaterThan(0)
    expect(within(view).queryByText(/No repeat runs selected/)).toBeNull()
  })

  it('refuses the same run twice', async () => {
    render(<Harness storage={memoryStorage()} />)
    await importText(V1_FILE)
    choose('Browser A', 'Firefox (default) — before')
    choose('Browser B', 'Firefox (default) — before')
    expect(screen.getByText(/The same run is chosen twice/)).toBeTruthy()
    expect(screen.queryByTestId('browser-comparison')).toBeNull()
  })
})

describe('manipulated import files', () => {
  const base = JSON.parse(V1_FILE)
  const withRun = (patch) => JSON.stringify({ ...base, runs: [{ ...base.runs[0], ...patch }] })

  it.each([
    ['an oversized value', { signals: [{ ...base.runs[0].signals[0], value: 'x'.repeat(5000) }] }, /longer than 2000/],
    ['a fake digest', { signals: [{ ...base.runs[0].signals[0], digest: 'not-a-hash' }] }, /SHA-256 hex digest/],
    ['an unknown unavailability kind', { signals: [{ ...base.runs[0].signals[0], status: 'restricted', kind: 'hacked' }] }, /kind has an unknown value/],
    ['a non-integer method version', { methodVersion: 4.5 }, /methodVersion/],
    ['an environment that is a list', { environment: [] }, /environment must be an object/],
    ['a duplicated signal', { signals: [base.runs[0].signals[0], base.runs[0].signals[0]] }, /appears twice/],
  ])('rejects a run with %s', (_, patch, message) => {
    const { runs, errors } = parseFile(withRun(patch))
    expect(runs).toHaveLength(0)
    expect(errors[0]).toMatch(message)
  })

  it('does not let a "__proto__" component name change object prototypes', () => {
    const run = { ...base.runs[0], correlation: { fingerprint: 'a'.repeat(64), components: JSON.parse(`{"__proto__": "${'b'.repeat(64)}"}`) } }
    const { runs } = parseFile(JSON.stringify({ ...base, runs: [run] }))
    expect({}.polluted).toBeUndefined()
    expect(Object.getPrototypeOf(runs[0].correlation.components)).toBe(Object.prototype)
  })

  it('shows an error in the page for a file that is not JSON', async () => {
    render(<Harness storage={memoryStorage()} />)
    await importText('{"format": "fingerprint-lab-runs", "version": 2, "runs": [')
    expect(screen.getByText(/not valid JSON/)).toBeTruthy()
  })
})
