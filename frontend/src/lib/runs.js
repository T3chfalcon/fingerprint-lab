/**
 * Saved runs: a snapshot of one set of experiment results, kept so it can be
 * compared with a later snapshot (Defence Lab) or with another browser.
 *
 * Privacy rules applied here:
 *  - A run is created only when the user presses "Save". Nothing is saved automatically.
 *  - Runs are stored in this browser's localStorage only. They are never sent to the server.
 *  - IP addresses and the HSTS identifier are never stored as text: only a SHA-256
 *    digest is kept, which is enough to tell "same" from "different".
 *    (A digest of an IPv4 address can be reversed by trying every address; the
 *    interface says so. It keeps the address out of view, not secret.)
 *  - Runs can be deleted individually or all at once, and exported to a file
 *    that the user keeps.
 */
import { randomToken, sha256Hex } from './crypto'
import { collectEnvironment } from './environment'
import { PRIORS, SIGNAL_GROUP } from './priors'
import { computeScores } from './scoring'

export const RUN_FORMAT = 'fingerprint-lab-runs'
export const RUN_VERSION = 2
/** File versions this lab can read. Version 1 runs have no recorded environment or unavailability kind. */
export const READABLE_VERSIONS = [1, 2]
/**
 * Version of the measurement code. Bump it when a probe changes what it
 * measures, so runs measured differently are flagged instead of compared as equals.
 * 4 = the probes as of Milestone 4 (unchanged in Milestone 5, which only adds
 * environment metadata). Runs saved before this field existed are version 4.
 */
export const METHOD_VERSION = 4
export const STORAGE_KEY = 'fplab.runs.v1'

/** Limits that keep storage and imported files bounded. Chosen to be far above normal use. */
export const LIMITS = {
  maxRuns: 50, // a before/after study with controls needs a handful; 50 leaves room for several studies
  maxFileBytes: 2 * 1024 * 1024, // one run is roughly 5–10 KB
  maxSignals: 100, // the lab emits 22 today
  maxFlags: 200,
  maxText: 2000, // longest value stored for one field (a User-Agent is ~150 characters)
  maxName: 120,
}

export const ROLES = {
  before: 'Before',
  after: 'After',
  control: 'Control (no change)',
  browser: 'Browser comparison',
  other: 'Other',
}

const STATUSES = new Set(['exposed', 'modified', 'randomized', 'restricted'])
const SEVERITIES = new Set(['critical', 'warning', 'info', 'ok'])
const SOURCES = new Set(['browser', 'server', 'simulated', 'inferred'])
const KINDS = new Set(['unsupported', 'blocked', 'denied', 'timeout', 'error'])

/** Signals whose value is itself an identifier or network address: stored as a digest only. */
export const WITHHELD_SIGNALS = new Set(['webrtcLocal', 'webrtcPublic', 'hstsId'])

const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g
// Any run of hex groups with two or more colons (also catches '::' forms; may over-redact times like 10:30:00).
const IPV6 = /[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}/gi
// The HSTS finding title contains the recovered identifier as 0x… hex.
const HEX_ID = /\b0x[0-9a-f]{4,}\b/gi
/** Remove IP addresses and the HSTS identifier from finding titles before they are stored or reported. */
export function redactAddresses(text) {
  return String(text).replace(HEX_ID, '[identifier]').replace(IPV4, '[address]').replace(IPV6, '[address]')
}

// ------------------------------------------------------------------ building

/**
 * @param {object} p
 * @param {string} p.name
 * @param {string} p.role         one of ROLES
 * @param {string} [p.defenceId]
 * @param {string} [p.note]
 * @param {string} [p.deviceLabel]  the user's own name for the device, e.g. “work laptop”
 * @param {object} [p.environment]  collected environment (defaults to this browser's)
 * @param {object} p.results      App results by experiment id
 * @param {object} p.derived      { [id]: { signals, flags } }
 * @param {object|null} p.correlation
 * @param {object|null} p.scores  current scores (for the re-identification status)
 */
