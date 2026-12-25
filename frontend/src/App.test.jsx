import { useState } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { ReidentificationPanel } from './components/ReidentificationPanel'

function jsonResponse(body, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn((url) => {
      if (String(url).endsWith('/api/health')) return jsonResponse({ status: 'ok', version: 'test', features: {} })
      if (String(url).endsWith('/api/hsts/config'))
        return jsonResponse({ bits: 24, marker_label: 'm', labels: [], max_age: 60, live: { enabled: false, base_domain: null }, simulation: { enabled: true, domain: 'hsts.lab.test' } })
      return jsonResponse({ detail: 'not mocked' }, 500)
    }),
  )
})

async function go(hash) {
  await act(async () => {
    window.location.hash = hash
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })
}

describe('navigation', () => {
  it('shows all seven sections in the sidebar', async () => {
    render(<App />)
    const nav = screen.getAllByRole('navigation', { name: 'Sections' })[0]
    for (const label of ['Overview', 'Experiments', 'Defence Lab', 'Browser Comparison', 'Research Reports', 'Methodology', 'About & Privacy']) {
      expect(within(nav).getAllByText(label).length).toBeGreaterThan(0)
    }
    expect(await screen.findByText('Server connected')).toBeTruthy()
  })

  it('explains HSTS before the experiment is run', async () => {
    render(<App />)
    await go('#/experiments/hsts')
    expect(screen.getByRole('heading', { level: 1, name: 'HSTS Supercookie' })).toBeTruthy()
    expect(screen.getByText(/HSTS \(HTTP Strict Transport Security\) is a security feature/)).toBeTruthy()
    expect(screen.getByText('What leaves your browser')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Run experiment' })).toBeTruthy()
  })

  it('opens the Research Reports section without inventing results', async () => {
    render(<App />)
    await go('#/reports')
    expect(screen.getByRole('heading', { level: 1, name: 'Turn your results into a report' })).toBeTruthy()
    expect(screen.getByText(/No saved runs yet. Save or import runs first/)).toBeTruthy()
  })

  it('shows a not-found page for unknown experiments', async () => {
    render(<App />)
    await go('#/experiments/does-not-exist')
    expect(screen.getByText('Page not found')).toBeTruthy()
  })

  it('leaves the STUN request switched off by default', async () => {
    render(<App />)
    await go('#/experiments/network')
    expect(screen.getByRole('checkbox', { name: 'Include the STUN request' }).checked).toBe(false)
  })

  it('reports an unreachable server instead of hiding it', async () => {
    fetch.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')))
    render(<App />)
    expect(await screen.findByText(/The lab’s server is unreachable/)).toBeTruthy()
  })
})

function Harness({ correlation }) {
  const [result, setResult] = useState(null)
  return <ReidentificationPanel correlation={correlation} result={result} onResult={setResult} />
}

describe('re-identification consent', () => {
  const correlation = {
    fingerprint: 'a'.repeat(64),
    components: { canvas: 'b'.repeat(64) },
    included: [{ key: 'canvas', label: 'Canvas 2D drawing' }],
    skipped: [],
  }

  it('sends nothing until the user consents and presses the button', async () => {
    fetch.mockImplementation(() => jsonResponse({ seen_before: false, visits: 1, first_seen: 1, last_seen: 1, known_profiles: 1, component_collisions: {}, comparison: null }))
    render(<Harness correlation={correlation} />)
    const button = screen.getByRole('button', { name: 'Send hashes and check' })
    expect(button.disabled).toBe(true)
    expect(fetch).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('checkbox'))
    await act(async () => fireEvent.click(button))
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe('/api/beacon')
    expect(JSON.parse(init.body)).toEqual({ fingerprint: correlation.fingerprint, components: correlation.components })
    expect(await screen.findByText(/Not recognised/)).toBeTruthy()
  })

  it('does not offer the check before measurements exist', () => {
    render(<Harness correlation={null} />)
    expect(screen.queryByRole('button', { name: 'Send hashes and check' })).toBeNull()
  })
})

describe('re-identification results', () => {
  const correlation = {
    fingerprint: 'c'.repeat(64),
    components: { canvas: 'b'.repeat(64), fonts: 'd'.repeat(64) },
    included: [
      { key: 'canvas', label: 'Canvas 2D drawing (pixels)' },
      { key: 'fonts', label: 'Detectable fonts' },
    ],
    skipped: [],
  }

  it('shows which signals matched and which changed in a partial match', async () => {
    fetch.mockImplementation(() =>
      jsonResponse({ seen_before: false, visits: 1, first_seen: 1, last_seen: 1, known_profiles: 2, component_collisions: {}, comparison: { matching: ['fonts'], differing: ['canvas'], only_now: [], only_before: [], seen_seconds_ago: 120 } }),
    )
    render(<Harness correlation={correlation} />)
    fireEvent.click(screen.getByRole('checkbox'))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send hashes and check' })))
    expect(await screen.findByText(/shares 1 of 2 signals/)).toBeTruthy()
    expect(screen.getByText('Matched (1)').nextSibling.textContent).toBe('Detectable fonts')
    expect(screen.getByText('Changed (1)').nextSibling.textContent).toBe('Canvas 2D drawing (pixels)')
  })

  it('deletes stored hashes on request', async () => {
    fetch.mockImplementation((url, init) => (init?.method === 'DELETE' ? jsonResponse({ deleted: true }) : jsonResponse({}, 500)))
    render(<Harness correlation={correlation} />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Delete my stored hashes' })))
    expect(fetch.mock.calls[0][0]).toBe(`/api/beacon/${'c'.repeat(64)}`)
    expect(screen.getByText(/no longer holds this fingerprint/)).toBeTruthy()
  })
})
