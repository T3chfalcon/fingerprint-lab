export const DEFAULT_STUN = 'stun:stun.l.google.com:19302'
const STUN_KEY = 'lab.stun'
const STUN_ENABLED_KEY = 'lab.stun.enabled'

export function getStunUrl() {
  try {
    const v = localStorage.getItem(STUN_KEY)
    return v === null ? DEFAULT_STUN : v
  } catch {
    return DEFAULT_STUN
  }
}

export function setStunUrl(v) {
  try {
    localStorage.setItem(STUN_KEY, v)
  } catch {
    // Storage blocked: the setting applies to this page view only.
  }
}

/** STUN contacts an external server, so it is OFF unless the user turns it on. */
export function getStunEnabled() {
  try {
    return localStorage.getItem(STUN_ENABLED_KEY) === 'true'
  } catch {
    return false
  }
}

export function setStunEnabled(on) {
  try {
    localStorage.setItem(STUN_ENABLED_KEY, on ? 'true' : 'false')
  } catch {
    // Storage blocked: the setting applies to this page view only.
  }
}

/** The STUN URL to use right now, or '' when the user has not opted in. */
export function activeStunUrl() {
  return getStunEnabled() ? getStunUrl().trim() : ''
}

function inV4(ip, cidr) {
  const [net, bits] = cidr.split('/')
  const toInt = (s) => s.split('.').reduce((a, o) => (a << 8) + Number(o), 0) >>> 0
  const mask = bits === '0' ? 0 : (~0 << (32 - Number(bits))) >>> 0
  return (toInt(ip) & mask) === (toInt(net) & mask)
}

export function classifyAddress(addr) {
  if (!addr) return 'unknown'
  if (addr.endsWith('.local')) return 'mdns'
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(addr)) {
    if (inV4(addr, '127.0.0.0/8')) return 'loopback'
    if (['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'].some((c) => inV4(addr, c))) return 'private'
    if (inV4(addr, '100.64.0.0/10')) return 'cgnat'
    if (inV4(addr, '169.254.0.0/16')) return 'link-local'
    if (inV4(addr, '0.0.0.0/8')) return 'unspecified'
    return 'public'
  }
  if (addr.includes(':')) {
    const a = addr.toLowerCase()
    if (a === '::1') return 'loopback'
    if (a.startsWith('fe80')) return 'link-local'
    if (a.startsWith('fc') || a.startsWith('fd')) return 'private'
    return 'public'
  }
  return 'unknown'
}

/** Parse an RFC 8839 candidate-attribute line. */
export function parseCandidate(line) {
  const parts = line.replace(/^a=/, '').replace(/^candidate:/, '').trim().split(/\s+/)
  const [foundation, component, protocol, priority, address, port] = parts
  const get = (key) => {
    const i = parts.indexOf(key)
    return i >= 0 ? parts[i + 1] : null
  }
  return {
    raw: line,
    foundation,
    component: Number(component),
    protocol: protocol?.toLowerCase(),
    priority: Number(priority),
    address,
    port: Number(port),
    type: get('typ'),
    relatedAddress: get('raddr'),
    relatedPort: get('rport'),
    scope: classifyAddress(address),
  }
}

export async function harvestIce({ stunUrl = activeStunUrl(), timeoutMs = 6000 } = {}) {
  const PC = window.RTCPeerConnection || window.webkitRTCPeerConnection
  if (!PC) {
    return {
      supported: false,
      reason: 'RTCPeerConnection is not available: WebRTC is disabled (for example media.peerconnection.enabled=false or Tor Browser) or unsupported',
      candidates: [],
      stunUrl,
    }
  }
  const iceServers = stunUrl ? [{ urls: stunUrl }] : []
  let pc
  try {
    pc = new PC({ iceServers })
  } catch (e) {
    // e.g. an invalid STUN URL typed by the user: report it, do not guess.
    return { supported: true, error: `Could not create the WebRTC connection: ${e?.name || 'Error'}: ${e?.message || e}`, candidates: [], stunUrl }
  }
  const candidates = []
  const t0 = performance.now()
  let timedOut = false
  try {
    pc.createDataChannel('lab-probe')
    const done = new Promise((resolve) => {
      const timer = setTimeout(() => {
        timedOut = true
        resolve()
      }, timeoutMs)
      const finish = () => {
        clearTimeout(timer)
        resolve()
      }
      pc.onicecandidate = (e) => {
        if (!e.candidate) finish()
        else if (e.candidate.candidate) candidates.push({ ...parseCandidate(e.candidate.candidate), ms: performance.now() - t0 })
      }
      // Some engines signal completion only through the gathering state.
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === 'complete') finish()
      }
    })
    await pc.setLocalDescription(await pc.createOffer())
    await done
  } finally {
    pc.close()
  }
  const unique = new Map()
  for (const c of candidates) unique.set(`${c.type}|${c.protocol}|${c.address}|${c.port}`, c)
  const list = [...unique.values()]
  const addresses = [...new Set(list.map((c) => c.address).filter(Boolean))]
  return {
    supported: true,
    stunUrl,
    timedOut,
    durationMs: performance.now() - t0,
    candidates: list,
    publicIps: [...new Set(list.filter((c) => c.type === 'srflx' || c.scope === 'public').map((c) => c.address).filter((a) => classifyAddress(a) === 'public'))],
    localIps: addresses.filter((a) => ['private', 'cgnat', 'link-local'].includes(classifyAddress(a))),
    mdnsMasked: list.some((c) => c.scope === 'mdns'),
    allIps: addresses.filter((a) => !a.endsWith('.local')),
  }
}
