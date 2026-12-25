/**
 * Module registry: how each experiment runs, and how its raw result maps onto
 * signals (for the score) and findings. Every finding carries a `source`:
 *   browser   — measured by JavaScript in the browser
 *   server    — observed by the lab's server
 *   simulated — produced by the HSTS simulation
 *   inferred  — a conclusion calculated from measurements
 */
import { isUnavailable, unavailable } from '../lib/availability'
import { signal } from '../lib/entropy'
import { fmtMs } from '../lib/format'
import { fetchConfig, liveRead, simRead } from '../lib/probes/hsts'
import { probeHardware } from '../lib/probes/hardware'
import { probeNetwork } from '../lib/probes/network'
import { probeRendering } from '../lib/probes/rendering'
import { probeTiming } from '../lib/probes/timing'
import { VERDICTS } from '../lib/stability'

const HSTS_MODE_KEY = 'lab.hsts.mode'
const pct = (x) => `${Math.round(x * 100)}%`

/** Probabilities are never rounded to "0%": small values keep their magnitude. */
export function fmtProbability(p) {
  if (p < 0.0001) return 'below 0.01%'
  if (p < 0.01) return `${(p * 100).toFixed(2)}%`
  return `${(p * 100).toFixed(1)}%`
}

export function getHstsMode(config) {
  let saved = null
  try {
    saved = localStorage.getItem(HSTS_MODE_KEY)
  } catch {
    saved = null // storage blocked: fall back to the server's default mode
  }
  if (saved === 'live' && config?.live.enabled) return 'live'
  if (saved === 'simulation' && config?.simulation.enabled) return 'simulation'
  return config?.live.enabled ? 'live' : 'simulation'
}

export function setHstsMode(mode) {
  try {
    localStorage.setItem(HSTS_MODE_KEY, mode)
  } catch (e) {
    console.warn('Could not remember the HSTS mode (storage blocked)', e)
  }
}

// ------------------------------------------------------------------ HSTS

async function runHsts() {
  const config = await fetchConfig()
  const mode = getHstsMode(config)
  if (mode === 'simulation' && !config.simulation.enabled) throw new Error('Neither live mode nor simulation is enabled on the server')
  const read = mode === 'live' ? await liveRead(config) : await simRead(config)
  return { config, ...read }
}

function hstsSignals(d) {
  if (d.id == null) return []
  // A simulated identifier is a demonstration, not a property of this browser: it is not counted.
  if (d.mode !== 'live') return []
  return [signal('hstsId', 'HSTS supercookie ID', d.hex, { source: 'server' })]
}

function hstsFlags(d) {
  const source = d.mode === 'live' ? 'server' : 'simulated'
  const flags = []
  if (!d.complete) {
    flags.push({
      id: 'hsts-incomplete',
      severity: 'warning',
      source,
      title: `Read incomplete: ${d.failedHosts.length} of ${d.config.bits + 1} hostnames gave no answer`,
      detail: `No identifier was decoded, because a missing answer is unknown rather than 0. Hosts without an answer: ${d.failedHosts.slice(0, 8).join(', ')}${d.failedHosts.length > 8 ? '…' : ''}.`,
    })
  } else if (d.id != null) {
    const sim = d.mode === 'simulation'
    flags.push({
      id: 'hsts-id',
      severity: sim ? 'info' : 'critical',
      source,
      title: `${sim ? 'Simulated ' : ''}HSTS identifier recovered: 0x${d.hex}`,
      detail: `${d.config.bits}-bit ID decoded from ${d.config.bits + 1} hostnames${d.serverVerified ? '; the server decoded the same ID independently' : ''}.${!d.cookie ? ' The demo cookie is gone, yet the ID survived — a tracker would now restore the cookie.' : ''}`,
    })
  } else if (d.marker === 0) {
    flags.push({ id: 'hsts-none', severity: 'ok', source, title: 'No HSTS identifier present', detail: 'The marker hostname is not pinned. Write an ID, clear cookies, then read again.' })
  }
  return flags
}

