import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { unavailable } from '../lib/availability'
import { signal } from '../lib/entropy'
import { STORAGE_KEY, exportFile } from '../lib/runs'
import { useSavedRuns } from '../lib/useSavedRuns'
import { DefencePage } from './DefencePage'

function memoryStorage() {
  const data = {}
  return { getItem: (k) => data[k] ?? null, setItem: (k, v) => (data[k] = String(v)), removeItem: (k) => delete data[k], data }
}

const results = { hardware: { status: 'done', data: {} } }
const derivedWith = (memory) => ({
  hsts: { signals: [], flags: [] },
  timing: { signals: [], flags: [] },
  network: { signals: [], flags: [] },
  rendering: { signals: [], flags: [] },
  hardware: { signals: [signal('userAgent', 'User-Agent', 'Mozilla/5.0 Firefox/156.0'), signal('deviceMemory', 'Memory class (GB)', memory)], flags: [] },
})

/** Saving hashes values with Web Crypto, so wait for the confirmation. */
async function save(role) {
  fireEvent.click(screen.getByRole('button', { name: `Save as “${role}”` }))
  await screen.findByText(new RegExp(`Saved “.*${role}”`))
}

function Harness({ storage, derived }) {
  const saved = useSavedRuns(storage)
  return <DefencePage results={results} derived={derived} correlation={null} scores={null} runAll={() => {}} runningAll={false} saved={saved} />
}

describe('Defence Lab', () => {
  it('saves a before and an after run locally and compares them', async () => {
    const storage = memoryStorage()
    const { rerender } = render(<Harness storage={storage} derived={derivedWith(8)} />)
    expect(screen.getByText(/1 of 5 experiments complete/)).toBeTruthy()

    await save('Before')
    expect(JSON.parse(storage.data[STORAGE_KEY])).toHaveLength(1)

    // The role moves on to "After" once a "Before" run exists for this protection.
    rerender(<Harness storage={storage} derived={derivedWith(unavailable('blocked by the test'))} />)
    await save('After')
    expect(JSON.parse(storage.data[STORAGE_KEY])).toHaveLength(2)

    const cmp = screen.getByTestId('comparison')
    expect(within(cmp).getByText('Now blocked')).toBeTruthy()
    expect(within(cmp).getByText(/1 signal\(s\) became protected \(1 blocked/)).toBeTruthy()
    expect(within(cmp).getByText(/No control run was chosen/)).toBeTruthy()
  })

  it('asks for confirmation before deleting all runs', async () => {
    const storage = memoryStorage()
    render(<Harness storage={storage} derived={derivedWith(8)} />)
    await save('Before')
    fireEvent.click(screen.getByRole('button', { name: 'Delete all' }))
    expect(storage.data[STORAGE_KEY]).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete all' }))
    expect(storage.data[STORAGE_KEY]).toBeUndefined()
    expect(screen.getByText('No saved runs yet.')).toBeTruthy()
  })

  it('imports an exported file and reports a bad one', async () => {
    const storage = memoryStorage()
    render(<Harness storage={storage} derived={derivedWith(8)} />)
    const input = screen.getByTestId('import-input')

    const bad = new File(['{"format":"something-else"}'], 'bad.json', { type: 'application/json' })
    await act(async () => fireEvent.change(input, { target: { files: [bad] } }))
    expect(screen.getByText(/not a Fingerprint Lab runs file/)).toBeTruthy()

    const run = {
      id: 'imported-run-1',
      name: 'From a private window',
      role: 'after',
      defenceId: 'private-window',
      note: '',
      createdAt: '2026-12-25T10:00:00.000Z',
      experiments: ['hardware'],
      signals: [{ id: 'timezone', label: 'Timezone', experiment: 'hardware', status: 'exposed', reason: null, value: 'UTC', withheld: false, digest: 'a'.repeat(64), source: 'browser' }],
      flags: [],
      network: null,
      correlation: null,
      reidentification: null,
    }
    const good = new File([exportFile([run])], 'runs.json', { type: 'application/json' })
    await act(async () => fireEvent.change(input, { target: { files: [good] } }))
    expect(screen.getByText('From a private window')).toBeTruthy()
    expect(screen.getByText(/Imported 1 run/)).toBeTruthy()
    expect(screen.getByText(/· imported/)).toBeTruthy()
  })

  it('keeps working when browser storage is blocked, and says so', async () => {
    const blocked = {
      getItem: () => {
        throw new DOMException('denied', 'SecurityError')
      },
    }
    render(<Harness storage={blocked} derived={derivedWith(8)} />)
    expect(screen.getByText(/Browser storage is blocked/)).toBeTruthy()
    await save('Before')
    expect(screen.getAllByText('Firefox: resistFingerprinting — Before').length).toBeGreaterThan(0)
  })
})
