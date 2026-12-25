/**
 * The collection environment of a saved run: which browser, version, engine
 * and operating system produced it.
 *
 * Everything here is the browser's own self-report (User-Agent, User-Agent
 * Client Hints, Brave's `navigator.brave` API). Protections can change these
 * reports, so the interface always shows what each conclusion is based on.
 */

/** Read at save time, in the browser. Never sent anywhere. */
export async function collectEnvironment(nav = globalThis.navigator) {
  const uad = nav?.userAgentData
  let braveApi = null
  try {
    braveApi = nav?.brave && typeof nav.brave.isBrave === 'function' ? Boolean(await nav.brave.isBrave()) : false
  } catch {
    braveApi = null // the API exists but failed: unknown, not "not Brave"
  }
  return {
    userAgent: String(nav?.userAgent || ''),
    brands: Array.isArray(uad?.brands) ? uad.brands.map((b) => ({ brand: String(b.brand), version: String(b.version) })) : null,
    uaPlatform: uad?.platform != null ? String(uad.platform) : null,
    mobile: typeof uad?.mobile === 'boolean' ? uad.mobile : null,
    braveApi,
    webdriver: nav?.webdriver === true,
  }
}

const brand = (env, name) => env.brands?.find((b) => b.brand === name)
const uaVersion = (ua, token) => ua.match(new RegExp(`${token}/(\\d+)`))?.[1] || null

function detectOs(ua, uaPlatform) {
  if (/Android/.test(ua)) return 'Android'
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS / iPadOS'
  if (/CrOS/.test(ua)) return 'ChromeOS'
  if (/Windows NT/.test(ua)) return 'Windows'
  if (/Mac OS X|Macintosh/.test(ua)) return 'macOS'
  if (/Linux|X11/.test(ua)) return 'Linux'
  return uaPlatform || null
}

/**
 * Turn a recorded environment into a readable description, with the basis of each part.
 * @param {object|null} env   run.environment (null for runs saved before Milestone 5)
 * @param {string|null} fallbackUa  the stored User-Agent signal, for older runs
 */
export function describeEnvironment(env, fallbackUa = null) {
  const e = env || { userAgent: fallbackUa || '', brands: null, uaPlatform: null, mobile: null, braveApi: null, webdriver: null }
  const ua = e.userAgent || ''
  const basis = []
  let engine = null
  if (/Firefox\//.test(ua)) engine = 'Gecko'
  else if (/Chrome\/|Chromium\//.test(ua)) engine = 'Blink'
  else if (/AppleWebKit\//.test(ua) && /Safari\//.test(ua)) engine = 'WebKit'

  let browser = null
  let version = null
  if (e.braveApi === true || brand(e, 'Brave')) {
    browser = 'Brave'
    version = brand(e, 'Brave')?.version || uaVersion(ua, 'Chrome')
    basis.push(e.braveApi === true ? 'Brave identified by navigator.brave' : 'Brave identified by its Client Hints brand')
  } else if (brand(e, 'Microsoft Edge') || /Edg\//.test(ua)) {
    browser = 'Edge'
    version = brand(e, 'Microsoft Edge')?.version || uaVersion(ua, 'Edg')
  } else if (brand(e, 'Google Chrome')) {
    browser = 'Chrome'
    version = brand(e, 'Google Chrome').version
  } else if (/Firefox\//.test(ua)) {
    browser = 'Firefox'
    version = uaVersion(ua, 'Firefox')
  } else if (engine === 'Blink') {
    if (brand(e, 'Chromium')) {
      browser = 'Chromium'
      version = brand(e, 'Chromium').version
      basis.push('Chromium identified by its Client Hints brands (no Chrome, Edge or Brave brand)')
    } else {
      browser = 'Chromium-based (not identified)'
      version = uaVersion(ua, 'Chrome')
      basis.push('No Client Hints brands were recorded, so the Chromium-based browser cannot be named')
    }
  } else if (engine === 'WebKit') {
    browser = 'Safari'
    version = uaVersion(ua, 'Version')
  }
  if (engine === 'Blink' && browser !== 'Chromium-based (not identified)') basis.push(`Chromium base version ${uaVersion(ua, 'Chrome') || 'unknown'}`)

  const os = detectOs(ua, e.uaPlatform)
  const automated = e.webdriver === true || /HeadlessChrome/.test(ua)
  if (!env) basis.push('Older run: browser and OS inferred from the saved User-Agent only')
  else basis.push('Browser and OS from the User-Agent, which some protections change')

  return {
    browser,
    version,
    engine,
    os,
    mobile: e.mobile ?? (/Mobile|Android|iPhone/.test(ua) || null),
    automated: e.webdriver == null && !/HeadlessChrome/.test(ua) ? null : automated,
    label: browser ? `${browser}${version ? ` ${version}` : ''}` : 'Unknown browser',
    basis,
  }
}
