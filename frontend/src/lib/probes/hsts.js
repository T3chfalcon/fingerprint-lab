/**
 * HSTS supercookie client.
 *
 * LIVE mode  — real hostnames, real browser HSTS store. Writes load
 *              https://bNN.<zone>/api/hsts/write; reads load http://bNN.<zone>/...
 *              and decode the bit from the returned image width.
 *
 * SIM  mode  — for localhost, where per-subdomain TLS isn't available. The
 *              browser's HSTS store is modelled in JS (RFC 6797 parsing and
 *              host matching) and persisted in localStorage. Every request still
 *              hits the real backend endpoints; the model only decides which
 *              scheme the request would have used and tells the server through
 *              the X-Lab-Simulated-Scheme header.
 */
import { apiGet, apiPost, apiUrl } from '../api'
import { randomToken } from '../crypto'

const STORE_KEY = 'lab.hsts.simulatedStore.v1'
const COOKIE_KEY = 'lab.hsts.demoCookie'

// ---------------------------------------------------------------- RFC 6797 model

/** Parse a Strict-Transport-Security header value (RFC 6797 §6.1). Returns null if invalid. */
export function parseStsHeader(value) {
  if (!value) return null
  const seen = new Set()
  let maxAge = null
  let includeSubDomains = false
  for (const part of value.split(';')) {
    const d = part.trim()
    if (!d) continue
    const [rawName, ...rest] = d.split('=')
    const name = rawName.trim().toLowerCase()
    if (seen.has(name)) return null // duplicate directives invalidate the header
    seen.add(name)
    const v = rest.join('=').trim().replace(/^"(.*)"$/, '$1')
    if (name === 'max-age') {
      if (!/^\d+$/.test(v)) return null
      maxAge = Number(v)
    } else if (name === 'includesubdomains') {
      includeSubDomains = true
    }
  }
  return maxAge === null ? null : { maxAge, includeSubDomains }
}

/** True when localStorage can be written (false in some private modes and strict settings). */
export function storageAvailable() {
  try {
    const k = '__lab_probe__'
    localStorage.setItem(k, '1')
    localStorage.removeItem(k)
    return true
  } catch {
    return false
  }
}

export function loadStore() {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY)) || {}
  } catch {
    return {}
  }
}

function saveStore(store) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store))
  } catch (e) {
    // Shown to the user via storageAvailable(); logged here for debugging.
    console.warn('Simulated HSTS store could not be saved', e)
  }
}

/** Apply a policy the way a UA does on receiving STS over a secure connection. */
export function applySts(store, host, headerValue, now = Date.now()) {
  const p = parseStsHeader(headerValue)
  if (!p) return store
  const next = { ...store }
  if (p.maxAge === 0) delete next[host]
  else next[host] = { expires: now + p.maxAge * 1000, includeSubDomains: p.includeSubDomains, setAt: now }
  return next
}

/** RFC 6797 §8.2 Known HSTS Host determination (exact match or superdomain with includeSubDomains). */
export function isKnownHstsHost(store, host, now = Date.now()) {
  const labels = host.split('.')
  for (let i = 0; i < labels.length - 1; i++) {
    const candidate = labels.slice(i).join('.')
    const entry = store[candidate]
    if (!entry || entry.expires <= now) continue
    if (i === 0 || entry.includeSubDomains) return true
  }
  return false
}

export function clearSimulatedStore() {
  saveStore({})
}

// Demo cookie jar: shows that clearing cookies does not touch the HSTS store.
export function getDemoCookie() {
  return document.cookie.split('; ').find((c) => c.startsWith(`${COOKIE_KEY}=`))?.split('=')[1] || null
}
export function setDemoCookie(value) {
  document.cookie = `${COOKIE_KEY}=${value}; path=/; max-age=31536000; SameSite=Lax`
}
export function clearDemoCookie() {
  document.cookie = `${COOKIE_KEY}=; path=/; max-age=0; SameSite=Lax`
}

// ---------------------------------------------------------------- shared helpers

export function slotsFor(config) {
  return [{ key: 'marker', label: config.marker_label, index: null }, ...config.labels.map((label, index) => ({ key: String(index), label, index }))]
}

function decode(bits) {
  return bits.reduce((acc, b, i) => acc + (b ? 2 ** i : 0), 0)
}

function hex(value, bits) {
  return value.toString(16).padStart(Math.ceil(bits / 4), '0')
}

export async function fetchConfig() {
  return apiGet('/api/hsts/config')
}

// ---------------------------------------------------------------- simulation

async function simRequest(endpoint, host, scheme, extra = '') {
  const res = await fetch(apiUrl(`/api/hsts/${endpoint}?host=${encodeURIComponent(host)}${extra}`), {
    cache: 'no-store',
    headers: { 'X-Lab-Simulated-Scheme': scheme },
  })
  if (!res.ok) throw new Error(`${endpoint} ${host}: HTTP ${res.status}`)
  return res
}

