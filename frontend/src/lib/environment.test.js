import { describe, expect, it } from 'vitest'
import { collectEnvironment, describeEnvironment } from './environment'

const FF = 'Mozilla/5.0 (X11; Linux x86_64; rv:156.0) Gecko/20100101 Firefox/156.0'
const CHROMIUM_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36'

describe('describeEnvironment', () => {
  it('identifies Firefox from the User-Agent', () => {
    expect(describeEnvironment({ userAgent: FF, brands: null, braveApi: false, webdriver: false })).toMatchObject({ browser: 'Firefox', version: '156', engine: 'Gecko', os: 'Linux', label: 'Firefox 156', automated: false })
  })

  it('identifies Brave by navigator.brave even though its User-Agent looks like Chrome', () => {
    const env = { userAgent: CHROMIUM_UA, brands: [{ brand: 'Chromium', version: '158' }, { brand: 'Not.A/Brand', version: '99' }], braveApi: true, webdriver: false }
    const d = describeEnvironment(env)
    expect(d).toMatchObject({ browser: 'Brave', version: '158', engine: 'Blink' })
    expect(d.basis.join(' ')).toMatch(/navigator\.brave/)
  })

  it('distinguishes Chrome, Edge and plain Chromium by Client Hints brands', () => {
    const b = (brands) => describeEnvironment({ userAgent: CHROMIUM_UA, brands: brands.map(([brand, version]) => ({ brand, version })), braveApi: false }).browser
    expect(b([['Google Chrome', '158'], ['Chromium', '158']])).toBe('Chrome')
    expect(b([['Microsoft Edge', '158'], ['Chromium', '158']])).toBe('Edge')
    expect(b([['Chromium', '158'], ['Not.A/Brand', '99']])).toBe('Chromium')
  })

  it('does not guess when a Chromium-based browser cannot be named', () => {
    const d = describeEnvironment(null, CHROMIUM_UA)
    expect(d.browser).toBe('Chromium-based (not identified)')
    expect(d.basis.join(' ')).toMatch(/Older run/)
  })

  it('flags headless Chrome as automated', () => {
    expect(describeEnvironment({ userAgent: CHROMIUM_UA.replace('Chrome/', 'HeadlessChrome/'), webdriver: false }).automated).toBe(true)
  })
})

describe('collectEnvironment', () => {
  it('records the browser self-report, and unknown when the Brave API fails', async () => {
    const env = await collectEnvironment({ userAgent: 'UA', webdriver: true, brave: { isBrave: () => Promise.reject(new Error('x')) } })
    expect(env).toEqual({ userAgent: 'UA', brands: null, uaPlatform: null, mobile: null, braveApi: null, webdriver: true })
  })
})
