/**
 * Signals used by the cookieless re-identification experiment.
 *
 * The experiment asks one question: "is this the same browser, on the same
 * device, after cookies are cleared or a private window is opened?"
 * Only properties of the device and browser engine that should NOT change
 * between such visits belong in it. Preferences, window geometry and version
 * strings change for ordinary reasons and would make the same browser look new.
 */
import { isUnavailable } from './availability'
import { sha256Hex, stableStringify } from './crypto'

export const EXCLUDED = [
  ['Colour scheme, reduced motion and other media preferences', 'Change when you switch the system theme or accessibility settings.'],
  ['Window size and available screen area', 'Change when you resize the window, dock a laptop or move the taskbar.'],
  ['Device pixel ratio', 'Changes with page zoom.'],
  ['Screen resolution', 'Changes when an external monitor is connected or removed.'],
  ['Timezone, clock offset and languages', 'Change with travel, daylight saving time or settings. Examined separately by the WebRTC/headers experiment.'],
  ['User-Agent and full browser version list', 'Change with every browser update.'],
  ['IP addresses', 'A property of the network, not the browser. Change between networks.'],
  ['Outputs randomized on every read', 'Differ on every measurement by design, so they cannot match.'],
]

function measuredOnly(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && !isUnavailable(v)))
}

/**
 * Build the component hashes from raw rendering + hardware results.
 * Returns null until both experiments have run.
 */
export async function buildCorrelationFingerprint(results) {
  const r = results.rendering?.data
  const h = results.hardware?.data
  if (!r || !h) return null

  const included = []
  const skipped = []
  const components = {}
  const add = (key, label, hash, note) => {
    components[key] = hash
    included.push({ key, label, note })
  }

  const c = r.canvas
  if (c && !c.error && !c.blocked) {
    if (c.verdict === 'per-draw' || c.verdict === 'blocked') skipped.push(['Canvas 2D', 'randomized on every read or blocked'])
    else if (!c.pixelHash) skipped.push(['Canvas 2D', `pixels could not be read: ${c.pixelReadError}`])
    else
      add(
        'canvas',
        'Canvas 2D drawing (pixels)',
        c.pixelHash,
        [
          c.verdict === 'session-stable' ? 'Modified by the browser within this session; this experiment shows whether that modification survives a new session.' : null,
          'Also changes with display scaling (page zoom or a different monitor), as observed in Firefox.',
        ]
          .filter(Boolean)
          .join(' '),
      )
  } else skipped.push(['Canvas 2D', c?.reason || c?.error || 'not measured'])

  const g = r.webgl
  if (g?.supported) {
    add('webgl.identity', 'WebGL vendor and renderer strings', g.identityHash)
    add('webgl.params', 'WebGL limits and extensions', g.paramsHash)
    if (g.image?.hash && g.image.verdict !== 'per-draw') add('webgl.image', 'WebGL drawing', g.image.hash)
    else skipped.push(['WebGL drawing', g.image?.error || 'randomized on every read'])
  } else skipped.push(['WebGL', g?.reason || g?.error || 'not measured'])

  const a = r.audio
  if (a?.supported && a.verdict !== 'per-draw') add('audio', 'Audio processing result', a.hash)
  else skipped.push(['Audio', a?.reason || a?.error || 'randomized on every read'])

  const hw = h.hardware
  add(
    'device',
    'CPU cores, memory class, touch points, platform',
    await sha256Hex(stableStringify(measuredOnly({ cores: hw.hardwareConcurrency, memory: hw.deviceMemory, touch: hw.maxTouchPoints, platform: hw.platform }))),
  )
  add('fonts', 'Detectable fonts', h.hashes.fonts)

  const hi = h.clientHints?.supported && !isUnavailable(h.clientHints.high) ? h.clientHints.high : null
  if (hi) {
    // Platform version and browser versions are left out: they change with updates.
    add('client_hints', 'Client Hints: platform, architecture, bitness, model', await sha256Hex(stableStringify(measuredOnly({ platform: hi.platform, architecture: hi.architecture, bitness: hi.bitness, model: hi.model, mobile: hi.mobile }))))
  }

  const fingerprint = await sha256Hex(stableStringify(components))
  return { fingerprint, components, included, skipped }
}