export async function buildRun({ name, role, defenceId, note, deviceLabel, environment, results, derived, correlation, scores }) {
  const experiments = Object.keys(derived).filter((id) => results[id]?.status === 'done' && results[id]?.data)
  const signals = []
  const flags = []
  for (const id of experiments) {
    for (const s of derived[id].signals) {
      const comparable = s.status === 'restricted' ? null : s.hash || s.value
      const withheld = WITHHELD_SIGNALS.has(s.id)
      signals.push({
        id: s.id,
        label: s.label,
        experiment: id,
        status: s.status,
        reason: s.reason || null,
        kind: s.status === 'restricted' ? s.kind || null : null,
        value: withheld && s.status !== 'restricted' ? null : s.value,
        withheld: withheld && s.status !== 'restricted',
        digest: comparable == null ? null : await sha256Hex(`${s.id}:${comparable}`),
        source: s.source,
      })
    }
    for (const f of derived[id].flags) {
      flags.push({ experiment: id, id: f.id, severity: f.severity, source: f.source || 'inferred', title: redactAddresses(f.title) })
    }
  }

  const net = results.network?.data
  const q = net?.dns?.queries?.[0]
  const network = net
    ? {
        clientIp: net.server?.client_ip ? await sha256Hex(`ip:${net.server.client_ip}`) : null,
        clientIpScope: net.server?.client_ip_scope || null,
        resolver: q?.resolver_ip ? await sha256Hex(`ip:${q.resolver_ip}`) : null,
        ecs: q ? Boolean(q.ecs?.subnet) : null,
      }
    : null

  return {
    id: globalThis.crypto?.randomUUID ? crypto.randomUUID() : randomToken(16),
    name: String(name || '').trim().slice(0, LIMITS.maxName) || 'Untitled run',
    role: ROLES[role] ? role : 'other',
    defenceId: defenceId || null,
    note: String(note || '').slice(0, LIMITS.maxText),
    deviceLabel: String(deviceLabel || '').trim().slice(0, LIMITS.maxName),
    methodVersion: METHOD_VERSION,
    environment: environment || (await collectEnvironment()),
    createdAt: new Date().toISOString(),
    imported: false,
    experiments,
    signals,
    flags,
    network,
    correlation: correlation ? { fingerprint: correlation.fingerprint, components: { ...correlation.components } } : null,
    reidentification: scores?.reidentification?.status && scores.reidentification.status !== 'not-run' ? scores.reidentification.status : null,
  }
}

/** Re-attach the scoring metadata (group, published prior) to stored signals. */
export function hydrateSignals(run) {
  return run.signals.map((s) => ({ ...s, group: SIGNAL_GROUP[s.id] || 'other', prior: PRIORS[s.id] || null }))
}

/** Scores are recomputed with the current method; they are not trusted from the file. */
export function runScores(run) {
  return computeScores(hydrateSignals(run), null)
}

// ------------------------------------------------------------------ validation

class InvalidRun extends Error {}

const str = (v, field, max = LIMITS.maxText, { nullable = false } = {}) => {
  if (v == null && nullable) return null
  if (typeof v !== 'string') throw new InvalidRun(`${field} must be text`)
  if (v.length > max) throw new InvalidRun(`${field} is longer than ${max} characters`)
  return v
}
const hex64 = (v, field, { nullable = false } = {}) => {
  if (v == null && nullable) return null
  if (typeof v !== 'string' || !/^[0-9a-f]{64}$/.test(v)) throw new InvalidRun(`${field} must be a SHA-256 hex digest`)
  return v
}
const oneOf = (v, set, field) => {
  if (!set.has(v)) throw new InvalidRun(`${field} has an unknown value`)
  return v
}
const list = (v, field, max) => {
  if (!Array.isArray(v)) throw new InvalidRun(`${field} must be a list`)
  if (v.length > max) throw new InvalidRun(`${field} has more than ${max} entries`)
  return v
}

/**
 * Rebuild a run from untrusted input, keeping only known fields of known
 * types. Throws InvalidRun with a readable reason.
 */
