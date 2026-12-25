import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { unavailable } from '../lib/availability'
import { KVTable, SourceTag } from './ui'

describe('KVTable', () => {
  it('shows an unavailable value with its reason instead of a number', () => {
    render(<KVTable rows={[['Memory class', unavailable('navigator.deviceMemory: Chromium-only API')], ['Touch points', 0]]} />)
    expect(screen.getByText('Unavailable — navigator.deviceMemory: Chromium-only API')).toBeTruthy()
    // A real zero is still shown as a real zero.
    expect(screen.getByText('0')).toBeTruthy()
  })
})

describe('SourceTag', () => {
  it.each([
    ['browser', 'Browser-measured'],
    ['server', 'Server-observed'],
    ['simulated', 'Simulated'],
    ['inferred', 'Inferred'],
  ])('%s renders "%s"', (kind, label) => {
    render(<SourceTag kind={kind} />)
    expect(screen.getByText(label)).toBeTruthy()
  })
})
