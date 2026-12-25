/**
 * A measurement that could not be taken is recorded as an explicit
 * "unavailable" value with a reason — never as 0, null, an empty string, or a
 * guessed fallback. The UI renders these as "Unavailable: <reason>".
 *
 * kind:
 *   unsupported — the API does not exist in this browser
 *   blocked     — the API exists but the browser or an extension refused it
 *   denied      — a permission was refused
 *   timeout     — the measurement did not finish in time
 *   error       — the measurement failed for another reason
 */

export function unavailable(reason, kind = 'unsupported') {
  return { unavailable: true, kind, reason }
}

export function isUnavailable(v) {
  return v !== null && typeof v === 'object' && v.unavailable === true
}

/** Read a navigator-style property, distinguishing "absent" from a real value. */
export function readProp(obj, key, reasonIfMissing) {
  if (obj == null || !(key in obj) || obj[key] === undefined) return unavailable(reasonIfMissing)
  return obj[key]
}

/** Classify a thrown error into an unavailable value with a readable reason. */
export function fromError(e, context) {
  const name = e?.name || 'Error'
  const msg = e?.message || String(e)
  if (name === 'NotAllowedError') return unavailable(`${context}: permission denied by the browser or user (${msg})`, 'denied')
  if (name === 'SecurityError') return unavailable(`${context}: blocked by a browser security or privacy setting (${msg})`, 'blocked')
  if (name === 'NotSupportedError') return unavailable(`${context}: not supported (${msg})`, 'unsupported')
  if (name === 'TimeoutError') return unavailable(`${context}: ${msg}`, 'timeout')
  return unavailable(`${context}: ${name}: ${msg}`, 'error')
}

export class TimeoutError extends Error {
  constructor(message) {
    super(message)
    this.name = 'TimeoutError'
  }
}

/** Reject with a TimeoutError if `promise` does not settle within `ms`. */
export function withTimeout(promise, ms, what) {
  let timer
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new TimeoutError(`${what} did not finish within ${ms / 1000} s`)), ms)
    }),
  ])
}