export async function simWrite(config, onStep) {
  const alloc = await apiPost('/api/hsts/allocate', {})
  const domain = config.simulation.domain
  let store = loadStore()
  const steps = []
  for (const slot of slotsFor(config)) {
    const host = `${slot.label}.${domain}`
    const bit = slot.index === null ? 1 : alloc.bits[slot.index]
    // The tracker always serves the write over HTTPS: HSTS is ignored on plain HTTP.
    const res = await simRequest(bit ? 'write' : 'clear', host, 'https')
    const sts = res.headers.get('Strict-Transport-Security')
    store = applySts(store, host, sts)
    const step = { key: slot.key, host, bit, sts }
    steps.push(step)
    onStep?.(step, store)
  }
  saveStore(store)
  setDemoCookie(alloc.hex)
  return { allocated: alloc, steps, store }
}

export async function simRead(config, onStep) {
  const domain = config.simulation.domain
  const store = loadStore()
  const session = randomToken(12)
  const observed = {}
  for (const slot of slotsFor(config)) {
    const host = `${slot.label}.${domain}`
    // The page asks for http://host — the (modelled) browser upgrades it if it knows the host.
    const upgraded = isKnownHstsHost(store, host)
    const res = await simRequest('read', host, upgraded ? 'https' : 'http', `&session=${session}`)
    const bit = Number(res.headers.get('X-Lab-Bit'))
    observed[slot.key] = bit
    onStep?.({ key: slot.key, host, requested: 'http', sent: upgraded ? 'https' : 'http', bit })
  }
  return finishRead(config, session, observed, 'simulation')
}

// ---------------------------------------------------------------- live

function loadImage(url, timeoutMs = 8000) {
  return new Promise((resolve) => {
    const img = new Image()
    const timer = setTimeout(() => resolve({ ok: false, width: 0, error: 'timeout' }), timeoutMs)
    img.onload = () => {
      clearTimeout(timer)
      resolve({ ok: true, width: img.naturalWidth })
    }
    img.onerror = () => {
      clearTimeout(timer)
      resolve({ ok: false, width: 0, error: 'load error' })
    }
    img.referrerPolicy = 'no-referrer'
    img.src = url
  })
}

export async function liveWrite(config, onStep) {
  const alloc = await apiPost('/api/hsts/allocate', {})
  const zone = config.live.base_domain
  const steps = []
  for (const slot of slotsFor(config)) {
    const host = `${slot.label}.${zone}`
    const bit = slot.index === null ? 1 : alloc.bits[slot.index]
    const r = await loadImage(`https://${host}/api/hsts/${bit ? 'write' : 'clear'}?t=${randomToken(4)}`)
    const step = { key: slot.key, host, bit, ok: r.ok, error: r.error }
    steps.push(step)
    onStep?.(step)
  }
  setDemoCookie(alloc.hex)
  return { allocated: alloc, steps }
}

export async function liveRead(config, onStep) {
  const zone = config.live.base_domain
  const session = randomToken(12)
  const observed = {}
  for (const slot of slotsFor(config)) {
    const host = `${slot.label}.${zone}`
    const r = await loadImage(`http://${host}/api/hsts/read?session=${session}&t=${randomToken(4)}`)
    const bit = r.ok ? (r.width >= 2 ? 1 : 0) : null
    observed[slot.key] = bit
    onStep?.({ key: slot.key, host, requested: 'http', bit, error: r.error })
  }
  return finishRead(config, session, observed, 'live')
}

// ---------------------------------------------------------------- decode + verify

/**
 * Pure decoding of one read. A hostname that gave no answer is unknown, not 0,
 * so an ID is decoded only when every hostname answered.
 */
export function decodeObserved(config, observed) {
  const n = config.bits
  const bits = Array.from({ length: n }, (_, i) => observed[String(i)] ?? null)
  const marker = observed.marker ?? null
  const failedHosts = slotsFor(config)
    .filter((s) => observed[s.key] == null)
    .map((s) => s.label)
  const complete = failedHosts.length === 0
  const id = complete && marker === 1 ? decode(bits) : null
  return { bits, marker, complete, failedHosts, id, hex: id !== null ? hex(id, n) : null }
}

async function finishRead(config, session, observed, mode) {
  const decoded = decodeObserved(config, observed)
  let server = null
  try {
    server = await apiGet(`/api/hsts/session/${session}`)
  } catch (e) {
    server = { error: String(e.message || e) }
  }
  return {
    mode,
    session,
    observed,
    ...decoded,
    // Verified only when both sides independently decoded the same, real ID.
    serverVerified: decoded.id !== null && !!server && !server.error && server.id === decoded.id,
    server,
    cookie: getDemoCookie(),
  }
}
