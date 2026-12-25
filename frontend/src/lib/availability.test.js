import { describe, expect, it } from 'vitest'
import { fromError, isUnavailable, readProp, unavailable, withTimeout } from './availability'
import { signal } from './entropy'
import { fmtValue } from './format'

describe('readProp', () => {
  it('returns real values, including falsy ones, unchanged', () => {
    expect(readProp({ maxTouchPoints: 0 }, 'maxTouchPoints', 'x')).toBe(0)
    expect(readProp({ webdriver: false }, 'webdriver', 'x')).toBe(false)
  })

  it('marks missing properties as unavailable with the reason, never a fallback', () => {
    const v = readProp({}, 'deviceMemory', 'Chromium-only')
    expect(isUnavailable(v)).toBe(true)
    expect(v.reason).toBe('Chromium-only')
  })
})

describe('fromError', () => {
  it.each([
    ['NotAllowedError', 'denied'],
    ['SecurityError', 'blocked'],
    ['NotSupportedError', 'unsupported'],
    ['TypeError', 'error'],
  ])('%s -> %s', (name, kind) => {
    const e = new Error('nope')
    e.name = name
    expect(fromError(e, 'Test').kind).toBe(kind)
  })
})

describe('withTimeout', () => {
  it('rejects with a TimeoutError when the measurement hangs', async () => {
    await expect(withTimeout(new Promise(() => {}), 10, 'Rendering')).rejects.toMatchObject({ name: 'TimeoutError' })
  })

  it('passes through a value that arrives in time', async () => {
    await expect(withTimeout(Promise.resolve(42), 50, 'x')).resolves.toBe(42)
  })
})

describe('unavailable values downstream', () => {
  it('are shown with their reason', () => {
    expect(fmtValue(unavailable('not exposed'))).toBe('Unavailable: not exposed')
  })

  it('are counted as restricted and keep the reason', () => {
    const s = signal('deviceMemory', 'Memory', unavailable('Chromium-only'))
    expect(s.status).toBe('restricted')
    expect(s.reason).toBe('Chromium-only')
    expect(s.value).toBe('—')
  })
})