export function validateRun(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new InvalidRun('not an object')
  const id = str(raw.id, 'id', 64)
  if (!/^[A-Za-z0-9-]{8,64}$/.test(id)) throw new InvalidRun('id has an unexpected format')
  const created = str(raw.createdAt, 'createdAt', 40)
  if (Number.isNaN(Date.parse(created))) throw new InvalidRun('createdAt is not a date')

  const signals = list(raw.signals, 'signals', LIMITS.maxSignals).map((s, i) => {
    if (!s || typeof s !== 'object') throw new InvalidRun(`signal ${i + 1} is not an object`)
    const status = oneOf(s.status, STATUSES, `signal ${i + 1} status`)
    return {
      id: str(s.id, `signal ${i + 1} id`, 64),
      label: str(s.label, `signal ${i + 1} label`, 200),
      experiment: str(s.experiment, `signal ${i + 1} experiment`, 32),
      status,
      reason: str(s.reason, `signal ${i + 1} reason`, LIMITS.maxText, { nullable: true }),
      kind: s.kind == null ? null : oneOf(s.kind, KINDS, `signal ${i + 1} kind`),
      value: str(s.value, `signal ${i + 1} value`, LIMITS.maxText, { nullable: true }),
      withheld: s.withheld === true,
      digest: hex64(s.digest, `signal ${i + 1} digest`, { nullable: true }),
      source: oneOf(s.source, SOURCES, `signal ${i + 1} source`),
    }
  })
  const ids = new Set()
  for (const s of signals) {
    if (ids.has(s.id)) throw new InvalidRun(`signal ${s.id} appears twice`)
    ids.add(s.id)
  }

  const flags = list(raw.flags ?? [], 'flags', LIMITS.maxFlags).map((f, i) => ({
    experiment: str(f?.experiment, `finding ${i + 1} experiment`, 32),
    id: str(f?.id, `finding ${i + 1} id`, 100),
    severity: oneOf(f?.severity, SEVERITIES, `finding ${i + 1} severity`),
    source: oneOf(f?.source, SOURCES, `finding ${i + 1} source`),
    title: redactAddresses(str(f?.title, `finding ${i + 1} title`, 500)),
  }))

  let network = null
  if (raw.network != null) {
    const n = raw.network
    if (typeof n !== 'object') throw new InvalidRun('network must be an object')
    network = {
      clientIp: hex64(n.clientIp, 'network.clientIp', { nullable: true }),
      clientIpScope: str(n.clientIpScope, 'network.clientIpScope', 32, { nullable: true }),
      resolver: hex64(n.resolver, 'network.resolver', { nullable: true }),
      ecs: n.ecs == null ? null : n.ecs === true,
    }
  }

  let correlation = null
  if (raw.correlation != null) {
    const c = raw.correlation
    const comps = c?.components
    if (!comps || typeof comps !== 'object' || Array.isArray(comps)) throw new InvalidRun('correlation.components must be an object')
    const keys = Object.keys(comps)
    if (keys.length > 32) throw new InvalidRun('correlation has too many components')
    correlation = {
      fingerprint: hex64(c.fingerprint, 'correlation.fingerprint'),
      components: Object.fromEntries(keys.map((k) => [str(k, 'component name', 64), hex64(comps[k], `component ${k}`)])),
    }
  }

  let environment = null
  if (raw.environment != null) {
    const e = raw.environment
    if (typeof e !== 'object' || Array.isArray(e)) throw new InvalidRun('environment must be an object')
    environment = {
      userAgent: str(e.userAgent, 'environment.userAgent', 1000),
      brands:
        e.brands == null
          ? null
          : list(e.brands, 'environment.brands', 16).map((b, i) => ({ brand: str(b?.brand, `brand ${i + 1}`, 100), version: str(b?.version, `brand ${i + 1} version`, 40) })),
      uaPlatform: str(e.uaPlatform, 'environment.uaPlatform', 100, { nullable: true }),
      mobile: e.mobile == null ? null : e.mobile === true,
      braveApi: e.braveApi == null ? null : e.braveApi === true,
      webdriver: e.webdriver == null ? null : e.webdriver === true,
    }
  }
  const methodVersion = raw.methodVersion == null ? null : raw.methodVersion
  if (methodVersion != null && (!Number.isInteger(methodVersion) || methodVersion < 1 || methodVersion > 1000)) throw new InvalidRun('methodVersion must be a small whole number')

  return {
    id,
    name: str(raw.name, 'name', LIMITS.maxName) || 'Untitled run',
    role: ROLES[raw.role] ? raw.role : 'other',
    defenceId: str(raw.defenceId, 'defenceId', 64, { nullable: true }),
    note: str(raw.note ?? '', 'note'),
    deviceLabel: str(raw.deviceLabel ?? '', 'deviceLabel', LIMITS.maxName),
    // Runs from before method versions existed were measured with the Milestone 4 probes.
    methodVersion: methodVersion ?? 4,
    environment,
    createdAt: created,
    imported: raw.imported === true,
    experiments: list(raw.experiments, 'experiments', 16).map((e, i) => str(e, `experiment ${i + 1}`, 32)),
    signals,
    flags,
    network,
    correlation,
    reidentification: raw.reidentification == null ? null : oneOf(raw.reidentification, new Set(['recognised', 'partial', 'not-recognised']), 'reidentification'),
  }
}