// ------------------------------------------------------------------ Timing

function timingSignals(d) {
  return [signal('timerResolution', 'Timer resolution', d.timer.error ? unavailable(d.timer.error, 'error') : `${fmtMs(d.timer.minStepMs, 3)}${d.timer.jitterDetected ? ' + jitter' : ''}`)]
}

export function describeAccuracy(score) {
  return `${score.correct} of ${score.n} correct (${pct(score.accuracy)}, 95% confidence interval ${pct(score.ci.low)}–${pct(score.ci.high)})`
}

function timingFlags(d) {
  const flags = []
  const t = d.cache.timingScore
  if (t.n) {
    const better = t.ci.low > 0.5
    flags.push(
      better
        ? {
            id: 'cache-sniff',
            severity: 'warning',
            source: 'inferred',
            title: 'Timing revealed cache state better than chance',
            detail: `${describeAccuracy(t)}. The chance of scoring this well or better by pure guessing is ${fmtProbability(t.pValue)}.`,
          }
        : {
            id: 'cache-sniff-inconclusive',
            severity: 'info',
            source: 'inferred',
            title: 'Inconclusive: timing did not reliably beat guessing in this run',
            detail: `${describeAccuracy(t)}. The interval includes 50% (coin-flipping), so no conclusion can be drawn either way. This is not evidence that your browser is protected — network noise can hide the difference. Run again or use a larger sample.`,
          },
    )
  }
  const o = d.cache.oracleScore
  if (o.n && o.correct === o.n) {
    flags.push({ id: 'transfer-oracle', severity: 'warning', source: 'browser', title: `transferSize revealed cache state for all ${o.n} files`, detail: 'No timing needed: `transferSize === 0` marks a cache hit whenever the server sends `Timing-Allow-Origin`.' })
  } else if (!o.n) {
    flags.push({ id: 'transfer-hidden', severity: 'ok', source: 'browser', title: 'transferSize was not observable', detail: 'The browser did not expose Resource Timing sizes for these requests.' })
  }
  if (d.timer.error) {
    flags.push({ id: 'timer-error', severity: 'info', source: 'browser', title: 'Timer resolution unavailable', detail: d.timer.error })
  } else {
    const step = d.timer.minStepMs
    if (step < 0.02) flags.push({ id: 'timer-fine', severity: 'warning', source: 'browser', title: `High-resolution timer: ${fmtMs(step, 3)} steps`, detail: 'Fine enough for precise cache and microarchitectural timing.' })
    else if (step >= 10) flags.push({ id: 'timer-rfp', severity: 'info', source: 'browser', title: `Coarse timer: ${fmtMs(step, 1)} steps`, detail: 'Consistent with resistFingerprinting. Effective — but it also marks you as an RFP user.' })
  }
  return flags
}

// ------------------------------------------------------------------ Network

function networkSignals(d) {
  const w = d.webrtc
  const webrtcMissing = w.supported === false ? unavailable(w.reason) : w.error ? unavailable(w.error, 'error') : null
  const out = [
    signal('headerOrder', 'HTTP header order', d.server.header_order_hash.slice(0, 16), { hash: d.server.header_order_hash, source: 'server' }),
    signal('webrtcLocal', 'WebRTC local IP addresses', webrtcMissing || (w.localIps.length ? w.localIps.join(', ') : unavailable(w.mdnsMasked ? 'hidden behind mDNS names' : 'none offered', 'blocked'))),
  ]
  // Without STUN the public address was not measured at all, which is not a browser restriction: leave it out.
  if (w.stunUrl || webrtcMissing) {
    out.push(signal('webrtcPublic', 'WebRTC public IP address', webrtcMissing || (w.publicIps.length ? w.publicIps.join(', ') : unavailable('STUN returned no public address', 'blocked'))))
  }
  return out
}

