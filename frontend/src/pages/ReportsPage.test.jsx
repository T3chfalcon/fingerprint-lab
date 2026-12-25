import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSavedRuns } from '../lib/useSavedRuns'
import { ReportsPage } from './ReportsPage'

const FILE = readFileSync(resolve(process.cwd(), '../docs/observations/browser-comparison-runs-2026-12-25.json'), 'utf8')

function memoryStorage() {
  const data = {}
  return { getItem: (k) => data[k] ?? null, setItem: (k, v) => (data[k] = String(v)), removeItem: (k) => delete data[k] }
}

function Harness() {
  const saved = useSavedRuns(memoryStorage())
  return <ReportsPage saved={saved} />
}

async function importRuns() {
  const input = screen.getByTestId('import-input')
  await act(async () => fireEvent.change(input, { target: { files: [new File([FILE], 'runs.json', { type: 'application/json' })] } }))
}

function choose(label, start) {
  const select = screen.getByLabelText(label)
  fireEvent.change(select, { target: { value: [...select.options].find((o) => o.text.startsWith(start)).value } })
}

afterEach(() => vi.restoreAllMocks())

describe('Research Reports', () => {
  it('generates a redacted browser-comparison report and exports PDF and JSON', async () => {
    render(<Harness />)
    await importRuns()
    fireEvent.click(screen.getByRole('radio', { name: 'A comparison of two browsers' }))
    const generate = screen.getByRole('button', { name: 'Generate report' })
    expect(generate.disabled).toBe(true)
    choose('Browser A', 'Firefox (default) — session 1')
    choose('Browser B', 'Brave (default Shields) — session 1')
    fireEvent.click(generate)

    const report = screen.getByRole('article', { name: 'Report' })
    expect(within(report).getByRole('heading', { level: 1, name: 'Browser comparison: Firefox 156 and Brave 158' })).toBeTruthy()
    expect(within(report).getByText(/Identifying values are left out/)).toBeTruthy()
    expect(within(report).queryByText(/redacted timezone/)).toBeNull()
    expect(within(report).getByText(/Browsers are not ranked/)).toBeTruthy()

    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: 'Save as PDF' }))
    expect(print).toHaveBeenCalledOnce()

    let blob
    globalThis.URL.createObjectURL = vi.fn((b) => ((blob = b), 'blob:x'))
    globalThis.URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: 'Download JSON' }))
    const json = JSON.parse(await blob.text())
    expect(json).toMatchObject({ format: 'fingerprint-lab-report', type: 'browsers', redacted: true })
    expect(json.runs).toHaveLength(2)
  })

  it('includes values only when redaction is switched off, and says so', async () => {
    render(<Harness />)
    await importRuns()
    choose('Run', 'Firefox (default) — session 1')
    fireEvent.click(screen.getByRole('checkbox', { name: /Leave out identifying values/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Generate report' }))
    const report = screen.getByRole('article', { name: 'Report' })
    expect(within(report).getByText(/Treat it as personal data/)).toBeTruthy()
    expect(within(report).getAllByText('[redacted timezone]').length).toBeGreaterThan(0)
  })

  it('refuses the same run twice', async () => {
    render(<Harness />)
    await importRuns()
    fireEvent.click(screen.getByRole('radio', { name: 'A protection test (Defence Lab)' }))
    choose('Before', 'Firefox (default) — session 1')
    choose('After', 'Firefox (default) — session 1')
    expect(screen.getByText(/The same run is chosen twice/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Generate report' }).disabled).toBe(true)
  })
})