// ------------------------------------------------------------------ files

export function exportFile(runs) {
  return JSON.stringify({ format: RUN_FORMAT, version: RUN_VERSION, exportedAt: new Date().toISOString(), runs }, null, 2)
}

/**
 * Parse an exported file. Invalid runs are reported, not silently dropped.
 * @returns {{ runs: object[], errors: string[] }}
 */
export function parseFile(text) {
  if (text.length > LIMITS.maxFileBytes) throw new Error(`The file is larger than ${LIMITS.maxFileBytes / 1024 / 1024} MB`)
  let data
  try {
    data = JSON.parse(text)
  } catch (e) {
    throw new Error(`The file is not valid JSON (${e.message})`)
  }
  if (data?.format !== RUN_FORMAT) throw new Error('This is not a Fingerprint Lab runs file')
  if (!READABLE_VERSIONS.includes(data.version)) throw new Error(`Unsupported file version ${data.version}; this lab reads versions ${READABLE_VERSIONS.join(' and ')}`)
  if (!Array.isArray(data.runs)) throw new Error('The file contains no list of runs')
  if (data.runs.length > LIMITS.maxRuns) throw new Error(`The file contains more than ${LIMITS.maxRuns} runs`)
  const runs = []
  const errors = []
  data.runs.forEach((r, i) => {
    try {
      runs.push({ ...validateRun(r), imported: true })
    } catch (e) {
      if (!(e instanceof InvalidRun)) throw e
      errors.push(`Run ${i + 1}${typeof r?.name === 'string' ? ` (“${r.name.slice(0, 60)}”)` : ''} was skipped: ${e.message}.`)
    }
  })
  return { runs, errors }
}

/** Add imported runs; runs already present (same id) are kept as they are. */
export function mergeRuns(existing, incoming) {
  const have = new Set(existing.map((r) => r.id))
  const added = incoming.filter((r) => !have.has(r.id))
  const merged = [...existing, ...added]
  if (merged.length > LIMITS.maxRuns) throw new Error(`At most ${LIMITS.maxRuns} runs can be kept. Delete some runs first.`)
  return { runs: merged, added: added.length, duplicates: incoming.length - added.length }
}

// ------------------------------------------------------------------ storage

/**
 * @param {Storage|null} storage
 * @returns {{ runs: object[], available: boolean, error: string|null }}
 */
export function loadRuns(storage) {
  let raw
  try {
    if (!storage) throw new Error('localStorage is not available')
    raw = storage.getItem(STORAGE_KEY)
  } catch (e) {
    return { runs: [], available: false, error: `Browser storage is blocked (${e.message}). Saved runs last only until this tab is closed; export them to keep them.` }
  }
  if (!raw) return { runs: [], available: true, error: null }
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    return { runs: [], available: true, error: 'The stored runs could not be read (the stored data is not valid JSON). They are not deleted now, but saving a new run will replace them.' }
  }
  const runs = []
  let bad = 0
  for (const r of Array.isArray(data) ? data : []) {
    try {
      runs.push(validateRun(r))
    } catch (e) {
      if (!(e instanceof InvalidRun)) throw e
      bad++
    }
  }
  return { runs, available: true, error: bad ? `${bad} stored run(s) could not be read and are not shown.` : null }
}

/** Throws if the browser refuses to store (blocked storage or quota). */
export function storeRuns(storage, runs) {
  if (!storage) throw new Error('localStorage is not available')
  if (runs.length) storage.setItem(STORAGE_KEY, JSON.stringify(runs))
  else storage.removeItem(STORAGE_KEY)
}

export function browserStorage() {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null // accessing localStorage itself throws when site data is blocked
  }
}