function networkFlags(d) {
  const flags = [...d.flags]
  const w = d.webrtc
  if (w.supported === false) {
    flags.push({ id: 'webrtc-off', severity: 'ok', source: 'browser', title: 'WebRTC is unavailable', detail: `${w.reason}. No ICE leak is possible — though a missing \`RTCPeerConnection\` is itself a rare trait.` })
  } else if (w.error) {
    flags.push({ id: 'webrtc-error', severity: 'warning', source: 'browser', title: 'WebRTC measurement failed', detail: w.error })
  } else {
    if (w.mdnsMasked && !w.localIps?.length) flags.push({ id: 'webrtc-mdns', severity: 'ok', source: 'browser', title: 'Local IPs masked with mDNS', detail: 'Host candidates use random `.local` names instead of interface addresses.' })
    if (w.timedOut) flags.push({ id: 'webrtc-timeout', severity: 'info', source: 'browser', title: 'Candidate gathering did not finish within 6 s', detail: 'The list below may be incomplete.' })
  }
  if (d.dns?.error) flags.push({ id: 'dns-error', severity: 'warning', source: 'server', title: 'DNS experiment failed', detail: d.dns.error })
  const q = d.dns?.queries?.[0]
  if (q) {
    flags.push({
      id: 'dns-resolver',
      severity: q.ecs?.subnet ? 'warning' : 'info',
      source: 'server',
      title: `Your DNS resolver: ${q.resolver_ip}`,
      detail: q.ecs?.subnet ? `It forwarded EDNS Client Subnet ${q.ecs.subnet} to the lab’s DNS server.` : 'No EDNS Client Subnet was attached. Compare the resolver with your VPN provider.',
    })
  }
  return flags
}

// ------------------------------------------------------------------ Rendering

function evidence(surface) {
  const parts = []
  if (surface.repeatIdentical !== undefined) parts.push(surface.repeatIdentical ? 'two identical draws matched' : `two identical draws differed${surface.changedPixels ? ` in ${surface.changedPixels} pixels` : ''}`)
  if (surface.repeatBasis === 'png') parts.push('pixels were unreadable, so the PNG output was compared instead')
  const k = surface.knownAnswer
  if (k?.ok === true) parts.push(`known-answer test exact (${k.total} values)`)
  else if (k?.ok === false) parts.push(`known-answer test: ${k.mismatched} of ${k.total} values altered (largest change ${+k.maxDelta.toPrecision(3)})`)
  else if (k?.error) parts.push(`known-answer test unavailable: ${k.error}`)
  return parts.join('; ')
}

function verdictFlag(id, name, surface) {
  const v = VERDICTS[surface.verdict]
  if (!v) return null
  return {
    id: `${id}-${surface.verdict}`,
    severity: v.tone === 'ok' ? 'ok' : 'warning',
    source: 'inferred',
    title: `${name}: ${v.label}`,
    detail: `${v.summary} Evidence: ${evidence(surface)}.`,
  }
}

function renderingSignals(d) {
  const c = d.canvas
  const g = d.webgl
  const a = d.audio
  const missing = (part, what) => unavailable(part?.error || part?.reason || `${what} not measured`, part?.error ? 'error' : part?.blocked ? 'blocked' : 'unsupported')

  const canvasOk = c && !c.error && !c.blocked
  const glOk = g?.supported && !g.error
  const renderer = glOk ? (isUnavailable(g.identity.unmaskedRenderer) ? g.identity.renderer : g.identity.unmaskedRenderer) : missing(g, 'WebGL')
  return [
    signal('canvas', 'Canvas drawing (pixels)', canvasOk ? (c.pixelHash ? c.pixelHash.slice(0, 16) : unavailable(c.pixelReadError, 'blocked')) : missing(c, 'Canvas'), { verdict: canvasOk ? (c.blank ? 'blocked' : c.verdict) : undefined, hash: c?.pixelHash }),
    signal('canvasEmoji', 'Emoji rendering (pixels)', canvasOk ? (c.emojiPixelHash ? c.emojiPixelHash.slice(0, 16) : unavailable('pixels could not be read', 'blocked')) : missing(c, 'Canvas'), { verdict: canvasOk ? c.verdict : undefined, hash: c?.emojiPixelHash }),
    signal('webglVendor', 'WebGL renderer string', renderer, { hash: glOk ? g.identityHash : undefined }),
    signal('webglParams', 'WebGL limits and extensions', glOk ? g.paramsHash.slice(0, 16) : missing(g, 'WebGL'), { hash: glOk ? g.paramsHash : undefined }),
    signal('webglImage', 'WebGL drawing', glOk ? (g.image?.hash ? g.image.hash.slice(0, 16) : unavailable(g.image?.error || 'drawing failed', 'error')) : missing(g, 'WebGL'), { verdict: glOk ? g.image?.verdict : undefined, hash: glOk ? g.image?.hash : undefined }),
    signal('audio', 'Audio processing result', a?.supported && !a.error ? a.sum.toFixed(12) : missing(a, 'Audio'), { verdict: a?.supported ? a.verdict : undefined, hash: a?.hash }),
  ]
}

