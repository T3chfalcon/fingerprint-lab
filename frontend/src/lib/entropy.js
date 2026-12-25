/**
 * Signal records. Every experiment reports its signals through `signal()`,
 * including signals the browser did not expose, so the lab can count what is
 * exposed, restricted, randomized or modified.
 *
 * status:
 *   exposed    — a real value was read
 *   modified   — read, but the browser alters it consistently within the session
 *   randomized — changes on every read, so it cannot link visits
 *   restricted — not available (unsupported, blocked, denied, failed)
 */
import { isUnavailable } from './availability'
import { PRIORS, SIGNAL_GROUP } from './priors'

/** log2 of the world population (≈ 8.1 billion): bits needed to single out one person. */
export const WORLD_POPULATION = 8.1e9
export const WORLD_POPULATION_BITS = Math.log2(WORLD_POPULATION)

const VERDICT_STATUS = { 'per-draw': 'randomized', 'session-stable': 'modified', blocked: 'restricted' }

/**
 * @param {string} id
 * @param {string} label
 * @param {*} value      a real value, an `unavailable(...)` record, or null when not measured
 * @param {{ source?: string, hash?: string, verdict?: string, reason?: string, note?: string }} opts
 */
export function signal(id, label, value, opts = {}) {
  let status = 'exposed'
  let reason
  let kind = null // why a restricted signal is unavailable: unsupported, blocked, denied, timeout, error
  if (isUnavailable(value)) {
    status = 'restricted'
    reason = value.reason
    kind = value.kind || null
  } else if (value == null || value === '') {
    status = 'restricted'
    reason = opts.reason || 'not reported'
  } else if (opts.verdict && VERDICT_STATUS[opts.verdict]) {
    status = VERDICT_STATUS[opts.verdict]
    reason = opts.reason
  }
  return {
    id,
    label,
    value: status === 'restricted' ? '—' : String(value),
    status,
    reason,
    kind,
    group: SIGNAL_GROUP[id] || 'other',
    prior: PRIORS[id] || null,
    source: opts.source || 'browser',
    hash: opts.hash,
    note: opts.note,
  }
}
