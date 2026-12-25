import { fromError, isUnavailable, readProp, unavailable } from '../availability'
import { sha256Hex, stableStringify } from '../crypto'
import { detectFonts } from './fonts'

const MEDIA_QUERIES = {
  'prefers-color-scheme: dark': '(prefers-color-scheme: dark)',
  'prefers-reduced-motion': '(prefers-reduced-motion: reduce)',
  'prefers-contrast: more': '(prefers-contrast: more)',
  'prefers-reduced-transparency': '(prefers-reduced-transparency: reduce)',
  'forced-colors': '(forced-colors: active)',
  'inverted-colors': '(inverted-colors: inverted)',
  'color-gamut: p3': '(color-gamut: p3)',
  'color-gamut: rec2020': '(color-gamut: rec2020)',
  'dynamic-range: high': '(dynamic-range: high)',
  'pointer: coarse': '(pointer: coarse)',
  'pointer: fine': '(pointer: fine)',
  'hover: hover': '(hover: hover)',
  'any-pointer: coarse': '(any-pointer: coarse)',
  monochrome: '(monochrome)',
}

const HIGH_ENTROPY_HINTS = ['architecture', 'bitness', 'model', 'platformVersion', 'fullVersionList', 'wow64', 'formFactors']

const CHROMIUM_ONLY = 'Chromium-only API; not implemented in Firefox or Safari'

async function clientHints() {
  const uad = navigator.userAgentData
  if (!uad) return { supported: false, reason: 'navigator.userAgentData (User-Agent Client Hints) is a Chromium-only API; Firefox and Safari do not implement it' }
  const low = { brands: uad.brands, mobile: uad.mobile, platform: uad.platform }
  try {
    const high = await uad.getHighEntropyValues(HIGH_ENTROPY_HINTS)
    return { supported: true, low, high }
  } catch (e) {
    return { supported: true, low, high: fromError(e, 'getHighEntropyValues') }
  }
}

async function mediaDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) {
    return unavailable(window.isSecureContext ? 'navigator.mediaDevices.enumerateDevices is not supported' : 'navigator.mediaDevices requires a secure context (https or localhost)')
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices()
    const counts = { audioinput: 0, audiooutput: 0, videoinput: 0 }
    for (const d of devices) counts[d.kind] = (counts[d.kind] || 0) + 1
    // The lab never asks for camera/microphone permission, so labels stay empty.
    // Some browsers (Safari, Firefox with RFP) return at most one placeholder per kind.
    return { counts, labelsExposed: devices.some((d) => d.label) }
  } catch (e) {
    return fromError(e, 'enumerateDevices')
  }
}

async function storageEstimate() {
  if (!navigator.storage?.estimate) return unavailable('navigator.storage.estimate is not supported here')
  try {
    const { quota, usage } = await navigator.storage.estimate()
    if (quota == null) return unavailable('the browser returned no quota value', 'blocked')
    return { quotaGB: +(quota / 1024 ** 3).toFixed(2), usageMB: +((usage || 0) / 1024 ** 2).toFixed(2) }
  } catch (e) {
    return fromError(e, 'storage.estimate')
  }
}

function connectionInfo() {
  const c = navigator.connection
  if (!c) return unavailable(`navigator.connection: ${CHROMIUM_ONLY}`)
  return { effectiveType: c.effectiveType, rtt: c.rtt, downlink: c.downlink, saveData: c.saveData }
}

/** Hash only the values that were actually measured. */
async function hashOf(obj) {
  const measured = Object.fromEntries(Object.entries(obj).filter(([, v]) => !isUnavailable(v)))
  return sha256Hex(stableStringify(measured))
}

export async function probeHardware() {
  const s = window.screen
  const intl = Intl.DateTimeFormat().resolvedOptions()
  const screen = {
    width: s.width,
    height: s.height,
    availWidth: s.availWidth,
    availHeight: s.availHeight,
    colorDepth: s.colorDepth,
    pixelDepth: s.pixelDepth,
    devicePixelRatio: window.devicePixelRatio,
    orientation: s.orientation ? s.orientation.type : unavailable('screen.orientation is not supported here'),
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    outerWidth: window.outerWidth,
    outerHeight: window.outerHeight,
  }
  const hardware = {
    hardwareConcurrency: readProp(navigator, 'hardwareConcurrency', 'navigator.hardwareConcurrency is not exposed by this browser'),
    deviceMemory: readProp(navigator, 'deviceMemory', `navigator.deviceMemory: ${CHROMIUM_ONLY}`),
    maxTouchPoints: readProp(navigator, 'maxTouchPoints', 'navigator.maxTouchPoints is not exposed by this browser'),
    platform: navigator.platform || unavailable('navigator.platform is empty', 'blocked'),
    vendor: navigator.vendor === undefined ? unavailable('navigator.vendor is not exposed') : navigator.vendor,
    oscpu: readProp(navigator, 'oscpu', 'navigator.oscpu is Firefox-only'),
  }
  const locale = {
    language: navigator.language,
    languages: navigator.languages ? [...navigator.languages] : unavailable('navigator.languages is not supported'),
    timezone: intl.timeZone,
    timezoneOffset: new Date().getTimezoneOffset(),
    locale: intl.locale,
    calendar: intl.calendar,
    numberingSystem: intl.numberingSystem,
    hourCycle: new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle ?? unavailable('hourCycle not reported'),
  }
  const browser = {
    userAgent: navigator.userAgent,
    cookieEnabled: navigator.cookieEnabled,
    pdfViewerEnabled: readProp(navigator, 'pdfViewerEnabled', 'navigator.pdfViewerEnabled is not supported'),
    webdriver: readProp(navigator, 'webdriver', 'navigator.webdriver is not exposed'),
    doNotTrack: 'doNotTrack' in navigator ? navigator.doNotTrack ?? 'not set' : unavailable('navigator.doNotTrack has been removed from this browser'),
    globalPrivacyControl: readProp(navigator, 'globalPrivacyControl', 'Global Privacy Control is not implemented here (Firefox and Brave support it)'),
    connection: connectionInfo(),
  }
  const media = Object.fromEntries(Object.entries(MEDIA_QUERIES).map(([k, q]) => [k, window.matchMedia(q).matches]))
  const [hints, devices, storage] = await Promise.all([clientHints(), mediaDevices(), storageEstimate()])
  const fonts = detectFonts()

  const hashes = {
    screen: await hashOf({ w: screen.width, h: screen.height, aw: screen.availWidth, ah: screen.availHeight, cd: screen.colorDepth, dpr: screen.devicePixelRatio }),
    hardware: await hashOf(hardware),
    locale: await hashOf(locale),
    fonts: await sha256Hex(fonts.detected.join(',')),
    media: await sha256Hex(stableStringify(media)),
    clientHints: hints.supported ? await sha256Hex(stableStringify(hints)) : null,
  }
  return { screen, hardware, locale, browser, media, clientHints: hints, mediaDevices: devices, storage, fonts, hashes }
}