function renderingFlags(d) {
  const flags = []
  const c = d.canvas
  if (c?.error) flags.push({ id: 'canvas-error', severity: 'warning', source: 'browser', title: 'Canvas measurement failed', detail: c.error })
  else if (c?.blocked) flags.push({ id: 'canvas-blocked', severity: 'ok', source: 'browser', title: 'Canvas read-back was refused', detail: c.reason })
  else if (c) {
    flags.push(verdictFlag('canvas', 'Canvas', c))
    if (c.blank) flags.push({ id: 'canvas-blank', severity: 'info', source: 'browser', title: 'Canvas read-back is blank', detail: 'Extraction returns an empty image. Effective, but every user of this blocker shares one rare hash.' })
    if (!c.toDataURLNative) flags.push({ id: 'canvas-patched', severity: 'info', source: 'browser', title: '`toDataURL` is not native code', detail: 'An extension has replaced the canvas function; scripts can detect this.' })
  }

  const g = d.webgl
  if (g?.error) flags.push({ id: 'webgl-error', severity: 'warning', source: 'browser', title: 'WebGL measurement failed', detail: g.error })
  else if (g && !g.supported) flags.push({ id: 'webgl-off', severity: 'ok', source: 'browser', title: 'WebGL is unavailable', detail: g.reason })
  else if (g) {
    if (isUnavailable(g.identity.unmaskedRenderer)) flags.push({ id: 'webgl-masked', severity: 'ok', source: 'browser', title: 'GPU model hidden', detail: g.identity.unmaskedRenderer.reason })
    else flags.push({ id: 'webgl-unmasked', severity: 'warning', source: 'browser', title: 'GPU model exposed via WEBGL_debug_renderer_info', detail: g.identity.unmaskedRenderer })
    if (g.image?.error) flags.push({ id: 'webgl-image-error', severity: 'warning', source: 'browser', title: 'WebGL drawing failed', detail: g.image.error })
    else if (g.image?.verdict) flags.push(verdictFlag('webgl', 'WebGL drawing', g.image))
  }

  const a = d.audio
  if (a?.error) flags.push({ id: 'audio-error', severity: 'warning', source: 'browser', title: 'Audio measurement failed', detail: a.error })
  else if (a && !a.supported) flags.push({ id: 'audio-off', severity: 'ok', source: 'browser', title: 'Offline audio is unavailable', detail: a.reason })
  else if (a) flags.push(verdictFlag('audio', 'Audio', a))

  return flags.filter(Boolean)
}

// ------------------------------------------------------------------ Hardware

function hardwareSignals(d) {
  const s = d.screen
  const h = d.hardware
  const ch = d.clientHints
  const hi = ch.supported ? ch.high : unavailable(ch.reason)
  return [
    signal('userAgent', 'User-Agent', d.browser.userAgent),
    signal('platform', 'navigator.platform', h.platform),
    signal('clientHints', 'Client Hints (high entropy)', isUnavailable(hi) ? hi : [hi.platform, hi.platformVersion, hi.architecture, hi.bitness, hi.model].filter(Boolean).join(' · '), { hash: d.hashes.clientHints }),
    signal('fonts', 'Detectable fonts', d.fonts.detected.length ? `${d.fonts.detected.length} of ${d.fonts.tested}` : unavailable('no candidate fonts detected (restricted or only generic fonts)', 'blocked'), { hash: d.hashes.fonts, source: 'inferred' }),
    signal('screen', 'Screen size and colour depth', `${s.width}×${s.height} (available ${s.availWidth}×${s.availHeight}), ${s.colorDepth}-bit`),
    signal('devicePixelRatio', 'Device pixel ratio', s.devicePixelRatio),
    signal('timezone', 'Timezone', d.locale.timezone),
    signal('languages', 'Languages', isUnavailable(d.locale.languages) ? d.locale.languages : d.locale.languages.join(', ')),
    signal('hardwareConcurrency', 'Logical CPU cores', h.hardwareConcurrency),
    signal('deviceMemory', 'Memory class (GB)', h.deviceMemory),
    signal('touch', 'Max touch points', h.maxTouchPoints),
    signal('mediaDevices', 'Media device counts', isUnavailable(d.mediaDevices) ? d.mediaDevices : `${d.mediaDevices.counts.audioinput} mic · ${d.mediaDevices.counts.videoinput} cam · ${d.mediaDevices.counts.audiooutput} out`),
    signal('mediaFeatures', 'Media preferences', Object.entries(d.media).filter(([, v]) => v).map(([k]) => k).join(', ') || 'none active', { hash: d.hashes.media }),
  ]
}

function hardwareFlags(d) {
  const flags = []
  const hi = d.clientHints.supported ? d.clientHints.high : null
  if (hi && !isUnavailable(hi) && hi.platformVersion) {
    flags.push({ id: 'ch-high', severity: 'warning', source: 'browser', title: 'High-entropy Client Hints readable by any script', detail: `OS version ${hi.platformVersion}${hi.model ? `, model ${hi.model}` : ''}, architecture ${hi.architecture || 'not reported'}.` })
  } else if (hi && isUnavailable(hi)) {
    flags.push({ id: 'ch-high-blocked', severity: 'ok', source: 'browser', title: 'High-entropy Client Hints were refused', detail: hi.reason })
  }
  if (d.fonts.detected.length > 25) flags.push({ id: 'fonts-many', severity: 'warning', source: 'inferred', title: `${d.fonts.detected.length} non-default fonts detectable`, detail: 'A large font set is one of the most identifying traits.' })
  if (d.browser.webdriver === true) flags.push({ id: 'webdriver', severity: 'info', source: 'browser', title: 'navigator.webdriver is true', detail: 'Automation detected — bot-detection scripts key on this.' })
  if (d.media['forced-colors'] || d.media['prefers-contrast: more']) flags.push({ id: 'a11y', severity: 'info', source: 'browser', title: 'Accessibility preferences are visible to sites', detail: 'Rare, sensitive settings add entropy.' })
  const s = d.screen
  if (s.innerWidth % 200 === 0 && s.innerHeight % 100 === 0) flags.push({ id: 'letterbox', severity: 'ok', source: 'inferred', title: 'Viewport looks letterboxed', detail: `${s.innerWidth}×${s.innerHeight} is a multiple of 200×100, as Tor and Mullvad Browser enforce. It may also be a coincidence.` })
  return flags
}

// ------------------------------------------------------------------ registry

export const MODULE_DEFS = {
  hsts: { run: runHsts, signals: hstsSignals, flags: hstsFlags },
  timing: { run: () => probeTiming(), signals: timingSignals, flags: timingFlags },
  network: { run: probeNetwork, signals: networkSignals, flags: networkFlags },
  rendering: { run: probeRendering, signals: renderingSignals, flags: renderingFlags },
  hardware: { run: probeHardware, signals: hardwareSignals, flags: hardwareFlags },
}

export const MODULE_ORDER = ['hsts', 'timing', 'network', 'rendering', 'hardware']
